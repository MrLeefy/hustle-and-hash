import { test, expect, type Page } from '@playwright/test';

/** Waits until the service worker is active AND controls the current page. */
async function waitForControlledPage(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true });
        // clients.claim() normally fires immediately; fall back to a reload-free poll.
        setTimeout(resolve, 4000);
      });
    }
  });
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null), { timeout: 10_000 })
    .toBe(true);
}

test.describe('Tier 6 — Installable PWA (@tier6)', () => {
  test('T6-01 Web manifest is linked, valid and uses root scope', async ({ page, request }) => {
    await page.goto('/?nopwa');
    const href = await page.locator('link[rel="manifest"]').getAttribute('href');
    expect(href).toBe('/manifest.webmanifest');
    const res = await request.get(href!);
    expect(res.status()).toBe(200);
    const manifest = await res.json();
    expect(manifest.id).toBe('/');
    expect(manifest.name).toBe('Dizzys Diner');
    expect(manifest.short_name).toBe('Dizzys Diner');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.display_override).toEqual(['fullscreen', 'standalone']);
    expect(manifest.orientation).toBe('landscape');
    const purposes = (manifest.icons as Array<{ sizes: string; purpose: string }>).map(
      (i) => `${i.sizes}:${i.purpose}`,
    );
    expect(purposes).toEqual(
      expect.arrayContaining(['192x192:any', '512x512:any', '512x512:maskable']),
    );
    await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute('content', 'yes');
    await expect(page.locator('meta[name="mobile-web-app-capable"]')).toHaveAttribute('content', 'yes');
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#7B3FA0');
  });

  test('T6-02 Every manifest icon and the apple-touch-icon return 200 image/png', async ({ page, request }) => {
    await page.goto('/?nopwa');
    const manifest = await (await request.get('/manifest.webmanifest')).json();
    const srcs: string[] = (manifest.icons as Array<{ src: string }>).map((i) => i.src);
    srcs.push((await page.locator('link[rel="apple-touch-icon"]').getAttribute('href')) as string);
    expect(srcs.length).toBeGreaterThanOrEqual(4);
    for (const src of srcs) {
      const res = await request.get(src);
      expect(res.status(), src).toBe(200);
      expect(res.headers()['content-type'], src).toContain('image/png');
      expect((await res.body()).length, src).toBeGreaterThan(1000);
    }
  });

  test('T6-03 Default (automation / ?nopwa) bypasses the install gate and reaches the title screen', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await expect(page.getByTestId('install-gate')).toHaveCount(0);
    await page.goto('/?nopwa');
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await expect(page.getByTestId('install-gate')).toHaveCount(0);
  });

  test('T6-04 ?forcepwa shows the install gate with instructions and a skip button', async ({ page }) => {
    await page.goto('/?forcepwa');
    const gate = page.getByTestId('install-gate');
    await expect(gate).toBeVisible();
    await expect(gate).toContainText('DIZZYS DINER');
    // Headless Chromium fires no beforeinstallprompt: instructions must be shown instead of a dead button.
    await expect(page.getByTestId('btn-install-app')).toHaveCount(0);
    await expect(
      page.getByTestId('install-steps-generic').or(page.getByTestId('install-steps-ios')),
    ).toBeVisible();
    await expect(page.getByTestId('btn-install-dismiss')).toHaveText(/Play in browser for now/);
  });

  test('The install screen can copy a public link while the initial prompt stays open', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (url: string) => { document.body.dataset.copied = url; } },
      });
    });
    await page.goto('/?forcepwa&return=private#session');
    const gate = page.getByTestId('install-gate');
    const copy = gate.getByTestId('copy-install-link');
    await copy.click();
    await expect(copy).toHaveText('Copied!');
    await expect(page.locator('body')).toHaveAttribute('data-copied', 'https://dizzys-diner.vercel.app/');
    await expect(gate.getByTestId('btn-install-dismiss')).toBeVisible();
  });

  test('T6-05 "Play in browser for now" dismisses the gate for the session (never a hard lock)', async ({ page }) => {
    await page.goto('/?forcepwa');
    await expect(page.getByTestId('install-gate')).toBeVisible();
    await page.getByTestId('btn-install-dismiss').click();
    await expect(page.getByTestId('install-gate')).toHaveCount(0);
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await expect(page.getByTestId('btn-play-career')).toBeEnabled();
    // Same browser session: stays dismissed after reload.
    await page.reload();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await expect(page.getByTestId('install-gate')).toHaveCount(0);
  });

  test('T6-06 Service worker registers, activates and controls the page', async ({ page }) => {
    await page.goto('/?forcepwa');
    await waitForControlledPage(page);
    const info = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      return { scope: reg?.scope ?? null, state: reg?.active?.state ?? null };
    });
    expect(info.scope).toBe(new URL('/', page.url()).toString());
    expect(info.state).toBe('activated');
    const sw = await page.request.get('/sw.js');
    expect(sw.status()).toBe(200);
    const src = await sw.text();
    expect(src).not.toContain('__SW_VERSION__');
    expect(src).not.toContain('__SW_PRECACHE__');
    expect(src).toContain('index.html');
    expect(src).toMatch(/assets\/[^"]+\.js/);
  });

  test('T6-07 App shell loads fully offline after the first visit', async ({ page, context }) => {
    await page.goto('/?forcepwa');
    await waitForControlledPage(page);
    // Make sure precache finished.
    await expect
      .poll(() => page.evaluate(async () => (await caches.keys()).length), { timeout: 10_000 })
      .toBeGreaterThan(0);
    await page.getByTestId('btn-install-dismiss').click();
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await page.getByTestId('btn-play-career').click();
    await expect(page.getByTestId('screen-venue-map')).toBeVisible();
    await context.setOffline(false);
  });

  test('T6-08 Service worker never intercepts /api/ or cross-origin requests', async ({ page, context }) => {
    await page.goto('/?forcepwa');
    await waitForControlledPage(page);
    const src = await (await page.request.get('/sw.js')).text();
    expect(src).toMatch(/api\//);
    expect(src).toContain('url.origin !== self.location.origin');
    await context.setOffline(true);
    // Offline, an /api/ fetch must fail at the network (not be answered from cache or index.html).
    const apiResult = await page.evaluate(async () => {
      try {
        const res = await fetch('/api/save');
        return { ok: true, status: res.status };
      } catch {
        return { ok: false, status: 0 };
      }
    });
    expect(apiResult.ok).toBe(false);
    const cachedKeys = await page.evaluate(async () => {
      const out: string[] = [];
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const req of await cache.keys()) out.push(new URL(req.url).pathname);
      }
      return out;
    });
    expect(cachedKeys.some((p) => p.startsWith('/api/'))).toBe(false);
    await context.setOffline(false);
  });

  test('T6-09 A stale install cannot mask a rename, and all launcher icons work offline', async ({ page, context }) => {
    await page.goto('/?forcepwa');
    await waitForControlledPage(page);
    const online = await page.evaluate(async () => {
      const key = (await caches.keys()).find(name => name.startsWith('dizzys-diner-'))!;
      const cache = await caches.open(key);
      const url = '/manifest.webmanifest';
      const installed = (await cache.match(url, { ignoreVary: true }))!;
      const current = await installed.clone().json();
      await cache.put(url, Response.json({ ...current, name: 'Previous name', icons: [] }));
      try {
        return await (await fetch(url)).json();
      } finally {
        await cache.put(url, installed);
      }
    });
    expect(online.name).toBe('Dizzys Diner');
    expect(online.icons).toHaveLength(3);
    await context.setOffline(true);
    const offline = await page.evaluate(async () => {
      const manifest = await (await fetch('/manifest.webmanifest')).json();
      const icons: string[] = manifest.icons.map((icon: { src: string }) => icon.src);
      icons.push(document.querySelector('link[rel="apple-touch-icon"]')!.getAttribute('href')!);
      const sizes = await Promise.all(icons.map(async src => (await (await fetch(src)).blob()).size));
      return { manifest, icons, sizes };
    });
    expect(offline.manifest).toEqual(online);
    for (const src of offline.icons) expect(src).toMatch(/\.png\?v=[a-f0-9]{12}$/);
    for (const size of offline.sizes) expect(size).toBeGreaterThan(1000);
  });
});
