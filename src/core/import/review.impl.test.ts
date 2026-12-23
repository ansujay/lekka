import { describe, expect, it } from 'vitest';
import { mergeDatasets } from '../merge';
import { softDelete } from '../ops';
import { seedTags } from '../tags';
import { expensesCsv, incomesCsv, istFirst, nudgetFile } from '../test-support/nudget';
import type { Dataset, LocalDate, Series, Tag } from '../types';
import { EMPTY_DATASET } from '../types';
import { importAdditions, priorImportCount } from './commit';
import { isImportId, stableId } from './hash';
import type { ImportReview } from './review';
import { editImportSeries, editImportTag, importDataset, importMonthlyTotals, planNudgetImport } from './review';

const IST = 'Asia/Kolkata';
const NOW = 1_800_000_000_000;

function fixturePlan(existingTags: readonly Tag[] = []): ImportReview {
  return planNudgetImport([expensesCsv, incomesCsv], { tz: IST, existingTags });
}

function ok(r: ReturnType<typeof editImportSeries>): ImportReview {
  if (!r.ok) throw new Error(`edit failed: ${r.errors.join(',')}`);
  return r.value;
}

function seriesBy(review: ImportReview, memo: string, start?: string) {
  const s = review.series.find((x) => x.memo === memo && (start === undefined || x.detected.startDate === start));
  if (!s) throw new Error(`no series ${memo}`);
  return s;
}

