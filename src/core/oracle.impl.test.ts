// Money figures checked against an independent, deliberately naive oracle
// written straight from BRIEF §6 and decisions #1–#4. The oracle shares no
// date or recurrence code with core: it has its own calendar arithmetic and
// walks occurrences one by one from the series' start.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { averages } from './averages';
import { figuresForPeriod } from './figures';
import { buildIndex } from './index-data';
import { insights } from './insights';
import { periodContaining } from './periods';
import type { Dataset, Entry, Frequency, LocalDate, PeriodType, Series, Tag } from './types';
import { FREQUENCIES, PERIOD_TYPES } from './types';

// ---------- the oracle's own calendar ----------

const DAY = 86_400_000;
const leap = (y: number): boolean => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const dim = (y: number, m: number): number => [31, leap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1] as number;
/** Days since 1970-01-01. */
const day = (y: number, m: number, d: number): number => Date.UTC(y, m - 1, d) / DAY;
const parse = (s: string): { y: number; m: number; d: number } => ({
  y: Number(s.slice(0, 4)),
  m: Number(s.slice(5, 7)),
  d: Number(s.slice(8, 10)),
});
const dayOf = (s: string): number => {
  const { y, m, d } = parse(s);
  return day(y, m, d);
};
/** 1 = Monday … 7 = Sunday. 1970-01-01 was a Thursday. */
const weekday = (e: number): number => ((((e + 3) % 7) + 7) % 7) + 1;
const firstMonday = (y: number): number => {
  let e = day(y, 1, 1);
  while (weekday(e) !== 1) e++;
  return e;
};

interface Span {
  readonly lo: number;
  readonly hi: number;
}

function periodOf(type: PeriodType, date: string): Span {
  const { y, m } = parse(date);
  const e = dayOf(date);
  switch (type) {
    case 'D':
      return { lo: e, hi: e };
    case 'W': {
      let lo = e;
      while (weekday(lo) !== 1) lo--;
      return { lo, hi: lo + 6 };
    }
    case '2W': {
      // decisions #1: pairs of weeks from the year's first Monday; days before
      // it belong to the previous year's last fortnight; a 53rd week is a stub.
      const year = e < firstMonday(y) ? y - 1 : y;
      const m1 = firstMonday(year);
      const lo = m1 + Math.floor((e - m1) / 14) * 14;
      return { lo, hi: Math.min(lo + 13, firstMonday(year + 1) - 1) };
    }
    case 'M':
      return { lo: day(y, m, 1), hi: day(y, m, dim(y, m)) };
    case '3M': {
      const q = m - ((m - 1) % 3);
      return { lo: day(y, q, 1), hi: day(y, q + 2, dim(y, q + 2)) };
    }
    case 'Y':
      return { lo: day(y, 1, 1), hi: day(y, 12, 31) };
  }
}

const ORDER: readonly (PeriodType | Frequency)[] = ['D', 'W', '2W', 'M', '3M', 'Y'];
const AS_PERIOD: Record<Frequency, PeriodType> = { daily: 'D', weekly: 'W', monthly: 'M', quarterly: '3M', yearly: 'Y' };
const PER_YEAR: Record<PeriodType, number> = { D: 365, W: 365 / 7, '2W': 365 / 14, M: 12, '3M': 4, Y: 1 };

/** Occurrence n of a series, as a day number (29th–31st clamp to the month's last day). */
function occurrence(s: Series, n: number): number {
  const a = parse(s.startDate);
  if (s.frequency === 'daily') return dayOf(s.startDate) + n;
  if (s.frequency === 'weekly') return dayOf(s.startDate) + 7 * n;
  const step = s.frequency === 'monthly' ? 1 : s.frequency === 'quarterly' ? 3 : 12;
  const months = a.y * 12 + (a.m - 1) + step * n;
  const y = Math.floor(months / 12);
  const m = (months % 12) + 1;
  return day(y, m, Math.min(a.d, dim(y, m)));
}

function contribution(s: Series, type: PeriodType, p: Span): number {
  const start = dayOf(s.startDate);
  const end = s.endDate === undefined ? Infinity : dayOf(s.endDate);
  if (end < start) return 0;
  if (ORDER.indexOf(type) >= ORDER.indexOf(AS_PERIOD[s.frequency])) {
    // Period at least as long as the interval: every occurrence dated inside it.
    let count = 0;
    for (let n = 0; ; n++) {
      const e = occurrence(s, n);
      if (e > p.hi || e > end) break;
      if (e >= p.lo) count++;
    }
    return s.amountMinor * count;
  }
  // Shorter period: a proportional share, times the fraction of its days the series is active.
  const lo = Math.max(p.lo, start);
  const hi = Math.min(p.hi, end);
  if (hi < lo) return 0;
  const days = p.hi - p.lo + 1;
  const stub = type === '2W' ? days / 14 : 1;
  return ((s.amountMinor * PER_YEAR[AS_PERIOD[s.frequency]]) / PER_YEAR[type]) * stub * ((hi - lo + 1) / days);
}

