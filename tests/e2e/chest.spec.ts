import { expect, test, type Page } from '@playwright/test';
import { createDefaultSaveData } from '../../src/storage/persistence';
import { CHEST_LOOKS, localDay } from '../../src/data';
import type { SaveData } from '../../src/types';
import { assertZeroRuntimeErrors, attachTelemetry, openGame, readPersistedSave } from './helpers/dinerDriver';
import { usePlayStore } from './helpers/playStore';

const DAY = localDay();
const chests = (wins: number, prizes: string[] = [], days: string[] = []): SaveData['chests'] => ({ seed: 'ctest', wins: { dtest: wins }, days, prizes });
async function open(page: Page, save: Partial<SaveData> = {}, android = false) {
  await page.addInitScript(s => {
    if (!localStorage.hustle_hash_save_v1) localStorage.hustle_hash_save_v1 = s;
  }, JSON.stringify({ ...createDefaultSaveData(), updatedAtIso: '2026-12-01T00:00:00.000Z', daily: { day: DAY, count: 1 }, ...save }));
  if (android) await usePlayStore(page);
  await openGame(page, { path: '/?nopwa' });
}
const stored = async (page: Page) => (await readPersistedSave(page))!;

test('a chest is saved before it opens, survives a reload, and its look can be worn at once', async ({ page }) => {
  const telemetry = attachTelemetry(page);
  // Only legendary looks are left, and one is due, so this chest must hold a look.
  const almost = Array.from({ length: 39 }, (_, i) => i + 1 + ':300');
  await open(page, { coins: 70, chests: chests(200, almost) });
  await page.getByTestId('btn-title-chest').click();
  const room = page.getByTestId('modal-chest');
  await expect(page.getByTestId('chest-ready')).toHaveText('A chest is ready');
  await expect(page.getByTestId('chest-guarantee')).toContainText('next chest holds a legendary');
  await expect(page.locator('[data-tier=legendary]')).toContainText('100%');
  await expect(page.locator('[data-tier=coins]')).toContainText('0%');
  await page.getByTestId('btn-open-chest').click();
  // The prize is already stored while the lid is still closed.
  await expect(room).toHaveAttribute('data-phase', 'opening');
  const { styles, chests: after } = await stored(page);
  expect(styles?.owned).toHaveLength(1);
  expect(after?.prizes).toHaveLength(40);
  await page.reload();
  await page.getByTestId('btn-title-chest').click();
  expect((await stored(page)).styles?.owned).toEqual(styles?.owned);
  await expect(page.getByTestId('btn-open-chest')).toHaveCount(0);
  await expect(page.getByTestId('chest-ready')).toHaveText('Win 5 more shifts');
  await expect(page.getByTestId('chest-guarantee')).toContainText('within 25 chests');
  assertZeroRuntimeErrors(telemetry);
});

test('opening can be skipped, a double tap opens one chest, and the prize goes on with one tap', async ({ page }) => {
  await open(page, { coins: 0, chests: chests(300, Array.from({ length: 39 }, (_, i) => i + 1 + ':300')) });
  await page.getByTestId('btn-title-chest').click();
  await expect(page.getByTestId('chest-ready')).toHaveText('21 chests are ready');
  await page.getByTestId('btn-open-chest').evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
  expect((await stored(page)).chests?.prizes).toHaveLength(40);
  await expect(page.getByTestId('btn-skip-chest')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('chest-news')).toContainText('Legendary');
  await expect(page.getByTestId('btn-wear-prize')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('btn-wear-prize')).toHaveText('Wearing it');
  const { styles } = await stored(page);
  expect(Object.values(styles!.worn)).toEqual(styles!.owned);
  await page.getByTestId('btn-chest-back').click();
  await expect(page.getByTestId('chest-ready')).toHaveText('20 chests are ready');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('modal-chest')).toHaveCount(0);
  await expect(page.getByTestId('btn-title-chest')).toBeFocused();
});

test('reduced motion goes straight to the prize, and a full wardrobe gets coins', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, { coins: 10, chests: chests(5), styles: { owned: CHEST_LOOKS.map(item => item.id), worn: {} } });
  await page.getByTestId('btn-title-chest').click();
  await expect(page.locator('[data-tier=coins]')).toContainText('100%');
  await expect(page.locator('[data-tier=epic]')).toContainText('All found');
  await expect(page.getByTestId('chest-guarantee')).toHaveCount(0);
  await page.getByTestId('btn-open-chest').click();
  await expect(page.getByTestId('modal-chest')).toHaveAttribute('data-phase', 'open');
  await expect(page.getByTestId('chest-news')).toContainText('+300 coins');
  await expect(page.getByTestId('chest-coins')).toContainText('310');
  await expect(page.getByTestId('btn-wear-prize')).toHaveCount(0);
});

test('the website has chests and no video button, and a new player sees no chest yet', async ({ page, browser }) => {
  await open(page, { chests: chests(3) });
  await page.getByTestId('btn-title-chest').click();
  await expect(page.getByTestId('chest-ready')).toHaveText('Win 2 more shifts');
  await expect(page.getByTestId('modal-chest')).toContainText('never sold');
  await expect(page.getByTestId('btn-video-chest')).toHaveCount(0);
  await expect(page.getByTestId('btn-open-chest')).toHaveCount(0);
  const fresh = await browser.newPage();
  await openGame(fresh, { path: '/?nopwa' });
  await expect(fresh.getByTestId('btn-title-chest')).toHaveCount(0);
  await fresh.close();
});

for (const [width, height] of [[844, 390], [667, 375], [568, 320], [1280, 720]]) {
  test(`the chest screen fits ${width}x${height} with every control in reach`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, { totalStars: 9, coins: 12345, chests: chests(8) }, true);
    for (const button of await page.locator('.title-topbar button:visible').all()) {
      const box = (await button.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    await page.getByTestId('btn-title-chest').click();
    // The panel grows a little as it arrives.
    await page.getByTestId('modal-chest').evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    for (const id of ['btn-open-chest', 'btn-video-chest', 'btn-close-chest']) {
      const box = (await page.getByTestId(id).boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      if (width > 568) expect(box.y + box.height).toBeLessThanOrEqual(height);
    }
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/chest-${width}.png` });
    await page.getByTestId('btn-chest-list').click();
    await expect(page.getByTestId('chest-list')).toContainText('Phoenix');
    await expect(page.getByTestId('chest-list')).toContainText('never empty');
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/chest-${width}-list.png` });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('chest-list')).toHaveCount(0);
    await page.getByTestId('btn-open-chest').click();
    if (process.env.SHOTS) { await page.waitForTimeout(1050); await page.screenshot({ path: `${process.env.SHOTS}/chest-${width}-opening.png` }); }
    await expect(page.getByTestId('btn-chest-back')).toBeVisible();
    if (process.env.SHOTS) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOTS}/chest-${width}-open.png` }); }
    const back = (await page.getByTestId('btn-chest-back').boundingBox())!;
    expect(back.y + back.height).toBeLessThanOrEqual(height);
  });
}
