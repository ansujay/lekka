import { describe, expect, it } from 'vitest';
import { toLocalDate } from './dates';
import {
  formatMoney,
  multiplyDecimalToRupees,
  parseDecimalToPaise,
  rescaleAmount,
  roundRupees,
  rupeesToPaise,
  significantDecimals,
} from './money';
import {
  archiveTag,
  editEntry,
  editTag,
  newEntry,
  newSeries,
  newTag,
  reorderTags,
  restoreDeleted,
  softDelete,
  splitSeries,
  upsert,
} from './ops';
import { canDeleteTag, chipTags, emojiForName, findTagByName, normalizeTagName, seedTags } from './tags';
import { fixtureA, series, tag } from './test-support/fixtures';

const d = toLocalDate;
let n = 0;
const ids = () => `id-${++n}`;

describe('money', () => {
  it('rounds and formats', () => {
    expect(roundRupees(4158.33)).toBe(42);
    expect(roundRupees(150)).toBe(2);
    expect(roundRupees(-150)).toBe(-2);
    expect(Object.is(roundRupees(-49), 0)).toBe(true);
    expect(formatMoney(54862200, '₹')).toBe('₹5,48,622');
    expect(formatMoney(-150, '₹')).toBe('\u2212₹2');
    expect(formatMoney(-49, '₹')).toBe('₹0');
    expect(rupeesToPaise(280)).toBe(28000);
  });

  it('parses decimals exactly', () => {
    expect(parseDecimalToPaise('41.583378904109589041095890410958904109')).toBe(4158);
    expect(parseDecimalToPaise('0.005')).toBe(1);
    expect(parseDecimalToPaise('0.0049')).toBe(0);
    expect(parseDecimalToPaise('280')).toBe(28000);
    expect(parseDecimalToPaise('.5')).toBe(50);
    expect(parseDecimalToPaise('12.')).toBe(1200);
    for (const bad of ['', '.', '-1', '+1', '1e3', '1,000', '1234567890123456', ' 1']) expect(parseDecimalToPaise(bad)).toBeNull();
    expect(significantDecimals('280')).toBe(0);
    expect(significantDecimals('280.50')).toBe(1);
    expect(significantDecimals('41.5833789')).toBe(7);
    expect(significantDecimals('x')).toBeNull();
    expect(multiplyDecimalToRupees('41.583378904109589041095890410958904109', 12)).toBe(49900);
    expect(rescaleAmount(36000, 'yearly', 'quarterly')).toBe(9000);
    expect(rescaleAmount(100, 'daily', 'yearly')).toBe(36500);
    expect(rescaleAmount(100, 'yearly', 'daily')).toBe(100);
  });
});

describe('tags', () => {
  it('seeds 20 tags deterministically', () => {
    const s = seedTags();
    expect(s).toHaveLength(20);
    expect(s[0]).toEqual({ id: 'seed-expense-food', name: 'Food', emoji: '🍔', kind: 'expense', order: 0, updatedAt: 0 });
    expect(s[19]?.id).toBe('seed-income-gift');
    expect(s.find((t) => t.name === 'Travel')?.emoji).toBe('\u2708\uFE0F');
    expect(emojiForName('  Eating   Out ')).toBe('🍔');
    expect(emojiForName('fitness')).toBe('\u{1F3CB}\uFE0F');
    expect(emojiForName('zzz')).toBeUndefined();
  });

  it('lookups', () => {
    const tags = [tag('a', 'Fun  Stuff', 'expense', 1), tag('b', 'x', 'expense', 0, { archivedAt: 1 }), tag('c', 'Fun stuff', 'expense', 0, { deletedAt: 1 })];
    expect(normalizeTagName('  a \t b ')).toBe('a b');
    expect(findTagByName(tags, 'expense', 'fun stuff')?.id).toBe('a');
    expect(findTagByName(tags, 'income', 'fun stuff')).toBeUndefined();
    expect(chipTags(tags, 'expense').map((t) => t.id)).toEqual(['a']);
    expect(canDeleteTag(fixtureA(), 'food')).toBe(false);
    expect(canDeleteTag(fixtureA(), 'nope')).toBe(true);
  });
});