interface Fig {
  income: number;
  budget: number;
  spending: number;
  variable: number;
  byTag: Map<string, { total: number; variable: number }>;
}

function figures(ds: Dataset, type: PeriodType, p: Span): Fig {
  const f: Fig = { income: 0, budget: 0, spending: 0, variable: 0, byTag: new Map() };
  const add = (kind: string, tagId: string, amount: number, pct: number, oneOff: boolean): void => {
    if (amount === 0) return;
    const t = f.byTag.get(`${kind}:${tagId}`) ?? { total: 0, variable: 0 };
    t.total += amount;
    if (oneOff) t.variable += amount;
    f.byTag.set(`${kind}:${tagId}`, t);
    if (kind === 'income') {
      f.income += amount;
      f.budget += (amount * (100 - pct)) / 100;
    } else {
      f.spending += amount;
      if (oneOff) f.variable += amount;
    }
  };
  for (const e of ds.entries) {
    if (e.deletedAt !== undefined) continue;
    const d = dayOf(e.date);
    if (d >= p.lo && d <= p.hi) add(e.kind, e.tagId, e.amountMinor, e.savingsPct ?? 0, true);
  }
  for (const s of ds.series) {
    if (s.deletedAt !== undefined) continue;
    add(s.kind, s.tagId, contribution(s, type, p), s.savingsPct ?? 0, false);
  }
  return f;
}

/** Every complete period before the current one, from the one holding the earliest record (decisions #3). */
function previousPeriods(ds: Dataset, type: PeriodType, today: string): Span[] {
  const starts = [
    ...ds.entries.filter((e) => e.deletedAt === undefined).map((e) => e.date),
    ...ds.series
      .filter((s) => s.deletedAt === undefined && (s.endDate === undefined || s.endDate >= s.startDate))
      .map((s) => s.startDate),
  ].sort();
  const earliest = starts[0];
  if (earliest === undefined) return [];
  const current = periodOf(type, today);
  const out: Span[] = [];
  // Step a day at a time: slow, and obviously right.
  let p = periodOf(type, earliest);
  while (p.lo < current.lo) {
    out.push(p);
    p = periodOf(type, isoOf(p.hi + 1));
  }
  return out;
}

function isoOf(e: number): string {
  // Year by year, month by month: no library call to get wrong.
  let y = 1970;
  let rest = e;
  while (rest < 0) {
    y--;
    rest += leap(y) ? 366 : 365;
  }
  while (rest >= (leap(y) ? 366 : 365)) {
    rest -= leap(y) ? 366 : 365;
    y++;
  }
  let m = 1;
  while (rest >= dim(y, m)) {
    rest -= dim(y, m);
    m++;
  }
  return `${y}-${String(m).padStart(2, '0')}-${String(rest + 1).padStart(2, '0')}`;
}

// ---------- generated data ----------

const D0 = day(2023, 11, 20);
const dateArb = (span: number): fc.Arbitrary<LocalDate> =>
  fc.integer({ min: 0, max: span }).map((n) => isoOf(D0 + n) as LocalDate);

const TAGS: Tag[] = [
  { id: 'food', name: 'Food', kind: 'expense', order: 0, updatedAt: 1 },
  { id: 'home', name: 'Home', kind: 'expense', order: 1, updatedAt: 1 },
  { id: 'fun', name: 'Fun', kind: 'expense', order: 2, updatedAt: 1 },
  { id: 'salary', name: 'Salary', kind: 'income', order: 0, updatedAt: 1 },
];
const expenseTag = fc.constantFrom('food', 'home', 'fun');

const entryArb = (i: number): fc.Arbitrary<Entry> =>
  fc
    .record({
      income: fc.boolean(),
      tag: expenseTag,
      amount: fc.integer({ min: 1, max: 9_999_999 }),
      date: dateArb(1200),
      pct: fc.constantFrom(0, 0, 15, 100),
      deleted: fc.integer({ min: 0, max: 9 }),
    })
    .map((r) => ({
      id: `e${i}`,
      kind: r.income ? ('income' as const) : ('expense' as const),
      tagId: r.income ? 'salary' : r.tag,
      amountMinor: r.amount,
      date: r.date,
      createdAt: i,
      updatedAt: i,
      ...(r.income && r.pct > 0 ? { savingsPct: r.pct } : {}),
      ...(r.deleted === 0 ? { deletedAt: 5 } : {}),
    }));

