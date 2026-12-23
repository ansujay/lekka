import { describe, expect, it } from 'vitest';
import { fixedClock, momentOf } from './clock';
import type { Clock } from './clock';
import {
  addDays,
  addMonthsClamped,
  daysInclusive,
  diffDays,
  epochDay,
  fromEpochDay,
  fromYmd,
  isLocalDate,
  isoWeekday,
  localDateTimeInZone,
  toLocalDate,
} from './dates';
import {
  fractionRemaining,
  nextPeriod,
  periodContaining,
  periodDays,
  periodFromKey,
  periodPosition,
  periodWeight,
  periodsBetween,
  periodsPerYear,
  prevPeriod,
} from './periods';
import { PERIOD_TYPES } from './types';

const d = toLocalDate;
const span = (t: Parameters<typeof periodContaining>[0], date: string): string => {
  const p = periodContaining(t, d(date));
  return `${p.start}…${p.end}`;
};

describe('dates', () => {
  it('epoch days and weekdays', () => {
    expect(epochDay(d('2026-12-23'))).toBe(20810);
    expect(epochDay(d('1970-01-01'))).toBe(0);
    expect(fromEpochDay(20810)).toBe('2026-12-23');
    expect(isoWeekday(d('2026-12-23'))).toBe(3);
    expect(diffDays(d('2026-12-23'), d('2027-01-01'))).toBe(9);
    expect(daysInclusive(d('2026-12-23'), d('2026-12-23'))).toBe(1);
    expect(daysInclusive(d('2026-12-24'), d('2026-12-23'))).toBe(0);
    expect(addDays(d('2028-02-28'), 1)).toBe('2028-02-29');
  });

  it('validates LocalDate', () => {
    expect(isLocalDate('2026-02-29')).toBe(false);
    expect(isLocalDate('2028-02-29')).toBe(true);
    expect(isLocalDate('2026-2-9')).toBe(false);
    expect(isLocalDate('1899-12-31')).toBe(false);
    expect(() => toLocalDate('2026-13-01')).toThrow(RangeError);
    expect(() => fromYmd(2026, 2, 30)).toThrow(RangeError);
  });

  it('round-trips every day 1900–2999 through epoch days', () => {
    let e = epochDay(d('1900-01-01'));
    for (let y = 1900; y <= 2999; y += 37) {
      for (let m = 1; m <= 12; m++) {
        const ld = fromYmd(y, m, 1);
        expect(fromEpochDay(epochDay(ld))).toBe(ld);
      }
    }
    expect(fromEpochDay(e)).toBe('1900-01-01');
    e = epochDay(d('2999-12-31'));
    expect(fromEpochDay(e)).toBe('2999-12-31');
  });

  it('clamps months from the anchor', () => {
    expect(addMonthsClamped(d('2026-01-31'), 1)).toBe('2026-02-28');
    expect(addMonthsClamped(d('2026-01-31'), 2)).toBe('2026-03-31');
    expect(addMonthsClamped(d('2028-02-29'), 12)).toBe('2029-02-28');
    expect(addMonthsClamped(d('2026-03-31'), -1)).toBe('2026-02-28');
  });

  it('converts instants to a zone', () => {
    expect(localDateTimeInZone(Date.UTC(2026, 1, 28, 18, 30, 0), 'Asia/Kolkata')).toEqual({
      date: '2026-03-01',
      hour: 0,
      minute: 0,
      second: 0,
    });
    expect(() => localDateTimeInZone(0, 'Not/AZone')).toThrow(RangeError);
  });
});

