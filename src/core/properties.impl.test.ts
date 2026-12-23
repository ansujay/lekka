import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays, addMonthsClamped, daysInMonth, epochDay, fromEpochDay, fromYmd, ymd } from './dates';
import { figuresForPeriod } from './figures';
import { historyCard, historySummaries } from './history';
import type { HistoryCard, HistoryQuery, HistoryRow } from './history';
import { buildIndex } from './index-data';
import { mergeDatasets } from './merge';
import { nextPeriod, periodContaining, periodsBetween } from './periods';
import { contributionMode, countOccurrences, occurrenceDate, occurrencesBetween, seriesContribution } from './recurrence';
import { series, tag } from './test-support/fixtures';
import type { Dataset, Entry, LocalDate, Series, Tag } from './types';
import { FREQUENCIES, PERIOD_TYPES } from './types';

const BASE = epochDay(fromYmd(2025, 6, 1));
const dateArb = (span = 900): fc.Arbitrary<LocalDate> => fc.integer({ min: 0, max: span }).map((n) => fromEpochDay(BASE + n));
const kindArb = fc.constantFrom('expense' as const, 'income' as const);
const memoArb = fc.option(fc.constantFrom('Lunch', 'Rent', 'fun night', 'Ä café', 'x,y'), { nil: undefined });

const TAGS: Tag[] = [
  tag('food', 'Food', 'expense', 0),
  tag('fun', 'Fun', 'expense', 1, { archivedAt: 5 }),
  tag('home', 'Home', 'expense', 2, { deletedAt: 9 }),
  tag('salary', 'Salary', 'income', 0),
  tag('gift', 'Gift', 'income', 1),
];
const tagFor = (kind: 'expense' | 'income', i: number): string =>
  kind === 'expense' ? (['food', 'fun', 'home'][i % 3] as string) : (['salary', 'gift'][i % 2] as string);

function withOptional<T extends object>(r: T, extra: Record<string, unknown>): T {
  const out = { ...r } as Record<string, unknown>;
  for (const [k, v] of Object.entries(extra)) if (v !== undefined) out[k] = v;
  return out as T;
}

const entryArb: fc.Arbitrary<Entry> = fc
  .record({
    id: fc.integer({ min: 0, max: 40 }),
    kind: kindArb,
    t: fc.nat(5),
    amount: fc.integer({ min: 1, max: 5_000_000 }),
    date: dateArb(),
    createdAt: fc.nat(50),
    memo: memoArb,
    pct: fc.constantFrom(0, 10, 25, 100),
    deleted: fc.boolean(),
  })
  .map((r) =>
    withOptional<Entry>(
      { id: `e${r.id}`, kind: r.kind, tagId: tagFor(r.kind, r.t), amountMinor: r.amount, date: r.date, createdAt: r.createdAt, updatedAt: r.createdAt },
      { memo: r.memo, savingsPct: r.kind === 'income' && r.pct > 0 ? r.pct : undefined, deletedAt: r.deleted && r.id % 5 === 0 ? 7 : undefined },
    ),
  );

const seriesArb: fc.Arbitrary<Series> = fc
  .record({
    id: fc.integer({ min: 0, max: 12 }),
    kind: kindArb,
    t: fc.nat(5),
    amount: fc.integer({ min: 1, max: 9_000_000 }),
    freq: fc.constantFrom(...FREQUENCIES),
    start: dateArb(),
    len: fc.option(fc.integer({ min: -10, max: 700 }), { nil: undefined }),
    memo: memoArb,
    pct: fc.constantFrom(0, 20),
    deleted: fc.boolean(),
  })
  .map((r) =>
    withOptional<Series>(
      series(`s${r.id}`, r.kind, tagFor(r.kind, r.t), r.amount, r.freq, r.start),
      {
        memo: r.memo,
        endDate: r.len === undefined ? undefined : addDays(r.start, r.len),
        savingsPct: r.kind === 'income' && r.pct > 0 ? r.pct : undefined,
        deletedAt: r.deleted && r.id % 4 === 0 ? 3 : undefined,
      },
    ),
  );

const uniqueById = <T extends { id: string }>(l: T[]): T[] => [...new Map(l.map((x) => [x.id, x])).values()];

const datasetArb: fc.Arbitrary<Dataset> = fc
  .record({ entries: fc.array(entryArb, { maxLength: 40 }), series: fc.array(seriesArb, { maxLength: 6 }) })
  .map((r) => ({ tags: TAGS, entries: uniqueById(r.entries), series: uniqueById(r.series) }));

const queryArb: fc.Arbitrary<Omit<HistoryQuery, 'grouping'>> = fc.record({
  view: fc.constantFrom('all' as const, 'nonRecurring' as const, 'recurring' as const),
  search: fc.constantFrom('', '  ', 'fun', 'RENT', 'é', 'sal', 'zzz', ','),
});

const TOL = 1e-6;
const close = (a: number, b: number, what: string): void => {
  expect(Math.abs(a - b), `${what}: ${a} vs ${b}`).toBeLessThan(TOL * Math.max(1, Math.abs(b) / 1e9));
};

