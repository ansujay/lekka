// Independent spec tests for index-data.ts and figures.ts (docs/core-api.md §6, §7, §16.4; BRIEF §6.3).
import { describe, expect, it } from 'vitest';
import { buildIndex, entriesBetween, tagOf } from './index-data';
import { ZERO_FIGURES, figuresForPeriod, figuresForRange, tagFigures } from './figures';
import type { PeriodFigures } from './figures';
import { periodContaining, periodFromKey, periodsBetween } from './periods';
import { PERIOD_TYPES } from './types';
import type { PeriodType } from './types';
import {
  A_ENTRIES, A_SERIES, A_TAGS, T_EXP, T_INC, d, expectMoney, fixtureA, mkDataset, mkEntry, mkSeries, mkTag,
  randomDataset,
} from './__spec__/fixtures';

const MEASURES = ['income', 'budget', 'spending', 'variableSpending', 'underOver', 'savings'] as const;
type Row = Record<(typeof MEASURES)[number], number>;

function expectFigures(f: PeriodFigures, want: Row, label: string): void {
  for (const k of MEASURES) expectMoney(f[k], want[k], `${label}.${k}`);
}

describe('buildIndex', () => {
  it('sorts live entries by (date, createdAt, id) and drops deleted ones', () => {
    const ds = mkDataset([T_EXP], [
      mkEntry('b', 'expense', 't-exp', 1, '2026-12-02', { createdAt: 5 }),
      mkEntry('a', 'expense', 't-exp', 1, '2026-12-02', { createdAt: 5 }),
      mkEntry('c', 'expense', 't-exp', 1, '2026-12-02', { createdAt: 4 }),
      mkEntry('z', 'expense', 't-exp', 1, '2026-12-01', { createdAt: 99 }),
      mkEntry('x', 'expense', 't-exp', 1, '2026-11-01', { createdAt: 1, deletedAt: 2, updatedAt: 2 }),
    ]);
    const ix = buildIndex(ds);
    expect(ix.entries.map((e) => e.id)).toEqual(['z', 'c', 'a', 'b']);
    expect(ix.dataset).toBe(ds);
  });

  it('keeps live series with endDate absent or >= startDate, sorted by id', () => {
    const ix = buildIndex(mkDataset([T_EXP], [], [
      mkSeries('s3', 'expense', 't-exp', 1, 'monthly', '2026-01-01'),
      mkSeries('s1', 'expense', 't-exp', 1, 'monthly', '2026-01-01', { endDate: '2026-01-01' }),
      mkSeries('s2', 'expense', 't-exp', 1, 'monthly', '2026-01-01', { endDate: '2025-12-31' }),
      mkSeries('s0', 'expense', 't-exp', 1, 'monthly', '2026-01-01', { deletedAt: 3, updatedAt: 3 }),
    ]));
    expect(ix.series.map((s) => s.id)).toEqual(['s1', 's3']);
  });

  it('earliestDate uses live entries and indexed series only; latestEntryDate ignores series', () => {
    const ix = buildIndex(mkDataset([T_EXP], [
      mkEntry('old-deleted', 'expense', 't-exp', 1, '2020-01-01', { deletedAt: 9, updatedAt: 9 }),
      mkEntry('e1', 'expense', 't-exp', 1, '2026-05-01'),
      mkEntry('e2', 'expense', 't-exp', 1, '2026-02-01'),
    ], [
      mkSeries('backwards', 'expense', 't-exp', 1, 'monthly', '2019-01-10', { endDate: '2019-01-01' }),
      mkSeries('gone', 'expense', 't-exp', 1, 'monthly', '2018-01-01', { deletedAt: 9, updatedAt: 9 }),
      mkSeries('s', 'expense', 't-exp', 1, 'monthly', '2026-03-01', { endDate: '2030-01-01' }),
    ]));
    expect(ix.earliestDate).toBe('2026-02-01');
    expect(ix.latestEntryDate).toBe('2026-05-01');
    expect(buildIndex(fixtureA()).earliestDate).toBe('2026-10-01');
    expect(buildIndex(fixtureA()).latestEntryDate).toBe('2026-12-30');
  });

  it('a series can be the earliest record', () => {
    const ix = buildIndex(mkDataset([T_EXP], [mkEntry('e', 'expense', 't-exp', 1, '2026-05-01')],
      [mkSeries('s', 'expense', 't-exp', 1, 'yearly', '2025-05-01')]));
    expect(ix.earliestDate).toBe('2025-05-01');
    expect(ix.latestEntryDate).toBe('2026-05-01');
  });

  it('empty dataset', () => {
    const ix = buildIndex(mkDataset([]));
    expect(ix.entries).toEqual([]);
    expect(ix.series).toEqual([]);
    expect(ix.earliestDate).toBeNull();
    expect(ix.latestEntryDate).toBeNull();
  });

  it('tagsById includes archived and soft-deleted tags; tagOf falls back to a placeholder', () => {
    const arch = mkTag('arch', 'Old', 'expense', 3, { archivedAt: 7 });
    const del = mkTag('del', 'Gone', 'expense', 4, { deletedAt: 8, updatedAt: 8 });
    const ix = buildIndex(mkDataset([T_EXP, arch, del]));
    expect(ix.tagsById.get('arch')).toEqual(arch);
    expect(ix.tagsById.get('del')).toEqual(del);
    expect(tagOf(ix, 'del', 'expense')).toEqual(del);
    expect(tagOf(ix, 'nope', 'income')).toEqual({
      id: 'nope', name: '', kind: 'income', order: Number.MAX_SAFE_INTEGER, updatedAt: 0,
    });
  });

  it('entriesBetween is inclusive and in index order', () => {
    const ix = buildIndex(fixtureA());
    expect(entriesBetween(ix, d('2026-12-02'), d('2026-12-23')).map((e) => e.id)).toEqual(['E4', 'E7', 'E5']);
    expect(entriesBetween(ix, d('2026-12-24'), d('2026-12-29'))).toEqual([]);
    expect(entriesBetween(ix, d('2026-12-30'), d('2026-12-30')).map((e) => e.id)).toEqual(['E6']);
    expect(entriesBetween(ix, d('2026-12-05'), d('2026-12-05'))).toEqual([]); // E8 is deleted
    expect(entriesBetween(ix, d('2020-01-01'), d('2030-01-01')).map((e) => e.id))
      .toEqual(['E1', 'E2', 'E3', 'E4', 'E7', 'E5', 'E6']);
    expect(entriesBetween(ix, d('2026-12-23'), d('2026-12-01'))).toEqual([]);
  });
});

