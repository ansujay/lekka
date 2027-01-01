// Settings › Appearance: the colour themes (decisions #29). Each preview is a
// small page with the theme's expense and income tiles, in the current light or
// dark mode. Its colours come from themes.css, scoped by data-palette.
import { useEffect, useRef, type KeyboardEvent } from 'react';
import { DEFAULT_PALETTE, type Palette, type Settings } from '../../core/types';
import type { App } from '../../state/app';
import { useApp, useAppState } from '../../state/react';
import { applyTheme } from '../../state/theme';
import { reducedMotion } from '../../ui/motion';
import { nextSegment } from '../../ui/PeriodSelector';
import './theme-picker.css';

const NAMES: Record<Palette, string> = {
  lekka: 'Lekka',
  nudget: 'Nudget',
  coffee: 'Filter Coffee',
  silk: 'Mysore Silk',
  monsoon: 'Monsoon',
  kgf: 'KGF',
  ink: 'Ink',
  graphite: 'Graphite',
};

/**
 * The themes on offer, in the owner's order (decisions #34, #36). The others still
 * work, so a device or a backup that has one keeps it until another is chosen.
 */
const SHOWN: readonly Palette[] = ['graphite', 'nudget', 'ink', 'coffee'];

/** A chosen theme nearer than this to the row's edge is brought to the middle (px). */
const EDGE = 24;

/**
 * A1: a look the user picks crossfades the whole page (a same-document View
 * Transition, Safari 18+). It is applied inside the callback, after the old
 * page is captured. Without the API, or under reduced motion, it switches at
 * once. A change of the system's scheme is never animated (theme.ts).
 */
export function crossfadeTheme(app: App, patch: Pick<Partial<Settings>, 'theme' | 'palette'>): void {
  let fade: { readonly finished: Promise<unknown> } | undefined;
  const apply = (): void => {
    const s = { ...app.getState().settings, ...patch };
    applyTheme(s.theme, s.palette ?? DEFAULT_PALETTE, fade?.finished);
    void app.updateSettings(patch);
  };
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { readonly finished: Promise<unknown> } };
  if (typeof doc.startViewTransition !== 'function' || reducedMotion() || document.visibilityState !== 'visible') {
    apply();
    return;
  }
  try {
    fade = doc.startViewTransition(apply);
  } catch {
    apply();
  }
}

export function ThemePicker() {
  const app = useApp();
  const palette = useAppState((s) => s.settings.palette ?? DEFAULT_PALETTE);
  const ref = useRef<HTMLDivElement>(null);

  // The chosen theme is fully in view, without scrolling the page itself.
  useEffect(() => {
    const row = ref.current;
    const on = row?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (!row || !on) return;
    const left = on.offsetLeft - row.offsetLeft;
    if (left - EDGE < row.scrollLeft || left + on.offsetWidth + EDGE > row.scrollLeft + row.clientWidth) {
      row.scrollLeft = left - (row.clientWidth - on.offsetWidth) / 2;
    }
  }, [palette]);

  const choose = (id: Palette): void => {
    if (id !== palette) crossfadeTheme(app, { palette: id });
  };
  // As the segmented control: arrow keys move and select, one Tab stop.
  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const next = nextSegment(e.key, Math.max(0, SHOWN.indexOf(palette)), SHOWN.length);
    const id = next < 0 ? undefined : SHOWN[next];
    if (!id) return;
    e.preventDefault();
    choose(id);
    ref.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus({ preventScroll: true });
  };
  return (
    <div ref={ref} className="themes" role="radiogroup" aria-label="Theme" onKeyDown={onKey}>
      {SHOWN.map((id, i) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={id === palette}
          tabIndex={id === palette || (i === 0 && !SHOWN.includes(palette)) ? 0 : -1}
          className="theme"
          onClick={() => choose(id)}
        >
          <span className="swatch" data-palette={id} aria-hidden="true">
            <span className="swatch__tile">−</span>
            <span className="swatch__tile swatch__tile--income">+</span>
          </span>
          {NAMES[id]}
        </button>
      ))}
    </div>
  );
}
