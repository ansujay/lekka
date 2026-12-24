// Settings › Device Diagnostics: the device checklist (src/diag/checks.ts)
// as a page in the app. The same checks still open standalone at
// /lekka/diag.html, for when the app itself cannot start. Lazy, so neither
// the checks nor their styles cost the initial bundle.
import { useLayoutEffect, useRef } from 'react';
import '../../diag/diag.css';
import { renderDiagnostics } from '../../diag/checks';

export function DiagnosticsPage() {
  const ref = useRef<HTMLDivElement>(null);
  // Built before paint, so coming back to the tab finds the page at full
  // height and its scroll offset can be restored.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const stop = renderDiagnostics(el, { title: false });
    return () => {
      stop();
      el.replaceChildren();
    };
  }, []);
  return <div ref={ref} className="diag" data-testid="diagnostics" />;
}
