import { describe, expect, it } from 'vitest';
import { seedTags } from '../core/tags';
import { defaultSettings, type Dataset, type Entry, type LocalDate } from '../core/types';
import { freshFactory, spyTransactions } from '../test-support/storage';
import { collect, transact } from './idb';
import { openLekkaDb, S, type SnapshotRecord } from './schema';
import {
  DAILY_KEEP,
  decodeSnapshot,
  encodeSnapshot,
  listSnapshots,
  OP_KEEP,
  readSnapshotDataset,
  writeSnapshot,
} from './snapshots';

const settings = defaultSettings('dev-test');

function dataset(n: number): Dataset {
  const entries: Entry[] = Array.from({ length: n }, (_, i) => ({
    id: `e-${String(i).padStart(5, '0')}`,
    kind: 'expense',
    tagId: 'seed-expense-food',
    amountMinor: 100 * (i + 1),
    date: '2026-12-01' as LocalDate,
    createdAt: 1000 + i,
    updatedAt: 1000 + i,
  }));
  return { tags: seedTags(), entries, series: [] };
}

describe('snapshots', () => {
  it('gzip round trip, and much smaller than the JSON', async () => {
    const text = JSON.stringify(dataset(500));
    const enc = await encodeSnapshot(text);
    expect(enc.format).toBe('gzip');
    expect(enc.data).toBeInstanceOf(ArrayBuffer);
    expect((enc.data as ArrayBuffer).byteLength).toBeLessThan(text.length / 4);
    expect(await decodeSnapshot(enc)).toBe(text);
  });

  it('stores a compressed backup-format copy that restores exactly, in a relaxed transaction', async () => {
    const db = await openLekkaDb({ factory: freshFactory() });
    const log = spyTransactions(db);
    const ds = dataset(20);
    const rec = await writeSnapshot(db, { kind: 'op', reason: 'pre-restore', dataset: ds, settings, now: 5000 });
    expect(rec.format).toBe('gzip');
    expect(log).toEqual([{ stores: [S.snapshots, S.meta], durability: 'relaxed' }]);
    const back = await readSnapshotDataset(db, rec.id);
    expect(back.entries).toEqual(ds.entries);
    expect(back.tags.map((t) => t.id).sort()).toEqual(ds.tags.map((t) => t.id).sort());
  });

  it('keeps the last 30 daily and, separately, the last 10 operation snapshots', async () => {
    const db = await openLekkaDb({ factory: freshFactory() });
    const ds = dataset(3);
    for (let d = 1; d <= 35; d++) {
      const day = `2026-11-${String(d > 30 ? d - 30 : d).padStart(2, '0')}`;
      const realDay = d > 30 ? `2026-12-${String(d - 30).padStart(2, '0')}` : day;
      await writeSnapshot(db, { kind: 'daily', reason: 'daily', dataset: ds, settings, now: d * 86_400_000, day: realDay });
    }
    for (let i = 1; i <= 13; i++) {
      await writeSnapshot(db, { kind: 'op', reason: 'pre-import', dataset: ds, settings, now: 10_000_000_000 + i });
    }
    const list = await listSnapshots(db);
    const daily = list.filter((s) => s.kind === 'daily');
    const ops = list.filter((s) => s.kind === 'op');
    expect(daily).toHaveLength(DAILY_KEEP);
    expect(ops).toHaveLength(OP_KEEP);
    // Oldest went first.
    expect(daily.map((s) => s.day)).not.toContain('2026-11-05');
    expect(daily.map((s) => s.day)).toContain('2026-11-06');
    expect(daily[0]?.day).toBe('2026-12-05');
    expect(ops.map((s) => s.createdAt).sort()).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((i) => 10_000_000_000 + i));
    // The list carries no data.
    expect('data' in (list[0] as object)).toBe(false);
    // Daily snapshots record their day in meta.
    const metaDay = await transact(db, S.meta, 'readonly', (tx) => {
      const r = collect(tx.objectStore(S.meta).get('lastDailySnapshotDay'));
      return () => r.value;
    });
    expect(metaDay).toBe('2026-12-05');
  });

  it('the first daily snapshot of a day is kept: a later one never overwrites the earlier data', async () => {
    const db = await openLekkaDb({ factory: freshFactory() });
    await writeSnapshot(db, { kind: 'daily', reason: 'daily', dataset: dataset(1), settings, now: 1, day: '2026-12-23' });
    await writeSnapshot(db, { kind: 'daily', reason: 'daily', dataset: dataset(2), settings, now: 2, day: '2026-12-23' });
    const list = await listSnapshots(db);
    expect(list).toHaveLength(1);
    expect(list[0]?.counts.entries).toBe(1);
    expect(list[0]?.createdAt).toBe(1);
  });

  it('falls back to uncompressed JSON when CompressionStream is missing', async () => {
    const saved = globalThis.CompressionStream;
    // @ts-expect-error -- simulate an old browser
    delete globalThis.CompressionStream;
    try {
      const db = await openLekkaDb({ factory: freshFactory() });
      const rec = await writeSnapshot(db, { kind: 'op', reason: 'pre-delete-all', dataset: dataset(2), settings, now: 9 });
      expect(rec.format).toBe('json');
      const stored = await transact(db, S.snapshots, 'readonly', (tx) => {
        const r = collect(tx.objectStore(S.snapshots).get(rec.id));
        return () => r.value as SnapshotRecord;
      });
      expect(typeof stored.data).toBe('string');
      expect((await readSnapshotDataset(db, rec.id)).entries).toHaveLength(2);
    } finally {
      globalThis.CompressionStream = saved;
    }
  });
});
