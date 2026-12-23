// Which record the Edit Transaction sheet is showing (BRIEF §7.5). A tiny
// store in the initial bundle, so any screen can open the sheet; the sheet
// itself is a lazy chunk loaded on first use (EditHost).
import { useSyncExternalStore } from 'react';
import { lazyChunk } from '../../ui/lazyChunk';

export type EditTarget = { readonly type: 'entry'; readonly id: string } | { readonly type: 'series'; readonly id: string };

let current: EditTarget | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((l) => l());
}

/** Opens Edit Transaction for a one-off (`entry`) or a repeating item (`series`). */
export function openEdit(target: EditTarget): void {
  current = target;
  emit();
}

export function closeEdit(): void {
  if (current === null) return;
  current = null;
  emit();
}

export function getEditTarget(): EditTarget | null {
  return current;
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useEditTarget(): EditTarget | null {
  return useSyncExternalStore(subscribe, getEditTarget, getEditTarget);
}

/** The sheet and Undo banner, as their own chunk. */
export const EditLayer = lazyChunk(() => import('./EditLayer'));

/**
 * Fetches the sheet's code ahead of the first tap. The screens whose rows
 * open it (History, and Today on wide screens) call this when they mount, so
 * the first tap opens at once and works offline even before the service
 * worker has the chunk.
 */
export function preloadEdit(): void {
  EditLayer.preload();
}
