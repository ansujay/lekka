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
  reorderTags as reorderTagsOp,
  restoreDeleted,
  softDelete,
  splitSeries as splitSeriesOp,
  unarchiveTag as unarchiveTagOp,
  upsert,
  type EntryInput,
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
  readonly error: string | null;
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
  readonly mode: 'merge' | 'replace';
  readonly counts?: { tags: MergeCounts; entries: MergeCounts; series: MergeCounts };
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
    error: null,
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
  const readyPromise = new Promise<void>((res) => {
    resolveReady = res;
  });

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
      // First launch: ask once to be exempt from eviction (never blocks anything).
      if (boot.empty) void deps.requestPersistence?.();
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
      set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
    }
  }

  /** Re-reads everything (another tab changed data, or a write failed). */
  async function reload(): Promise<void> {
    const db = await dbPromise;
    const [dataset, boot] = await Promise.all([loadDataset(db), loadBoot(db)]);
    snapshotDay = boot.meta.lastDailySnapshotDay ?? snapshotDay;
    set({
      dataset,
      settings: boot.settings ?? state.settings,
      meta: boot.meta,
      firstRun: isEmpty(dataset),
      revision: state.revision + 1,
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
  }

  /** Before the first change of a day, remember the dataset as it was; write it after the commit, when idle. */
  function dailySnapshotTask(): (() => void) | null {
    if (state.status !== 'ready') return null;
    const today = clock.today();
    if (snapshotDay === today) return null;
    snapshotDay = today;
    const before = state.dataset;
    const settings = state.settings;
    if (isEmpty(before)) return null;
    return () =>
      schedule(() => {
        track(
          snapshot('daily', before, settings, today).catch(() => {
            // A missed snapshot is retried by the next day's first change.
          }),
        );
      });
  }

  /** An operation snapshot of the current data, taken before a bulk change. */
  async function opSnapshot(reason: SnapshotReason): Promise<void> {
    await readyPromise;
    if (isEmpty(state.dataset)) return;
    await snapshot(reason, state.dataset, state.settings);
  }

  // ---------- commits ----------

  function commit(changes: Changes): Promise<void> {
    const afterCommit = dailySnapshotTask();
    set({ dataset: upsert(state.dataset, changes), firstRun: false, revision: state.revision + 1 });
    const p = dbPromise.then((db) => putRecords(db, changes, 'strict'));
    p.then(
      () => {
        broadcast();
        afterCommit?.();
      },
      () => {
        set({ error: 'save-failed' });
        void reload().catch(() => undefined);
      },
    );
    return p;
  }

  function find<T extends { readonly id: string }>(list: readonly T[], id: string): T {
    const r = list.find((x) => x.id === id);
    if (!r) throw new RangeError(`No record ${id}`);
    return r;
  }

  // ---------- entries ----------

  function addEntry(input: EntryInput): Saving<Entry> {
    const e = newEntry(input, clock.now(), ids);
    return saving(e, commit({ entries: [e] }));
  }
  function editEntry(id: string, patch: Patch<Omit<EntryInput, 'kind'>>): Saving<Entry> {
    const e = editEntryOp(find(state.dataset.entries, id), patch, clock.now());
    return saving(e, commit({ entries: [e] }));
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
    const s = editSeriesOp(find(state.dataset.series, id), patch, clock.now());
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
    const r = splitSeriesOp(find(state.dataset.series, id), from, changes, clock.now(), ids);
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
    p.then(broadcast, () => set({ error: 'save-failed' }));
    return p;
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
      set({ dataset: upsert(state.dataset, { tags }), meta, firstRun: false, revision: state.revision + 1 });
      broadcast();
      void deps.requestPersistence?.();
    });
  }

  /** Restore a parsed backup. Merge (default) keeps settings; Replace takes them (decisions #10). */
  function restoreBackup(backup: BackupFileV1, mode: 'merge' | 'replace'): Promise<RestoreResult> {
    return serial(async () => {
      await opSnapshot('pre-restore');
      const db = await dbPromise;
      const meta = firstRunMeta();
      if (mode === 'merge') {
        const { mergeDatasets } = await import('../core/merge');
        const local = state.dataset;
        const res = mergeDatasets(local, { tags: backup.tags, entries: backup.entries, series: backup.series });
        const changed = <T extends { readonly id: string }>(before: readonly T[], after: readonly T[]): T[] => {
          const byId = new Map(before.map((r) => [r.id, r]));
          return after.filter((r) => byId.get(r.id) !== r);
        };
        const changes: Changes = {
          tags: changed(local.tags, res.dataset.tags),
          entries: changed(local.entries, res.dataset.entries),
          series: changed(local.series, res.dataset.series),
        };
        await bulkWrite(db, { changes, meta }, clock.now());
        set({ dataset: res.dataset, meta, firstRun: isEmpty(res.dataset), revision: state.revision + 1 });
        broadcast();
        return { mode, counts: res.counts };
      }
      const { replaceFromBackup } = await import('../core/backup');
      const { dataset, settings } = replaceFromBackup(backup, state.settings);
      await bulkWrite(db, { replace: true, changes: dataset, settings, meta }, clock.now());
      set({ dataset, settings, meta, firstRun: isEmpty(dataset), revision: state.revision + 1 });
      broadcast();
      return { mode };
    });
  }

  /** Replace the data with an internal snapshot's, after an operation snapshot. Settings stay. */
  function restoreSnapshot(id: string): Promise<void> {
    return serial(async () => {
      await opSnapshot('pre-restore');
      const db = await dbPromise;
      const mod = await loadSnapshots();
      const dataset = await mod.readSnapshotDataset(db, id);
      const meta = firstRunMeta();
      await bulkWrite(db, { replace: true, changes: dataset, meta }, clock.now());
      set({ dataset, meta, firstRun: isEmpty(dataset), revision: state.revision + 1 });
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
      await bulkWrite(db, { replace: true, settings, clearMeta: true }, clock.now());
      snapshotDay = undefined;
      set({ dataset: EMPTY_DATASET, settings, meta: {}, firstRun: true, revision: state.revision + 1 });
      broadcast();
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
    whenIdle: async (): Promise<void> => {
      while (background.size) await Promise.allSettled([...background]);
    },
    reload,
    clock,
    addEntry,
    editEntry,
    deleteEntry,
    restoreEntry,
    addSeries,
    editSeries,
    deleteSeries,
    restoreSeries,
    splitSeries,
    addTag,
    editTag,
    archiveTag,
    unarchiveTag,
    deleteTag,
    reorderTags,
    updateSettings,
    recordBackup,
    startFresh,
    restoreBackup,
    restoreSnapshot,
    deleteAll,
    noteFirstRun,
    /** Takes an operation snapshot now (the importer will use 'pre-import'). */
    opSnapshot,
  };
}
