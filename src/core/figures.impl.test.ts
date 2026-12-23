import { describe, expect, it } from 'vitest';
import { averages, tagAverage } from './averages';
import { fixedClock, momentOf } from './clock';
import { toLocalDate } from './dates';
import { figuresForPeriod, figuresForRange, tagFigures } from './figures';
import type { Figures, PeriodFigures } from './figures';
import { buildIndex, entriesBetween } from './index-data';
import { chartPoints, insights } from './insights';
import { fractionRemaining, periodContaining, periodFromKey } from './periods';
import { direction, project, projectTag } from './projections';
import { fixtureA } from './test-support/fixtures';
import type { PeriodType } from './types';
import { PERIOD_TYPES } from './types';

const d = toLocalDate;
const TOL = 6;
const ix = buildIndex(fixtureA());
const TODAY = d('2026-12-23');
const moment = momentOf(fixedClock('2026-12-23', 0.5));

function expectFigures(f: Figures, want: Partial<Record<keyof Figures, number>>): void {
  for (const [k, v] of Object.entries(want)) expect(f[k as keyof Figures], k).toBeCloseTo(v, TOL);
}

describe('index', () => {
  it('drops deleted records and finds the data range', () => {
    expect(ix.entries.map((e) => e.id)).toEqual(['E1', 'E2', 'E3', 'E4', 'E7', 'E5', 'E6']);
    expect(ix.series.map((s) => s.id)).toEqual(['S1', 'S2', 'S3', 'S4']);
    expect(ix.earliestDate).toBe('2026-10-01');
    expect(ix.latestEntryDate).toBe('2026-12-30');
    expect(entriesBetween(ix, d('2026-12-01'), d('2026-12-23')).map((e) => e.id)).toEqual(['E4', 'E7', 'E5']);
  });
});

describe('Fixture A figures §16.4', () => {
  it('past months', () => {
    expectFigures(figuresForPeriod(ix, periodFromKey('M:2026-10-01')), {
      income: 6000000, budget: 4800000, spending: 2028000, variableSpending: 28000, underOver: 2772000, savings: 3972000,
    });
    expectFigures(figuresForPeriod(ix, periodFromKey('M:2026-11-01')), {
      income: 6000000, budget: 4800000, spending: 2232217.777778, variableSpending: 230000,
      underOver: 2567782.222222, savings: 3767782.222222,
    });
  });

  const current: Record<PeriodType, Record<keyof Figures, number>> = {
    D: { income: 197260.273973, budget: 157808.219178, spending: 97890.136986, variableSpending: 32000, underOver: 59918.082192, savings: 99370.136986 },
    W: { income: 1380821.917808, budget: 1104657.534247, spending: 503230.958904, variableSpending: 32000, underOver: 601426.575342, savings: 877590.958904 },
    '2W': { income: 2761643.835616, budget: 2209315.068493, spending: 1084461.917808, variableSpending: 152000, underOver: 1124853.150685, savings: 1677181.917808 },
    M: { income: 6500000, budget: 5300000, spending: 2231158.333333, variableSpending: 197000, underOver: 3068841.666667, savings: 4268841.666667 },
    '3M': { income: 18500000, budget: 14900000, spending: 6491373.097826, variableSpending: 455000, underOver: 8408626.902174, savings: 12008626.902174 },
    Y: { income: 18500000, budget: 14900000, spending: 6534900, variableSpending: 455000, underOver: 8365100, savings: 11965100 },
  };

  it.each(PERIOD_TYPES)('current period %s', (t) => {
    const f = figuresForPeriod(ix, periodContaining(t, TODAY));
    expectFigures(f, current[t]);
    // byTag identities
    const sum = (k: 'expense' | 'income', m: 'total' | 'variable'): number =>
      f.byTag.filter((x) => x.kind === k).reduce((a, x) => a + x[m], 0);
    expect(sum('expense', 'total')).toBeCloseTo(f.spending, TOL);
    expect(sum('income', 'total')).toBeCloseTo(f.income, TOL);
    expect(sum('expense', 'variable')).toBe(f.variableSpending);
  });

  it('figuresForRange equals mapping figuresForPeriod', () => {
    for (const t of PERIOD_TYPES) {
      const range = figuresForRange(ix, t, d('2026-09-01'), d('2027-02-01'));
      for (const f of range) expect(f).toEqual(figuresForPeriod(ix, f.period));
    }
  });

  it('tagFigures returns zeros when absent', () => {
    const f = figuresForPeriod(ix, periodFromKey('M:2026-12-01'));
    expect(tagFigures(f, 'nope')).toEqual({ tagId: 'nope', kind: 'expense', total: 0, variable: 0 });
    expect(tagFigures(f, 'food').total).toBe(107000);
  });
});

