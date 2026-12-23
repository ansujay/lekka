// The importer's acceptance test (BRIEF §9.3, decisions #9): the imported
// dataset reproduces the old app's monthly totals within ±₹1, whether a
// spread item is kept yearly or changed to its monthly (or quarterly)
// equivalent. Plus property tests and the 5,500-row benchmark.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { generateNudgetFixture } from '../../../scripts/gen-nudget-fixture.mjs';
import { mergeDatasets } from '../merge';
import {
  expensesCsv,
  incomesCsv,
  istFirst,
  londonCsv,
  maxMonthlyDiff,
  nudgetFile,
  oldAppMonthlyTotals,
  lekkaMonthlyTotals,
  utcStamp,
} from '../test-support/nudget';
import type { Frequency } from '../types';
import { EMPTY_DATASET } from '../types';
import { importAdditions } from './commit';
import type { ImportReview } from './review';
import { editImportSeries, importDataset, planNudgetImport } from './review';

const IST = 'Asia/Kolkata';
const NOW = 1_800_000_000_000;

/** Every spread series switched to `f` (rescaled by the review rules). */
function spreadAs(review: ImportReview, f: Frequency): ImportReview {
  let r = review;
  for (const s of review.series) {
    if (!s.spread) continue;
    const res = editImportSeries(r, s.id, { frequency: f });
    if (!res.ok) throw new Error(res.errors.join(','));
    r = res.value;
  }
  return r;
}

describe('the oracle is independent of the importer and anchored to sums worked by hand', () => {
  // IST. January: 2000 + 41.5833789… + 180 (09 Jan). February: 2000 + 41.5833789… + 650.
  // The 13 Feb 18:30 UTC row is 14 Feb 00:00 IST; the 31 Jan 18:30 UTC rows are 1 Feb IST.
  const file =
    'DATE, COST, TAG, MEMO\n' +
    '2026-02-13 18:30:00 +0000,650,Food ,Dinner\n' +
    '2026-01-31 18:30:00 +0000,2000,Home  ,Broadband\n' +
    '2026-01-31 18:30:00 +0000,41.583378904109589041095890410958904109,Fun ,Streaming\n' +
    '2026-01-09 09:15:00 +0000,180,food ,Snacks, tea, biscuits\n' +
    '2025-12-31 18:30:00 +0000,2000,Home  ,Broadband\n' +
    '2025-12-31 18:30:00 +0000,41.583378904109589041095890410958904109,Fun ,Streaming\n' +
    '2026-01-06 10:00:00 +0000,abc,Food ,Not an amount\n' +
    '2026-01-05 10:00:00 +0000,-75,Food ,Refund\n';
  const incomes = 'START DATE, AMOUNT, TAG, MEMO\n2026-01-31 18:30:00 +0000,60000,Salary ,Pay\n2025-12-31 18:30:00 +0000,60000,Salary ,Pay\n';

  it('oracle totals equal the hand sums', () => {
    const old = oldAppMonthlyTotals([file, incomes], IST);
    expect([...old.keys()].sort()).toEqual(['2026-01', '2026-02']);
    expect(old.get('2026-01')?.spending).toBeCloseTo(222158.3378904, 6);
    expect(old.get('2026-02')?.spending).toBeCloseTo(269158.3378904, 6);
    expect(old.get('2026-01')?.income).toBe(6000000);
    expect(old.get('2026-02')?.income).toBe(6000000);
  });

  it('the import reproduces the hand sums: Streaming becomes yearly ₹499 (₹41.58⅓ a month)', () => {
    const review = planNudgetImport([file, incomes], { tz: IST, existingTags: [] });
    expect(review.series.map((s) => [s.memo, s.frequency, s.amountMinor]).sort()).toEqual([
      ['Broadband', 'monthly', 200000],
      ['Pay', 'monthly', 6000000],
      ['Streaming', 'yearly', 49900],
    ]);
    const lekka = lekkaMonthlyTotals(importDataset(review, NOW), ['2026-01', '2026-02']);
    expect(lekka.get('2026-01')?.spending).toBeCloseTo(200000 + 49900 / 12 + 18000, 6);
    expect(lekka.get('2026-02')?.spending).toBeCloseTo(200000 + 49900 / 12 + 65000, 6);
    expect(lekka.get('2026-02')?.income).toBe(6000000);
    // The skipped refund is reported, with its own code, not silently dropped.
    expect(review.issues.filter((i) => i.skipped).map((i) => i.code).sort()).toEqual(['badAmount', 'negativeAmount']);
    expect(review.counts.skippedLines).toBe(2);
  });
});

