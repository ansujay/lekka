import { afterEach, describe, expect, it, vi } from 'vitest';
import { importAdditions, planNudgetImport, priorImportCount } from '../core/import';
import expensesCsv from '../../tests/fixtures/nudget/expenses.csv?raw';
import incomesCsv from '../../tests/fixtures/nudget/incomes.csv?raw';
import { parseBackup, serializeBackup } from '../core/backup';
import { canonicalJson } from '../core/merge';
import type { Dataset, LocalDate } from '../core/types';
import { loadDataset } from '../storage/repo';
import { openLekkaDb, type Dump } from '../storage/schema';
import { listSnapshots } from '../storage/snapshots';
import { channelHub, counterIds, freshFactory, movableClock, spyTransactions, testApp } from '../test-support/storage';
import { figuresForPeriod } from '../core/figures';
import { periodContaining, periodsBetween } from '../core/periods';
import { addEntryHere } from './location';
import { backupStatus, lastBackupText, selectBackupStatus, selectIndex } from './selectors';

const D = (s: string) => s as LocalDate;
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 23, 6, 0);

function sortedJson(ds: Dataset): string[] {
  return [...ds.tags, ...ds.entries, ...ds.series].map((r) => canonicalJson(r)).sort();
}

/** Makes every write on this connection fail, as a full disk would. Returns the undo. */
function failWrites(db: IDBDatabase): () => void {
  const orig = db.transaction.bind(db);
  db.transaction = ((stores: string[], mode: IDBTransactionMode, o?: IDBTransactionOptions) => {
    const tx = orig(stores, mode, o);
    if (mode === 'readwrite') queueMicrotask(() => tx.abort());
    return tx;
  }) as IDBDatabase['transaction'];
  return () => {
    db.transaction = orig;
  };
}

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 20));

async function started(factory = freshFactory(), opts: Partial<Parameters<typeof testApp>[0]> = {}) {
  const t = testApp({ factory, ...opts });
  await t.app.bootstrap();
  return t;
}

async function freshWithTags(factory = freshFactory(), opts: Partial<Parameters<typeof testApp>[0]> = {}) {
  const t = await started(factory, opts);
  await t.app.startFresh();
  return t;
}

describe('boot and first run', () => {
  it('detects an empty database as first run, and requests persistence once', async () => {
    let asked = 0;
    const t = testApp({
      factory: freshFactory(),
      requestPersistence: () => {
        asked++;
        return Promise.resolve('protected');
      },
    });
    const seen: string[] = [];
    t.app.subscribe(() => seen.push(t.app.getState().status));
    await t.app.bootstrap();
    expect(seen).toContain('tags');
    expect(seen.indexOf('tags')).toBeLessThan(seen.indexOf('ready'));
    expect(t.app.getState().firstRun).toBe(true);
    expect(t.app.getState().settings.deviceId).not.toBe('');
    expect(asked).toBe(1);
  });

  it('Start fresh seeds the default tags (relaxed bulk then a strict seal) and ends first run', async () => {
    const factory = freshFactory();
    const t = await started(factory);
    const db = await t.app.db();
    const log = spyTransactions(db);
    await t.app.startFresh();
    const s = t.app.getState();
    expect(s.firstRun).toBe(false);
    expect(s.dataset.tags.filter((x) => x.kind === 'expense').map((x) => x.name)).toEqual([
      'Food', 'Groceries', 'Home', 'Travel', 'Transport', 'Gift', 'Education', 'Family', 'Clothes',
      'Entertainment', 'Utilities', 'Tax', 'Insurance', 'Investment', 'Health', 'EMI', 'Miscellaneous',
    ]);
    expect(s.dataset.tags.filter((x) => x.kind === 'income').map((x) => x.name)).toEqual(['Salary', 'Bonus', 'Gift']);
    expect(log.map((l) => l.durability)).toEqual(['relaxed', 'strict']);
    expect(s.meta.firstRunAt).toBe(T0);
    // A second launch is not a first run, and the tags are there.
    const again = await started(factory);
    expect(again.app.getState().firstRun).toBe(false);
    expect(again.app.getState().dataset.tags).toHaveLength(20);
  });

  it('the first-run screen does not return once data exists, even with only an entry', async () => {
    const factory = freshFactory();
    const t = await freshWithTags(factory);
    await t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 28000, date: D('2026-12-23') });
    const again = await started(factory);
    expect(again.app.getState().firstRun).toBe(false);
  });
});

