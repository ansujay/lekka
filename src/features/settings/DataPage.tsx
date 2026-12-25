// Settings › Manage Data (decisions #28). When a backup is due, the root also
// shows a card with its own Back Up Now.
import { useId, useState } from 'react';
import { useApp, useAppState, useNow } from '../../state/react';
import { lastBackupText, selectBackupStatus } from '../../state/selectors';
import { Sheet } from '../../ui/Sheet';
import { FIT_SHEET } from '../../ui/sheetMath';
import { backUpNow, backupOutcomeMessage, csvOutcomeMessage, exportCsv } from '../data/operations';
import { RestoreButton } from '../data/RestoreButton';
import { openImport } from '../import/importHost';

function DeleteAllSheet({
  open,
  onClose,
  onBackup,
  onDone,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onBackup: () => Promise<string>;
  readonly onDone: (message: string) => void;
}) {
  const app = useApp();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const id = useId();
  const confirmed = typed.trim().toLowerCase() === 'delete';
  const close = (): void => {
    if (busy) return;
    setTyped('');
    setNote('');
    onClose();
  };
  const run = (): void => {
    if (!confirmed) return;
    setBusy(true);
    app.deleteAll().then(
      () => {
        setBusy(false);
        setTyped('');
        onClose();
      },
      () => {
        setBusy(false);
        onDone('Could not delete the data. Nothing was changed.');
      },
    );
  };
  return (
    <Sheet open={open} title="Delete All Data" onClose={close} {...FIT_SHEET}>
      <p className="sheet-text">
        This removes every entry, repeating item and tag from this device, and resets settings.
      </p>
      <p className="sheet-text sheet-text--secondary">
        Back up first if you may want this data again. Internal snapshots are kept, so a mistake can still be undone
        from Snapshots.
      </p>
      <button
        type="button"
        className="btn btn--secondary btn--large"
        onClick={() => void onBackup().then(setNote)}
      >
        Back Up First
      </button>
      <p className="status-line" role="status" aria-live="polite">
        {note}
      </p>
      <label className="field-label" htmlFor={id}>
        Type “delete” to confirm
      </label>
      <input
        id={id}
        className="text-input"
        type="text"
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') run();
        }}
      />
      <div className="sheet-actions">
        <button
          type="button"
          className="btn btn--destructive btn--large"
          disabled={!confirmed || busy}
          onClick={run}
        >
          {busy ? 'Deleting…' : 'Delete All Data'}
        </button>
      </div>
    </Sheet>
  );
}

export function DataPage() {
  const app = useApp();
  const now = useNow();
  const backup = useAppState((s) => selectBackupStatus(s, now));
  const ready = useAppState((s) => s.status === 'ready');
  const [message, setMessage] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  return (
    <div data-testid="data-page">
      <ul className="group">
        <li className="group__row group__row--action">
          <button
            type="button"
            className="row-action"
            disabled={!ready}
            // Synchronous from the tap to share(): the file is built from memory inside backUpNow.
            onClick={() => void backUpNow(app).then((o) => setMessage(backupOutcomeMessage(o)))}
          >
            <span>Back Up Now</span>
            <span className="row-action__value">Last: {lastBackupText(backup.daysSinceBackup)}</span>
          </button>
        </li>
        <li className="group__row group__row--action">
          <RestoreButton className="row-action" onDone={setMessage}>
            <span>Restore from Backup…</span>
          </RestoreButton>
        </li>
      </ul>
      <p className="group-footer">
        A backup is one file with everything in Lekka. Save it somewhere off this device, such as iCloud Drive.
      </p>

      <ul className="group">
        <li className="group__row group__row--action">
          <button
            type="button"
            className="row-action"
            disabled={!ready}
            onClick={() => void exportCsv(app).then((o) => setMessage(csvOutcomeMessage(o)))}
          >
            <span>Export CSV</span>
          </button>
        </li>
        <li className="group__row group__row--action">
          <button type="button" className="row-action" disabled={!ready} onClick={openImport}>
            <span>Import from Nudget…</span>
          </button>
        </li>
      </ul>
      <p className="group-footer">Export makes spreadsheet files of your transactions and tags.</p>
      <p className={message ? 'status-line' : 'sr-only'} role="status" aria-live="polite">
        {message}
      </p>

      <ul className="group">
        <li className="group__row group__row--action">
          <button
            type="button"
            className="row-action row-action--destructive"
            disabled={!ready}
            onClick={() => setDeleteOpen(true)}
          >
            Delete All Data…
          </button>
        </li>
      </ul>

      <DeleteAllSheet
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onBackup={() => backUpNow(app).then(backupOutcomeMessage)}
        onDone={setMessage}
      />
    </div>
  );
}
