import { useEffect, useState } from 'react';
import '../../ui/controls.css';
import './first-run.css';
import { useApp, useAppState } from '../../state/react';
import { setSubpageState } from '../../state/subpage';
import { Sheet } from '../../ui/Sheet';
import { InstallNotice } from '../data/InstallNotice';
import { RestoreButton } from '../data/RestoreButton';
import { SnapshotList } from '../data/SnapshotList';
import { openImport, preloadImport } from '../import/importHost';

/**
 * Shown whenever the database is empty (BRIEF §8): the browser may have
 * cleared storage without telling us, so Restore comes first, every time.
 */
export function FirstRunScreen() {
  const app = useApp();
  const ready = useAppState((s) => s.status === 'ready');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [hasSnapshots, setHasSnapshots] = useState(false);
  const [snapshotsOpen, setSnapshotsOpen] = useState(false);

  useEffect(preloadImport, []);
  // Deleting everything happens on a pushed page: Settings opens at its root again afterwards.
  useEffect(() => setSubpageState({ page: null, rootY: 0 }), []);

  useEffect(() => {
    let live = true;
    void Promise.all([app.db(), import('../../storage/snapshots')])
      .then(([db, mod]) => mod.hasSnapshots(db))
      .then(
        (v) => {
          if (live) setHasSnapshots(v);
        },
        () => undefined,
      );
    return () => {
      live = false;
    };
  }, [app]);

  const startFresh = (): void => {
    setBusy(true);
    app.startFresh().catch(() => {
      setBusy(false);
      setMessage('Could not set up Lekka. Try again.');
    });
  };

  return (
    <main className="first-run" aria-labelledby="first-run-title">
      <h1 id="first-run-title">Welcome to Lekka</h1>
      <p className="first-run__lead">There is no data on this device yet. How would you like to start?</p>
      <p className="first-run__install" data-testid="install-tip">
        <strong>On iPhone, add Lekka to your Home Screen first.</strong> In Safari, tap Share, then Add to Home Screen,
        and start from there. What you enter in Safari doesn’t carry over.
      </p>
      <RestoreButton className="choice choice--primary" onDone={setMessage}>
        <span className="choice__title">Restore from Backup…</span>
        <span className="choice__text">Choose a lekka-backup file from Files or iCloud Drive.</span>
      </RestoreButton>
      <button type="button" className="choice" disabled={!ready} onClick={openImport}>
        <span className="choice__title">Import from Nudget…</span>
        <span className="choice__text">Bring in the expenses and incomes files exported from Nudget.</span>
      </button>
      <button type="button" className="choice" disabled={!ready || busy} onClick={startFresh}>
        <span className="choice__title">Start Fresh</span>
        <span className="choice__text">Begin with a standard set of tags you can change.</span>
      </button>
      {hasSnapshots && (
        <button type="button" className="btn-plain" onClick={() => setSnapshotsOpen(true)}>
          Restore an Internal Snapshot…
        </button>
      )}
      <p className="status-line" role="status" aria-live="polite">
        {message}
      </p>
      <InstallNotice />
      <Sheet open={snapshotsOpen} title="Snapshots" onClose={() => setSnapshotsOpen(false)}>
        <SnapshotList
          onDone={(m) => {
            setSnapshotsOpen(false);
            setMessage(m);
          }}
        />
      </Sheet>
    </main>
  );
}
