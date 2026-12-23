import { describe, expect, it } from 'vitest';
import type { LocalDate } from '../../core/types';
import {
  afterSavings,
  checkAction,
  createEntryStore,
  displayDigits,
  entryReducer,
  initialEntryState,
  isSamePress,
  MAX_DIGITS,
  SAME_PRESS_MS,
  saveDraft,
  type EntryAction,
  type EntrySink,
  type EntryState,
  type EntryStore,
} from './entry';

const TODAY = '2026-12-23' as LocalDate;

function run(actions: EntryAction[], s: EntryState = initialEntryState()): EntryState {
  return actions.reduce(entryReducer, s);
}
const digits = (str: string): EntryAction[] => [...str].map((c) => ({ type: 'digit', digit: Number(c) }));

interface Deferred {
  resolve(): void;
  reject(e?: unknown): void;
}
interface Call {
  readonly kind: 'entry' | 'series';
  readonly input: Record<string, unknown>;
  readonly d: Deferred;
}

/** A sink whose writes stay pending until the test settles them. */
function fakeSink(): EntrySink & { calls: Call[] } {
  const calls: Call[] = [];
  const make = (kind: Call['kind']) => (input: object) => {
    let d!: Deferred;
    const p = new Promise<void>((resolve, reject) => {
      d = { resolve, reject };
    });
    calls.push({ kind, input: input as Record<string, unknown>, d });
    return p;
  };
  return { calls, addEntry: make('entry'), addSeries: make('series') };
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

function type(store: EntryStore, str: string): void {
  for (const a of digits(str)) store.dispatch(a);
}

describe('entry reducer: keys', () => {
  it('starts in expense mode at ₹0', () => {
    const s = initialEntryState();
    expect(s.mode).toBe('expense');
    expect(displayDigits(s)).toBe('');
  });

  it('applies a rapid sequence in order, never dropping a key', () => {
    const s = run(digits('1234567'));
    expect(s.draft.digits).toBe('1234567');
    const t = run([{ type: 'backspace' }, { type: 'backspace' }, ...digits('89')], s);
    expect(t.draft.digits).toBe('1234589');
  });

  it('ignores leading zeros and caps the length', () => {
    expect(run(digits('0007')).draft.digits).toBe('7');
    expect(run(digits('1000')).draft.digits).toBe('1000');
    expect(run(digits('1234567890123')).draft.digits).toHaveLength(MAX_DIGITS);
    expect(run([{ type: 'digit', digit: 12 }]).draft.digits).toBe('');
  });

  it('backspace on ₹0 and clear do nothing harmful', () => {
    const s0 = initialEntryState();
    expect(entryReducer(s0, { type: 'backspace' })).toBe(s0);
    expect(run([...digits('55'), { type: 'clear' }]).draft.digits).toBe('');
  });

  it('toggling the mode keeps the amount and drops a selected tag', () => {
    const s = run([...digits('50'), { type: 'selectTag', tagId: 'food' }, { type: 'toggleMode' }]);
    expect(s.mode).toBe('income');
    expect(s.draft.digits).toBe('50');
    expect(s.draft.tagId).toBeNull();
  });

  it('clamps the savings split to whole percentages 0–100', () => {
    expect(run([{ type: 'setSavingsPct', pct: 20.4 }]).draft.savingsPct).toBe(20);
    expect(run([{ type: 'setSavingsPct', pct: 140 }]).draft.savingsPct).toBe(100);
    expect(run([{ type: 'setSavingsPct', pct: -3 }]).draft.savingsPct).toBe(0);
  });
});

describe('check key', () => {
  it('cannot save ₹0', () => {
    const s = run([{ type: 'selectTag', tagId: 'food' }]);
    expect(checkAction(s, false)).toBe('none');
    expect(checkAction(s, true)).toBe('none');
  });
  it('submitOnTag off: saves only with a selected tag', () => {
    expect(checkAction(run(digits('9')), false)).toBe('none');
    expect(checkAction(run([...digits('9'), { type: 'selectTag', tagId: 'food' }]), false)).toBe('save');
  });
  it('submitOnTag on: with an amount and no tag, it points at the tags', () => {
    expect(checkAction(run(digits('9')), true)).toBe('pickTag');
  });
});

describe('saving', () => {
  it('a tag tap right after the last digit saves every digit (same tick)', async () => {
    const store = createEntryStore();
    const sink = fakeSink();
    type(store, '1234');
    saveDraft(store, sink, 'food', TODAY);
    expect(sink.calls).toHaveLength(1);
    expect(sink.calls[0]?.input).toEqual({
      kind: 'expense',
      tagId: 'food',
      amountMinor: 123400,
      date: TODAY,
    });
    sink.calls[0]?.d.resolve();
    await flush();
    expect(displayDigits(store.getState())).toBe('');
  });

  it('amount 0 does not save', () => {
    const store = createEntryStore();
    const sink = fakeSink();
    expect(saveDraft(store, sink, 'food', TODAY)).toBeNull();
    expect(sink.calls).toHaveLength(0);
  });

  it('keeps the amount on the tile until the commit is durable, buffering new digits', async () => {
    const store = createEntryStore();
    const sink = fakeSink();
    type(store, '280');
    store.dispatch({ type: 'setMemo', memo: ' lunch ' });
    saveDraft(store, sink, 'food', TODAY);
    // Not yet durable: the tile still shows ₹280.
    expect(displayDigits(store.getState())).toBe('280');
    // The memo went with the capture; the next entry starts without it.
    expect(store.getState().draft.memo).toBe('');
    // Typing does not wait for the write…
    type(store, '45');
    expect(store.getState().draft.digits).toBe('45');
    expect(displayDigits(store.getState())).toBe('280');
    sink.calls[0]?.d.resolve();
    await flush();
    // …and shows once the tile resets.
    const s = store.getState();
    expect(displayDigits(s)).toBe('45');
    expect(s.draft.memo).toBe('');
    expect(s.saved).toBe(1);
    expect(s.lastSaved?.amountRupees).toBe(280);
    expect(sink.calls[0]?.input['memo']).toBe('lunch');
  });

  it('back-to-back saves while the first is still committing', async () => {
    const store = createEntryStore();
    const sink = fakeSink();
    type(store, '10');
    saveDraft(store, sink, 'food', TODAY);
    type(store, '20');
    saveDraft(store, sink, 'transport', TODAY);
    expect(sink.calls.map((c) => c.input['amountMinor'])).toEqual([1000, 2000]);
    expect(displayDigits(store.getState())).toBe('20');
    sink.calls[0]?.d.resolve();
    sink.calls[1]?.d.resolve();
    await flush();
    expect(displayDigits(store.getState())).toBe('');
    expect(store.getState().saved).toBe(2);
    expect(store.getState().inflight).toHaveLength(0);
  });

  it('a failed write restores the amount, memo and options, and does not reset', async () => {
    const store = createEntryStore();
    const sink = fakeSink();
    store.dispatch({ type: 'toggleMode' });
    type(store, '5000');
    store.dispatch({ type: 'setMemo', memo: 'note' });
    store.dispatch({ type: 'setRepeat', repeat: 'monthly' });
    saveDraft(store, sink, 'salary', TODAY);
    store.dispatch({ type: 'toggleMode' });
    sink.calls[0]?.d.reject(new Error('quota'));
    await flush();
    const s = store.getState();
    expect(s.mode).toBe('income');
    expect(displayDigits(s)).toBe('5000');
    expect(s.draft).toMatchObject({
      digits: '5000',
      memo: 'note',
      repeat: 'monthly',
    });
    expect(s.saved).toBe(0);
    expect(s.failed).toBe(1);
    expect(s.lastFailed?.amountRupees).toBe(5000);
  });

  it('a failed write never clobbers a next entry typed after the save', async () => {
    const store = createEntryStore();
    const sink = fakeSink();
    const failures: number[] = [];
    type(store, '280');
    store.dispatch({ type: 'setMemo', memo: 'lunch' });
    saveDraft(store, sink, 'food', TODAY, undefined, (c) => failures.push(c.amountRupees));
    type(store, '45');
    sink.calls[0]?.d.reject(new Error('quota'));
    await flush();
    const s = store.getState();
    expect(displayDigits(s)).toBe('45');
    expect(s.draft).toMatchObject({ digits: '45', memo: '' });
    expect(s.mode).toBe('expense');
    expect(s.inflight).toHaveLength(0);
    // Not silent: the failure is recorded and reported.
    expect(s.failed).toBe(1);
    expect(s.lastFailed?.digits).toBe('280');
    expect(failures).toEqual([280]);
  });

  it('a second save made while the first commits never inherits its memo, date or repeat', async () => {
    const store = createEntryStore();
    const sink = fakeSink();
    type(store, '999');
    store.dispatch({ type: 'setMemo', memo: 'rent share' });
    store.dispatch({ type: 'setDate', date: '2026-12-01' as LocalDate });
    store.dispatch({ type: 'setRepeat', repeat: 'monthly' });
    saveDraft(store, sink, 'home', TODAY);
    // The next entry is clean at once, while the tile still shows the first amount.
    expect(store.getState().draft).toMatchObject({ digits: '', memo: '', date: null, repeat: 'never' });
    expect(displayDigits(store.getState())).toBe('999');
    type(store, '45');
    saveDraft(store, sink, 'transport', TODAY);
    expect(sink.calls[0]).toMatchObject({ kind: 'series', input: { memo: 'rent share', startDate: '2026-12-01' } });
    expect(sink.calls[1]?.kind).toBe('entry');
    expect(sink.calls[1]?.input).toMatchObject({ amountMinor: 4500, date: TODAY });
    expect(sink.calls[1]?.input).not.toHaveProperty('memo');
    // Commits finishing out of order change nothing.
    sink.calls[1]?.d.resolve();
    await flush();
    expect(displayDigits(store.getState())).toBe('999');
    sink.calls[0]?.d.resolve();
    await flush();
    expect(displayDigits(store.getState())).toBe('');
    expect(store.getState().saved).toBe(2);
    expect(store.getState().inflight).toHaveLength(0);
  });

  it('the first save fails while the second is pending: the second still completes', async () => {
    const store = createEntryStore();
    const sink = fakeSink();
    type(store, '10');
    saveDraft(store, sink, 'food', TODAY);
    type(store, '20');
    saveDraft(store, sink, 'transport', TODAY);
    sink.calls[0]?.d.reject(new Error('quota'));
    await flush();
    // The failed amount is back for another try; the tile still shows the pending one.
    expect(store.getState().draft.digits).toBe('10');
    expect(displayDigits(store.getState())).toBe('20');
    sink.calls[1]?.d.resolve();
    await flush();
    const s = store.getState();
    expect(s.saved).toBe(1);
    expect(s.lastSaved?.amountRupees).toBe(20);
    expect(s.failed).toBe(1);
    expect(displayDigits(s)).toBe('10');
    expect(s.inflight).toHaveLength(0);
  });

  it('"today" is whatever it is at the tap, unless a date was picked', () => {
    const store = createEntryStore();
    const sink = fakeSink();
    type(store, '1');
    saveDraft(store, sink, 'food', '2026-12-23' as LocalDate);
    // The app stayed open past midnight.
    type(store, '2');
    saveDraft(store, sink, 'food', '2026-12-24' as LocalDate);
    store.dispatch({ type: 'setDate', date: '2026-12-20' as LocalDate });
    type(store, '3');
    saveDraft(store, sink, 'food', '2026-12-24' as LocalDate);
    expect(sink.calls.map((c) => c.input['date'])).toEqual(['2026-12-23', '2026-12-24', '2026-12-20']);
  });

  it('a synchronous throw from the app restores the draft too', () => {
    const store = createEntryStore();
    const sink: EntrySink = {
      addEntry: () => {
        throw new RangeError('bad');
      },
      addSeries: () => Promise.resolve(),
    };
    type(store, '9');
    expect(saveDraft(store, sink, 'food', TODAY)).toBeNull();
    expect(displayDigits(store.getState())).toBe('9');
    expect(store.getState().inflight).toHaveLength(0);
  });

  it('after a save: date → today, repeat → Never, mode unchanged; later edits are kept', async () => {
    const store = createEntryStore();
    const sink = fakeSink();
    store.dispatch({ type: 'toggleMode' });
    store.dispatch({ type: 'setDate', date: '2026-12-01' as LocalDate });
    store.dispatch({ type: 'setRepeat', repeat: 'monthly' });
    store.dispatch({ type: 'setSavingsPct', pct: 20 });
    type(store, '50000');
    saveDraft(store, sink, 'salary', TODAY);
    expect(sink.calls[0]).toMatchObject({
      kind: 'series',
      input: {
        kind: 'income',
        tagId: 'salary',
        amountMinor: 5_000_000,
        frequency: 'monthly',
        startDate: '2026-12-01',
        savingsPct: 20,
      },
    });
    // A memo typed during the commit belongs to the next entry.
    store.dispatch({ type: 'setMemo', memo: 'next' });
    sink.calls[0]?.d.resolve();
    await flush();
    const s = store.getState();
    expect(s.mode).toBe('income');
    expect(s.draft).toMatchObject({
      date: null,
      repeat: 'never',
      memo: 'next',
      savingsPct: 20,
    });
  });

  it('expenses never carry a savings split; income with 0% omits it', () => {
    const store = createEntryStore();
    const sink = fakeSink();
    store.dispatch({ type: 'setSavingsPct', pct: 30 });
    type(store, '1');
    saveDraft(store, sink, 'food', TODAY);
    expect(sink.calls[0]?.input).not.toHaveProperty('savingsPct');
    store.dispatch({ type: 'toggleMode' });
    store.dispatch({ type: 'setSavingsPct', pct: 0 });
    type(store, '2');
    saveDraft(store, sink, 'salary', TODAY);
    expect(sink.calls[1]?.input).not.toHaveProperty('savingsPct');
  });

  it('submitOnTag off: select then save; the selection clears after the save', async () => {
    const store = createEntryStore();
    const sink = fakeSink();
    type(store, '75');
    store.dispatch({ type: 'selectTag', tagId: 'food' });
    expect(checkAction(store.getState(), false)).toBe('save');
    const tagId = store.getState().draft.tagId;
    expect(tagId).toBe('food');
    saveDraft(store, sink, tagId ?? '', TODAY);
    expect(store.getState().draft.tagId).toBeNull();
    sink.calls[0]?.d.resolve();
    await flush();
    expect(checkAction(store.getState(), false)).toBe('none');
  });

  it('the store notifies only on change', () => {
    const store = createEntryStore();
    let n = 0;
    store.subscribe(() => n++);
    store.dispatch({ type: 'backspace' });
    store.dispatch({ type: 'digit', digit: 0 });
    expect(n).toBe(0);
    store.dispatch({ type: 'digit', digit: 4 });
    expect(n).toBe(1);
  });
});

describe('keypad press', () => {
  it('the click that follows a pointer release is the same press, however long the key was held', () => {
    // pointerdown at 0, held 3 s, released at 3000, click at 3004.
    expect(isSamePress(3000, 3004)).toBe(true);
    expect(isSamePress(100, 100)).toBe(true);
  });

  it('a click with no release before it (keyboard, VoiceOver) acts', () => {
    expect(isSamePress(null, 500)).toBe(false);
    // A stale release from an earlier touch that produced no click.
    expect(isSamePress(100, 100 + SAME_PRESS_MS)).toBe(false);
  });
});

describe('income split', () => {
  it('rounds the spending part to whole rupees', () => {
    expect(afterSavings(50000, 20)).toBe(40000);
    expect(afterSavings(999, 33)).toBe(669);
    expect(afterSavings(100, 0)).toBe(100);
  });
});
