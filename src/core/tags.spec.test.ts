// Independent spec tests for tags.ts and the defaults in types.ts
// (docs/core-api.md §2.2, §12.1, §12.2; decisions #11).
import { describe, expect, it } from 'vitest';
import {
  archivedTags, canDeleteTag, chipTags, compareTags, emojiForName, findTagByName, normalizeTagName, seedTags,
} from './tags';
import { EMPTY_DATASET, defaultSettings } from './types';
import { mkDataset, mkEntry, mkSeries, mkTag } from './__spec__/fixtures';

// Emoji written as code points so the expected strings are unambiguous (U+FE0F where the contract shows it).
const E = {
  food: '\u{1F354}', groceries: '\u{1F6D2}', home: '\u{1F3E0}', travel: '\u2708\uFE0F', transport: '\u{1F695}',
  gift: '\u{1F381}', education: '\u{1F393}', family: '\u{1F46A}', clothes: '\u{1F455}', entertainment: '\u{1F3AC}',
  utilities: '\u{1F4A1}', tax: '\u{1F9FE}', insurance: '\u{1F6E1}\uFE0F', investment: '\u{1F4C8}', health: '\u{1FA7A}',
  emi: '\u{1F3E6}', misc: '\u{1F4E6}', salary: '\u{1F4BC}', bonus: '\u{1F389}',
};

describe('seedTags (decisions #11)', () => {
  const expense: [string, string][] = [
    ['Food', E.food], ['Groceries', E.groceries], ['Home', E.home], ['Travel', E.travel],
    ['Transport', E.transport], ['Gift', E.gift], ['Education', E.education], ['Family', E.family],
    ['Clothes', E.clothes], ['Entertainment', E.entertainment], ['Utilities', E.utilities], ['Tax', E.tax],
    ['Insurance', E.insurance], ['Investment', E.investment], ['Health', E.health], ['EMI', E.emi],
    ['Miscellaneous', E.misc],
  ];
  const income: [string, string][] = [['Salary', E.salary], ['Bonus', E.bonus], ['Gift', E.gift]];

  it('creates exactly 17 expense and 3 income tags, in order, with deterministic ids', () => {
    const tags = seedTags();
    expect(tags).toHaveLength(20);
    const want = [
      ...expense.map(([name, emoji], i) => ({ id: `seed-expense-${name.toLowerCase()}`, name, emoji, kind: 'expense', order: i, updatedAt: 0 })),
      ...income.map(([name, emoji], i) => ({ id: `seed-income-${name.toLowerCase()}`, name, emoji, kind: 'income', order: i, updatedAt: 0 })),
    ];
    expect(tags).toEqual(want);
    for (const t of tags) {
      expect(t.archivedAt).toBeUndefined();
      expect(t.deletedAt).toBeUndefined();
      expect(Object.keys(t).sort()).toEqual(['emoji', 'id', 'kind', 'name', 'order', 'updatedAt']);
    }
    expect(tags.map((t) => t.id)).toContain('seed-expense-emi');
    expect(tags.map((t) => t.id)).toContain('seed-income-gift');
    expect(new Set(tags.map((t) => t.id)).size).toBe(20);
  });

  it('is deterministic across calls and returns fresh arrays', () => {
    const a = seedTags();
    const b = seedTags();
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
  });

  it('seed emoji equal emojiForName of the seed names', () => {
    for (const t of seedTags()) expect(emojiForName(t.name)).toBe(t.emoji);
  });
});

describe('emojiForName', () => {
  it.each([
    ['fun', E.entertainment], ['movies', E.entertainment],
    ['rent', E.home], ['house', E.home], ['housing', E.home],
    ['grocery', E.groceries], ['supermarket', E.groceries],
    ['eating out', E.food], ['restaurant', E.food], ['dining', E.food],
    ['coffee', '\u2615'], ['cafe', '\u2615'],
    ['fuel', '\u26FD'], ['petrol', '\u26FD'], ['gas', '\u26FD'],
    ['car', E.transport], ['cab', E.transport], ['taxi', E.transport], ['commute', E.transport],
    ['shopping', '\u{1F6CD}\uFE0F'], ['clothing', E.clothes],
    ['medical', E.health], ['medicine', E.health], ['doctor', E.health],
    ['bills', E.utilities], ['electricity', E.utilities],
    ['phone', '\u{1F4F1}'], ['mobile', '\u{1F4F1}'], ['internet', '\u{1F4F1}'],
    ['subscriptions', '\u{1F501}'], ['subscription', '\u{1F501}'],
    ['kids', '\u{1F9D2}'], ['children', '\u{1F9D2}'],
    ['pets', '\u{1F43E}'], ['pet', '\u{1F43E}'],
    ['fitness', '\u{1F3CB}\uFE0F'], ['gym', '\u{1F3CB}\uFE0F'], ['sports', '\u{1F3CB}\uFE0F'],
    ['books', '\u{1F4DA}'], ['charity', '\u{1F91D}'], ['donation', '\u{1F91D}'],
    ['loan', E.emi], ['interest', E.investment], ['dividend', E.investment], ['investments', E.investment],
    ['freelance', E.salary], ['business', E.salary], ['refund', '\u21A9\uFE0F'],
    ['misc', E.misc], ['other', E.misc], ['others', E.misc],
    ['Salary', E.salary], ['Bonus', E.bonus], ['Gift', E.gift], ['EMI', E.emi],
  ])('%s → %s', (name, emoji) => {
    expect(emojiForName(name)).toBe(emoji);
  });
  it('is case-insensitive on the trimmed name', () => {
    expect(emojiForName('  FOOD ')).toBe(E.food);
    expect(emojiForName('Eating Out')).toBe(E.food);
    expect(emojiForName('\tcoffee\n')).toBe('\u2615');
  });
  it('returns undefined for unknown names', () => {
    expect(emojiForName('Quantum widgets')).toBeUndefined();
    expect(emojiForName('')).toBeUndefined();
    expect(emojiForName('   ')).toBeUndefined();
  });
});

