// Gate-review rulings (docs/core-api.md "Revisions", R1–R12). One test per
// ruling that the two original suites did not already pin down.
import { describe, expect, it } from 'vitest';
import { parseBackup } from './backup';
import { fixedClock, momentOf } from './clock';
import { csvField } from './csv';
import { MAX_DATE, MIN_DATE, addDays, addMonthsClamped, fromEpochDay, epochDay, isLocalDate } from './dates';
import { historyCard, historySummaries } from './history';
import { buildIndex } from './index-data';
import { chartPoints } from './insights';
import { mergeDatasets } from './merge';
import { multiplyDecimalToRupees, parseDecimalToPaise, rescaleAmount, significantDecimals } from './money';
import { editEntry, editSeries, editTag, newTag, reorderTags } from './ops';
import { nextPeriod, periodContaining, periodsBetween, prevPeriod } from './periods';
import { d, fixtureA, mkDataset, mkEntry, mkSeries, mkTag } from './__spec__/fixtures';

describe('R1 supported date range 1900-01-01 … 2999-12-31', () => {
  it('the bounds are valid dates and nothing is valid beyond them', () => {
    expect(isLocalDate(MIN_DATE)).toBe(true);
    expect(isLocalDate(MAX_DATE)).toBe(true);
    expect(isLocalDate('1899-12-31')).toBe(false);
    expect(isLocalDate('3000-01-01')).toBe(false);
  });
  it('date arithmetic throws RangeError instead of returning a date outside the range', () => {
    expect(addDays(MAX_DATE, 0)).toBe(MAX_DATE);
    expect(() => addDays(MAX_DATE, 1)).toThrow(RangeError);
    expect(() => addDays(MIN_DATE, -1)).toThrow(RangeError);
    expect(() => fromEpochDay(epochDay(MAX_DATE) + 1)).toThrow(RangeError);
    expect(() => fromEpochDay(epochDay(MIN_DATE) - 1)).toThrow(RangeError);
    expect(() => addMonthsClamped(d('2999-12-01'), 1)).toThrow(RangeError);
    expect(() => addMonthsClamped(d('1900-01-31'), -1)).toThrow(RangeError);
  });
  it('a period must lie wholly inside the range; stepping past either end throws', () => {
    const last = periodContaining('M', MAX_DATE);
    expect(last.end).toBe(MAX_DATE);
    expect(() => nextPeriod(last)).toThrow(RangeError);
    expect(() => prevPeriod(periodContaining('Y', MIN_DATE))).toThrow(RangeError);
    expect(periodsBetween('3M', d('2999-01-15'), MAX_DATE)).toHaveLength(4);
  });
});

describe('R4 decimal parsing: at most 13 integer digits', () => {
  it('13 digits always fit; 14 or more are rejected, whatever the value', () => {
    expect(parseDecimalToPaise('9999999999999.99')).toBe(999999999999999);
    expect(Number.isSafeInteger(parseDecimalToPaise('9999999999999.995'))).toBe(true);
    expect(parseDecimalToPaise('10000000000000')).toBeNull();
    expect(parseDecimalToPaise('12345678901234')).toBeNull();
    expect(parseDecimalToPaise('123456789012345')).toBeNull();
  });
  it('leading zeros do not count; the other decimal helpers share the limit', () => {
    expect(parseDecimalToPaise('00000000000000000001')).toBe(100);
    expect(significantDecimals('12345678901234.5')).toBeNull();
    expect(multiplyDecimalToRupees('12345678901234', 1)).toBeNull();
    expect(multiplyDecimalToRupees('9999999999999', 12)).toBeNull(); // result exceeds the safe range
  });
});

describe('R5 csvField guards every text value against formulas', () => {
  it.each([
    ['=SUM(A1)', "'=SUM(A1)"],
    ['+91 98450', "'+91 98450"],
    ['-5 discount', "'-5 discount"],
    ['@home', "'@home"],
    ['\tx', "'\tx"],
    ['\rx', '"\'\rx"'],
    ['=1,2', '"\'=1,2"'], // guarded first, then quoted
    ['a=b', 'a=b'], // only a leading character matters
    ["'quoted", "'quoted"],
  ])('csvField(%j) = %j', (v, want) => {
    expect(csvField(v)).toBe(want);
  });
});