describe('Fixture A figures (§16.4)', () => {
  const ix = buildIndex(fixtureA());

  it('past months', () => {
    expectFigures(figuresForPeriod(ix, periodFromKey('M:2026-10-01')), {
      income: 6000000, budget: 4800000, spending: 2028000, variableSpending: 28000,
      underOver: 2772000, savings: 3972000,
    }, 'Oct');
    // Nov spending: S2 2000000 + S3 (49900/12)·16/30 + E2 150000 + E3 80000.
    const s3Nov = (49900 / 12) * 16 / 30;
    expectFigures(figuresForPeriod(ix, periodFromKey('M:2026-11-01')), {
      income: 6000000, budget: 4800000, spending: 2230000 + s3Nov, variableSpending: 230000,
      underOver: 4800000 - 2230000 - s3Nov, savings: 6000000 - 2230000 - s3Nov,
    }, 'Nov');
  });

  // Series contributions in the current period of each type (hand-derived, see §16.4):
  const s1 = { D: 6000000 * 12 / 365, W: 6000000 * 84 / 365, '2W': 6000000 * 168 / 365, M: 6000000, '3M': 18000000, Y: 18000000 };
  const s2 = { D: 2000000 * 12 / 365, W: 2000000 * 84 / 365, '2W': 2000000 * 168 / 365, M: 2000000, '3M': 6000000, Y: 6000000 };
  const s3 = { D: 49900 / 365, W: 49900 * 7 / 365, '2W': 49900 * 14 / 365, M: 49900 / 12, '3M': 12475 * 47 / 92, Y: 49900 };
  const s4 = { D: 0, W: 10000, '2W': 10000, M: 30000, '3M': 30000, Y: 30000 };
  // One-offs dated in the period. E6 (12-30) is in 2W, M, 3M, Y but not D or W.
  // D/W: E5 32000. 2W (12-21…01-03): E5 + E6 = 152000. M: E4 + E5 + E6 = 197000.
  // 3M/Y: E1 + E2 + E3 + E4 + E5 + E6 = 28000 + 150000 + 80000 + 45000 + 32000 + 120000 = 455000.
  const variable = { D: 32000, W: 32000, '2W': 152000, M: 197000, '3M': 455000, Y: 455000 };
  // E7 (₹5,000 income, no split) is on 12-10: inside M, 3M, Y only.
  const e7 = { D: 0, W: 0, '2W': 0, M: 500000, '3M': 500000, Y: 500000 };

  it.each(PERIOD_TYPES.map((t) => [t]))('current %s period', (t: PeriodType) => {
    const f = figuresForPeriod(ix, periodContaining(t, d('2026-12-23')));
    const income = s1[t] + e7[t];
    const budget = s1[t] * 0.8 + e7[t];
    const spending = s2[t] + s3[t] + s4[t] + variable[t];
    expectFigures(f, {
      income, budget, spending, variableSpending: variable[t],
      underOver: budget - spending, savings: income - spending,
    }, t);
    expect(f.period.key).toBe(periodContaining(t, d('2026-12-23')).key);
  });

  it('contract table literals (6-decimal values from §16.4)', () => {
    const lit: Record<PeriodType, number[]> = {
      // income, budget, spending, variableSpending, underOver, savings
      D: [197260.273973, 157808.219178, 97890.136986, 32000, 59918.082192, 99370.136986],
      W: [1380821.917808, 1104657.534247, 503230.958904, 32000, 601426.575342, 877590.958904],
      '2W': [2761643.835616, 2209315.068493, 1084461.917808, 152000, 1124853.150685, 1677181.917808],
      M: [6500000, 5300000, 2231158.333333, 197000, 3068841.666667, 4268841.666667],
      '3M': [18500000, 14900000, 6491373.097826, 455000, 8408626.902174, 12008626.902174],
      Y: [18500000, 14900000, 6534900, 455000, 8365100, 11965100],
    };
    for (const t of PERIOD_TYPES) {
      const f = figuresForPeriod(ix, periodContaining(t, d('2026-12-23')));
      MEASURES.forEach((k, i) => {
        // literals are rounded to 6 decimals: allow 1e-6 + rounding
        expect(Math.abs(f[k] - (lit[t][i] as number))).toBeLessThanOrEqual(1.5e-6);
      });
    }
  });

  it('variableSpending is exact and never includes a series, even a daily one in D', () => {
    const daily = mkSeries('daily', 'expense', 'food', 10000, 'daily', '2026-01-01');
    const ix2 = buildIndex(mkDataset(A_TAGS, A_ENTRIES, [...A_SERIES, daily]));
    for (const t of PERIOD_TYPES) {
      const f = figuresForPeriod(ix2, periodContaining(t, d('2026-12-23')));
      expect(f.variableSpending).toBe(variable[t]);
    }
    const dF = figuresForPeriod(ix2, periodFromKey('D:2026-12-23'));
    expectMoney(dF.spending, s2.D + s3.D + 10000 + 32000);
  });

  it('byTag in M view (December), keyed by tag and kind', () => {
    const f = figuresForPeriod(ix, periodFromKey('M:2026-12-01'));
    expect(f.byTag).toHaveLength(4);
    const food = tagFigures(f, 'food');
    expect(food).toEqual({ tagId: 'food', kind: 'expense', total: 107000, variable: 77000 }); // 45000+32000 + S4 30000
    const fun = tagFigures(f, 'fun', 'expense');
    expectMoney(fun.total, 120000 + 49900 / 12);
    expect(fun.variable).toBe(120000);
    expect(tagFigures(f, 'home', 'expense')).toEqual({ tagId: 'home', kind: 'expense', total: 2000000, variable: 0 });
    const salary = tagFigures(f, 'salary', 'income');
    expect(salary.kind).toBe('income');
    expect(salary.total).toBe(6500000);
  });

  it('TagFigures.variable is "one-offs only" for an income tag too (E7 is a one-off income)', () => {
    // NOTE contract §16.4's per-tag table shows salary variable 0; the TagFigures doc says
    // "variable: One-offs only", which makes it 500000. Reported as a contract gap.
    const f = figuresForPeriod(ix, periodFromKey('M:2026-12-01'));
    expect(tagFigures(f, 'salary', 'income').variable).toBe(500000);
  });

  it('tagFigures returns zeros (kind expense by default) for an absent tag', () => {
    const f = figuresForPeriod(ix, periodFromKey('M:2026-10-01'));
    expect(tagFigures(f, 'fun')).toEqual({ tagId: 'fun', kind: 'expense', total: 0, variable: 0 });
    expect(tagFigures(f, 'nope', 'income')).toEqual({ tagId: 'nope', kind: 'income', total: 0, variable: 0 });
    // Tags with nothing in the period are absent from byTag.
    expect(f.byTag.find((t) => t.tagId === 'fun')).toBeUndefined();
  });

  it('identities hold for every type and many periods', () => {
    for (const t of PERIOD_TYPES) {
      for (const p of periodsBetween(t, d('2026-09-01'), d('2027-03-31'))) {
        const f = figuresForPeriod(ix, p);
        expectMoney(f.underOver, f.budget - f.spending);
        expectMoney(f.savings, f.income - f.spending);
        const sum = (kind: string, k: 'total' | 'variable') =>
          f.byTag.filter((x) => x.kind === kind).reduce((a, x) => a + x[k], 0);
        expectMoney(sum('expense', 'total'), f.spending);
        expectMoney(sum('income', 'total'), f.income);
        expectMoney(sum('expense', 'variable'), f.variableSpending);
        for (const x of f.byTag) expect(x.total).toBeGreaterThan(0);
      }
    }
  });

  it('figures do not depend on the clock: past and far-future periods', () => {
    // Jan 2027: S1 + S2 occurrences, S3 share; nothing else.
    const jan = figuresForPeriod(ix, periodFromKey('M:2027-01-01'));
    expectMoney(jan.spending, 2000000 + 49900 / 12);
    expect(jan.income).toBe(6000000);
    expect(jan.variableSpending).toBe(0);
    const y2030 = figuresForPeriod(ix, periodFromKey('Y:2030-01-01'));
    expect(y2030.income).toBe(72000000);
    expect(y2030.spending).toBe(24000000 + 49900);
    const before = figuresForPeriod(ix, periodFromKey('M:2026-09-01'));
    expect({ ...before, period: null, byTag: [] }).toEqual({ ...ZERO_FIGURES, period: null, byTag: [] });
  });
});

