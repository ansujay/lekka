// Mounts the Edit Transaction layer (sheet + Undo banner) the first time
// something asks for it, and keeps it mounted so the sheet can animate out
// and the Undo banner can outlive the sheet.
import { lazy, Suspense, useState } from 'react';
import { loadEditLayer, useEditTarget } from './editTarget';

const EditLayer = lazy(loadEditLayer);

export function EditHost() {
  const target = useEditTarget();
  const [used, setUsed] = useState(false);
  if (target !== null && !used) setUsed(true);
  if (!used) return null;
  return (
    <Suspense fallback={null}>
      <EditLayer />
    </Suspense>
  );
}
