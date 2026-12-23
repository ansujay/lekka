import { describe, expect, it } from 'vitest';
import { watchForUpdate } from './updateReady';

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
    watchForUpdate(reg, () => true, () => n++);
    expect(n).toBe(1);
  });

  it('stays quiet on a first install (no controller)', () => {
    const reg = new Fake();
    let n = 0;
    watchForUpdate(reg, () => false, () => n++);
    const w = worker();
    reg.installing = w;
    reg.dispatchEvent(new Event('updatefound'));
    w.state = 'installed';
    w.dispatchEvent(new Event('statechange'));
    expect(n).toBe(0);
  });

  it('reports when a new worker finishes installing under a controller', () => {
    const reg = new Fake();
    let n = 0;
    watchForUpdate(reg, () => true, () => n++);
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