describe('edits', () => {
  it('updates memory synchronously, writes each edit in its own strict transaction, and resolves after commit', async () => {
    const factory = freshFactory();
    const t = await freshWithTags(factory);
    const db = await t.app.db();
    const log = spyTransactions(db);
    const rev = t.app.getState().revision;
    const saving = t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 28000, date: D('2026-12-23'), memo: 'Lunch' });
    // Synchronous capture: the record and memory are there before any await.
    expect(saving.record.amountMinor).toBe(28000);
    expect(t.app.getState().dataset.entries).toContain(saving.record);
    expect(t.app.getState().revision).toBe(rev + 1);
    const e = await saving;
    expect(log).toEqual([{ stores: ['entries'], durability: 'strict' }]);
    // Durable: a different connection sees it.
    const other = await openLekkaDb({ factory });
    expect((await loadDataset(other)).entries.map((x) => x.id)).toEqual([e.id]);

    await t.app.editEntry(e.id, { amountMinor: 30000, memo: undefined });
    await t.app.deleteEntry(e.id);
    await t.app.restoreEntry(e.id);
    expect(log.map((l) => l.durability)).toEqual(['strict', 'strict', 'strict', 'strict']);
    const stored = (await loadDataset(other)).entries[0];
    expect(stored).toMatchObject({ amountMinor: 30000 });
    expect(stored?.memo).toBeUndefined();
    expect(stored?.deletedAt).toBeUndefined();
  });

  it('series, tags and settings actions persist', async () => {
    const factory = freshFactory();
    const t = await freshWithTags(factory);
    const s = await t.app.addSeries({ kind: 'income', tagId: 'seed-income-salary', amountMinor: 6_000_000, frequency: 'monthly', startDate: D('2026-01-01'), savingsPct: 20 });
    const split = await t.app.splitSeries(s.id, D('2026-12-01'), { amountMinor: 6_500_000 });
    expect(split.ended?.endDate).toBe('2026-11-30');
    const tag = await t.app.addTag({ name: '  Coffee  ', kind: 'expense' });
    expect(tag.name).toBe('Coffee');
    await t.app.editTag(tag.id, { emoji: '🍵' });
    await t.app.archiveTag('seed-expense-tax');
    await t.app.reorderTags('expense', [tag.id, 'seed-expense-food']);
    await t.app.deleteTag(tag.id);
    expect(() => t.app.deleteTag('seed-income-salary')).toThrow(RangeError);
    await t.app.updateSettings({ theme: 'dark', submitOnTag: false, currencySymbol: 'Rs' });

    const again = await started(factory);
    const st = again.app.getState();
    expect(st.dataset.series).toHaveLength(2);
    expect(st.dataset.tags.find((x) => x.id === tag.id)?.deletedAt).toBeDefined();
    expect(st.dataset.tags.find((x) => x.id === 'seed-expense-tax')?.archivedAt).toBeDefined();
    expect(st.settings).toMatchObject({ theme: 'dark', submitOnTag: false, currencySymbol: 'Rs' });
    expect(st.settings.deviceId).toBe(t.app.getState().settings.deviceId);
  });

  it('editSeriesFrom applies whole-series edits and splits in one strict commit', async () => {
    const factory = freshFactory();
    const t = await freshWithTags(factory);
    const s = await t.app.addSeries({ kind: 'expense', tagId: 'seed-expense-home', amountMinor: 2_000_000, frequency: 'monthly', startDate: D('2026-03-05'), memo: 'Rent' });
    const log = spyTransactions(await t.app.db());
    const r = await t.app.editSeriesFrom(s.id, { memo: 'Flat rent', tagId: 'seed-expense-utilities' }, D('2026-12-01'), { amountMinor: 2_200_000 });
    expect(log.map((l) => l.durability)).toEqual(['strict']);
    expect(r.ended).toMatchObject({ id: s.id, endDate: '2026-11-30', amountMinor: 2_000_000, memo: 'Flat rent', tagId: 'seed-expense-utilities' });
    expect(r.created).toMatchObject({ startDate: '2026-12-01', amountMinor: 2_200_000, memo: 'Flat rent', tagId: 'seed-expense-utilities' });
    const again = await started(factory);
    expect(again.app.getState().dataset.series).toHaveLength(2);
  });

  it('editSeriesFrom keeps the history before the date intact and copies tag, memo, split and end date', async () => {
    const t = await freshWithTags();
    const s = await t.app.addSeries({ kind: 'income', tagId: 'seed-income-salary', amountMinor: 6_000_000, frequency: 'monthly', startDate: D('2026-01-01'), endDate: D('2027-06-30'), memo: 'Pay', savingsPct: 20 });
    const before = selectIndex(t.app.getState());
    const r = await t.app.editSeriesFrom(s.id, {}, D('2026-10-01'), { amountMinor: 7_000_000, frequency: 'weekly' });
    expect(r.ended).toMatchObject({ id: s.id, startDate: '2026-01-01', endDate: '2026-09-30', amountMinor: 6_000_000, frequency: 'monthly', memo: 'Pay', savingsPct: 20 });
    expect(r.created).toMatchObject({ kind: 'income', tagId: 'seed-income-salary', startDate: '2026-10-01', endDate: '2027-06-30', amountMinor: 7_000_000, frequency: 'weekly', memo: 'Pay', savingsPct: 20 });
    expect(r.created?.id).not.toBe(s.id);
    const after = selectIndex(t.app.getState());
    // Every month before the date has exactly the figures it had.
    for (const p of periodsBetween('M', D('2026-01-01'), D('2026-09-30'))) {
      expect(figuresForPeriod(after, p), p.key).toEqual(figuresForPeriod(before, p));
    }
    // From the date on, the new values apply: weekly ₹70,000, 80% of it budget.
    const oct = figuresForPeriod(after, periodContaining('M', D('2026-10-01')));
    expect(oct.income).toBe(5 * 7_000_000); // Thursdays 1, 8, 15, 22, 29 Oct
    expect(oct.budget).toBe(5 * 5_600_000);
  });

  it('"All occurrences" (a date on or before the start) edits the one series in place', async () => {
    const t = await freshWithTags();
    const s = await t.app.addSeries({ kind: 'expense', tagId: 'seed-expense-home', amountMinor: 2_000_000, frequency: 'monthly', startDate: D('2026-03-05') });
    const r = await t.app.editSeriesFrom(s.id, {}, D('2026-03-05'), { amountMinor: 2_100_000 });
    expect(r.ended).toBeNull();
    expect(r.created).toBeNull();
    expect(r.edited).toMatchObject({ id: s.id, amountMinor: 2_100_000, startDate: '2026-03-05' });
    expect(t.app.getState().dataset.series).toHaveLength(1);
  });

  it('a record deleted meanwhile cannot be edited or split; Undo still restores it', async () => {
    const t = await freshWithTags();
    const s = await t.app.addSeries({ kind: 'expense', tagId: 'seed-expense-home', amountMinor: 2_000_000, frequency: 'monthly', startDate: D('2026-03-05') });
    const e = await t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 28_000, date: D('2026-12-23') });
    await t.app.deleteSeries(s.id);
    await t.app.deleteEntry(e.id);
    expect(() => t.app.editSeriesFrom(s.id, {}, D('2026-12-01'), { amountMinor: 2_200_000 })).toThrow(RangeError);
    expect(() => t.app.editSeries(s.id, { amountMinor: 1 })).toThrow(RangeError);
    expect(() => t.app.splitSeries(s.id, D('2026-12-01'), { amountMinor: 2_200_000 })).toThrow(RangeError);
    expect(() => t.app.editEntry(e.id, { amountMinor: 1 })).toThrow(RangeError);
    // Nothing was written, and above all no live copy of the deleted series exists.
    expect(t.app.getState().dataset.series).toHaveLength(1);
    expect(selectIndex(t.app.getState()).series).toHaveLength(0);
    const back = await t.app.restoreSeries(s.id);
    expect(back.deletedAt).toBeUndefined();
    expect(back.amountMinor).toBe(2_000_000);
    await t.app.restoreEntry(e.id);
    const ix = selectIndex(t.app.getState());
    expect(ix.series.map((x) => x.id)).toEqual([s.id]);
    expect(ix.entries.map((x) => x.id)).toEqual([e.id]);
  });

  it('keeps an entry saved while the records were still loading', async () => {
    const factory = freshFactory();
    const seed = await freshWithTags(factory);
    await seed.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 100, date: D('2026-12-22') });
    const t = testApp({ factory, ids: counterIds('late') });
    const boot = t.app.bootstrap();
    await new Promise<void>((resolve) => {
      const un = t.app.subscribe(() => {
        if (t.app.getState().status === 'tags') {
          un();
          resolve();
        }
      });
    });
    const early = t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-home', amountMinor: 200, date: D('2026-12-23') });
    await boot;
    await early;
    expect(t.app.getState().dataset.entries.map((e) => e.amountMinor).sort()).toEqual([100, 200]);
  });

  it('a failed write rejects and memory is reloaded from the database', async () => {
    const t = await freshWithTags();
    const db = await t.app.db();
    const orig = db.transaction.bind(db);
    db.transaction = ((stores: string[], mode: IDBTransactionMode, o?: IDBTransactionOptions) => {
      const tx = orig(stores, mode, o);
      if (mode === 'readwrite') queueMicrotask(() => tx.abort());
      return tx;
    }) as IDBDatabase['transaction'];
    await expect(t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 5, date: D('2026-12-23') })).rejects.toBeDefined();
    db.transaction = orig;
    await new Promise((r) => setTimeout(r, 20));
    expect(t.app.getState().dataset.entries).toHaveLength(0);
    // The user is told, on whatever screen is showing, until they acknowledge it.
    expect(t.app.getState().alert).toBe('save-failed');
    t.app.dismissAlert();
    expect(t.app.getState().alert).toBeNull();
  });

  it('a failed settings write is reported and the stored settings come back', async () => {
    const t = await freshWithTags();
    const db = await t.app.db();
    const restore = failWrites(db);
    await expect(t.app.recordBackup(T0)).rejects.toBeDefined();
    restore();
    await settle();
    expect(t.app.getState().alert).toBe('save-failed');
    expect(t.app.getState().settings.lastBackupAt).toBeNull();
  });

  it('a failed save does not use up the day’s snapshot', async () => {
    const t = await freshWithTags();
    const db = await t.app.db();
    const restore = failWrites(db);
    await expect(
      t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 5, date: D('2026-12-23') }),
    ).rejects.toBeDefined();
    restore();
    await settle();
    await t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 6, date: D('2026-12-23') });
    await t.flushIdle();
    const snaps = await listSnapshots(db);
    expect(snaps.map((s) => [s.reason, s.counts.entries])).toEqual([['daily', 0]]);
    expect(t.app.getState().snapshotRevision).toBe(1);
  });

  it('a reload never drops an edit made while it was reading', async () => {
    const t = await freshWithTags();
    await t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 1, date: D('2026-12-23') });
    const reloading = t.app.reload();
    const saving = t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 2, date: D('2026-12-23') });
    // Let the reload's read start before more edits arrive.
    await Promise.resolve();
    const later = t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 3, date: D('2026-12-23') });
    await reloading;
    expect(t.app.getState().dataset.entries.map((e) => e.amountMinor).sort()).toEqual([1, 2, 3]);
    await Promise.all([saving, later]);
    await t.app.reload();
    expect(t.app.getState().dataset.entries.map((e) => e.amountMinor).sort()).toEqual([1, 2, 3]);
  });

  it('an edit saved while a restore is writing stays on screen and in the database', async () => {
    const factory = freshFactory();
    const t = await freshWithTags(factory);
    await t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 1, date: D('2026-12-23') });
    const backup = parseBackup(serializeBackup(t.app.getState().dataset, t.app.getState().settings, T0));
    if (!backup.ok) throw new Error('bad backup');
    const db = await t.app.db();
    // Save an edit at the moment the bulk write's transaction is created.
    let during: Promise<unknown> | undefined;
    const orig = db.transaction.bind(db);
    db.transaction = ((stores: string[], mode: IDBTransactionMode, o?: IDBTransactionOptions) => {
      const tx = orig(stores, mode, o);
      if (!during && mode === 'readwrite' && stores.includes('entries')) {
        during = t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 2, date: D('2026-12-23') });
      }
      return tx;
    }) as IDBDatabase['transaction'];
    await t.app.restoreBackup(backup.value, 'replace');
    await during;
    expect(t.app.getState().dataset.entries.map((e) => e.amountMinor).sort()).toEqual([1, 2]);
    const again = await started(factory);
    expect(again.app.getState().dataset.entries.map((e) => e.amountMinor).sort()).toEqual([1, 2]);
  });
});

