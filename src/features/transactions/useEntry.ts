import { useSyncExternalStore } from 'react';
import { createEntryStore, type EntryState } from './entry';

/**
 * The draft lives for as long as the app is loaded, so switching tabs and
 * back keeps what was typed. A cold start creates it afresh: expense mode, ₹0
 * (docs/decisions.md #12).
 */
export const entryStore = createEntryStore();

/** Subscribes to a slice of the entry state. The selector must return a stable value. */
export function useEntry<T>(select: (s: EntryState) => T): T {
  return useSyncExternalStore(entryStore.subscribe, () => select(entryStore.getState()));
}

export const WIDE_QUERY = '(min-width: 900px) and (min-height: 500px)';

function subscribeWide(l: () => void): () => void {
  const mq = window.matchMedia(WIDE_QUERY);
  mq.addEventListener('change', l);
  return () => mq.removeEventListener('change', l);
}

/** True on the wide (sidebar) layout. Correct on the first render, so nothing moves. */
export function useWide(): boolean {
  return useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE_QUERY).matches);
}

let inr: Intl.NumberFormat | undefined;
/** Indian digit grouping of whole rupees (₹5,48,622). */
export function groupRupees(n: number): string {
  inr ??= new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
  return inr.format(n);
}

export function mark(name: string): void {
  try {
    performance.mark(name);
  } catch {
    // Timing marks are diagnostics only.
  }
}
