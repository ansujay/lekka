// Synthetic dataset for the Phase 5–6 gate invariant (BRIEF §6.3, §7.4):
// History card totals = Insights figures = Transactions header. Used by the
// store-level sweep (src/features/history/invariant.test.ts) and by the
// Playwright suite that reads the numbers off the screen (e2e/invariant.spec.ts).
//
// It is built to hit every rule that could make two screens disagree:
// one-offs of both kinds (one dated later in the current month, one with a
// savings split, some with fractional paise as an import produces), a series
// of every frequency, series that start or end inside a period of every type,
// a month-end anchor (the 31st), income with a savings split, a tombstone of
// each record type, and an archived and a deleted tag still in use.
// Deterministic; no real data. "Today" is 2026-12-23.
import { seedTags } from '../core/tags';
import type { Dataset, Entry, Frequency, Kind, LocalDate, Series, Tag } from '../core/types';

export const GATE_TODAY = '2026-12-23' as LocalDate;
/** 2026-12-23 12:00 in Asia/Kolkata. */
export const GATE_NOW = Date.UTC(2026, 11, 23, 6, 30);
export const GATE_TZ = 'Asia/Kolkata';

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

const iso = (ms: number): LocalDate => new Date(ms).toISOString().slice(0, 10) as LocalDate;
const DAY = 86_400_000;

