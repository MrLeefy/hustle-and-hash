import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  INSTALL_GATE_DISMISS_KEY,
  detectInstallPlatform,
  installLink,
  readInstallGateDismissed,
  shouldRegisterServiceWorker,
  shouldShowInstallGate,
  writeInstallGateDismissed,
} from '../../src/pwa/installGate';
import { createHash, webcrypto } from 'node:crypto';
import { buildServiceWorkerSource } from '../../src/pwa/swSource';
import { buildInstallMetadata } from '../../src/pwa/manifestBuild';

const base = { standalone: false, webdriver: false, search: '', dismissed: false };

describe('PWA install gate rules', () => {
  it('keeps returning players on their save origin and shares only public game links', () => {
    for (const origin of ['https://dizzys-diner.vercel.app', 'https://hustle-and-hash.vercel.app']) {
      expect(installLink(origin)).toBe(origin + '/');
    }
    expect(installLink('http://localhost:4173')).toBe('https://dizzys-diner.vercel.app/');
  });

  it('shows for a regular first visit', () => {
    expect(shouldShowInstallGate(base)).toBe(true);
  });

  it('is skipped for automation (navigator.webdriver) and ?nopwa', () => {
    expect(shouldShowInstallGate({ ...base, webdriver: true })).toBe(false);
    expect(shouldShowInstallGate({ ...base, search: '?nopwa' })).toBe(false);
    expect(shouldShowInstallGate({ ...base, search: '?seed=3&nopwa=1' })).toBe(false);
  });

  it('?forcepwa overrides the webdriver and nopwa bypasses', () => {
    expect(shouldShowInstallGate({ ...base, webdriver: true, search: '?forcepwa' })).toBe(true);
    expect(shouldShowInstallGate({ ...base, search: '?forcepwa&nopwa' })).toBe(true);
  });

  it('never shows when already installed (standalone) or dismissed this session', () => {
    expect(shouldShowInstallGate({ ...base, standalone: true })).toBe(false);
    expect(shouldShowInstallGate({ ...base, standalone: true, search: '?forcepwa' })).toBe(false);
    expect(shouldShowInstallGate({ ...base, dismissed: true })).toBe(false);
    expect(shouldShowInstallGate({ ...base, dismissed: true, search: '?forcepwa' })).toBe(false);
  });

  it('gates service worker registration the same way', () => {
    expect(shouldRegisterServiceWorker('', false)).toBe(true);
    expect(shouldRegisterServiceWorker('', true)).toBe(false);
    expect(shouldRegisterServiceWorker('?nopwa', false)).toBe(false);
    expect(shouldRegisterServiceWorker('?forcepwa', true)).toBe(true);
  });

  it('detects the install platform', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1';
    const ipadOs = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15';
    const chrome = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36';
    const firefox = 'Mozilla/5.0 (X11; Linux x86_64; rv:120.0) Gecko/20100101 Firefox/120.0';
    expect(detectInstallPlatform(iphone)).toBe('ios');
    expect(detectInstallPlatform(ipadOs, 5)).toBe('ios');
    expect(detectInstallPlatform(ipadOs, 0)).toBe('other');
    expect(detectInstallPlatform(chrome)).toBe('chromium');
    expect(detectInstallPlatform(firefox)).toBe('other');
    expect(detectInstallPlatform(firefox, 0, true)).toBe('chromium');
  });

  it('persists dismissal via sessionStorage-like storage and survives blocked storage', () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
    expect(readInstallGateDismissed(storage)).toBe(false);
    writeInstallGateDismissed(storage);
    expect(data.get(INSTALL_GATE_DISMISS_KEY)).toBe('1');
    expect(readInstallGateDismissed(storage)).toBe(true);
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readInstallGateDismissed(throwing)).toBe(false);
    expect(() => writeInstallGateDismissed(throwing)).not.toThrow();
    expect(readInstallGateDismissed(null)).toBe(false);
  });
});