describe('acceptance: monthly totals match the old app within ±₹1', () => {
  const cases: [string, string[], string][] = [
    ['hand-written IST pair', [expensesCsv, incomesCsv], IST],
    ['Europe/London (DST) file', [londonCsv], 'Europe/London'],
  ];

  for (const [name, files, tz] of cases) {
    for (const f of ['yearly', 'monthly', 'quarterly'] as const) {
      it(`${name}, spread items ${f}`, () => {
        const review = spreadAs(planNudgetImport(files, { tz, existingTags: [] }), f);
        expect(maxMonthlyDiff(importDataset(review, NOW), files, tz)).toBeLessThanOrEqual(100);
      });
    }
  }

  const gen = generateNudgetFixture({ rows: 5500, seed: 7 });
  const genFiles = [gen.expenses, gen.incomes];

  it('the generated 5,500-row export: series detected as designed', () => {
    const review = planNudgetImport(genFiles, { tz: IST, existingTags: [] });
    expect(review.counts.rows).toBe(5500);
    expect(review.issues).toEqual([]);
    expect(review.counts.series).toBe(16);
    expect(review.series.filter((s) => s.spread)).toHaveLength(4);
    expect(review.counts.activeSeries).toBe(8);
  });

  for (const f of ['yearly', 'monthly', 'quarterly'] as const) {
    it(`the generated 5,500-row export (60 months), spread items ${f}`, () => {
      const review = spreadAs(planNudgetImport(genFiles, { tz: IST, existingTags: [] }), f);
      expect(maxMonthlyDiff(importDataset(review, NOW), genFiles, IST)).toBeLessThanOrEqual(100);
    });
  }

  it('the same export written in another zone (UTC−5) and imported in that zone gives the same result', () => {
    const west = generateNudgetFixture({ rows: 800, seed: 3, tzOffsetMinutes: -300 });
    const ist = generateNudgetFixture({ rows: 800, seed: 3, tzOffsetMinutes: 330 });
    const a = planNudgetImport([west.expenses, west.incomes], { tz: 'Etc/GMT+5', existingTags: [] });
    const b = planNudgetImport([ist.expenses, ist.incomes], { tz: IST, existingTags: [] });
    const shape = (r: ImportReview) => r.series.map((s) => [s.memo, s.frequency, s.amountMinor, s.startDate, s.endDate ?? null]);
    expect(shape(a)).toEqual(shape(b));
    expect(maxMonthlyDiff(importDataset(a, NOW), [west.expenses, west.incomes], 'Etc/GMT+5')).toBeLessThanOrEqual(100);
  });
});

// --- Property tests ---------------------------------------------------------

type RowSpec = {
  income: boolean;
  month: number; // 0..11 from Jan 2025
  first: boolean; // stamped at IST midnight on the 1st
  day: number;
  second: number;
  tag: string;
  memo: string;
  amount: string;
};

const amountArb = fc.oneof(
  fc.integer({ min: 1, max: 90000 }).map(String),
  fc.tuple(fc.integer({ min: 0, max: 9000 }), fc.integer({ min: 1, max: 99 })).map(([i, f]) => `${i}.${String(f).padStart(2, '0')}`),
  // A monthly share of a yearly amount, written with many decimals.
  fc.tuple(fc.integer({ min: 12, max: 120000 }), fc.integer({ min: 30, max: 40 })).map(([y, digits]) => {
    const scale = 10n ** BigInt(digits);
    const v = (BigInt(y) * scale) / 12n;
    const frac = (v % scale).toString().padStart(digits, '0');
    return `${v / scale}.${frac}`;
  }),
);

