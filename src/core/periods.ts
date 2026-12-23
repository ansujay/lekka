// The six period types (docs/core-api.md §4).
import type { Moment } from './clock';
import {
  daysInMonth,
  epochDay,
  epochDayFromYmd,
  fromEpochDay,
  fromYmd,
  isLocalDate,
  isoWeekdayOfEpochDay,
  ymd,
} from './dates';
import { PERIOD_TYPES } from './types';
import type { LocalDate, PeriodType } from './types';

export interface Period {
  readonly type: PeriodType;
  readonly start: LocalDate;
  readonly end: LocalDate;
  /** `${type}:${start}`. */
  readonly key: string;
}

function make(type: PeriodType, start: LocalDate, end: LocalDate): Period {
  return { type, start, end, key: `${type}:${start}` };
}

function assertType(type: PeriodType): void {
  if (!PERIOD_TYPES.includes(type)) throw new RangeError(`Unknown period type: ${String(type)}`);
}

/** Epoch day of the first Monday on or after 1 January of `y`. */
function firstMonday(y: number): number {
  const jan1 = epochDayFromYmd(y, 1, 1);
  const wd = isoWeekdayOfEpochDay(jan1);
  return jan1 + ((8 - wd) % 7);
}

function fortnightContaining(e: number, year: number): [number, number] {
  let y = year;
  let m1 = firstMonday(y);
  if (e < m1) {
    y -= 1;
    m1 = firstMonday(y);
  }
  const k = Math.floor((e - m1) / 14);
  const start = m1 + 14 * k;
  const end = Math.min(start + 13, firstMonday(y + 1) - 1);
  return [start, end];
}

/** The period of `type` that contains `date`. */
export function periodContaining(type: PeriodType, date: LocalDate): Period {
  switch (type) {
    case 'D':
      return make('D', date, date);
    case 'W': {
      const e = epochDay(date);
      const s = e - (isoWeekdayOfEpochDay(e) - 1);
      return make('W', fromEpochDay(s), fromEpochDay(s + 6));
    }
    case '2W': {
      const [s, en] = fortnightContaining(epochDay(date), ymd(date).y);
      return make('2W', fromEpochDay(s), fromEpochDay(en));
    }
    case 'M': {
      const { y, m } = ymd(date);
      return make('M', fromYmd(y, m, 1), fromYmd(y, m, daysInMonth(y, m)));
    }
    case '3M': {
      const { y, m } = ymd(date);
      const qm = Math.floor((m - 1) / 3) * 3 + 1;
      return make('3M', fromYmd(y, qm, 1), fromYmd(y, qm + 2, daysInMonth(y, qm + 2)));
    }
    case 'Y': {
      const { y } = ymd(date);
      return make('Y', fromYmd(y, 1, 1), fromYmd(y, 12, 31));
    }
    default:
      assertType(type);
      throw new RangeError(`Unknown period type: ${String(type)}`);
  }
}

export function prevPeriod(p: Period): Period {
  return periodContaining(p.type, fromEpochDay(epochDay(p.start) - 1));
}

export function nextPeriod(p: Period): Period {
  return periodContaining(p.type, fromEpochDay(epochDay(p.end) + 1));
}

/** Parses a key. Throws RangeError if malformed or not that type's period start. */
export function periodFromKey(key: string): Period {
  if (typeof key !== 'string') throw new RangeError('Bad period key');
  const i = key.indexOf(':');
  if (i < 0) throw new RangeError(`Bad period key: ${key}`);
  const type = key.slice(0, i) as PeriodType;
  const date = key.slice(i + 1);
  if (!PERIOD_TYPES.includes(type) || !isLocalDate(date)) throw new RangeError(`Bad period key: ${key}`);
  const p = periodContaining(type, date);
  if (p.start !== date) throw new RangeError(`Not a period start: ${key}`);
  return p;
}

export function periodKey(type: PeriodType, date: LocalDate): string {
  return periodContaining(type, date).key;
}

export function periodDays(p: Period): number {
  return epochDay(p.end) - epochDay(p.start) + 1;
}

export function periodContains(p: Period, date: LocalDate): boolean {
  return p.start <= date && date <= p.end;
}

/** Every period of `type` from the one containing `from` to the one containing `to`, ascending. */
export function periodsBetween(type: PeriodType, from: LocalDate, to: LocalDate): Period[] {
  const out: Period[] = [];
  let p = periodContaining(type, from);
  while (p.start <= to) {
    out.push(p);
    // Stop before stepping past `to`: the next period may lie outside the supported range.
    if (p.end >= to) break;
    p = nextPeriod(p);
  }
  return out;
}

const PER_YEAR: Readonly<Record<PeriodType, number>> = {
  D: 365,
  W: 365 / 7,
  '2W': 365 / 14,
  M: 12,
  '3M': 4,
  Y: 1,
};

/** Brief §6.1 constants. */
export function periodsPerYear(type: PeriodType): number {
  assertType(type);
  return PER_YEAR[type];
}

/** 1 for every period except a 2W stub, which is periodDays / 14. */
export function periodWeight(p: Period): number {
  return p.type === '2W' ? periodDays(p) / 14 : 1;
}

/** Fraction of the period still remaining, by the clock (§6.4). */
export function fractionRemaining(p: Period, m: Moment): number {
  const days = periodDays(p);
  const elapsed = epochDay(m.today) - epochDay(p.start) + m.dayFraction;
  const r = (days - elapsed) / days;
  return r <= 0 ? 0 : r >= 1 ? 1 : r;
}

/** -1 if the period ends before today, 0 if it contains today, 1 if it starts after today. */
export function periodPosition(p: Period, today: LocalDate): -1 | 0 | 1 {
  if (p.end < today) return -1;
  if (p.start > today) return 1;
  return 0;
}

/** Internal: rank of a period type by length (D 0 … Y 5). */
export const PERIOD_RANK: Readonly<Record<PeriodType, number>> = { D: 0, W: 1, '2W': 2, M: 3, '3M': 4, Y: 5 };
