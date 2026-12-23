// Independent spec tests for ops.ts (docs/core-api.md §2.2 conventions, §12.4).
import { describe, expect, it } from 'vitest';
import {
  archiveTag, editEntry, editSeries, editTag, newEntry, newSeries, newTag, reorderTags, restoreDeleted, softDelete,
  splitSeries, unarchiveTag, upsert,
} from './ops';
import type { EntryInput } from './ops';
import type { IdGen } from './clock';
import { d, mkDataset, mkEntry, mkSeries, mkTag } from './__spec__/fixtures';

const ids = (...xs: string[]): IdGen => {
  let i = 0;
  return () => xs[i++] ?? `extra-${i}`;
};

describe('newEntry / newSeries', () => {
  it('sets id, createdAt = updatedAt = now, trims memo, normalises optional fields', () => {
    const e = newEntry({ kind: 'expense', tagId: 't', amountMinor: 28000, date: d('2026-12-23'), memo: '  Lunch  ', savingsPct: 30 },
      5000, ids('e-1'));
    expect(e).toEqual({ id: 'e-1', kind: 'expense', tagId: 't', amountMinor: 28000, date: '2026-12-23', createdAt: 5000, updatedAt: 5000, memo: 'Lunch' });
    expect('savingsPct' in e).toBe(false); // dropped for expenses
    const blank = newEntry({ kind: 'income', tagId: 't', amountMinor: 1, date: d('2026-12-23'), memo: '   ', savingsPct: 0 }, 1, ids('e-2'));
    expect('memo' in blank).toBe(false);
    expect('savingsPct' in blank).toBe(false); // 0 is omitted
    expect('deletedAt' in blank).toBe(false);
    const inc = newEntry({ kind: 'income', tagId: 't', amountMinor: 1, date: d('2026-12-23'), savingsPct: 20 }, 1, ids('e-3'));
    expect(inc.savingsPct).toBe(20);
  });

  it('newSeries', () => {
    const s = newSeries({
      kind: 'income', tagId: 'sal', amountMinor: 6000000, frequency: 'monthly', startDate: d('2026-10-01'),
      savingsPct: 20, memo: ' Pay ',
    }, 7000, ids('s-1'));
    expect(s).toEqual({
      id: 's-1', kind: 'income', tagId: 'sal', amountMinor: 6000000, frequency: 'monthly', startDate: '2026-10-01',
      savingsPct: 20, memo: 'Pay', updatedAt: 7000,
    });
    expect('endDate' in s).toBe(false);
    expect('createdAt' in s).toBe(false);
  });

  it('newTag: order after the highest of ALL tags of that kind; emoji from the name unless given', () => {
    const existing = [
      mkTag('a', 'A', 'expense', 3),
      mkTag('b', 'B', 'expense', 7, { deletedAt: 1 }),
      mkTag('c', 'C', 'expense', 5, { archivedAt: 1 }),
      mkTag('i', 'I', 'income', 40),
    ];
    const t = newTag({ name: '  Coffee ', kind: 'expense' }, existing, 900, ids('t-1'));
    expect(t).toEqual({ id: 't-1', name: 'Coffee', kind: 'expense', order: 8, emoji: '\u2615', updatedAt: 900 });
    const u = newTag({ name: 'Zorbing', kind: 'income', emoji: '\u{1F3C0}' }, existing, 900, ids('t-2'));
    expect(u.order).toBe(41);
    expect(u.emoji).toBe('\u{1F3C0}');
    const v = newTag({ name: 'Zorbing', kind: 'expense' }, [], 900, ids('t-3'));
    expect(v.order).toBe(0);
    expect('emoji' in v).toBe(false);
  });
});

