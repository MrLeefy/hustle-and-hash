import { test, expect } from '@playwright/test';
import { createDefaultSaveData } from '../../src/storage/persistence';

// The production auth gate intentionally leaves the account controls out under
// WebDriver. Serve the real title with a local account fixture, without Clerk.
test('signed-in title keeps the controls clear of Dizzy @title', async ({ page }, info) => {
  const { createServer } = await import('vite');
  const server = await createServer({
    configFile: false,
    logLevel: 'error',
    cacheDir: 'node_modules/.vite-title-' + info.workerIndex,
    server: { host: '127.0.0.1', port: 0, hmr: false },
    plugins: [
      {
        name: 'signed-in-title-fixture',
        enforce: 'pre',
        load(id) {
          if (!id.endsWith('/src/cloud/CloudSyncContext.tsx')) return;
          return `
            export const CloudSyncProvider = ({ children }) => children;
            export const useCloudSync = () => ({
              available: true, authLoaded: true, isSignedIn: true, status: 'synced',
              userDisplayName: 'A regular with a very long name',
              userAvatarUrl: '/icons/icon-192.png',
              signOut() {}, syncNow() {}
            });
          `;
        },
      },
    ],
  });

  try {
    await server.listen();
    // A player with a win also has the chest button.
    await page.addInitScript(save => { localStorage.hustle_hash_save_v1 ??= save; }, JSON.stringify({
      ...createDefaultSaveData(), chests: { seed: 'ctest', wins: { dtest: 1 }, days: [], prizes: [] } }));
    await page.goto(server.resolvedUrls!.local[0]);
    const account = page.getByTestId('cloud-account-topbar');
    await expect(account).toContainText('Synced');
    await account.click();
    await expect(page.getByTestId('btn-cloud-sync-topbar')).toBeVisible();
    await expect(page.getByTestId('btn-google-signout-topbar')).toBeVisible();
    await page.getByRole('button', { name: 'Close account' }).click();

    for (const [width, height] of [[780, 360], [667, 375], [844, 390], [568, 320]]) {
      await page.setViewportSize({ width, height });
      if (width === 568) {
        await page.evaluate(() => window.dispatchEvent(new Event('beforeinstallprompt')));
        await expect(page.getByTestId('btn-install-title')).toBeVisible();
      }
      const art = await page.locator('.title-backdrop-canvas').boundingBox();
      const controls = await page.locator('.title-topbar button:visible').all();
      expect(controls.length).toBe(width === 568 ? 7 : 6);
      for (const control of controls) {
        const rect = (await control.boundingBox())!;
        expect(rect.y + rect.height).toBeLessThanOrEqual(art!.y);
        expect(rect.x).toBeGreaterThanOrEqual(0);
        expect(rect.x + rect.width).toBeLessThanOrEqual(width);
        expect(Math.min(rect.width, rect.height)).toBeGreaterThanOrEqual(44);
      }
    }
  } finally {
    await page.close();
    await server.close();
  }
});
