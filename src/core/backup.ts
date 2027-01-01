// Backup schema v1: serialise, parse, validate, replace (docs/core-api.md §13.3).
import { isLocalDate } from './dates';
import { canonicalJson } from './merge';
import { makePlace } from './ops';
import { normalizeTagName } from './tags';
import type { Dataset, Entry, EpochMs, LocalDate, Place, Result, Series, Settings, Tag } from './types';
import { FREQUENCIES, PALETTES } from './types';

export const BACKUP_SCHEMA_VERSION = 1;

export interface BackupFileV1 {
  readonly app: 'lekka';
  readonly schemaVersion: 1;
  readonly exportedAt: EpochMs;
  readonly deviceId: string;
  readonly tags: readonly Tag[];
  readonly entries: readonly Entry[];
  readonly series: readonly Series[];
  readonly settings: Settings;
}

export interface BackupError {
  readonly code:
    | 'notJson'
    | 'notLekka'
    | 'newerVersion'
    | 'badVersion'
    | 'missingField'
    | 'badType'
    | 'badValue'
    | 'duplicateId'
    | 'danglingTag';
  readonly path: string;
  readonly message: string;
}

export function backupFileName(today: LocalDate): string {
  return `lekka-backup-${today}.json`;
}

function sortedById<T extends { readonly id: string }>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function settingsJson(s: Settings): string {
  return JSON.stringify({
    currencySymbol: s.currencySymbol,
    theme: s.theme,
    palette: s.palette, // left out when absent
    submitOnTag: s.submitOnTag,
    saveLocation: s.saveLocation, // left out when absent
    historyGrouping: s.historyGrouping,
    historyView: s.historyView,
    lastBackupAt: s.lastBackupAt,
    deviceId: s.deviceId,
  });
}

/** Compact, deterministic JSON of a backup. */
export function serializeBackup(ds: Dataset, settings: Settings, exportedAt: EpochMs): string {
  const list = (records: readonly (Tag | Entry | Series)[]): string =>
    `[${sortedById(records).map(canonicalJson).join(',')}]`;
  return (
    `{"app":"lekka","schemaVersion":1,"exportedAt":${JSON.stringify(exportedAt)}` +
    `,"deviceId":${JSON.stringify(settings.deviceId)}` +
    `,"tags":${list(ds.tags)},"entries":${list(ds.entries)},"series":${list(ds.series)}` +
    `,"settings":${settingsJson(settings)}}`
  );
}

// ---------------------------------------------------------------------------
// Validation

const MAX_ERRORS = 50;
const KINDS = ['expense', 'income'] as const;
const THEMES = ['system', 'light', 'dark'] as const;
const GROUPINGS = ['date', 'tag'] as const;
const VIEWS = ['all', 'nonRecurring', 'recurring'] as const;

type Json = Record<string, unknown>;

