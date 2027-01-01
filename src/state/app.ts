// The app's state and actions. One small external store (read with
// useSyncExternalStore) holds the whole dataset in memory, as BRIEF §3 asks.
//
// Every action applies a pure core op, updates memory at once (so the UI never
// waits), and writes the change durably in its own strict transaction. The
// returned promise resolves only after that transaction has committed.
import type { BackupFileV1 } from '../core/backup';
import type { Clock, IdGen } from '../core/clock';
import type { MergeCounts } from '../core/merge';
import {
  archiveTag as archiveTagOp,
  editEntry as editEntryOp,
  editSeries as editSeriesOp,
  editTag as editTagOp,
  newEntry,
  newSeries,
  newTag,
  placeEntry as placeEntryOp,
  reorderTags as reorderTagsOp,
  restoreDeleted,
  softDelete,
  splitSeries as splitSeriesOp,
  unarchiveTag as unarchiveTagOp,
  upsert,
  type EntryInput,
  type EntryPatch,
  type Patch,
  type SeriesInput,
} from '../core/ops';
import { canDeleteTag, seedTags } from '../core/tags';
import {
  defaultSettings,
  EMPTY_DATASET,
  type Dataset,
  type Entry,
  type Frequency,
  type Kind,
  type LocalDate,
  type Paise,
  type Place,
  type Series,
  type Settings,
  type Tag,
} from '../core/types';
import {
  bulkWrite,
  loadBoot,
  loadDataset,
  loadRecords,
  putMeta,
  putRecords,
  putSettings,
  type Changes,
  type Meta,
} from '../storage/repo';
import type { SnapshotReason } from '../storage/schema';
import type * as SnapshotsNs from '../storage/snapshots';

export type LoadStatus = 'loading' | 'tags' | 'ready' | 'error';

export interface AppState {
  /** 'tags': settings and tags are loaded (enough for the entry screen); 'ready': everything is. */
  readonly status: LoadStatus;
  readonly dataset: Dataset;
  /** Defaults (with an empty deviceId) until status leaves 'loading'. */
  readonly settings: Settings;
  readonly meta: Meta;
  /** The database holds no tags, entries or series: show the first-run choice. null until known. */
  readonly firstRun: boolean | null;
  /** Bumped on every change to `dataset`. Selectors memoise on it. */
  readonly revision: number;
  /** Bumped whenever an internal snapshot is written, so the snapshot list refreshes. */
  readonly snapshotRevision: number;
  /** Why the database could not be opened or read (status 'error'). */
  readonly error: string | null;
  /**
   * Something the user must be told, whatever screen they are on:
   * - 'save-failed': a change could not be written and has been taken back out of memory.
   * - 'stale': the database connection was closed under the app (an update in
   *   another window, or the browser closed it); nothing more can be saved until a reload.
   */
  readonly alert: 'save-failed' | 'stale' | null;
}

/** A pending durable write whose record is available synchronously. */
export type Saving<T> = Promise<T> & { readonly record: T };

export interface ChannelLike {
  postMessage(msg: unknown): void;
  addEventListener(type: 'message', fn: (ev: MessageEvent) => void): void;
  close(): void;
}

type SnapshotsModule = typeof SnapshotsNs;

export interface AppDeps {
  readonly openDb: () => Promise<IDBDatabase>;
  readonly clock: Clock;
  readonly ids: IdGen;
  /** BroadcastChannel('lekka') in the app; null in tests that do not need it. */
  readonly channel?: ChannelLike | null;
  /** Runs low-priority work later (idle callback in the app). */
  readonly schedule?: (fn: () => void) => void;
  readonly loadSnapshots?: () => Promise<SnapshotsModule>;
  readonly mark?: (name: string) => void;
  readonly requestPersistence?: () => Promise<unknown>;
}

export interface RestoreResult {
  /**
   * What was actually done. A Merge into a device with no data at all is
   * carried out as a Replace, so that the backup's settings arrive too.
   */
  readonly mode: 'merge' | 'replace';
  readonly counts?: {
    tags: MergeCounts;
    entries: MergeCounts;
    series: MergeCounts;
  };
}

