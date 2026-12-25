// Independent spec tests for backup.ts (docs/core-api.md §13.3, §16.7; BRIEF §10).
import { describe, expect, it } from 'vitest';
import {
  BACKUP_SCHEMA_VERSION, backupFileName, parseBackup, replaceFromBackup, serializeBackup,
} from './backup';
import type { BackupError, BackupFileV1 } from './backup';
import { canonicalJson } from './index';
import { defaultSettings } from './types';
import type { Settings } from './types';
import { d, fixtureA, mkDataset, mkEntry, mkSeries, mkTag } from './__spec__/fixtures';

type J = { [k: string]: unknown };
const DROP = Symbol('drop');

/** A valid backup object, built by hand (not via serializeBackup). */
function validObj(): J {
  return {
    app: 'lekka',
    schemaVersion: 1,
    exportedAt: 1798020000000,
    deviceId: 'dev-1',
    tags: [
      { id: 't1', kind: 'expense', name: 'Food', emoji: '\u{1F354}', order: 0, updatedAt: 0 },
      { id: 't2', kind: 'income', name: 'Salary', order: 0, updatedAt: 5 },
    ],
    entries: [
      { id: 'e1', kind: 'expense', tagId: 't1', amountMinor: 28000, date: '2026-12-23', createdAt: 1798019000000, memo: 'Lunch', updatedAt: 1798019000000 },
    ],
    series: [
      { id: 's1', kind: 'income', tagId: 't2', amountMinor: 6000000, frequency: 'monthly', startDate: '2026-10-01', savingsPct: 20, updatedAt: 1798019500000 },
    ],
    settings: {
      currencySymbol: '\u20B9', theme: 'system', submitOnTag: true, historyGrouping: 'date', historyView: 'all',
      lastBackupAt: null, deviceId: 'dev-1',
    },
  };
}

function change(obj: J, path: readonly (string | number)[], value: unknown): J {
  let cur: J = obj;
  for (const seg of path.slice(0, -1)) cur = cur[String(seg)] as J;
  const last = String(path[path.length - 1]);
  if (value === DROP) delete cur[last];
  else cur[last] = value;
  return obj;
}
const textWith = (...changes: [readonly (string | number)[], unknown][]): string => {
  const o = validObj();
  for (const [p, v] of changes) change(o, p, v);
  return JSON.stringify(o);
};
function errorsOf(text: string): readonly BackupError[] {
  const r = parseBackup(text);
  expect(r.ok).toBe(false);
  return r.ok ? [] : r.errors;
}
function expectError(text: string, code: BackupError['code'], path?: string): void {
  const errs = errorsOf(text);
  const hit = errs.find((e) => e.code === code && (path === undefined || e.path === path));
  expect(hit, `expected ${code}${path !== undefined ? ` at ${path}` : ''}; got ${JSON.stringify(errs)}`).toBeDefined();
  expect(typeof hit?.message).toBe('string');
}
function parsedOk(text: string): BackupFileV1 {
  const r = parseBackup(text);
  if (!r.ok) throw new Error(`unexpected errors ${JSON.stringify(r.errors)}`);
  return r.value;
}

describe('names and constants', () => {
  it('backupFileName and schema version', () => {
    expect(backupFileName(d('2026-12-23'))).toBe('lekka-backup-2026-12-23.json');
    expect(BACKUP_SCHEMA_VERSION).toBe(1);
  });
});