describe('ordering and lookups (§12.2)', () => {
  const tags = [
    mkTag('b', 'Beta', 'expense', 1),
    mkTag('a', 'Alpha', 'expense', 1),
    mkTag('z', 'Zed', 'expense', 0),
    mkTag('arch', 'Old Stuff', 'expense', -1, { archivedAt: 5 }),
    mkTag('del', 'Deleted', 'expense', 2, { deletedAt: 5 }),
    mkTag('delarch', 'Both', 'expense', 3, { deletedAt: 5, archivedAt: 4 }),
    mkTag('i1', 'Salary', 'income', 0),
    mkTag('i2', 'Bonus', 'income', 1, { archivedAt: 5 }),
  ];

  it('compareTags: by order, then id', () => {
    const sorted = [...tags].filter((t) => t.kind === 'expense').sort(compareTags).map((t) => t.id);
    expect(sorted).toEqual(['arch', 'z', 'a', 'b', 'del', 'delarch']);
    const one = mkTag('q', 'Q', 'expense', 4);
    expect(compareTags(one, { ...one })).toBe(0);
    expect(compareTags(mkTag('x', 'X', 'expense', 2), mkTag('y', 'A', 'expense', 2))).toBeLessThan(0); // name is not a key
  });

  it('chipTags: live, not archived, of the kind, in tag order', () => {
    expect(chipTags(tags, 'expense').map((t) => t.id)).toEqual(['z', 'a', 'b']);
    expect(chipTags(tags, 'income').map((t) => t.id)).toEqual(['i1']);
    expect(chipTags([], 'income')).toEqual([]);
  });

  it('archivedTags: live archived tags of the kind, in tag order', () => {
    expect(archivedTags(tags, 'expense').map((t) => t.id)).toEqual(['arch']);
    expect(archivedTags(tags, 'income').map((t) => t.id)).toEqual(['i2']);
  });

  it('normalizeTagName trims and collapses whitespace runs', () => {
    expect(normalizeTagName('  Eating   out ')).toBe('Eating out');
    expect(normalizeTagName('Food')).toBe('Food');
    expect(normalizeTagName('a\t \tb')).toBe('a b');
    expect(normalizeTagName('   ')).toBe('');
  });

  it('findTagByName: live tags of the kind, normalised, case-insensitive', () => {
    expect(findTagByName(tags, 'expense', '  alpha ')?.id).toBe('a');
    expect(findTagByName(tags, 'expense', 'OLD   stuff')?.id).toBe('arch'); // archived but live
    expect(findTagByName(tags, 'expense', 'deleted')).toBeUndefined();
    expect(findTagByName(tags, 'income', 'alpha')).toBeUndefined();
    expect(findTagByName(tags, 'income', 'BONUS')?.id).toBe('i2');
    expect(findTagByName(tags, 'expense', 'Alph')).toBeUndefined();
  });

  it('canDeleteTag: only when no LIVE entry or series points to it', () => {
    const ds = mkDataset(tags, [
      mkEntry('e1', 'expense', 'a', 100, '2026-12-01'),
      mkEntry('e2', 'expense', 'b', 100, '2026-12-01', { deletedAt: 9, updatedAt: 9 }),
    ], [
      mkSeries('s1', 'expense', 'z', 100, 'monthly', '2026-01-01'),
      mkSeries('s2', 'expense', 'arch', 100, 'monthly', '2026-01-01', { deletedAt: 9, updatedAt: 9 }),
    ]);
    expect(canDeleteTag(ds, 'a')).toBe(false);
    expect(canDeleteTag(ds, 'z')).toBe(false);
    expect(canDeleteTag(ds, 'b')).toBe(true);
    expect(canDeleteTag(ds, 'arch')).toBe(true);
    expect(canDeleteTag(ds, 'i1')).toBe(true);
  });
});

describe('defaults (§2.2)', () => {
  it('defaultSettings', () => {
    expect(defaultSettings('dev-1')).toEqual({
      currencySymbol: '\u20B9', theme: 'system', submitOnTag: true, historyGrouping: 'date',
      historyView: 'all', lastBackupAt: null, deviceId: 'dev-1',
    });
  });
  it('EMPTY_DATASET', () => {
    expect(EMPTY_DATASET).toEqual({ tags: [], entries: [], series: [] });
  });
});
