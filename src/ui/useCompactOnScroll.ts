import { useEffect, useState } from 'react';

// Each tab keeps its place, as a native tab bar does: the page offset a screen
// was left at, and whether the tab bar was compact there. Memory only, for the
// session (a cold start opens Transactions at the top).
const positions = new Map<string, number>();
const compactAt = new Map<string, boolean>();
/** The next scroll event is a restore, not the user scrolling. */
let jumped = false;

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

/** Remembers `y` as where screen `key` is, when the page offset now is not (a move in flight). */
export function rememberScrollAt(key: string, y: number): void {
  positions.set(key, y);
}

/**
 * Puts the page back where screen `key` was left (0 the first time). Call it
 * once the screen has mounted, before paint. It does not count as a scroll for
 * the compact state, which comes back as it was.
 */
export function restoreScroll(key: string): void {
  jumpScroll(positions.get(key) ?? 0);
}

/**
 * Puts the page at `y` without it counting as the user scrolling: the compact
 * state stays as it was (unless `y` is the top). For a pushed page and its pop
 * (Settings), which swap what the page offset belongs to.
 */
export function jumpScroll(y: number): void {
  if (Math.abs(window.scrollY - y) < 1) return;
  jumped = true;
  window.scrollTo(0, y);
}

/** True after scrolling down more than 8px; false after scrolling up 8px, at
 *  the top, or at the end. Kept per `key` (screen) for the session. */
export function useCompactOnScroll(enabled: boolean, key: string): boolean {
  const [state, setState] = useState({ key, compact: compactAt.get(key) ?? false });

  useEffect(() => {
    if (!enabled) return;
    let last = window.scrollY;
    let down = 0;
    let up = 0;
    let frame = 0;
    const set = (compact: boolean): void => {
      compactAt.set(key, compact);
      setState({ key, compact });
    };
    const update = (): void => {
      frame = 0;
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (jumped) {
        // A restored offset: keep the state it was left with, unless it is now the top.
        jumped = false;
        down = up = 0;
        if (y <= 0) set(false);
      } else if (y <= 0 || y >= max - 1) {
        set(false);
        down = up = 0;
      } else if (y > last) {
        down += y - last;
        up = 0;
        if (down > 8) set(true);
      } else if (y < last) {
        up += last - y;
        down = 0;
        if (up > 8) set(false);
      }
      last = y;
    };
    const onScroll = (): void => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [enabled, key]);

  return enabled && (state.key === key ? state.compact : (compactAt.get(key) ?? false));
}
