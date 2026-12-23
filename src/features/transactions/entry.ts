// The entry engine (BRIEF §7.1): a pure reducer plus a tiny synchronous store.
//
// Key presses are applied to the store synchronously, on pointerdown, so a
// tag tap that follows the last digit always reads every digit, whatever React
// has or has not rendered yet. A save captures the draft at once and hands it
// to the app (optimistic, then a strict commit). The tile keeps showing the
// saved amount until the commit is durable; digits typed meanwhile go into the
// next entry and appear when the tile resets. A failed commit restores the
// draft as it was.
import type { Frequency, Kind, LocalDate } from '../../core/types';

/** Most rupee digits the keypad accepts (₹99,99,99,999). */
export const MAX_DIGITS = 9;

export type Repeat = 'never' | Frequency;
export const REPEATS: readonly Repeat[] = ['never', 'daily', 'weekly', 'monthly', 'quarterly', 'yearly'];

export interface Draft {
  /** Rupee digits typed so far, without leading zeros; '' is ₹0. */
  readonly digits: string;
  readonly memo: string;
  /** null means "today", resolved when the entry is saved. */
  readonly date: LocalDate | null;
  readonly repeat: Repeat;
  /** Income savings split, whole percent 0–100. Ignored for expenses. */
  readonly savingsPct: number;
  /** The selected tag (only used with submitOnTag off). */
  readonly tagId: string | null;
}

/** Everything a save needs, taken synchronously at the moment of the tap. */
export interface Captured {
  readonly seq: number;
  readonly kind: Kind;
  readonly tagId: string;
  readonly amountRupees: number;
  readonly digits: string;
  readonly memo: string;
  readonly date: LocalDate;
  readonly repeat: Repeat;
  /** 0 for expenses. */
  readonly savingsPct: number;
  /** The draft as it was, restored if the write fails. */
  readonly draft: Draft;
}

export interface EntryState {
  readonly mode: Kind;
  readonly draft: Draft;
  /** Saves whose commit has not finished, oldest first. */
  readonly inflight: readonly Captured[];
  readonly nextSeq: number;
  /** Number of completed saves; a change starts the tile's reset animation. */
  readonly saved: number;
  readonly lastSaved: Captured | null;
}

export type EntryAction =
  | { readonly type: 'digit'; readonly digit: number }
  | { readonly type: 'backspace' }
  | { readonly type: 'clear' }
  | { readonly type: 'toggleMode' }
  | { readonly type: 'setMemo'; readonly memo: string }
  | { readonly type: 'setDate'; readonly date: LocalDate | null }
  | { readonly type: 'setRepeat'; readonly repeat: Repeat }
  | { readonly type: 'setSavingsPct'; readonly pct: number }
  | { readonly type: 'selectTag'; readonly tagId: string | null }
  | { readonly type: 'saveStart'; readonly captured: Captured }
  | { readonly type: 'saveDone'; readonly seq: number }
  | { readonly type: 'saveFailed'; readonly seq: number };

export const EMPTY_DRAFT: Draft = {
  digits: '',
  memo: '',
  date: null,
  repeat: 'never',
  savingsPct: 0,
  tagId: null,
};

/** A cold start: expense mode, ₹0 (docs/decisions.md #12). */
export function initialEntryState(): EntryState {
  return {
    mode: 'expense',
    draft: EMPTY_DRAFT,
    inflight: [],
    nextSeq: 1,
    saved: 0,
    lastSaved: null,
  };
}

function clampPct(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, Math.round(n)));
}

function withDraft(s: EntryState, patch: Partial<Draft>): EntryState {
  return { ...s, draft: { ...s.draft, ...patch } };
}

export function entryReducer(s: EntryState, a: EntryAction): EntryState {
  switch (a.type) {
    case 'digit': {
      if (!Number.isInteger(a.digit) || a.digit < 0 || a.digit > 9) return s;
      const d = s.draft.digits;
      if (d === '' && a.digit === 0) return s;
      if (d.length >= MAX_DIGITS) return s;
      return withDraft(s, { digits: d + String(a.digit) });
    }
    case 'backspace':
      return s.draft.digits === '' ? s : withDraft(s, { digits: s.draft.digits.slice(0, -1) });
    case 'clear':
      return s.draft.digits === '' ? s : withDraft(s, { digits: '' });
    case 'toggleMode':
      return {
        ...withDraft(s, { tagId: null }),
        mode: s.mode === 'expense' ? 'income' : 'expense',
      };
    case 'setMemo':
      return withDraft(s, { memo: a.memo });
    case 'setDate':
      return withDraft(s, { date: a.date });
    case 'setRepeat':
      return withDraft(s, { repeat: a.repeat });
    case 'setSavingsPct':
      return withDraft(s, { savingsPct: clampPct(a.pct) });
    case 'selectTag':
      return withDraft(s, { tagId: a.tagId });
    case 'saveStart':
      // The digits buffer starts empty for the next entry; memo, date and
      // repeat stay until the commit is durable.
      return {
        ...withDraft(s, { digits: '', tagId: null }),
        inflight: [...s.inflight, a.captured],
        nextSeq: Math.max(s.nextSeq, a.captured.seq + 1),
      };
    case 'saveDone': {
      const c = s.inflight.find((x) => x.seq === a.seq);
      if (!c) return s;
      // Reset what the save used, but keep anything changed since the capture
      // (those changes belong to the next entry).
      const d = s.draft;
      return {
        ...s,
        inflight: s.inflight.filter((x) => x !== c),
        draft: {
          ...d,
          memo: d.memo === c.draft.memo ? '' : d.memo,
          date: d.date === c.draft.date ? null : d.date,
          repeat: d.repeat === c.draft.repeat ? 'never' : d.repeat,
        },
        saved: s.saved + 1,
        lastSaved: c,
      };
    }
    case 'saveFailed': {
      const c = s.inflight.find((x) => x.seq === a.seq);
      if (!c) return s;
      // Nothing is lost silently: the tile shows the amount again, in its mode.
      return {
        ...s,
        mode: c.kind,
        inflight: s.inflight.filter((x) => x !== c),
        draft: c.draft,
      };
    }
  }
}