describe('planNudgetImport on the synthetic fixture pair', () => {
  const plan = fixturePlan();

  it('counts entries, series, tags and the date range', () => {
    expect(plan.files).toEqual(['expense', 'income']);
    expect(plan.counts).toEqual({ rows: 53, entries: 17, series: 11, activeSeries: 7, tags: 14, newTags: 14, skippedLines: 0 });
    expect(plan.firstDate).toBe('2025-11-01');
    expect(plan.lastDate).toBe('2026-04-12');
    expect(plan.issues).toEqual([]);
  });

  it('lists series active first, then by start date descending', () => {
    const view = plan.series.map((s) => [s.memo, s.active, s.startDate]);
    expect(view.slice(0, 7).every((v) => v[1] === true)).toBe(true);
    expect(view.slice(7).every((v) => v[1] === false)).toBe(true);
    const starts = (xs: typeof view) => xs.map((v) => v[2] as string);
    expect(starts(view.slice(0, 7))).toEqual([...starts(view.slice(0, 7))].sort().reverse());
    expect(starts(view.slice(7))).toEqual([...starts(view.slice(7))].sort().reverse());
  });

  it('pre-fills spread items as yearly, monthly × 12 rounded to the rupee', () => {
    expect(seriesBy(plan, 'Streaming')).toMatchObject({ frequency: 'yearly', amountMinor: 49900, spread: true, monthlyAmountMinor: 4158 });
    expect(seriesBy(plan, 'Fixed deposit')).toMatchObject({ kind: 'income', frequency: 'yearly', amountMinor: 625000 });
    expect(seriesBy(plan, 'Car insurance')).toMatchObject({
      frequency: 'yearly',
      amountMinor: 1500500,
      startDate: '2025-11-01',
      endDate: '2026-02-28',
      active: false,
    });
  });

  it('builds the ordinary series', () => {
    expect(seriesBy(plan, 'Broadband')).toMatchObject({ frequency: 'monthly', amountMinor: 200000, startDate: '2026-01-01', rowCount: 4 });
    expect(seriesBy(plan, 'Monthly pay')).toMatchObject({ kind: 'income', amountMinor: 6000000, startDate: '2025-11-01', active: true });
    expect(seriesBy(plan, 'Gym membership', '2025-11-01').endDate).toBe('2025-12-31');
    expect(seriesBy(plan, 'Gym membership', '2026-02-01').endDate).toBe('2026-03-31');
    expect(seriesBy(plan, 'Electricity plan', '2025-11-01')).toMatchObject({ amountMinor: 80000, endDate: '2026-01-31' });
    expect(seriesBy(plan, 'Electricity plan', '2026-02-01')).toMatchObject({ amountMinor: 95000, active: true });
    const tuition = plan.series.filter((s) => s.memo === 'Tuition');
    expect(tuition).toHaveLength(2);
    expect(tuition[0]?.id).not.toBe(tuition[1]?.id);
  });

  it('flags the entries to check, with file and line', () => {
    expect(plan.flagged.map((f) => [f.file, f.line, f.reason])).toEqual([
      [0, 7, 'singleInNewestMonth'],
      [0, 21, 'midnightNotFirst'],
      [0, 22, 'fractionalAmount'],
    ]);
    for (const f of plan.flagged) expect(plan.entries.some((e) => e.id === f.entryId)).toBe(true);
  });

  it('keeps duplicate identical rows as separate entries with distinct ids', () => {
    const dup = plan.entries.filter((e) => e.date === '2026-03-14' && e.amountMinor === 28000);
    expect(dup).toHaveLength(2);
    expect(dup[0]?.id).not.toBe(dup[1]?.id);
  });

  it('entries carry createdAt = the exported instant and the local date', () => {
    const late = plan.entries.find((e) => e.amountMinor === 9000);
    expect(late).toMatchObject({ date: '2026-03-15', createdAt: Date.UTC(2026, 2, 14, 19) });
    expect(late && 'memo' in late).toBe(false);
  });

  it('tags: ordered by use, first-seen casing, emoji from the common-names table', () => {
    expect(plan.tags.map((t) => [t.kind, t.name, t.uses, t.emoji ?? null])).toEqual([
      ['expense', 'Food', 6, '🍔'],
      ['expense', 'Utilities', 6, '💡'],
      ['income', 'Salary', 6, '💼'],
      ['expense', 'Fun', 5, '🎬'],
      ['expense', 'Insurance', 5, '🛡️'],
      ['expense', 'Education', 4, '🎓'],
      ['expense', 'Fitness', 4, '🏋️'],
      ['expense', 'Home', 4, '🏠'],
      ['income', 'Interest', 4, '📈'],
      ['expense', 'Gift', 3, '🎁'],
      ['expense', 'Groceries', 2, '🛒'],
      ['expense', 'Transport', 2, '🚕'],
      ['income', 'Bonus', 1, '🎉'],
      ['income', 'Gift', 1, '🎁'],
    ]);
    // New tags are ordered by use within each kind.
    expect(plan.tags.filter((t) => t.kind === 'income').map((t) => t.order)).toEqual([0, 1, 2, 3]);
  });

  it('a tag without a table entry gets no emoji', () => {
    const p = planNudgetImport([nudgetFile('expense', [['2026-01-05 10:00:00 +0000', '5', 'Zork ', '']])], { tz: IST, existingTags: [] });
    expect(p.tags[0]?.emoji).toBeUndefined();
    expect(p.tags[0] && 'emoji' in p.tags[0]).toBe(false);
  });

  it('shows the last 6 months of totals by default, next to the file totals, within ±₹1', () => {
    expect(plan.monthly.map((m) => m.month)).toEqual(['2025-11-01', '2025-12-01', '2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01']);
    for (const m of plan.monthly) {
      expect(Math.abs(m.income - m.fileIncome)).toBeLessThanOrEqual(100);
      expect(Math.abs(m.spending - m.fileSpending)).toBeLessThanOrEqual(100);
    }
    const mar = plan.monthly[4];
    expect(mar?.fileIncome).toBe(6000000 + 52083 + 1500000);
  });

  it('months option limits the window; importMonthlyTotals with no limit covers every month', () => {
    const p = planNudgetImport([expensesCsv, incomesCsv], { tz: IST, existingTags: [], months: 2 });
    expect(p.monthly.map((m) => m.month)).toEqual(['2026-03-01', '2026-04-01']);
    expect(importMonthlyTotals(p)).toHaveLength(6);
    expect(() => planNudgetImport([], { tz: IST, existingTags: [], months: 0 })).toThrow(RangeError);
  });
});

