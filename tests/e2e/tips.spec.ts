import { expect, test, type Locator, type Page } from '@playwright/test';
import { DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES } from '../../src/data';
import { createInitialState } from '../../src/engine';
import { createDefaultSaveData } from '../../src/storage/persistence';
import { SHIFT_KEY } from '../../src/storage/shiftCheckpoint';
import type { SaveData, StyleId } from '../../src/types';
import { assertZeroRuntimeErrors, attachTelemetry, goToVenueMap, openGame, openLevelBriefing, readPersistedSave } from './helpers/dinerDriver';
import { usePlayStore } from './helpers/playStore';

const SET: StyleId[] = ['hair_headliner', 'trail_headliner', 'wings_headliner', 'gown_headliner'];
const worn = { hair: SET[0], trail: SET[1], wings: SET[2], gown: SET[3] } as NonNullable<SaveData['styles']>['worn'];
const owner = { tips2x: true, styles: { owned: SET, worn } } as Partial<SaveData>;
const stored = async (page: Page) => (await readPersistedSave(page))!;

async function open(page: Page, save: Partial<SaveData> = {}, android = true) {
  await page.addInitScript(s => { localStorage.hustle_hash_save_v1 ??= s; },
    JSON.stringify({ ...createDefaultSaveData(), updatedAtIso: '2026-12-01T00:00:00.000Z', ...save }));
  if (android) await usePlayStore(page);
  await openGame(page, { path: '/?nopwa' });
}

/** Leaves a shift one step from its end, as closing the game there would, then finishes it. */
async function finishShift(page: Page, coins: number, tipLooks: StyleId[] = [], levelId = 'hustle_hash_1') {
  const start = (id: string) => createInitialState({ levelId: id, seed: 425, upgrades: { ...DEFAULT_VENUE_UPGRADES },
    decor: { ...DEFAULT_VENUE_DECOR.hustle_hash }, activeBoosts: [], equippedHat: 'none' });
  // Every shift ends on the first one's simple goal here, so only the coins differ.
  const state = { ...start(levelId), objective: start('hustle_hash_1').objective };
  state.nextWaveIndex = state.totalPlannedParties;
  state.breakdown.checkAndTipPoints = coins * 20;
  state.starThresholds = [1000, 2600, 9000];
  state.partiesServed = state.objective.target;
  await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [SHIFT_KEY, JSON.stringify({ state, tipLooks })]);
  await page.reload();
  await page.getByTestId('btn-continue-shift').click();
  await expect(page.getByTestId('modal-shift-result')).toBeVisible();
}
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); }
};

/** How far an item runs under the buttons, in pixels. */
const below = async (page: Page, item: Locator) => {
  const [box, foot] = [await item.boundingBox(), await page.locator('.receipt-panel .modal-footer').boundingBox()];
  return box!.y + box!.height - foot!.y;
};

for (const [width, height] of [[844, 390], [667, 375], [568, 320]]) {
  test(`a new location and every bonus still show the total and the buttons at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, { ...owner, coins: 0, chests: { seed: 'ctest', wins: { dother: 5 }, days: [], prizes: [] } });
    await finishShift(page, 130, SET, 'hustle_hash_5');
    await expect(page.getByTestId('receipt-coins-earned')).toHaveText('+405');
    await expect(page.getByTestId('btn-visit-venue')).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('receipt-coins-earned')).toBeInViewport({ ratio: 1 });
    expect(await below(page, page.locator('.coin-receipt-total'))).toBeLessThanOrEqual(1);
    for (const id of ['btn-next-shift', 'btn-replay-shift', 'btn-result-map', 'btn-result-shop']) {
      const button = page.getByTestId(id);
      if (await button.count()) await expect(button).toBeInViewport({ ratio: 1 });
    }
    await shot(page, 'worst-owner-' + width);
    // Everything below is reachable, down to a chest that is ready.
    await page.getByTestId('btn-result-chest').scrollIntoViewIfNeeded();
    expect(await below(page, page.getByTestId('receipt-chest'))).toBeLessThanOrEqual(1);
  });

  test(`a new location leaves the video button whole at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, { coins: 0 });
    await finishShift(page, 130, [], 'hustle_hash_5');
    await expect(page.getByTestId('receipt-opened')).toBeVisible();
    await shot(page, 'worst-free-' + width);
    expect(await below(page, page.getByTestId('btn-double-coins'))).toBeLessThanOrEqual(0);
    await expect(page.getByTestId('btn-double-coins')).toBeInViewport({ ratio: 1 });
  });
}