describe('storage failures', () => {
  it('when the database cannot be opened, the app says so and bulk actions fail instead of hanging', async () => {
    const t = testApp({ factory: freshFactory(), openDb: () => Promise.reject(new Error('blocked')) });
    await t.app.bootstrap();
    expect(t.app.getState().status).toBe('error');
    expect(t.app.getState().firstRun).toBeNull();
    await expect(t.app.startFresh()).rejects.toThrow('blocked');
    await expect(t.app.deleteAll()).rejects.toThrow('blocked');
  });

  it('first run is never shown when the records cannot be read', async () => {
    const factory = freshFactory();
    const a = await freshWithTags(factory);
    await a.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 1, date: D('2026-12-23') });
    const t = testApp({
      factory,
      openDb: async () => {
        const db = await openLekkaDb({ factory });
        const orig = db.transaction.bind(db);
        let n = 0;
        // The boot read succeeds; the read of entries and series fails.
        db.transaction = ((stores: string[], mode: IDBTransactionMode, o?: IDBTransactionOptions) => {
          const tx = orig(stores, mode, o);
          if (++n === 2) queueMicrotask(() => tx.abort());
          return tx;
        }) as IDBDatabase['transaction'];
        return db;
      },
    });
    await t.app.bootstrap();
    expect(t.app.getState().status).toBe('error');
    expect(t.app.getState().firstRun).toBe(false);
  });

  it('an upgrade from another window closes this connection and the app asks for a reload', async () => {
    const factory = freshFactory();
    const t = await freshWithTags(factory);
    const same = (d: Dump): Dump => d;
    const newer = await openLekkaDb({ factory, version: 2, migrations: [{ to: 2, up: same, down: same }] });
    expect(t.app.getState().alert).toBe('stale');
    // A save now fails loudly; the alert cannot be dismissed, only reloaded away.
    await expect(
      t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 5, date: D('2026-12-23') }),
    ).rejects.toBeDefined();
    await settle();
    t.app.dismissAlert();
    expect(t.app.getState().alert).toBe('stale');
    newer.close();
  });

  it('asks for persistent storage again on later launches, when idle', async () => {
    const factory = freshFactory();
    await freshWithTags(factory);
    let asked = 0;
    const t = testApp({
      factory,
      requestPersistence: () => {
        asked++;
        return Promise.resolve('protected');
      },
    });
    await t.app.bootstrap();
    expect(asked).toBe(0);
    await t.flushIdle();
    expect(asked).toBe(1);
  });
});