export function gateDataset(): Dataset {
  const r = rng(56_2026);
  const t0 = Date.UTC(2025, 2, 1);
  const tags: Tag[] = seedTags().map((t) => {
    // Still shown wherever it has entries (§7.2).
    if (t.id === 'seed-expense-clothes') return { ...t, archivedAt: t0 + 5, updatedAt: t0 + 5 };
    // A tombstone that records still point to (a merge can produce this).
    if (t.id === 'seed-expense-education') return { ...t, deletedAt: t0 + 6, updatedAt: t0 + 6 };
    return t;
  });
  const expense = tags.filter((t) => t.kind === 'expense');

  const entries: Entry[] = [];
  let n = 0;
  const add = (kind: Kind, tagId: string, amountMinor: number, date: string, extra: Partial<Entry> = {}): void => {
    n++;
    const at = t0 + n * 60_000;
    entries.push({
      id: `g-e-${String(n).padStart(4, '0')}`,
      kind,
      tagId,
      amountMinor,
      date: date as LocalDate,
      createdAt: at,
      updatedAt: at,
      ...extra,
    });
  };

  // About 190 one-off expenses from 2025-03-10 to today, a few per week.
  const first = Date.UTC(2025, 2, 10);
  const last = Date.UTC(2026, 11, 23);
  const span = (last - first) / DAY;
  for (let i = 0; i < 190; i++) {
    const day = Math.min(span, Math.floor((i / 190) * span + r() * 3));
    const tag = expense[Math.floor(r() * expense.length)];
    if (!tag) throw new Error('no tag');
    // Every seventh amount has paise, as an imported spread amount does.
    const amount = i % 7 === 3 ? 4158 + Math.floor(r() * 90_000) : 100 * (30 + Math.floor(r() * 2400));
    add('expense', tag.id, amount, iso(first + day * DAY), i % 3 === 0 ? { memo: `note ${i % 11}` } : {});
  }
  // The current day, week, fortnight, month and quarter all have one-offs.
  add('expense', 'seed-expense-food', 28_000, '2026-12-23', { memo: 'lunch' });
  add('expense', 'seed-expense-groceries', 92_050, '2026-12-23');
  add('expense', 'seed-expense-transport', 15_000, '2026-12-21');
  add('expense', 'seed-expense-clothes', 349_900, '2026-12-12', { memo: 'jacket' });
  add('expense', 'seed-expense-education', 120_000, '2026-12-02', { memo: 'course' });
  add('expense', 'seed-expense-travel', 1_250_000, '2026-10-19', { memo: 'trip' });
  // Dated later in the current month: counts in "so far" (decisions #4).
  add('expense', 'seed-expense-gift', 500_000, '2026-12-28', { memo: 'present' });
  // One-off incomes: with a split, without one, and one today.
  add('income', 'seed-income-bonus', 15_000_000, '2026-03-20', { memo: 'bonus', savingsPct: 50 });
  add('income', 'seed-income-gift', 500_000, '2026-12-08');
  add('income', 'seed-income-gift', 210_000, '2026-12-23', { savingsPct: 10 });
  add('income', 'seed-income-bonus', 2_000_000, '2025-11-11', { savingsPct: 100 });
  // A deleted one-off must count nowhere.
  add('expense', 'seed-expense-food', 9_999_900, '2026-12-20', { deletedAt: t0 + 9, updatedAt: t0 + 9 });

  const s = (
    id: string,
    kind: Kind,
    tagId: string,
    amountMinor: number,
    frequency: Frequency,
    startDate: string,
    extra: Partial<Series> = {},
  ): Series => ({ id: `g-s-${id}`, kind, tagId, amountMinor, frequency, startDate: startDate as LocalDate, updatedAt: t0, ...extra });

  const series: Series[] = [
    // Income with a savings split, starting mid-month, mid-quarter, mid-year.
    s('salary', 'income', 'seed-income-salary', 9_000_000, 'monthly', '2025-04-15', { savingsPct: 20 }),
    // Split "from a date onward" in the past: two halves of one item.
    s('rent-old', 'expense', 'seed-expense-home', 2_200_000, 'monthly', '2025-03-31', { endDate: '2026-06-29' as LocalDate, memo: 'Rent' }),
    s('rent-new', 'expense', 'seed-expense-home', 2_500_000, 'monthly', '2026-06-30', { memo: 'Rent' }),
    // Quarterly, and a yearly one whose monthly share has paise (₹499 / 12).
    s('insurance', 'expense', 'seed-expense-insurance', 1_200_000, 'quarterly', '2025-05-10'),
    s('stream', 'expense', 'seed-expense-entertainment', 49_900, 'yearly', '2025-11-15', { memo: 'Streaming' }),
    s('tax', 'expense', 'seed-expense-tax', 3_650_000, 'yearly', '2026-07-31'),
    // Weekly: one running, one that ended inside the current week.
    s('paper', 'expense', 'seed-expense-miscellaneous', 15_000, 'weekly', '2025-09-03', { memo: 'Newspaper' }),
    s('class', 'expense', 'seed-expense-health', 60_000, 'weekly', '2026-10-06', { endDate: '2026-12-22' as LocalDate, memo: 'Class' }),
    // Daily: one that began inside the current fortnight's predecessor, one long over.
    s('milk', 'expense', 'seed-expense-groceries', 6_600, 'daily', '2026-12-10', { memo: 'Milk' }),
    s('parking', 'expense', 'seed-expense-transport', 4_000, 'daily', '2026-08-03', { endDate: '2026-08-21' as LocalDate }),
    // Ended inside the current month; starts later in the current month.
    s('emi', 'expense', 'seed-expense-emi', 1_100_000, 'monthly', '2025-12-15', { endDate: '2026-12-15' as LocalDate, memo: 'Loan' }),
    s('gym', 'expense', 'seed-expense-health', 180_000, 'monthly', '2026-12-27', { memo: 'Gym' }),
    // A second income, weekly, with its own split, that started this quarter.
    s('tuition', 'income', 'seed-income-gift', 250_000, 'weekly', '2026-11-04', { savingsPct: 35, memo: 'Tutoring' }),
    // Under an archived tag.
    s('tailor', 'expense', 'seed-expense-clothes', 80_000, 'quarterly', '2026-02-28'),
    // A deleted series must count nowhere.
    s('gone', 'expense', 'seed-expense-home', 7_777_700, 'monthly', '2025-03-01', { deletedAt: t0 + 9, updatedAt: t0 + 9 }),
  ];

  return { tags, entries, series };
}
