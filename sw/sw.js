/* Lekka service worker. Hand-written; vite-plugins/lekka.ts injects the build
   version and the precache list at build time. Same-origin GETs under /lekka/ only.
   The origin is shared with other GitHub Pages projects: only ever touch
   caches whose names start with "lekka-". */
const VERSION = '__LEKKA_VERSION__';
const PRECACHE = []; // replaced at build time
const PREFIX = 'lekka-';
const CACHE = PREFIX + 'shell-' + VERSION;
const SCOPE_PATH = '/lekka/';

self.addEventListener('install', (event) => {
  // No skipWaiting: a new version activates on the next launch.
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' }))),
    ),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((n) => n.startsWith(PREFIX) && n !== CACHE)
          .map((n) => caches.delete(n)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(SCOPE_PATH)) return;
  event.respondWith(respond(req));
});

async function respond(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true, ignoreVary: true });
  if (hit) return hit;
  if (req.mode === 'navigate') {
    // App shell for any navigation inside scope that is not itself precached.
    const shell = await cache.match(SCOPE_PATH, { ignoreVary: true });
    if (shell) return shell;
  }
  // Not precached: go to the network, never store it.
  return fetch(req);
}
