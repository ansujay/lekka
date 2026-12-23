import { describe, expect, it } from 'vitest';
import { parseBackup, replaceFromBackup, serializeBackup, backupFileName } from './backup';
import type { BackupError } from './backup';
import { csvField, csvFileNames, tagsCsv, transactionsCsv } from './csv';
import { toLocalDate } from './dates';
import { buildIndex } from './index-data';
import { canonicalJson, mergeDatasets, pickRecord } from './merge';
import { entry, fixtureA, tag } from './test-support/fixtures';
import { seedTags } from './tags';
import { defaultSettings } from './types';
import type { Dataset, Entry } from './types';

const d = toLocalDate;
const e = (over: Partial<Entry>): Entry => entry('x', 'expense', 'food', 500, '2026-12-01', over);
const one = (en: Entry): Dataset => ({ tags: [], entries: [en], series: [] });

describe('merge §16.6', () => {
  it('table', () => {
    const m = (local: Entry | null, inc: Entry) =>
      mergeDatasets(local ? one(local) : one(e({ id: 'other' })), one(inc));
    let r = m(null, e({ deletedAt: 5 }));
    expect(r.counts.entries.added).toBe(1);
    r = m(e({ updatedAt: 100 }), e({ updatedAt: 200, amountMinor: 700 }));
    expect(r.counts.entries.updated).toBe(1);
    expect(r.dataset.entries[0]?.amountMinor).toBe(700);
    r = m(e({ updatedAt: 200 }), e({ updatedAt: 100, amountMinor: 1 }));
    expect(r.counts.entries.unchanged).toBe(1);
    expect(r.dataset.entries[0]?.amountMinor).toBe(500);
    expect(pickRecord(e({ updatedAt: 150 }), e({ updatedAt: 200, deletedAt: 200 })).deletedAt).toBe(200);
    expect(pickRecord(e({ updatedAt: 200, deletedAt: 200 }), e({ updatedAt: 250 })).deletedAt).toBeUndefined();
    expect(pickRecord(e({ updatedAt: 300 }), e({ updatedAt: 300, deletedAt: 1 })).deletedAt).toBe(1);
    expect(pickRecord(e({ updatedAt: 300, deletedAt: 1 }), e({ updatedAt: 300 })).deletedAt).toBe(1);
    expect(pickRecord(e({ updatedAt: 300, memo: 'a' }), e({ updatedAt: 300, memo: 'b' })).memo).toBe('b');
    expect(pickRecord(e({ updatedAt: 300, memo: 'b' }), e({ updatedAt: 300, memo: 'a' })).memo).toBe('b');
    r = mergeDatasets(one(e({})), one(e({})));
    expect(r.counts.entries).toEqual({ added: 0, updated: 0, unchanged: 1 });
  });

  it('seed tags merge to 20; renames win', () => {
    const a: Dataset = { tags: seedTags(), entries: [], series: [] };
    const renamed = seedTags().map((t) => (t.id === 'seed-expense-food' ? { ...t, name: 'Eating', updatedAt: 5000 } : t));
    const r = mergeDatasets(a, { tags: renamed, entries: [], series: [] });
    expect(r.dataset.tags).toHaveLength(20);
    expect(r.dataset.tags.find((t) => t.id === 'seed-expense-food')?.name).toBe('Eating');
  });

  it('canonicalJson sorts keys and omits undefined', () => {
    expect(canonicalJson({ ...tag('b', 'B', 'expense', 0), emoji: undefined } as never)).toBe(
      '{"id":"b","kind":"expense","name":"B","order":0,"updatedAt":1}',
    );
  });
});

