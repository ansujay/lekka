/* Lekka service worker. Hand-written; vite-plugins/lekka.ts injects the build
   version and the precache list at build time. Same-origin GETs under /lekka/ only.
   The origin is shared with other GitHub Pages projects: only ever touch
   caches whose names start with "lekka-". */
const VERSION = '__LEKKA_VERSION__';
const PRECACHE = []; // replaced at build time
const SHELL_PREFIX = 'lekka-shell-';
const CACHE = SHELL_PREFIX + VERSION;
const SCOPE_PATH = '/lekka/';

self.addEventListener('install', (event) => {
  // No skipWaiting here: a new version activates on the next launch, or when
  // the user taps Update (the message below).
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' })));
      await verifyPages(cache);
    })(),
  );
});

/* GitHub Pages' CDN can serve a page from before the deploy for a few minutes
   after it ('cache: reload' only skips the browser's cache). A stale page
   would point at old hashed files that this version does not hold, and the
   app would break offline until the next release. So every precached page must
   reference only files in this precache; otherwise the install fails, the old
   version stays in charge, and the browser retries on a later launch. */
async function verifyPages(cache) {
  const pages = PRECACHE.filter((u) => u === SCOPE_PATH || u.endsWith('.html'));
  for (const page of pages) {
    const res = await cache.match(page);
    const html = res ? await res.text() : '';
    for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      const url = new URL(m[1], self.location.origin + page);
      if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE_PATH)) continue;
      // Launch images are read by iOS at install from the network, not from
      // this cache, so they are left out of the precache on purpose.
      if (url.pathname.startsWith(SCOPE_PATH + 'splash/')) continue;
      if (!PRECACHE.includes(url.pathname)) {
        await caches.delete(CACHE);
        throw new Error('Stale page in precache: ' + page + ' references ' + url.pathname);
      }
    }
  }
}

/* Settings > About > Update. Activating drops the old version's files, so it is
   refused while another Lekka window still runs on them. */
self.addEventListener('message', (event) => {
  if (!event.data || event.data.type !== 'activate') return;
  const reply = event.ports[0];
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const ours = windows.filter((c) => new URL(c.url).pathname.startsWith(SCOPE_PATH));
      if (ours.length > 1) {
        if (reply) reply.postMessage('other-windows');
        return;
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          // Only this app's shell caches: the origin is shared, and other
          // lekka- caches (if any appear later) are not ours to drop here.
          .filter((n) => n.startsWith(SHELL_PREFIX) && n !== CACHE)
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
