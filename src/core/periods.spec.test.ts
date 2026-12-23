// Independent spec tests for periods.ts (docs/core-api.md §4, §16.1, decisions #1).
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  fractionRemaining, nextPeriod, periodContaining, periodContains, periodDays, periodFromKey, periodKey,
  periodPosition, periodWeight, periodsBetween, periodsPerYear, prevPeriod,
} from './periods';
import type { Period } from './periods';
import { addDays, diffDays, fromEpochDay, isoWeekday } from './dates';
import { fixedClock, momentOf } from './clock';
import { PERIOD_TYPES } from './types';
import type { PeriodType } from './types';
import { d } from './__spec__/fixtures';

const span = (p: Period): [string, string, string] => [p.start, p.end, p.key];

describe('periodContaining: basic types', () => {
  it.each<[PeriodType, string, string, string, string]>([
    ['D', '2026-12-23', '2026-12-23', '2026-12-23', 'D:2026-12-23'],
    ['W', '2026-12-23', '2026-12-21', '2026-12-27', 'W:2026-12-21'],
    ['W', '2026-12-21', '2026-12-21', '2026-12-27', 'W:2026-12-21'], // Monday itself
    ['W', '2026-12-27', '2026-12-21', '2026-12-27', 'W:2026-12-21'], // Sunday belongs to the week before
    ['W', '2027-01-01', '2026-12-28', '2027-01-03', 'W:2026-12-28'], // week spanning the year end
    ['M', '2026-12-23', '2026-12-01', '2026-12-31', 'M:2026-12-01'],
    ['M', '2028-02-10', '2028-02-01', '2028-02-29', 'M:2028-02-01'],
    ['M', '2026-02-10', '2026-02-01', '2026-02-28', 'M:2026-02-01'],
    ['3M', '2026-12-23', '2026-10-01', '2026-12-31', '3M:2026-10-01'],
    ['3M', '2026-01-01', '2026-01-01', '2026-03-31', '3M:2026-01-01'],
    ['3M', '2026-03-31', '2026-01-01', '2026-03-31', '3M:2026-01-01'],
    ['3M', '2026-04-01', '2026-04-01', '2026-06-30', '3M:2026-04-01'],
    ['3M', '2026-09-30', '2026-07-01', '2026-09-30', '3M:2026-07-01'],
    ['Y', '2026-12-23', '2026-01-01', '2026-12-31', 'Y:2026-01-01'],
  ])('%s containing %s = %s … %s', (t, date, start, end, key) => {
    expect(span(periodContaining(t, d(date)))).toEqual([start, end, key]);
    expect(periodContaining(t, d(date)).type).toBe(t);
    expect(periodKey(t, d(date))).toBe(key);
  });
});