for (const [width, height] of [[844, 390], [667, 375], [1280, 720]]) {
  test(`the receipt shows every bonus at a glance at ${width}x${height}, and adds up to what is saved`, async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await page.setViewportSize({ width, height });
    await open(page, { ...owner, coins: 1000 });
    // 130 from tips and 50 for two stars.
    await finishShift(page, 130, SET);
    const receipt = page.getByTestId('coin-receipt');
    await expect(page.getByTestId('receipt-coins-earned')).toHaveText('+405');
    await expect(page.getByTestId('tip-line-base')).toContainText('+180');
    await expect(page.getByTestId('tip-line-2x')).toHaveText(/2x Tips\+180/);
    await expect(page.getByTestId('tip-line-gown_headliner')).toHaveText('Center Stage +10%+18');
    for (const id of SET.slice(0, 3)) await expect(page.getByTestId('tip-line-' + id)).toContainText('+5%+9');
    expect((await stored(page)).coins).toBe(1405);
    // The whole receipt and the main button are on screen together, with no scrolling.
    expect(await below(page, receipt)).toBeLessThanOrEqual(1);
    await expect(page.getByTestId('btn-next-shift')).toBeInViewport({ ratio: 1 });
    // The upgrade line counts the coins this shift just paid, bonuses included.
    await expect(page.getByTestId('receipt-upgrade')).toContainText('You have 1,405');
    // 2x never becomes 4x.
    await expect(page.getByTestId('btn-double-coins')).toHaveCount(0);
    await expect(page.getByTestId('btn-get-2x')).toHaveCount(0);
    await shot(page, 'receipt-full-' + width);
    // A shift pays once, even after a reload right here.
    await page.reload();
    await expect(page.getByTestId('btn-continue-shift')).toHaveCount(0);
    expect((await stored(page)).coins).toBe(1405);
    assertZeroRuntimeErrors(telemetry);
  });
}