describe('parseBackup: a valid file', () => {
  it('parses the hand-built example', () => {
    const v = parsedOk(JSON.stringify(validObj()));
    expect(v.app).toBe('lekka');
    expect(v.schemaVersion).toBe(1);
    expect(v.exportedAt).toBe(1798020000000);
    expect(v.deviceId).toBe('dev-1');
    expect(v.tags).toHaveLength(2);
    expect(v.entries[0]).toEqual((validObj().entries as J[])[0]);
    expect(v.series[0]?.savingsPct).toBe(20);
    expect(v.settings).toEqual(validObj().settings);
  });
  it('accepts pretty-printed JSON and a top-level extra key (dropped)', () => {
    const o = validObj();
    o.extra = 1;
    const v = parsedOk(JSON.stringify(o, null, 2));
    expect('extra' in v).toBe(false);
  });
  it('never throws on garbage', () => {
    for (const t of ['', '{', 'null', '[]', '0', '"x"', '{"app":"lekka"}', '\u0000', 'x'.repeat(10000)]) {
      expect(() => parseBackup(t)).not.toThrow();
      expect(parseBackup(t).ok).toBe(false);
    }
  });
});

describe('parseBackup: one test per validation rule (§13.3)', () => {
  it.each(['nope', '', '{', '[]', 'null', '42', '"a string"', 'true'])('notJson: %j', (t) => {
    expectError(t, 'notJson', '');
  });
  it('notLekka', () => {
    expectError(textWith([['app'], 'nudget']), 'notLekka');
  });
  it('newerVersion', () => {
    expectError(textWith([['schemaVersion'], 2]), 'newerVersion');
    expectError(textWith([['schemaVersion'], 17]), 'newerVersion');
  });
  it.each<[string, unknown]>([['missing', DROP], ['1.5', 1.5], ['0', 0], ['-1', -1], ['string "1"', '1'], ['null', null]])(
    'badVersion: %s', (_l, v) => {
      expectError(textWith([['schemaVersion'], v]), 'badVersion');
    });
  it.each<[string, (string | number)[], string]>([
    ['entry amountMinor', ['entries', 0, 'amountMinor'], 'entries/0/amountMinor'],
    ['entry date', ['entries', 0, 'date'], 'entries/0/date'],
    ['entry createdAt', ['entries', 0, 'createdAt'], 'entries/0/createdAt'],
    ['entry id', ['entries', 0, 'id'], 'entries/0/id'],
    ['series frequency', ['series', 0, 'frequency'], 'series/0/frequency'],
    ['series startDate', ['series', 0, 'startDate'], 'series/0/startDate'],
    ['tag name', ['tags', 0, 'name'], 'tags/0/name'],
    ['tag order', ['tags', 1, 'order'], 'tags/1/order'],
    ['tag updatedAt', ['tags', 0, 'updatedAt'], 'tags/0/updatedAt'],
    ['settings', ['settings'], 'settings'],
    ['settings.theme', ['settings', 'theme'], 'settings/theme'],
    ['settings.deviceId', ['settings', 'deviceId'], 'settings/deviceId'],
    ['series collection', ['series'], 'series'],
    ['exportedAt', ['exportedAt'], 'exportedAt'],
    ['deviceId', ['deviceId'], 'deviceId'],
  ])('missingField: %s', (_l, p, path) => {
    expectError(textWith([p, DROP]), 'missingField', path);
  });
  it.each<[string, (string | number)[], unknown, string]>([
    ['amountMinor as string', ['entries', 0, 'amountMinor'], '28000', 'entries/0/amountMinor'],
    ['entries as object', ['entries'], {}, 'entries'],
    ['tags as string', ['tags'], 'none', 'tags'],
    ['settings as array', ['settings'], [], 'settings'],
    ['memo as number', ['entries', 0, 'memo'], 5, 'entries/0/memo'],
    ['submitOnTag as string', ['settings', 'submitOnTag'], 'yes', 'settings/submitOnTag'],
    ['lastBackupAt as string', ['settings', 'lastBackupAt'], 'yesterday', 'settings/lastBackupAt'],
    ['tag name as number', ['tags', 0, 'name'], 12, 'tags/0/name'],
    ['an entry as a string', ['entries', 0], 'e1', 'entries/0'],
    ['date as number', ['entries', 0, 'date'], 20261223, 'entries/0/date'],
  ])('badType: %s', (_l, p, v, path) => {
    expectError(textWith([p, v]), 'badType', path);
  });
  it.each<[string, (string | number)[], unknown]>([
    ['empty id', ['entries', 0, 'id'], ''],
    ['101-char id', ['tags', 1, 'id'], 'x'.repeat(101)],
    ['empty tagId', ['series', 0, 'tagId'], ''],
    ['empty deviceId', ['deviceId'], ''],
    ['empty settings.deviceId', ['settings', 'deviceId'], ''],
    ['kind', ['entries', 0, 'kind'], 'expenses'],
    ['tag kind', ['tags', 0, 'kind'], 'Expense'],
    ['frequency', ['series', 0, 'frequency'], 'fortnightly'],
    ['theme', ['settings', 'theme'], 'blue'],
    ['historyGrouping', ['settings', 'historyGrouping'], 'month'],
    ['historyView', ['settings', 'historyView'], 'some'],
    ['amountMinor 0', ['entries', 0, 'amountMinor'], 0],
    ['amountMinor negative', ['entries', 0, 'amountMinor'], -5],
    ['amountMinor fractional', ['series', 0, 'amountMinor'], 1.5],
    ['amountMinor unsafe', ['entries', 0, 'amountMinor'], 2 ** 53],
    ['date not real', ['entries', 0, 'date'], '2026-02-29'],
    ['startDate unpadded', ['series', 0, 'startDate'], '2026-1-1'],
    ['endDate garbage', ['series', 0, 'endDate'], 'soon'],
    ['updatedAt negative', ['entries', 0, 'updatedAt'], -1],
    ['createdAt fractional', ['entries', 0, 'createdAt'], 1.5],
    ['deletedAt negative', ['entries', 0, 'deletedAt'], -1],
    ['archivedAt fractional', ['tags', 0, 'archivedAt'], 1.2],
    ['exportedAt negative', ['exportedAt'], -1],
    ['savingsPct 101', ['series', 0, 'savingsPct'], 101],
    ['savingsPct fractional', ['series', 0, 'savingsPct'], 12.5],
    ['savingsPct negative', ['series', 0, 'savingsPct'], -1],
    ['order fractional', ['tags', 0, 'order'], 1.5],
    ['tag name blank', ['tags', 0, 'name'], '   '],
  ])('badValue: %s', (_l, p, v) => {
    const path = p.join('/');
    expectError(textWith([p, v]), 'badValue', path);
  });
  it('duplicateId within one collection', () => {
    const o = validObj();
    (o.entries as J[]).push({ ...(o.entries as J[])[0] });
    expect(errorsOf(JSON.stringify(o)).some((e) => e.code === 'duplicateId' && e.path.startsWith('entries'))).toBe(true);
    const o2 = validObj();
    (o2.tags as J[]).push({ ...(o2.tags as J[])[0], kind: 'income' });
    expect(errorsOf(JSON.stringify(o2)).some((e) => e.code === 'duplicateId' && e.path.startsWith('tags'))).toBe(true);
  });
  it('the same id in different collections is fine', () => {
    const o = validObj();
    change(o, ['series', 0, 'id'], 'e1');
    expect(parseBackup(JSON.stringify(o)).ok).toBe(true);
  });
  it('danglingTag', () => {
    expectError(textWith([['entries', 0, 'tagId'], 'nope']), 'danglingTag');
    expectError(textWith([['series', 0, 'tagId'], 'nope']), 'danglingTag');
    // pointing at a soft-deleted tag is fine
    const o = validObj();
    change(o, ['tags', 0, 'deletedAt'], 7);
    expect(parseBackup(JSON.stringify(o)).ok).toBe(true);
  });
  it('a file with two problems reports both', () => {
    const errs = errorsOf(textWith([['entries', 0, 'amountMinor'], 0], [['settings', 'theme'], 'blue']));
    expect(errs.some((e) => e.code === 'badValue' && e.path === 'entries/0/amountMinor')).toBe(true);
    expect(errs.some((e) => e.code === 'badValue' && e.path === 'settings/theme')).toBe(true);
  });
  it('reports up to the first 50 problems', () => {
    const o = validObj();
    o.entries = Array.from({ length: 60 }, (_, i) => ({
      id: `e${i}`, kind: 'expense', tagId: 't1', amountMinor: 0, date: '2026-12-23', createdAt: 1, updatedAt: 1,
    }));
    expect(errorsOf(JSON.stringify(o))).toHaveLength(50);
  });
});

