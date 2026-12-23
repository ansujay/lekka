// Occurrences, occurrence/share mode and contributions (docs/core-api.md §5).
import { addDays, addMonthsClamped, daysInMonth, epochDay, epochDayFromYmd, fromEpochDay, ymd } from './dates';
import { PERIOD_RANK, periodDays, periodWeight, periodsPerYear } from './periods';
import type { Period } from './periods';
import type { Frequency, LocalDate, Money, Paise, PeriodType, Series } from './types';

const FREQ_RANK: Readonly<Record<Frequency, number>> = { daily: 0, weekly: 1, monthly: 3, quarterly: 4, yearly: 5 };
const DAY_STEP: Partial<Record<Frequency, number>> = { daily: 1, weekly: 7 };
const MONTH_STEP: Partial<Record<Frequency, number>> = { monthly: 1, quarterly: 3, yearly: 12 };

/** Date of occurrence n (n >= 0), ignoring endDate. */
export function occurrenceDate(s: Series, n: number): LocalDate {
  if (!Number.isInteger(n) || n < 0) throw new RangeError(`Bad occurrence index ${n}`);
  const days = DAY_STEP[s.frequency];
  if (days !== undefined) return addDays(s.startDate, days * n);
  const months = MONTH_STEP[s.frequency];
  if (months !== undefined) return addMonthsClamped(s.startDate, months * n);
  throw new RangeError(`Unknown frequency ${String(s.frequency)}`);
}

/** The effective [lo, hi] window, or null when empty. */
function activeWindow(s: Series, from: LocalDate, to: LocalDate): [LocalDate, LocalDate] | null {
  const lo = from > s.startDate ? from : s.startDate;
  const hi = s.endDate !== undefined && s.endDate < to ? s.endDate : to;
  return hi < lo ? null : [lo, hi];
}

/** First occurrence index whose date is >= lo (lo >= startDate). */
function firstIndexOnOrAfter(s: Series, lo: LocalDate): number {
  const days = DAY_STEP[s.frequency];
  if (days !== undefined) return Math.ceil((epochDay(lo) - epochDay(s.startDate)) / days);
  const months = MONTH_STEP[s.frequency] as number;
  const a = ymd(s.startDate);
  const b = ymd(lo);
  const md = b.y * 12 + b.m - (a.y * 12 + a.m);
  let n = Math.max(0, Math.floor(md / months));
  while (occurrenceDate(s, n) < lo) n++;
  return n;
}

/**
 * The first occurrence on or after `date` (an occurrence falling on `date`
 * counts), or null when the series has none: it ends before `date`.
 * Month-end clamping follows `occurrenceDate`.
 */
export function nextOccurrenceOnOrAfter(s: Series, date: LocalDate): LocalDate | null {
  const d = occurrenceDate(s, firstIndexOnOrAfter(s, date > s.startDate ? date : s.startDate));
  return s.endDate !== undefined && d > s.endDate ? null : d;
}

/** All occurrence dates d with from <= d <= to (and d <= endDate), ascending. */
export function occurrencesBetween(s: Series, from: LocalDate, to: LocalDate): LocalDate[] {
  const w = activeWindow(s, from, to);
  if (!w) return [];
  const [lo, hi] = w;
  const out: LocalDate[] = [];
  const days = DAY_STEP[s.frequency];
  if (days !== undefined) {
    const start = epochDay(s.startDate);
    const end = epochDay(hi);
    for (let e = start + firstIndexOnOrAfter(s, lo) * days; e <= end; e += days) out.push(fromEpochDay(e));
    return out;
  }
  for (let n = firstIndexOnOrAfter(s, lo); ; n++) {
    const d = occurrenceDate(s, n);
    if (d > hi) break;
    out.push(d);
  }
  return out;
}

export function countOccurrences(s: Series, from: LocalDate, to: LocalDate): number {
  const w = activeWindow(s, from, to);
  if (!w) return 0;
  const days = DAY_STEP[s.frequency];
  if (days !== undefined) {
    const [lo, hi] = w;
    const start = epochDay(s.startDate);
    const first = Math.ceil((epochDay(lo) - start) / days);
    const last = Math.floor((epochDay(hi) - start) / days);
    return Math.max(0, last - first + 1);
  }
  return occurrencesBetween(s, from, to).length;
}

/** Days in [from, to] on which the series is active. */
export function activeDays(s: Series, from: LocalDate, to: LocalDate): number {
  const w = activeWindow(s, from, to);
  return w ? epochDay(w[1]) - epochDay(w[0]) + 1 : 0;
}

export type ContributionMode = 'occurrence' | 'share';

export function contributionMode(f: Frequency, t: PeriodType): ContributionMode {
  return PERIOD_RANK[t] >= FREQ_RANK[f] ? 'occurrence' : 'share';
}

