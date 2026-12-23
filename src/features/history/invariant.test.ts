// The Phase 5–6 gate invariant, swept over every period of every type on the
// real store (fake IndexedDB), the core module and the screens' view models:
//
//   History card totals = Insights figures = Transactions header (M),
//   for all six period types, both groupings and all three views (no search),
//   and the rows History lists add up to the card totals.
//
// e2e/invariant.spec.ts reads the same numbers off the rendered screens.
import { describe, expect, it } from 'vitest';
import { parseBackup, serializeBackup } from '../../core/backup';
import { fixedClock, momentOf } from '../../core/clock';
import { figuresForPeriod } from '../../core/figures';
import { historySummaries, type HistoryCardSummary, type HistoryQuery } from '../../core/history';
import type { DatasetIndex } from '../../core/index-data';
import { chartPoints, insights } from '../../core/insights';
import { formatMoney } from '../../core/money';
import { periodContaining, periodsBetween } from '../../core/periods';
import {
  defaultSettings,
  PERIOD_TYPES,
  type HistoryGrouping,
  type HistoryView,
  type LocalDate,
  type PeriodType,
} from '../../core/types';
import { selectIndex } from '../../state/selectors';
import { GATE_NOW, GATE_TODAY, gateDataset } from '../../test-support/gateFixture';
import { freshFactory, movableClock, testApp } from '../../test-support/storage';
import { MAX_BARS } from '../insights/chartMath';
import { monthUnderOver } from '../transactions/BudgetHeader';
import { HistoryModel, repeatingKey, scaledDefaults, tagKey, type HeightClass } from './model';
import { HeightCache } from './virtual';

const GROUPINGS: readonly HistoryGrouping[] = ['date', 'tag'];
const VIEWS: readonly HistoryView[] = ['all', 'nonRecurring', 'recurring'];
const D = (s: string) => s as LocalDate;
const money = (n: number): string => formatMoney(n, '₹');

/** The store after a restore of the fixture and a few edits made through the app's own actions. */
async function seededIndex(): Promise<DatasetIndex> {
  const t = testApp({ factory: freshFactory(), clock: movableClock(GATE_TODAY, GATE_NOW) });
  await t.app.bootstrap();
  const parsed = parseBackup(serializeBackup(gateDataset(), defaultSettings('gate-device'), GATE_NOW));
  if (!parsed.ok) throw new Error(`fixture does not parse: ${JSON.stringify(parsed.errors)}`);
  await t.app.restoreBackup(parsed.value, 'replace');

  // The edit flows of §7.5, so their results are part of what is checked.
  await t.app.editSeriesFrom('g-s-salary', { memo: 'Pay' }, D('2026-09-15'), { amountMinor: 9_600_000 });
  await t.app.editSeriesFrom('g-s-paper', {}, D('2026-12-23'), { amountMinor: 18_000, frequency: 'daily' });
  await t.app.editSeries('g-s-insurance', { amountMinor: 1_260_000 });
  const e = await t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 64_000, date: GATE_TODAY });
  await t.app.editEntry(e.id, { date: D('2026-12-22'), amountMinor: 65_050 });
  const gone = await t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 5_000_000, date: GATE_TODAY });
  await t.app.deleteEntry(gone.id);
  await t.app.deleteSeries('g-s-tax');
  await t.app.restoreSeries('g-s-tax'); // Undo
  const back = await t.app.addEntry({ kind: 'income', tagId: 'seed-income-gift', amountMinor: 123_400, date: D('2026-12-01') });
  await t.app.deleteEntry(back.id);
  await t.app.restoreEntry(back.id); // Undo

  const state = t.app.getState();
  expect(state.status).toBe('ready');
  return selectIndex(state);
}

interface Totals {
  income: number;
  spending: number;
  rows: number;
}

