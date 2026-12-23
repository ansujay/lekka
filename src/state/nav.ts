// A request to show a tab, from outside the shell (the import flow's "done"
// step). Memory only: navigation is never remembered (decisions #12).
import type { TabId } from './tabs';

type Listener = (tab: TabId) => void;
const listeners = new Set<Listener>();

export function requestTab(tab: TabId): void {
  listeners.forEach((l) => l(tab));
}

export function onTabRequest(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
