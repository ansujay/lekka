// Whether the Nudget import flow is showing (BRIEF §9). A tiny store in the
// initial bundle so the first-run screen and Settings can open it; the flow
// itself is a lazy chunk (ImportFlow), loaded on first use.
import { useSyncExternalStore } from 'react';
import { lazyChunk } from '../../ui/lazyChunk';

let open = false;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((l) => l());
}

export function openImport(): void {
  if (open) return;
  open = true;
  emit();
}

export function closeImport(): void {
  if (!open) return;
  open = false;
  emit();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

const get = (): boolean => open;

export function useImportOpen(): boolean {
  return useSyncExternalStore(subscribe, get, get);
}

/** The whole flow, as its own chunk. */
export const ImportFlow = lazyChunk(() => import('./ImportFlow'));

/** Fetches the flow's code ahead of the tap (first run and Settings call this on mount). */
export function preloadImport(): void {
  ImportFlow.preload();
}