describe('daily snapshots', () => {
  it('takes one before the first change of each day, after the commit, holding the data from before it', async () => {
    const factory = freshFactory();
    const clock = movableClock('2026-12-22', T0 - DAY);
    const t = await freshWithTags(factory, { clock });
    await t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 100, date: D('2026-12-22') });
    await t.flushIdle();
    let list = await listSnapshots(await t.app.db());
    expect(list.map((s) => s.day)).toEqual(['2026-12-22']);
    expect(list[0]?.counts).toEqual({ tags: 20, entries: 0, series: 0 });

    await t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 200, date: D('2026-12-22') });
    await t.flushIdle();
    expect(await listSnapshots(await t.app.db())).toHaveLength(1);

    clock.set('2026-12-23', T0);
    await t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 300, date: D('2026-12-23') });
    await t.flushIdle();
    list = await listSnapshots(await t.app.db());
    expect(list.map((s) => [s.day, s.counts.entries])).toEqual([
      ['2026-12-23', 2],
      ['2026-12-22', 0],
    ]);

    // A relaunch the same day remembers that today's snapshot exists.
    const again = await started(factory, { clock });
    await again.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 400, date: D('2026-12-23') });
    await again.flushIdle();
    expect((await listSnapshots(await again.app.db())).find((s) => s.day === '2026-12-23')?.counts.entries).toBe(2);
  });

  it('nothing is scheduled before the save resolves (not in the critical section)', async () => {
    const t = await freshWithTags();
    const scheduledBefore: boolean[] = [];
    const p = t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 100, date: D('2026-12-23') });
    // flushIdle has nothing to run yet: the task is queued only after commit.
    await t.flushIdle();
    scheduledBefore.push((await listSnapshots(await t.app.db())).length > 0);
    await p;
    await t.flushIdle();
    expect(scheduledBefore).toEqual([false]);
    expect(await listSnapshots(await t.app.db())).toHaveLength(1);
  });
});

