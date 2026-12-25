// Shown instead of the import when Lekka already holds imported records. A
// second import is refused (docs/core-api.md §14.4): to import again, the
// user restores the snapshot taken before the first one.
import { useEffect, useState } from 'react';
import type { SnapshotSummary } from '../../storage/snapshots';
import { useApp, useAppState } from '../../state/react';
import { Sheet } from '../../ui/Sheet';
import { formatDateTime } from '../data/operations';
import { addedSinceSnapshot, plural } from './importView';

export function PriorImport({ count }: { readonly count: number }) {
  const app = useApp();
  const snapRev = useAppState((s) => s.snapshotRevision);
  const [snap, setSnap] = useState<SnapshotSummary | null | undefined>(undefined);
  // Entries and repeating items added by hand since the import: restoring removes them too.
  const [added, setAdded] = useState<{ entries: number; series: number } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let live = true;
    void Promise.all([app.db(), import('../../storage/snapshots')])
      .then(async ([db, mod]) => {
        const found = (await mod.listSnapshots(db)).find((s) => s.reason === 'pre-import') ?? null;
        const before = found ? await mod.readSnapshotDataset(db, found.id) : null;
        return { found, lost: before ? addedSinceSnapshot(app.getState().dataset, before) : null };
      })
      .then(
        ({ found, lost }) => {
          if (!live) return;
          setSnap(found);
          setAdded(lost);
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

  const lostCount = added ? added.entries + added.series : 0;

  return (
    <>
      <div className="callout import-callout" role="note" data-testid="import-prior">
        <p className="import-callout__title">Already Imported</p>
        <p>
          Lekka already holds {plural(count, 'record', 'records')} from a Nudget import. Importing again would double or
          cut parts of your history, so it is not offered.
        </p>
      </div>
      <p className="import__lead-text">
        To import again (for example from a newer export, or in another time zone), restore the snapshot taken just
        before the import, then import. Restoring removes the import <strong>and everything you have added or changed
        since</strong>, so back up first (Settings → Manage Data → Back Up Now) if any of that matters.
      </p>
      {snap === undefined ? (
        <p className="group-footer">Looking for the snapshot…</p>
      ) : snap === null ? (
        <p className="import__lead-text">
          The snapshot from before the import is no longer on this device. To start over, use Settings → Manage Data →
          Delete All Data (back up first), or restore a backup made before the import.
        </p>
      ) : (
        <div className="import__actions">
          <button type="button" className="btn btn--secondary btn--large" onClick={() => setConfirm(true)}>
            Restore the Pre-Import Snapshot
          </button>
          <p className="group-footer">
            Taken {formatDateTime(snap.createdAt)} · {plural(snap.counts.entries, 'entry', 'entries')}
            {lostCount > 0 ? ` · ${plural(lostCount, 'item', 'items')} added since would be removed` : ''}
          </p>
        </div>
      )}
      <p className="status-line" role="status" aria-live="polite">
        {message}
      </p>
      <Sheet open={confirm} title="Restore Snapshot" onClose={() => !busy && setConfirm(false)}>
        {snap && (
          <>
            <p className="sheet-text">
              Replace the data on this device with the snapshot from before the import ({formatDateTime(snap.createdAt)},{' '}
              {plural(snap.counts.entries, 'entry', 'entries')})?
            </p>
            <p className="sheet-text import-lose" role="alert" data-testid="import-restore-loss">
              {lostCount > 0
                ? `This also removes ${[
                    added && added.entries > 0 ? plural(added.entries, 'entry', 'entries') : '',
                    added && added.series > 0 ? plural(added.series, 'repeating item', 'repeating items') : '',
                  ]
                    .filter(Boolean)
                    .join(' and ')} you added after the import, and any other change made since. They do not come back when you import again.`
                : 'This removes the import and any change made since. Nothing was added by hand after the import.'}
            </p>
            <p className="sheet-text sheet-text--secondary">
              A snapshot of the current data is taken first (Settings → Snapshots), so this can be undone. Settings are
              not changed.
            </p>
            <div className="sheet-actions">
              <button type="button" className="btn btn--primary btn--large" disabled={busy} onClick={restore}>
                {busy ? 'Restoring…' : 'Restore Snapshot'}
              </button>
            </div>
          </>
        )}
      </Sheet>
    </>
  );
}
