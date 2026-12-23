// Independent spec tests for averages.ts and projections.ts
// (docs/core-api.md §8, §9, §16.4; BRIEF §6.4; decisions #3, #4).
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { averages, tagAverage } from './averages';
import type { Averages } from './averages';
import { direction, project, projectTag } from './projections';
import { buildIndex } from './index-data';
import { figuresForPeriod } from './figures';
import { fractionRemaining, periodContaining, periodFromKey, periodsBetween, prevPeriod } from './periods';
import { fixedClock, momentOf } from './clock';
import type { PeriodType } from './types';
import { T_EXP, d, expectMoney, fixtureA, mkDataset, mkEntry, randomDataset } from './__spec__/fixtures';

const TODAY = d('2026-12-23');
const MEASURES = ['income', 'budget', 'spending', 'variableSpending', 'underOver', 'savings'] as const;

describe('averages: Fixture A as of 2026-12-23 (§16.4)', () => {
  const ix = buildIndex(fixtureA());
  const table: Record<'D' | 'W' | '2W' | 'M', { count: number; first: string; last: string; v: number[] }> = {
    // income, budget, spending, variableSpending, underOver, savings
    D: { count: 83, first: 'D:2026-10-01', last: 'D:2026-12-22',
      v: [203284.370358, 163832.315564, 66555.954071, 3650.602410, 97276.361493, 136728.416287] },
    W: { count: 12, first: 'W:2026-09-28', last: 'W:2026-12-14',
      v: [1373173.515982, 1106872.146119, 449244.611872, 25250, 657627.534247, 923928.904110] },
    '2W': { count: 6, first: '2W:2026-09-28', last: '2W:2026-12-07',
      v: [2746347.031963, 2213744.292237, 898489.223744, 50500, 1315255.068493, 1847857.808219] },
    M: { count: 2, first: 'M:2026-10-01', last: 'M:2026-11-01',
      v: [6000000, 4800000, 2130108.888889, 129000, 2669891.111111, 3869891.111111] },
  };
  for (const t of ['D', 'W', '2W', 'M'] as const) {
    it(`${t}: count, first/last and means`, () => {
      const a = averages(ix, t, TODAY);
      const w = table[t];
      expect(a.type).toBe(t);
      expect(a.count).toBe(w.count);
      expect(a.first?.key).toBe(w.first);
      expect(a.last?.key).toBe(w.last);
      expect(a.figures).not.toBeNull();
      MEASURES.forEach((k, i) => {
        expect(Math.abs((a.figures?.[k] ?? NaN) - (w.v[i] as number))).toBeLessThanOrEqual(1.5e-6);
      });
    });
  }

  it('M averages, derived exactly', () => {
    // Oct spending 2028000; Nov 2230000 + (49900/12)·16/30. Mean of the two.
    const nov = 2230000 + (49900 / 12) * 16 / 30;
    const a = averages(ix, 'M', TODAY);
    expectMoney(a.figures?.spending ?? NaN, (2028000 + nov) / 2);
    expectMoney(a.figures?.variableSpending ?? NaN, (28000 + 230000) / 2);
    expectMoney(a.figures?.underOver ?? NaN, (4800000 * 2 - 2028000 - nov) / 2);
  });

  it('W: the partial first week (from Mon 09-28, data from 10-01) counts, with S1 pro-rated', () => {
    const a = averages(ix, 'W', TODAY);
    // Income over the 12 weeks 09-28 … 12-20: S1 is active 81 of 84 days (from 10-01),
    // plus E7 (₹5,000 on 12-10, week of 12-07).
    expectMoney(a.figures?.income ?? NaN, ((6000000 * 12 / 365) * 81 + 500000) / 12);
    // Variable: E1 + E2 + E3 + E4 = 28000 + 150000 + 80000 + 45000 = 303000 (E5, E6 are in the current week or later).
    expectMoney(a.figures?.variableSpending ?? NaN, 303000 / 12);
  });

  it('3M and Y: no complete previous period → count 0', () => {
    for (const t of ['3M', 'Y'] as const) {
      const a = averages(ix, t, TODAY);
      expect(a.count).toBe(0);
      expect(a.first).toBeNull();
      expect(a.last).toBeNull();
      expect(a.figures).toBeNull();
      expect(tagAverage(a, 'food')).toEqual({ tagId: 'food', kind: 'expense', total: 0, variable: 0 });
    }
  });

  it('per-tag averages use the same periods and count (M)', () => {
    const a = averages(ix, 'M', TODAY);
    expect(tagAverage(a, 'food', 'expense')).toEqual({ tagId: 'food', kind: 'expense', total: 89000, variable: 89000 });
    const fun = tagAverage(a, 'fun', 'expense');
    expectMoney(fun.total, (80000 + (49900 / 12) * 16 / 30) / 2); // 41108.888889; fun absent in Oct = a zero
    expectMoney(fun.variable, 40000);
    expect(tagAverage(a, 'home', 'expense')).toEqual({ tagId: 'home', kind: 'expense', total: 2000000, variable: 0 });
    expect(tagAverage(a, 'salary', 'income').total).toBe(6000000);
    expect(tagAverage(a, 'nope')).toEqual({ tagId: 'nope', kind: 'expense', total: 0, variable: 0 });
    // A tag first used in a later period is averaged with zeros for the earlier ones (W: fun first in week of 11-16).
    const w = averages(ix, 'W', TODAY);
    // fun over 12 weeks: E3 80000 + S3 share for 11-15 … 12-20 = 36 days × 49900/365.
    expectMoney(tagAverage(w, 'fun', 'expense').total, (80000 + 36 * 49900 / 365) / 12);
  });

  it('later today: one more month of averages, zero-activity periods count as zeros', () => {
    const a = averages(ix, 'M', d('2027-02-15'));
    expect(a.count).toBe(4); // Oct, Nov, Dec, Jan
    expect(a.last?.key).toBe('M:2027-01-01');
    expectMoney(a.figures?.income ?? NaN, (6000000 * 4 + 500000) / 4);
    expectMoney(a.figures?.variableSpending ?? NaN, (28000 + 230000 + 197000 + 0) / 4);
    const novS3 = (49900 / 12) * 16 / 30;
    const spend = 2028000 + (2230000 + novS3) + (2000000 + 49900 / 12 + 30000 + 197000) + (2000000 + 49900 / 12);
    expectMoney(a.figures?.spending ?? NaN, spend / 4);
  });

  it('depends on today only through the current period', () => {
    const a1 = averages(ix, 'M', d('2026-12-01'));
    const a2 = averages(ix, 'M', d('2026-12-31'));
    expect(a1).toEqual(a2);
  });

  it('deleting the oldest record moves the start; deleted records never count', () => {
    const ds = fixtureA();
    // Remove S1 (2026-10-01) and S2: earliest becomes E1 2026-10-12 → still October.
    const noS1 = mkDataset(ds.tags, ds.entries, ds.series.map((s) => (s.id === 'S1' ? { ...s, deletedAt: 9, updatedAt: 9 } : s)));
    expect(averages(buildIndex(noS1), 'M', TODAY).count).toBe(2);
    // Delete everything before November: start moves to November.
    const late = mkDataset(ds.tags,
      ds.entries.map((e) => (e.id === 'E1' ? { ...e, deletedAt: 9, updatedAt: 9 } : e)),
      ds.series.filter((s) => s.id === 'S3'));
    const a = averages(buildIndex(late), 'M', TODAY);
    expect(a.count).toBe(1);
    expect(a.first?.key).toBe('M:2026-11-01');
  });

  it('no data, or data only in the current/future period → count 0', () => {
    const empty = averages(buildIndex(mkDataset([])), 'M', TODAY);
    expect(empty).toEqual({ type: 'M', count: 0, first: null, last: null, figures: null, byTag: [] });
    const onlyNow = buildIndex(mkDataset([T_EXP], [mkEntry('e', 'expense', 't-exp', 100, '2026-12-05')]));
    expect(averages(onlyNow, 'M', TODAY).count).toBe(0);
    const future = buildIndex(mkDataset([T_EXP], [mkEntry('e', 'expense', 't-exp', 100, '2027-03-05')]));
    expect(averages(future, 'M', TODAY).count).toBe(0);
    expect(averages(future, 'M', TODAY).figures).toBeNull();
  });

  it('the first complete-period day: D view on day two has count 1', () => {
    const ix1 = buildIndex(mkDataset([T_EXP], [mkEntry('e', 'expense', 't-exp', 700, '2026-12-22')]));
    const a = averages(ix1, 'D', TODAY);
    expect(a.count).toBe(1);
    expect(a.figures?.variableSpending).toBe(700);
  });
});

