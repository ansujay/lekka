// Settings › Snapshots: the list has up to 40 rows, too long for the root
// (decisions #27).
import { useState } from 'react';
import { SnapshotList } from '../data/SnapshotList';

export function SnapshotsPage() {
  const [message, setMessage] = useState('');
  return (
    <div data-testid="snapshots-page">
      <p className="group-footer">
        Taken before your first change each day, to undo mistakes. The last 30 are kept, plus the last 10 from before an
        import, a restore, Delete All Data or Remove Saved Locations. They live on this device, so only a backup protects against losing it.
      </p>
      <p className={message ? 'status-line' : 'sr-only'} role="status" aria-live="polite">
        {message}
      </p>
      <SnapshotList
        onDone={(m) => {
          setMessage(m);
          // The message is above a list that may be scrolled.
          window.scrollTo({ top: 0 });
        }}
      />
    </div>
  );
}