describe('fortnights (decisions #1)', () => {
  it.each([
    // §16.1 reference cases
    ['2026-12-23', '2026-12-21', '2027-01-03'],
    ['2027-01-01', '2026-12-21', '2027-01-03'], // 1–3 Jan 2027 belong to 2026's last fortnight
    ['2027-01-03', '2026-12-21', '2027-01-03'],
    ['2027-01-04', '2027-01-04', '2027-01-17'],
    ['2026-01-01', '2025-12-22', '2026-01-04'],
    ['2026-01-05', '2026-01-05', '2026-01-18'],
    ['2029-12-30', '2029-12-17', '2029-12-30'],
    ['2029-12-31', '2029-12-31', '2030-01-06'], // 2029 stub
    ['2030-01-06', '2029-12-31', '2030-01-06'],
    ['2030-01-07', '2030-01-07', '2030-01-20'],
    ['2024-12-31', '2024-12-30', '2025-01-05'], // 2024 stub
    ['2025-01-05', '2024-12-30', '2025-01-05'],
    ['2025-01-06', '2025-01-06', '2025-01-19'],
    // derived independently: M1(2028) = Mon 2028-01-03, so 1–2 Jan 2028 are in 2027's last fortnight,
    // which starts M1(2027) + 14·25 = 2027-01-04 + 350 = 2027-12-20.
    ['2028-01-01', '2027-12-20', '2028-01-02'],
    ['2028-01-02', '2027-12-20', '2028-01-02'],
    ['2028-01-03', '2028-01-03', '2028-01-16'],
    // 2028 (leap) has 52 Monday-weeks: last fortnight 2028-12-18 … 2028-12-31, then M1(2029) = 2029-01-01.
    ['2028-12-31', '2028-12-18', '2028-12-31'],
    ['2029-01-01', '2029-01-01', '2029-01-14'],
    ['2024-01-01', '2024-01-01', '2024-01-14'],
    ['2023-12-31', '2023-12-18', '2023-12-31'],
  ])('2W containing %s = %s … %s', (date, start, end) => {
    const p = periodContaining('2W', d(date));
    expect([p.start, p.end, p.key]).toEqual([start, end, `2W:${start}`]);
  });

  it.each([
    [2024, '2024-01-01', true],
    [2025, '2025-01-06', false],
    [2026, '2026-01-05', false],
    [2027, '2027-01-04', false],
    [2028, '2028-01-03', false],
    [2029, '2029-01-01', true],
    [2030, '2030-01-07', false],
  ])('reference table: year %i starts on M1 = %s; stub = %s', (year, m1, hasStub) => {
    const first = periodContaining('2W', d(m1));
    expect(first.start).toBe(m1);
    expect(isoWeekday(first.start)).toBe(1);
    // The day before M1 is in the previous fortnight-year.
    expect(periodContaining('2W', addDays(d(m1), -1)).end).toBe(addDays(d(m1), -1));
    // Count the fortnights of fortnight-year y: those starting in [M1(y), M1(y+1)).
    const all = periodsBetween('2W', d(m1), addDays(d(m1), hasStub ? 370 : 363));
    expect(all.length).toBe(hasStub ? 27 : 26);
    const last = all[all.length - 1] as Period;
    expect(periodDays(last)).toBe(hasStub ? 7 : 14);
    expect(periodWeight(last)).toBe(hasStub ? 0.5 : 1);
    expect(isoWeekday(last.end)).toBe(7);
    expect(nextPeriod(last).start.slice(0, 4)).toBe(String(year + 1));
  });

  it('the 2029 stub: days, weight, navigation', () => {
    const stub = periodContaining('2W', d('2029-12-31'));
    expect(periodDays(stub)).toBe(7);
    expect(periodWeight(stub)).toBe(0.5);
    expect(nextPeriod(stub).key).toBe('2W:2030-01-07');
    expect(prevPeriod(periodFromKey('2W:2030-01-07')).key).toBe('2W:2029-12-31');
    expect(prevPeriod(stub).key).toBe('2W:2029-12-17');
    expect(periodsPerYear('2W')).toBeCloseTo(365 / 14, 12); // the stub does not change it
  });

  it('walking nextPeriod from 2W:2024-01-01 for 200 steps tiles the calendar on Mondays', () => {
    let p = periodFromKey('2W:2024-01-01');
    for (let i = 0; i < 200; i++) {
      const n = nextPeriod(p);
      expect(n.start).toBe(addDays(p.end, 1));
      expect(isoWeekday(n.start)).toBe(1);
      expect(isoWeekday(n.end)).toBe(7);
      expect([7, 14]).toContain(periodDays(n));
      if (periodDays(n) === 7) expect(['2024-12-30', '2029-12-31']).toContain(n.start);
      p = n;
    }
    expect(p.key).toBe('2W:2031-08-18'); // 200 × 14 − 2 × 7 (stubs 2024, 2029) = 2786 days later
  });
});

