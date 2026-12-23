import { useEffect, useState } from 'react';

/** True after scrolling down more than 8px; false after scrolling up 8px, at
 *  the top, or at the end. Resets when `key` changes (a different screen). */
export function useCompactOnScroll(enabled: boolean, key: string): boolean {
  const [state, setState] = useState({ key, compact: false });

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [key]);

  useEffect(() => {
    if (!enabled) return;
    let last = window.scrollY;
    let down = 0;
    let up = 0;
    let frame = 0;
    const set = (compact: boolean): void => setState({ key, compact });
    const update = (): void => {
      frame = 0;
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (y <= 0 || y >= max - 1) {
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

  return enabled && state.key === key && state.compact;
}
