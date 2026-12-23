// Shared builders and fixtures for the independent *.spec.test.ts suites.
// Written from docs/core-api.md and BRIEF.md only, without reading the
// implementation. Not production code: nothing outside the spec tests imports it.
import { expect } from 'vitest';
import { toLocalDate } from '../dates';
import type { Dataset, Entry, Frequency, Kind, LocalDate, Series, Tag } from '../types';

/** Absolute tolerance for derived amounts (docs/core-api.md §5.2). */
export const TOL = 1e-6;

export const d = (s: string): LocalDate => toLocalDate(s);

/** Asserts a derived money value to within 1e-6 paise, with a readable message. */
export function expectMoney(actual: number, expected: number, label = ''): void {
  const diff = Math.abs(actual - expected);
  expect(
    diff <= TOL,
    `${label} expected ${expected.toFixed(9)} but got ${actual.toFixed(9)} (diff ${diff})`,
  ).toBe(true);
}

export interface TagExtra {
  emoji?: string;
  archivedAt?: number;
  deletedAt?: number;
  updatedAt?: number;
}

export function mkTag(id: string, name: string, kind: Kind, order: number, x: TagExtra = {}): Tag {
  return {
    id,
    name,
    kind,
    order,
    updatedAt: x.updatedAt ?? 1,
    ...(x.emoji !== undefined ? { emoji: x.emoji } : {}),
    ...(x.archivedAt !== undefined ? { archivedAt: x.archivedAt } : {}),
    ...(x.deletedAt !== undefined ? { deletedAt: x.deletedAt } : {}),
  };
}

export interface EntryExtra {
  memo?: string;
  savingsPct?: number;
  createdAt?: number;
  updatedAt?: number;
  deletedAt?: number;
}

export function mkEntry(
  id: string, kind: Kind, tagId: string, amountMinor: number, date: string, x: EntryExtra = {},
): Entry {
  const createdAt = x.createdAt ?? 1000;
  return {
    id,
    kind,
    tagId,
    amountMinor,
    date: d(date),
    createdAt,
    updatedAt: x.updatedAt ?? createdAt,
    ...(x.memo !== undefined ? { memo: x.memo } : {}),
    ...(x.savingsPct !== undefined ? { savingsPct: x.savingsPct } : {}),
    ...(x.deletedAt !== undefined ? { deletedAt: x.deletedAt } : {}),
  };
}

export interface SeriesExtra {
  endDate?: string;
  memo?: string;
  savingsPct?: number;
  updatedAt?: number;
  deletedAt?: number;
}

export function mkSeries(
  id: string, kind: Kind, tagId: string, amountMinor: number, frequency: Frequency,
  startDate: string, x: SeriesExtra = {},
): Series {
  return {
    id,
    kind,
    tagId,
    amountMinor,
    frequency,
    startDate: d(startDate),
    updatedAt: x.updatedAt ?? 1,
    ...(x.endDate !== undefined ? { endDate: d(x.endDate) } : {}),
    ...(x.memo !== undefined ? { memo: x.memo } : {}),
    ...(x.savingsPct !== undefined ? { savingsPct: x.savingsPct } : {}),
    ...(x.deletedAt !== undefined ? { deletedAt: x.deletedAt } : {}),
  };
}

export function mkDataset(
  tags: readonly Tag[], entries: readonly Entry[] = [], series: readonly Series[] = [],
): Dataset {
  return { tags, entries, series };
}

/** A generic expense and income tag for small tests. */
export const T_EXP = mkTag('t-exp', 'Spend', 'expense', 0);
export const T_INC = mkTag('t-inc', 'Pay', 'income', 0);

// ---------------------------------------------------------------------------
// Fixture A (docs/core-api.md §16.4). Clock: fixedClock('2026-12-23', 0.5).
// ---------------------------------------------------------------------------

export const FIXTURE_A_TODAY = '2026-12-23';

export const A_TAGS: readonly Tag[] = [
  mkTag('food', 'Food', 'expense', 0, { emoji: '\u{1F354}' }),
  mkTag('home', 'Home', 'expense', 1, { emoji: '\u{1F3E0}' }),
  mkTag('fun', 'Fun', 'expense', 2, { emoji: '\u{1F3AC}' }),
  mkTag('salary', 'Salary', 'income', 0, { emoji: '\u{1F4BC}' }),
];

/** createdAt grows with the entry number so the order within a day is known. */
const c = (n: number): number => 1_790_000_000_000 + n * 1000;