describe('navigation and keys', () => {
  it('prev/next across month, quarter and year boundaries', () => {
    expect(nextPeriod(periodContaining('M', d('2026-12-23'))).key).toBe('M:2027-01-01');
    expect(prevPeriod(periodContaining('M', d('2026-03-10'))).key).toBe('M:2026-02-01');
    expect(prevPeriod(periodContaining('M', d('2026-03-10'))).end).toBe('2026-02-28');
    expect(nextPeriod(periodContaining('3M', d('2026-12-23'))).key).toBe('3M:2027-01-01');
    expect(prevPeriod(periodContaining('3M', d('2026-01-01'))).key).toBe('3M:2025-10-01');
    expect(nextPeriod(periodContaining('Y', d('2026-12-23'))).key).toBe('Y:2027-01-01');
    expect(nextPeriod(periodContaining('D', d('2028-02-28'))).key).toBe('D:2028-02-29');
    expect(prevPeriod(periodContaining('W', d('2027-01-02'))).key).toBe('W:2026-12-21');
  });

  it('periodFromKey parses valid keys', () => {
    expect(span(periodFromKey('M:2026-12-01'))).toEqual(['2026-12-01', '2026-12-31', 'M:2026-12-01']);
    expect(span(periodFromKey('2W:2029-12-31'))).toEqual(['2029-12-31', '2030-01-06', '2W:2029-12-31']);
    expect(span(periodFromKey('3M:2026-07-01'))).toEqual(['2026-07-01', '2026-09-30', '3M:2026-07-01']);
    expect(span(periodFromKey('D:2026-12-23'))).toEqual(['2026-12-23', '2026-12-23', 'D:2026-12-23']);
    expect(span(periodFromKey('Y:2028-01-01'))).toEqual(['2028-01-01', '2028-12-31', 'Y:2028-01-01']);
    expect(periodFromKey('W:2026-12-21')).toEqual(periodContaining('W', d('2026-12-25')));
  });

  it.each([
    'M:2026-12-02', // not a month start
    'W:2026-12-22', // not a Monday
    '2W:2026-12-28', // a Monday but not a fortnight start
    '2W:2027-01-01', // inside 2026's last fortnight
    '3M:2026-02-01',
    'Y:2026-02-01',
    'X:2026-12-01',
    'M:2026-13-01',
    'M2026-12-01',
    'm:2026-12-01',
    '',
    'M:2026-12-01:extra',
  ])('periodFromKey(%j) throws RangeError', (key) => {
    expect(() => periodFromKey(key)).toThrow(RangeError);
  });

  it('periodDays per type', () => {
    expect(periodDays(periodFromKey('D:2026-12-23'))).toBe(1);
    expect(periodDays(periodFromKey('W:2026-12-21'))).toBe(7);
    expect(periodDays(periodFromKey('2W:2026-12-21'))).toBe(14);
    expect(periodDays(periodFromKey('M:2026-02-01'))).toBe(28);
    expect(periodDays(periodFromKey('M:2028-02-01'))).toBe(29);
    expect(periodDays(periodFromKey('M:2026-12-01'))).toBe(31);
    expect(periodDays(periodFromKey('3M:2026-01-01'))).toBe(90);
    expect(periodDays(periodFromKey('3M:2028-01-01'))).toBe(91);
    expect(periodDays(periodFromKey('3M:2026-04-01'))).toBe(91);
    expect(periodDays(periodFromKey('3M:2026-07-01'))).toBe(92);
    expect(periodDays(periodFromKey('3M:2026-10-01'))).toBe(92);
    expect(periodDays(periodFromKey('Y:2026-01-01'))).toBe(365);
    expect(periodDays(periodFromKey('Y:2028-01-01'))).toBe(366);
  });

  it('periodContains is inclusive at both ends', () => {
    const p = periodFromKey('M:2026-12-01');
    expect(periodContains(p, d('2026-12-01'))).toBe(true);
    expect(periodContains(p, d('2026-12-31'))).toBe(true);
    expect(periodContains(p, d('2026-11-30'))).toBe(false);
    expect(periodContains(p, d('2027-01-01'))).toBe(false);
  });

  it('periodsPerYear and periodWeight constants', () => {
    expect(PERIOD_TYPES).toEqual(['D', 'W', '2W', 'M', '3M', 'Y']);
    expect(periodsPerYear('D')).toBe(365);
    expect(periodsPerYear('W')).toBeCloseTo(52.142857142857, 10);
    expect(periodsPerYear('2W')).toBeCloseTo(26.071428571429, 10);
    expect(periodsPerYear('M')).toBe(12);
    expect(periodsPerYear('3M')).toBe(4);
    expect(periodsPerYear('Y')).toBe(1);
    for (const key of ['D:2026-12-23', 'W:2026-12-21', '2W:2026-12-21', 'M:2026-02-01', '3M:2026-01-01', 'Y:2028-01-01']) {
      expect(periodWeight(periodFromKey(key))).toBe(1);
    }
    expect(periodWeight(periodFromKey('2W:2024-12-30'))).toBe(0.5);
  });
});

