import { useId, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import type { BackupFileV1 } from '../../core/backup';
import type { RestoreResult } from '../../state/app';
import { useApp, useAppState } from '../../state/react';
import { Sheet } from '../../ui/Sheet';
import { FIT_SHEET } from '../../ui/sheetMath';
import { formatDateTime, liveCounts, plural, readBackupFile } from './operations';

function resultMessage(r: RestoreResult): string {
  if (r.mode === 'replace' || !r.counts) return 'Restored. This device now holds the backup’s data and settings.';
  const { tags, entries, series } = r.counts;
  const added = tags.added + entries.added + series.added;
  const updated = tags.updated + entries.updated + series.updated;
  if (added === 0 && updated === 0) return 'Restored. Everything in the backup was already on this device.';
  return `Restored: ${plural(added, 'record', 'records')} added, ${updated.toLocaleString('en-IN')} updated.`;
}

/**
 * "Restore from backup": file picker, then a summary with Merge (default) or
 * Replace everything. An operation snapshot is taken before either.
 */
export function RestoreButton({
  className,
  children,
  onDone,
}: {
  readonly className: string;
  readonly children: ReactNode;
  readonly onDone: (message: string) => void;
}) {
  const app = useApp();
  const ready = useAppState((s) => s.status === 'ready');
  // Nothing on this device: there is nothing to merge with, so no choice to make.
  const emptyDevice = useAppState((s) => s.firstRun === true);
  const input = useRef<HTMLInputElement>(null);
  const [backup, setBackup] = useState<BackupFileV1 | null>(null);
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = useId();

  const onFile = (e: ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void readBackupFile(file).then((r) => {
      if (r.ok) {
        setMode('merge');
        setError(null);
        setBackup(r.backup);
      } else onDone(r.message);
    });
  };

  const close = (): void => {
    if (!busy) setBackup(null);
  };

  const restore = (): void => {
    if (!backup) return;
    setBusy(true);
    setError(null);
    app.restoreBackup(backup, mode).then(
      (r) => {
        setBusy(false);
        setBackup(null);
        onDone(resultMessage(r));
      },
      () => {
        setBusy(false);
        setError('The restore failed and nothing was changed. Try again.');
      },
    );
  };

  const counts = backup ? liveCounts(backup) : null;
  return (
    <>
      <button type="button" className={className} disabled={!ready} onClick={() => input.current?.click()}>
        {children}
      </button>
      <input
        ref={input}
        type="file"
        accept=".json,application/json,text/plain"
        hidden
        aria-label="Choose a backup file"
        data-testid="restore-file"
        onChange={onFile}
      />
      <Sheet open={backup !== null} title="Restore backup" onClose={close} {...FIT_SHEET}>
        {backup && counts && (
          <>
            <p className="sheet-text">
              Backup from {formatDateTime(backup.exportedAt)}: {plural(counts.entries, 'entry', 'entries')},{' '}
              {plural(counts.series, 'repeating item', 'repeating items')} and {plural(counts.tags, 'tag', 'tags')}.
            </p>
            {emptyDevice ? (
              <p className="sheet-text sheet-text--secondary">
                This device has no data yet, so the backup’s data and settings are restored as they are.
              </p>
            ) : (
              <>
                <fieldset className="group">
                  <legend className="sr-only">How to restore</legend>
                  <label className="choice-row group__row">
                    <input type="radio" name={name} checked={mode === 'merge'} onChange={() => setMode('merge')} />
                    <span className="row-text">
                      <span>Merge</span>
                      <span className="row-text__sub">
                        Combine with the data on this device. The newer version of each record wins; nothing is
                        duplicated. Settings stay as they are.
                      </span>
                    </span>
                  </label>
                  <label className="choice-row group__row">
                    <input type="radio" name={name} checked={mode === 'replace'} onChange={() => setMode('replace')} />
                    <span className="row-text">
                      <span>Replace everything</span>
                      <span className="row-text__sub">
                        Use only the backup’s data and settings. What is on this device now is replaced.
                      </span>
                    </span>
                  </label>
                </fieldset>
                <p className="sheet-text sheet-text--secondary">
                  A snapshot of the current data is taken first, so this can be undone from Settings.
                </p>
              </>
            )}
            {error && (
              <p className="sheet-error" role="alert">
                {error}
              </p>
            )}
            <div className="sheet-actions">
              <button type="button" className="btn btn--primary btn--large" disabled={busy} onClick={restore}>
                {busy
                  ? 'Restoring…'
                  : emptyDevice
                    ? 'Restore backup'
                    : mode === 'merge'
                      ? 'Merge backup'
                      : 'Replace everything'}
              </button>
            </div>
          </>
        )}
      </Sheet>
    </>
  );
}