describe('planNudgetImport: files and existing tags', () => {
  it('accepts the files in either order', () => {
    const a = planNudgetImport([expensesCsv, incomesCsv], { tz: IST, existingTags: [] });
    const b = planNudgetImport([incomesCsv, expensesCsv], { tz: IST, existingTags: [] });
    expect(b.files).toEqual(['income', 'expense']);
    expect(new Set(b.entries.map((e) => e.id))).toEqual(new Set(a.entries.map((e) => e.id)));
    expect(new Set(b.series.map((s) => s.id))).toEqual(new Set(a.series.map((s) => s.id)));
  });

  it('ignores a second file of the same kind, and a non-Nudget file, with issues', () => {
    const p = planNudgetImport([expensesCsv, expensesCsv, 'hello,world\n'], { tz: IST, existingTags: [] });
    expect(p.files).toEqual(['expense', null, null]);
    expect(p.issues.map((i) => [i.file, i.code])).toEqual([
      [1, 'duplicateFile'],
      [2, 'badHeader'],
    ]);
    expect(p.counts.rows).toBe(41);
    expect(p.counts.skippedLines).toBe(2);
  });

  it('only one file given (expenses only)', () => {
    const p = planNudgetImport([expensesCsv], { tz: IST, existingTags: [] });
    expect(p.counts.rows).toBe(41);
    expect(p.monthly.every((m) => m.income === 0)).toBe(true);
  });

  it('no files: an empty review', () => {
    const p = planNudgetImport([], { tz: IST, existingTags: [] });
    expect(p.counts).toEqual({ rows: 0, entries: 0, series: 0, activeSeries: 0, tags: 0, newTags: 0, skippedLines: 0 });
    expect(p.monthly).toEqual([]);
    expect(p.firstDate).toBeNull();
  });

  it('matches existing tags by name (seed tags from Start fresh) instead of creating duplicates', () => {
    const seeds = seedTags();
    const p = fixturePlan(seeds);
    const byName = (kind: string, name: string) => p.tags.find((t) => t.kind === kind && t.name === name);
    expect(byName('expense', 'Food')).toMatchObject({ id: 'seed-expense-food', existing: true });
    expect(byName('income', 'Gift')).toMatchObject({ id: 'seed-income-gift', existing: true });
    expect(byName('expense', 'Fun')).toMatchObject({ existing: false, order: 17 });
    expect(byName('income', 'Interest')).toMatchObject({ existing: false, order: 3 });
    expect(p.counts.newTags).toBe(3); // Fun, Fitness, Interest
    const food = p.entries.filter((e) => e.tagId === 'seed-expense-food');
    expect(food).toHaveLength(6);
    expect(importDataset(p, NOW).tags.map((t) => t.name).sort()).toEqual(['Fitness', 'Fun', 'Interest']);
  });

  it('matches existing tags case-insensitively and keeps the existing name', () => {
    const existing = [{ id: 'mine', name: 'FOOD', kind: 'expense' as const, order: 0, updatedAt: 1 }];
    const p = fixturePlan(existing);
    expect(p.tags.find((t) => t.id === 'mine')).toMatchObject({ name: 'FOOD', existing: true, uses: 6 });
  });

  it('does not match a soft-deleted tag', () => {
    const existing = [{ id: 'gone', name: 'Food', kind: 'expense' as const, order: 0, updatedAt: 1, deletedAt: 2 }];
    const p = fixturePlan(existing);
    expect(p.tags.find((t) => t.name === 'Food')?.existing).toBe(false);
  });
});