describe('R6 merge counts cover the incoming ids only', () => {
  it('a record only local has is in the result but in no count', () => {
    const local = mkDataset([], [mkEntry('only-local', 'expense', 't', 100, '2026-12-01'), mkEntry('both', 'expense', 't', 100, '2026-12-01')]);
    const incoming = mkDataset([], [mkEntry('both', 'expense', 't', 100, '2026-12-01'), mkEntry('new', 'expense', 't', 100, '2026-12-01')]);
    const r = mergeDatasets(local, incoming);
    expect(r.dataset.entries.map((e) => e.id)).toEqual(['both', 'new', 'only-local']);
    expect(r.counts.entries).toEqual({ added: 1, updated: 0, unchanged: 1 });
  });
  it('an incoming record that wins the tie-break but is identical is unchanged', () => {
    const e = mkEntry('e', 'expense', 't', 100, '2026-12-01', { updatedAt: 5 });
    const r = mergeDatasets(mkDataset([], [e]), mkDataset([], [{ ...e }]));
    expect(r.counts.entries).toEqual({ added: 0, updated: 0, unchanged: 1 });
    expect(r.dataset.entries[0]).toBe(e); // the local object is kept
  });
});

describe('R7 backup errors', () => {
  const base = { app: 'lekka', schemaVersion: 1, exportedAt: 1, deviceId: 'dev', tags: [], entries: [], series: [] };
  const errs = (o: unknown) => {
    const r = parseBackup(JSON.stringify(o));
    return r.ok ? [] : r.errors.map((e) => `${e.code}@${e.path}`);
  };
  it('file-level problems stop the parse and are the only error', () => {
    expect(errs([])).toEqual(['notJson@']);
    expect(errs({ ...base, app: 'x', schemaVersion: 99, tags: 5 })).toEqual(['notLekka@app']);
    expect(errs({ ...base, schemaVersion: 2, tags: 5 })).toEqual(['newerVersion@schemaVersion']);
    expect(errs({ ...base, schemaVersion: '1' })).toEqual(['badVersion@schemaVersion']);
    expect(errs({ ...base, schemaVersion: null })).toEqual(['badVersion@schemaVersion']);
    expect(errs({ ...base, schemaVersion: 1.5 })).toEqual(['badVersion@schemaVersion']);
    expect(errs({ ...base, schemaVersion: 0 })).toEqual(['badVersion@schemaVersion']);
  });
  it('record problems are all reported, with the path of the offending key', () => {
    const tag = { id: 't', name: 'T', kind: 'expense', order: 0, updatedAt: 0 };
    const entry = { id: 'e', kind: 'expense', tagId: 'nope', amountMinor: 0, date: '2026-02-30', createdAt: 0, updatedAt: 0 };
    expect(errs({ ...base, tags: [tag, tag], entries: [entry, 7] }).sort()).toEqual([
      'badType@entries/1',
      'badValue@entries/0/amountMinor',
      'badValue@entries/0/date',
      'danglingTag@entries/0/tagId',
      'duplicateId@tags/1/id',
      'missingField@settings',
    ]);
  });
  it('a required key that is null is badType; at most 50 errors are returned', () => {
    const tag = { id: 't', name: 'T', kind: 'expense', order: 0, updatedAt: null };
    expect(errs({ ...base, tags: [tag] })).toContain('badType@tags/0/updatedAt');
    const many = Array.from({ length: 80 }, (_, i) => ({ id: `e${i}` }));
    expect(errs({ ...base, entries: many })).toHaveLength(50);
  });
});

describe('R8 rowCount: summaries are never empty, a card may be', () => {
  it('historyCard returns an empty card for a period with no kept row', () => {
    const ix = buildIndex(fixtureA());
    const q = { grouping: 'date', view: 'all', search: 'zzz' } as const;
    const card = historyCard(ix, periodContaining('M', d('2026-12-23')), q);
    expect(card).toMatchObject({ rowCount: 0, income: 0, spending: 0, repeating: null, days: [] });
    expect(historySummaries(ix, 'M', q, d('2026-12-23'))).toEqual([]);
    const tagCard = historyCard(ix, periodContaining('M', d('2025-01-01')), { grouping: 'tag', view: 'all', search: '' });
    expect(tagCard).toMatchObject({ rowCount: 0, tags: [] });
  });
});