const seriesArb = (i: number): fc.Arbitrary<Series> =>
  fc
    .record({
      income: fc.boolean(),
      tag: expenseTag,
      amount: fc.integer({ min: 1, max: 99_999_999 }),
      freq: fc.constantFrom(...FREQUENCIES),
      // Often the 28th–31st, where month-end clamping matters.
      start: fc.oneof(dateArb(1100), fc.constantFrom('2024-01-31', '2024-02-29', '2023-12-30', '2024-08-31') as fc.Arbitrary<LocalDate>),
      len: fc.option(fc.integer({ min: -3, max: 800 }), { nil: undefined }),
      pct: fc.constantFrom(0, 20, 50),
      deleted: fc.integer({ min: 0, max: 9 }),
    })
    .map((r) => ({
      id: `s${i}`,
      kind: r.income ? ('income' as const) : ('expense' as const),
      tagId: r.income ? 'salary' : r.tag,
      amountMinor: r.amount,
      frequency: r.freq,
      startDate: r.start,
      updatedAt: i,
      ...(r.len !== undefined ? { endDate: isoOf(dayOf(r.start) + r.len) as LocalDate } : {}),
      ...(r.income && r.pct > 0 ? { savingsPct: r.pct } : {}),
      ...(r.deleted === 0 ? { deletedAt: 5 } : {}),
    }));

const datasetArb: fc.Arbitrary<Dataset> = fc
  .record({
    entries: fc.integer({ min: 0, max: 30 }).chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => entryArb(i)))),
    series: fc.integer({ min: 0, max: 6 }).chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => seriesArb(i)))),
  })
  .map((r) => ({ tags: TAGS, entries: r.entries, series: r.series }));

const typeArb = fc.constantFrom(...PERIOD_TYPES);

/** Equal to well under a paisa: both sides are sums of the same terms in a different order. */
function same(actual: number, expected: number, what: string): void {
  expect(Math.abs(actual - expected), `${what}: ${actual} vs ${expected}`).toBeLessThan(1e-3 + Math.abs(expected) * 1e-11);
}

