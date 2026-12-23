// Independent spec tests for insights.ts (docs/core-api.md §10, §16.4; decisions #3, #5).
import { describe, expect, it } from 'vitest';
import { chartPoints, insights } from './insights';
import { buildIndex } from './index-data';
import { figuresForPeriod } from './figures';
import { periodContaining } from './periods';
import { fixedClock, momentOf } from './clock';
import {
  A_TAGS, T_EXP, expectMoney, fixtureA, mkDataset, mkEntry, mkSeries, mkTag,
} from './__spec__/fixtures';

const m = momentOf(fixedClock('2026-12-23', 0.5));
const ix = buildIndex(fixtureA());
const fr = 8.5 / 31;
const decSpending = 2000000 + 49900 / 12 + 30000 + 197000; // 2231158.333333
const projSpending = decSpending + 129000 * fr; // 2266529.301075
const avgNov = 2230000 + (49900 / 12) * 16 / 30;
const avgSpending = (2028000 + avgNov) / 2; // 2130108.888889

describe('insights, M view, Fixture A', () => {
  const model = insights(ix, 'M', m);

  it('period, figures, averages and projection', () => {
    expect(model.period.key).toBe('M:2026-12-01');
    expectMoney(model.figures.spending, decSpending);
    expect(model.averages.count).toBe(2);
    expectMoney(model.projection.spending, projSpending);
    expectMoney(model.projection.fractionRemaining, fr);
  });

  it('summary cards: four, in order, budget headline is the actual under/over (decisions #5)', () => {
    expect(model.summary.map((c) => c.measure)).toEqual(['budget', 'spending', 'income', 'savings']);
    const [budget, spending, income, savings] = model.summary;
    expectMoney(budget?.actual ?? NaN, 5300000 - decSpending); // 3068841.666667
    expectMoney(budget?.projected ?? NaN, 5300000 - projSpending); // 3033470.698925
    expectMoney(budget?.average ?? NaN, 4800000 - avgSpending); // 2669891.111111
    expect(budget?.direction).toBe('up'); // ₹30,335 vs ₹26,699
    expectMoney(spending?.actual ?? NaN, decSpending);
    expectMoney(spending?.projected ?? NaN, projSpending);
    expectMoney(spending?.average ?? NaN, avgSpending);
    expect(spending?.direction).toBe('up'); // ₹22,665 vs ₹21,301
    expect(income?.actual).toBe(6500000);
    expect(income?.projected).toBe(6500000);
    expect(income?.average).toBe(6000000);
    expect(income?.direction).toBe('up');
    expectMoney(savings?.actual ?? NaN, 6500000 - decSpending);
    expectMoney(savings?.projected ?? NaN, 6500000 - projSpending);
    expectMoney(savings?.average ?? NaN, 6000000 - avgSpending);
    expect(savings?.direction).toBe('up');
  });

  it('the Transactions header equals the Budget card in M view', () => {
    const header = figuresForPeriod(ix, periodContaining('M', m.today)).underOver;
    expect(model.summary[0]?.actual).toBe(header);
  });

  it('highlights', () => {
    const h = model.highlights;
    expect(h.mostSpendy?.tagId).toBe('fun');
    expect(h.mostSpendy?.variable).toBe(120000);
    expectMoney(h.mostSpendy?.share ?? NaN, 120000 / 197000); // 0.609137
    expect(h.biggestJump?.tagId).toBe('fun');
    const funProjected = 120000 + 49900 / 12 + 40000 * fr;
    const funAvg = (80000 + (49900 / 12) * 16 / 30) / 2;
    expectMoney(h.biggestJump?.projected ?? NaN, funProjected);
    expectMoney(h.biggestJump?.average ?? NaN, funAvg);
    expectMoney(h.biggestJump?.change ?? NaN, funProjected - funAvg); // +94017.186380
    // food is +42403.225806 and home is 0: no tag is below its average.
    expect(h.biggestDrop).toBeNull();
  });

  it('tag cards: expense tags with total > 0, in tag order', () => {
    expect(model.tagCards.map((c) => c.tagId)).toEqual(['food', 'home', 'fun']);
    const [food, home, fun] = model.tagCards;
    expect(food?.actual).toBe(107000);
    expect(food?.variable).toBe(77000);
    expectMoney(food?.projected ?? NaN, 107000 + 89000 * fr); // 131403.225806
    expect(food?.average).toBe(89000);
    expect(food?.direction).toBe('up');
    expect(home?.actual).toBe(2000000);
    expect(home?.projected).toBe(2000000);
    expect(home?.average).toBe(2000000);
    expect(home?.direction).toBe('flat');
    expectMoney(fun?.actual ?? NaN, 120000 + 49900 / 12);
    expectMoney(fun?.projected ?? NaN, 120000 + 49900 / 12 + 40000 * fr); // 135126.075269
    expectMoney(fun?.average ?? NaN, (80000 + (49900 / 12) * 16 / 30) / 2); // 41108.888889
    expect(fun?.direction).toBe('up');
  });

  it('only projections move with the clock', () => {
    const later = insights(ix, 'M', momentOf(fixedClock('2026-12-23', 0.75)));
    expect(later.figures).toEqual(model.figures);
    expect(later.averages).toEqual(model.averages);
    expectMoney(later.projection.spending, decSpending + 129000 * 8.25 / 31); // 2265488.978495
  });
});

