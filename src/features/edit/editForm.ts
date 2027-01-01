// Edit Transaction's form model (BRIEF §7.5), pure so the rules are unit-tested:
// what changed, whether the form can be saved, which patch to write, and
// whether a series edit must ask "All occurrences" or "From a date onward".
import { addDays, isLocalDate, maxDate, minDate } from '../../core/dates';
import { roundRupees, rupeesToPaise } from '../../core/money';
import { nextOccurrenceOnOrAfter } from '../../core/recurrence';
import type { EntryPatch, Patch, SeriesInput } from '../../core/ops';
import type { Entry, Frequency, Kind, LocalDate, Paise, Series } from '../../core/types';

export const AMOUNT_MAX_DIGITS = 9;

export interface EditForm {
  readonly tagId: string | null;
  readonly memo: string;
  /** One-off: the date. Series: the start date. */
  readonly date: string;
  /** Series only: '' means no end date. */
  readonly endDate: string;
  /** Series only. */
  readonly frequency: Frequency;
  /** Whole rupees as typed (digits only). */
  readonly amount: string;
  /** Income only, 0–100. */
  readonly savingsPct: number;
  /** One-off: remove the saved location. */
  readonly dropPlace: boolean;
}

export type EditRecord = { readonly type: 'entry'; readonly entry: Entry } | { readonly type: 'series'; readonly series: Series };

export function formOf(r: EditRecord): EditForm {
  if (r.type === 'entry') {
    const e = r.entry;
    return {
      tagId: e.tagId,
      memo: e.memo ?? '',
      date: e.date,
      endDate: '',
      frequency: 'monthly',
      amount: String(roundRupees(e.amountMinor)),
      savingsPct: e.savingsPct ?? 0,
      dropPlace: false,
    };
  }
  const s = r.series;
  return {
    tagId: s.tagId,
    memo: s.memo ?? '',
    date: s.startDate,
    endDate: s.endDate ?? '',
    frequency: s.frequency,
    amount: String(roundRupees(s.amountMinor)),
    savingsPct: s.savingsPct ?? 0,
    dropPlace: false,
  };
}

export function kindOf(r: EditRecord): Kind {
  return r.type === 'entry' ? r.entry.kind : r.series.kind;
}

/** Keeps only digits, without leading zeros, at most AMOUNT_MAX_DIGITS. */
export function cleanAmount(text: string): string {
  const digits = text.replace(/\D+/g, '').replace(/^0+(?=\d)/, '');
  return digits.slice(0, AMOUNT_MAX_DIGITS);
}

export function sameForm(a: EditForm, b: EditForm, kind: Kind, type: EditRecord['type']): boolean {
  return (
    a.tagId === b.tagId &&
    a.memo.trim() === b.memo.trim() &&
    a.date === b.date &&
    a.amount === b.amount &&
    a.dropPlace === b.dropPlace &&
    (kind === 'expense' || a.savingsPct === b.savingsPct) &&
    (type === 'entry' || (a.endDate === b.endDate && a.frequency === b.frequency))
  );
}

export type Problem = 'tag' | 'amount' | 'date' | 'endDate';

export const PROBLEM_TEXT: Readonly<Record<Problem, string>> = {
  tag: 'Choose a tag.',
  amount: 'Enter an amount.',
  date: 'Choose a date.',
  endDate: 'End Date cannot be before Start Date.',
};

/** The first thing stopping a save, or null. */
export function problemOf(f: EditForm, type: EditRecord['type']): Problem | null {
  if (f.tagId === null) return 'tag';
  if (!/^\d+$/.test(f.amount) || Number(f.amount) < 1) return 'amount';
  if (!isLocalDate(f.date)) return 'date';
  if (type === 'series' && f.endDate !== '') {
    if (!isLocalDate(f.endDate) || f.endDate < f.date) return 'endDate';
  }
  return null;
}

/** The stored amount: the original paise if the rupee field was not touched. */
function amountPaise(f: EditForm, initial: EditForm, original: Paise): Paise {
  return f.amount === initial.amount ? original : rupeesToPaise(Number(f.amount));
}