export const A_ENTRIES: readonly Entry[] = [
  mkEntry('E1', 'expense', 'food', 28000, '2026-10-12', { createdAt: c(1) }),
  mkEntry('E2', 'expense', 'food', 150000, '2026-11-03', { createdAt: c(2) }),
  mkEntry('E3', 'expense', 'fun', 80000, '2026-11-20', { createdAt: c(3) }),
  mkEntry('E4', 'expense', 'food', 45000, '2026-12-02', { createdAt: c(4), memo: 'Lunch' }),
  mkEntry('E5', 'expense', 'food', 32000, '2026-12-23', { createdAt: c(5) }),
  mkEntry('E6', 'expense', 'fun', 120000, '2026-12-30', { createdAt: c(6) }),
  // "savings 0": an income record with split 0 omits savingsPct (§2.2).
  mkEntry('E7', 'income', 'salary', 500000, '2026-12-10', { createdAt: c(7), memo: 'Bonus' }),
  mkEntry('E8', 'expense', 'food', 99900, '2026-12-05', {
    createdAt: c(8), updatedAt: c(9), deletedAt: c(9),
  }),
];

export const A_SERIES: readonly Series[] = [
  mkSeries('S1', 'income', 'salary', 6000000, 'monthly', '2026-10-01', { savingsPct: 20 }),
  mkSeries('S2', 'expense', 'home', 2000000, 'monthly', '2026-10-05', { memo: 'Rent' }),
  mkSeries('S3', 'expense', 'fun', 49900, 'yearly', '2026-11-15', { memo: 'Streaming' }),
  mkSeries('S4', 'expense', 'food', 10000, 'weekly', '2026-12-07', { endDate: '2026-12-21' }),
];

export function fixtureA(): Dataset {
  return mkDataset(A_TAGS, A_ENTRIES, A_SERIES);
}

// ---------------------------------------------------------------------------
// Seeded pseudo-random dataset for invariant checks (no Math.random).
// ---------------------------------------------------------------------------

/** mulberry32: small deterministic PRNG. */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FREQS: readonly Frequency[] = ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'];

/**
 * A random but reproducible dataset over 2025-06-01 … 2027-03-31: a few tags
 * of each kind (one archived, one soft-deleted but still referenced), one-offs
 * with memos, series of every frequency (some ended, some deleted, one with
 * endDate < startDate), savings splits on income.
 */
export function randomDataset(seed: number, entryCount = 300, seriesCount = 14): Dataset {
  const r = prng(seed);
  const int = (lo: number, hi: number): number => lo + Math.floor(r() * (hi - lo + 1));
  const pick = <T>(xs: readonly T[]): T => xs[int(0, xs.length - 1)] as T;
  const startDay = Date.UTC(2025, 5, 1) / 86_400_000;
  const endDay = Date.UTC(2027, 2, 31) / 86_400_000;
  const dateAt = (n: number): string => new Date(n * 86_400_000).toISOString().slice(0, 10);
  const tags: Tag[] = [
    mkTag('x-food', 'Food', 'expense', 0),
    mkTag('x-rent', 'Rent', 'expense', 1),
    mkTag('x-fun', 'Fun stuff', 'expense', 2, { archivedAt: 50 }),
    mkTag('x-gone', 'Gone', 'expense', 3, { deletedAt: 60, updatedAt: 60 }),
    mkTag('x-sal', 'Salary', 'income', 0),
    mkTag('x-side', 'Side gig', 'income', 1),
  ];
  const expTags = ['x-food', 'x-rent', 'x-fun', 'x-gone'];
  const incTags = ['x-sal', 'x-side'];
  const memos = ['', 'Lunch', 'lunch box', 'Coffee', 'rent', 'Gift for mum', 'zzz'];
  const entries: Entry[] = [];
  for (let i = 0; i < entryCount; i++) {
    const income = r() < 0.15;
    const memo = pick(memos);
    const pct = income && r() < 0.5 ? int(1, 100) : 0;
    entries.push(
      mkEntry(`re${String(i).padStart(4, '0')}`, income ? 'income' : 'expense',
        income ? pick(incTags) : pick(expTags), int(1, 500000), dateAt(int(startDay, endDay)), {
          createdAt: int(1, 1_000_000),
          ...(memo !== '' ? { memo } : {}),
          ...(pct > 0 ? { savingsPct: pct } : {}),
          ...(r() < 0.08 ? { deletedAt: 5, updatedAt: 5 } : {}),
        }),
    );
  }
  const series: Series[] = [];
  for (let i = 0; i < seriesCount; i++) {
    const income = r() < 0.3;
    const start = int(startDay, endDay - 30);
    const ended = r() < 0.4;
    const backwards = i === seriesCount - 1; // endDate < startDate: no effect
    const memo = pick(memos);
    const pct = income && r() < 0.6 ? int(1, 100) : 0;
    series.push(
      mkSeries(`rs${String(i).padStart(3, '0')}`, income ? 'income' : 'expense',
        income ? pick(incTags) : pick(expTags), int(100, 9_000_000), FREQS[i % FREQS.length] as Frequency,
        dateAt(start), {
          ...(backwards ? { endDate: dateAt(start - 3) } : ended ? { endDate: dateAt(int(start, endDay)) } : {}),
          ...(memo !== '' ? { memo } : {}),
          ...(pct > 0 ? { savingsPct: pct } : {}),
          ...(r() < 0.1 ? { deletedAt: 5, updatedAt: 5 } : {}),
        }),
    );
  }
  return mkDataset(tags, entries, series);
}