describe('Fixture A averages §16.4', () => {
  const want: Record<'D' | 'W' | '2W' | 'M', { count: number; first: string } & Record<keyof Figures, number>> = {
    D: { count: 83, first: 'D:2026-10-01', income: 203284.370358, budget: 163832.315564, spending: 66555.954071, variableSpending: 3650.60241, underOver: 97276.361493, savings: 136728.416287 },
    W: { count: 12, first: 'W:2026-09-28', income: 1373173.515982, budget: 1106872.146119, spending: 449244.611872, variableSpending: 25250, underOver: 657627.534247, savings: 923928.90411 },
    '2W': { count: 6, first: '2W:2026-09-28', income: 2746347.031963, budget: 2213744.292237, spending: 898489.223744, variableSpending: 50500, underOver: 1315255.068493, savings: 1847857.808219 },
    M: { count: 2, first: 'M:2026-10-01', income: 6000000, budget: 4800000, spending: 2130108.888889, variableSpending: 129000, underOver: 2669891.111111, savings: 3869891.111111 },
  };
  it.each(['D', 'W', '2W', 'M'] as const)('%s', (t) => {
    const a = averages(ix, t, TODAY);
    const { count, first, ...figs } = want[t];
    expect(a.count).toBe(count);
    expect(a.first?.key).toBe(first);
    expect(a.figures).not.toBeNull();
    expectFigures(a.figures as Figures, figs);
  });
  it.each(['3M', 'Y'] as const)('%s has no average', (t) => {
    const a = averages(ix, t, TODAY);
    expect(a).toMatchObject({ count: 0, first: null, last: null, figures: null, byTag: [] });
  });
  it('per-tag M averages', () => {
    const a = averages(ix, 'M', TODAY);
    expect(tagAverage(a, 'food').total).toBeCloseTo(89000, TOL);
    expect(tagAverage(a, 'food').variable).toBeCloseTo(89000, TOL);
    expect(tagAverage(a, 'fun').total).toBeCloseTo(41108.888889, TOL);
    expect(tagAverage(a, 'fun').variable).toBeCloseTo(40000, TOL);
    expect(tagAverage(a, 'home').total).toBeCloseTo(2000000, TOL);
    expect(tagAverage(a, 'salary', 'income').total).toBeCloseTo(6000000, TOL);
  });
});

