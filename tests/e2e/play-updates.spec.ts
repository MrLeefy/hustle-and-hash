import { test, expect, type Page } from '@playwright/test';
import { assertZeroRuntimeErrors, attachTelemetry, goToVenueMap, launchLevel, openGame } from './helpers/dinerDriver';

// Simulate only the native end of the bridge. Exercise the real Capacitor JS
// plugin and production screens, including a download that outlives the menu.
async function usePlayBridge(page: Page, downloaded = false) {
  await page.addInitScript(ready => {
    const actions = ['getAppUpdateInfo', 'startFlexibleUpdate', 'completeFlexibleUpdate'];
    let status = ready ? 11 : 0;
    Object.assign(window, {
      androidBridge: {},
      Capacitor: {
        PluginHeaders: [{ name: 'AppUpdate', methods: [
          ...actions.map(name => ({ name, rtype: 'promise' })), { name: 'addListener', rtype: 'callback' },
        ] }],
        nativeCallback(_name: string, _method: string, _opts: unknown, cb: (value: unknown) => void) {
          window.addEventListener('test-ready', () => { status = 11; cb({ installStatus: status }); });
          return 'listener';
        },
        async nativePromise(_name: string, method: string) {
          if (method === 'getAppUpdateInfo') {
            return { updateAvailability: 2, flexibleUpdateAllowed: true, installStatus: status };
          }
          sessionStorage.setItem(method, String(Number(sessionStorage.getItem(method)) + 1));
          if (method === 'startFlexibleUpdate') status = 2;
          return { code: 0 };
        },
      },
    });
  }, downloaded);
}

test('Play updates wait for the menu and survive the trip through a shift @play-update', async ({ page }) => {
  const errors = attachTelemetry(page);
  await usePlayBridge(page);
  await openGame(page, { path: '/?forcepwa' });
  const notice = page.getByTestId('play-update');
  const action = page.getByTestId('play-update-action');
  await expect(action).toContainText('Google Play');
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  await page.getByTestId('btn-how-to-play').click();
  await expect(notice).toHaveCount(0);
  await page.getByTestId('btn-close-how-to-play').click();
  await action.click();
  await expect(action).toContainText('Downloading');
  await launchLevel(page, 'hustle_hash_1');
  await page.evaluate(() => window.dispatchEvent(new Event('test-ready')));
  await expect(notice).toHaveCount(0);
  await page.getByTestId('btn-pause').click();
  await expect(notice).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('completeFlexibleUpdate'))).toBeNull();
  await page.getByTestId('btn-quit-to-map').click();
  await expect(action).toContainText('Restart');
  await action.click();
  await expect(action).toContainText('Installing');
  expect(await page.evaluate(() => sessionStorage.getItem('completeFlexibleUpdate'))).toBe('1');
  assertZeroRuntimeErrors(errors);
});

test('Later suppresses Google Play prompts and automatic completion until relaunch @play-update', async ({ page }) => {
  const errors = attachTelemetry(page);
  await usePlayBridge(page, true);
  await openGame(page);
  const action = page.getByTestId('play-update-action');
  await expect(action).toContainText('Restart');
  await page.getByTestId('play-update-later').click();
  await goToVenueMap(page);
  await expect(action).toHaveCount(0);
  const hide = () => page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await hide();
  expect(await page.evaluate(() => sessionStorage.getItem('completeFlexibleUpdate'))).toBeNull();
  await page.reload();
  await expect(action).toContainText('Restart');
  await hide();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('completeFlexibleUpdate'))).toBe('1');
  assertZeroRuntimeErrors(errors);
});
