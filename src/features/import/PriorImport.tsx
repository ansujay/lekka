// Shown instead of the import when Lekka already holds imported records. A
// second import is refused (docs/core-api.md §14.4): to import again, the
// user restores the snapshot taken before the first one.
import { useEffect, useState } from 'react';
import type { SnapshotSummary } from '../../storage/snapshots';
import { useApp, useAppState } from '../../state/react';
import { Sheet } from '../../ui/Sheet';
import { formatDateTime } from '../data/operations';
import { plural } from './importView';

export function PriorImport({ count }: { readonly count: number }) {
  const app = useApp();
  const snapRev = useAppState((s) => s.snapshotRevision);
  const [snap, setSnap] = useState<SnapshotSummary | null | undefined>(undefined);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let live = true;
    void Promise.all([app.db(), import('../../storage/snapshots')])
      .then(([db, mod]) => mod.listSnapshots(db))
      .then(
        (list) => {
          if (live) setSnap(list.find((s) => s.reason === 'pre-import') ?? null);
        },
        () => {
          if (live) setSnap(null);
        },
      );
    return () => {
      live = false;
    };
  }, [app, snapRev]);

  const restore = (): void => {
    if (!snap) return;
    setBusy(true);
    app.restoreSnapshot(snap.id).then(
      () => {
        setBusy(false);
        setConfirm(false);
        // The imported records are gone now: this screen gives way to the file picker.
      },
      () => {
        setBusy(false);
        setConfirm(false);
        setMessage('Could not restore the snapshot. Nothing was changed.');
      },
    );
  };

  return (
    <>
      <div className="callout import-callout" role="note" data-testid="import-prior">
        <p className="import-callout__title">Already imported</p>
        <p>
          Lekka already holds {plural(count, 'record', 'records')} from a Nudget import. Importing again would double or
          cut parts of your history, so it is not offered.
        </p>
      </div>
      <p className="import__lead-text">
        To import again (for example from a newer export, or in another time zone), restore the snapshot taken just
        before the import, then import. Anything entered since that import is lost, so back up first if it matters.
      </p>
      {snap === undefined ? (
        <p className="group-footer">Looking for the snapshot…</p>
      ) : snap === null ? (
        <p className="import__lead-text">
          The snapshot from before the import is no longer on this device. To start over, use Settings → Delete all data
          (back up first), or restore a backup made before the import.
        </p>
      ) : (
        <div className="import__actions">
          <button type="button" className="btn btn--secondary btn--large" onClick={() => setConfirm(true)}>
            Restore the pre-import snapshot
          </button>
          <p className="group-footer">
            Taken {formatDateTime(snap.createdAt)} · {plural(snap.counts.entries, 'entry', 'entries')}
          </p>
        </div>
      )}
      <p className="status-line" role="status" aria-live="polite">
        {message}
      </p>
      <Sheet open={confirm} title="Restore snapshot" onClose={() => !busy && setConfirm(false)}>
        {snap && (
          <>
            <p className="sheet-text">
              Replace the data on this device with the snapshot from before the import ({formatDateTime(snap.createdAt)},{' '}
              {plural(snap.counts.entries, 'entry', 'entries')})?
            </p>
            <p className="sheet-text sheet-text--secondary">
              A snapshot of the current data is taken first, so this can be undone. Settings are not changed.
            </p>
            <div className="sheet-actions">
              <button type="button" className="btn btn--primary btn--large" disabled={busy} onClick={restore}>
                {busy ? 'Restoring…' : 'Restore snapshot'}
              </button>
            </div>
          </>
        )}
      </Sheet>
    </>
  );
}
