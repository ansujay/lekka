// A synthetic six-year dataset for the History suite: about 5,500 one-off
// entries (2021-01-01 … 2026-12-23) and a handful of series of every
// frequency. Deterministic (seeded), no real data.
import { serializeBackup } from '../src/core/backup.ts';
import { seedTags } from '../src/core/tags.ts';
import { defaultSettings, type Dataset, type Entry, type LocalDate, type Series } from '../src/core/types.ts';

/** 2026-12-23 12:00 in Asia/Kolkata: "today" for the History suite. */
export const NOW = Date.UTC(2026, 11, 23, 6, 30);
export const TODAY = '2026-12-23' as LocalDate;
export const TZ = 'Asia/Kolkata';

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MEMOS = ['lunch', 'coffee', 'auto', 'veggies', 'dinner out', 'books', 'medicine', 'gift', 'snacks', 'fuel'];

function iso(ms: number): LocalDate {
  return new Date(ms).toISOString().slice(0, 10) as LocalDate;
}

export interface FixtureOptions {
  /** Number of one-off entries (default 5,500). */
  readonly entries?: number;
}

export function historyDataset(opts: FixtureOptions = {}): Dataset {
  const n = opts.entries ?? 5500;
  const r = rng(20261223);
  const tags = seedTags();
  const expense = tags.filter((t) => t.kind === 'expense');
  const start = Date.UTC(2021, 0, 1);
  const end = Date.UTC(2026, 11, 23);
  const span = (end - start) / 86_400_000 + 1;
  const entries: Entry[] = [];
  for (let i = 0; i < n; i++) {
    // Spread evenly with a little jitter so most days have 2–3 entries.
    const day = Math.min(span - 1, Math.floor((i / n) * span + r() * 0.9));
    const date = iso(start + day * 86_400_000);
    const tag = expense[Math.floor(r() * 6) + (r() < 0.2 ? 6 : 0)] ?? expense[0];
    if (!tag) throw new Error('no tag');
    const at = start + day * 86_400_000 + 8 * 3_600_000 + i * 1000;
    const memo = r() < 0.45 ? MEMOS[Math.floor(r() * MEMOS.length)] : undefined;
    entries.push({
      id: `h-e-${String(i).padStart(5, '0')}`,
      kind: 'expense',
      tagId: tag.id,
      amountMinor: 100 * (20 + Math.floor(r() * 1200)),
      date,
      createdAt: at,
      updatedAt: at,
      ...(memo ? { memo } : {}),
    });
  }
  // A few one-off incomes (bonuses).
  for (let y = 2021; y <= 2026; y++) {
    const at = Date.UTC(y, 2, 15, 10);
    entries.push({
      id: `h-bonus-${y}`,
      kind: 'income',
      tagId: 'seed-income-bonus',
      amountMinor: 10_000_000 + (y - 2021) * 1_000_000,
      date: `${y}-03-15` as LocalDate,
      createdAt: at,
      updatedAt: at,
      memo: 'Annual bonus',
      savingsPct: 50,
    });
  }
  const t0 = Date.UTC(2021, 0, 1);
  const series: Series[] = [
    {
      id: 'h-s-salary',
      kind: 'income',
      tagId: 'seed-income-salary',
      amountMinor: 9_000_000,
      frequency: 'monthly',
      startDate: '2021-01-01' as LocalDate,
      savingsPct: 20,
      updatedAt: t0,
    },
    {
      id: 'h-s-rent',
      kind: 'expense',
      tagId: 'seed-expense-home',
      amountMinor: 2_500_000,
      frequency: 'monthly',
      startDate: '2021-01-05' as LocalDate,
      memo: 'Rent',
      updatedAt: t0,
    },
    {
      id: 'h-s-stream',
      kind: 'expense',
      tagId: 'seed-expense-entertainment',
      amountMinor: 49_900,
      frequency: 'yearly',
      startDate: '2022-11-15' as LocalDate,
      memo: 'Streaming',
      updatedAt: t0,
    },
    {
      id: 'h-s-insurance',
      kind: 'expense',
      tagId: 'seed-expense-insurance',
      amountMinor: 1_200_000,
      frequency: 'quarterly',
      startDate: '2023-02-10' as LocalDate,
      updatedAt: t0,
    },
    {
      id: 'h-s-paper',
      kind: 'expense',
      tagId: 'seed-expense-miscellaneous',
      amountMinor: 15_000,
      frequency: 'weekly',
      startDate: '2024-06-03' as LocalDate,
      memo: 'Newspaper',
      updatedAt: t0,
    },
    {
      id: 'h-s-gym',
      kind: 'expense',
      tagId: 'seed-expense-health',
      amountMinor: 200_000,
      frequency: 'monthly',
      startDate: '2022-01-10' as LocalDate,
      endDate: '2024-12-31' as LocalDate,
      memo: 'Gym',
      updatedAt: t0,
    },
  ];
  return { tags, entries, series };
}

export function historyBackup(opts: FixtureOptions = {}): string {
  return serializeBackup(historyDataset(opts), defaultSettings('synthetic-device'), NOW);
}

/** A small dataset: one monthly series that started months ago, and a few one-offs this month. */
export function smallDataset(): Dataset {
  const tags = seedTags();
  const at = Date.UTC(2026, 11, 1, 8);
  const e = (id: string, date: string, tagId: string, rupees: number, memo?: string): Entry => ({
    id,
    kind: 'expense',
    tagId,
    amountMinor: rupees * 100,
    date: date as LocalDate,
    createdAt: at,
    updatedAt: at,
    ...(memo ? { memo } : {}),
  });
  return {
    tags,
    entries: [
      e('s-e-1', '2026-12-14', 'seed-expense-food', 280, 'lunch'),
      e('s-e-2', '2026-12-20', 'seed-expense-transport', 150),
      e('s-e-3', '2026-12-23', 'seed-expense-groceries', 920, 'veggies'),
    ],
    series: [
      {
        id: 's-s-rent',
        kind: 'expense',
        tagId: 'seed-expense-home',
        amountMinor: 2_000_000,
        frequency: 'monthly',
        startDate: '2026-06-05' as LocalDate,
        memo: 'Rent',
        updatedAt: Date.UTC(2026, 5, 5),
      },
      {
        id: 's-s-salary',
        kind: 'income',
        tagId: 'seed-income-salary',
        amountMinor: 6_000_000,
        frequency: 'monthly',
        startDate: '2026-01-01' as LocalDate,
        savingsPct: 20,
        updatedAt: Date.UTC(2026, 0, 1),
      },
      {
        id: 's-s-stream',
        kind: 'expense',
        tagId: 'seed-expense-entertainment',
        amountMinor: 49_900,
        frequency: 'yearly',
        startDate: '2026-03-15' as LocalDate,
        memo: 'Streaming',
        updatedAt: Date.UTC(2026, 2, 15),
      },
    ],
  };
}

export function smallBackup(): string {
  return serializeBackup(smallDataset(), defaultSettings('synthetic-device'), NOW);
}