describe('parseBackup: lenient normalisation (§13.3)', () => {
  it('null or empty optional fields are treated as absent', () => {
    const v = parsedOk(textWith(
      [['entries', 0, 'memo'], null],
      [['tags', 0, 'emoji'], ''],
      [['tags', 0, 'archivedAt'], null],
      [['series', 0, 'endDate'], null],
      [['series', 0, 'memo'], ''],
      [['entries', 0, 'deletedAt'], null],
    ));
    expect('memo' in (v.entries[0] ?? {})).toBe(false);
    expect('deletedAt' in (v.entries[0] ?? {})).toBe(false);
    expect('emoji' in (v.tags[0] ?? {})).toBe(false);
    expect('archivedAt' in (v.tags[0] ?? {})).toBe(false);
    expect('endDate' in (v.series[0] ?? {})).toBe(false);
    expect('memo' in (v.series[0] ?? {})).toBe(false);
  });
  it('savingsPct on an expense and savingsPct 0 are dropped', () => {
    const v = parsedOk(textWith([['entries', 0, 'savingsPct'], 30], [['series', 0, 'savingsPct'], 0]));
    expect('savingsPct' in (v.entries[0] ?? {})).toBe(false);
    expect('savingsPct' in (v.series[0] ?? {})).toBe(false);
    const w = parsedOk(textWith([['series', 0, 'savingsPct'], null]));
    expect('savingsPct' in (w.series[0] ?? {})).toBe(false);
  });
  it('memos and names are trimmed; a blank memo becomes absent', () => {
    const v = parsedOk(textWith([['entries', 0, 'memo'], '  Lunch \n'], [['tags', 0, 'name'], ' Food  ']));
    expect(v.entries[0]?.memo).toBe('Lunch');
    expect(v.tags[0]?.name).toBe('Food');
    const w = parsedOk(textWith([['entries', 0, 'memo'], '   ']));
    expect('memo' in (w.entries[0] ?? {})).toBe(false);
  });
  it('endDate < startDate and a kind that differs from the tag\'s are accepted', () => {
    const v = parsedOk(textWith([['series', 0, 'endDate'], '2026-09-01'], [['entries', 0, 'kind'], 'income']));
    expect(v.series[0]?.endDate).toBe('2026-09-01');
    expect(v.entries[0]?.kind).toBe('income');
  });
  it('unknown keys on records and settings are dropped', () => {
    const v = parsedOk(textWith([['entries', 0, 'colour'], 'red'], [['tags', 1, 'x'], 1], [['settings', 'beta'], true]));
    expect(Object.keys(v.entries[0] ?? {}).sort()).toEqual(['amountMinor', 'createdAt', 'date', 'id', 'kind', 'memo', 'tagId', 'updatedAt']);
    expect(Object.keys(v.tags[1] ?? {}).sort()).toEqual(['id', 'kind', 'name', 'order', 'updatedAt']);
    expect('beta' in v.settings).toBe(false);
  });
  it('a negative order is a valid safe integer', () => {
    expect(parsedOk(textWith([['tags', 0, 'order'], -3])).tags[0]?.order).toBe(-3);
  });
});

