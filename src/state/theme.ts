import type { Settings } from '../core/types';

export type ThemeChoice = Settings['theme'];

// The theme lives in settings (IndexedDB). A copy in localStorage lets the
// first paint use it before the database has opened, so there is no flash.
const KEY = 'lekka-theme';

// Browser chrome colours: the page background of each theme (--bg in tokens.css).
// index.html carries one theme-color meta per system scheme; a manual choice
// rewrites both so the address bar and the iOS status bar follow it.
const CHROME: Record<'light' | 'dark', string> = { light: '#f2f2f6', dark: '#0a0a0c' };

function syncThemeColor(choice: ThemeChoice): void {
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    const media = meta.getAttribute('media') ?? '';
    const own = media.includes('dark') ? 'dark' : 'light';
    meta.content = CHROME[choice === 'system' ? own : choice];
  }
}

export function applyTheme(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (choice === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', choice);
  syncThemeColor(choice);
  try {
    if (choice === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    // Storage may be unavailable; the database copy is the real one.
  }
}

/** Applies the theme remembered from the last run, before React renders. */
export function applyCachedTheme(): void {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark') {
      document.documentElement.setAttribute('data-theme', v);
      syncThemeColor(v);
    }
  } catch {
    // Ignore: falls back to the system theme until settings load.
  }
}
