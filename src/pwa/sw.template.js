/* Dizzys Diner service worker — generated into dist/sw.js at build time.
 * - Precaches the app shell, icons and hashed JS/CSS assets (works fully offline).
 * - An update copies files that did not change from the installed release and downloads the rest.
 * - Cache-first for static assets, network-first (cached index.html fallback) for navigations.
 * - Never intercepts /api/ routes or cross-origin requests (cloud saves, OAuth sign-in).
 */
const CACHE_VERSION = '__SW_VERSION__';
const CACHE_PREFIX = 'dizzys-diner-';
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;
const PRECACHE_PATHS = __SW_PRECACHE__;
const DIGESTS = __SW_DIGESTS__;

const SCOPE_URL = new URL(self.registration.scope);
const toUrl = (path) => new URL(path, SCOPE_URL).toString();
const INDEX_URL = toUrl('index.html');
const MANIFEST_URL = toUrl('manifest.webmanifest');
// Hosts may send `Vary: Origin` (CORS); module-script requests then never match precached entries.
const MATCH_OPTIONS = { ignoreVary: true, cacheName: CACHE_NAME };

const isShellCache = (k) => k.startsWith(CACHE_PREFIX) || k.startsWith('hustle-hash-');

// A hashed asset or icon URL names its own contents. Art keeps its URL when
// it is repainted, so only its bytes can show that a stored copy is current.
async function isCurrent(path, response) {
  if (/^assets\/|\?v=[a-f0-9]{12}$/.test(path)) return true;
  if (!DIGESTS[path]) return false;
  const digest = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('') === DIGESTS[path];
}

/** Fills the new cache from earlier releases. Returns the paths left to download. */
async function copyUnchanged(cache) {
  const missing = [];
  const earlier = await Promise.all((await caches.keys()).filter(isShellCache).map((k) => caches.open(k)));
  for (const path of PRECACHE_PATHS) {
    let copied = false;
    try {
      for (const release of earlier) {
        const stored = await release.match(toUrl(path), { ignoreVary: true });
        if (!stored || !stored.ok || !(await isCurrent(path, stored))) continue;
        await cache.put(toUrl(path), stored);
        copied = true;
        break;
      }
    } catch { /* Download it instead. */ }
    if (!copied) missing.push(path);
  }
  return missing;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        const missing = await copyUnchanged(cache);
        await cache.addAll(missing.map((p) => new Request(toUrl(p), { cache: 'reload' })));
      })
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
            .filter((k) => k !== CACHE_NAME && isShellCache(k))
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
      const installed = await caches.match(MANIFEST_URL, MATCH_OPTIONS);
      return installed || live || Response.error();
    })());
    return;
  }

  if (request.mode === 'navigate' &&
      (url.pathname === SCOPE_URL.pathname || url.pathname === SCOPE_URL.pathname + 'index.html')) {
    // Only installation publishes an offline index. A live page can refer
    // to newer bundles, and other navigations can even be images.
    event.respondWith((async () => {
      const live = await fetch(request).catch(() => undefined);
      if (live && live.status < 500) return live;
      const installed = await caches.match(INDEX_URL, MATCH_OPTIONS);
      return installed || live || Response.error();
    })());
    return;
  }

  // The install list already includes every offline asset. Avoid accumulating
  // arbitrary query strings and never read another release's partial cache.
  event.respondWith(caches.match(request, MATCH_OPTIONS).then(cached => cached || fetch(request)));
});