function isEmpty(ds: Dataset): boolean {
  return ds.tags.length === 0 && ds.entries.length === 0 && ds.series.length === 0;
}

function saving<T>(record: T, p: Promise<void>): Saving<T> {
  return Object.assign(
    p.then(() => record),
    { record },
  );
}

const defaultSchedule = (fn: () => void): void => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(() => fn(), { timeout: 5000 });
  else setTimeout(fn, 200);
};

export type App = ReturnType<typeof createApp>;

export function createApp(deps: AppDeps) {
  const { clock, ids } = deps;
  const schedule = deps.schedule ?? defaultSchedule;
  const loadSnapshots = deps.loadSnapshots ?? (() => import('../storage/snapshots'));
  const mark = deps.mark ?? (() => undefined);
  const tabId = ids();

  let state: AppState = {
    status: 'loading',
    dataset: EMPTY_DATASET,
    settings: defaultSettings(''),
    meta: {},
    firstRun: null,
    revision: 0,
    snapshotRevision: 0,
    error: null,
    alert: null,
  };
  const listeners = new Set<() => void>();

  function set(patch: Partial<AppState>): void {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  }

  let resolveDb!: (db: IDBDatabase) => void;
  let rejectDb!: (e: unknown) => void;
  const dbPromise = new Promise<IDBDatabase>((res, rej) => {
    resolveDb = res;
    rejectDb = rej;
  });
  dbPromise.catch(() => undefined);
  let resolveReady!: () => void;
  let rejectReady!: (e: unknown) => void;
  const readyPromise = new Promise<void>((res, rej) => {
    resolveReady = res;
    rejectReady = rej;
  });
  readyPromise.catch(() => undefined);

  /** Local date of the last daily snapshot, so only the first change of a day takes one. */
  let snapshotDay: string | undefined;
  /** Serialises bulk operations so two never interleave. */
  let bulkChain: Promise<unknown> = Promise.resolve();
  let booted = false;
  /** Background work in flight (daily snapshots), for whenIdle(). */
  const background = new Set<Promise<unknown>>();
  function track(p: Promise<unknown>): void {
    background.add(p);
    void p.finally(() => background.delete(p));
  }

  /** Writes of records and settings that have not finished, for savesDone(). */
  const writes = new Set<Promise<unknown>>();
  function trackWrite(p: Promise<unknown>): void {
    writes.add(p);
    const done = (): void => void writes.delete(p);
    p.then(done, done);
  }

  // ---------- optimistic changes ----------
  //
  // Memory is updated before the write commits. Whenever memory is rebuilt from
  // the database (a reload, or a bulk operation), the changes that the rebuild
  // could not have seen are applied again on top, so a save made at that
  // moment never vanishes from the screen while sitting safely in the database.

  /** Changes applied to memory whose transaction has not finished yet, oldest first. */
  const inflight = new Set<Changes>();
  const failed = new WeakSet<Changes>();
  const logs = new Set<Changes[]>();

  /** Starts recording commits. `includeInflight` also takes those already under way. */
  function openLog(includeInflight: boolean): { replay(ds: Dataset): Dataset } {
    const log: Changes[] = includeInflight ? [...inflight] : [];
    logs.add(log);
    return {
      replay(ds) {
        logs.delete(log);
        let out = ds;
        for (const c of log) if (!failed.has(c)) out = upsert(out, c);
        return out;
      },
    };
  }

  function broadcast(): void {
    try {
      deps.channel?.postMessage({ type: 'changed', from: tabId });
    } catch {
      // Another tab will see the change on its next launch.
    }
  }

  deps.channel?.addEventListener('message', (ev: MessageEvent) => {
    const msg = ev.data as { type?: unknown; from?: unknown } | null;
    if (msg && msg.type === 'changed' && msg.from !== tabId && state.status === 'ready') void reload();
  });

  async function bootstrap(): Promise<void> {
    if (booted) return readyPromise;
    booted = true;
    try {
      const db = await deps.openDb();
      // The connection closes itself when another window upgrades the database
      // (storage/idb.ts), and the browser can close it too. Either way no write
      // can succeed any more: say so at once instead of failing save by save.
      const stale = (): void => set({ alert: 'stale' });
      db.addEventListener('versionchange', stale);
      db.addEventListener('close', stale);
      resolveDb(db);
      const boot = await loadBoot(db);
      let settings = boot.settings;
      if (!settings) {
        settings = defaultSettings(ids());
        void putSettings(db, settings).catch(() => undefined);
      }
      snapshotDay = boot.meta.lastDailySnapshotDay;
      set({
        status: 'tags',
        settings,
        meta: boot.meta,
        firstRun: boot.empty,
        dataset: upsert({ ...state.dataset, tags: boot.tags }, { tags: state.dataset.tags }),
        revision: state.revision + 1,
      });
      mark('lekka-tags-ready');
      // Ask to be exempt from eviction (never blocks anything; no prompt in
      // Safari or Chrome). At once on a first launch; otherwise when idle,
      // because the browser's answer is a heuristic that can change once the
      // app is installed or used more (docs/verification.md §1).
      if (boot.empty) void deps.requestPersistence?.();
      else schedule(() => void deps.requestPersistence?.());
      const rec = await loadRecords(db);
      // Keep any change made in memory while the records were loading.
      const dataset = upsert(
        { tags: state.dataset.tags, entries: rec.entries, series: rec.series },
        { entries: state.dataset.entries, series: state.dataset.series },
      );
      set({ status: 'ready', dataset, revision: state.revision + 1 });
      mark('lekka-data-ready');
      resolveReady();
    } catch (e) {
      rejectDb(e);
      // Bulk operations wait for the data: fail them instead of leaving them hanging.
      rejectReady(e);
      set({
        status: 'error',
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  /**
   * Re-reads everything (another tab changed data, or a write failed). Queued
   * with the bulk operations so that it never interleaves with one.
   */
  function reload(): Promise<void> {
    return serial(async () => {
      const db = await dbPromise;
      const log = openLog(true);
      let loaded: Dataset;
      let boot: Awaited<ReturnType<typeof loadBoot>>;
      try {
        [loaded, boot] = await Promise.all([loadDataset(db), loadBoot(db)]);
      } catch (e) {
        log.replay(EMPTY_DATASET);
        throw e;
      }
      const dataset = log.replay(loaded);
      snapshotDay = boot.meta.lastDailySnapshotDay ?? snapshotDay;
      set({
        dataset,
        settings: boot.settings ?? state.settings,
        meta: boot.meta,
        firstRun: isEmpty(dataset),
        revision: state.revision + 1,
      });
    });
  }

  // ---------- snapshots ----------

  async function snapshot(reason: SnapshotReason, dataset: Dataset, settings: Settings, day?: string): Promise<void> {
    const db = await dbPromise;
    const mod = await loadSnapshots();
    await mod.writeSnapshot(db, {
      kind: reason === 'daily' ? 'daily' : 'op',
      reason,
      dataset,
      settings,
      now: clock.now(),
      ...(day ? { day } : {}),
    });
    set({ snapshotRevision: state.snapshotRevision + 1 });
  }

  /** Before the first change of a day, remember the dataset as it was; write it after the commit, when idle. */
  function dailySnapshotTask(): { run(): void; cancel(): void } | null {
    if (state.status !== 'ready') return null;
    const today = clock.today();
    if (snapshotDay === today) return null;
    const previous = snapshotDay;
    snapshotDay = today;
    const before = state.dataset;
    const settings = state.settings;
    if (isEmpty(before)) return null;
    // If the save or the snapshot fails, the next change of the day tries again.
    const cancel = (): void => {
      if (snapshotDay === today) snapshotDay = previous;
    };
    return {
      cancel,
      run: () =>
        schedule(() => {
          track(snapshot('daily', before, settings, today).catch(cancel));
        }),
    };
  }

  /** An operation snapshot of the current data, taken before a bulk change. */
  async function opSnapshot(reason: SnapshotReason): Promise<void> {
    await readyPromise;
    if (isEmpty(state.dataset)) return;
    await snapshot(reason, state.dataset, state.settings);
  }

  // ---------- commits ----------

  /**
   * A failed write must never pass silently (BRIEF §8). The change is taken
   * back out of memory by re-reading the database, the returned promise
   * rejects, and `alert` makes the app say so on whatever screen is showing.
   */
  function saveFailed(quiet = false): void {
    if (!quiet && state.alert === null) set({ alert: 'save-failed' });
    void reload().catch(() => {
      // Not even a read works: the connection is gone. Memory may now hold
      // changes that are not stored, so the app must be reloaded.
      set({ alert: 'stale' });
    });
  }

  /** `quiet`: a failure is undone but raises no alert (an extra nobody is waiting for, or the caller reports it). */
  function commit(changes: Changes, quiet = false): Promise<void> {
    const daily = dailySnapshotTask();
    inflight.add(changes);
    for (const log of logs) log.push(changes);
    set({
      dataset: upsert(state.dataset, changes),
      firstRun: false,
      revision: state.revision + 1,
    });
    const p = dbPromise.then((db) => putRecords(db, changes, 'strict'));
    trackWrite(p);
    p.then(
      () => {
        inflight.delete(changes);
        broadcast();
        daily?.run();
      },
      () => {
        inflight.delete(changes);
        failed.add(changes);
        daily?.cancel();
        saveFailed(quiet);
      },
    );
    return p;
  }

  function find<T extends { readonly id: string }>(list: readonly T[], id: string): T {
    const r = list.find((x) => x.id === id);
    if (!r) throw new RangeError(`No record ${id}`);
    return r;
  }

  /**
   * For edits: a record deleted meanwhile (in another tab, or by a restore)
   * must not be written to, and above all not split, which would copy a live
   * series out of a deleted one. Undo (restore) uses `find`.
   */
  function findLive<T extends { readonly id: string; readonly deletedAt?: number }>(list: readonly T[], id: string): T {
    const r = find(list, id);
    if (r.deletedAt !== undefined) throw new RangeError(`Record ${id} was deleted`);
    return r;
  }

  // ---------- entries ----------

  function addEntry(input: EntryInput): Saving<Entry> {
    const e = newEntry(input, clock.now(), ids);
    return saving(e, commit({ entries: [e] }));
  }
  function editEntry(id: string, patch: EntryPatch): Saving<Entry> {
    const e = editEntryOp(findLive(state.dataset.entries, id), patch, clock.now());
    return saving(e, commit({ entries: [e] }));
  }
  /**
   * Adds where an entry was made, once the device has found it. The entry may
   * have been deleted or replaced by a restore meanwhile: then there is
   * nothing to do. Queued behind bulk operations and reloads, so that it can
   * never write back an entry that one of them is taking away.
   */
  function placeEntry(id: string, place: Place): Promise<void> {
    return serial(async () => {
      const e = state.dataset.entries.find((x) => x.id === id);
      if (!e || e.deletedAt !== undefined) return;
      await commit({ entries: [placeEntryOp(e, place, clock.now())] }, true);
    });
  }
  function deleteEntry(id: string): Saving<Entry> {
    const e = softDelete(find(state.dataset.entries, id), clock.now());
    return saving(e, commit({ entries: [e] }));
  }
  function restoreEntry(id: string): Saving<Entry> {
    const e = restoreDeleted(find(state.dataset.entries, id), clock.now());
    return saving(e, commit({ entries: [e] }));
  }

  // ---------- series ----------

  function addSeries(input: SeriesInput): Saving<Series> {
    const s = newSeries(input, clock.now(), ids);
    return saving(s, commit({ series: [s] }));
  }
  function editSeries(id: string, patch: Patch<Omit<SeriesInput, 'kind'>>): Saving<Series> {
    const s = editSeriesOp(findLive(state.dataset.series, id), patch, clock.now());
    return saving(s, commit({ series: [s] }));
  }
  function deleteSeries(id: string): Saving<Series> {
    const s = softDelete(find(state.dataset.series, id), clock.now());
    return saving(s, commit({ series: [s] }));
  }
  function restoreSeries(id: string): Saving<Series> {
    const s = restoreDeleted(find(state.dataset.series, id), clock.now());
    return saving(s, commit({ series: [s] }));
  }
  function splitSeries(
    id: string,
    from: LocalDate,
    changes: { amountMinor?: Paise; frequency?: Frequency },
  ): Saving<{ ended: Series | null; created: Series | null; edited?: Series }> {
    const r = splitSeriesOp(findLive(state.dataset.series, id), from, changes, clock.now(), ids);
    const list = [r.ended, r.created, r.edited].filter((x): x is Series => !!x);
    return saving(r, commit({ series: list }));
  }

  /**
   * Edit Transaction's "From a date onward" (BRIEF §7.5): `patch` holds the
   * edits that apply to the whole series (tag, memo, split, dates) and
   * `changes` the amount/frequency that apply from `from`. One commit, so the
   * old series' end and the new series arrive together.
   */
  function editSeriesFrom(
    id: string,
    patch: Patch<Omit<SeriesInput, 'kind' | 'amountMinor' | 'frequency'>>,
    from: LocalDate,
    changes: { amountMinor?: Paise; frequency?: Frequency },
  ): Saving<{ ended: Series | null; created: Series | null; edited?: Series }> {
    const now = clock.now();
    const whole = editSeriesOp(findLive(state.dataset.series, id), patch, now);
    const r = splitSeriesOp(whole, from, changes, now, ids);
    const list = [r.ended, r.created, r.edited].filter((x): x is Series => !!x);
    return saving(r, commit({ series: list }));
  }

  // ---------- tags ----------

  function addTag(input: { name: string; kind: Kind; emoji?: string }): Saving<Tag> {
    const t = newTag(input, state.dataset.tags, clock.now(), ids);
    return saving(t, commit({ tags: [t] }));
  }
  function editTag(id: string, patch: { name?: string | undefined; emoji?: string | undefined }): Saving<Tag> {
    const t = editTagOp(find(state.dataset.tags, id), patch, clock.now());
    return saving(t, commit({ tags: [t] }));
  }
  function archiveTag(id: string): Saving<Tag> {
    const t = archiveTagOp(find(state.dataset.tags, id), clock.now());
    return saving(t, commit({ tags: [t] }));
  }
  function unarchiveTag(id: string): Saving<Tag> {
    const t = unarchiveTagOp(find(state.dataset.tags, id), clock.now());
    return saving(t, commit({ tags: [t] }));
  }
  /** Permanent delete (a tombstone), only for a tag nothing live points to (§7.2). */
  function deleteTag(id: string): Saving<Tag> {
    if (!canDeleteTag(state.dataset, id)) throw new RangeError('Tag is in use');
    const t = softDelete(find(state.dataset.tags, id), clock.now());
    return saving(t, commit({ tags: [t] }));
  }
  function reorderTags(kind: Kind, orderedIds: readonly string[]): Saving<Tag[]> {
    const changed = reorderTagsOp(state.dataset.tags, kind, orderedIds, clock.now());
    return saving(changed, commit({ tags: changed }));
  }

  // ---------- settings ----------

  function updateSettings(patch: Partial<Omit<Settings, 'deviceId'>>): Promise<void> {
    const settings: Settings = { ...state.settings, ...patch };
    set({ settings });
    const p = dbPromise.then((db) => putSettings(db, settings));
    trackWrite(p);
    // On failure the reload puts the stored settings back (for example, a
    // backup time that was never recorded must not look recorded).
    p.then(broadcast, () => saveFailed());
    return p;
  }

  function dismissAlert(): void {
    if (state.alert === 'save-failed') set({ alert: null });
  }

  /** Only after a share resolved or a download started (docs/verification.md §2). */
  function recordBackup(at: number): Promise<void> {
    return updateSettings({ lastBackupAt: at });
  }

  // ---------- bulk operations ----------

  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = bulkChain.then(fn, fn);
    bulkChain = run.catch(() => undefined);
    return run;
  }

  function firstRunMeta(): Meta {
    return state.meta.firstRunAt === undefined ? { ...state.meta, firstRunAt: clock.now() } : state.meta;
  }

  /** "Start fresh": the seed tags (decisions #11), relaxed bulk write then a strict seal. */
  function startFresh(): Promise<void> {
    return serial(async () => {
      await readyPromise;
      const db = await dbPromise;
      const have = new Set(state.dataset.tags.map((t) => t.id));
      const tags = seedTags().filter((t) => !have.has(t.id));
      const meta = firstRunMeta();
      await bulkWrite(db, { changes: { tags }, meta }, clock.now());
      set({
        dataset: upsert(state.dataset, { tags }),
        meta,
        firstRun: false,
        revision: state.revision + 1,
      });
      broadcast();
      void deps.requestPersistence?.();
    });
  }

  /**
   * Replaces every record in one transaction. Returns the dataset for memory:
   * the new records plus any edit saved while the write was under way (such an
   * edit is committed after the replace, so it is in the database too).
   */
  async function replaceAll(
    db: IDBDatabase,
    dataset: Dataset,
    extra: { settings?: Settings; meta?: Meta; clearMeta?: boolean },
  ): Promise<Dataset> {
    const log = openLog(false);
    try {
      await bulkWrite(db, { replace: true, changes: dataset, ...extra }, clock.now());
    } catch (e) {
      log.replay(EMPTY_DATASET);
      throw e;
    }
    return log.replay(dataset);
  }

  /** Restore a parsed backup. Merge (default) keeps settings; Replace takes them (decisions #10). */
  function restoreBackup(backup: BackupFileV1, mode: 'merge' | 'replace'): Promise<RestoreResult> {
    return serial(async () => {
      await opSnapshot('pre-restore');
      const db = await dbPromise;
      const meta = firstRunMeta();
      // A device with no data at all has nothing to merge with and no settings
      // worth keeping: restore everything, settings included (decisions #10).
      if (mode === 'merge' && !isEmpty(state.dataset)) {
        const { mergeDatasets } = await import('../core/merge');
        const local = state.dataset;
        const res = mergeDatasets(local, {
          tags: backup.tags,
          entries: backup.entries,
          series: backup.series,
        });
        const changed = <T extends { readonly id: string }>(before: readonly T[], after: readonly T[]): T[] => {
          const byId = new Map(before.map((r) => [r.id, r]));
          return after.filter((r) => byId.get(r.id) !== r);
        };
        const changes: Changes = {
          tags: changed(local.tags, res.dataset.tags),
          entries: changed(local.entries, res.dataset.entries),
          series: changed(local.series, res.dataset.series),
        };
        const log = openLog(false);
        try {
          await bulkWrite(db, { changes, meta }, clock.now());
        } catch (e) {
          log.replay(EMPTY_DATASET);
          throw e;
        }
        const dataset = log.replay(res.dataset);
        set({
          dataset,
          meta,
          firstRun: isEmpty(dataset),
          revision: state.revision + 1,
        });
        broadcast();
        return { mode: 'merge', counts: res.counts };
      }
      const { replaceFromBackup } = await import('../core/backup');
      const replaced = replaceFromBackup(backup, state.settings);
      const dataset = await replaceAll(db, replaced.dataset, {
        settings: replaced.settings,
        meta,
      });
      set({
        dataset,
        settings: replaced.settings,
        meta,
        firstRun: isEmpty(dataset),
        revision: state.revision + 1,
      });
      broadcast();
      return { mode: 'replace' };
    });
  }

  /** Replace the data with an internal snapshot's, after an operation snapshot. Settings stay. */
  function restoreSnapshot(id: string): Promise<void> {
    return serial(async () => {
      await opSnapshot('pre-restore');
      const db = await dbPromise;
      const mod = await loadSnapshots();
      const restored = await mod.readSnapshotDataset(db, id);
      const meta = firstRunMeta();
      const dataset = await replaceAll(db, restored, { meta });
      set({
        dataset,
        meta,
        firstRun: isEmpty(dataset),
        revision: state.revision + 1,
      });
      broadcast();
    });
  }

  /**
   * "Delete all data": an operation snapshot first, then the records, settings
   * and meta go. The snapshot store is kept, so the deletion can be undone from
   * the snapshot list.
   */
  function deleteAll(): Promise<void> {
    return serial(async () => {
      await opSnapshot('pre-delete-all');
      const db = await dbPromise;
      const settings = defaultSettings(state.settings.deviceId || ids());
      const dataset = await replaceAll(db, EMPTY_DATASET, {
        settings,
        clearMeta: true,
      });
      snapshotDay = undefined;
      set({
        dataset,
        settings,
        meta: {},
        firstRun: isEmpty(dataset),
        revision: state.revision + 1,
      });
      broadcast();
    });
  }

  /**
   * "Remove Saved Locations": takes the place off every entry, deleted ones
   * too, in one transaction. An operation snapshot comes first, so a mistake
   * can be undone from Snapshots. Resolves to how many live entries changed.
   */
  function removePlaces(): Promise<number> {
    return serial(async () => {
      await opSnapshot('pre-remove-locations');
      const now = clock.now();
      const entries = state.dataset.entries
        .filter((e) => e.place !== undefined)
        .map((e) => editEntryOp(e, { place: undefined }, now));
      if (entries.length > 0) await commit({ entries }, true); // the page reports a failure
      return entries.filter((e) => e.deletedAt === undefined).length;
    });
  }

  /**
   * Commits a reviewed Nudget import (BRIEF §9.3). `plan` is the import's
   * commit plan (core importAdditions, passed in so the importer stays out of
   * the initial bundle). It is called against the data as it stands: first to
   * refuse a repeat before anything is written, then again after the
   * pre-import snapshot, immediately before the write. The snapshot is taken
   * even when the device holds no data, so "restore the pre-import snapshot"
   * is always the way to undo or redo an import. The additions are written in
   * one relaxed transaction sealed by a strict one, so a failure leaves the
   * data untouched.
   */
  function commitImport<P extends { readonly additions: Dataset; readonly refused: boolean }>(
    plan: (existing: Dataset, now: number) => P,
  ): Promise<P> {
    return serial(async () => {
      await readyPromise;
      const now = clock.now();
      const first = plan(state.dataset, now);
      if (first.refused) return first;
      await snapshot('pre-import', state.dataset, state.settings);
      const db = await dbPromise;
      const result = plan(state.dataset, now);
      if (result.refused) return result;
      const meta = firstRunMeta();
      const next = upsert(state.dataset, result.additions);
      const log = openLog(false);
      try {
        await bulkWrite(db, { changes: result.additions, meta }, now);
      } catch (e) {
        log.replay(EMPTY_DATASET);
        throw e;
      }
      const dataset = log.replay(next);
      set({
        dataset,
        meta,
        firstRun: isEmpty(dataset),
        revision: state.revision + 1,
      });
      broadcast();
      void deps.requestPersistence?.();
      return result;
    });
  }

  /** Records a choice on the first-run screen that adds no data (kept for the reminder baseline). */
  async function noteFirstRun(): Promise<void> {
    const meta = firstRunMeta();
    if (meta === state.meta) return;
    set({ meta });
    await putMeta(await dbPromise, meta);
  }

  return {
    getState: (): AppState => state,
    subscribe(l: () => void): () => void {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    bootstrap,
    /** Resolves once entries and series are loaded. */
    whenReady: (): Promise<void> => readyPromise,
    db: (): Promise<IDBDatabase> => dbPromise,
    /** Resolves when scheduled background work that has started has finished (tests). */
    /** Resolves once every change made so far is stored (or has failed), so a reload loses nothing. */
    savesDone: async (): Promise<void> => {
      while (writes.size) await Promise.allSettled([...writes]);
      await bulkChain.catch(() => undefined);
    },
    whenIdle: async (): Promise<void> => {
      while (background.size) await Promise.allSettled([...background]);
    },
    reload,
    clock,
    addEntry,
    editEntry,
    placeEntry,
    deleteEntry,
    restoreEntry,
    addSeries,
    editSeries,
    deleteSeries,
    restoreSeries,
    splitSeries,
    editSeriesFrom,
    addTag,
    editTag,
    archiveTag,
    unarchiveTag,
    deleteTag,
    reorderTags,
    updateSettings,
    dismissAlert,
    recordBackup,
    startFresh,
    restoreBackup,
    restoreSnapshot,
    deleteAll,
    removePlaces,
    noteFirstRun,
    commitImport,
    /** Takes an operation snapshot now, unless there is no data. */
    opSnapshot,
  };
}
