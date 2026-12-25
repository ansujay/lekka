import { describe, expect, it } from 'vitest';
import { activateWaiting, watchForUpdate } from './updateReady';

class Fake extends EventTarget {
  waiting: unknown = null;
  installing: (EventTarget & { state: string }) | null = null;
}

function worker(): EventTarget & { state: string } {
  return Object.assign(new EventTarget(), { state: 'installing' });
}

describe('watchForUpdate', () => {
  it('reports a worker that is already waiting when a controller exists', () => {
    const reg = new Fake();
    reg.waiting = {};
    let n = 0;
    watchForUpdate(reg, () => ({}), () => n++);
    expect(n).toBe(1);
  });

  it('stays quiet on a first install (no controller)', () => {
    const reg = new Fake();
    let n = 0;
    watchForUpdate(reg, () => null, () => n++);
    const w = worker();
    reg.installing = w;
    reg.dispatchEvent(new Event('updatefound'));
    w.state = 'installed';
    w.dispatchEvent(new Event('statechange'));
    expect(n).toBe(0);
  });

  it('stays quiet when the first worker claims the page before its installed event arrives', () => {
    const reg = new Fake();
    const w = worker();
    let controller: unknown = null;
    let n = 0;
    watchForUpdate(reg, () => controller, () => n++);
    reg.installing = w;
    reg.dispatchEvent(new Event('updatefound'));
    controller = w;
    w.state = 'installed';
    w.dispatchEvent(new Event('statechange'));
    expect(n).toBe(0);
    // Nor when that worker is still listed as waiting.
    reg.waiting = w;
    watchForUpdate(reg, () => controller, () => n++);
    expect(n).toBe(0);
    // A later worker, in the same session, is an update.
    const next = worker();
    reg.installing = next;
    reg.dispatchEvent(new Event('updatefound'));
    next.state = 'installed';
    next.dispatchEvent(new Event('statechange'));
    expect(n).toBeGreaterThan(0);
  });

  it('reports when a new worker finishes installing under a controller', () => {
    const reg = new Fake();
    let n = 0;
    watchForUpdate(reg, () => ({}), () => n++);
    const w = worker();
    reg.installing = w;
    reg.dispatchEvent(new Event('updatefound'));
    w.dispatchEvent(new Event('statechange'));
    expect(n).toBe(0);
    w.state = 'installed';
    w.dispatchEvent(new Event('statechange'));
    expect(n).toBe(1);
  });
});

describe('activateWaiting', () => {
  const container = () => Object.assign(new EventTarget(), { controller: {} });

  it('resolves once the new worker controls the page', async () => {
    const c = container();
    const sent: unknown[] = [];
    const waiting = {
      postMessage: (m: unknown) => {
        sent.push(m);
        c.dispatchEvent(new Event('controllerchange'));
      },
    };
    expect(await activateWaiting(waiting, c)).toBe('updated');
    expect(sent).toEqual([{ type: 'activate' }]);
  });

  it('reports a refusal because of other windows', async () => {
    const waiting = {
      postMessage: (_m: unknown, t?: unknown) => (t as MessagePort[])[0]?.postMessage('other-windows'),
    };
    expect(await activateWaiting(waiting, container())).toBe('other-windows');
  });

  it('gives up when nothing happens, or nothing is waiting', async () => {
    expect(await activateWaiting({ postMessage: () => undefined }, container(), 20)).toBe('failed');
    expect(await activateWaiting(null, container())).toBe('failed');
  });
});
