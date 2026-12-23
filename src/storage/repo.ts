// Reads and writes of the app's records. Each user edit is one transaction
// with strict durability that resolves on `complete`. Bulk work is written
// relaxed, then sealed with one strict transaction.
import type { Dataset, Entry, Series, Settings, Tag } from '../core/types';
import { collect, transact, type Durability } from './idb';
import { S, SETTINGS_KEY } from './schema';

export interface Changes {
  readonly tags?: readonly Tag[];
  readonly entries?: readonly Entry[];
  readonly series?: readonly Series[];
}

/** Values in the meta store. */
export interface Meta {
  /** When the user first made a first-run choice (backup reminder baseline). */
  readonly firstRunAt?: number;
  /** Local date of the last daily snapshot. */
  readonly lastDailySnapshotDay?: string;
}
type MetaKey = keyof Meta;
const META_KEYS: readonly MetaKey[] = ['firstRunAt', 'lastDailySnapshotDay'];

export interface BootData {
  readonly settings: Settings | undefined;
  readonly tags: Tag[];
  readonly meta: Meta;
  /** No tags, entries or series at all: show the first-run choice. */
  readonly empty: boolean;
}

/** One small read for the entry screen: settings, tags, meta and two counts. */
export function loadBoot(db: IDBDatabase): Promise<BootData> {
  return transact(db, [S.settings, S.tags, S.meta, S.entries, S.series], 'readonly', (tx) => {
    const settings = collect(tx.objectStore(S.settings).get(SETTINGS_KEY));
    const tags = collect(tx.objectStore(S.tags).getAll());
    const metaVals = META_KEYS.map((k) => collect(tx.objectStore(S.meta).get(k)));
    const entries = collect(tx.objectStore(S.entries).count());
    const series = collect(tx.objectStore(S.series).count());
    return () => {
      const meta: Record<string, unknown> = {};
      META_KEYS.forEach((k, i) => {
        const v = metaVals[i]?.value;
        if (v !== undefined) meta[k] = v;
      });
      const t = (tags.value ?? []) as Tag[];
      return {
        settings: settings.value as Settings | undefined,
        tags: t,
        meta: meta as Meta,
        empty: t.length === 0 && (entries.value ?? 0) === 0 && (series.value ?? 0) === 0,
      };
    };
  });
}

/** Everything else: entries and series. */
export function loadRecords(db: IDBDatabase): Promise<{ entries: Entry[]; series: Series[] }> {
  return transact(db, [S.entries, S.series], 'readonly', (tx) => {
    const entries = collect(tx.objectStore(S.entries).getAll());
    const series = collect(tx.objectStore(S.series).getAll());
    return () => ({ entries: (entries.value ?? []) as Entry[], series: (series.value ?? []) as Series[] });
  });
}

export function loadDataset(db: IDBDatabase): Promise<Dataset> {
  return transact(db, [S.tags, S.entries, S.series], 'readonly', (tx) => {
    const tags = collect(tx.objectStore(S.tags).getAll());
    const entries = collect(tx.objectStore(S.entries).getAll());
    const series = collect(tx.objectStore(S.series).getAll());
    return () => ({
      tags: (tags.value ?? []) as Tag[],
      entries: (entries.value ?? []) as Entry[],
      series: (series.value ?? []) as Series[],
    });
  });
}

function storesOf(c: Changes, settings?: Settings): string[] {
  const out: string[] = [];
  if (c.tags?.length) out.push(S.tags);
  if (c.entries?.length) out.push(S.entries);
  if (c.series?.length) out.push(S.series);
  if (settings) out.push(S.settings);
  return out;
}

function putChanges(tx: IDBTransaction, c: Changes): void {
  if (c.tags?.length) {
    const os = tx.objectStore(S.tags);
    for (const r of c.tags) os.put(r);
  }
  if (c.entries?.length) {
    const os = tx.objectStore(S.entries);
    for (const r of c.entries) os.put(r);
  }
  if (c.series?.length) {
    const os = tx.objectStore(S.series);
    for (const r of c.series) os.put(r);
  }
}

/** A user edit: one transaction, strict durability, resolves once committed. */
export async function putRecords(db: IDBDatabase, c: Changes, durability: Durability = 'strict'): Promise<void> {
  const stores = storesOf(c);
  if (stores.length === 0) return;
  await transact(
    db,
    stores,
    'readwrite',
    (tx) => {
      putChanges(tx, c);
      return () => undefined;
    },
    durability,
  );
}

export async function putSettings(db: IDBDatabase, settings: Settings): Promise<void> {
  await transact(
    db,
    S.settings,
    'readwrite',
    (tx) => {
      tx.objectStore(S.settings).put(settings, SETTINGS_KEY);
      return () => undefined;
    },
    'strict',
  );
}

export async function putMeta(db: IDBDatabase, meta: Meta, durability: Durability = 'strict'): Promise<void> {
  await transact(
    db,
    S.meta,
    'readwrite',
    (tx) => {
      const os = tx.objectStore(S.meta);
      for (const k of META_KEYS) {
        const v = meta[k];
        if (v !== undefined) os.put(v, k);
      }
      return () => undefined;
    },
    durability,
  );
}

/** The strict transaction that seals preceding relaxed bulk writes. */
async function sealStrict(db: IDBDatabase, at: number): Promise<void> {
  await transact(
    db,
    S.meta,
    'readwrite',
    (tx) => {
      tx.objectStore(S.meta).put(at, 'lastBulkCommitAt');
      return () => undefined;
    },
    'strict',
  );
}

export interface BulkWrite {
  /** Clear tags, entries and series first ("Replace everything", "Delete all"). */
  readonly replace?: boolean;
  readonly changes?: Changes;
  readonly settings?: Settings;
  readonly meta?: Meta;
  /** Delete these meta keys (only with `replace`). */
  readonly clearMeta?: boolean;
}

/**
 * Bulk work (restore, seeding, delete-all): one relaxed transaction holding all
 * of it (so it is atomic), then one strict transaction. Resolves after both.
 */
export async function bulkWrite(db: IDBDatabase, w: BulkWrite, now: number): Promise<void> {
  const stores = new Set<string>(storesOf(w.changes ?? {}, w.settings));
  if (w.replace) [S.tags, S.entries, S.series].forEach((s) => stores.add(s));
  if (w.meta || w.clearMeta) stores.add(S.meta);
  if (stores.size > 0) {
    await transact(
      db,
      [...stores],
      'readwrite',
      (tx) => {
        if (w.replace) for (const s of [S.tags, S.entries, S.series]) tx.objectStore(s).clear();
        if (w.clearMeta) tx.objectStore(S.meta).clear();
        putChanges(tx, w.changes ?? {});
        if (w.settings) tx.objectStore(S.settings).put(w.settings, SETTINGS_KEY);
        if (w.meta) {
          const os = tx.objectStore(S.meta);
          for (const k of META_KEYS) {
            const v = w.meta[k];
            if (v !== undefined) os.put(v, k);
          }
        }
        return () => undefined;
      },
      'relaxed',
    );
  }
  await sealStrict(db, now);
}
