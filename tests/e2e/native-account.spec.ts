import { expect, test, type Page } from '@playwright/test';
import { createDefaultSaveData } from '../../src/storage/persistence';
import { assertZeroRuntimeErrors, attachTelemetry, openGame } from './helpers/dinerDriver';

// Substitute only the OS boundary. Use the actual account UI, persistence,
// cloud merge and lifecycle, including fresh WebViews after account changes.
async function android(page: Page) {
  await page.addInitScript(save => {
    if (!sessionStorage.getItem('remote-one')) {
      sessionStorage.setItem('remote-one', JSON.stringify({ ...save, coins: 742 }));
    }
    const methods = ['getSession', 'signIn', 'signOut', 'sync', 'deleteAccount'].map(name => ({ name, rtype: 'promise' }));
    Object.assign(window, {
      androidBridge: {},
      Capacitor: {
        PluginHeaders: [{ name: 'DinerAccount', methods }],
        async nativePromise(_name: string, method: string, payload: { id?: string; write?: string }) {
          let id = sessionStorage.getItem('identity');
          if (method === 'signOut') { sessionStorage.removeItem('identity'); return; }
          if (method === 'signIn') {
            id = sessionStorage.getItem('choice') || 'one';
            if (id === 'cancel') throw { code: 'CANCELED' };
            sessionStorage.setItem('identity', id);
          }
          if (method === 'deleteAccount') {
            if (id !== payload.id || sessionStorage.getItem('server-down')) throw { code: 'NETWORK' };
            sessionStorage.removeItem('remote-' + id);
            sessionStorage.removeItem('identity');
            return;
          }
          if (method === 'sync') {
            if (!id || id !== payload.id || sessionStorage.getItem('expired')) throw { code: 'REAUTH' };
            if (payload.write) sessionStorage.setItem('remote-' + id, JSON.stringify(JSON.parse(payload.write).save));
            return { save: JSON.parse(sessionStorage.getItem('remote-' + id) ?? 'null'), updatedAt: null };
          }
          return id ? { id, name: 'Player ' + id } : {};
        },
      },
    });
  }, createDefaultSaveData());
  await openGame(page, { path: '/?forcepwa' });
}

test('Android restores, uploads, reconnects and isolates accounts @native-auth', async ({ page, context }) => {
  const telemetry = attachTelemetry(page);
  await android(page);
  const signIn = page.getByTestId('btn-google-signin-topbar');
  const account = page.getByTestId('cloud-account-topbar');
  const sound = page.getByTestId('btn-toggle-sfx');
  await signIn.click();
  await expect(account).toContainText('Synced');
  await expect.poll(async () => page.evaluate(() => JSON.parse(localStorage.hustle_hash_save_v1).coins)).toBe(742);
  const muted = await sound.getAttribute('data-muted') !== 'true';
  await context.setOffline(true);
  await expect(page.getByTestId('cloud-status-topbar')).toContainText('Offline');
  await sound.click();
  await context.setOffline(false);
  await expect(account).toContainText('Synced');
  await expect.poll(async () => page.evaluate(() => JSON.parse(sessionStorage['remote-one']).settings.sfxMuted)).toBe(muted);
  await page.reload();
  await expect(account).toContainText('Synced');
  await expect(sound).toHaveAttribute('data-muted', String(muted));
  await sound.click();
  await account.click();
  await page.getByTestId('btn-google-signout-topbar').click();
  await expect(signIn).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(sessionStorage['remote-one']).settings.sfxMuted)).toBe(!muted);
  await page.evaluate(() => { sessionStorage.choice = 'two'; });
  await signIn.click();
  await expect(account).toContainText('Synced');
  const balances = await page.evaluate(() => ['one', 'two'].map(id => JSON.parse(sessionStorage['remote-' + id]).coins));
  expect(balances).toEqual([742, createDefaultSaveData().coins]);
  assertZeroRuntimeErrors(telemetry);
});

test('Cancel and revoked credentials leave local progress playable @native-auth', async ({ page }) => {
  const telemetry = attachTelemetry(page);
  await android(page);
  const signIn = page.getByTestId('btn-google-signin-topbar');
  await page.evaluate(() => { sessionStorage.choice = 'cancel'; });
  await signIn.click();
  await expect(signIn).toBeVisible();
  await page.evaluate(() => { sessionStorage.choice = 'one'; });
  await signIn.click();
  const account = page.getByTestId('cloud-account-topbar');
  await expect(account).toContainText('Synced');
  await page.evaluate(() => { sessionStorage.expired = 'yes'; });
  await page.reload();
  await expect(signIn).toContainText('Retry sign-in');
  expect(await page.evaluate(() => JSON.parse(localStorage.hustle_hash_save_v1).coins)).toBe(742);
  await page.evaluate(() => sessionStorage.removeItem('expired'));
  await signIn.click();
  await expect(account).toContainText('Synced');
  assertZeroRuntimeErrors(telemetry);
});

test('Deleting an account asks first, survives a failed try, then clears the phone @native-auth', async ({ page }) => {
  const telemetry = attachTelemetry(page);
  await android(page);
  await page.getByTestId('btn-google-signin-topbar').click();
  const account = page.getByTestId('cloud-account-topbar');
  await expect(account).toContainText('Synced');
  const coins = () => page.evaluate(() => JSON.parse(localStorage.hustle_hash_save_v1 ?? '{}').coins);
  await expect.poll(coins).toBe(742);

  await account.click();
  const panel = page.getByTestId('title-account-panel');
  await page.getByTestId('btn-delete-account').click();
  await expect(panel).toContainText('can’t be undone');
  await panel.getByRole('button', { name: 'Keep it' }).click();
  await page.getByTestId('btn-delete-account').click();
  await page.evaluate(() => { sessionStorage['server-down'] = 'yes'; });
  await page.getByTestId('btn-confirm-delete-account').click();
  await expect(panel).toContainText('try again');
  expect(await coins()).toBe(742);
  expect(await page.evaluate(() => 'remote-one' in sessionStorage)).toBe(true);

  // Keep the helper from planting a fresh cloud save on the next page load.
  await page.evaluate(() => { sessionStorage.removeItem('server-down'); });
  await page.addInitScript(() => { sessionStorage['remote-one'] ||= 'null'; });
  await page.getByTestId('btn-confirm-delete-account').click();
  await expect(page.getByTestId('btn-google-signin-topbar')).toBeVisible();
  await expect.poll(coins).not.toBe(742);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => /account|profile|owner/i.test(key)))).toEqual([]);
  assertZeroRuntimeErrors(telemetry);
});