describe('edits bump updatedAt monotonically', () => {
  const e = mkEntry('e', 'expense', 't', 100, '2026-12-01', { createdAt: 50, updatedAt: 1000, memo: 'x' });

  it('updatedAt = max(now, previous + 1)', () => {
    expect(editEntry(e, { amountMinor: 200 }, 5000).updatedAt).toBe(5000);
    expect(editEntry(e, { amountMinor: 200 }, 1000).updatedAt).toBe(1001); // clock stood still
    expect(editEntry(e, { amountMinor: 200 }, 10).updatedAt).toBe(1001); // clock stepped back
  });

  it('editEntry applies the patch, keeps id/kind/createdAt, does not mutate', () => {
    const out = editEntry(e, { amountMinor: 200, date: d('2026-12-05'), memo: '  new  ' }, 5000);
    expect(out).toEqual({ ...e, amountMinor: 200, date: '2026-12-05', memo: 'new', updatedAt: 5000 });
    expect(e.amountMinor).toBe(100);
    expect(out.createdAt).toBe(50);
    expect(out.id).toBe('e');
  });

  it('a key present with value undefined removes the optional field', () => {
    // The contract's patch type is Partial<Omit<EntryInput, 'kind'>>; under exactOptionalPropertyTypes an
    // explicit undefined needs a cast (reported as a contract gap).
    const patch = { memo: undefined } as unknown as Partial<Omit<EntryInput, 'kind'>>;
    const out = editEntry(e, patch, 5000);
    expect('memo' in out).toBe(false);
    const s = mkSeries('s', 'expense', 't', 100, 'monthly', '2026-01-01', { endDate: '2026-06-30', updatedAt: 3 });
    const open = editSeries(s, { endDate: undefined } as unknown as Parameters<typeof editSeries>[1], 9);
    expect('endDate' in open).toBe(false);
    expect(open.updatedAt).toBe(9);
  });

  it('editTag: rename and emoji removal', () => {
    const t = mkTag('t', 'Food', 'expense', 0, { emoji: '\u{1F354}', updatedAt: 0 });
    const r = editTag(t, { name: 'Meals' }, 100);
    expect(r).toEqual({ ...t, name: 'Meals', updatedAt: 100 });
    const noEmoji = editTag(t, { emoji: undefined }, 100);
    expect('emoji' in noEmoji).toBe(false);
  });

  it('softDelete / restoreDeleted', () => {
    const del = softDelete(e, 2000);
    expect(del.deletedAt).toBe(2000);
    expect(del.updatedAt).toBe(2000);
    expect(softDelete(del, 3000)).toBe(del); // already deleted: same object
    const stuck = softDelete(e, 500); // clock behind updatedAt
    expect(stuck.deletedAt).toBe(1001);
    expect(stuck.updatedAt).toBe(1001);
    const back = restoreDeleted(del, 2000);
    expect('deletedAt' in back).toBe(false);
    expect(back.updatedAt).toBe(2001);
    expect(restoreDeleted(e, 9999)).toBe(e);
    const t = softDelete(mkTag('t', 'T', 'expense', 0), 7);
    expect(t.deletedAt).toBe(7);
  });

  it('archiveTag / unarchiveTag', () => {
    const t = mkTag('t', 'T', 'expense', 0, { updatedAt: 10 });
    const a = archiveTag(t, 50);
    expect(a.archivedAt).toBe(50);
    expect(a.updatedAt).toBe(50);
    const u = unarchiveTag(a, 50);
    expect('archivedAt' in u).toBe(false);
    expect(u.updatedAt).toBe(51);
  });
});

