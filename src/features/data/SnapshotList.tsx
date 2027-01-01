import { useEffect, useState } from 'react';
import type { SnapshotSummary } from '../../storage/snapshots';
import { useApp, useAppState } from '../../state/react';
import { Sheet } from '../../ui/Sheet';
import { FIT_SHEET } from '../../ui/sheetMath';
import { plural } from './operations';
import { snapshotText } from './snapshotText';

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

  const now = new Date();
  const asked = confirm && snapshotText(confirm, now);
  if (list === null) return <p className="group-footer">Loading snapshots…</p>;
  return (
    <>
      {list.length === 0 ? (
        <p className="group-footer">No snapshots yet. One is taken on each day you change something.</p>
      ) : (
        <ul className="group" aria-label="Snapshots">
          {list.map((s) => {
            const { title, when } = snapshotText(s, now);
            return (
              <li key={s.id} className="group__row">
                <span className="row-text">
                  <span>{title}</span>
                  <span className="row-text__sub">
                    {when} · {plural(s.counts.entries, 'entry', 'entries')}
                  </span>
                </span>
                <button
                  type="button"
                  className="btn-plain"
                  disabled={!ready}
                  aria-label={`Restore ${title}, ${when}`}
                  onClick={() => setConfirm(s)}
                >
                  Restore
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <Sheet open={confirm !== null} title="Restore Snapshot" onClose={() => !busy && setConfirm(null)} {...FIT_SHEET}>
        {confirm && asked && (
          <>
            <p className="sheet-text">
              Replace the data on this device with the snapshot from {asked.from}? It has{' '}
              {plural(confirm.counts.entries, 'entry', 'entries')}.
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