describe('projections (§9, §16.4)', () => {
  const ix = buildIndex(fixtureA());
  const m = momentOf(fixedClock('2026-12-23', 0.5));
  const lit: Record<'D' | 'W' | '2W' | 'M', number[]> = {
    // spending, underOver, savings
    D: [99715.438191, 58092.780987, 97544.835781],
    W: [519463.101761, 585194.432485, 861358.816047],
    '2W': [1125944.060665, 1083371.007828, 1635699.774951],
    M: [2266529.301075, 3033470.698925, 4233470.698925],
  };

  for (const t of ['D', 'W', '2W', 'M'] as const) {
    it(`${t} at noon`, () => {
      const p = periodContaining(t, TODAY);
      const cur = figuresForPeriod(ix, p);
      const avg = averages(ix, t, TODAY);
      const fr = fractionRemaining(p, m);
      const pr = project(cur, avg, fr);
      expect(pr.fractionRemaining).toBe(fr);
      const [sp, uo, sv] = lit[t] as [number, number, number];
      expect(Math.abs(pr.spending - sp)).toBeLessThanOrEqual(1.5e-6);
      expect(Math.abs(pr.underOver - uo)).toBeLessThanOrEqual(1.5e-6);
      expect(Math.abs(pr.savings - sv)).toBeLessThanOrEqual(1.5e-6);
      expectMoney(pr.income, cur.income);
      expectMoney(pr.budget, cur.budget);
      // structure: spending so far + avg variable × fraction
      expectMoney(pr.spending, cur.spending + (avg.figures?.variableSpending ?? 0) * fr);
    });
  }

  it('M projection derived exactly: 2231158.333… + 129000 × 8.5/31', () => {
    const p = periodFromKey('M:2026-12-01');
    const pr = project(figuresForPeriod(ix, p), averages(ix, 'M', TODAY), fractionRemaining(p, m));
    const spending = 2000000 + 49900 / 12 + 30000 + 197000;
    expectMoney(pr.spending, spending + 129000 * 8.5 / 31);
    expectMoney(pr.underOver, 5300000 - spending - 129000 * 8.5 / 31);
  });

  it('moves through the day: only the projection changes', () => {
    const p = periodFromKey('M:2026-12-01');
    const cur = figuresForPeriod(ix, p);
    const avg = averages(ix, 'M', TODAY);
    const at = (f: number) => project(cur, avg, fractionRemaining(p, momentOf(fixedClock('2026-12-23', f)))).spending;
    const spending = 2000000 + 49900 / 12 + 30000 + 197000;
    expectMoney(at(0.75), spending + 129000 * 8.25 / 31); // 2265488.978495
    expect(at(0.1)).toBeGreaterThan(at(0.5));
    expect(at(0.5)).toBeGreaterThan(at(0.9));
  });

  it('3M and Y: count 0 → projection equals actuals (decisions #3)', () => {
    for (const t of ['3M', 'Y'] as const) {
      const p = periodContaining(t, TODAY);
      const cur = figuresForPeriod(ix, p);
      const pr = project(cur, averages(ix, t, TODAY), fractionRemaining(p, m));
      expectMoney(pr.spending, cur.spending);
      expectMoney(pr.underOver, cur.underOver);
      expectMoney(pr.savings, cur.savings);
    }
  });

  it('a past period (fraction 0) projects to its actuals', () => {
    const p = periodFromKey('M:2026-11-01');
    const cur = figuresForPeriod(ix, p);
    const fr = fractionRemaining(p, m);
    expect(fr).toBe(0);
    const pr = project(cur, averages(ix, 'M', TODAY), fr);
    expectMoney(pr.spending, cur.spending);
    expectMoney(pr.savings, cur.savings);
  });

  it('per-tag projections, M view (§16.4 table)', () => {
    const p = periodFromKey('M:2026-12-01');
    const cur = figuresForPeriod(ix, p);
    const avg = averages(ix, 'M', TODAY);
    const fr = 8.5 / 31;
    expectMoney(projectTag(cur, avg, 'food', 'expense', fr), 107000 + 89000 * fr); // 131403.225806
    expectMoney(projectTag(cur, avg, 'fun', 'expense', fr), 120000 + 49900 / 12 + 40000 * fr); // 135126.075269
    expectMoney(projectTag(cur, avg, 'home', 'expense', fr), 2000000);
    expectMoney(projectTag(cur, avg, 'salary', 'income', fr), 6500000); // income: actual, no extrapolation
    expectMoney(projectTag(cur, avg, 'nope', 'expense', fr), 0);
    // A tag with an average but nothing yet this period still projects its average variable × fraction.
    const novCur = figuresForPeriod(ix, periodFromKey('M:2026-10-01'));
    expectMoney(projectTag(novCur, avg, 'fun', 'expense', 0.5), 40000 * 0.5);
  });

  it('per-tag projection with count 0 equals the actual', () => {
    const p = periodContaining('3M', TODAY);
    const cur = figuresForPeriod(ix, p);
    expectMoney(projectTag(cur, averages(ix, '3M', TODAY), 'food', 'expense', 0.3), 285000);
  });

  it('property: projected spending = actual + avg variable × fraction, for any fraction', async () => {
    const p = periodFromKey('W:2026-12-21');
    const cur = figuresForPeriod(ix, p);
    const avg: Averages = averages(ix, 'W', TODAY);
    await fc.assert(fc.property(fc.double({ min: 0, max: 1, noNaN: true }), (fr) => {
      const pr = project(cur, avg, fr);
      expectMoney(pr.spending, cur.spending + 25250 * fr);
      expectMoney(pr.underOver, pr.budget - pr.spending);
      expectMoney(pr.savings, pr.income - pr.spending);
    }));
  });
});