describe('backup and restore', () => {
  it('backup round trip: serialise, parse, Replace into a new device gives the same records', async () => {
    const a = await freshWithTags();
    await a.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 28000, date: D('2026-12-23'), memo: 'Tea, "quoted"' });
    await a.app.addSeries({ kind: 'expense', tagId: 'seed-expense-home', amountMinor: 49900, frequency: 'yearly', startDate: D('2026-01-15') });
    const deleted = await a.app.addEntry({ kind: 'income', tagId: 'seed-income-bonus', amountMinor: 1, date: D('2026-12-01') });
    await a.app.deleteEntry(deleted.id);
    await a.app.updateSettings({ theme: 'light' });
    const text = serializeBackup(a.app.getState().dataset, a.app.getState().settings, T0 + 1);
    const parsed = parseBackup(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const factory = freshFactory();
    const b = await started(factory, { ids: counterIds('b') });
    const res = await b.app.restoreBackup(parsed.value, 'replace');
    expect(res.mode).toBe('replace');
    expect(sortedJson(b.app.getState().dataset)).toEqual(sortedJson(a.app.getState().dataset));
    expect(b.app.getState().settings.theme).toBe('light');
    expect(b.app.getState().settings.deviceId).not.toBe(a.app.getState().settings.deviceId);
    expect(b.app.getState().settings.lastBackupAt).toBe(T0 + 1);
    expect(b.app.getState().firstRun).toBe(false);
    const again = await started(factory);
    expect(sortedJson(again.app.getState().dataset)).toEqual(sortedJson(a.app.getState().dataset));
  });

  it('a restore into a device with no data brings the backup’s settings too, whichever mode was asked for', async () => {
    const phone = await freshWithTags(freshFactory(), { ids: counterIds('p') });
    await phone.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 100, date: D('2026-12-20') });
    await phone.app.updateSettings({ theme: 'dark', currencySymbol: '$', submitOnTag: false });
    const backup = parseBackup(serializeBackup(phone.app.getState().dataset, phone.app.getState().settings, T0));
    if (!backup.ok) throw new Error('bad backup');

    const factory = freshFactory();
    const fresh = await started(factory, { ids: counterIds('n') });
    const deviceId = fresh.app.getState().settings.deviceId;
    const res = await fresh.app.restoreBackup(backup.value, 'merge');
    expect(res.mode).toBe('replace');
    const s = fresh.app.getState().settings;
    expect([s.theme, s.currencySymbol, s.submitOnTag]).toEqual(['dark', '$', false]);
    // Still this device, and the backup it came from counts as its last backup.
    expect(s.deviceId).toBe(deviceId);
    expect(s.lastBackupAt).toBe(T0);
    expect(sortedJson(fresh.app.getState().dataset)).toEqual(sortedJson(phone.app.getState().dataset));
    const again = await started(factory);
    expect(again.app.getState().settings).toEqual(s);
  });

  it('merge restore keeps settings, adds and updates by record, takes a pre-restore snapshot first', async () => {
    const phone = await freshWithTags(freshFactory(), { ids: counterIds('p') });
    const e1 = await phone.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 100, date: D('2026-12-20') });
    const backup = parseBackup(serializeBackup(phone.app.getState().dataset, phone.app.getState().settings, T0));
    if (!backup.ok) throw new Error('bad backup');

    const laptop = await freshWithTags(freshFactory(), { ids: counterIds('l') });
    await laptop.app.updateSettings({ theme: 'dark' });
    const own = await laptop.app.addEntry({ kind: 'expense', tagId: 'seed-expense-home', amountMinor: 999, date: D('2026-12-21') });
    const db = await laptop.app.db();
    const log = spyTransactions(db);
    const res = await laptop.app.restoreBackup(backup.value, 'merge');
    expect(res.counts?.entries).toEqual({ added: 1, updated: 0, unchanged: 0 });
    expect(res.counts?.tags.unchanged).toBe(20);
    expect(laptop.app.getState().settings.theme).toBe('dark');
    expect(laptop.app.getState().dataset.entries.map((e) => e.id).sort()).toEqual([e1.id, own.id].sort());
    expect(log.map((l) => l.durability)).toEqual(['relaxed', 'relaxed', 'strict']); // snapshot, bulk, seal
    const snaps = await listSnapshots(db);
    expect(snaps.map((s) => s.reason)).toContain('pre-restore');
  });

  it('phone → laptop → phone never duplicates or loses a record', async () => {
    const phone = await freshWithTags(freshFactory(), { ids: counterIds('p') });
    const laptop = await freshWithTags(freshFactory(), { ids: counterIds('l') });
    const p1 = await phone.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 100, date: D('2026-12-20') });
    await phone.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 200, date: D('2026-12-20') });
    await phone.app.editTag('seed-expense-food', { name: 'Eating' });

    const send = (from: typeof phone, at: number) => {
      const r = parseBackup(serializeBackup(from.app.getState().dataset, from.app.getState().settings, at));
      if (!r.ok) throw new Error('bad');
      return r.value;
    };
    await laptop.app.restoreBackup(send(phone, T0), 'merge');
    // On the laptop: delete one phone entry, add one, edit a tag.
    await laptop.app.deleteEntry(p1.id);
    await laptop.app.addEntry({ kind: 'income', tagId: 'seed-income-salary', amountMinor: 5_000_000, date: D('2026-12-21') });
    // Meanwhile the phone adds another.
    await phone.app.addEntry({ kind: 'expense', tagId: 'seed-expense-home', amountMinor: 300, date: D('2026-12-22') });

    await phone.app.restoreBackup(send(laptop, T0 + 10), 'merge');
    const ds = phone.app.getState().dataset;
    const ids = ds.entries.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(4);
    expect(ds.entries.find((e) => e.id === p1.id)?.deletedAt).toBeDefined();
    expect(ds.tags).toHaveLength(20);
    expect(ds.tags.find((t) => t.id === 'seed-expense-food')?.name).toBe('Eating');

    // And once more to the laptop: both converge.
    await laptop.app.restoreBackup(send(phone, T0 + 20), 'merge');
    expect(sortedJson(laptop.app.getState().dataset)).toEqual(sortedJson(phone.app.getState().dataset));
  });

  it('Delete all keeps snapshots, returns to first run, and a snapshot restore recovers the data', async () => {
    const factory = freshFactory();
    const t = await freshWithTags(factory);
    await t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 100, date: D('2026-12-23') });
    await t.app.updateSettings({ theme: 'dark' });
    const before = sortedJson(t.app.getState().dataset);
    const deviceId = t.app.getState().settings.deviceId;
    await t.app.deleteAll();
    expect(t.app.getState().firstRun).toBe(true);
    expect(t.app.getState().settings.theme).toBe('system');
    expect(t.app.getState().settings.deviceId).toBe(deviceId);
    const relaunch = await started(factory);
    expect(relaunch.app.getState().firstRun).toBe(true);

    const snaps = await listSnapshots(await relaunch.app.db());
    const pre = snaps.find((s) => s.reason === 'pre-delete-all');
    expect(pre).toBeDefined();
    await relaunch.app.restoreSnapshot(pre?.id ?? '');
    expect(sortedJson(relaunch.app.getState().dataset)).toEqual(before);
    expect(relaunch.app.getState().firstRun).toBe(false);
  });

  it('records lastBackupAt only through recordBackup', async () => {
    const t = await freshWithTags();
    expect(t.app.getState().settings.lastBackupAt).toBeNull();
    await t.app.recordBackup(T0 + 5);
    expect(t.app.getState().settings.lastBackupAt).toBe(T0 + 5);
  });
});

