import { useEffect, useState } from 'react';
import type { SnapshotReason } from '../../storage/schema';
import type { SnapshotSummary } from '../../storage/snapshots';
import { useApp, useAppState } from '../../state/react';
import { Sheet } from '../../ui/Sheet';
import { FIT_SHEET } from '../../ui/sheetMath';
import { formatDateTime, plural } from './operations';

const REASON: Record<SnapshotReason, string> = {
  daily: 'Daily',
  'pre-import': 'Before Import',
  'pre-restore': 'Before Restore',
  'pre-migration': 'Before App Update',
  'pre-delete-all': 'Before Delete All',
  'pre-remove-locations': 'Before Removing Locations',
};

const day = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

function title(s: SnapshotSummary): string {
  if (s.kind === 'daily' && s.day) {
    const [y, m, d] = s.day.split('-').map(Number);
    return `Start of ${day.format(new Date(y ?? 2000, (m ?? 1) - 1, d ?? 1))}`;
  }
  return REASON[s.reason];
}

/**
 * The last list read, for the session. Settings mounts again on each visit
 * and its scroll offset is put back before paint, so the list is shown at
 * once from here (then read again) rather than as a "Loading" line that grows
 * into the list under the restored offset and moves everything below it.
 */
let lastList: SnapshotSummary[] | null = null;

/** The snapshots, newest first; null until the first read. */
export function useSnapshots(): SnapshotSummary[] | null {
  const app = useApp();
  // Re-read when the data is replaced and whenever a snapshot is written.
  const revision = useAppState((s) => `${s.revision}/${s.snapshotRevision}`);
  const [list, setList] = useState<SnapshotSummary[] | null>(lastList);
  useEffect(() => {
    let live = true;
    void Promise.all([app.db(), import('../../storage/snapshots')])
      .then(([db, mod]) => mod.listSnapshots(db))
      .then(
        (l) => {
          lastList = l;
          if (live) setList(l);
        },
        () => {
          lastList = null;
          if (live) setList([]);
        },
      );
    return () => {
      live = false;
    };
  }, [app, revision]);
  return list;
}

/** Internal snapshots, newest first, each with Restore (BRIEF §7.6). */
export function SnapshotList({ onDone }: { readonly onDone: (message: string) => void }) {
  const app = useApp();
  const ready = useAppState((s) => s.status === 'ready');
  const list = useSnapshots();
  const [confirm, setConfirm] = useState<SnapshotSummary | null>(null);
  const [busy, setBusy] = useState(false);

  const restore = (): void => {
    if (!confirm) return;
    setBusy(true);
    app.restoreSnapshot(confirm.id).then(
      () => {
        setBusy(false);
        setConfirm(null);
        onDone('Snapshot restored. The data before it was kept as a snapshot too.');
      },
      () => {
        setBusy(false);
        setConfirm(null);
        onDone('Could not restore that snapshot. Nothing was changed.');
      },
    );
  };

  if (list === null) return <p className="group-footer">Loading snapshots…</p>;
  return (
    <>
      {list.length === 0 ? (
        <p className="group-footer">No snapshots yet. One is taken on each day you change something.</p>
      ) : (
        <ul className="group" aria-label="Snapshots">
          {list.map((s) => (
            <li key={s.id} className="group__row">
              <span className="row-text">
                <span>{title(s)}</span>
                <span className="row-text__sub">
                  {formatDateTime(s.createdAt)} · {plural(s.counts.entries, 'entry', 'entries')}
                </span>
              </span>
              <button
                type="button"
                className="btn-plain"
                disabled={!ready}
                aria-label={`Restore ${title(s)}, ${formatDateTime(s.createdAt)}`}
                onClick={() => setConfirm(s)}
              >
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}
      <Sheet open={confirm !== null} title="Restore Snapshot" onClose={() => !busy && setConfirm(null)} {...FIT_SHEET}>
        {confirm && (
          <>
            <p className="sheet-text">
              Replace the data on this device with “{title(confirm)}” ({formatDateTime(confirm.createdAt)},{' '}
              {plural(confirm.counts.entries, 'entry', 'entries')})?
            </p>
            <p className="sheet-text sheet-text--secondary">
              A snapshot of the current data is taken first, so this can be undone. Settings are not changed.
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