describe('review edits', () => {
  // A spread item exported as exactly ₹30 a month with stray decimals: yearly ₹360.
  const file = nudgetFile('expense', [
    [istFirst(2026, 1), '30.0000000000001', 'Fun ', 'Box'],
    [istFirst(2026, 2), '30.0000000000001', 'Fun ', 'Box'],
    [istFirst(2026, 3), '30.0000000000001', 'Fun ', 'Box'],
  ]);
  const income = nudgetFile('income', [
    [istFirst(2026, 1), '50000', 'Salary ', 'Pay'],
    [istFirst(2026, 2), '50000', 'Salary ', 'Pay'],
    [istFirst(2026, 3), '50000', 'Salary ', 'Pay'],
  ]);
  const plan = planNudgetImport([file, income], { tz: IST, existingTags: [] });
  const box = seriesBy(plan, 'Box');
  const pay = seriesBy(plan, 'Pay');

  it('detected yearly ₹360', () => {
    expect(box).toMatchObject({ frequency: 'yearly', amountMinor: 36000, spread: true });
  });

  it('changing frequency rescales the amount: yearly ₹360 → quarterly ₹90 → monthly ₹30 → yearly ₹360', () => {
    const q = ok(editImportSeries(plan, box.id, { frequency: 'quarterly' }));
    expect(seriesBy(q, 'Box')).toMatchObject({ frequency: 'quarterly', amountMinor: 9000, id: box.id });
    const m = ok(editImportSeries(q, box.id, { frequency: 'monthly' }));
    expect(seriesBy(m, 'Box').amountMinor).toBe(3000);
    const y = ok(editImportSeries(m, box.id, { frequency: 'yearly' }));
    expect(seriesBy(y, 'Box').amountMinor).toBe(36000);
    const w = ok(editImportSeries(y, box.id, { frequency: 'weekly' }));
    expect(seriesBy(w, 'Box').amountMinor).toBe(700); // 3000 × 12 / (365/7) = 690.4 → ₹7
  });

  it('a spread item switched to monthly gets the exact exported monthly figure (to the paisa)', () => {
    const p = fixturePlan();
    const s = seriesBy(p, 'Streaming');
    expect(seriesBy(ok(editImportSeries(p, s.id, { frequency: 'monthly' })), 'Streaming').amountMinor).toBe(4158);
  });

  it('a typed amount becomes the base for later frequency changes', () => {
    const a = ok(editImportSeries(plan, box.id, { amountMinor: 50000 }));
    expect(seriesBy(a, 'Box')).toMatchObject({ frequency: 'yearly', amountMinor: 50000 });
    const q = ok(editImportSeries(a, box.id, { frequency: 'quarterly' }));
    expect(seriesBy(q, 'Box').amountMinor).toBe(12500);
    const both = ok(editImportSeries(plan, box.id, { frequency: 'quarterly', amountMinor: 10000 }));
    expect(seriesBy(both, 'Box')).toMatchObject({ frequency: 'quarterly', amountMinor: 10000 });
    expect(seriesBy(ok(editImportSeries(both, box.id, { frequency: 'yearly' })), 'Box').amountMinor).toBe(40000);
  });

  it('start and end dates; null makes a series ongoing; order and ids never change', () => {
    const e = ok(editImportSeries(plan, box.id, { startDate: '2026-01-15', endDate: '2026-12-31' }));
    expect(seriesBy(e, 'Box')).toMatchObject({ startDate: '2026-01-15', endDate: '2026-12-31', active: true });
    const back = ok(editImportSeries(e, box.id, { endDate: null }));
    expect('endDate' in seriesBy(back, 'Box')).toBe(false);
    expect(back.series.map((s) => s.id)).toEqual(plan.series.map((s) => s.id));
  });

  it('rejects bad edits with a reason and leaves the review alone', () => {
    const err = (patch: Parameters<typeof editImportSeries>[2], id = box.id) => {
      const r = editImportSeries(plan, id, patch);
      return r.ok ? 'ok' : r.errors[0];
    };
    expect(err({}, 'nope')).toBe('unknownSeries');
    expect(err({ amountMinor: 0 })).toBe('badAmount');
    expect(err({ amountMinor: 1.5 })).toBe('badAmount');
    expect(err({ startDate: '2026-02-30' })).toBe('badDate');
    expect(err({ endDate: '2025-12-31' })).toBe('endBeforeStart');
    expect(err({ savingsPct: 10 })).toBe('savingsOnExpense');
    expect(err({ savingsPct: 101 }, pay.id)).toBe('badSavingsPct');
    expect(err({ savingsPct: 2.5 }, pay.id)).toBe('badSavingsPct');
    expect(err({ frequency: 'hourly' as never })).toBe('badFrequency');
  });

  it('savings % on an income series (decisions #8) reaches the record; 0 removes it', () => {
    const s = ok(editImportSeries(plan, pay.id, { savingsPct: 20 }));
    const rec = importDataset(s, NOW).series.find((x) => x.id === pay.id) as Series;
    expect(rec.savingsPct).toBe(20);
    const z = ok(editImportSeries(s, pay.id, { savingsPct: 0 }));
    expect('savingsPct' in (importDataset(z, NOW).series.find((x) => x.id === pay.id) as Series)).toBe(false);
  });

  it('edits recompute the monthly totals', () => {
    const a = ok(editImportSeries(plan, pay.id, { amountMinor: 6000000 }));
    expect(a.monthly.at(-1)?.income).toBe(6000000);
    expect(plan.monthly.at(-1)?.income).toBe(5000000);
  });

  it('tag emoji can be changed or removed on new tags only', () => {
    const fun = plan.tags.find((t) => t.name === 'Fun');
    if (!fun) throw new Error('no Fun');
    const r = editImportTag(plan, fun.id, { emoji: '🎮' });
    expect(r.ok && r.value.tags.find((t) => t.id === fun.id)?.emoji).toBe('🎮');
    const cleared = editImportTag(plan, fun.id, { emoji: '' });
    expect(cleared.ok && 'emoji' in (cleared.value.tags.find((t) => t.id === fun.id) ?? {})).toBe(false);
    expect(editImportTag(plan, 'nope', { emoji: 'x' })).toEqual({ ok: false, errors: ['unknownTag'] });
    const seeded = planNudgetImport([file], { tz: IST, existingTags: [{ id: 'f', name: 'Fun', kind: 'expense', order: 0, updatedAt: 0 }] });
    expect(editImportTag(seeded, 'f', { emoji: 'x' })).toEqual({ ok: false, errors: ['existingTag'] });
  });
});