describe('insights, 3M and Y (no complete previous period)', () => {
  for (const t of ['3M', 'Y'] as const) {
    it(`${t}: averages null, directions none, projections = actuals, no drop/jump`, () => {
      const model = insights(ix, t, m);
      expect(model.averages.count).toBe(0);
      for (const c of model.summary) {
        expect(c.average).toBeNull();
        expect(c.direction).toBe('none');
        expectMoney(c.projected, c.actual);
      }
      for (const c of model.tagCards) {
        expect(c.average).toBeNull();
        expect(c.direction).toBe('none');
        expectMoney(c.projected, c.actual);
      }
      expect(model.highlights.biggestDrop).toBeNull();
      expect(model.highlights.biggestJump).toBeNull();
    });
  }
  it('3M mostSpendy is still computed: food (255000 of 455000)', () => {
    const h = insights(ix, '3M', m).highlights;
    // Q4 variable: food E1+E2+E4+E5 = 28000+150000+45000+32000 = 255000; fun E3+E6 = 200000.
    expect(h.mostSpendy?.tagId).toBe('food');
    expect(h.mostSpendy?.variable).toBe(255000);
    expectMoney(h.mostSpendy?.share ?? NaN, 255000 / 455000);
  });
});

describe('highlights edge cases', () => {
  const tags = [
    mkTag('a', 'A', 'expense', 0), mkTag('b', 'B', 'expense', 1), mkTag('c', 'C', 'expense', 2, { archivedAt: 3 }),
  ];
  it('mostSpendy ties go to the earlier tag; null when there is no variable spending', () => {
    const ds = mkDataset(tags, [
      mkEntry('e1', 'expense', 'b', 5000, '2026-12-02'),
      mkEntry('e2', 'expense', 'a', 5000, '2026-12-03'),
    ]);
    expect(insights(buildIndex(ds), 'M', m).highlights.mostSpendy?.tagId).toBe('a');
    const onlySeries = mkDataset(tags, [], [mkSeries('s', 'expense', 'a', 1000, 'monthly', '2026-12-01')]);
    expect(insights(buildIndex(onlySeries), 'M', m).highlights.mostSpendy).toBeNull();
  });

  it('a drop below 1 rupee (as displayed) does not qualify; a candidate with nothing this period can be the drop', () => {
    const ds = mkDataset(tags, [
      // November (the only averaged month): a 100000, b 40, c (archived) 60000
      mkEntry('n1', 'expense', 'a', 100000, '2026-11-05'),
      mkEntry('n2', 'expense', 'b', 40, '2026-11-06'),
      mkEntry('n3', 'expense', 'c', 60000, '2026-11-07'),
      // December so far: a 150000
      mkEntry('d1', 'expense', 'a', 150000, '2026-12-01'),
    ]);
    const model = insights(buildIndex(ds), 'M', m);
    expect(model.averages.count).toBe(1);
    // a: projected 150000 + 100000·fr; change = 50000 + 100000·fr > 0 → jump.
    expect(model.highlights.biggestJump?.tagId).toBe('a');
    expectMoney(model.highlights.biggestJump?.change ?? NaN, 50000 + 100000 * fr - 0);
    // c (archived, no December activity): projected 0 + 60000·fr, avg 60000 → change −60000·(1 − fr).
    // b: projected 40·fr, avg 40 → change ≈ −29 paise: |roundRupees| = 0 < 1, does not qualify.
    expect(model.highlights.biggestDrop?.tagId).toBe('c');
    expectMoney(model.highlights.biggestDrop?.change ?? NaN, 60000 * fr - 60000);
    // Tag cards list only tags with total > 0 this period.
    expect(model.tagCards.map((c) => c.tagId)).toEqual(['a']);
  });

  it('when the only fall is under ₹1 as displayed, there is no biggest drop', () => {
    const ds = mkDataset(tags, [
      mkEntry('n1', 'expense', 'a', 100000, '2026-11-05'),
      mkEntry('n2', 'expense', 'b', 40, '2026-11-06'),
      mkEntry('d1', 'expense', 'a', 150000, '2026-12-01'),
    ]);
    // b: projected 40·fr ≈ 10.97, average 40 → change ≈ −29 paise → roundRupees 0 → does not qualify.
    const h = insights(buildIndex(ds), 'M', m).highlights;
    expect(h.biggestJump?.tagId).toBe('a');
    expect(h.biggestDrop).toBeNull();
  });

  it('archived tags still get a card when they have activity', () => {
    const ds = mkDataset(tags, [mkEntry('x', 'expense', 'c', 100, '2026-12-01'), mkEntry('y', 'expense', 'a', 100, '2026-12-02')]);
    expect(insights(buildIndex(ds), 'M', m).tagCards.map((c) => c.tagId)).toEqual(['a', 'c']);
  });
});

