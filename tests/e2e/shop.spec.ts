import { expect, test, type Page } from '@playwright/test';
import { createDefaultSaveData } from '../../src/storage/persistence';
import type { SaveData } from '../../src/types';
import { assertZeroRuntimeErrors, attachTelemetry, openGame, openLevelBriefing, goToVenueMap, readPersistedSave } from './helpers/dinerDriver';
import { usePlayStore } from './helpers/playStore';

async function open(page: Page, save: Partial<SaveData> = {}, options?: { videos?: boolean }) {
  await page.addInitScript(s => {
    if (!localStorage.hustle_hash_save_v1) localStorage.hustle_hash_save_v1 = s;
  }, JSON.stringify({ ...createDefaultSaveData(), updatedAtIso: '2026-12-01T00:00:00.000Z', ...save }));
  await usePlayStore(page, options);
  await openGame(page, { path: '/?nopwa' });
}
const stored = async (page: Page) => (await readPersistedSave(page))!;
const count = (page: Page, key: string) => page.evaluate(name => Number(sessionStorage.getItem(name)), key);
const play = (page: Page, key: string, value = 'yes') => page.evaluate(([k, v]) => sessionStorage.setItem(k, v), [key, value]);

test('coins bought in the store arrive once, survive a restart and are never paid twice', async ({ page }) => {
  const telemetry = attachTelemetry(page);
  await open(page, { coins: 40 });
  await page.getByTestId('btn-title-store').click();
  await expect(page.getByTestId('store-buy-coins_3500')).toContainText('$2.99');
  await page.getByTestId('store-buy-coins_3500').click();
  await expect(page.getByTestId('store-coins')).toContainText('3,540');
  await expect.poll(async () => (await stored(page)).coins).toBe(3540);
  await expect.poll(() => count(page, 'finished')).toBe(1);
  expect(await page.evaluate(() => localStorage.hustle_hash_save_v1)).not.toContain('token-');
  await page.reload();
  await page.getByTestId('btn-title-store').click();
  await page.getByTestId('store-restore').click();
  await expect(page.getByTestId('modal-store')).toContainText('already here');
  expect((await stored(page)).coins).toBe(3540);
  assertZeroRuntimeErrors(telemetry);
});

test('a purchase cut off before it is confirmed is delivered once and confirmed next launch', async ({ page }) => {
  await open(page, { coins: 0 });
  await page.getByTestId('btn-title-store').click();
  await play(page, 'finish-fails');
  await page.getByTestId('store-buy-coins_1000').click();
  await expect.poll(async () => (await stored(page)).coins).toBe(1000);
  expect(await count(page, 'finished')).toBe(0);
  await page.evaluate(() => sessionStorage.removeItem('finish-fails'));
  await page.reload();
  await expect.poll(() => count(page, 'finished')).toBe(1);
  expect((await stored(page)).coins).toBe(1000);
  expect(await page.evaluate(() => sessionStorage.play)).toBe('[]');
});

test('canceled and pending payments give nothing until Google says they are paid', async ({ page }) => {
  await open(page, { coins: 5 });
  await page.getByTestId('btn-title-store').click();
  await play(page, 'next-state', 'canceled');
  await page.getByTestId('store-buy-legendary_collection').click();
  await expect(page.getByTestId('store-buy-legendary_collection')).toBeEnabled();
  await play(page, 'next-state', 'pending');
  await page.getByTestId('store-buy-legendary_collection').click();
  await expect(page.getByTestId('modal-store')).toContainText('waiting for the payment');
  expect((await stored(page)).styles?.owned ?? []).toEqual([]);
  await page.evaluate(() => {
    sessionStorage.play = JSON.stringify([{ id: 'legendary_collection', token: 'cleared', acknowledged: false }]);
  });
  await page.reload();
  await expect.poll(async () => (await stored(page)).styles?.owned.length).toBe(8);
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.play)[0].acknowledged)).toBe(true);
});