test('counting up can be skipped, and reduced motion skips it by itself', async ({ page }) => {
  await open(page, { ...owner, coins: 0 });
  await finishShift(page, 60, SET);
  await page.getByTestId('coin-receipt').click();
  await expect(page.getByTestId('receipt-coins-earned')).toHaveText('+135', { timeout: 150 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await finishShift(page, 60, SET);
  await expect(page.getByTestId('receipt-coins-earned')).toHaveText('+135', { timeout: 150 });
  await expect(page.locator('.coin-receipt [data-hidden]')).toHaveCount(0);
});

test('a player with no bonuses sees no bonus lines, and one quiet way to the store', async ({ page }) => {
  await open(page, { coins: 10 });
  await finishShift(page, 60);
  await expect(page.getByTestId('coin-receipt')).toHaveCount(0);
  await expect(page.getByTestId('receipt-coins-earned')).toHaveAttribute('data-coins', '60');
  await shot(page, 'receipt-none');
  await expect(page.getByTestId('btn-double-coins')).toContainText('+60 coins');
  await page.getByTestId('btn-get-2x').scrollIntoViewIfNeeded();
  await shot(page, 'receipt-none-link');
  await page.getByTestId('btn-get-2x').click();
  await page.getByTestId('store-buy-tips_2x').click();
  await expect.poll(async () => (await stored(page)).tips2x).toBe(true);
  await page.getByTestId('btn-close-store').click();
  // Bought after the shift, so this one stays as it was. The next one doubles.
  await expect(page.getByTestId('receipt-coins-earned')).toHaveAttribute('data-coins', '60');
  await expect(page.getByTestId('btn-double-coins')).toHaveCount(0);
  expect((await stored(page)).coins).toBe(70);
  await finishShift(page, 60);
  await expect(page.getByTestId('receipt-coins-earned')).toHaveText('+120');
  expect((await stored(page)).coins).toBe(190);
});

test('the outfit without 2x keeps the video, which pays normal coins and joins the total', async ({ page }) => {
  await open(page, { coins: 0, styles: owner.styles });
  await finishShift(page, 100, ['gown_headliner']);
  await expect(page.getByTestId('receipt-coins-earned')).toHaveText('+110');
  await expect(page.getByTestId('btn-double-coins')).toContainText('+100 coins');
  await page.getByTestId('btn-double-coins').click();
  await expect(page.getByTestId('tip-line-video')).toContainText('+100');
  await expect(page.getByTestId('receipt-coins-earned')).toHaveText('+210');
  await expect.poll(async () => (await stored(page)).coins).toBe(210);
});

test('the website and an owner’s other videos', async ({ page, browser }) => {
  await open(page, { ...owner, coins: 0 });
  await goToVenueMap(page);
  await openLevelBriefing(page, 'hustle_hash_1');
  await expect(page.getByTestId('tips-on')).toHaveText('2x tips · outfit +25% coins');
  await expect(page.getByTestId('btn-free-boost')).toBeVisible();
  await shot(page, 'preshift-2x');
  const web = await (await browser.newContext()).newPage();
  await open(web, { coins: 0 }, false);
  await finishShift(web, 60);
  await expect(web.getByTestId('btn-get-2x')).toHaveCount(0);
  await web.context().close();
});

test('the pack goes straight on, is never sold twice, and comes back on a new phone', async ({ page }) => {
  await open(page, { coins: 25 });
  await page.getByTestId('btn-title-store').click();
  await expect(page.getByTestId('store-buy-tips_2x')).toHaveText('$7.99');
  await expect(page.getByTestId('store-tips-set')).toContainText('sold only here');
  await expect(page.getByTestId('store-tips-set')).toContainText('+25% for all four');
  await expect(page.getByTestId('store-buy-vip_outfit')).toHaveCount(0);
  await shot(page, 'store-offers');
  await page.getByTestId('store-buy-vip_pack').click();
  await expect(page.getByTestId('store-tips')).toHaveCount(0);
  const bought = await stored(page);
  expect([bought.tips2x, bought.coins, bought.styles!.worn]).toEqual([true, 25, worn]);
  // Uninstalled: the save is gone, but Google still lists the purchase.
  await page.evaluate(s => { localStorage.hustle_hash_save_v1 = s; }, JSON.stringify(createDefaultSaveData()));
  await page.reload();
  await expect.poll(async () => (await stored(page)).tips2x).toBe(true);
  expect((await stored(page)).styles!.owned).toEqual(SET);
});

test('a 2x owner is offered only the outfit, and slow, canceled or cut-off payments behave', async ({ page }) => {
  await open(page, { tips2x: true });
  await page.getByTestId('btn-title-store').click();
  await expect(page.getByTestId('store-buy-tips_2x')).toHaveCount(0);
  await expect(page.getByTestId('store-buy-vip_pack')).toHaveCount(0);
  const buy = page.getByTestId('store-buy-vip_outfit');
  await expect(buy).toHaveText('$4.99');
  for (const state of ['canceled', 'pending']) {
    await page.evaluate(s => sessionStorage.setItem('next-state', s), state);
    await buy.click();
    await expect(buy).toBeEnabled();
    expect((await stored(page)).styles?.owned ?? []).toEqual([]);
  }
  await expect(page.getByTestId('modal-store')).toContainText('waiting for the payment');
  await page.evaluate(() => { sessionStorage.removeItem('next-state'); sessionStorage.setItem('finish-fails', 'yes'); });
  await buy.click();
  await expect(page.getByTestId('store-tips')).toHaveCount(0);
  await page.evaluate(() => sessionStorage.removeItem('finish-fails'));
  await page.reload();
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.play)[0].acknowledged)).toBe(true);
  expect((await stored(page)).styles!.owned).toEqual(SET);
});

test('the wardrobe says what each piece adds, and what is on now', async ({ page }) => {
  await open(page, owner);
  await page.getByTestId('btn-title-wardrobe').click();
  await expect(page.getByTestId('wardrobe-tip-pct')).toHaveText('+25% coins after each shift');
  for (const [slot, id, pct] of [['wings', SET[2], 5], ['hair', SET[0], 5], ['trail', SET[1], 5], ['gown', SET[3], 10]] as const) {
    await page.getByTestId('wardrobe-tab-' + slot).click();
    const card = page.getByTestId('style-card-' + id);
    await card.scrollIntoViewIfNeeded();
    await expect(card).toContainText(`+${pct}% coins`);
    await page.waitForTimeout(200);
    await shot(page, 'ward-' + slot);
  }
  await page.getByTestId('btn-style-action-gown_headliner').click();
  await expect.poll(async () => (await stored(page)).styles!.worn.gown).toBeUndefined();
  await page.getByTestId('wardrobe-tab-hat').click();
  await page.getByTestId('btn-stop-trying').click();
  await expect(page.getByTestId('wardrobe-tip-pct')).toHaveText('+15% coins after each shift');
});