describe('chartPoints', () => {
  it('last maxBars periods ending with the current, never before the earliest data', () => {
    const pts = chartPoints(ix, 'M', m, 12);
    expect(pts.map((p) => p.period.key)).toEqual(['M:2026-10-01', 'M:2026-11-01', 'M:2026-12-01']);
    expect(pts[0]?.projection).toBeUndefined();
    expect(pts[1]?.projection).toBeUndefined();
    expectMoney(pts[2]?.projection?.spending ?? NaN, projSpending);
    expect(pts[1]?.figures.variableSpending).toBe(230000);
    expect(chartPoints(ix, 'M', m, 2).map((p) => p.period.key)).toEqual(['M:2026-11-01', 'M:2026-12-01']);
    expect(chartPoints(ix, 'M', m, 1).map((p) => p.period.key)).toEqual(['M:2026-12-01']);
  });
  it('W view and D view lengths', () => {
    expect(chartPoints(ix, 'W', m, 6).map((p) => p.period.key))
      .toEqual(['W:2026-11-16', 'W:2026-11-23', 'W:2026-11-30', 'W:2026-12-07', 'W:2026-12-14', 'W:2026-12-21']);
    expect(chartPoints(ix, 'D', m, 400)).toHaveLength(84); // 2026-10-01 … 2026-12-23
  });
  it('always at least the current period, even with no data', () => {
    const pts = chartPoints(buildIndex(mkDataset(A_TAGS)), 'Y', m, 5);
    expect(pts.map((p) => p.period.key)).toEqual(['Y:2026-01-01']);
    expect(pts[0]?.projection).toBeDefined();
  });
  it('data that starts in the future: still just the current period', () => {
    const pts = chartPoints(buildIndex(mkDataset([T_EXP], [mkEntry('f', 'expense', 't-exp', 1, '2027-05-01')])), 'M', m, 5);
    expect(pts.map((p) => p.period.key)).toEqual(['M:2026-12-01']);
  });
});
