// The page pushed inside the Settings tab, if any (docs/design.md 8.16).
// Memory only, like every tab's place: switching tabs and back keeps it for
// the session, and a cold start opens Transactions with nothing pushed
// (decisions #12). The shell reads it to make a re-tap of Settings pop to the
// root, as on iOS.

export type SubpageId = 'tags-expense' | 'tags-income' | 'snapshots' | 'data' | 'location' | 'about' | 'diagnostics';

export interface SubpageState {
  /** The page shown over the Settings root, or null at the root. */
  readonly page: SubpageId | null;
  /** The root's page offset when the page was pushed: it comes back there on pop. */
  readonly rootY: number;
}

let state: SubpageState = { page: null, rootY: 0 };
let popper: (() => void) | null = null;

export function subpageState(): SubpageState {
  return state;
}

export function setSubpageState(next: SubpageState): void {
  state = next;
}

/** The mounted Settings stack registers its animated pop here. */
export function onPopRequest(pop: () => void): () => void {
  popper = pop;
  return () => {
    if (popper === pop) popper = null;
  };
}

/**
 * Pops to the Settings root (the Settings tab tapped again). True if a page
 * was open, so the caller does not also scroll to the top.
 */
export function popSubpage(): boolean {
  if (state.page === null) return false;
  if (popper) popper();
  else state = { ...state, page: null };
  return true;
}
