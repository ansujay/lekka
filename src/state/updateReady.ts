// "Update ready" cue (Settings → About). A new build is downloaded in the
// background and waits; it takes over on the next launch. The app never calls
// skipWaiting, so this only reports that a waiting worker exists.
import { useSyncExternalStore } from 'react';

let ready = false;
const listeners = new Set<() => void>();

function setReady(): void {
  if (ready) return;
  ready = true;
  for (const l of listeners) l();
}

interface WorkerLike extends EventTarget {
  readonly state: string;
}
interface RegistrationLike extends EventTarget {
  readonly waiting: unknown;
  readonly installing: WorkerLike | null;
}

/**
 * Calls `onReady` once a new worker is waiting while an older one controls the
 * page. A first install is not an update: no worker controls the page when it
 * starts. That is checked at the start, not when it ends, because the first
 * worker claims the page at once and Safari can show it as the controller
 * before it delivers the worker's 'installed' event.
 */
export function watchForUpdate(reg: RegistrationLike, controller: () => unknown, onReady: () => void): void {
  const current = controller();
  if (reg.waiting && current && current !== reg.waiting) onReady();
  reg.addEventListener('updatefound', () => {
    const worker = reg.installing;
    if (!worker || !controller()) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') onReady();
    });
  });
}

export function trackRegistration(reg: ServiceWorkerRegistration): void {
  watchForUpdate(reg, () => navigator.serviceWorker.controller, setReady);
}

const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useUpdateReady(): boolean {
  return useSyncExternalStore(subscribe, () => ready, () => false);
}