test('a look can be tried on, bought with coins or money, worn into a shift and taken off', async ({ page }) => {
  const telemetry = attachTelemetry(page);
  await open(page, { coins: 200 });
  await page.getByTestId('btn-title-wardrobe').click();
  await page.getByTestId('wardrobe-tab-hair').click();
  await page.getByTestId('btn-style-action-hair_cocoa').click();
  await expect.poll(async () => (await stored(page)).styles?.worn.hair).toBe('hair_cocoa');
  expect((await stored(page)).coins).toBe(50);
  await expect(page.getByTestId('btn-style-action-hair_honey')).toBeDisabled();
  await page.getByTestId('wardrobe-tab-wings').click();
  await page.getByTestId('preview-wings_phoenix').click();
  expect((await stored(page)).styles?.owned).toEqual(['hair_cocoa']);
  await page.getByTestId('btn-style-action-wings_phoenix').click();
  await expect.poll(async () => (await stored(page)).styles?.worn.wings).toBe('wings_phoenix');
  await page.getByTestId('btn-style-action-wings_phoenix').click();
  await expect.poll(async () => (await stored(page)).styles?.worn).toEqual({ hair: 'hair_cocoa' });
  await page.reload();
  expect((await stored(page)).styles?.owned).toEqual(['hair_cocoa', 'wings_phoenix']);
  assertZeroRuntimeErrors(telemetry);
});

test('Dizzy tries things on by herself as the player opens tabs, scrolls and taps', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await open(page, { coins: 200, styles: { owned: ['hair_honey'], worn: { hair: 'hair_honey' } } });
  await page.getByTestId('btn-title-wardrobe').click();
  const trying = page.getByTestId('btn-stop-trying');
  const list = page.locator('.dress-list');
  await page.getByTestId('wardrobe-tab-wings').click();
  await expect(trying).toContainText('Busy Bee');
  await list.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(trying).toContainText('Neon Encore');
  await list.evaluate(el => { el.scrollTop = 0; });
  await expect(trying).toContainText('Busy Bee');
  await page.getByTestId('style-card-wings_angel').getByRole('heading').click();
  await expect(trying).toContainText('Cloud Nine');
  await trying.click();
  await expect(trying).toHaveCount(0);
  // Something she already wears stays on, and trying things on never buys them.
  await page.getByTestId('wardrobe-tab-hair').click();
  await expect(trying).toHaveCount(0);
  await expect(page.getByTestId('style-card-hair_honey')).toHaveAttribute('data-equipped', 'true');
  await page.getByTestId('wardrobe-tab-uniform').click();
  await expect(trying).toBeVisible();
  expect((await stored(page)).styles).toEqual({ owned: ['hair_honey'], worn: { hair: 'hair_honey' } });
  expect((await stored(page)).coins).toBe(200);
});

test('videos only play when asked, and pay only when watched to the end', async ({ page }) => {
  await open(page, { coins: 0 });
  await page.waitForTimeout(600);
  expect(await count(page, 'watched')).toBe(0);
  await page.getByTestId('btn-daily-gift').click();
  await page.getByTestId('btn-collect-gift').click();
  await expect.poll(async () => (await stored(page)).coins).toBe(50);
  await play(page, 'close-early');
  await page.getByTestId('btn-double-gift').click();
  await expect.poll(() => count(page, 'watched')).toBe(1);
  await expect(page.getByTestId('btn-double-gift')).toBeEnabled();
  expect((await stored(page)).coins).toBe(50);
  await expect(page.getByTestId('modal-daily-gift')).toContainText('stopped early');
  await page.evaluate(() => { sessionStorage.removeItem('close-early'); sessionStorage.setItem('no-video', 'yes'); });
  await page.getByTestId('btn-double-gift').click();
  await expect(page.getByTestId('modal-daily-gift')).toContainText('didn’t load');
  await page.evaluate(() => sessionStorage.removeItem('no-video'));
  await page.getByTestId('btn-double-gift').click();
  await expect.poll(async () => (await stored(page)).coins).toBe(100);
  await expect(page.getByTestId('btn-double-gift')).toHaveCount(0);
  await page.getByTestId('btn-close-gift').click();
  await page.reload();
  await page.getByTestId('btn-daily-gift').click();
  await expect(page.getByTestId('btn-collect-gift')).toHaveCount(0);
  await page.getByTestId('btn-close-gift').click();

  // One video covers one boost, even with an empty wallet's worth of coins.
  await goToVenueMap(page);
  await openLevelBriefing(page, 'hustle_hash_1');
  await page.getByTestId('btn-free-boost').click();
  await page.getByTestId('boost-toggle-order_slingshot').click();
  await expect(page.getByTestId('boost-toggle-carry_four')).toBeEnabled();
  await page.getByTestId('btn-start-shift').click();
  await expect(page.getByTestId('btn-pause')).toBeVisible();
  expect((await stored(page)).coins).toBe(100);
  expect(await count(page, 'watched')).toBe(4);
});