describe('figures agree with a naive oracle of BRIEF §6', () => {
  it('the oracle’s own calendar is sound', () => {
    expect(isoOf(day(2024, 2, 29))).toBe('2024-02-29');
    expect(isoOf(day(2023, 12, 31) + 1)).toBe('2024-01-01');
    expect(weekday(day(2026, 12, 23))).toBe(3); // a Wednesday
    // decisions #1: 1–3 Jan 2027 belong to 2026's last fortnight.
    expect(isoOf(firstMonday(2027))).toBe('2027-01-04');
    expect(periodOf('2W', '2027-01-02')).toEqual(periodOf('2W', '2026-12-28'));
    // 2024 has 53 Monday-weeks: its last fortnight is a one-week stub.
    expect(periodOf('2W', '2025-01-02')).toEqual({ lo: day(2024, 12, 30), hi: day(2025, 1, 5) });
  });

  it('periods have the oracle’s boundaries for every date and type', async () => {
    await fc.assert(
      fc.property(dateArb(1500), typeArb, (date, type) => {
        const p = periodContaining(type, date);
        const o = periodOf(type, date);
        expect(`${p.start}..${p.end}`).toBe(`${isoOf(o.lo)}..${isoOf(o.hi)}`);
      }),
      { numRuns: 600 },
    );
  });

  it('income, budget, spending, variable spending, under/over, savings and per-tag totals', async () => {
    await fc.assert(
      // Half the runs land in the one-week stub fortnight that ends 2024 (decisions #1).
      fc.property(datasetArb, fc.oneof(dateArb(1300), fc.constant('2025-01-02' as LocalDate)), typeArb, (ds, date, type) => {
        const got = figuresForPeriod(buildIndex(ds), periodContaining(type, date));
        const want = figures(ds, type, periodOf(type, date));
        same(got.income, want.income, 'income');
        same(got.budget, want.budget, 'budget');
        same(got.spending, want.spending, 'spending');
        same(got.variableSpending, want.variable, 'variable');
        same(got.underOver, want.budget - want.spending, 'under/over');
        same(got.savings, want.income - want.spending, 'savings');
        expect(got.byTag.length).toBe(want.byTag.size);
        for (const t of got.byTag) {
          const w = want.byTag.get(`${t.kind}:${t.tagId}`);
          same(t.total, w?.total ?? NaN, `tag ${t.tagId} total`);
          same(t.variable, w?.variable ?? NaN, `tag ${t.tagId} variable`);
        }
      }),
      { numRuns: 400 },
    );
  });

  it('averages are the mean over every complete earlier period, from the earliest record (decisions #3)', async () => {
    await fc.assert(
      fc.property(datasetArb, dateArb(1300), typeArb, (ds, today, type) => {
        const got = averages(buildIndex(ds), type, today);
        const periods = previousPeriods(ds, type, today);
        expect(got.count).toBe(periods.length);
        if (periods.length === 0) {
          expect(got.figures).toBeNull();
          return;
        }
        const all = periods.map((p) => figures(ds, type, p));
        const mean = (pick: (f: Fig) => number): number => all.reduce((a, f) => a + pick(f), 0) / all.length;
        const f = got.figures;
        if (!f) throw new Error('no figures');
        same(f.income, mean((x) => x.income), 'avg income');
        same(f.budget, mean((x) => x.budget), 'avg budget');
        same(f.spending, mean((x) => x.spending), 'avg spending');
        same(f.variableSpending, mean((x) => x.variable), 'avg variable');
        same(f.underOver, mean((x) => x.budget - x.spending), 'avg under/over');
        same(f.savings, mean((x) => x.income - x.spending), 'avg savings');
        for (const t of got.byTag) {
          same(t.total, mean((x) => x.byTag.get(`${t.kind}:${t.tagId}`)?.total ?? 0), `avg tag ${t.tagId}`);
          same(t.variable, mean((x) => x.byTag.get(`${t.kind}:${t.tagId}`)?.variable ?? 0), `avg tag ${t.tagId} variable`);
        }
      }),
      { numRuns: 150 },
    );
  });

  it('projections: spending so far + average variable × fraction left by the clock; income is not extrapolated', async () => {
    await fc.assert(
      fc.property(datasetArb, dateArb(1300), typeArb, fc.double({ min: 0, max: 0.999, noNaN: true }), (ds, today, type, frac) => {
        const model = insights(buildIndex(ds), type, { now: 0, today, dayFraction: frac });
        const p = periodOf(type, today);
        const now = figures(ds, type, p);
        const before = previousPeriods(ds, type, today).map((q) => figures(ds, type, q));
        const avgVariable = before.length ? before.reduce((a, f) => a + f.variable, 0) / before.length : 0;
        const days = p.hi - p.lo + 1;
        const left = (days - (dayOf(today) - p.lo + frac)) / days;
        expect(left).toBeGreaterThan(0);
        expect(left).toBeLessThanOrEqual(1);
        const spending = now.spending + avgVariable * left;
        same(model.projection.spending, spending, 'projected spending');
        same(model.projection.income, now.income, 'projected income');
        same(model.projection.budget, now.budget, 'projected budget');
        same(model.projection.underOver, now.budget - spending, 'projected under/over');
        same(model.projection.savings, now.income - spending, 'projected savings');
        // decisions #5: the Budget headline is the actual figure, the same one the header shows.
        const budget = model.summary.find((c) => c.measure === 'budget');
        same(budget?.actual ?? NaN, now.budget - now.spending, 'budget headline');
        for (const card of model.tagCards) {
          const t = now.byTag.get(`expense:${card.tagId}`);
          const tagAvgVar = before.length
            ? before.reduce((a, f) => a + (f.byTag.get(`expense:${card.tagId}`)?.variable ?? 0), 0) / before.length
            : 0;
          same(card.projected, (t?.total ?? NaN) + tagAvgVar * left, `tag ${card.tagId} projection`);
        }
      }),
      { numRuns: 150 },
    );
  });

  it('occurrences add up across period sizes: twelve months make the year, days make the week', async () => {
    await fc.assert(
      fc.property(datasetArb, fc.integer({ min: 2024, max: 2026 }), (raw, year) => {
        // Only items whose interval is a month or shorter count by occurrence in M and Y alike.
        const ds = { ...raw, series: raw.series.filter((s) => s.frequency !== 'quarterly' && s.frequency !== 'yearly') };
        const ix = buildIndex(ds);
        const y = figuresForPeriod(ix, periodContaining('Y', `${year}-06-15` as LocalDate));
        let spending = 0;
        let income = 0;
        for (let m = 1; m <= 12; m++) {
          const f = figuresForPeriod(ix, periodContaining('M', `${year}-${String(m).padStart(2, '0')}-10` as LocalDate));
          spending += f.spending;
          income += f.income;
        }
        same(spending, y.spending, 'months vs year spending');
        same(income, y.income, 'months vs year income');
      }),
      { numRuns: 100 },
    );
  });
});
