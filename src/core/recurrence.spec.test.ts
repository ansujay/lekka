// Independent spec tests for recurrence.ts (docs/core-api.md §5, §16.2, §16.3; BRIEF §6.2).
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  activeDays, contributionMode, countOccurrences, nominalShare, occurrenceDate, occurrencesBetween,
  occurrencesPerYear, seriesContribution,
} from './recurrence';
import { periodContaining, periodFromKey } from './periods';
import { addDays, addMonthsClamped, fromEpochDay } from './dates';
import { FREQUENCIES } from './types';
import type { Frequency, PeriodType } from './types';
import { d, expectMoney, mkSeries } from './__spec__/fixtures';

const S = (frequency: Frequency, start: string, amount = 1000, endDate?: string) =>
  mkSeries('s', 'expense', 't', amount, frequency, start, endDate !== undefined ? { endDate } : {});

describe('occurrences (§16.2)', () => {
  it.each<[string, Frequency, string, string | undefined, string, string, string[]]>([
    ['monthly from 01-31 over 2026', 'monthly', '2026-01-31', undefined, '2026-01-01', '2026-12-31',
      ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31', '2026-06-30', '2026-07-31',
        '2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30', '2026-12-31']],
    ['monthly from 2028-01-31, Jan–Apr 2028 (leap Feb)', 'monthly', '2028-01-31', undefined, '2028-01-01', '2028-04-30',
      ['2028-01-31', '2028-02-29', '2028-03-31', '2028-04-30']],
    ['yearly from 2028-02-29', 'yearly', '2028-02-29', undefined, '2028-01-01', '2032-12-31',
      ['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']],
    ['quarterly from 2026-11-30', 'quarterly', '2026-11-30', undefined, '2026-01-01', '2027-12-31',
      ['2026-11-30', '2027-02-28', '2027-05-30', '2027-08-30', '2027-11-30']],
    ['weekly from 2026-12-07 in Dec 2026', 'weekly', '2026-12-07', undefined, '2026-12-01', '2026-12-31',
      ['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28']],
    ['weekly from 2026-12-07 in 2W 2026-12-21', 'weekly', '2026-12-07', undefined, '2026-12-21', '2027-01-03',
      ['2026-12-21', '2026-12-28']],
    ['monthly from 01-31, endDate 02-28 (inclusive)', 'monthly', '2026-01-31', '2026-02-28', '2026-01-01', '2026-12-31',
      ['2026-01-31', '2026-02-28']],
    ['monthly from 01-31, endDate 02-27', 'monthly', '2026-01-31', '2026-02-27', '2026-01-01', '2026-12-31',
      ['2026-01-31']],
    ['daily from 2020-01-01, one day', 'daily', '2020-01-01', undefined, '2026-12-23', '2026-12-23', ['2026-12-23']],
    ['daily ended yesterday', 'daily', '2026-12-01', '2026-12-22', '2026-12-23', '2026-12-31', []],
    ['range before start', 'monthly', '2026-06-15', undefined, '2026-01-01', '2026-06-14', []],
    ['start day is included', 'monthly', '2026-06-15', undefined, '2026-06-15', '2026-06-15', ['2026-06-15']],
    ['endDate < startDate: none', 'daily', '2026-06-15', '2026-06-14', '2026-01-01', '2026-12-31', []],
    ['endDate == startDate: one', 'yearly', '2026-06-15', '2026-06-15', '2026-01-01', '2030-12-31', ['2026-06-15']],
    ['quarterly from 05-31 crosses Feb and a leap year', 'quarterly', '2027-05-31', undefined, '2027-01-01', '2028-12-31',
      ['2027-05-31', '2027-08-31', '2027-11-30', '2028-02-29', '2028-05-31', '2028-08-31', '2028-11-30']],
    ['monthly from 30th', 'monthly', '2027-12-30', undefined, '2028-01-01', '2028-03-31',
      ['2028-01-30', '2028-02-29', '2028-03-30']],
  ])('%s', (_label, f, start, end, from, to, want) => {
    const s = S(f, start, 1000, end);
    expect(occurrencesBetween(s, d(from), d(to))).toEqual(want);
    expect(countOccurrences(s, d(from), d(to))).toBe(want.length);
  });

  it('occurrenceDate is computed from the anchor, never the previous occurrence', () => {
    const m = S('monthly', '2026-01-31');
    expect(occurrenceDate(m, 0)).toBe('2026-01-31');
    expect(occurrenceDate(m, 1)).toBe('2026-02-28');
    expect(occurrenceDate(m, 2)).toBe('2026-03-31');
    expect(occurrenceDate(m, 13)).toBe('2027-02-28');
    expect(occurrenceDate(m, 25)).toBe('2028-02-29');
    expect(occurrenceDate(S('weekly', '2026-12-28'), 1)).toBe('2027-01-04');
    expect(occurrenceDate(S('daily', '2028-02-28'), 1)).toBe('2028-02-29');
    expect(occurrenceDate(S('quarterly', '2026-11-30'), 1)).toBe('2027-02-28');
    expect(occurrenceDate(S('quarterly', '2026-11-30'), 2)).toBe('2027-05-30');
    expect(occurrenceDate(S('yearly', '2028-02-29'), 4)).toBe('2032-02-29');
    // occurrenceDate ignores endDate
    expect(occurrenceDate(S('monthly', '2026-01-31', 1000, '2026-02-01'), 5)).toBe('2026-06-30');
  });

  it('finds occurrences far from the start without iterating from it', () => {
    const daily = S('daily', '1900-01-01');
    const weekly = S('weekly', '1900-01-01');
    const monthly = S('monthly', '1900-01-31');
    const t0 = performance.now();
    let n = 0;
    for (let i = 0; i < 2000; i++) {
      const day = addDays(d('2990-01-01'), i);
      n += countOccurrences(daily, day, day);
      n += countOccurrences(weekly, day, day);
      n += countOccurrences(monthly, day, day);
    }
    const elapsed = performance.now() - t0;
    // 2000 days of dailies + every 7th day + one per month on the last day.
    // 1900-01-01 is a Monday; 2990-01-01 … +1999 contains 2000/7 → 285 or 286 Mondays.
    expect(n).toBeGreaterThan(2000 + 285 + 64);
    // Iterating ~400 000 days from 1900 for each of 6000 calls would take far longer.
    expect(elapsed).toBeLessThan(3000);
    expect(occurrencesBetween(daily, d('2999-12-31'), d('2999-12-31'))).toEqual(['2999-12-31']);
  });
});