/** Patch for a one-off: only the fields that changed. */
export function entryPatch(e: Entry, initial: EditForm, f: EditForm): EntryPatch {
  const p: EntryPatch = {};
  if (f.tagId !== null && f.tagId !== e.tagId) p.tagId = f.tagId;
  const memo = f.memo.trim();
  if (memo !== (e.memo ?? '')) p.memo = memo === '' ? undefined : memo;
  if (f.date !== e.date && isLocalDate(f.date)) p.date = f.date;
  const amount = amountPaise(f, initial, e.amountMinor);
  if (amount !== e.amountMinor) p.amountMinor = amount;
  if (e.kind === 'income' && f.savingsPct !== (e.savingsPct ?? 0)) {
    p.savingsPct = f.savingsPct === 0 ? undefined : f.savingsPct;
  }
  if (f.dropPlace) p.place = undefined;
  return p;
}

export interface SeriesPlan {
  /** Edits that always apply to the whole series (tag, memo, split, dates). */
  readonly whole: Patch<Omit<SeriesInput, 'kind' | 'amountMinor' | 'frequency'>>;
  /** Amount / frequency changes. Empty when neither changed. */
  readonly changes: { amountMinor?: Paise; frequency?: Frequency };
  /**
   * True when amount or frequency changed on a series that started before
   * today: the user must choose "All occurrences" or "From a date onward".
   */
  readonly ask: boolean;
}

export function seriesPlan(s: Series, initial: EditForm, f: EditForm, today: LocalDate): SeriesPlan {
  const whole: SeriesPlan['whole'] = {};
  if (f.tagId !== null && f.tagId !== s.tagId) whole.tagId = f.tagId;
  const memo = f.memo.trim();
  if (memo !== (s.memo ?? '')) whole.memo = memo === '' ? undefined : memo;
  if (f.date !== s.startDate && isLocalDate(f.date)) whole.startDate = f.date;
  if (f.endDate !== (s.endDate ?? '')) {
    if (f.endDate === '') whole.endDate = undefined;
    else if (isLocalDate(f.endDate)) whole.endDate = f.endDate;
  }
  if (s.kind === 'income' && f.savingsPct !== (s.savingsPct ?? 0)) {
    whole.savingsPct = f.savingsPct === 0 ? undefined : f.savingsPct;
  }
  const changes: { amountMinor?: Paise; frequency?: Frequency } = {};
  const amount = amountPaise(f, initial, s.amountMinor);
  if (amount !== s.amountMinor) changes.amountMinor = amount;
  if (f.frequency !== s.frequency) changes.frequency = f.frequency;
  const changed = changes.amountMinor !== undefined || changes.frequency !== undefined;
  // Ask only if, as edited, the series has occurrences before today.
  const start = whole.startDate ?? s.startDate;
  return { whole, changes, ask: changed && start < today };
}

/**
 * The default "From" date (decisions #15): the series' next due date, the
 * first occurrence on or after today (today itself when one falls today),
 * kept inside the series (after its start, not after its end). When the
 * series has no occurrence left, it falls back to today under the same
 * limits. `start` and `end` are the form's values; `frequency` is the
 * series' stored one.
 */
export function defaultFrom(start: LocalDate, end: LocalDate | null, today: LocalDate, frequency: Frequency): LocalDate {
  const probe = { startDate: start, frequency } as Series;
  const next = nextOccurrenceOnOrAfter(end ? { ...probe, endDate: end } : probe, today);
  return clampFrom(next ?? today, start, end);
}

/** `d` kept inside the series: after its start, not after its end. */
export function clampFrom(d: LocalDate, start: LocalDate, end: LocalDate | null): LocalDate {
  const lo = maxDate(d, addDays(start, 1));
  return end ? minDate(lo, end) : lo;
}

export type FromProblem = 'beforeStart' | 'afterEnd' | 'invalid';

export const FROM_PROBLEM_TEXT: Readonly<Record<FromProblem, string>> = {
  invalid: 'Choose a date.',
  beforeStart: 'Choose a date after the start date, or All Occurrences.',
  afterEnd: 'Choose a date on or before the End Date.',
};

/** Why a "From" date cannot be used, or null. */
export function fromProblem(from: string, start: LocalDate, end: LocalDate | null): FromProblem | null {
  if (!isLocalDate(from)) return 'invalid';
  if (from <= start) return 'beforeStart';
  if (end && from > end) return 'afterEnd';
  return null;
}

/** Spending part of an income for the split boxes, in whole rupees. */
export function spendingRupees(amountRupees: number, pct: number): number {
  return Math.round((amountRupees * (100 - pct)) / 100);
}

/** End Date for "Set End Date instead": today, but never before the start. */
export function suggestedEnd(start: string, today: LocalDate): LocalDate {
  return isLocalDate(start) ? maxDate(start, today) : today;
}
