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
 * page. On a first install there is no controller, so nothing is reported.
 */
export function watchForUpdate(reg: RegistrationLike, hasController: () => boolean, onReady: () => void): void {
  if (reg.waiting && hasController()) onReady();
  reg.addEventListener('updatefound', () => {
    const worker = reg.installing;
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && hasController()) onReady();
    });
  });
}

export function trackRegistration(reg: ServiceWorkerRegistration): void {
  watchForUpdate(reg, () => navigator.serviceWorker.controller !== null, setReady);
}

const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useUpdateReady(): boolean {
  return useSyncExternalStore(subscribe, () => ready, () => false);
}