describe('periodsBetween', () => {
  it('lists periods from the one containing from to the one containing to', () => {
    expect(periodsBetween('M', d('2026-10-15'), d('2026-12-01')).map((p) => p.key))
      .toEqual(['M:2026-10-01', 'M:2026-11-01', 'M:2026-12-01']);
    expect(periodsBetween('Y', d('2026-12-31'), d('2027-01-01')).map((p) => p.key))
      .toEqual(['Y:2026-01-01', 'Y:2027-01-01']);
    expect(periodsBetween('2W', d('2029-12-20'), d('2030-01-10')).map((p) => p.key))
      .toEqual(['2W:2029-12-17', '2W:2029-12-31', '2W:2030-01-07']);
    expect(periodsBetween('D', d('2028-02-28'), d('2028-03-01')).map((p) => p.start))
      .toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
  });
  it('is empty only when to is before the start of from\'s period', () => {
    expect(periodsBetween('M', d('2026-12-10'), d('2026-11-30'))).toEqual([]);
    // `to` is earlier than `from` but still inside from's period: one period.
    expect(periodsBetween('M', d('2026-12-20'), d('2026-12-05')).map((p) => p.key)).toEqual(['M:2026-12-01']);
    expect(periodsBetween('D', d('2026-12-20'), d('2026-12-19'))).toEqual([]);
  });
});

describe('fractionRemaining at fixedClock(2026-12-23, 0.5) (§16.1)', () => {
  const m = momentOf(fixedClock('2026-12-23', 0.5));
  it.each([
    ['D:2026-12-23', 0.5],
    ['W:2026-12-21', 4.5 / 7],
    ['2W:2026-12-21', 11.5 / 14],
    ['M:2026-12-01', 8.5 / 31],
    ['3M:2026-10-01', 8.5 / 92],
    ['Y:2026-01-01', 8.5 / 365],
    ['M:2026-11-01', 0],
    ['M:2027-01-01', 1],
    ['D:2026-12-22', 0],
    ['D:2026-12-24', 1],
    ['2W:2029-12-31', 1],
  ])('%s → %f', (key, want) => {
    expect(fractionRemaining(periodFromKey(key), m)).toBeCloseTo(want, 12);
  });

  it('moves through the day and stays within [0, 1]', () => {
    const p = periodFromKey('M:2026-12-01');
    const at = (f: number): number => fractionRemaining(p, momentOf(fixedClock('2026-12-23', f)));
    expect(at(0)).toBeCloseTo(9 / 31, 12);
    expect(at(0.75)).toBeCloseTo(8.25 / 31, 12);
    expect(at(0.999)).toBeCloseTo(8.001 / 31, 12);
    expect(at(0.25)).toBeGreaterThan(at(0.5));
    const lastDay = fractionRemaining(p, momentOf(fixedClock('2026-12-31', 0.5)));
    expect(lastDay).toBeCloseTo(0.5 / 31, 12);
    const firstDay = fractionRemaining(p, momentOf(fixedClock('2026-12-01', 0)));
    expect(firstDay).toBe(1);
  });

  it('a stub fortnight uses its own 7 days', () => {
    const stub = periodFromKey('2W:2029-12-31');
    expect(fractionRemaining(stub, momentOf(fixedClock('2030-01-02', 0.5)))).toBeCloseTo(4.5 / 7, 12);
  });

  it('periodPosition', () => {
    expect(periodPosition(periodFromKey('M:2026-11-01'), d('2026-12-23'))).toBe(-1);
    expect(periodPosition(periodFromKey('M:2026-12-01'), d('2026-12-23'))).toBe(0);
    expect(periodPosition(periodFromKey('M:2027-01-01'), d('2026-12-23'))).toBe(1);
    expect(periodPosition(periodFromKey('D:2026-12-23'), d('2026-12-23'))).toBe(0);
    expect(periodPosition(periodFromKey('D:2026-12-22'), d('2026-12-23'))).toBe(-1);
  });
});

