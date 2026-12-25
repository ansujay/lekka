// "Update ready" cue (Settings → About). A new build is downloaded in the
// background and waits; it takes over on the next launch, or at once when the
// user taps Update (applyUpdate). Nothing switches without one of those.
import { useSyncExternalStore } from 'react';

let ready = false;
let registration: ServiceWorkerRegistration | null = null;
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

/** 'updated': reload now. Otherwise the old version is still in charge. */
export type UpdateResult = 'updated' | 'other-windows' | 'failed';

interface ContainerLike extends EventTarget {
  readonly controller: unknown;
}

/**
 * Asks the waiting worker to take over, and waits until it controls the page.
 * It may refuse (another Lekka window is open) or never answer; the update
 * then still arrives by closing and reopening the app.
 */
export function activateWaiting(
  waiting: Pick<ServiceWorker, 'postMessage'> | null,
  container: ContainerLike,
  timeoutMs = 5000,
): Promise<UpdateResult> {
  if (!waiting) return Promise.resolve('failed');
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const finish = (r: UpdateResult): void => {
      clearTimeout(timer);
      container.removeEventListener('controllerchange', onChange);
      port1.close();
      resolve(r);
    };
    const onChange = (): void => finish('updated');
    const timer = setTimeout(() => finish('failed'), timeoutMs);
    container.addEventListener('controllerchange', onChange);
    port1.onmessage = (e: MessageEvent) => {
      if (e.data === 'other-windows') finish('other-windows');
    };
    waiting.postMessage({ type: 'activate' }, [port2]);
  });
}

export function applyUpdate(): Promise<UpdateResult> {
  return activateWaiting(registration?.waiting ?? null, navigator.serviceWorker);
}

export function trackRegistration(reg: ServiceWorkerRegistration): void {
  registration = reg;
  watchForUpdate(reg, () => navigator.serviceWorker.controller, setReady);
}

const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useUpdateReady(): boolean {
  return useSyncExternalStore(subscribe, () => ready, () => false);
}