describe('figures: what counts (§6.1)', () => {
  const base = [
    mkSeries('inc', 'income', 'pay', 1000000, 'monthly', '2026-01-01', { savingsPct: 25 }),
  ];
  it('archived and soft-deleted tags are still counted; deleted records are not', () => {
    const tags = [
      mkTag('arch', 'Archived', 'expense', 0, { archivedAt: 1 }),
      mkTag('dead', 'Dead', 'expense', 1, { deletedAt: 1 }),
      mkTag('pay', 'Pay', 'income', 0),
    ];
    const ix = buildIndex(mkDataset(tags, [
      mkEntry('a', 'expense', 'arch', 1000, '2026-12-05'),
      mkEntry('b', 'expense', 'dead', 2000, '2026-12-06'),
      mkEntry('c', 'expense', 'arch', 4000, '2026-12-07', { deletedAt: 9, updatedAt: 9 }),
      mkEntry('dangling', 'expense', 'missing-tag', 8000, '2026-12-08'),
    ], [
      ...base,
      mkSeries('gone', 'expense', 'arch', 500000, 'monthly', '2026-01-01', { deletedAt: 9, updatedAt: 9 }),
      mkSeries('dead-s', 'expense', 'dead', 30000, 'monthly', '2026-12-15'),
    ]));
    const f = figuresForPeriod(ix, periodFromKey('M:2026-12-01'));
    expect(f.spending).toBe(1000 + 2000 + 8000 + 30000);
    expect(f.variableSpending).toBe(11000);
    expect(tagFigures(f, 'dead').total).toBe(32000);
    expect(tagFigures(f, 'arch').total).toBe(1000);
  });

  it('budget applies each item\'s own split, to series contributions too', () => {
    const ix = buildIndex(mkDataset([T_INC, mkTag('pay', 'Pay', 'income', 1)], [
      mkEntry('i1', 'income', 't-inc', 100000, '2026-12-03', { savingsPct: 10 }),
      mkEntry('i2', 'income', 't-inc', 50000, '2026-12-04'),
      mkEntry('i3', 'income', 't-inc', 33333, '2026-12-05', { savingsPct: 100 }),
    ], base));
    const m = figuresForPeriod(ix, periodFromKey('M:2026-12-01'));
    expect(m.income).toBe(1000000 + 183333);
    expectMoney(m.budget, 750000 + 90000 + 50000 + 0);
    const day = figuresForPeriod(ix, periodFromKey('D:2026-12-23'));
    expectMoney(day.income, 1000000 * 12 / 365);
    expectMoney(day.budget, 1000000 * 12 / 365 * 0.75);
    expectMoney(day.underOver, day.budget);
    expectMoney(day.savings, day.income);
  });

  it('a savings split of 33% is not rounded', () => {
    const ix = buildIndex(mkDataset([T_INC], [
      mkEntry('i', 'income', 't-inc', 101, '2026-12-03', { savingsPct: 33 }),
    ]));
    expectMoney(figuresForPeriod(ix, periodFromKey('D:2026-12-03')).budget, 101 * 67 / 100); // 67.67
  });

  it('future-dated one-offs in the current period count (decisions #4)', () => {
    const ix = buildIndex(mkDataset([T_EXP, T_INC], [
      mkEntry('later', 'expense', 't-exp', 70000, '2026-12-30'),
      mkEntry('later-inc', 'income', 't-inc', 90000, '2026-12-31'),
    ]));
    const f = figuresForPeriod(ix, periodContaining('M', d('2026-12-23')));
    expect(f.spending).toBe(70000);
    expect(f.variableSpending).toBe(70000);
    expect(f.income).toBe(90000);
    expect(f.underOver).toBe(20000);
  });

  it('a record\'s own kind is used, not its tag\'s', () => {
    // An income entry pointing at an expense tag (possible after a merge) is still income.
    const ix = buildIndex(mkDataset([T_EXP], [mkEntry('x', 'income', 't-exp', 5000, '2026-12-01')]));
    const f = figuresForPeriod(ix, periodFromKey('M:2026-12-01'));
    expect(f.income).toBe(5000);
    expect(f.spending).toBe(0);
    expect(tagFigures(f, 't-exp', 'income').total).toBe(5000);
    expect(tagFigures(f, 't-exp', 'expense').total).toBe(0);
  });

  it('ZERO_FIGURES', () => {
    expect(ZERO_FIGURES).toEqual({ income: 0, budget: 0, spending: 0, variableSpending: 0, underOver: 0, savings: 0 });
  });
});

