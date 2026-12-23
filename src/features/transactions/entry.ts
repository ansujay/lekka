// The entry engine (BRIEF §7.1): a pure reducer plus a tiny synchronous store.
//
// Key presses are applied to the store synchronously, on pointerdown, so a
// tag tap that follows the last digit always reads every digit, whatever React
// has or has not rendered yet. A save captures the draft at once and hands it
// to the app (optimistic, then a strict commit). The tile keeps showing the
// saved amount until the commit is durable; digits typed meanwhile go into the
// next entry and appear when the tile resets.
//
// The draft itself starts afresh the moment a save is captured: memo, date and
// repeat belong to the entry they were set for, so a second save made while
// the first is still committing can never inherit them (an inherited repeat
// would silently create a second Series). A failed commit puts its draft back
// unless the next entry has been started, which is then left alone; the app
// reports the failed write either way (src/App.tsx, StorageAlert).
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
  /** Number of failed saves, and the most recent one. */
  readonly failed: number;
  readonly lastFailed: Captured | null;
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
    failed: 0,
    lastFailed: null,
  };
}

function clampPct(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, Math.round(n)));
}

/** Nothing of a next entry has been started. The savings split is not part of that. */
export function isUntouched(d: Draft): boolean {
  return d.digits === '' && d.memo === '' && d.date === null && d.repeat === 'never' && d.tagId === null;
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
      // The next entry starts clean at once. Only the income split carries over
      // (it stays for the session). The tile goes on showing the captured
      // amount until the commit is durable (displayDigits).
      return {
        ...s,
        draft: { ...EMPTY_DRAFT, savingsPct: s.draft.savingsPct },
        inflight: [...s.inflight, a.captured],
        nextSeq: Math.max(s.nextSeq, a.captured.seq + 1),
      };
    case 'saveDone': {
      const c = s.inflight.find((x) => x.seq === a.seq);
      if (!c) return s;
      // The draft already belongs to the next entry: leave it alone.
      return {
        ...s,
        inflight: s.inflight.filter((x) => x !== c),
        saved: s.saved + 1,
        lastSaved: c,
      };
    }
    case 'saveFailed': {
      const c = s.inflight.find((x) => x.seq === a.seq);
      if (!c) return s;
      const base = {
        ...s,
        inflight: s.inflight.filter((x) => x !== c),
        failed: s.failed + 1,
        lastFailed: c,
      };
      // Put the amount back on the tile, in its mode, for another try. But
      // never over a next entry that has been started: those digits were typed
      // after the save and must not vanish (the app says the write failed).
      return isUntouched(s.draft) ? { ...base, mode: c.kind, draft: c.draft } : base;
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
  onFailed?: (c: Captured) => void,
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
    onFailed?.(c);
    return null;
  }
  p.then(
    () => {
      store.dispatch({ type: 'saveDone', seq: c.seq });
      onDone?.(c);
    },
    () => {
      store.dispatch({ type: 'saveFailed', seq: c.seq });
      onFailed?.(c);
    },
  );
  return c;
}

/**
 * A click this soon after a key's own pointerup is the same press, which
 * pointerdown has already handled. Measured from the release, not the press,
 * so a key held down for any length of time still counts once.
 */
export const SAME_PRESS_MS = 700;

/**
 * True when a click at `clickAt` belongs to the pointer press released at
 * `upAt` (event timestamps). Keyboard and VoiceOver activation arrive as a
 * click with no release just before it, and must act.
 */
export function isSamePress(upAt: number | null, clickAt: number): boolean {
  return upAt !== null && clickAt - upAt >= 0 && clickAt - upAt < SAME_PRESS_MS;
}

/** "₹X after N% saved": the spending part of an income amount, in rupees. */
export function afterSavings(amountRupees: number, pct: number): number {
  return Math.round((amountRupees * (100 - pct)) / 100);
}