function cardRows(c: HistoryCard): HistoryRow[] {
  if (c.grouping === 'date') return [...(c.repeating?.rows ?? []), ...c.days.flatMap((x) => x.rows)];
  return c.tags.flatMap((g) => g.rows);
}

function sumRows(rows: HistoryRow[]): { income: number; spending: number } {
  let income = 0;
  let spending = 0;
  for (const r of rows) {
    if (r.kind === 'income') income += r.amount;
    else spending += r.amount;
  }
  return { income, spending };
}

describe('merge properties', () => {
  const runs = { numRuns: 300 };
  const asSet = (ds: Dataset) => ({ tags: ds.tags, entries: ds.entries, series: ds.series });
  const smallDs: fc.Arbitrary<Dataset> = fc
    .record({
      entries: fc.array(
        fc.record({ e: entryArb, up: fc.integer({ min: 0, max: 4 }) }).map(({ e, up }) => ({ ...e, id: `e${e.id.length % 4}${up % 2}`, updatedAt: up })),
        { maxLength: 8 },
      ),
      tags: fc.array(
        fc.record({ t: fc.constantFrom(...TAGS), up: fc.integer({ min: 0, max: 3 }), name: fc.constantFrom('A', 'B') }).map(({ t, up, name }) => ({ ...t, name, updatedAt: up })),
        { maxLength: 5 },
      ),
      series: fc.array(seriesArb.map((s) => ({ ...s, updatedAt: s.amountMinor % 3 })), { maxLength: 4 }),
    })
    .map((r) => ({ tags: r.tags, entries: r.entries, series: r.series }));

  it('is idempotent', async () => {
    await fc.assert(
      fc.property(smallDs, smallDs, (a, b) => {
        const aa = mergeDatasets(a, a).dataset;
        expect(mergeDatasets(aa, aa).dataset).toEqual(aa);
        const ab = mergeDatasets(a, b).dataset;
        expect(mergeDatasets(ab, b).dataset).toEqual(ab);
      }),
      runs,
    );
  });

  it('is commutative', async () => {
    await fc.assert(
      fc.property(smallDs, smallDs, (a, b) => {
        expect(asSet(mergeDatasets(a, b).dataset)).toEqual(asSet(mergeDatasets(b, a).dataset));
      }),
      runs,
    );
  });

  it('is associative', async () => {
    await fc.assert(
      fc.property(smallDs, smallDs, smallDs, (a, b, c) => {
        const left = mergeDatasets(mergeDatasets(a, b).dataset, c).dataset;
        const right = mergeDatasets(a, mergeDatasets(b, c).dataset).dataset;
        expect(left).toEqual(right);
      }),
      runs,
    );
  });

  it('never loses or duplicates ids; phone → laptop → phone', async () => {
    await fc.assert(
      fc.property(smallDs, smallDs, (p, l) => {
        const m = mergeDatasets(p, l).dataset;
        for (const k of ['tags', 'entries', 'series'] as const) {
          const ids = new Set([...p[k], ...l[k]].map((r) => r.id));
          expect(m[k].map((r) => r.id).sort()).toEqual([...ids].sort());
        }
        expect(mergeDatasets(p, mergeDatasets(l, p).dataset).dataset).toEqual(m);
      }),
      runs,
    );
  });
});

