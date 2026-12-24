// Backup, CSV export and backup-file reading, shared by Settings and the
// first-run screen. Lazy: none of this is on the boot path.
import { backupFileName, parseBackup, serializeBackup, type BackupError, type BackupFileV1 } from '../../core/backup';
import { csvFileNames, tagsCsv, transactionsCsv } from '../../core/csv';
import { isLocalDate, ymd } from '../../core/dates';
import type { App } from '../../state/app';
import { selectIndex } from '../../state/selectors';
import { deliverFiles, type DeliverOutcome } from './deliver';

/**
 * "Back up now". Builds the file synchronously from memory, then hands it to
 * the share sheet in the same task. lastBackupAt is recorded only when the
 * share resolved or a download started.
 */
export function backUpNow(app: App): Promise<DeliverOutcome> {
  const s = app.getState();
  // Never write a backup from a dataset that is still loading: it would look
  // complete and hold only part of the data.
  if (s.status !== 'ready') return Promise.resolve('failed');
  const exportedAt = app.clock.now();
  const text = serializeBackup(s.dataset, s.settings, exportedAt);
  const file = new File([text], backupFileName(app.clock.today()), { type: 'application/json' });
  return deliverFiles([file], text).then(async (outcome) => {
    if (outcome === 'shared' || outcome === 'downloaded') await app.recordBackup(exportedAt);
    return outcome;
  });
}

/** Excel needs a byte-order mark to read UTF-8 (emoji). */
const BOM = '\uFEFF';

/** "Export CSV": transactions and tags, two files. */
export function exportCsv(app: App): Promise<DeliverOutcome> {
  if (app.getState().status !== 'ready') return Promise.resolve('failed');
  const ix = selectIndex(app.getState());
  const today = app.clock.today();
  const names = csvFileNames(today);
  const tx = transactionsCsv(ix, today);
  const files = [
    new File([BOM + tx], names.transactions, { type: 'text/csv' }),
    new File([BOM + tagsCsv(ix)], names.tags, { type: 'text/csv' }),
  ];
  return deliverFiles(files, tx);
}

export function backupOutcomeMessage(o: DeliverOutcome): string {
  switch (o) {
    case 'shared':
      return 'Backup saved.';
    case 'downloaded':
      return 'Backup downloaded. Keep the file somewhere off this device.';
    case 'copied':
      return 'Sharing is not available here, so the backup was copied to the clipboard. Paste it into a note or file and keep it safe. It is not counted as a backup.';
    case 'cancelled':
      return 'Backup cancelled.';
    case 'failed':
      return 'Could not save the backup. Try again, or open Lekka in Safari and back up from there.';
  }
}

export function csvOutcomeMessage(o: DeliverOutcome): string {
  switch (o) {
    case 'shared':
      return 'CSV exported.';
    case 'downloaded':
      return 'CSV files downloaded.';
    case 'copied':
      return 'Sharing is not available here, so the transactions CSV was copied to the clipboard. Tags were not copied; open Lekka in Safari to export both files.';
    case 'cancelled':
      return 'Export cancelled.';
    case 'failed':
      return 'Could not export the CSV files.';
  }
}

export type ReadBackupResult = { ok: true; backup: BackupFileV1 } | { ok: false; message: string };

function errorMessage(errors: readonly BackupError[]): string {
  const first = errors[0];
  if (!first) return 'This file could not be read.';
  switch (first.code) {
    case 'notJson':
    case 'notLekka':
      return 'This is not a Lekka backup file.';
    case 'newerVersion':
      return 'This backup comes from a newer version of Lekka. Update the app, then try again.';
    case 'badVersion':
      return 'This backup file is damaged: its version is missing or invalid.';
    default:
      return `This backup file is damaged (${errors.length === 1 ? '1 problem' : `${errors.length} problems`}), so nothing was restored.`;
  }
}

/** Reads and validates a chosen file. Never throws. */
export async function readBackupFile(file: Blob): Promise<ReadBackupResult> {
  let text: string;
  try {
    text = await file.text();
  } catch {
    return { ok: false, message: 'This file could not be read.' };
  }
  const r = parseBackup(text);
  return r.ok ? { ok: true, backup: r.value } : { ok: false, message: errorMessage(r.errors) };
}

export function liveCounts(b: Pick<BackupFileV1, 'tags' | 'entries' | 'series'>): {
  tags: number;
  entries: number;
  series: number;
} {
  const live = (list: readonly { deletedAt?: number }[]): number => list.filter((r) => r.deletedAt === undefined).length;
  return { tags: live(b.tags), entries: live(b.entries), series: live(b.series) };
}

const dateTime = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatDateTime(ms: number): string {
  return dateTime.format(ms);
}

const dateOnly = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** A calendar date "YYYY-MM-DD" as the app shows dates ("23 Dec 2026"); anything else as given. */
export function formatCalendarDate(d: string): string {
  if (!isLocalDate(d)) return d;
  const { y, m, d: day } = ymd(d);
  return dateOnly.format(new Date(y, m - 1, day));
}

export function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
}
