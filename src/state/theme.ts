import { PALETTES, type Palette, type Settings } from '../core/types';

export type ThemeChoice = Settings['theme'];

// The appearance and the colour theme live in settings (IndexedDB). Copies in
// localStorage let the first paint use them before the database has opened, so
// there is no flash.
const KEY = 'lekka-theme';
const PALETTE_KEY = 'lekka-palette';

// Browser chrome colours: the page background of each theme (--bg in tokens.css
// and themes.css; themes.test.ts keeps them in step). index.html carries one
// theme-color meta per system scheme; both are rewritten for a manual choice or
// another theme, so the address bar and the iOS status bar follow it.
export const CHROME: Record<Palette, Record<'light' | 'dark', string>> = {
  lekka: { light: '#f2f2f6', dark: '#0a0a0c' },
  nudget: { light: '#ffffff', dark: '#000000' },
  coffee: { light: '#f5eee5', dark: '#120d0a' },
  silk: { light: '#f8f0f4', dark: '#10080c' },
  monsoon: { light: '#ebeef1', dark: '#0a0e12' },
  kgf: { light: '#dccfb9', dark: '#030201' },
  ink: { light: '#f3f3f3', dark: '#000000' },
  graphite: { light: '#ffffff', dark: '#1d1e20' },
};

/** What is on the page now, so that a repeat does nothing to the status bar. */
let painted = '';

/**
 * iOS 26 ignores theme-color in an installed app. It takes the status bar's
 * colour from the page, and looks again only when a fixed element at the top
 * comes or goes, so the old theme's colour stayed until a tab switch. A strip
 * in the new page colour, there for two frames, makes it look.
 */
function refreshStatusBar(): void {
  const strip = document.createElement('div');
  strip.className = 'status-tint';
  strip.setAttribute('aria-hidden', 'true');
  document.body.append(strip);
  requestAnimationFrame(() => requestAnimationFrame(() => strip.remove()));
}

function paint(choice: ThemeChoice, palette: Palette): void {
  const root = document.documentElement;
  if (choice === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', choice);
  if (palette === 'lekka') root.removeAttribute('data-palette');
  else root.setAttribute('data-palette', palette);
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    const media = meta.getAttribute('media') ?? '';
    const own = media.includes('dark') ? 'dark' : 'light';
    meta.content = CHROME[palette][choice === 'system' ? own : choice];
  }
  painted = `${choice} ${palette}`;
}

/** `settled`: when the page shows the new colours, if a crossfade is running. */
export function applyTheme(choice: ThemeChoice, palette: Palette, settled?: Promise<unknown>): void {
  const before = painted;
  paint(choice, palette);
  if (painted !== before) {
    if (settled) void settled.then(refreshStatusBar, refreshStatusBar);
    else refreshStatusBar();
  }
  try {
    if (choice === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
    if (palette === 'lekka') localStorage.removeItem(PALETTE_KEY);
    else localStorage.setItem(PALETTE_KEY, palette);
  } catch {
    // Storage may be unavailable; the database copy is the real one.
  }
}

/** Applies the theme remembered from the last run, before React renders. */
export function applyCachedTheme(): void {
  try {
    const v = localStorage.getItem(KEY);
    const p = localStorage.getItem(PALETTE_KEY);
    paint(v === 'light' || v === 'dark' ? v : 'system', PALETTES.find((x) => x === p) ?? 'lekka');
  } catch {
    // Ignore: falls back to the system theme until settings load.
  }
  // Light or dark changed in iOS while Lekka is open.
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (painted.startsWith('system')) refreshStatusBar();
  });
}