describe('R9 data that starts in the future', () => {
  const ds = mkDataset([mkTag('t', 'T', 'expense', 0)], [], [mkSeries('s', 'expense', 't', 10000, 'monthly', '2027-03-01')]);
  const ix = buildIndex(ds);
  const m = momentOf(fixedClock('2026-12-23', 0.5));
  it('chartPoints is the current period alone, with zero figures and its projection', () => {
    for (const type of ['D', 'W', '2W', 'M', '3M', 'Y'] as const) {
      const pts = chartPoints(ix, type, m, 12);
      expect(pts).toHaveLength(1);
      expect(pts[0]?.period).toEqual(periodContaining(type, m.today));
      expect(pts[0]?.figures.spending).toBe(0);
      expect(pts[0]?.projection?.spending).toBe(0);
    }
  });
  it('historySummaries is empty until the first period with data is reached', () => {
    const q = { grouping: 'date', view: 'all', search: '' } as const;
    expect(historySummaries(ix, 'M', q, d('2026-12-23'))).toEqual([]);
    expect(historySummaries(ix, 'M', q, d('2027-03-01')).map((s) => s.period.key)).toEqual(['M:2027-03-01']);
  });
});

describe('R10 rescaleAmount, reorderTags and text normalisation', () => {
  it('rescaleAmount with an unchanged frequency returns the amount untouched (no rounding)', () => {
    for (const f of ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'] as const) {
      expect(rescaleAmount(4158, f, f)).toBe(4158);
      expect(rescaleAmount(1, f, f)).toBe(1);
    }
    expect(rescaleAmount(4158, 'monthly', 'quarterly')).toBe(12500); // a real change still rounds to the rupee
  });
  it('reorderTags ignores soft-deleted tags: they are never renumbered or returned', () => {
    const tags = [
      mkTag('a', 'A', 'expense', 0),
      mkTag('gone', 'Gone', 'expense', 1, { deletedAt: 9, updatedAt: 9 }),
      mkTag('b', 'B', 'expense', 2),
      mkTag('arch', 'Arch', 'expense', 3, { archivedAt: 2 }),
    ];
    const out = reorderTags(tags, 'expense', ['b', 'gone', 'a', 'unknown', 'b'], 100);
    expect(out.map((t) => [t.id, t.order]).sort()).toEqual([['a', 1], ['arch', 2], ['b', 0]]);
  });
  it('tag names are trimmed and whitespace-collapsed everywhere; memos are trimmed only', () => {
    const t = newTag({ name: '  Eating \t  out ', kind: 'expense' }, [], 1, () => 'id');
    expect(t.name).toBe('Eating out');
    expect(editTag(t, { name: ' Dining   out' }, 2).name).toBe('Dining out');
    const e = mkEntry('e', 'expense', 'id', 100, '2026-12-01');
    expect(editEntry(e, { memo: '  two  spaces ' }, 5).memo).toBe('two  spaces');
    const r = parseBackup(JSON.stringify({
      app: 'lekka', schemaVersion: 1, exportedAt: 1, deviceId: 'dev',
      tags: [{ id: 't', name: ' Eating   out ', kind: 'expense', order: 0, updatedAt: 0 }],
      entries: [{ id: 'e', kind: 'expense', tagId: 't', amountMinor: 1, date: '2026-12-01', createdAt: 0, updatedAt: 0, memo: ' two  spaces ' }],
      series: [],
      settings: { currencySymbol: '₹', theme: 'system', submitOnTag: true, historyGrouping: 'date', historyView: 'all', lastBackupAt: null, deviceId: 'dev' },
    }));
    expect(r.ok && r.value.tags[0]?.name).toBe('Eating out');
    expect(r.ok && r.value.entries[0]?.memo).toBe('two  spaces');
  });
});

describe('R3 patches can remove optional fields without a cast', () => {
  it('editEntry / editSeries accept an explicit undefined', () => {
    const e = mkEntry('e', 'income', 't', 100, '2026-12-01', { memo: 'm', savingsPct: 20 });
    const out = editEntry(e, { memo: undefined, savingsPct: undefined }, 5000);
    expect('memo' in out || 'savingsPct' in out).toBe(false);
    const s = mkSeries('s', 'expense', 't', 100, 'monthly', '2026-01-01', { endDate: '2026-06-30' });
    expect('endDate' in editSeries(s, { endDate: undefined }, 9)).toBe(false);
    // undefined for a required field is ignored, never applied
    expect(editEntry(e, { amountMinor: undefined, tagId: undefined }, 5000)).toMatchObject({ amountMinor: 100, tagId: 't' });
  });
});