describe('other tabs', () => {
  it('a change in one tab makes the other reload its data', async () => {
    const factory = freshFactory();
    const hub = channelHub();
    const a = await freshWithTags(factory, { channel: hub(), ids: counterIds('a') });
    const b = await started(factory, { channel: hub(), ids: counterIds('b') });
    expect(b.app.getState().dataset.entries).toHaveLength(0);
    const changed = new Promise<void>((resolve) => {
      const un = b.app.subscribe(() => {
        if (b.app.getState().dataset.entries.length === 1) {
          un();
          resolve();
        }
      });
    });
    await a.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 100, date: D('2026-12-23') });
    await changed;
    expect(b.app.getState().dataset.entries[0]?.amountMinor).toBe(100);
  });
});

describe('backup reminder', () => {
  const settings = (lastBackupAt: number | null) => ({
    currencySymbol: '₹', theme: 'system' as const, submitOnTag: true, historyGrouping: 'date' as const,
    historyView: 'all' as const, lastBackupAt, deviceId: 'd',
  });
  const entries = (n: number, createdAt: number) =>
    Array.from({ length: n }, (_, i) => ({
      id: `e${i}`, kind: 'expense' as const, tagId: 't', amountMinor: 1, date: D('2026-12-01'), createdAt, updatedAt: createdAt,
    }));

  it('is not due with no data', () => {
    expect(backupStatus({ tags: [], entries: [], series: [] }, settings(null), T0 - 30 * DAY, T0).due).toBe(false);
  });
  it('is due 7 days after the last backup', () => {
    const ds = { tags: [], entries: entries(1, T0 - 10 * DAY), series: [] };
    expect(backupStatus(ds, settings(T0 - 6 * DAY), undefined, T0)).toMatchObject({ due: false, daysSinceBackup: 6, newEntries: 0 });
    expect(backupStatus(ds, settings(T0 - 7 * DAY), undefined, T0)).toMatchObject({ due: true, daysSinceBackup: 7 });
  });
  it('counts calendar days: yesterday afternoon is Yesterday this morning, not Today', () => {
    const ds = { tags: [], entries: entries(1, T0 - 10 * DAY), series: [] };
    const backedUp = new Date(2026, 11, 24, 14, 22).getTime();
    const label = (now: Date): string => lastBackupText(backupStatus(ds, settings(backedUp), undefined, now.getTime()).daysSinceBackup);
    expect(label(new Date(2026, 11, 24, 23, 59))).toBe('Today');
    expect(label(new Date(2026, 11, 25, 0, 0))).toBe('Yesterday');
    expect(label(new Date(2026, 11, 25, 8, 23))).toBe('Yesterday');
    expect(label(new Date(2026, 11, 26, 8, 23))).toBe('2 days ago');
  });
  it('the remembered status is worked out again once the local day changes', () => {
    const state = {
      dataset: { tags: [], entries: entries(1, T0), series: [] },
      settings: settings(new Date(2026, 11, 24, 14, 22).getTime()),
      meta: {},
    } as unknown as Parameters<typeof selectBackupStatus>[0];
    expect(selectBackupStatus(state, new Date(2026, 11, 24, 23, 59).getTime()).daysSinceBackup).toBe(0);
    expect(selectBackupStatus(state, new Date(2026, 11, 25, 0, 1).getTime()).daysSinceBackup).toBe(1);
  });
  it('is due after 50 new entries, whichever comes first', () => {
    const last = T0 - DAY;
    expect(backupStatus({ tags: [], entries: entries(49, T0), series: [] }, settings(last), undefined, T0).due).toBe(false);
    expect(backupStatus({ tags: [], entries: entries(50, T0), series: [] }, settings(last), undefined, T0)).toMatchObject({ due: true, newEntries: 50 });
  });
  it('with no backup ever, counts 7 days from the first run', () => {
    const ds = { tags: [], entries: entries(3, T0), series: [] };
    expect(backupStatus(ds, settings(null), T0 - 6 * DAY, T0)).toMatchObject({ due: false, daysSinceBackup: null, newEntries: 3 });
    expect(backupStatus(ds, settings(null), T0 - 7 * DAY, T0).due).toBe(true);
  });
});