describe('serializeBackup', () => {
  const settings: Settings = { ...defaultSettings('dev-9'), theme: 'dark', lastBackupAt: 5 };
  const ds = (() => {
    const a = fixtureA();
    return mkDataset(
      [...a.tags, mkTag('dead', 'Dead', 'expense', 9, { deletedAt: 4, updatedAt: 4 }), mkTag('arch', 'Arch', 'expense', 8, { archivedAt: 3 })],
      a.entries,
      [...a.series, mkSeries('S0', 'expense', 'food', 5, 'daily', '2026-01-01', { deletedAt: 9, updatedAt: 9 })],
    );
  })();

  it('carries the colour theme; a backup without one, or with one from a later version, still restores', () => {
    const v = parsedOk(serializeBackup(ds, { ...settings, palette: 'kgf' }, 1));
    expect(v.settings.palette).toBe('kgf');
    expect(serializeBackup(ds, settings, 1)).not.toContain('palette');
    expect('palette' in parsedOk(serializeBackup(ds, settings, 1)).settings).toBe(false);
    for (const later of ['neon', 7, null]) {
      expect('palette' in parsedOk(textWith([['settings', 'palette'], later])).settings).toBe(false);
    }
  });

  it('round-trips through parseBackup, including soft-deleted records', () => {
    const text = serializeBackup(ds, settings, 1798020000000);
    const v = parsedOk(text);
    const sortIds = <T extends { id: string }>(xs: readonly T[]) => [...xs].sort((x, y) => (x.id < y.id ? -1 : 1));
    expect(v.tags).toEqual(sortIds(ds.tags));
    expect(v.entries).toEqual(sortIds(ds.entries));
    expect(v.series).toEqual(sortIds(ds.series));
    expect(v.settings).toEqual(settings);
    expect(v.exportedAt).toBe(1798020000000);
    expect(v.deviceId).toBe('dev-9');
    expect(v.entries.find((e) => e.id === 'E8')?.deletedAt).toBeDefined();
    // serialising the parsed data again gives identical text
    expect(serializeBackup(mkDataset(v.tags, v.entries, v.series), v.settings, v.exportedAt)).toBe(text);
  });

  it('is compact, ordered and canonical', () => {
    const text = serializeBackup(ds, settings, 123);
    expect(text.startsWith('{"app":"lekka","schemaVersion":1,"exportedAt":123,"deviceId":"dev-9","tags":[')).toBe(true);
    const o = JSON.parse(text) as J;
    expect(Object.keys(o)).toEqual(['app', 'schemaVersion', 'exportedAt', 'deviceId', 'tags', 'entries', 'series', 'settings']);
    expect(JSON.stringify(o)).toBe(text); // no whitespace anywhere
    for (const k of ['tags', 'entries', 'series'] as const) {
      const arr = o[k] as J[];
      const ids = arr.map((r) => r.id as string);
      expect(ids).toEqual([...ids].sort());
      for (const r of arr) expect(JSON.stringify(r)).toBe(canonicalJson(r as unknown as Parameters<typeof canonicalJson>[0]));
    }
  });

  it('is deterministic regardless of input order', () => {
    const rev = mkDataset([...ds.tags].reverse(), [...ds.entries].reverse(), [...ds.series].reverse());
    expect(serializeBackup(rev, settings, 77)).toBe(serializeBackup(ds, settings, 77));
  });

  it('keeps non-ASCII text intact', () => {
    const e = mkEntry('u', 'expense', 'food', 1, '2026-12-01', { memo: 'Chai \u2615 & "quotes", \u20B9' });
    const text = serializeBackup(mkDataset(fixtureA().tags, [e]), settings, 1);
    expect(parsedOk(text).entries[0]?.memo).toBe('Chai \u2615 & "quotes", \u20B9');
  });
});

describe('replaceFromBackup', () => {
  it('takes the backup\'s data and settings, except deviceId and lastBackupAt', () => {
    const backup = parsedOk(JSON.stringify(validObj()));
    const local: Settings = { ...defaultSettings('this-device'), theme: 'light', currencySymbol: '$', lastBackupAt: 1 };
    const r = replaceFromBackup(backup, local);
    expect(r.dataset.tags).toEqual(backup.tags);
    expect(r.dataset.entries).toEqual(backup.entries);
    expect(r.dataset.series).toEqual(backup.series);
    expect(r.settings).toEqual({ ...backup.settings, deviceId: 'this-device', lastBackupAt: 1798020000000 });
  });
});