describe('ops', () => {
  it('creates normalised records', () => {
    const e = newEntry({ kind: 'expense', tagId: 't', amountMinor: 100, date: d('2026-12-23'), memo: '  ', savingsPct: 5 }, 10, ids);
    expect(e).toEqual({ id: e.id, kind: 'expense', tagId: 't', amountMinor: 100, date: '2026-12-23', createdAt: 10, updatedAt: 10 });
    const s = newSeries({ kind: 'income', tagId: 't', amountMinor: 100, frequency: 'monthly', startDate: d('2026-01-01'), savingsPct: 0 }, 10, ids);
    expect('savingsPct' in s).toBe(false);
    const t = newTag({ name: ' Coffee ', kind: 'expense' }, [tag('x', 'x', 'expense', 7, { deletedAt: 1 })], 10, ids);
    expect(t).toMatchObject({ name: 'Coffee', emoji: '☕', order: 8 });
  });

  it('edits bump updatedAt monotonically and remove keys', () => {
    const e = newEntry({ kind: 'income', tagId: 't', amountMinor: 100, date: d('2026-12-23'), memo: 'm', savingsPct: 10 }, 50, ids);
    const e2 = editEntry(e, { memo: undefined, amountMinor: 200 }, 40);
    expect(e2.updatedAt).toBe(51);
    expect('memo' in e2).toBe(false);
    expect(e2.savingsPct).toBe(10);
    expect(editTag(tag('a', 'A', 'expense', 0, { emoji: 'x' }), { emoji: undefined }, 0)).not.toHaveProperty('emoji');
    const del = softDelete(e2, 0);
    expect(del.deletedAt).toBe(52);
    expect(del.updatedAt).toBe(52);
    expect(softDelete(del, 99)).toBe(del);
    const back = restoreDeleted(del, 0);
    expect(back.deletedAt).toBeUndefined();
    expect(back.updatedAt).toBe(53);
    expect(archiveTag(tag('a', 'A', 'expense', 0), 9).archivedAt).toBe(9);
  });

  it('reorders', () => {
    const tags = [tag('a', 'A', 'expense', 0), tag('b', 'B', 'expense', 1), tag('c', 'C', 'expense', 2, { archivedAt: 1 })];
    const r = reorderTags(tags, 'expense', ['b', 'a'], 10);
    expect(r.map((t) => [t.id, t.order])).toEqual([['b', 0], ['a', 1]]);
  });

  it('splits a series', () => {
    const s = series('s', 'expense', 't', 100, 'monthly', '2026-01-01', { memo: 'm', endDate: d('2026-12-31') });
    const r = splitSeries(s, d('2026-06-01'), { amountMinor: 200 }, 5000, ids);
    expect(r.ended).toMatchObject({ id: 's', endDate: '2026-05-31', amountMinor: 100, updatedAt: 5000 });
    expect(r.created).toMatchObject({ startDate: '2026-06-01', endDate: '2026-12-31', amountMinor: 200, memo: 'm' });
    const all = splitSeries(s, d('2025-01-01'), { frequency: 'yearly' }, 5000, ids);
    expect(all).toMatchObject({ ended: null, created: null, edited: { id: 's', frequency: 'yearly', startDate: '2026-01-01' } });
    expect(() => splitSeries(s, d('2027-01-01'), {}, 1, ids)).toThrow(RangeError);
  });

  it('upserts by id', () => {
    const ds = fixtureA();
    const changed = { ...(ds.entries[0] as (typeof ds.entries)[number]), amountMinor: 1 };
    const out = upsert(ds, { entries: [changed, { ...changed, id: 'new' }] });
    expect(out.entries).toHaveLength(ds.entries.length + 1);
    expect(out.entries[0]?.amountMinor).toBe(1);
    expect(out.tags).toBe(ds.tags);
  });
});
