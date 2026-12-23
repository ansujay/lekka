// Plans a Nudget import off the main thread (BRIEF §11: every tap responds
// within 100 ms; a large export takes longer than that on a phone). Built by
// Vite from this module and served from the app's own origin (CSP
// worker-src 'self'). The files never leave the device.
import { planNudgetImport } from '../../core/import';
import type { PlanRequest, PlanResponse } from './planProtocol';

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<PlanRequest>) => void) | null;
  postMessage(msg: PlanResponse): void;
};

scope.onmessage = (e) => {
  const { id, files, opts } = e.data;
  const t0 = performance.now();
  try {
    const review = planNudgetImport(files, opts);
    scope.postMessage({ id, ok: true, review, ms: performance.now() - t0 });
  } catch (err) {
    scope.postMessage({ id, ok: false, message: err instanceof Error ? err.message : String(err) });
  }
};