const OPY: Readonly<Record<Frequency, number>> = {
  daily: 365,
  weekly: 365 / 7,
  monthly: 12,
  quarterly: 4,
  yearly: 1,
};

/** Brief §6.2 constants. */
export function occurrencesPerYear(f: Frequency): number {
  const v = OPY[f];
  if (v === undefined) throw new RangeError(`Unknown frequency ${String(f)}`);
  return v;
}

/** amountMinor × occurrencesPerYear(f) / periodsPerYear(t). */
export function nominalShare(amountMinor: Paise, f: Frequency, t: PeriodType): Money {
  return (amountMinor * occurrencesPerYear(f)) / periodsPerYear(t);
}

/** A series' contribution to a period, in paise at full precision. */
export function seriesContribution(s: Series, p: Period): Money {
  return contributionOf(compileSeries(s), compilePeriod(p));
}

// ---------------------------------------------------------------------------
// Internal fast path. Range functions evaluate (period × series) pairs
// thousands of times, so both sides are pre-parsed into integers once.

/** A series reduced to numbers. Internal. */
export interface SeriesCalc {
  readonly series: Series;
  readonly startE: number;
  /** Inclusive end epoch day, Infinity when ongoing. */
  readonly endE: number;
  readonly rank: number;
  readonly opy: number;
  /** Days between occurrences for daily/weekly, else 0. */
  readonly dayStep: number;
  /** Months between occurrences for monthly/quarterly/yearly, else 0. */
  readonly monthStep: number;
  readonly anchorMonth: number; // y × 12 + (m − 1)
  readonly anchorDay: number;
}

/** A period reduced to numbers. Internal. */
export interface PeriodCalc {
  readonly period: Period;
  readonly rank: number;
  readonly startE: number;
  readonly endE: number;
  readonly days: number;
  readonly weight: number;
  readonly ppy: number;
  readonly startMonth: number;
  readonly endMonth: number;
}

export function compileSeries(s: Series): SeriesCalc {
  const { y, m, d } = ymd(s.startDate);
  return {
    series: s,
    startE: epochDay(s.startDate),
    endE: s.endDate === undefined ? Infinity : epochDay(s.endDate),
    rank: FREQ_RANK[s.frequency],
    opy: occurrencesPerYear(s.frequency),
    dayStep: DAY_STEP[s.frequency] ?? 0,
    monthStep: MONTH_STEP[s.frequency] ?? 0,
    anchorMonth: y * 12 + m - 1,
    anchorDay: d,
  };
}

export function compilePeriod(p: Period): PeriodCalc {
  const a = ymd(p.start);
  const b = ymd(p.end);
  return {
    period: p,
    rank: PERIOD_RANK[p.type],
    startE: epochDay(p.start),
    endE: epochDay(p.end),
    days: periodDays(p),
    weight: periodWeight(p),
    ppy: periodsPerYear(p.type),
    startMonth: a.y * 12 + a.m - 1,
    endMonth: b.y * 12 + b.m - 1,
  };
}

/** True when the period counts occurrences of this series. */
export function isOccurrenceMode(cs: SeriesCalc, cp: PeriodCalc): boolean {
  return cp.rank >= cs.rank;
}

/** Number of occurrences of the series in the period (any mode). */
export function occurrenceCountOf(cs: SeriesCalc, cp: PeriodCalc): number {
  const lo = cs.startE > cp.startE ? cs.startE : cp.startE;
  const hi = cs.endE < cp.endE ? cs.endE : cp.endE;
  if (hi < lo) return 0;
  if (cs.dayStep > 0) {
    const first = Math.ceil((lo - cs.startE) / cs.dayStep);
    const last = Math.floor((hi - cs.startE) / cs.dayStep);
    return last >= first ? last - first + 1 : 0;
  }
  let count = 0;
  const from = cp.startMonth > cs.anchorMonth ? cp.startMonth : cs.anchorMonth;
  for (let mi = from; mi <= cp.endMonth; mi++) {
    if ((mi - cs.anchorMonth) % cs.monthStep !== 0) continue;
    const y = Math.floor(mi / 12);
    const m = mi - y * 12 + 1;
    const dim = daysInMonth(y, m);
    const e = epochDayFromYmd(y, m, cs.anchorDay < dim ? cs.anchorDay : dim);
    if (e >= lo && e <= hi) count++;
  }
  return count;
}

/** seriesContribution on pre-parsed values. */
export function contributionOf(cs: SeriesCalc, cp: PeriodCalc): Money {
  const s = cs.series;
  if (cp.rank >= cs.rank) return s.amountMinor * occurrenceCountOf(cs, cp);
  const lo = cs.startE > cp.startE ? cs.startE : cp.startE;
  const hi = cs.endE < cp.endE ? cs.endE : cp.endE;
  if (hi < lo) return 0;
  const active = hi - lo + 1;
  return (((s.amountMinor * cs.opy) / cp.ppy) * cp.weight * active) / cp.days;
}