/** The digits the tile shows: the amount being saved until its commit is durable. */
export function displayDigits(s: EntryState): string {
  const last = s.inflight[s.inflight.length - 1];
  return last ? last.digits : s.draft.digits;
}

export function amountOf(digits: string): number {
  return digits === '' ? 0 : Number(digits);
}

/**
 * What ✓ (and Enter) does now: 'save' with a selected tag; with submitOnTag on
 * and an amount, 'pickTag' moves focus to the tags; otherwise nothing.
 */
export function checkAction(s: EntryState, submitOnTag: boolean): 'save' | 'pickTag' | 'none' {
  if (amountOf(s.draft.digits) === 0) return 'none';
  if (s.draft.tagId !== null) return 'save';
  return submitOnTag ? 'pickTag' : 'none';
}

/** Takes the draft for a save, or null when there is nothing to save (amount 0). */
export function capture(s: EntryState, tagId: string, today: LocalDate): Captured | null {
  const amountRupees = amountOf(s.draft.digits);
  if (amountRupees <= 0) return null;
  return {
    seq: s.nextSeq,
    kind: s.mode,
    tagId,
    amountRupees,
    digits: s.draft.digits,
    memo: s.draft.memo.trim(),
    date: s.draft.date ?? today,
    repeat: s.draft.repeat,
    savingsPct: s.mode === 'income' ? s.draft.savingsPct : 0,
    draft: s.draft,
  };
}

// ---------- store ----------

export interface EntryStore {
  getState(): EntryState;
  dispatch(a: EntryAction): void;
  subscribe(l: () => void): () => void;
}

export function createEntryStore(init: EntryState = initialEntryState()): EntryStore {
  let state = init;
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    dispatch(a) {
      const next = entryReducer(state, a);
      if (next === state) return;
      state = next;
      listeners.forEach((l) => l());
    },
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

// ---------- saving ----------

/** The part of the app a save needs (src/state/app.ts). */
export interface EntrySink {
  addEntry(input: {
    kind: Kind;
    tagId: string;
    amountMinor: number;
    date: LocalDate;
    memo?: string;
    savingsPct?: number;
  }): PromiseLike<unknown>;
  addSeries(input: {
    kind: Kind;
    tagId: string;
    amountMinor: number;
    frequency: Frequency;
    startDate: LocalDate;
    memo?: string;
    savingsPct?: number;
  }): PromiseLike<unknown>;
}

/**
 * Saves the current draft under `tagId`. Synchronous up to handing the record
 * to the app; the store learns of the durable commit (or its failure) later.
 * Returns the capture, or null when nothing was saved.
 */
export function saveDraft(
  store: EntryStore,
  sink: EntrySink,
  tagId: string,
  today: LocalDate,
  onDone?: (c: Captured) => void,
): Captured | null {
  const c = capture(store.getState(), tagId, today);
  if (!c) return null;
  store.dispatch({ type: 'saveStart', captured: c });
  const common = {
    kind: c.kind,
    tagId: c.tagId,
    amountMinor: c.amountRupees * 100,
    ...(c.memo ? { memo: c.memo } : {}),
    ...(c.kind === 'income' && c.savingsPct > 0 ? { savingsPct: c.savingsPct } : {}),
  };
  let p: PromiseLike<unknown>;
  try {
    p =
      c.repeat === 'never'
        ? sink.addEntry({ ...common, date: c.date })
        : sink.addSeries({ ...common, frequency: c.repeat, startDate: c.date });
  } catch {
    store.dispatch({ type: 'saveFailed', seq: c.seq });
    return null;
  }
  p.then(
    () => {
      store.dispatch({ type: 'saveDone', seq: c.seq });
      onDone?.(c);
    },
    () => store.dispatch({ type: 'saveFailed', seq: c.seq }),
  );
  return c;
}

/** "₹X after N% saved": the spending part of an income amount, in rupees. */
export function afterSavings(amountRupees: number, pct: number): number {
  return Math.round((amountRupees * (100 - pct)) / 100);
}
