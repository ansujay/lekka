// Mounts the Edit Transaction layer (sheet + Undo banner) the first time
// something asks for it, and keeps it mounted so the sheet can animate out
// and the Undo banner can outlive the sheet. If its code cannot be fetched,
// the boundary says so and offers a retry instead of a tap that does nothing.
import { useState } from 'react';
import { ChunkBoundary } from '../../ui/ChunkBoundary';
import { closeEdit, EditLayer, useEditTarget } from './editTarget';

export function EditHost() {
  const target = useEditTarget();
  const [used, setUsed] = useState(false);
  if (target !== null && !used) setUsed(true);
  if (!used) return null;
  return (
    <ChunkBoundary variant="overlay" onDismiss={closeEdit}>
      <EditLayer />
    </ChunkBoundary>
  );
}