describe('activeDays', () => {
  it('counts days within [startDate, endDate ?? ∞] ∩ [from, to]', () => {
    expect(activeDays(S('monthly', '2026-12-17'), d('2026-12-14'), d('2026-12-20'))).toBe(4);
    expect(activeDays(S('monthly', '2026-01-01'), d('2026-12-14'), d('2026-12-20'))).toBe(7);
    expect(activeDays(S('monthly', '2026-01-01', 1, '2026-12-16'), d('2026-12-14'), d('2026-12-20'))).toBe(3);
    expect(activeDays(S('monthly', '2026-12-15', 1, '2026-12-16'), d('2026-12-14'), d('2026-12-20'))).toBe(2);
    expect(activeDays(S('monthly', '2027-01-01'), d('2026-12-14'), d('2026-12-20'))).toBe(0);
    expect(activeDays(S('monthly', '2026-01-01', 1, '2026-12-13'), d('2026-12-14'), d('2026-12-20'))).toBe(0);
    expect(activeDays(S('monthly', '2026-12-16', 1, '2026-12-15'), d('2026-12-01'), d('2026-12-31'))).toBe(0);
    expect(activeDays(S('yearly', '2020-01-01'), d('2028-01-01'), d('2028-12-31'))).toBe(366);
  });
});

describe('contribution mode (§5.2)', () => {
  const table: Record<Frequency, string> = {
    daily: 'oooooo',
    weekly: 'sooooo',
    monthly: 'sssooo',
    quarterly: 'ssssoo',
    yearly: 'ssssso',
  };
  const types: PeriodType[] = ['D', 'W', '2W', 'M', '3M', 'Y'];
  for (const f of FREQUENCIES) {
    types.forEach((t, i) => {
      const want = table[f][i] === 'o' ? 'occurrence' : 'share';
      it(`${f} in ${t} → ${want}`, () => {
        expect(contributionMode(f, t)).toBe(want);
      });
    });
  }
  it('FREQUENCIES and occurrencesPerYear', () => {
    expect(FREQUENCIES).toEqual(['daily', 'weekly', 'monthly', 'quarterly', 'yearly']);
    expect(occurrencesPerYear('daily')).toBe(365);
    expect(occurrencesPerYear('weekly')).toBeCloseTo(365 / 7, 12);
    expect(occurrencesPerYear('monthly')).toBe(12);
    expect(occurrencesPerYear('quarterly')).toBe(4);
    expect(occurrencesPerYear('yearly')).toBe(1);
  });
  it('nominalShare = amount × occurrencesPerYear / periodsPerYear', () => {
    expectMoney(nominalShare(49900, 'yearly', 'M'), 49900 / 12);
    expectMoney(nominalShare(49900, 'yearly', '3M'), 12475);
    expectMoney(nominalShare(49900, 'yearly', 'D'), 49900 / 365);
    expectMoney(nominalShare(6000000, 'monthly', 'D'), 6000000 * 12 / 365);
    expectMoney(nominalShare(6000000, 'monthly', 'W'), 6000000 * 84 / 365); // 12 / (365/7)
    expectMoney(nominalShare(6000000, 'monthly', '2W'), 6000000 * 168 / 365); // 12 / (365/14)
    expectMoney(nominalShare(10000, 'weekly', 'D'), 10000 / 7); // (365/7) / 365
    expectMoney(nominalShare(300000, 'quarterly', 'M'), 100000);
    // defined for occurrence pairs too
    expectMoney(nominalShare(6000000, 'monthly', 'Y'), 72000000);
  });
});

