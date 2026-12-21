/* Dizzys Diner service worker — generated into dist/sw.js at build time.
 * - Precaches the app shell, icons and hashed JS/CSS assets (works fully offline).
 * - Cache-first for static assets, network-first (cached index.html fallback) for navigations.
 * - Never intercepts /api/ routes or cross-origin requests (cloud saves, OAuth sign-in).
 */
const CACHE_VERSION = '__SW_VERSION__';
const CACHE_PREFIX = 'dizzys-diner-';
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;
const PRECACHE_PATHS = __SW_PRECACHE__;

const SCOPE_URL = new URL(self.registration.scope);
const toUrl = (path) => new URL(path, SCOPE_URL).toString();
const INDEX_URL = toUrl('index.html');
const MANIFEST_URL = toUrl('manifest.webmanifest');
// Hosts may send `Vary: Origin` (CORS); module-script requests then never match precached entries.
const MATCH_OPTIONS = { ignoreVary: true };

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        cache.addAll(PRECACHE_PATHS.map((p) => new Request(toUrl(p), { cache: 'reload' }))),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            // Clear the former app shell when an existing installation updates.
            .filter((k) => k !== CACHE_NAME && (k.startsWith(CACHE_PREFIX) || k.startsWith('hustle-hash-')))
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function shouldBypass(request, url) {
  if (request.method !== 'GET') return true;
  if (url.origin !== self.location.origin) return true; // cross-origin (Clerk, fonts, analytics...)
  const scopePath = SCOPE_URL.pathname;
  const rel = url.pathname.startsWith(scopePath) ? url.pathname.slice(scopePath.length) : url.pathname.replace(/^\//, '');
  if (rel === 'api' || rel.startsWith('api/')) return true; // Vercel Functions (/api/save ...)
  if (rel === 'sw.js') return true;
  return false;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (shouldBypass(request, url)) return;

  // Let the browser's installed-app check see a rename or new icon URLs
  // even while an older game is open. Offline, keep the manifest paired
  // with the icons that finished installing in this worker's own cache.
  if (url.href === MANIFEST_URL) {
    event.respondWith((async () => {
      const live = await fetch(request, { cache: 'no-cache' }).catch(() => undefined);
      if (live?.ok && live.headers.get('content-type')?.includes('json')) return live;
      const installed = await caches.match(MANIFEST_URL, { ...MATCH_OPTIONS, cacheName: CACHE_NAME });
      return installed || live || Response.error();
    })());
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(INDEX_URL, copy));
          }
          return response;
        })
        .catch(() => caches.match(INDEX_URL, MATCH_OPTIONS).then((cached) => cached || Response.error())),
    );
    return;
  }

  event.respondWith(
    caches.match(request, MATCH_OPTIONS).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    }),
  );
});
