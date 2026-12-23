// Internal snapshots (BRIEF §8, decisions #13): compressed copies of the
// dataset in their own store. Daily ones keep the last 30; operation ones
// (pre-import, pre-restore, pre-migration, pre-delete-all) keep the last 10,
// separately. They guard against bugs and mistaken bulk edits, not against
// the browser clearing storage: only an off-device backup does that.
//
// Loaded lazily: none of this is on the boot path or in an entry save's
// critical section.
import { parseBackup, serializeBackup } from '../core/backup';
import type { Dataset, Entry, Series, Settings, Tag } from '../core/types';
import { collect, transact } from './idb';
import {
  DB_VERSION,
  MIGRATIONS,
  migrateDump,
  opSnapshotId,
  S,
  type Dump,
  type Migration,
  type SnapshotKind,
  type SnapshotReason,
  type SnapshotRecord,
} from './schema';

export const DAILY_KEEP = 30;
export const OP_KEEP = 10;

export type SnapshotSummary = Omit<SnapshotRecord, 'data'> & { readonly bytes: number };

async function gzip(text: string): Promise<ArrayBuffer> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

async function gunzip(data: ArrayBuffer): Promise<string> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

export async function encodeSnapshot(text: string): Promise<{ format: 'gzip' | 'json'; data: ArrayBuffer | string }> {
  if (typeof CompressionStream === 'function') {
    try {
      return { format: 'gzip', data: await gzip(text) };
    } catch {
      // Fall through to the uncompressed form.
    }
  }
  return { format: 'json', data: text };
}

export async function decodeSnapshot(rec: Pick<SnapshotRecord, 'format' | 'data'>): Promise<string> {
  if (typeof rec.data === 'string') return rec.data;
  if (rec.format === 'gzip') return gunzip(rec.data);
  return new TextDecoder().decode(rec.data);
}

export interface SnapshotInput {
  readonly kind: SnapshotKind;
  readonly reason: SnapshotReason;
  readonly dataset: Dataset;
  readonly settings: Settings;
  readonly now: number;
  /** Local date, for daily snapshots. */
  readonly day?: string;
}

/** Compresses (outside any transaction), then stores and prunes in one relaxed transaction. */
export async function writeSnapshot(db: IDBDatabase, input: SnapshotInput): Promise<SnapshotRecord> {
  const text = serializeBackup(input.dataset, input.settings, input.now);
  const { format, data } = await encodeSnapshot(text);
  const base = {
    kind: input.kind,
    reason: input.reason,
    createdAt: input.now,
    schemaVersion: DB_VERSION,
    format,
    data,
    counts: {
      tags: input.dataset.tags.length,
      entries: input.dataset.entries.length,
      series: input.dataset.series.length,
    },
  };
  const rec: SnapshotRecord =
    input.kind === 'daily' && input.day
      ? { ...base, id: `daily-${input.day}`, day: input.day }
      : { ...base, id: opSnapshotId(input.now, input.reason) };
  const keep = input.kind === 'daily' ? DAILY_KEEP : OP_KEEP;
  await transact(
    db,
    [S.snapshots, S.meta],
    'readwrite',
    (tx) => {
      const os = tx.objectStore(S.snapshots);
      const prune = (): void => {
        // Keys of one kind come back in primary-key order, which is time order.
        const keys = os.index('kind').getAllKeys(input.kind);
        keys.onsuccess = () => {
          const all = keys.result;
          for (let i = 0; i < all.length - keep; i++) {
            const k = all[i];
            if (k !== undefined) os.delete(k);
          }
        };
      };
      if (input.kind === 'daily' && input.day) {
        tx.objectStore(S.meta).put(input.day, 'lastDailySnapshotDay');
        // The first daily snapshot of a day wins: it holds the data from before
        // that day's changes. A later one (another tab, or after Delete all)
        // must never overwrite it with newer data.
        const existing = os.getKey(rec.id);
        existing.onsuccess = () => {
          if (existing.result === undefined) os.put(rec);
          prune();
        };
      } else {
        os.put(rec);
        prune();
      }
      return () => undefined;
    },
    'relaxed',
  );
  return rec;
}

function byteLength(data: ArrayBuffer | string): number {
  return typeof data === 'string' ? new TextEncoder().encode(data).length : data.byteLength;
}

/** All snapshots, newest first, without their data. */
export function listSnapshots(db: IDBDatabase): Promise<SnapshotSummary[]> {
  return transact(db, S.snapshots, 'readonly', (tx) => {
    const all = collect(tx.objectStore(S.snapshots).getAll());
    return () =>
      ((all.value ?? []) as SnapshotRecord[])
        .map(({ data, ...rest }) => ({ ...rest, bytes: byteLength(data) }))
        .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1));
  });
}

export function hasSnapshots(db: IDBDatabase): Promise<boolean> {
  return transact(db, S.snapshots, 'readonly', (tx) => {
    const n = collect(tx.objectStore(S.snapshots).count());
    return () => (n.value ?? 0) > 0;
  });
}

function valuesOf<T>(d: Dump, store: string): T[] {
  return (d[store] ?? []).map(([, v]) => v as T);
}

/** The dataset held in a snapshot, migrated to the current schema if needed. */
export async function readSnapshotDataset(
  db: IDBDatabase,
  id: string,
  migrations: readonly Migration[] = MIGRATIONS,
  version: number = DB_VERSION,
): Promise<Dataset> {
  const rec = await transact(db, S.snapshots, 'readonly', (tx) => {
    const r = collect(tx.objectStore(S.snapshots).get(id));
    return () => r.value as SnapshotRecord | undefined;
  });
  if (!rec) throw new Error('Snapshot not found');
  const text = await decodeSnapshot(rec);
  if (rec.format === 'dump') {
    const dump = migrateDump(JSON.parse(text) as Dump, rec.schemaVersion, version, migrations);
    return {
      tags: valuesOf<Tag>(dump, S.tags),
      entries: valuesOf<Entry>(dump, S.entries),
      series: valuesOf<Series>(dump, S.series),
    };
  }
  const parsed = parseBackup(text);
  if (!parsed.ok) throw new Error('Snapshot is damaged');
  const { tags, entries, series } = parsed.value;
  return { tags, entries, series };
}