describe('Fixture A projections §16.4', () => {
  const want = {
    D: { spending: 99715.438191, underOver: 58092.780987, savings: 97544.835781 },
    W: { spending: 519463.101761, underOver: 585194.432485, savings: 861358.816047 },
    '2W': { spending: 1125944.060665, underOver: 1083371.007828, savings: 1635699.774951 },
    M: { spending: 2266529.301075, underOver: 3033470.698925, savings: 4233470.698925 },
  } as const;
  it.each(PERIOD_TYPES)('%s', (t) => {
    const p = periodContaining(t, TODAY);
    const f = figuresForPeriod(ix, p);
    const pr = project(f, averages(ix, t, TODAY), fractionRemaining(p, moment));
    expect(pr.income).toBe(f.income);
    expect(pr.budget).toBe(f.budget);
    if (t === '3M' || t === 'Y') {
      expect(pr.spending).toBe(f.spending);
      expect(pr.underOver).toBeCloseTo(f.underOver, TOL);
    } else {
      expectFigures(pr as unknown as Figures, want[t]);
    }
  });

  it('per tag in M', () => {
    const p = periodContaining('M', TODAY);
    const f: PeriodFigures = figuresForPeriod(ix, p);
    const a = averages(ix, 'M', TODAY);
    const fr = fractionRemaining(p, moment);
    expect(projectTag(f, a, 'food', 'expense', fr)).toBeCloseTo(131403.225806, TOL);
    expect(projectTag(f, a, 'fun', 'expense', fr)).toBeCloseTo(135126.075269, TOL);
    expect(projectTag(f, a, 'home', 'expense', fr)).toBeCloseTo(2000000, TOL);
    expect(projectTag(f, a, 'salary', 'income', fr)).toBe(6500000);
  });

  it('only projections move with the clock', () => {
    const m2 = momentOf(fixedClock('2026-12-23', 0.75));
    const a = insights(ix, 'M', moment);
    const b = insights(ix, 'M', m2);
    expect(b.figures).toEqual(a.figures);
    expect(b.averages).toEqual(a.averages);
    expect(b.projection.spending).toBeCloseTo(2265488.978495, TOL);
  });

  it('direction compares displayed rupees', () => {
    expect(direction(1, null)).toBe('none');
    expect(direction(149, 100)).toBe('flat');
    expect(direction(150, 100)).toBe('up');
    expect(direction(-150, -100)).toBe('down');
  });
});

describe('Fixture A insights §16.4', () => {
  it('M view', () => {
    const m = insights(ix, 'M', moment);
    expect(m.summary.map((s) => s.measure)).toEqual(['budget', 'spending', 'income', 'savings']);
    expect(m.summary.map((s) => s.direction)).toEqual(['up', 'up', 'up', 'up']);
    expect(m.summary[0]?.actual).toBeCloseTo(3068841.666667, TOL);
    expect(m.summary[0]?.projected).toBeCloseTo(3033470.698925, TOL);
    expect(m.summary[0]?.average).toBeCloseTo(2669891.111111, TOL);
    expect(m.highlights.mostSpendy?.tagId).toBe('fun');
    expect(m.highlights.mostSpendy?.variable).toBe(120000);
    expect(m.highlights.mostSpendy?.share).toBeCloseTo(0.609137, TOL);
    expect(m.highlights.biggestJump?.tagId).toBe('fun');
    expect(m.highlights.biggestJump?.change).toBeCloseTo(94017.18638, TOL);
    expect(m.highlights.biggestDrop).toBeNull();
    expect(m.tagCards.map((c) => c.tagId)).toEqual(['food', 'home', 'fun']);
  });

  it.each(['3M', 'Y'] as const)('%s view has no averages', (t) => {
    const m = insights(ix, t, moment);
    expect(m.summary.every((s) => s.average === null && s.direction === 'none')).toBe(true);
    expect(m.tagCards.every((c) => c.average === null && c.direction === 'none')).toBe(true);
    expect(m.highlights.biggestDrop).toBeNull();
    expect(m.highlights.biggestJump).toBeNull();
  });

  it('chartPoints never starts before the data', () => {
    const pts = chartPoints(ix, 'M', moment, 12);
    expect(pts.map((p) => p.period.key)).toEqual(['M:2026-10-01', 'M:2026-11-01', 'M:2026-12-01']);
    expect(pts[2]?.projection?.spending).toBeCloseTo(2266529.301075, TOL);
    expect(pts[0]?.projection).toBeUndefined();
    expect(chartPoints(ix, 'M', moment, 2).map((p) => p.period.key)).toEqual(['M:2026-11-01', 'M:2026-12-01']);
    expect(chartPoints(buildIndex({ tags: [], entries: [], series: [] }), 'D', moment, 5)).toHaveLength(1);
  });
});