describe('PWA manifest & service worker build', () => {
  const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'));

  it('has a valid root-scoped installable manifest', () => {
    expect(manifest.id).toBe('/');
    expect(manifest.name).toBe('Dizzys Diner');
    expect(manifest.short_name).toBe('Dizzys Diner');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.display_override).toEqual(['fullscreen', 'standalone']);
    // The game is played sideways, installed from the web or from the store.
    expect(manifest.orientation).toBe('landscape');
    expect(readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8')).toContain('android:screenOrientation="userLandscape"');
    expect(manifest.background_color).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(manifest.theme_color).toMatch(/^#[0-9a-fA-F]{6}$/);
  });

  it('changes icon URLs only with app branding, preserving the existing installation', () => {
    const build = (edits = {}, changed = '') => buildInstallMetadata(
      JSON.stringify({ ...manifest, ...edits }),
      path => Buffer.from(path === changed ? 'updated' : 'original'),
    );
    const original = build();
    expect(build({ description: 'New shifts' }).iconPaths).toEqual(original.iconPaths);
    for (const updated of [
      build({ name: 'Another name' }), build({ short_name: 'Short' }),
      build({}, '/icons/icon-maskable-512.png'), build({}, '/icons/apple-touch-icon.png'),
    ]) {
      expect(updated.iconPaths).toHaveLength(4);
      expect(updated.iconPaths.every(path => !original.iconPaths.includes(path))).toBe(true);
      expect(JSON.parse(updated.manifest)).toMatchObject({ id: '/', start_url: '/', scope: '/' });
    }
    const renamed = build({ name: 'A & B', short_name: 'A "B"' });
    const page = renamed.updateHtml(readFileSync('index.html', 'utf8'));
    expect(page).toContain('name="application-name" content="A &amp; B"');
    expect(page).toContain('name="apple-mobile-web-app-title" content="A &quot;B&quot;"');
    expect(page).toContain('href="/manifest.webmanifest"');
    for (const path of renamed.iconPaths) {
      expect(path).toMatch(/^icons\/.+\.png\?v=[a-f0-9]{12}$/);
      expect(renamed.manifest + page).toContain('/' + path);
    }
  });

  it('ships 192, 512 and maskable 512 PNG icons that exist on disk', () => {
    const icons = manifest.icons as Array<{ src: string; sizes: string; type: string; purpose: string }>;
    const key = (i: { sizes: string; purpose: string }) => `${i.sizes}:${i.purpose}`;
    expect(icons.map(key)).toEqual(
      expect.arrayContaining(['192x192:any', '512x512:any', '512x512:maskable']),
    );
    for (const icon of icons) {
      expect(icon.type).toBe('image/png');
      const file = `public${icon.src}`;
      expect(existsSync(file), file).toBe(true);
      const png = readFileSync(file);
      expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
      const [w, h] = icon.sizes.split('x').map(Number);
      expect(png.readUInt32BE(16)).toBe(w);
      expect(png.readUInt32BE(20)).toBe(h);
    }
    expect(statSync('public/icons/apple-touch-icon.png').size).toBeGreaterThan(1000);
  });

  it('index.html links the manifest and PWA meta tags with root paths', () => {
    const html = readFileSync('index.html', 'utf8');
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toContain('name="apple-mobile-web-app-capable"');
    expect(html).toContain('name="mobile-web-app-capable"');
    expect(html).toContain('name="theme-color"');
    expect(html).toContain('viewport-fit=cover');
  });

  it('injects version + deduped sorted precache list into the service worker template', () => {
    const template = readFileSync('src/pwa/sw.template.js', 'utf8');
    const out = buildServiceWorkerSource(template, ['b.js', 'a.css', 'b.js', 'index.html'], 'abc123');
    expect(out).not.toContain('__SW_VERSION__');
    expect(out).not.toContain('__SW_PRECACHE__');
    expect(out).toContain("const CACHE_VERSION = 'abc123';");
    expect(out).toContain('"a.css",\n  "b.js",\n  "index.html"');
    expect(out.match(/"b\.js"/g)).toHaveLength(1);
  });

  it('service worker bypasses /api/ and cross-origin, skips waiting, claims and prunes old caches', () => {
    const template = readFileSync('src/pwa/sw.template.js', 'utf8');
    expect(template).toContain("url.origin !== self.location.origin");
    expect(template).toMatch(/rel === 'api' \|\| rel\.startsWith\('api\/'\)/);
    expect(template).toContain("request.method !== 'GET'");
    expect(template).toContain('self.skipWaiting()');
    expect(template).toContain('self.clients.claim()');
    expect(template).toContain("caches.delete(k)");
    expect(template).toContain("request.mode === 'navigate'");
  });
});

describe('Service worker updates', () => {
  const sha = (text: string) => createHash('sha256').update(text).digest('hex');
  const origin = 'https://diner.test/';

  // Runs the shipped worker against an in-memory Cache Storage.
  async function install(stored: Record<string, Record<string, string>>, files: string[], digests: Record<string, string>) {
    const store = new Map(Object.entries(stored).map(([name, entries]) =>
      [name, new Map(Object.entries(entries).map(([path, body]) => [origin + path, new Response(body)]))]));
    const downloaded: string[] = [];
    const caches = {
      keys: async () => [...store.keys()],
      delete: async (name: string) => store.delete(name),
      open: async (name: string) => {
        const entries = store.get(name) ?? new Map<string, Response>();
        store.set(name, entries);
        return {
          match: async (url: string) => entries.get(url)?.clone(),
          put: async (url: string, response: Response) => { entries.set(url, response); },
          addAll: async (requests: { url: string }[]) => {
            for (const { url } of requests) {
              downloaded.push(url.slice(origin.length));
              entries.set(url, new Response('new'));
            }
          },
        };
      },
    };
    const handlers: Record<string, (event: { waitUntil: (work: Promise<unknown>) => void }) => void> = {};
    const self = {
      registration: { scope: origin }, location: { origin }, clients: { claim: async () => {} },
      skipWaiting: async () => {}, addEventListener: (type: string, fn: typeof handlers[string]) => { handlers[type] = fn; },
    };
    const source = buildServiceWorkerSource(readFileSync('src/pwa/sw.template.js', 'utf8'), files, 'next', digests);
    new Function('self', 'caches', 'crypto', 'Request', source)(self, caches, webcrypto, class { constructor(public url: string) {} });
    for (const type of ['install', 'activate']) {
      let work: Promise<unknown> = Promise.resolve();
      handlers[type]({ waitUntil: promise => { work = promise; } });
      await work;
    }
    const body = async (path: string) => store.get('dizzys-diner-next')?.get(origin + path)?.clone().text();
    return { downloaded, body, names: [...store.keys()] };
  }

  const files = ['art/diner.webp', 'art/heads.webp', 'assets/index-abc.js', 'icons/icon.png?v=0123456789ab', 'index.html'];
  const digests = { 'art/diner.webp': sha('diner'), 'art/heads.webp': sha('repainted') };

  it('downloads only what changed and keeps the rest from the installed release', async () => {
    const run = await install({ 'dizzys-diner-old': {
      'art/diner.webp': 'diner', 'art/heads.webp': 'first draft', 'assets/index-abc.js': 'code',
      'icons/icon.png?v=0123456789ab': 'icon', 'index.html': 'old page',
    } }, files, digests);
    expect(run.downloaded).toEqual(['art/heads.webp', 'index.html']);
    expect(await run.body('art/diner.webp')).toBe('diner');
    expect(await run.body('art/heads.webp')).toBe('new');
    expect(await run.body('index.html')).toBe('new');
    expect(run.names).toEqual(['dizzys-diner-next']);
  });

  it('downloads everything on a first visit', async () => {
    const run = await install({}, files, digests);
    expect(run.downloaded).toEqual([...files].sort());
  });
});