describe('history invariants §11.3 on generated datasets', () => {
  it('rows sum to card totals and agree with figures for every period type and filter', async () => {
    await fc.assert(
      fc.property(datasetArb, dateArb(1000), queryArb, (ds, day, query) => {
        const ix = buildIndex(ds);
        for (const t of PERIOD_TYPES) {
          const p = periodContaining(t, day);
          const fig = figuresForPeriod(ix, p);
          const cards = {
            date: historyCard(ix, p, { ...query, grouping: 'date' }),
            tag: historyCard(ix, p, { ...query, grouping: 'tag' }),
          };
          for (const c of Object.values(cards)) {
            const s = sumRows(cardRows(c)); // 1
            close(s.income, c.income, `${t} income rows`);
            close(s.spending, c.spending, `${t} spending rows`);
            expect(cardRows(c).length).toBe(c.rowCount);
            if (c.grouping === 'tag') {
              // 7
              for (const kind of ['income', 'expense'] as const) {
                const denom = kind === 'income' ? c.income : c.spending;
                const pct = c.tags.filter((g) => g.kind === kind).reduce((a, g) => a + g.percent, 0);
                if (denom > 0) close(pct, 100, 'percent');
              }
            }
          }
          // 5
          expect(cards.tag.income).toBe(cards.date.income);
          expect(cards.tag.spending).toBe(cards.date.spending);
          expect(cards.tag.rowCount).toBe(cards.date.rowCount);
          expect(new Set(cardRows(cards.tag).map((r) => r.key))).toEqual(new Set(cardRows(cards.date).map((r) => r.key)));
          // 2, 3, 4
          const all = historyCard(ix, p, { grouping: 'date', view: 'all', search: query.search });
          const non = historyCard(ix, p, { grouping: 'date', view: 'nonRecurring', search: query.search });
          const rec = historyCard(ix, p, { grouping: 'date', view: 'recurring', search: query.search });
          close(all.income, non.income + rec.income, 'inv4 income');
          close(all.spending, non.spending + rec.spending, 'inv4 spending');
          if (query.search.trim() === '') {
            close(all.income, fig.income, 'inv2 income');
            close(all.spending, fig.spending, 'inv2 spending');
            expect(non.spending).toBe(fig.variableSpending);
          }
        }
      }),
      { numRuns: 150 },
    );
  });

  it('historySummaries lists exactly the non-empty cards (invariant 6)', async () => {
    await fc.assert(
      fc.property(datasetArb, dateArb(1000), queryArb, fc.constantFrom(...PERIOD_TYPES), (ds, today, query, t) => {
        const ix = buildIndex(ds);
        const q: HistoryQuery = { ...query, grouping: 'date' };
        const sums = historySummaries(ix, t, q, today);
        if (ix.earliestDate === null) {
          expect(sums).toEqual([]);
          return;
        }
        const cur = periodContaining(t, today);
        const latest = ix.latestEntryDate ? periodContaining(t, ix.latestEntryDate) : cur;
        const newest = latest.start > cur.start ? latest : cur;
        const periods = periodsBetween(t, periodContaining(t, ix.earliestDate).start, newest.start).reverse();
        const expected = periods
          .map((p) => historyCard(ix, p, q))
          .filter((c) => c.rowCount >= 1)
          .map((c) => ({ period: c.period, income: c.income, spending: c.spending, rowCount: c.rowCount }));
        expect(sums).toEqual(expected);
      }),
      { numRuns: 60 },
    );
  });
});

describe('month-end clamping never drifts', () => {
  const anchorArb = fc
    .record({ y: fc.integer({ min: 1950, max: 2700 }), m: fc.integer({ min: 1, max: 12 }), d: fc.integer({ min: 1, max: 31 }) })
    .map(({ y, m, d }) => fromYmd(y, m, Math.min(d, daysInMonth(y, m))));

  it('addMonthsClamped keeps the anchor day where the month allows', async () => {
    await fc.assert(
      fc.property(anchorArb, fc.integer({ min: -600, max: 2400 }), (a, n) => {
        const r = ymd(addMonthsClamped(a, n));
        const A = ymd(a);
        const total = A.y * 12 + A.m - 1 + n;
        expect(r.y).toBe(Math.floor(total / 12));
        expect(r.m).toBe((total % 12) + 1);
        expect(r.d).toBe(Math.min(A.d, daysInMonth(r.y, r.m)));
      }),
      { numRuns: 1000 },
    );
  });

  it('monthly/quarterly/yearly occurrences are always computed from the anchor', async () => {
    await fc.assert(
      fc.property(
        anchorArb.filter((a) => a < '2600-01-01'),
        fc.constantFrom('monthly' as const, 'quarterly' as const, 'yearly' as const),
        fc.integer({ min: 0, max: 60 }),
        (a, f, k) => {
          const s = series('s', 'expense', 't', 1, f, a);
          const step = f === 'monthly' ? 1 : f === 'quarterly' ? 3 : 12;
          const date = occurrenceDate(s, k);
          expect(date).toBe(addMonthsClamped(a, step * k));
          const y = ymd(date);
          expect(y.d).toBe(Math.min(ymd(a).d, daysInMonth(y.y, y.m)));
          // occurrencesBetween (no iteration from start) finds exactly this occurrence in its month.
          const p = periodContaining('M', date);
          expect(occurrencesBetween(s, p.start, p.end)).toEqual([date]);
          // and nothing in the month after when the step is longer than a month
          if (step > 1) {
            const nx = nextPeriod(p);
            expect(occurrencesBetween(s, nx.start, nx.end)).toEqual([]);
          }
        },
      ),
      { numRuns: 1000 },
    );
  });
});

describe('fast contribution path agrees with the date-string path', () => {
  it('occurrence-mode contribution = amount × countOccurrences; share > 0 iff active', async () => {
    await fc.assert(
      fc.property(seriesArb, dateArb(1200), fc.constantFrom(...PERIOD_TYPES), (s, day, t) => {
        const p = periodContaining(t, day);
        const c = seriesContribution(s, p);
        const count = countOccurrences(s, p.start, p.end);
        expect(count).toBe(occurrencesBetween(s, p.start, p.end).length);
        if (contributionMode(s.frequency, t) === 'occurrence') expect(c).toBe(s.amountMinor * count);
        else {
          const lo = s.startDate > p.start ? s.startDate : p.start;
          const hi = s.endDate !== undefined && s.endDate < p.end ? s.endDate : p.end;
          expect(c > 0).toBe(hi >= lo);
        }
      }),
      { numRuns: 2000 },
    );
  });
});