describe('period properties (fast-check)', () => {
  const dateArb = fc
    // Well inside the supported range (1900–2999) so that neighbours and `from + 800 days` stay in it.
    .integer({ min: Date.UTC(1901, 0, 1) / 86_400_000, max: Date.UTC(2990, 11, 31) / 86_400_000 })
    .map((n) => fromEpochDay(n));
  const typeArb = fc.constantFrom<PeriodType>('D', 'W', '2W', 'M', '3M', 'Y');

  it('contains the date, round-trips its key, and links to neighbours', async () => {
    await fc.assert(
      fc.property(typeArb, dateArb, (t, date) => {
        const p = periodContaining(t, date);
        expect(p.start <= date && date <= p.end).toBe(true);
        expect(periodContains(p, date)).toBe(true);
        expect(p.key).toBe(`${t}:${p.start}`);
        expect(periodFromKey(p.key)).toEqual(p);
        expect(periodContaining(t, p.start)).toEqual(p);
        expect(periodContaining(t, p.end)).toEqual(p);
        expect(periodDays(p)).toBe(diffDays(p.start, p.end) + 1);
        const n = nextPeriod(p);
        expect(n.start).toBe(addDays(p.end, 1));
        expect(prevPeriod(n)).toEqual(p);
        expect(prevPeriod(p).end).toBe(addDays(p.start, -1));
        if (t === 'W' || t === '2W') expect(isoWeekday(p.start)).toBe(1);
        if (t === '2W') {
          expect([7, 14]).toContain(periodDays(p));
          expect(periodWeight(p)).toBe(periodDays(p) / 14);
        }
        if (t === 'M') expect(p.start.slice(8)).toBe('01');
        if (t === '3M') expect(['01-01', '04-01', '07-01', '10-01']).toContain(p.start.slice(5));
      }),
      { numRuns: 2000 },
    );
  });

  it('a 2W stub only ever starts on 30 or 31 December of a 53-Monday-week year', async () => {
    await fc.assert(
      fc.property(dateArb, (date) => {
        const p = periodContaining('2W', date);
        if (periodDays(p) === 7) {
          expect(['12-30', '12-31']).toContain(p.start.slice(5));
          // the next fortnight starts the next fortnight-year, on its first Monday (1–7 Jan)
          const n = nextPeriod(p);
          expect(n.start.slice(5, 7)).toBe('01');
          expect(Number(n.start.slice(8))).toBeLessThanOrEqual(7);
        }
      }),
      { numRuns: 3000 },
    );
  });

  it('periodsBetween is contiguous and ascending', async () => {
    await fc.assert(
      fc.property(typeArb, dateArb, fc.integer({ min: 0, max: 800 }), (t, from, len) => {
        const to = addDays(from, len);
        const ps = periodsBetween(t, from, to);
        expect(ps[0]).toEqual(periodContaining(t, from));
        expect(ps[ps.length - 1]).toEqual(periodContaining(t, to));
        for (let i = 1; i < ps.length; i++) {
          expect((ps[i] as Period).start).toBe(addDays((ps[i - 1] as Period).end, 1));
        }
      }),
      { numRuns: 300 },
    );
  });
});