test('the starter pack says what is inside, arrives once and leaves the shelf', async ({ page }) => {
  await open(page, { coins: 0 });
  await page.getByTestId('btn-title-store').click();
  await expect(page.getByTestId('store-starter')).toContainText('1,200 coins and the Cloud Nine wings');
  await expect(page.getByTestId('store-saving')).toContainText('37% less');
  await page.getByTestId('store-buy-starter_pack').click();
  await expect(page.getByTestId('store-coins')).toContainText('1,200');
  await expect(page.getByTestId('store-starter')).toHaveCount(0);
  await page.reload();
  await page.getByTestId('btn-title-store').click();
  await page.getByTestId('store-restore').click();
  await expect(page.getByTestId('modal-store')).toContainText('already here');
  expect(await stored(page)).toMatchObject({ coins: 1200, styles: { owned: ['wings_angel'] } });
});

test('each month features its own look, which is sold only then and stays once owned', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2027, 9, 9, 12));
  await open(page, { coins: 0 });
  await page.getByTestId('btn-title-store').click();
  const shelf = page.getByTestId('store-monthly');
  await expect(shelf).toContainText('October’s look');
  await expect(shelf).toContainText('back every October');
  await page.getByTestId('store-buy-wings_bat').click();
  await expect(page.getByTestId('store-buy-wings_bat')).toHaveText('Owned');
  await page.clock.setFixedTime(new Date(2027, 0, 9, 12));
  await page.reload();
  await page.getByTestId('btn-title-store').click();
  await expect(shelf).toContainText('Stardust');
  await expect(shelf).toContainText('Sold all year');
  await page.getByTestId('btn-close-store').click();
  await page.getByTestId('btn-title-wardrobe').click();
  await page.getByTestId('wardrobe-tab-wings').click();
  await expect(page.getByTestId('btn-style-action-wings_bat')).toHaveText('Wear');
  await expect(page.getByTestId('btn-style-action-wings_frost')).toBeDisabled();
  await expect(page.getByTestId('style-card-wings_frost')).toContainText('Back every December');
});

test('the upgrade shop leads to the store and back when coins run short', async ({ page }) => {
  await open(page, { coins: 0 });
  await goToVenueMap(page);
  await openLevelBriefing(page, 'hustle_hash_1');
  await page.getByTestId('btn-pre-shift-shop').click();
  await page.getByTestId('btn-shop-get-coins').click();
  await expect(page.getByTestId('modal-upgrade-shop')).toHaveCount(0);
  await page.getByTestId('store-buy-coins_10000').click();
  await expect(page.getByTestId('store-coins')).toContainText('10,000');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('modal-store')).toHaveCount(0);
  await expect(page.getByTestId('shop-coin-bank')).toContainText('10,000');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('modal-upgrade-shop')).toHaveCount(0);
  await expect(page.getByTestId('btn-start-shift')).toBeVisible();
});

test('the store closes quietly without Google Play, and never appears on the website', async ({ page, browser }) => {
  const telemetry = attachTelemetry(page);
  await page.addInitScript(() => sessionStorage.setItem('offline', 'yes'));
  await open(page, { coins: 9 });
  await expect(page.getByTestId('btn-daily-gift')).toBeVisible();
  await expect(page.getByTestId('btn-title-store')).toHaveCount(0);
  assertZeroRuntimeErrors(telemetry);

  const web = await browser.newPage();
  await openGame(web, { path: '/?nopwa' });
  await expect(web.getByTestId('btn-title-store')).toHaveCount(0);
  await web.getByTestId('btn-daily-gift').click();
  await web.getByTestId('btn-collect-gift').click();
  await expect(web.getByTestId('btn-double-gift')).toHaveCount(0);
  await web.getByTestId('btn-close-gift').click();
  await web.getByTestId('btn-title-wardrobe').click();
  await web.getByTestId('wardrobe-tab-gown').click();
  await expect(web.getByTestId('style-card-gown_gold')).toContainText('Android');
  await web.close();
});

for (const [name, heading] of [['privacy', 'Privacy policy'], ['terms', 'Terms'], ['delete-account', 'Delete your account']]) {
  test(`the ${name} page opens on its own and fits a phone`, async ({ page }) => {
    const response = await page.goto(`/${name}.html`);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    for (const link of await page.locator('a[href^="/"]').evaluateAll(all => all.map(a => (a as HTMLAnchorElement).pathname))) {
      expect((await page.request.get(link)).ok()).toBe(true);
    }
  });
}