/** What the History screen shows for a query: each card's header, and the sum of the rows listed under it. */
function historyScreen(ix: DatasetIndex, type: PeriodType, q: HistoryQuery) {
  const summaries = historySummaries(ix, type, q, GATE_TODAY);
  const model = new HistoryModel(ix, q, summaries);
  const heights = new HeightCache<HeightClass>(scaledDefaults(17));
  // Build every card, then expand every group, as a user who opened them all would see.
  let layout = model.layout(new Set(), heights);
  while (model.resolve(layout, { start: 0, end: layout.items.length }, Infinity)) layout = model.layout(new Set(), heights);
  const expanded = new Set<string>();
  for (const s of summaries) {
    const card = model.card(s);
    if (!card) throw new Error(`card ${s.period.key} was not built`);
    if (card.grouping === 'date') expanded.add(repeatingKey(s.period.key));
    else for (const g of card.tags) expanded.add(tagKey(s.period.key, g.tagId, g.kind));
  }
  layout = model.layout(expanded, heights);

  const heads = new Map<string, HistoryCardSummary>();
  const listed = new Map<string, Totals>();
  for (const it of layout.items) {
    if (it.type === 'head') {
      heads.set(it.card, it.summary);
      listed.set(it.card, { income: 0, spending: 0, rows: 0 });
    } else if (it.type === 'row' || it.type === 'share' || it.type === 'tagRow') {
      const sum = listed.get(it.card);
      if (!sum) throw new Error('row before its card header');
      if (it.row.kind === 'income') sum.income += it.row.amount;
      else sum.spending += it.row.amount;
      sum.rows++;
    } else if (it.type === 'pending') {
      throw new Error('a card was left unbuilt');
    }
  }
  return { heads, listed, order: summaries.map((s) => s.period.key) };
}