function isObject(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

class Errors {
  readonly list: BackupError[] = [];
  add(code: BackupError['code'], path: string, message: string): void {
    if (this.list.length < MAX_ERRORS) this.list.push({ code, path, message });
  }
}

/** Reads fields of one JSON object, reporting problems under `base`. */
class Reader {
  constructor(
    private readonly obj: Json,
    private readonly base: string,
    private readonly errs: Errors,
  ) {}

  private path(key: string): string {
    return this.base === '' ? key : `${this.base}/${key}`;
  }

  /** Raw value; `undefined` when absent (required → missingField) or optional null/''. */
  private raw(key: string, required: boolean, type: 'string' | 'number' | 'boolean'): unknown {
    const has = Object.prototype.hasOwnProperty.call(this.obj, key);
    const v = has ? this.obj[key] : undefined;
    if (!required && (v === undefined || v === null || v === '')) return undefined;
    if (v === undefined) {
      this.errs.add('missingField', this.path(key), `Missing ${key}`);
      return undefined;
    }
    if (typeof v !== type) {
      this.errs.add('badType', this.path(key), `${key} must be a ${type}`);
      return undefined;
    }
    return v;
  }

  idString(key: string, required = true): string | undefined {
    const v = this.raw(key, required, 'string') as string | undefined;
    if (v === undefined) return undefined;
    if (v.length === 0 || v.length > 100) {
      this.errs.add('badValue', this.path(key), `${key} must be 1–100 characters`);
      return undefined;
    }
    return v;
  }

  text(key: string, required: boolean, nonEmpty: boolean): string | undefined {
    const v = this.raw(key, required, 'string') as string | undefined;
    if (v === undefined) return undefined;
    const t = v.trim();
    if (t === '') {
      if (nonEmpty) this.errs.add('badValue', this.path(key), `${key} must not be empty`);
      return undefined;
    }
    return t;
  }

  plainString(key: string): string | undefined {
    return this.raw(key, true, 'string') as string | undefined;
  }

  oneOf<T extends string>(key: string, allowed: readonly T[]): T | undefined {
    const v = this.raw(key, true, 'string') as string | undefined;
    if (v === undefined) return undefined;
    if (!(allowed as readonly string[]).includes(v)) {
      this.errs.add('badValue', this.path(key), `${key} must be one of ${allowed.join(', ')}`);
      return undefined;
    }
    return v as T;
  }

  int(key: string, required: boolean, min: number, max = Number.MAX_SAFE_INTEGER): number | undefined {
    const v = this.raw(key, required, 'number') as number | undefined;
    if (v === undefined) return undefined;
    if (!Number.isSafeInteger(v) || v < min || v > max) {
      this.errs.add('badValue', this.path(key), `${key} is out of range`);
      return undefined;
    }
    return v;
  }

  date(key: string, required: boolean): LocalDate | undefined {
    const v = this.raw(key, required, 'string') as string | undefined;
    if (v === undefined) return undefined;
    if (!isLocalDate(v)) {
      this.errs.add('badValue', this.path(key), `${key} must be a date YYYY-MM-DD`);
      return undefined;
    }
    return v;
  }

  bool(key: string): boolean | undefined {
    return this.raw(key, true, 'boolean') as boolean | undefined;
  }

  /** An extra: a place that is missing or damaged is left out and never stops a restore. */
  place(key: string): Place | undefined {
    const v = this.obj[key];
    return isObject(v) ? makePlace(v['lat'], v['lng'], v['acc']) : undefined;
  }

  /** Safe integer >= 0 or null (required key). */
  timestampOrNull(key: string): EpochMs | null | undefined {
    const has = Object.prototype.hasOwnProperty.call(this.obj, key);
    if (has && this.obj[key] === null) return null;
    return this.int(key, true, 0);
  }
}

type Draft = Record<string, unknown>;

/** Copies defined optional values into a draft. */
function put(d: Draft, key: string, v: unknown): void {
  if (v !== undefined) d[key] = v;
}

function readTag(r: Reader): Draft {
  const d: Draft = {};
  put(d, 'id', r.idString('id'));
  const name = r.text('name', true, true);
  put(d, 'name', name === undefined ? undefined : normalizeTagName(name));
  put(d, 'emoji', r.text('emoji', false, false));
  put(d, 'kind', r.oneOf('kind', KINDS));
  put(d, 'order', r.int('order', true, Number.MIN_SAFE_INTEGER));
  put(d, 'archivedAt', r.int('archivedAt', false, 0));
  put(d, 'updatedAt', r.int('updatedAt', true, 0));
  put(d, 'deletedAt', r.int('deletedAt', false, 0));
  return d;
}

function readMoneyRecord(r: Reader, d: Draft): void {
  put(d, 'id', r.idString('id'));
  const kind = r.oneOf('kind', KINDS);
  put(d, 'kind', kind);
  put(d, 'tagId', r.idString('tagId'));
  put(d, 'amountMinor', r.int('amountMinor', true, 1));
  put(d, 'memo', r.text('memo', false, false));
  // savingsPct on an expense is dropped without validation (lenient normalisation).
  const pct = kind === 'expense' ? undefined : r.int('savingsPct', false, 0, 100);
  if (pct !== 0) put(d, 'savingsPct', pct);
  put(d, 'updatedAt', r.int('updatedAt', true, 0));
  put(d, 'deletedAt', r.int('deletedAt', false, 0));
}

function readEntry(r: Reader): Draft {
  const d: Draft = {};
  readMoneyRecord(r, d);
  put(d, 'date', r.date('date', true));
  put(d, 'createdAt', r.int('createdAt', true, 0));
  put(d, 'place', r.place('place'));
  return d;
}

function readSeries(r: Reader): Draft {
  const d: Draft = {};
  readMoneyRecord(r, d);
  put(d, 'frequency', r.oneOf('frequency', FREQUENCIES));
  put(d, 'startDate', r.date('startDate', true));
  put(d, 'endDate', r.date('endDate', false));
  return d;
}

function readCollection(
  root: Json,
  key: 'tags' | 'entries' | 'series',
  errs: Errors,
  read: (r: Reader) => Draft,
): Draft[] {
  if (!Object.prototype.hasOwnProperty.call(root, key) || root[key] === undefined) {
    errs.add('missingField', key, `Missing ${key}`);
    return [];
  }
  const arr = root[key];
  if (!Array.isArray(arr)) {
    errs.add('badType', key, `${key} must be an array`);
    return [];
  }
  const out: Draft[] = [];
  const seen = new Set<string>();
  arr.forEach((item: unknown, i: number) => {
    const path = `${key}/${i}`;
    if (!isObject(item)) {
      errs.add('badType', path, 'Record must be an object');
      return;
    }
    const d = read(new Reader(item, path, errs));
    const id = d['id'];
    if (typeof id === 'string') {
      if (seen.has(id)) errs.add('duplicateId', `${path}/id`, `Duplicate id ${id}`);
      seen.add(id);
    }
    out.push(d);
  });
  return out;
}

/** Parses and fully validates a backup. Never throws. */
export function parseBackup(text: string): Result<BackupFileV1, BackupError> {
  const errs = new Errors();
  const fail = (): Result<BackupFileV1, BackupError> => ({ ok: false, errors: errs.list });

  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch {
    errs.add('notJson', '', 'The file is not valid JSON');
    return fail();
  }
  if (!isObject(root)) {
    errs.add('notJson', '', 'The file is not a JSON object');
    return fail();
  }
  if (root['app'] !== 'lekka') {
    errs.add('notLekka', 'app', 'Not a Lekka backup');
    return fail();
  }
  const v = root['schemaVersion'];
  if (typeof v === 'number' && Number.isInteger(v) && v > BACKUP_SCHEMA_VERSION) {
    errs.add('newerVersion', 'schemaVersion', 'This backup was made by a newer version of the app');
    return fail();
  }
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) {
    errs.add('badVersion', 'schemaVersion', 'Missing or invalid schema version');
    return fail();
  }

  const top = new Reader(root, '', errs);
  const exportedAt = top.int('exportedAt', true, 0);
  const deviceId = top.idString('deviceId');
  const tags = readCollection(root, 'tags', errs, readTag);
  const entries = readCollection(root, 'entries', errs, readEntry);
  const series = readCollection(root, 'series', errs, readSeries);

  let settings: Draft | undefined;
  const rawSettings = root['settings'];
  if (rawSettings === undefined) {
    errs.add('missingField', 'settings', 'Missing settings');
  } else if (!isObject(rawSettings)) {
    errs.add('badType', 'settings', 'settings must be an object');
  } else {
    const r = new Reader(rawSettings, 'settings', errs);
    settings = {};
    put(settings, 'currencySymbol', r.plainString('currencySymbol'));
    put(settings, 'theme', r.oneOf('theme', THEMES));
    // Only a look: a theme this version does not know must not stop a restore.
    const palette = rawSettings['palette'];
    put(settings, 'palette', PALETTES.find((p) => p === palette));
    put(settings, 'submitOnTag', r.bool('submitOnTag'));
    if (typeof rawSettings['saveLocation'] === 'boolean') put(settings, 'saveLocation', rawSettings['saveLocation']);
    put(settings, 'historyGrouping', r.oneOf('historyGrouping', GROUPINGS));
    put(settings, 'historyView', r.oneOf('historyView', VIEWS));
    put(settings, 'lastBackupAt', r.timestampOrNull('lastBackupAt'));
    put(settings, 'deviceId', r.idString('deviceId'));
  }

  const tagIds = new Set<string>();
  for (const t of tags) if (typeof t['id'] === 'string') tagIds.add(t['id']);
  const checkDangling = (list: Draft[], key: 'entries' | 'series'): void => {
    list.forEach((d, i) => {
      const tagId = d['tagId'];
      if (typeof tagId === 'string' && !tagIds.has(tagId)) {
        errs.add('danglingTag', `${key}/${i}/tagId`, `Unknown tag ${tagId}`);
      }
    });
  };
  checkDangling(entries, 'entries');
  checkDangling(series, 'series');

  if (errs.list.length > 0 || exportedAt === undefined || deviceId === undefined || settings === undefined) {
    return fail();
  }
  return {
    ok: true,
    value: {
      app: 'lekka',
      schemaVersion: 1,
      exportedAt,
      deviceId,
      tags: tags as unknown as Tag[],
      entries: entries as unknown as Entry[],
      series: series as unknown as Series[],
      settings: settings as unknown as Settings,
    },
  };
}

/** "Replace everything": the backup's dataset; settings from the backup except deviceId and lastBackupAt. */
export function replaceFromBackup(
  backup: BackupFileV1,
  localSettings: Settings,
): { dataset: Dataset; settings: Settings } {
  return {
    dataset: { tags: backup.tags, entries: backup.entries, series: backup.series },
    settings: { ...backup.settings, deviceId: localSettings.deviceId, lastBackupAt: backup.exportedAt },
  };
}