describe('every frequency × every period type (series ₹10 from 2026-01-01, period containing 2026-12-23)', () => {
  // Hand-derived. 2026-01-01 is a Thursday; 2026 has 53 Thursdays (it starts and ends on one).
  // D = 2026-12-23, W = 12-21…12-27, 2W = 12-21…2027-01-03 (full, weight 1), M = Dec, 3M = Q4 (92 days), Y = 2026.
  // Weekly (Thursdays): W {12-24} = 1; 2W {12-24, 12-31} = 2; Dec {3,10,17,24,31} = 5;
  //   Q4: 2026-10-01 is day 273 = 39 weeks after 01-01, so a Thursday; Oct 1 + 7k ≤ Dec 31 → k = 0…13 → 14.
  const want: Record<Frequency, Record<PeriodType, number>> = {
    daily: { D: 1000, W: 7000, '2W': 14000, M: 31000, '3M': 92000, Y: 365000 },
    weekly: { D: 1000 / 7, W: 1000, '2W': 2000, M: 5000, '3M': 14000, Y: 53000 },
    monthly: { D: 1000 * 12 / 365, W: 1000 * 84 / 365, '2W': 1000 * 168 / 365, M: 1000, '3M': 3000, Y: 12000 },
    quarterly: { D: 1000 * 4 / 365, W: 1000 * 28 / 365, '2W': 1000 * 56 / 365, M: 1000 / 3, '3M': 1000, Y: 4000 },
    yearly: { D: 1000 / 365, W: 7000 / 365, '2W': 14000 / 365, M: 1000 / 12, '3M': 250, Y: 1000 },
  };
  for (const f of FREQUENCIES) {
    for (const t of ['D', 'W', '2W', 'M', '3M', 'Y'] as const) {
      it(`${f} in ${t}`, () => {
        const s = S(f, '2026-01-01');
        const got = seriesContribution(s, periodContaining(t, d('2026-12-23')));
        if (contributionMode(f, t) === 'occurrence') expect(got).toBe(want[f][t]);
        else expectMoney(got, want[f][t]);
      });
    }
  }
});

