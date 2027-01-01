// Database layout and the migration harness (BRIEF §8: "Any schema migration
// takes a snapshot first, is covered by tests against old-format fixtures,
// and must be reversible").
import { openDatabase, readAll, type UpgradeContext } from './idb';

/** Distinct name: every GitHub Pages project of the account shares the origin. */
export const DB_NAME = 'lekka-db';
/** Current schema. Version 1 is the base layout below; later versions add migrations. */
export const DB_VERSION = 1;

export const S = {
  tags: 'tags',
  entries: 'entries',
  series: 'series',
  settings: 'settings',
  snapshots: 'snapshots',
  meta: 'meta',
} as const;

/** Stores carried through a migration. Snapshots are never rewritten by one. */
export const DATA_STORES: readonly string[] = [S.tags, S.entries, S.series, S.settings, S.meta];

/** Key of the one settings record (the settings store uses out-of-line keys). */
export const SETTINGS_KEY = 'settings';

/** Every record of the data stores, as [key, value] pairs, keyed by store name. */
export type Dump = Readonly<Record<string, readonly (readonly [IDBValidKey, unknown])[]>>;

export interface Migration {
  /** Migrates from `to - 1` to `to`. */
  readonly to: number;
  /** Structural changes (create or delete stores and indexes). Runs in the upgrade transaction. */
  readonly schema?: (db: IDBDatabase, tx: IDBTransaction) => void;
  /** Rewrites the data. Pure. */
  readonly up: (d: Dump) => Dump;
  /** The exact inverse of `up` on any data `up` produced (tests assert down(up(x)) = x). */
  readonly down: (d: Dump) => Dump;
}

/**
 * Real migrations, in order. Empty while the schema is at version 1.
 *
 * Adding one (BRIEF §8) means, in the same change: bump DB_VERSION, give the
 * migration an exact `down`, and add to schema.test.ts a fixture of the old
 * format with tests that the real migration carries it forward, that
 * down(up(x)) = x, and that the pre-migration snapshot restores. The harness
 * itself is tested today with a stand-in v1 → v2 migration.
 */
export const MIGRATIONS: readonly Migration[] = [];

export type SnapshotKind = 'daily' | 'op';
export type SnapshotReason = 'daily' | 'pre-import' | 'pre-restore' | 'pre-migration' | 'pre-delete-all' | 'pre-remove-locations';

export interface SnapshotRecord {
  readonly id: string;
  readonly kind: SnapshotKind;
  readonly reason: SnapshotReason;
  readonly createdAt: number;
  /** For daily snapshots: the local date they belong to. */
  readonly day?: string;
  /** Schema version of `data` (matters only for 'dump' snapshots). */
  readonly schemaVersion: number;
  /**
   * 'gzip': a backup-format file (core schema v1), gzip-compressed.
   * 'json': the same file, uncompressed (fallback where CompressionStream is missing).
   * 'dump': a JSON `Dump` of the raw stores at `schemaVersion` (pre-migration).
   */
  readonly format: 'gzip' | 'json' | 'dump';
  readonly data: ArrayBuffer | string;
  readonly counts: { readonly tags: number; readonly entries: number; readonly series: number };
}

/** Zero-padded so that op snapshot ids sort by time. */
export function opSnapshotId(createdAt: number, reason: SnapshotReason): string {
  return `op-${String(createdAt).padStart(15, '0')}-${reason}`;
}

function createBaseSchema(db: IDBDatabase): void {
  db.createObjectStore(S.tags, { keyPath: 'id' });
  db.createObjectStore(S.entries, { keyPath: 'id' });
  db.createObjectStore(S.series, { keyPath: 'id' });
  db.createObjectStore(S.settings);
  db.createObjectStore(S.meta);
  db.createObjectStore(S.snapshots, { keyPath: 'id' }).createIndex('kind', 'kind');
}

function countOf(d: Dump, store: string): number {
  return d[store]?.length ?? 0;
}

/** Runs migrations `oldVersion+1 … newVersion` over a dump. Exported for snapshot restore and tests. */
export function migrateDump(d: Dump, from: number, to: number, migrations: readonly Migration[]): Dump {
  let out = d;
  for (const m of migrations) if (m.to > from && m.to <= to) out = m.up(out);
  return out;
}

/** The inverse: `to` back down to `from`. */
export function revertDump(d: Dump, from: number, to: number, migrations: readonly Migration[]): Dump {
  let out = d;
  for (const m of [...migrations].reverse()) if (m.to > to && m.to <= from) out = m.down(out);
  return out;
}

function checkMigrations(migrations: readonly Migration[], version: number): void {
  migrations.forEach((m, i) => {
    if (m.to !== i + 2) throw new RangeError(`Migration ${i} goes to v${m.to}; expected v${i + 2}`);
  });
  if (migrations.length + 1 < version) throw new RangeError(`No migration reaches v${version}`);
}

function runUpgrade(ctx: UpgradeContext, migrations: readonly Migration[], now: () => number): void {
  const { db, tx, oldVersion, newVersion } = ctx;
  const steps = migrations.filter((m) => m.to > Math.max(oldVersion, 1) && m.to <= newVersion);
  if (oldVersion === 0) {
    createBaseSchema(db);
    for (const m of steps) m.schema?.(db, tx);
    return;
  }
  // Read every data store, then snapshot, then migrate, all in this one
  // transaction: if anything fails, the database keeps its old version and data.
  const stores = DATA_STORES.filter((s) => db.objectStoreNames.contains(s));
  const dump: Record<string, (readonly [IDBValidKey, unknown])[]> = {};
  const readNext = (i: number): void => {
    const name = stores[i];
    if (name === undefined) {
      try {
        afterRead();
      } catch {
        // Abort: the open request fails and the old database is untouched.
        tx.abort();
      }
      return;
    }
    readAll(tx, name, (rows) => {
      dump[name] = rows;
      readNext(i + 1);
    });
  };
  const afterRead = (): void => {
    const createdAt = now();
    const snap: SnapshotRecord = {
      id: opSnapshotId(createdAt, 'pre-migration'),
      kind: 'op',
      reason: 'pre-migration',
      createdAt,
      schemaVersion: oldVersion,
      format: 'dump',
      data: JSON.stringify(dump),
      counts: { tags: countOf(dump, S.tags), entries: countOf(dump, S.entries), series: countOf(dump, S.series) },
    };
    tx.objectStore(S.snapshots).put(snap);
    let migrated: Dump = dump;
    for (const m of steps) {
      m.schema?.(db, tx);
      migrated = m.up(migrated);
    }
    for (const [name, rows] of Object.entries(migrated)) {
      if (!db.objectStoreNames.contains(name)) continue;
      const os = tx.objectStore(name);
      os.clear();
      const inline = os.keyPath !== null;
      for (const [key, value] of rows) {
        if (inline) os.put(value);
        else os.put(value, key);
      }
    }
  };
  readNext(0);
}

export interface OpenOptions {
  readonly factory?: IDBFactory;
  readonly name?: string;
  readonly version?: number;
  readonly migrations?: readonly Migration[];
  readonly now?: () => number;
}

export function openLekkaDb(opts: OpenOptions = {}): Promise<IDBDatabase> {
  const version = opts.version ?? DB_VERSION;
  const migrations = opts.migrations ?? MIGRATIONS;
  checkMigrations(migrations, version);
  const now = opts.now ?? (() => Date.now());
  return openDatabase(opts.factory ?? indexedDB, opts.name ?? DB_NAME, version, (ctx) =>
    runUpgrade(ctx, migrations, now),
  );
}