describe('commit plan (importAdditions)', () => {
  it('writes every record with updatedAt = now, new tags only', () => {
    const p = fixturePlan(seedTags());
    const { additions, alreadyPresent } = importAdditions(p, { ...EMPTY_DATASET, tags: seedTags() }, NOW);
    expect(alreadyPresent).toBe(0);
    expect(additions.entries).toHaveLength(17);
    expect(additions.series).toHaveLength(11);
    expect(additions.tags).toHaveLength(3);
    for (const r of [...additions.tags, ...additions.entries, ...additions.series]) expect(r.updatedAt).toBe(NOW);
  });

  it('importing the same files twice adds nothing the second time (stable ids), and merge is a no-op', () => {
    const first = fixturePlan(seedTags());
    const base: Dataset = { ...EMPTY_DATASET, tags: seedTags() };
    const a1 = importAdditions(first, base, NOW).additions;
    const after = mergeDatasets(base, a1).dataset;

    const second = fixturePlan(after.tags);
    expect(second.entries.map((e) => e.id)).toEqual(first.entries.map((e) => e.id));
    expect(second.series.map((s) => s.id)).toEqual(first.series.map((s) => s.id));
    expect(second.counts.newTags).toBe(0);
    const a2 = importAdditions(second, after, NOW + 1000);
    expect(a2.additions).toEqual({ tags: [], entries: [], series: [] });
    expect(a2.alreadyPresent).toBe(28);

    // Merging the whole second import (same `now`) over the first is a no-op: same ids, same records.
    const again = mergeDatasets(after, importDataset(second, NOW));
    for (const c of [again.counts.tags, again.counts.entries, again.counts.series]) {
      expect(c.added).toBe(0);
      expect(c.updated).toBe(0);
    }
  });

  it('a repeat is refused: any imported entry or series already in the app, live or deleted', () => {
    const p = fixturePlan();
    const ds = importAdditions(p, EMPTY_DATASET, NOW).additions;
    expect(priorImportCount(EMPTY_DATASET)).toBe(0);
    expect(priorImportCount(ds)).toBe(28);
    const again = importAdditions(fixturePlan(ds.tags), ds, NOW + 10);
    expect(again).toEqual({ additions: { tags: [], entries: [], series: [] }, alreadyPresent: 28, priorImport: 28, refused: true });

    // Even when everything imported was since deleted.
    const wiped: Dataset = {
      tags: ds.tags,
      entries: ds.entries.map((e) => softDelete(e, NOW + 5)),
      series: ds.series.map((x) => softDelete(x, NOW + 5)),
    };
    expect(importAdditions(fixturePlan(wiped.tags), wiped, NOW + 10).refused).toBe(true);
  });

  it("the user's own records (random ids) never count as a prior import", () => {
    const own: Dataset = {
      tags: seedTags(),
      entries: [
        { id: '3f2b8c1e-7a4d-4e9b-9c1a-5d6e7f8a9b0c', kind: 'expense', tagId: 't', amountMinor: 100, date: '2026-01-02' as LocalDate, createdAt: 1, updatedAt: 1 },
        { id: 'e1', kind: 'expense', tagId: 't', amountMinor: 100, date: '2026-01-02' as LocalDate, createdAt: 1, updatedAt: 1 },
      ],
      series: [],
    };
    expect(isImportId('3f2b8c1e-7a4d-4e9b-9c1a-5d6e7f8a9b0c')).toBe(false);
    expect(isImportId(stableId('entry', ['x']))).toBe(true);
    expect(priorImportCount(own)).toBe(0);
    const r = importAdditions(fixturePlan(own.tags), own, NOW);
    expect(r.refused).toBe(false);
    expect(r.additions.entries).toHaveLength(17);
  });

  it('importing again in a different time zone is refused, not doubled (the same rows become different records)', () => {
    const wrong = planNudgetImport([expensesCsv, incomesCsv], { tz: 'UTC', existingTags: [] });
    expect(wrong.counts.series).toBe(0);
    const ds = importAdditions(wrong, EMPTY_DATASET, NOW).additions;
    const right = fixturePlan(ds.tags);
    expect(right.counts.series).toBe(11);
    const r = importAdditions(right, ds, NOW + 1);
    expect(r.refused).toBe(true);
    expect(r.additions.series).toEqual([]);
  });

  it('a later export (old rows plus new months) is refused, so a series that went on is not doubled or cut short', () => {
    const jan = [istFirst(2026, 1), '500', 'Home ', 'Rent'] as const;
    const feb = [istFirst(2026, 2), '500', 'Home ', 'Rent'] as const;
    const mar = [istFirst(2026, 3), '500', 'Home ', 'Rent'] as const;
    const first = planNudgetImport([nudgetFile('expense', [jan])], { tz: IST, existingTags: [] });
    expect(first.flagged.map((f) => f.reason)).toEqual(['singleInNewestMonth']);
    const ds = importAdditions(first, EMPTY_DATASET, NOW).additions;
    const later = planNudgetImport([nudgetFile('expense', [jan, feb, mar])], { tz: IST, existingTags: ds.tags });
    expect(later.counts.series).toBe(1);
    expect(importAdditions(later, ds, NOW + 1)).toMatchObject({ refused: true, priorImport: 1 });
  });

  it('a new tag whose id belongs to a soft-deleted tag is written again, so no record points at a deleted tag', () => {
    const p = fixturePlan();
    const made = importAdditions(p, EMPTY_DATASET, NOW).additions;
    const deletedTags: Dataset = { tags: made.tags.map((t) => softDelete(t, NOW + 1)), entries: [], series: [] };
    const p2 = fixturePlan(deletedTags.tags);
    expect(p2.counts.newTags).toBe(p.counts.newTags);
    const r = importAdditions(p2, deletedTags, NOW + 2);
    expect(r.refused).toBe(false);
    expect(r.additions.tags.map((t) => t.id).sort()).toEqual(made.tags.map((t) => t.id).sort());
    const merged = mergeDatasets(deletedTags, r.additions).dataset;
    expect(merged.tags.every((t) => t.deletedAt === undefined)).toBe(true);
  });

  it('review edits do not change ids', () => {
    const p = fixturePlan();
    const s = seriesBy(p, 'Streaming');
    const edited = ok(editImportSeries(p, s.id, { frequency: 'quarterly', startDate: '2026-01-20' }));
    expect(edited.series.map((x) => x.id)).toEqual(p.series.map((x) => x.id));
    expect(importAdditions(edited, EMPTY_DATASET, NOW).additions.series.find((x) => x.id === s.id)).toMatchObject({
      frequency: 'quarterly',
      startDate: '2026-01-20',
    });
  });

  it('ids come from parsed values: 950 or 950.00, +0000 or Z, give the same records (two devices can import and merge)', () => {
    const a = planNudgetImport(
      [nudgetFile('expense', [['2026-03-14 08:21:35 +0000', '950', 'Food ', 'Lunch'], [istFirst(2026, 1), '41.5833789', 'Fun ', 'Tv'], [istFirst(2026, 2), '41.5833789', 'Fun ', 'Tv']])],
      { tz: IST, existingTags: [] },
    );
    const b = planNudgetImport(
      [nudgetFile('expense', [['2026-03-14 08:21:35Z', '950.00', 'food\uFE0F ', 'Lunch'], [istFirst(2026, 1), '41.58337', 'Fun ', 'Tv'], [istFirst(2026, 2), '41.583378904', 'Fun ', 'Tv']])],
      { tz: IST, existingTags: [] },
    );
    expect(b.entries.map((e) => e.id)).toEqual(a.entries.map((e) => e.id));
    expect(b.series.map((x) => x.id)).toEqual(a.series.map((x) => x.id));
    expect(b.tags.map((t) => t.id).sort()).toEqual(a.tags.map((t) => t.id).sort());
  });
});