describe('figuresForRange', () => {
  const check = (ds: ReturnType<typeof fixtureA>, t: PeriodType, from: string, to: string) => {
    const ix = buildIndex(ds);
    const range = figuresForRange(ix, t, d(from), d(to));
    const single = periodsBetween(t, d(from), d(to)).map((p) => figuresForPeriod(ix, p));
    expect(range.map((f) => f.period.key)).toEqual(single.map((f) => f.period.key));
    range.forEach((f, i) => {
      const s = single[i] as PeriodFigures;
      for (const k of MEASURES) expectMoney(f[k], s[k], `${t} ${f.period.key} ${k}`);
      const key = (x: { tagId: string; kind: string }) => `${x.kind}:${x.tagId}`;
      expect(f.byTag.map(key).sort()).toEqual(s.byTag.map(key).sort());
      for (const x of s.byTag) {
        const y = tagFigures(f, x.tagId, x.kind);
        expectMoney(y.total, x.total);
        expectMoney(y.variable, x.variable);
      }
    });
  };
  it.each(PERIOD_TYPES.map((t) => [t]))('equals mapping figuresForPeriod — Fixture A, %s', (t: PeriodType) => {
    check(fixtureA(), t, '2026-09-15', '2027-02-10');
  });
  it.each(PERIOD_TYPES.map((t) => [t]))('equals mapping figuresForPeriod — random dataset, %s', (t: PeriodType) => {
    check(randomDataset(7), t, '2025-05-20', '2027-04-10');
  });
  it('from after to within one period still gives that period', () => {
    const ix = buildIndex(fixtureA());
    expect(figuresForRange(ix, 'M', d('2026-12-20'), d('2026-12-05')).map((f) => f.period.key)).toEqual(['M:2026-12-01']);
    expect(figuresForRange(ix, 'M', d('2026-12-20'), d('2026-11-05'))).toEqual([]);
  });
});