describe('shares (§16.3)', () => {
  const M = (key: string) => periodFromKey(key);
  it.each<[string, Frequency, number, string, string | undefined, string, number]>([
    ['₹499 yearly, a full month', 'yearly', 49900, '2025-01-01', undefined, 'M:2026-12-01', 49900 / 12],
    ['₹499 yearly, a full quarter', 'yearly', 49900, '2025-01-01', undefined, '3M:2026-10-01', 12475],
    ['₹499 yearly, one day', 'yearly', 49900, '2025-01-01', undefined, 'D:2026-12-23', 49900 / 365],
    ['₹499 yearly in Y (one occurrence)', 'yearly', 49900, '2025-03-10', undefined, 'Y:2026-01-01', 49900],
    ['₹60,000 monthly, one day', 'monthly', 6000000, '2026-01-01', undefined, 'D:2026-12-23', 6000000 * 12 / 365],
    ['₹60,000 monthly, a week', 'monthly', 6000000, '2026-01-01', undefined, 'W:2026-12-21', 6000000 * 84 / 365],
    ['₹60,000 monthly, a full fortnight', 'monthly', 6000000, '2026-01-01', undefined, '2W:2026-12-21', 6000000 * 168 / 365],
    ['₹60,000 monthly, the 2029 stub (half)', 'monthly', 6000000, '2026-01-01', undefined, '2W:2029-12-31', 6000000 * 84 / 365],
    ['₹60,000 monthly from 2030-01-04, the stub (3 of 7 days)', 'monthly', 6000000, '2030-01-04', undefined, '2W:2029-12-31',
      6000000 * 12 * 3 / 365],
    ['₹60,000 monthly from 2026-12-17, week 12-14 (4 of 7 days)', 'monthly', 6000000, '2026-12-17', undefined, 'W:2026-12-14',
      6000000 * 12 * 4 / 365], // = 789041.095890
    ['₹60,000 monthly ending 2026-12-16, week 12-14 (3 of 7 days)', 'monthly', 6000000, '2026-01-01', '2026-12-16', 'W:2026-12-14',
      6000000 * 12 * 3 / 365],
    ['₹60,000 monthly active 12-15…12-16 only (2 days of a week)', 'monthly', 6000000, '2026-12-15', '2026-12-16', 'W:2026-12-14',
      6000000 * 12 * 2 / 365],
    ['₹60,000 monthly from 2026-12-30, 2W 12-21 (5 of 14 days)', 'monthly', 6000000, '2026-12-30', undefined, '2W:2026-12-21',
      6000000 * 12 * 5 / 365],
    ['₹3,000 quarterly, a month', 'quarterly', 300000, '2026-01-01', undefined, 'M:2026-12-01', 100000],
    ['₹3,000 quarterly, February (same as any month)', 'quarterly', 300000, '2026-01-01', undefined, 'M:2026-02-01', 100000],
    ['₹1,200 yearly from 2026-03-16, March (16 of 31 days)', 'yearly', 120000, '2026-03-16', undefined, 'M:2026-03-01',
      10000 * 16 / 31], // = 5161.290323
    ['₹100 weekly, one day', 'weekly', 10000, '2026-01-01', undefined, 'D:2026-12-23', 10000 / 7],
    ['₹499 yearly from 2026-11-15: Feb 2027', 'yearly', 49900, '2026-11-15', undefined, 'M:2027-02-01', 49900 / 12],
    ['₹499 yearly from 2026-11-15: Mar 2027', 'yearly', 49900, '2026-11-15', undefined, 'M:2027-03-01', 49900 / 12],
    ['₹499 yearly from 2026-11-15, ends 12-10: Dec 2026 (10 of 31)', 'yearly', 49900, '2026-11-15', '2026-12-10', 'M:2026-12-01',
      (49900 / 12) * 10 / 31], // = 1341.397849
    ['₹499 yearly from 2026-11-15: Nov 2026 (16 of 30 days)', 'yearly', 49900, '2026-11-15', undefined, 'M:2026-11-01',
      (49900 / 12) * 16 / 30], // = 2217.777778
    ['₹499 yearly from 2026-11-15: Q4 2026 (47 of 92 days)', 'yearly', 49900, '2026-11-15', undefined, '3M:2026-10-01',
      12475 * 47 / 92], // = 6373.097826
    ['₹499 yearly from 2026-11-15: Oct 2026 (before start)', 'yearly', 49900, '2026-11-15', undefined, 'M:2026-10-01', 0],
    ['₹499 yearly ended 2026-06-30: Dec 2026', 'yearly', 49900, '2025-01-01', '2026-06-30', 'M:2026-12-01', 0],
    ['₹499 yearly, ongoing, keeps sharing far in the future', 'yearly', 49900, '2026-11-15', undefined, 'M:2035-07-01', 49900 / 12],
    ['monthly, endDate < startDate: nothing', 'monthly', 6000000, '2026-12-20', '2026-12-10', 'D:2026-12-15', 0],
    ['₹60,000 monthly, leap day (365 always)', 'monthly', 6000000, '2026-01-01', undefined, 'D:2028-02-29', 6000000 * 12 / 365],
    ['₹60,000 monthly, a 3-active-day stub fortnight 2024 (12-30…01-01 ended)', 'monthly', 6000000, '2024-01-01', '2025-01-01',
      '2W:2024-12-30', 6000000 * 12 * 3 / 365],
  ])('%s', (_label, f, amount, start, end, key, want) => {
    const got = seriesContribution(S(f, start, amount, end), M(key));
    expectMoney(got, want);
  });

  it('occurrence-mode contributions are exact integers and include future occurrences', () => {
    expect(seriesContribution(S('daily', '2026-01-01', 10000), M('D:2026-12-23'))).toBe(10000);
    expect(seriesContribution(S('daily', '2026-01-01', 10000), M('W:2026-12-21'))).toBe(70000);
    expect(seriesContribution(S('daily', '2026-01-01', 10000), M('M:2026-12-01'))).toBe(310000);
    expect(seriesContribution(S('monthly', '2026-10-01', 6000000), M('3M:2026-10-01'))).toBe(18000000);
    expect(seriesContribution(S('monthly', '2026-01-31', 200000), M('Y:2026-01-01'))).toBe(2400000);
    // A weekly series in the 2029 stub fortnight still counts occurrences: 1 (12-31).
    expect(seriesContribution(S('weekly', '2029-12-03', 10000), M('2W:2029-12-31'))).toBe(10000);
    // Weekly with endDate inside a fortnight: 12-21 only (12-28 is after the end).
    expect(seriesContribution(S('weekly', '2026-12-07', 10000, '2026-12-21'), M('2W:2026-12-21'))).toBe(10000);
    // A share-mode series that has ended contributes 0 even though occurrence mode would not apply.
    expect(seriesContribution(S('weekly', '2026-12-07', 10000, '2026-12-21'), M('D:2026-12-23'))).toBe(0);
  });

  it('ignores deletedAt, kind and savingsPct', () => {
    const base = S('monthly', '2026-01-01', 6000000);
    const p = M('D:2026-12-23');
    const want = seriesContribution(base, p);
    expectMoney(seriesContribution({ ...base, deletedAt: 5 }, p), want);
    expectMoney(seriesContribution({ ...base, kind: 'income', savingsPct: 40 }, p), want);
  });

  it('February and March get the same full monthly share (§5.2)', () => {
    const s = S('yearly', '2020-05-05', 120000);
    expectMoney(seriesContribution(s, M('M:2026-02-01')), seriesContribution(s, M('M:2026-03-01')));
    expectMoney(seriesContribution(s, M('M:2026-02-01')), 10000);
  });
});

