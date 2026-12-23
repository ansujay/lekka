// Runs planNudgetImport in a Web Worker, falling back to the main thread
// where a module worker cannot be started. One worker per open import flow;
// a newer request supersedes an older one (changing the time zone re-plans).
import { planNudgetImport, type ImportReview, type PlanOptions } from '../../core/import';
import type { PlanRequest, PlanResponse } from './planProtocol';

export interface PlanResult {
  readonly review: ImportReview;
  /** Time spent planning, in ms (in the worker when one ran). */
  readonly ms: number;
  readonly where: 'worker' | 'main';
}

export interface Planner {
  plan(files: readonly string[], opts: PlanOptions): Promise<PlanResult>;
  dispose(): void;
}

async function planHere(files: readonly string[], opts: PlanOptions): Promise<PlanResult> {
  // Let the "Reading…" state paint first.
  await new Promise((r) => setTimeout(r, 0));
  const t0 = performance.now();
  const review = planNudgetImport(files, opts);
  return { review, ms: performance.now() - t0, where: 'main' };
}

export function createPlanner(): Planner {
  let worker: Worker | null = null;
  let broken = typeof Worker !== 'function';
  let seq = 0;
  const pending = new Map<number, { resolve: (r: PlanResult) => void; reject: (e: unknown) => void; files: readonly string[]; opts: PlanOptions }>();

  const fallBack = (): void => {
    broken = true;
    worker?.terminate();
    worker = null;
    // Anything waiting on the worker is planned here instead.
    for (const [id, p] of pending) {
      pending.delete(id);
      planHere(p.files, p.opts).then(p.resolve, p.reject);
    }
  };

  const ensure = (): Worker | null => {
    if (broken) return null;
    if (worker) return worker;
    try {
      worker = new Worker(new URL('./plan.worker.ts', import.meta.url), { type: 'module', name: 'lekka-import' });
    } catch {
      broken = true;
      return null;
    }
    worker.onmessage = (e: MessageEvent<PlanResponse>) => {
      const msg = e.data;
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.ok) p.resolve({ review: msg.review, ms: msg.ms, where: 'worker' });
      else p.reject(new Error(msg.message));
    };
    worker.onerror = (e) => {
      e.preventDefault();
      fallBack();
    };
    return worker;
  };

  return {
    plan(files, opts) {
      const id = ++seq;
      const w = ensure();
      if (!w) return planHere(files, opts);
      return new Promise<PlanResult>((resolve, reject) => {
        pending.set(id, { resolve, reject, files, opts });
        const req: PlanRequest = { id, files, opts };
        try {
          w.postMessage(req);
        } catch {
          fallBack();
        }
      });
    },
    dispose() {
      worker?.terminate();
      worker = null;
      for (const p of pending.values()) p.reject(new Error('disposed'));
      pending.clear();
    },
  };
}
