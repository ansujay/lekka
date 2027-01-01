// Save Location (decisions #35): where an entry was added, found in the
// background after the save. Nothing here waits, asks or reports on the entry
// screen: when the device cannot say, the entry simply has no place.
import { makePlace, type EntryInput } from '../core/ops';
import type { Entry, LocalDate, Place } from '../core/types';
import type { App, Saving } from './app';

export type Located = Place | 'denied' | 'unavailable';

/** A fix that took longer than this (the phone was put away) may be from somewhere else. */
const TOO_LATE_MS = 60_000;
/** Above this radius the map would be a guess: the row says so. */
const ROUGH_M = 500;

let denied = false;
/** The last request since launch was refused. */
export const wasDenied = (): boolean => denied;
export const forgetDenied = (): void => {
  denied = false;
};

/** One reading of the current position. The system may ask for permission. Never rejects. */
export function locate(): Promise<Located> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) {
      resolve('unavailable');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        denied = false;
        resolve(makePlace(coords.latitude, coords.longitude, coords.accuracy) ?? 'unavailable');
      },
      (e) => {
        denied = e.code === 1;
        resolve(denied ? 'denied' : 'unavailable');
      },
      // Several entries in a row share one reading.
      { enableHighAccuracy: false, maximumAge: 30_000, timeout: 20_000 },
    );
  });
}

/**
 * app.addEntry, then the place when Save Location is on and the entry is for
 * today (one for another day was most likely not made here).
 */
export function addEntryHere(app: App, input: EntryInput, today: LocalDate): Saving<Entry> {
  const p = app.addEntry(input);
  if (app.getState().settings.saveLocation && input.date === today) {
    void p
      .then(async (e) => {
        const at = Date.now();
        const place = await locate();
        const wanted = app.getState().settings.saveLocation && Date.now() - at < TOO_LATE_MS;
        if (wanted && typeof place === 'object') await app.placeEntry(e.id, place);
      })
      .catch(() => undefined); // A failed write has already been reported by the app.
  }
  return p;
}

/**
 * Google's documented Maps link: a pin, in the Google Maps app where there is
 * one, else its site. Carries the coordinates and nothing about the entry.
 */
export function mapsUrl(p: Place): string {
  return `https://www.google.com/maps/search/?api=1&query=${p.lat}%2C${p.lng}`;
}

/** "within 3 km" for a place only roughly known, else undefined. */
export function roughly(p: Place): string | undefined {
  if (p.acc < ROUGH_M) return undefined;
  return p.acc <= 900 ? `within ${Math.ceil(p.acc / 100) * 100} m` : `within ${Math.round(p.acc / 1000)} km`;
}

export type SafariKind = 'phone' | 'mac';

/**
 * Safari forgets an Allow after about a day unless the site is allowed in its
 * settings; other browsers remember it. Every browser on iOS is WebKit, but
 * only Safari and Home Screen apps use Safari's settings.
 */
export function safariKind(ua: string, touchPoints: number): SafariKind | null {
  if (!/AppleWebKit/.test(ua) || /Chrome|Chromium|CriOS|FxiOS|EdgiOS|Android/.test(ua)) return null;
  if (/iPhone|iPad|iPod/.test(ua)) return 'phone';
  return /Macintosh/.test(ua) ? (touchPoints > 1 ? 'phone' : 'mac') : null;
}