describe('direction (§9)', () => {
  it.each<[number, number | null, string]>([
    [100, null, 'none'],
    [0, null, 'none'],
    [3033470.698925, 2669891.111111, 'up'], // ₹30,335 vs ₹26,699
    [2266529.301075, 2130108.888889, 'up'],
    [100, 300, 'down'], // ₹1 vs ₹3
    [4158.333333, 4200, 'flat'], // ₹42 vs ₹42: compared as displayed
    [149, 150, 'down'], // ₹1 vs ₹2 (150 → 1.5 → 2, half away from zero)
    [100, 50, 'flat'], // ₹1 vs ₹1 (0.5 → 1)
    [-49, 0, 'flat'], // −0.49 rounds to 0
    [-150, -100, 'down'], // −₹2 vs −₹1
    [-100, -150, 'up'],
    [0, 0, 'flat'],
  ])('direction(%f, %s) = %s', (v, a, want) => {
    expect(direction(v, a)).toBe(want);
  });
});

describe('averages vs figures consistency (random dataset)', () => {
  it('mean of figuresForPeriod over the averaged periods', () => {
    const ix = buildIndex(randomDataset(11, 150, 10));
    const types: PeriodType[] = ['W', '2W', 'M', '3M'];
    for (const t of types) {
      const a = averages(ix, t, d('2027-01-15'));
      const first = periodContaining(t, ix.earliestDate ?? TODAY);
      const last = prevPeriod(periodContaining(t, d('2027-01-15')));
      const ps = periodsBetween(t, first.start, last.start);
      expect(a.count).toBe(ps.length);
      const fs = ps.map((p) => figuresForPeriod(ix, p));
      for (const k of MEASURES) {
        expectMoney(a.figures?.[k] ?? NaN, fs.reduce((s, f) => s + f[k], 0) / ps.length, `${t}.${k}`);
      }
    }
  });
});