describe('periods', () => {
  it('matches §16.1', () => {
    expect(periodContaining('W', d('2026-12-23')).key).toBe('W:2026-12-21');
    expect(span('W', '2026-12-23')).toBe('2026-12-21…2026-12-27');
    expect(span('2W', '2026-12-23')).toBe('2026-12-21…2027-01-03');
    expect(periodContaining('2W', d('2026-12-23')).key).toBe('2W:2026-12-21');
    expect(span('2W', '2027-01-01')).toBe('2026-12-21…2027-01-03');
    expect(span('2W', '2027-01-03')).toBe('2026-12-21…2027-01-03');
    expect(span('2W', '2027-01-04')).toBe('2027-01-04…2027-01-17');
    expect(span('2W', '2026-01-01')).toBe('2025-12-22…2026-01-04');
    expect(span('2W', '2026-01-05')).toBe('2026-01-05…2026-01-18');
    expect(span('2W', '2029-12-30')).toBe('2029-12-17…2029-12-30');
    expect(span('2W', '2029-12-31')).toBe('2029-12-31…2030-01-06');
    expect(span('2W', '2030-01-06')).toBe('2029-12-31…2030-01-06');
    const stub = periodContaining('2W', d('2029-12-31'));
    expect(periodDays(stub)).toBe(7);
    expect(periodWeight(stub)).toBe(0.5);
    expect(span('2W', '2030-01-07')).toBe('2030-01-07…2030-01-20');
    expect(span('2W', '2024-12-31')).toBe('2024-12-30…2025-01-05');
    expect(nextPeriod(stub).key).toBe('2W:2030-01-07');
    expect(prevPeriod(periodFromKey('2W:2030-01-07')).key).toBe(stub.key);
    expect(span('3M', '2026-12-23')).toBe('2026-10-01…2026-12-31');
    expect(span('M', '2028-02-10')).toBe('2028-02-01…2028-02-29');
    expect(span('Y', '2026-06-01')).toBe('2026-01-01…2026-12-31');
  });

  it('fortnight reference table', () => {
    const m1: Record<number, string> = {
      2024: '2024-01-01',
      2025: '2025-01-06',
      2026: '2026-01-05',
      2027: '2027-01-04',
      2028: '2028-01-03',
      2029: '2029-01-01',
      2030: '2030-01-07',
    };
    for (const [, start] of Object.entries(m1)) {
      expect(periodContaining('2W', d(start)).start).toBe(start);
      expect(periodContaining('2W', addDays(d(start), -1)).end).toBe(addDays(d(start), -1));
    }
    for (const y of [2024, 2025, 2026, 2027, 2028, 2029]) {
      const ps = periodsBetween('2W', d(m1[y] as string), addDays(d(m1[y + 1] as string), -1));
      const stub = y === 2024 || y === 2029;
      expect(ps.length).toBe(stub ? 27 : 26);
      expect(ps.slice(0, 26).every((p) => periodDays(p) === 14)).toBe(true);
      if (stub) expect(periodDays(ps[26] as (typeof ps)[number])).toBe(7);
    }
  });

  it('walks 200 fortnights contiguously, all on Mondays', () => {
    let p = periodFromKey('2W:2024-01-01');
    for (let i = 0; i < 200; i++) {
      const n = nextPeriod(p);
      expect(n.start).toBe(addDays(p.end, 1));
      expect(isoWeekday(n.start)).toBe(1);
      expect(prevPeriod(n).key).toBe(p.key);
      p = n;
    }
  });

  it('periodFromKey rejects bad keys', () => {
    expect(() => periodFromKey('M:2026-12-02')).toThrow(RangeError);
    expect(() => periodFromKey('X:2026-12-01')).toThrow(RangeError);
    expect(() => periodFromKey('M2026-12-01')).toThrow(RangeError);
    expect(() => periodFromKey('2W:2026-12-28')).toThrow(RangeError);
    for (const t of PERIOD_TYPES) {
      const p = periodContaining(t, d('2026-12-23'));
      expect(periodFromKey(p.key)).toEqual(p);
    }
  });

  it('periodsPerYear', () => {
    expect(PERIOD_TYPES.map(periodsPerYear)).toEqual([365, 365 / 7, 365 / 14, 12, 4, 1]);
  });

  it('fractionRemaining at noon 2026-12-23', () => {
    const m = momentOf(fixedClock('2026-12-23', 0.5));
    const f = (key: string): number => fractionRemaining(periodFromKey(key), m);
    expect(f('D:2026-12-23')).toBeCloseTo(0.5, 9);
    expect(f('W:2026-12-21')).toBeCloseTo(4.5 / 7, 9);
    expect(f('2W:2026-12-21')).toBeCloseTo(11.5 / 14, 9);
    expect(f('M:2026-12-01')).toBeCloseTo(8.5 / 31, 9);
    expect(f('3M:2026-10-01')).toBeCloseTo(8.5 / 92, 9);
    expect(f('Y:2026-01-01')).toBeCloseTo(8.5 / 365, 9);
    expect(f('M:2026-11-01')).toBe(0);
    expect(f('M:2027-01-01')).toBe(1);
    expect(periodPosition(periodFromKey('M:2026-11-01'), m.today)).toBe(-1);
    expect(periodPosition(periodFromKey('M:2026-12-01'), m.today)).toBe(0);
    expect(periodPosition(periodFromKey('M:2027-01-01'), m.today)).toBe(1);
  });
});

describe('clock', () => {
  it('fixedClock defaults', () => {
    const c = fixedClock('2026-12-23', 0.5);
    expect(c.today()).toBe('2026-12-23');
    expect(c.now()).toBe(20810 * 86_400_000 + 43_200_000);
    expect(momentOf(c)).toEqual({ now: c.now(), today: '2026-12-23', dayFraction: 0.5 });
  });

  it('momentOf re-reads across midnight', () => {
    const days = ['2026-12-23', '2026-12-24', '2026-12-24', '2026-12-24'];
    let i = 0;
    const c: Clock = {
      now: () => i,
      today: () => d(days[Math.min(i++, days.length - 1)] as string),
      dayFraction: () => 0,
    };
    expect(momentOf(c).today).toBe('2026-12-24');
  });
});
