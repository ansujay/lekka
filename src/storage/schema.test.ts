import { describe, expect, it } from 'vitest';
import { freshFactory } from '../test-support/storage';
import { collect, transact } from './idb';
import { DB_NAME, DB_VERSION, openLekkaDb, revertDump, migrateDump, S, type Dump, type Migration, type SnapshotRecord } from './schema';
import { listSnapshots, readSnapshotDataset } from './snapshots';

/**
 * A fake "old format" to prove the harness: at v1 an entry stored its amount
 * as a rupee string (`rupees: '280.50'`); v2 stores integer paise in
 * `amountMinor` and adds a `date` index. Synthetic data only.
 */
const oldEntries = [
  { id: 'e1', kind: 'expense', tagId: 'seed-expense-food', rupees: '280.50', date: '2026-12-01', createdAt: 1, updatedAt: 1 },
  { id: 'e2', kind: 'income', tagId: 'seed-income-salary', rupees: '60000', date: '2026-12-02', createdAt: 2, updatedAt: 2 },
];
const oldTag = { id: 'seed-expense-food', name: 'Food', kind: 'expense', order: 0, updatedAt: 0 };
const oldSalary = { id: 'seed-income-salary', name: 'Salary', kind: 'income', order: 0, updatedAt: 0 };

type Row = readonly [IDBValidKey, unknown];
function mapStore(d: Dump, store: string, fn: (v: Record<string, unknown>) => Record<string, unknown>): Dump {
  return { ...d, [store]: (d[store] ?? []).map(([k, v]): Row => [k, fn(v as Record<string, unknown>)]) };
}

const toV2: Migration = {
  to: 2,
  schema: (_db, tx) => {
    tx.objectStore(S.entries).createIndex('date', 'date');
  },
  up: (d) =>
    mapStore(d, S.entries, ({ rupees, ...rest }) => {
      const [r = '0', p = ''] = String(rupees).split('.');
      return { ...rest, amountMinor: Number(r) * 100 + Number((p + '00').slice(0, 2)) };
    }),
  down: (d) =>
    mapStore(d, S.entries, ({ amountMinor, ...rest }) => {
      const n = Number(amountMinor);
      const paise = n % 100;
      return { ...rest, rupees: paise === 0 ? String(n / 100) : `${Math.floor(n / 100)}.${String(paise).padStart(2, '0')}` };
    }),
};

async function seedV1(factory: IDBFactory): Promise<void> {
  const db = await openLekkaDb({ factory, version: 1, migrations: [] });
  await transact(
    db,
    [S.entries, S.tags, S.settings],
    'readwrite',
    (tx) => {
      for (const e of oldEntries) tx.objectStore(S.entries).put(e);
      tx.objectStore(S.tags).put(oldTag);
      tx.objectStore(S.tags).put(oldSalary);
      tx.objectStore(S.settings).put({ currencySymbol: '₹', deviceId: 'dev-1' }, 'settings');
      return () => undefined;
    },
  );
  db.close();
}

function allEntries(db: IDBDatabase) {
  return transact(db, S.entries, 'readonly', (tx) => {
    const r = collect(tx.objectStore(S.entries).getAll());
    return () => r.value as Record<string, unknown>[];
  });
}

describe('schema', () => {
  it('creates the six stores in a new database named lekka-db', async () => {
    const factory = freshFactory();
    const db = await openLekkaDb({ factory });
    expect(db.name).toBe(DB_NAME);
    expect(DB_NAME).toBe('lekka-db');
    expect(db.version).toBe(DB_VERSION);
    expect([...db.objectStoreNames].sort()).toEqual(['entries', 'meta', 'series', 'settings', 'snapshots', 'tags']);
    expect(await listSnapshots(db)).toEqual([]);
  });

  it('migrates an old-format database after taking a pre-migration snapshot', async () => {
    const factory = freshFactory();
    await seedV1(factory);
    const db = await openLekkaDb({ factory, version: 2, migrations: [toV2], now: () => 1_800_000_000_000 });
    expect(db.version).toBe(2);
    const entries = await allEntries(db);
    expect(entries.map((e) => [e['id'], e['amountMinor'], 'rupees' in e])).toEqual([
      ['e1', 28050, false],
      ['e2', 6000000, false],
    ]);
    // Structural change applied.
    const idx = await transact(db, S.entries, 'readonly', (tx) => {
      const r = collect(tx.objectStore(S.entries).index('date').getAllKeys('2026-12-02'));
      return () => r.value;
    });
    expect(idx).toEqual(['e2']);
    // Untouched stores carried through, including out-of-line keys.
    const settings = await transact(db, S.settings, 'readonly', (tx) => {
      const r = collect(tx.objectStore(S.settings).get('settings'));
      return () => r.value;
    });
    expect(settings).toEqual({ currencySymbol: '₹', deviceId: 'dev-1' });

    const snaps = await listSnapshots(db);
    expect(snaps).toHaveLength(1);
    expect(snaps[0]).toMatchObject({
      kind: 'op',
      reason: 'pre-migration',
      schemaVersion: 1,
      format: 'dump',
      createdAt: 1_800_000_000_000,
      counts: { tags: 2, entries: 2, series: 0 },
    });
    // The snapshot holds the OLD data exactly.
    const raw = await transact(db, S.snapshots, 'readonly', (tx) => {
      const r = collect(tx.objectStore(S.snapshots).get(snaps[0]?.id ?? ''));
      return () => r.value as SnapshotRecord;
    });
    const dump = JSON.parse(raw.data as string) as Dump;
    expect(dump[S.entries]?.map(([, v]) => v)).toEqual(oldEntries);
    // And restoring it brings the data forward through the same migrations.
    const restored = await readSnapshotDataset(db, snaps[0]?.id ?? '', [toV2], 2);
    expect(restored.entries.map((e) => e.amountMinor)).toEqual([28050, 6000000]);
    expect(restored.tags).toHaveLength(2);
  });

  it('migrations are reversible: down(up(x)) equals x on the old fixture', () => {
    const dump: Dump = {
      [S.entries]: oldEntries.map((e): Row => [e.id, e]),
      [S.tags]: [[oldTag.id, oldTag]],
    };
    const up = migrateDump(dump, 1, 2, [toV2]);
    expect(up).not.toEqual(dump);
    expect(revertDump(up, 2, 1, [toV2])).toEqual(dump);
  });

  it('a failing migration leaves the old database, its data and version, untouched', async () => {
    const factory = freshFactory();
    await seedV1(factory);
    const broken: Migration = {
      ...toV2,
      up: () => {
        throw new Error('bad migration');
      },
    };
    await expect(openLekkaDb({ factory, version: 2, migrations: [broken] })).rejects.toBeDefined();
    const db = await openLekkaDb({ factory, version: 1, migrations: [] });
    expect(db.version).toBe(1);
    expect(await allEntries(db)).toEqual(oldEntries);
    expect(await listSnapshots(db)).toEqual([]);
  });

  it('rejects a gap in the migration list', () => {
    expect(() => openLekkaDb({ factory: freshFactory(), version: 3, migrations: [{ ...toV2, to: 3 }] })).toThrow(
      RangeError,
    );
  });

  it('a new database at a later version gets the structure without a snapshot', async () => {
    const db = await openLekkaDb({ factory: freshFactory(), version: 2, migrations: [toV2] });
    const names = await transact(db, S.entries, 'readonly', (tx) => {
      const n = [...tx.objectStore(S.entries).indexNames];
      return () => n;
    });
    expect(names).toEqual(['date']);
    expect(await listSnapshots(db)).toEqual([]);
  });
});
