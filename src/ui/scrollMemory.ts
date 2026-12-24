// Each tab keeps its place, as a native tab bar does: the page offset a screen
// was left at. Memory only, for the session (a cold start opens Transactions
// at the top).
const positions = new Map<string, number>();

/** The page's offset now; while a sheet pins the body, the offset it holds. */
function pageY(): number {
  const s = document.body.style;
  if (s.position === 'fixed') return Math.max(0, -parseFloat(s.top || '0') || 0);
  return window.scrollY;
}

/** Remembers where the page is on screen `key`, before leaving it. */
export function rememberScroll(key: string): void {
  positions.set(key, pageY());
}

/**
 * Puts the page back where screen `key` was left (0 the first time). Call it
 * once the screen has mounted, before paint.
 */
export function restoreScroll(key: string): void {
  jumpScroll(positions.get(key) ?? 0);
}

/** Remembers `y` as where screen `key` is, when the page offset now is not (a move in flight). */
export function rememberScrollAt(key: string, y: number): void {
  positions.set(key, y);
}

/** Puts the page at `y`. For a pushed page and its pop (Settings), which swap what the page offset belongs to. */
export function jumpScroll(y: number): void {
  if (Math.abs(window.scrollY - y) < 1) return;
  window.scrollTo(0, y);
}
