// Persistent storage (BRIEF §8, docs/verification.md §1). The result is a
// heuristic decision by the browser; it is shown honestly and never blocks.

export type PersistStatus = 'protected' | 'not-protected' | 'unknown';

export async function requestPersistence(): Promise<PersistStatus> {
  try {
    const sm = navigator.storage;
    if (!sm || typeof sm.persist !== 'function') return 'unknown';
    if (typeof sm.persisted === 'function' && (await sm.persisted())) return 'protected';
    return (await sm.persist()) ? 'protected' : 'not-protected';
  } catch {
    return 'unknown';
  }
}

export async function persistenceStatus(): Promise<PersistStatus> {
  try {
    const sm = navigator.storage;
    if (!sm || typeof sm.persisted !== 'function') return 'unknown';
    return (await sm.persisted()) ? 'protected' : 'not-protected';
  } catch {
    return 'unknown';
  }
}