describe('backup §16.7', () => {
  const settings = { ...defaultSettings('dev-1'), lastBackupAt: 5 };
  const ds = fixtureA();

  it('round trips deterministically', () => {
    const text = serializeBackup(ds, settings, 1798020000000);
    const r = parseBackup(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const sorted = <T extends { id: string }>(l: readonly T[]) => [...l].sort((a, b) => (a.id < b.id ? -1 : 1));
    expect(r.value.entries).toEqual(sorted(ds.entries));
    expect(r.value.series).toEqual(sorted(ds.series));
    expect(r.value.tags).toEqual(sorted(ds.tags));
    expect(r.value.settings).toEqual(settings);
    expect(serializeBackup(r.value, r.value.settings, r.value.exportedAt)).toBe(text);
    expect(replaceFromBackup(r.value, defaultSettings('dev-2')).settings).toMatchObject({
      deviceId: 'dev-2',
      lastBackupAt: 1798020000000,
    });
    expect(backupFileName(d('2026-12-23'))).toBe('lekka-backup-2026-12-23.json');
  });

  const base = (): Record<string, unknown> => JSON.parse(serializeBackup(ds, settings, 1)) as Record<string, unknown>;
  const errs = (o: unknown): BackupError[] => {
    const r = parseBackup(typeof o === 'string' ? o : JSON.stringify(o));
    return r.ok ? [] : [...r.errors];
  };
  const codes = (o: unknown) => errs(o).map((x) => `${x.code}@${x.path}`);
  const withEntry = (patch: Record<string, unknown>) => {
    const b = base();
    const list = b['entries'] as Record<string, unknown>[];
    list[0] = { ...list[0], ...patch };
    return b;
  };

  it('validation table', () => {
    expect(codes('nope')).toEqual(['notJson@']);
    expect(codes('[]')).toEqual(['notJson@']);
    expect(codes({ ...base(), app: 'x' })).toEqual(['notLekka@app']);
    expect(codes({ ...base(), schemaVersion: 2 })).toEqual(['newerVersion@schemaVersion']);
    expect(codes({ ...base(), schemaVersion: 0 })).toEqual(['badVersion@schemaVersion']);
    expect(codes({ ...base(), schemaVersion: '1' })).toEqual(['badVersion@schemaVersion']);
    const noTags = base();
    delete noTags['tags'];
    expect(codes(noTags)[0]).toBe('missingField@tags');
    expect(codes(withEntry({ amountMinor: '5' }))).toEqual(['badType@entries/0/amountMinor']);
    expect(codes(withEntry({ amountMinor: 0 }))).toEqual(['badValue@entries/0/amountMinor']);
    expect(codes(withEntry({ id: '' }))).toEqual(['badValue@entries/0/id']);
    expect(codes(withEntry({ kind: 'gift' }))).toEqual(['badValue@entries/0/kind']);
    expect(codes(withEntry({ date: '2026-02-30' }))).toEqual(['badValue@entries/0/date']);
    expect(codes(withEntry({ updatedAt: -1 }))).toEqual(['badValue@entries/0/updatedAt']);
    expect(codes(withEntry({ id: 'E2' }))).toEqual(['duplicateId@entries/1/id']);
    expect(codes(withEntry({ tagId: 'ghost' }))).toEqual(['danglingTag@entries/0/tagId']);
    expect(codes(withEntry({ amountMinor: 0, date: 'x' }))).toHaveLength(2);
  });

  it('normalises leniently', () => {
    const r = parseBackup(JSON.stringify(withEntry({ memo: '  hi ', savingsPct: 30, deletedAt: null, extra: 1 })));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.entries[0]).toEqual({ ...ds.entries[0], memo: 'hi' });
  });
});

describe('csv §16.7', () => {
  it('csvField', () => {
    expect(csvField('Lunch')).toBe('Lunch');
    expect(csvField('Flowers, card')).toBe('"Flowers, card"');
    expect(csvField('He said "hi"')).toBe('"He said ""hi"""');
    expect(csvField('a\nb')).toBe('"a\nb"');
    expect(csvField('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvField(' x')).toBe('" x"');
  });

  it('Fixture A transactions', () => {
    const lines = transactionsCsv(buildIndex(fixtureA()), d('2026-12-23')).split('\r\n');
    expect(lines[0]).toBe('date,kind,amount,tag,memo,repeating,frequency');
    expect(lines).toHaveLength(19); // header + 17 + trailing ''
    expect(lines[1]).toBe('2026-10-01,income,60000.00,Salary,,true,monthly');
    expect(lines[17]).toBe('2026-12-30,expense,1200.00,Fun,,false,');
    expect(lines.filter((l) => l.startsWith('2026-12-30'))).toHaveLength(1);
  });

  it('tags', () => {
    const lines = tagsCsv(buildIndex(fixtureA())).split('\r\n');
    expect(lines).toEqual(['name,emoji,kind,order,archived', 'Food,,expense,0,false', 'Home,,expense,1,false', 'Fun,,expense,2,false', 'Salary,,income,0,false', '']);
    expect(csvFileNames(d('2026-12-23'))).toEqual({
      transactions: 'lekka-transactions-2026-12-23.csv',
      tags: 'lekka-tags-2026-12-23.csv',
    });
  });
});