describe('gate invariant: History = Insights = Transactions header', async () => {
  const ix = await seededIndex();
  const moment = momentOf(fixedClock(GATE_TODAY, 0.5, GATE_NOW));

  it('the fixture exercises both contribution modes, splits and tombstones', () => {
    expect(ix.series.length).toBeGreaterThanOrEqual(16); // 14 live + two splits
    expect(ix.series.some((s) => s.id === 'g-s-gone')).toBe(false);
    expect(ix.earliestDate?.slice(0, 7)).toBe('2025-03');
    expect(ix.latestEntryDate).toBe('2026-12-28');
  });

  for (const type of PERIOD_TYPES) {
    describe(`${type} view`, () => {
      const current = periodContaining(type, GATE_TODAY);
      const screens = new Map<string, ReturnType<typeof historyScreen>>();
      for (const grouping of GROUPINGS) {
        for (const view of VIEWS) screens.set(`${grouping}|${view}`, historyScreen(ix, type, { grouping, view, search: '' }));
      }
      const get = (grouping: HistoryGrouping, view: HistoryView) => {
        const s = screens.get(`${grouping}|${view}`);
        if (!s) throw new Error('no screen');
        return s;
      };

      it('rows listed under each card add up to its header, in every grouping and view', () => {
        for (const [name, screen] of screens) {
          expect(screen.heads.size, name).toBeGreaterThan(0);
          for (const [card, head] of screen.heads) {
            const sum = screen.listed.get(card);
            expect(sum?.income, `${name} ${card} income`).toBeCloseTo(head.income, 6);
            expect(sum?.spending, `${name} ${card} spending`).toBeCloseTo(head.spending, 6);
            expect(sum?.rows, `${name} ${card} rows`).toBe(head.rowCount);
          }
        }
      });

      it('View All totals equal the §6 figures for every period, and both groupings agree', () => {
        const date = get('date', 'all');
        const tag = get('tag', 'all');
        expect(tag.order).toEqual(date.order);
        if (ix.earliestDate === null) throw new Error('no data');
        // History runs up to the period of the latest one-off (28 Dec), not beyond (core-api §17 q4).
        const periods = periodsBetween(type, ix.earliestDate, D('2026-12-28'));
        let withCard = 0;
        for (const p of periods) {
          const f = figuresForPeriod(ix, p);
          const head = date.heads.get(p.key);
          if (!head) {
            // No card only when there is nothing at all in the period.
            expect(f.income, p.key).toBe(0);
            expect(f.spending, p.key).toBe(0);
            continue;
          }
          withCard++;
          expect(head.income, `${p.key} income`).toBeCloseTo(f.income, 6);
          expect(head.spending, `${p.key} spending`).toBeCloseTo(f.spending, 6);
          expect(money(head.income)).toBe(money(f.income));
          expect(money(head.spending)).toBe(money(f.spending));
          const other = tag.heads.get(p.key);
          expect(other?.income, `${p.key} tag income`).toBe(head.income);
          expect(other?.spending, `${p.key} tag spending`).toBe(head.spending);
        }
        expect(withCard).toBe(date.heads.size);
      });

      it('Non-Recurring + Recurring = All, and Non-Recurring spending is the variable spending', () => {
        for (const grouping of GROUPINGS) {
          const all = get(grouping, 'all');
          const one = get(grouping, 'nonRecurring');
          const rep = get(grouping, 'recurring');
          for (const [card, head] of all.heads) {
            const a = one.heads.get(card);
            const b = rep.heads.get(card);
            expect((a?.income ?? 0) + (b?.income ?? 0), `${card} income`).toBeCloseTo(head.income, 6);
            expect((a?.spending ?? 0) + (b?.spending ?? 0), `${card} spending`).toBeCloseTo(head.spending, 6);
            expect((a?.rowCount ?? 0) + (b?.rowCount ?? 0), `${card} rows`).toBe(head.rowCount);
            expect(a?.spending ?? 0, `${card} variable`).toBe(figuresForPeriod(ix, head.period).variableSpending);
          }
          for (const card of [...one.heads.keys(), ...rep.heads.keys()]) expect(all.heads.has(card), card).toBe(true);
        }
      });

      it('the Insights cards show the current History card’s totals', () => {
        const model = insights(ix, type, moment);
        expect(model.period.key).toBe(current.key);
        const head = get('date', 'all').heads.get(current.key);
        if (!head) throw new Error('no current card');
        const [budget, spending, income, savings] = model.summary;
        expect(income?.actual).toBeCloseTo(head.income, 6);
        expect(spending?.actual).toBeCloseTo(head.spending, 6);
        expect(money(income?.actual ?? NaN)).toBe(money(head.income));
        expect(money(spending?.actual ?? NaN)).toBe(money(head.spending));
        expect(savings?.actual).toBeCloseTo(head.income - head.spending, 6);
        expect(budget?.actual).toBe(figuresForPeriod(ix, current).underOver);
        // Budget = income less the saved part, so it can never exceed income.
        expect((budget?.actual ?? 0) + head.spending).toBeLessThanOrEqual(head.income + 1e-6);
        // The tag cards add up to the spending card.
        const tags = model.tagCards.reduce((a, c) => a + c.actual, 0);
        expect(tags).toBeCloseTo(head.spending, 6);
      });

      it('every chart bar equals the History card of its period', () => {
        const points = chartPoints(ix, type, moment, MAX_BARS);
        expect(points.length).toBeGreaterThan(1);
        const all = get('tag', 'all');
        for (const pt of points) {
          const head = all.heads.get(pt.period.key);
          expect(money(pt.figures.income), `${pt.period.key} income`).toBe(money(head?.income ?? 0));
          expect(money(pt.figures.spending), `${pt.period.key} spending`).toBe(money(head?.spending ?? 0));
        }
      });
    });
  }

  it('the Transactions header is the Insights Budget headline in M view', () => {
    const header = monthUnderOver(ix, GATE_TODAY);
    const budget = insights(ix, 'M', moment).summary[0];
    expect(budget?.measure).toBe('budget');
    expect(header).toBe(budget?.actual);
    const f = figuresForPeriod(ix, periodContaining('M', GATE_TODAY));
    expect(header).toBeCloseTo(f.budget - f.spending, 6);
  });
});