describe('Nudget import', () => {
  const files = [expensesCsv, incomesCsv];
  const reviewFor = (tags: Dataset['tags']) =>
    planNudgetImport(files, { tz: 'Asia/Kolkata', existingTags: tags, today: D('2026-12-23') });

  it('on an empty device: a pre-import snapshot (even of nothing), one relaxed write sealed strict, first run ends', async () => {
    const factory = freshFactory();
    const t = await started(factory);
    const db = await t.app.db();
    const log = spyTransactions(db);
    const review = reviewFor([]);
    const res = await t.app.commitImport((existing, now) => importAdditions(review, existing, now));
    expect(res.refused).toBe(false);
    const s = t.app.getState();
    expect(s.firstRun).toBe(false);
    expect(s.dataset.entries).toHaveLength(review.counts.entries);
    expect(s.dataset.series).toHaveLength(review.counts.series);
    expect(s.dataset.tags).toHaveLength(review.tags.length);
    const snaps = await listSnapshots(db);
    expect(snaps.map((x) => x.reason)).toEqual(['pre-import']);
    expect(snaps[0]?.counts.entries).toBe(0);
    // The records go in one transaction (relaxed), then the strict seal.
    const writes = log.filter((w) => w.stores.includes('entries'));
    expect(writes).toHaveLength(1);
    expect(writes[0]?.durability).toBe('relaxed');
    expect(log[log.length - 1]).toEqual({ stores: ['meta'], durability: 'strict' });
    // What memory shows is what is stored.
    expect(sortedJson(await loadDataset(db))).toEqual(sortedJson(s.dataset));
  });

  it('a second import is refused and writes nothing; restoring the pre-import snapshot allows it again', async () => {
    const t = await freshWithTags();
    const first = reviewFor(t.app.getState().dataset.tags);
    await t.app.commitImport((existing, now) => importAdditions(first, existing, now));
    const db = await t.app.db();
    const before = sortedJson(await loadDataset(db));
    const snapsBefore = await listSnapshots(db);
    const again = reviewFor(t.app.getState().dataset.tags);
    const res = await t.app.commitImport((existing, now) => importAdditions(again, existing, now));
    expect(res.refused).toBe(true);
    expect(res.priorImport).toBeGreaterThan(0);
    expect(sortedJson(await loadDataset(db))).toEqual(before);
    // Refused before any snapshot was taken.
    expect(await listSnapshots(db)).toHaveLength(snapsBefore.length);

    const pre = snapsBefore.find((x) => x.reason === 'pre-import');
    if (!pre) throw new Error('no pre-import snapshot');
    await t.app.restoreSnapshot(pre.id);
    expect(priorImportCount(t.app.getState().dataset)).toBe(0);
    // Seed tags are back; the imported records are gone.
    expect(t.app.getState().dataset.entries).toHaveLength(0);
  });

  it('a failed write leaves the data untouched and rejects', async () => {
    const factory = freshFactory();
    const t = await freshWithTags(factory);
    const db = await t.app.db();
    const before = sortedJson(await loadDataset(db));
    const review = reviewFor(t.app.getState().dataset.tags);
    let undo: (() => void) | null = null;
    // Fail writes only after the snapshot is taken (the plan's second call).
    let calls = 0;
    await expect(
      t.app.commitImport((existing, now) => {
        if (++calls === 2) undo = failWrites(db);
        return importAdditions(review, existing, now);
      }),
    ).rejects.toBeDefined();
    (undo as (() => void) | null)?.();
    expect(sortedJson(t.app.getState().dataset)).toEqual(before);
    expect(sortedJson(await loadDataset(db))).toEqual(before);
  });
});

