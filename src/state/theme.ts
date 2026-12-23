import type { Settings } from '../core/types';

export type ThemeChoice = Settings['theme'];

// The theme lives in settings (IndexedDB). A copy in localStorage lets the
// first paint use it before the database has opened, so there is no flash.
const KEY = 'lekka-theme';

export function applyTheme(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (choice === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', choice);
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
    if (v === 'light' || v === 'dark') document.documentElement.setAttribute('data-theme', v);
  } catch {
    // Ignore: falls back to the system theme until settings load.
  }
}