const rowArb: fc.Arbitrary<RowSpec> = fc.record({
  income: fc.boolean(),
  month: fc.integer({ min: 0, max: 11 }),
  first: fc.boolean(),
  day: fc.integer({ min: 1, max: 28 }),
  second: fc.integer({ min: 1, max: 86_399 }),
  tag: fc.constantFrom('Food ', 'food', 'Fun\uFE0F ', 'Home  ', 'Gift \u200B'),
  memo: fc.constantFrom('', 'Rent', 'A, b, c'),
  amount: amountArb,
});

/** Rows plus "repeat" groups so that series actually occur. */
const exportArb = fc
  .tuple(
    fc.array(rowArb, { maxLength: 20 }),
    fc.array(fc.tuple(rowArb, fc.integer({ min: 0, max: 11 }), fc.integer({ min: 1, max: 6 }), fc.integer({ min: 1, max: 2 })), {
      maxLength: 4,
    }),
  )
  .map(([single, repeats]) => {
    const rows: RowSpec[] = [...single];
    for (const [r, start, len, copies] of repeats) {
      for (let m = start; m < Math.min(12, start + len); m++) {
        for (let c = 0; c < copies; c++) rows.push({ ...r, first: true, month: m });
      }
    }
    return rows;
  });

function render(rows: readonly RowSpec[]): string[] {
  const line = (r: RowSpec): readonly [string, string, string, string] => {
    const ts = r.first ? istFirst(2025, r.month + 1) : utcStamp(Date.UTC(2025, r.month, r.day) - 330 * 60_000 + r.second * 1000);
    return [ts, r.amount, r.tag, r.memo];
  };
  return [
    nudgetFile('expense', rows.filter((r) => !r.income).map(line)),
    nudgetFile('income', rows.filter((r) => r.income).map(line)),
  ];
}

/** Rounding bound per month: ≤ 1 paisa per row, plus the rupee rounding of each spread series' rescaled amount. */
function boundFor(review: ImportReview, files: readonly string[]): Map<string, number> {
  const old = oldAppMonthlyTotals(files, IST);
  const bound = new Map<string, number>();
  for (const m of old.keys()) bound.set(m, 0);
  for (const text of files) {
    for (const line of text.split('\n').slice(1)) {
      if (!line) continue;
      // Row month (IST) from its timestamp.
      const [date = '', time = ''] = line.split(' ');
      const ms = Date.parse(`${date}T${time}Z`) + 330 * 60_000;
      const m = new Date(ms).toISOString().slice(0, 7);
      bound.set(m, (bound.get(m) ?? 0) + 1);
    }
  }
  const per: Record<Frequency, number> = { yearly: 50 / 12, quarterly: 50 / 3, monthly: 0, weekly: 50, daily: 50 };
  for (const s of review.series) {
    if (!s.spread) continue;
    for (const m of bound.keys()) {
      const first = `${m}-01`;
      if (first >= s.startDate && (s.endDate === undefined || first <= s.endDate)) bound.set(m, (bound.get(m) ?? 0) + per[s.frequency]);
    }
  }
  return bound;
}