describe('review checks on the chosen zone and on what "active" means', () => {
  it('the right zone is not suspect; a wrong one is, and names the offset that fits', () => {
    expect(fixturePlan().tzCheck).toMatchObject({ suspect: false, bestOffsetMinutes: 330 });
    const wrong = planNudgetImport([expensesCsv, incomesCsv], { tz: 'America/New_York', existingTags: [] });
    expect(wrong.tzCheck.suspect).toBe(true);
    expect(wrong.tzCheck.bestOffsetMinutes).toBe(330);
    expect(wrong.tzCheck.bestOffsetRows).toBeGreaterThan(wrong.tzCheck.midnightFirstRows);
  });

  it('today caps the reference month; the review exposes both months', () => {
    const files = [
      nudgetFile('expense', [
        [istFirst(2026, 2), '500', 'Home ', 'Rent'],
        [istFirst(2026, 3), '500', 'Home ', 'Rent'],
        ['2026-06-02 06:00:00 +0000', '9000', 'Travel ', 'Booked ahead'],
      ]),
    ];
    const capped = planNudgetImport(files, { tz: IST, existingTags: [], today: '2026-03-20' as LocalDate });
    expect(capped).toMatchObject({ newestMonth: '2026-06-01', referenceMonth: '2026-03-01', newestSeriesMonth: '2026-03-01' });
    expect(capped.counts.activeSeries).toBe(1);
    const uncapped = planNudgetImport(files, { tz: IST, existingTags: [] });
    expect(uncapped.referenceMonth).toBe('2026-06-01');
    expect(uncapped.counts.activeSeries).toBe(0);
  });
});

describe('src/core/index.ts re-exports the import API', () => {
  it.each([
    'parseNudgetFile', 'parseNudgetTimestamp', 'normalizeImportTagName', 'tagKey', 'UNTAGGED_NAME',
    'detectSeries', 'zoneReader', 'localizeRows', 'groupKey',
    'planNudgetImport', 'editImportSeries', 'editImportTag', 'importDataset', 'importMonthlyTotals',
    'importAdditions', 'priorImportCount', 'isImportId', 'bestMidnightOffset', 'stableId', 'sha256', 'sha256Hex', 'utf8Bytes',
  ])('%s', async (name) => {
    const core = (await import('../index')) as Record<string, unknown>;
    expect(core[name]).toBeDefined();
  });
});