describe('recurrence properties (fast-check)', () => {
  const dayArb = fc.integer({ min: Date.UTC(1990, 0, 1) / 86_400_000, max: Date.UTC(2060, 11, 31) / 86_400_000 });
  const freqArb = fc.constantFrom<Frequency>('daily', 'weekly', 'monthly', 'quarterly', 'yearly');
  const stepMonths: Record<Frequency, number> = { daily: 0, weekly: 0, monthly: 1, quarterly: 3, yearly: 12 };
  const brute = (f: Frequency, start: string, end: string | undefined, from: string, to: string): string[] => {
    const out: string[] = [];
    for (let n = 0; n < 100000; n++) {
      const date = f === 'daily' ? addDays(d(start), n) : f === 'weekly' ? addDays(d(start), 7 * n)
        : addMonthsClamped(d(start), stepMonths[f] * n);
      if (date > to || (end !== undefined && date > end)) break;
      if (date >= from) out.push(date);
    }
    return out;
  };

  it('occurrencesBetween matches a brute-force walk from the anchor', async () => {
    await fc.assert(
      fc.property(
        freqArb, dayArb, fc.option(fc.integer({ min: -10, max: 900 }), { nil: undefined }),
        fc.integer({ min: -400, max: 900 }), fc.integer({ min: 0, max: 400 }),
        (f, startN, endOff, fromOff, len) => {
          const start = fromEpochDay(startN);
          const end = endOff === undefined ? undefined : fromEpochDay(startN + endOff);
          const from = fromEpochDay(startN + fromOff);
          const to = fromEpochDay(startN + fromOff + len);
          const s = S(f, start, 1000, end);
          const want = end !== undefined && end < start ? [] : brute(f, start, end, from, to);
          expect(occurrencesBetween(s, from, to)).toEqual(want);
          expect(countOccurrences(s, from, to)).toBe(want.length);
        },
      ),
      { numRuns: 400 },
    );
  });

  it('a share over a period is the nominal share × weight × active fraction, never negative', async () => {
    await fc.assert(
      fc.property(
        fc.constantFrom<Frequency>('weekly', 'monthly', 'quarterly', 'yearly'), dayArb,
        fc.integer({ min: 0, max: 400 }), fc.integer({ min: -60, max: 60 }),
        (f, startN, len, pOff) => {
          const start = fromEpochDay(startN);
          const end = fromEpochDay(startN + len);
          const s = S(f, start, 123457, end);
          const p = periodContaining('D', fromEpochDay(startN + pOff));
          const active = startN + pOff >= startN && startN + pOff <= startN + len ? 1 : 0;
          expectMoney(seriesContribution(s, p), (123457 * occurrencesPerYear(f) / 365) * active);
        },
      ),
      { numRuns: 300 },
    );
  });
});