describe('properties', () => {
  it('planNudgetImport never throws on arbitrary file content', async () => {
    const lineArb = fc.oneof(
      fc.string(),
      fc.tuple(fc.integer({ min: 1890, max: 3010 }), fc.integer({ min: 0, max: 13 }), fc.string()).map(
        ([y, m, rest]) => `${y}-${String(m).padStart(2, '0')}-01 00:00:00 +0530,${rest}`,
      ),
    );
    await fc.assert(
      fc.property(fc.array(lineArb, { maxLength: 15 }), fc.constantFrom('DATE, COST, TAG, MEMO', 'START DATE, AMOUNT, TAG, MEMO', 'x'), (lines, header) => {
        const r = planNudgetImport([[header, ...lines].join('\n')], { tz: 'Pacific/Kiritimati', existingTags: [] });
        expect(r.counts.rows).toBe(r.entries.length + r.series.reduce((n, s) => n + s.rowCount, 0));
      }),
      { numRuns: 300 },
    );
  });

  it('import twice = import once (stable ids; the second import adds nothing; merge is a no-op)', async () => {
    await fc.assert(
      fc.property(exportArb, (rows) => {
        const files = render(rows);
        const first = planNudgetImport(files, { tz: IST, existingTags: [] });
        const ds = importAdditions(first, EMPTY_DATASET, NOW).additions;
        const second = planNudgetImport(files, { tz: IST, existingTags: ds.tags });
        expect(second.entries.map((e) => e.id)).toEqual(first.entries.map((e) => e.id));
        expect(second.series.map((s) => s.id)).toEqual(first.series.map((s) => s.id));
        const add = importAdditions(second, ds, NOW + 1);
        expect(add.additions).toEqual({ tags: [], entries: [], series: [] });
        const merged = mergeDatasets(ds, importDataset(second, NOW));
        expect(merged.dataset.entries).toHaveLength(ds.entries.length);
        expect(merged.counts.entries.updated + merged.counts.series.updated).toBe(0);
        // Every id is unique.
        const ids = [...ds.entries, ...ds.series, ...ds.tags].map((r) => r.id);
        expect(new Set(ids).size).toBe(ids.length);
        // Every row is accounted for exactly once.
        expect(first.entries.length + first.series.reduce((n, s) => n + s.rowCount, 0)).toBe(rows.length);
      }),
      { numRuns: 150 },
    );
  });

  it('monthly totals are preserved within the rounding bound, whatever frequency spread items get', async () => {
    await fc.assert(
      fc.property(exportArb, fc.constantFrom<Frequency>('yearly', 'monthly', 'quarterly'), (rows, f) => {
        const files = render(rows);
        const review = spreadAs(planNudgetImport(files, { tz: IST, existingTags: [] }), f);
        const old = oldAppMonthlyTotals(files, IST);
        const lekka = lekkaMonthlyTotals(importDataset(review, NOW), [...old.keys()]);
        const bound = boundFor(review, files);
        for (const [m, o] of old) {
          const l = lekka.get(m) ?? { income: 0, spending: 0 };
          const b = (bound.get(m) ?? 0) + 1e-6;
          expect(Math.abs(l.income - o.income)).toBeLessThanOrEqual(b);
          expect(Math.abs(l.spending - o.spending)).toBeLessThanOrEqual(b);
        }
      }),
      { numRuns: 150 },
    );
  });

  it('row order does not matter: same ids and same totals', async () => {
    await fc.assert(
      fc.property(
        exportArb.chain((rows) => fc.tuple(fc.constant(rows), fc.shuffledSubarray(rows, { minLength: rows.length, maxLength: rows.length }))),
        ([rows, shuffled]) => {
          const a = planNudgetImport(render(rows), { tz: IST, existingTags: [] });
          const b = planNudgetImport(render(shuffled), { tz: IST, existingTags: [] });
          const ids = (r: ImportReview) => [...r.entries.map((e) => e.id), ...r.series.map((s) => s.id)].sort();
          expect(ids(b)).toEqual(ids(a));
          expect(b.monthly).toEqual(a.monthly);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('performance', () => {
  it('parse + detect + review of a 5,500-row export takes < 200 ms', () => {
    const gen = generateNudgetFixture({ rows: 5500, seed: 11 });
    const files = [gen.expenses, gen.incomes];
    planNudgetImport(files, { tz: IST, existingTags: [] }); // warm-up (JIT, Intl formatter)
    const times: number[] = [];
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      const r = planNudgetImport(files, { tz: IST, existingTags: [] });
      times.push(performance.now() - t0);
      expect(r.counts.rows).toBe(5500);
    }
    times.sort((a, b) => a - b);
    expect(times[1]).toBeLessThan(200);
  });

  it('a cold first run is also within the budget × 2 (CI machines vary)', () => {
    const gen = generateNudgetFixture({ rows: 5500, seed: 12 });
    const t0 = performance.now();
    planNudgetImport([gen.expenses, gen.incomes], { tz: 'Europe/Berlin', existingTags: [] });
    expect(performance.now() - t0).toBeLessThan(400);
  });
});