describe('placeEntry (Save Location)', () => {
  const PLACE = { acc: 10, lat: 12.3, lng: 65.4 };
  const add = (t: Awaited<ReturnType<typeof freshWithTags>>) =>
    t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor: 100, date: D('2026-12-23') });

  it('adds the place durably and keeps an edit made meanwhile', async () => {
    const t = await freshWithTags();
    const e = await add(t);
    void t.app.editEntry(e.id, { memo: 'Tea' });
    await t.app.placeEntry(e.id, PLACE);
    const stored = (await loadDataset(await t.app.db())).entries[0];
    expect(stored).toMatchObject({ memo: 'Tea', place: PLACE });
    await t.app.editEntry(e.id, { place: undefined });
    expect((await loadDataset(await t.app.db())).entries[0]).not.toHaveProperty('place');
  });

  it('never brings back an entry that is deleted, or being deleted with everything else', async () => {
    const t = await freshWithTags();
    const gone = await add(t);
    await t.app.deleteEntry(gone.id);
    await t.app.placeEntry(gone.id, PLACE);
    expect(t.app.getState().dataset.entries[0]).not.toHaveProperty('place');

    const e = await add(t);
    // At every moment of the deletion, not only before it starts.
    const all = t.app.deleteAll();
    const late: Promise<void>[] = [];
    const off = t.app.subscribe(() => late.push(t.app.placeEntry(e.id, PLACE)));
    for (let i = 0; i < 20; i++) {
      late.push(t.app.placeEntry(e.id, PLACE));
      await new Promise((r) => setTimeout(r, 0));
    }
    await all;
    off();
    await Promise.all(late);
    expect(t.app.getState().dataset.entries).toEqual([]);
    expect((await loadDataset(await t.app.db())).entries).toEqual([]);
  });

  it('a place that cannot be written is dropped without an alarm, and the entry stays', async () => {
    const t = await freshWithTags();
    const e = await add(t);
    const restore = failWrites(await t.app.db());
    await expect(t.app.placeEntry(e.id, PLACE)).rejects.toBeDefined();
    restore();
    await settle();
    expect(t.app.getState().alert).toBeNull();
    expect(t.app.getState().dataset.entries).toEqual([e]);
  });
});

describe('removePlaces', () => {
  it('takes every place off, keeps the rest, and can be undone from its snapshot', async () => {
    const t = await freshWithTags();
    const add = (amountMinor: number) =>
      t.app.addEntry({ kind: 'expense', tagId: 'seed-expense-food', amountMinor, date: D('2026-12-23'), memo: 'Tea' });
    const [a, b, plain] = [await add(100), await add(200), await add(300)];
    for (const e of [a, b]) await t.app.placeEntry(e.id, { acc: 10, lat: 12.3, lng: 65.4 });
    await t.app.deleteEntry(b.id);
    const before = t.app.getState().dataset.entries;
    expect(await t.app.removePlaces()).toBe(1); // live entries; the deleted one is cleared as well
    const db = await t.app.db();
    const stored = (await loadDataset(db)).entries;
    expect(JSON.stringify(stored)).not.toContain('"place"');
    expect(stored).toHaveLength(3);
    expect(stored.find((e) => e.id === a.id)).toMatchObject({ amountMinor: 100, memo: 'Tea' });
    expect(stored.find((e) => e.id === plain.id)).toEqual(plain);
    const snap = (await listSnapshots(db)).find((s) => s.reason === 'pre-remove-locations');
    await t.app.restoreSnapshot(snap?.id ?? '');
    expect(t.app.getState().dataset.entries.map(canonicalJson).sort()).toEqual(before.map(canonicalJson).sort());

    // A failure changes nothing, and is left to the page to report.
    const mid = t.app.getState().dataset.entries;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...a: Parameters<typeof put>) {
      if (this.name === 'entries') this.transaction.abort();
      return put.apply(this, a);
    };
    await expect(t.app.removePlaces()).rejects.toBeDefined();
    IDBObjectStore.prototype.put = put;
    await settle();
    expect(t.app.getState().alert).toBeNull();
    expect(t.app.getState().dataset.entries.map(canonicalJson).sort()).toEqual(mid.map(canonicalJson).sort());
  });
});

describe('addEntryHere', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('drops the place when Save Location was turned off while looking', async () => {
    const t = await freshWithTags();
    const found: PositionCallback[] = [];
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: (ok: PositionCallback) => found.push(ok) } });
    const fix = { coords: { latitude: 12.3, longitude: 65.4, accuracy: 10 } } as GeolocationPosition;
    const input = { kind: 'expense', tagId: 'seed-expense-food', amountMinor: 100, date: D('2026-12-23') } as const;
    await t.app.updateSettings({ saveLocation: true });
    for (const on of [false, true]) {
      const e = await addEntryHere(t.app, input, D('2026-12-23'));
      await settle();
      await t.app.updateSettings({ saveLocation: on });
      found.pop()?.(fix);
      await settle();
      expect(t.app.getState().dataset.entries.find((x) => x.id === e.id)?.place !== undefined).toBe(on);
      await t.app.updateSettings({ saveLocation: true });
    }
  });
});