describe('reorderTags', () => {
  const tags = [
    mkTag('a', 'A', 'expense', 0, { updatedAt: 5 }),
    mkTag('b', 'B', 'expense', 1, { updatedAt: 5 }),
    mkTag('c', 'C', 'expense', 2, { updatedAt: 5 }),
    mkTag('x', 'X', 'expense', 3, { archivedAt: 1, updatedAt: 5 }),
    mkTag('i', 'I', 'income', 0, { updatedAt: 5 }),
  ];
  it('assigns 0..n-1 and returns only changed tags with bumped updatedAt', () => {
    const out = reorderTags(tags, 'expense', ['b', 'a', 'c'], 100);
    expect(out.map((t) => [t.id, t.order, t.updatedAt]).sort()).toEqual([['a', 1, 100], ['b', 0, 100]]);
  });
  it('unlisted (archived) tags keep their relative order after the listed ones', () => {
    const out = reorderTags(tags, 'expense', ['c', 'b'], 100);
    // c 0, b 1, then a (was 0) 2, x (was 3) 3 → b (already 1) and x unchanged
    expect(out.map((t) => [t.id, t.order]).sort()).toEqual([['a', 2], ['c', 0]]);
  });
  it('no change → empty', () => {
    expect(reorderTags(tags, 'expense', ['a', 'b', 'c'], 100)).toEqual([]);
  });
});

describe('splitSeries ("from a date onward", §7.5)', () => {
  const s = mkSeries('s', 'income', 'sal', 6000000, 'monthly', '2026-01-31', { memo: 'Pay', savingsPct: 20, updatedAt: 10 });

  it('ends the old series the day before and starts a new one on `from`', () => {
    const r = splitSeries(s, d('2026-06-15'), { amountMinor: 6500000 }, 1000, ids('new-1'));
    expect(r.ended).toEqual({ ...s, endDate: '2026-06-14', updatedAt: 1000 });
    expect(r.created).toEqual({
      id: 'new-1', kind: 'income', tagId: 'sal', amountMinor: 6500000, memo: 'Pay', savingsPct: 20,
      frequency: 'monthly', startDate: '2026-06-15', updatedAt: 1000,
    });
    expect(r.edited).toBeUndefined();
  });

  it('keeps the old endDate when it is on or after `from`; can change frequency', () => {
    const e = { ...s, endDate: d('2026-12-31') };
    const r = splitSeries(e, d('2026-03-01'), { frequency: 'quarterly' }, 1000, ids('new-2'));
    expect(r.ended?.endDate).toBe('2026-02-28');
    expect(r.created?.endDate).toBe('2026-12-31');
    expect(r.created?.frequency).toBe('quarterly');
    expect(r.created?.amountMinor).toBe(6000000);
    const last = splitSeries(e, d('2026-12-31'), { amountMinor: 1 }, 1000, ids('new-3'));
    expect(last.created?.startDate).toBe('2026-12-31');
    expect(last.created?.endDate).toBe('2026-12-31');
  });

  it('from <= startDate: edits the whole series in place', () => {
    for (const from of ['2026-01-31', '2025-05-01']) {
      const r = splitSeries(s, d(from), { amountMinor: 7000000 }, 1000, ids('unused'));
      expect(r.ended).toBeNull();
      expect(r.created).toBeNull();
      expect(r.edited).toEqual({ ...s, amountMinor: 7000000, updatedAt: 1000 });
    }
  });

  it('from after endDate throws RangeError', () => {
    expect(() => splitSeries({ ...s, endDate: d('2026-05-31') }, d('2026-06-01'), {}, 1000, ids('x')))
      .toThrow(RangeError);
  });
});

describe('upsert', () => {
  it('inserts or replaces by id, leaving other collections untouched', () => {
    const t1 = mkTag('t1', 'One', 'expense', 0);
    const e1 = mkEntry('e1', 'expense', 't1', 100, '2026-12-01');
    const ds = mkDataset([t1], [e1]);
    const e1b = { ...e1, amountMinor: 500, updatedAt: 2000 };
    const e2 = mkEntry('e2', 'expense', 't1', 300, '2026-12-02');
    const out = upsert(ds, { entries: [e1b, e2] });
    expect([...out.entries].sort((a, b) => (a.id < b.id ? -1 : 1))).toEqual([e1b, e2]);
    expect(out.tags).toEqual([t1]);
    expect(out.series).toEqual([]);
    expect(ds.entries).toEqual([e1]); // not mutated
  });
});
