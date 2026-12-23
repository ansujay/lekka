// Selectors over AppState. Derived data is memoised on the data revision so a
// view recomputes only when the dataset actually changed.
import { buildIndex, type DatasetIndex } from '../core/index-data';
import type { Dataset, EpochMs, Settings } from '../core/types';
import type { AppState } from './app';

/** Memoises `fn` on `state.revision` (one cached value). */
export function memoByRevision<T>(fn: (s: AppState) => T): (s: AppState) => T {
  let rev = -1;
  let value: T;
  return (s) => {
    if (s.revision !== rev) {
      value = fn(s);
      rev = s.revision;
    }
    return value;
  };
}

export const selectIndex: (s: AppState) => DatasetIndex = memoByRevision((s) => buildIndex(s.dataset));

const DAY_MS = 86_400_000;
export const BACKUP_REMINDER_DAYS = 7;
export const BACKUP_REMINDER_ENTRIES = 50;

export interface BackupStatus {
  /** Whole days since the last backup, or null if never backed up. */
  readonly daysSinceBackup: number | null;
  /** Live entries created since the last backup (all of them if never). */
  readonly newEntries: number;
  /** Prompt the user: 7 days or 50 new entries, whichever comes first (BRIEF §8). */
  readonly due: boolean;
}

/**
 * Backup reminder logic. With no backup yet, the 7 days count from the first
 * run. Nothing is due while there is no data. This is a pure function; the
 * Transactions screen must not show its result at launch (BRIEF §7.1).
 */
export function backupStatus(
  ds: Dataset,
  settings: Settings,
  firstRunAt: EpochMs | undefined,
  now: EpochMs,
): BackupStatus {
  const last = settings.lastBackupAt;
  let newEntries = 0;
  for (const e of ds.entries) if (e.deletedAt === undefined && (last === null || e.createdAt > last)) newEntries++;
  const hasData = ds.entries.some((e) => e.deletedAt === undefined) || ds.series.some((s) => s.deletedAt === undefined);
  const since = last ?? firstRunAt;
  const days = since === undefined ? 0 : Math.max(0, Math.floor((now - since) / DAY_MS));
  return {
    daysSinceBackup: last === null ? null : Math.max(0, Math.floor((now - last) / DAY_MS)),
    newEntries,
    due: hasData && (days >= BACKUP_REMINDER_DAYS || newEntries >= BACKUP_REMINDER_ENTRIES),
  };
}

const backupMemo = new WeakMap<Dataset, { key: string; value: BackupStatus }>();

/** Memoised `backupStatus` for a state and day (re-evaluates when the data, settings or day change). */
export function selectBackupStatus(s: AppState, now: EpochMs): BackupStatus {
  const key = `${s.settings.lastBackupAt}|${s.meta.firstRunAt}|${Math.floor(now / DAY_MS)}`;
  const hit = backupMemo.get(s.dataset);
  if (hit && hit.key === key) return hit.value;
  const value = backupStatus(s.dataset, s.settings, s.meta.firstRunAt, now);
  backupMemo.set(s.dataset, { key, value });
  return value;
}

/** "today", "yesterday", "N days ago", or "never". */
export function lastBackupText(days: number | null): string {
  if (days === null) return 'Never';
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return `${days} days ago`;
}
