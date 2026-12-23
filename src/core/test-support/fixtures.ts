// Test-only fixtures for the implementer's tests (*.impl.test.ts). Not
// re-exported from src/core/index.ts.
import { toLocalDate } from '../dates';
import type { Dataset, Entry, Frequency, Kind, Series, Tag } from '../types';

const d = toLocalDate;

export function tag(id: string, name: string, kind: Kind, order: number, extra: Partial<Tag> = {}): Tag {
  return { id, name, kind, order, updatedAt: 1, ...extra };
}

export function entry(
  id: string,
  kind: Kind,
  tagId: string,
  amountMinor: number,
  date: string,
  extra: Partial<Entry> = {},
): Entry {
  return { id, kind, tagId, amountMinor, date: d(date), createdAt: 1000, updatedAt: 1000, ...extra };
}

export function series(
  id: string,
  kind: Kind,
  tagId: string,
  amountMinor: number,
  frequency: Frequency,
  startDate: string,
  extra: Partial<Series> = {},
): Series {
  return { id, kind, tagId, amountMinor, frequency, startDate: d(startDate), updatedAt: 1000, ...extra };
}

/** Fixture A of docs/core-api.md §16.4. */
export function fixtureA(): Dataset {
  return {
    tags: [
      tag('food', 'Food', 'expense', 0),
      tag('home', 'Home', 'expense', 1),
      tag('fun', 'Fun', 'expense', 2),
      tag('salary', 'Salary', 'income', 0),
    ],
    series: [
      series('S1', 'income', 'salary', 6000000, 'monthly', '2026-10-01', { savingsPct: 20 }),
      series('S2', 'expense', 'home', 2000000, 'monthly', '2026-10-05', { memo: 'Rent' }),
      series('S3', 'expense', 'fun', 49900, 'yearly', '2026-11-15', { memo: 'Streaming' }),
      series('S4', 'expense', 'food', 10000, 'weekly', '2026-12-07', { endDate: d('2026-12-21') }),
    ],
    entries: [
      entry('E1', 'expense', 'food', 28000, '2026-10-12', { createdAt: 1 }),
      entry('E2', 'expense', 'food', 150000, '2026-11-03', { createdAt: 2 }),
      entry('E3', 'expense', 'fun', 80000, '2026-11-20', { createdAt: 3 }),
      entry('E4', 'expense', 'food', 45000, '2026-12-02', { createdAt: 4, memo: 'Lunch' }),
      entry('E5', 'expense', 'food', 32000, '2026-12-23', { createdAt: 5 }),
      entry('E6', 'expense', 'fun', 120000, '2026-12-30', { createdAt: 6 }),
      entry('E7', 'income', 'salary', 500000, '2026-12-10', { createdAt: 7, memo: 'Bonus' }),
      entry('E8', 'expense', 'food', 99900, '2026-12-05', { createdAt: 8, deletedAt: 2000, updatedAt: 2000 }),
    ],
  };
}

/** Deterministic PRNG (mulberry32) for synthetic datasets. */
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
