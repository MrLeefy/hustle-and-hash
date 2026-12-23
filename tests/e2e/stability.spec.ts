import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES } from '../../src/data';
import { createInitialState } from '../../src/engine';
import { SAVE_STORAGE_KEY } from '../../src/storage';
import { SHIFT_KEY } from '../../src/storage/shiftCheckpoint';
import {
  assertZeroRuntimeErrors, attachTelemetry, getSnapshot, goToVenueMap, isSeatReadyInLine,
  launchLevel, openGame, openLevelBriefing, readPersistedSave, RICH_SHOP_PATCH, seedProfile,
  waitForEntityBound, waitForSnapshot,
} from './helpers/dinerDriver';

async function blockWrite(page: Page, key: string) {
  await page.evaluate(storageKey => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === storageKey && sessionStorage.getItem('allow-retry') !== 'yes') {
        throw new DOMException('Storage is full', 'QuotaExceededError');
      }
      return write.call(this, name, value);
    };
  }, key);
}

test('A failed device write retries the latest purchases without charging again @stability @save-retry', async ({ page, context }) => {
  const errors = attachTelemetry(page);
  await seedProfile(page, { ...RICH_SHOP_PATCH, coins: 8000 });
  const other = await context.newPage();
  await openGame(other);
  await goToVenueMap(page);
  await blockWrite(page, SAVE_STORAGE_KEY);
  await page.getByTestId('btn-open-shop').click();
  await page.getByTestId('btn-buy-upgrade-coffee_machine').click();
  await page.getByTestId('btn-buy-upgrade-stove_grill').click();
  await page.getByTestId('btn-close-shop').click();
  expect((await readPersistedSave(page))?.coins).toBe(8000);
  const retry = page.getByTestId('retry-save');
  await expect(retry).toBeInViewport();
  await retry.click();
  await expect(retry).toBeVisible();
  await other.getByTestId('btn-toggle-bgm').click();
  await expect(page.getByTestId('retry-save')).toBeVisible();
  await page.getByTestId('btn-back-title').click();
  await expect(page.getByTestId('btn-toggle-bgm')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => sessionStorage.setItem('allow-retry', 'yes'));
  await retry.click();
  await expect(retry).toHaveCount(0);
  await page.reload();
  const saved = (await readPersistedSave(page))!;
  expect(saved.upgradesByVenue.hustle_hash).toMatchObject({ coffee_machine: 1, stove_grill: 1 });
  expect(saved.coins).toBe(7190);
  expect(saved.settings.bgmMuted).toBe(true);
  assertZeroRuntimeErrors(errors);
});

test('A paused paid shift warns when checkpoint storage fills and recovers in place @stability @save-retry', async ({ page }) => {
  const errors = attachTelemetry(page);
  await seedProfile(page, RICH_SHOP_PATCH);
  await blockWrite(page, SHIFT_KEY);
  await launchLevel(page, 'hustle_hash_1', { boosts: ['carry_four'] });
  await waitForSnapshot(page, s => s.elapsedSec >= .4);
  await page.getByTestId('btn-pause').click();
  const retry = page.getByTestId('retry-save');
  await expect(retry).toBeInViewport();
  await page.evaluate(() => sessionStorage.setItem('allow-retry', 'yes'));
  await retry.click();
  await expect(retry).toHaveCount(0);
  await page.reload();
  await page.getByTestId('btn-continue-shift').click();
  const restored = await getSnapshot(page);
  expect(restored.elapsedSec).toBeGreaterThanOrEqual(.4);
  expect(restored.waitress.maxHands).toBe(4);
  expect((await readPersistedSave(page))?.coins).toBe(1110);
  assertZeroRuntimeErrors(errors);
});

test('Retrying a receipt records one payout and one play @stability @save-retry', async ({ page }) => {
  const errors = attachTelemetry(page);
  const state = createInitialState({
    levelId: 'hustle_hash_1', seed: 425, upgrades: { ...DEFAULT_VENUE_UPGRADES },
    decor: { ...DEFAULT_VENUE_DECOR.hustle_hash }, activeBoosts: [], equippedHat: 'none',
  });
  state.nextWaveIndex = state.totalPlannedParties;
  state.breakdown.checkAndTipPoints = 4500;
  state.partiesServed = state.objective.target;
  const { save } = await seedProfile(page, { coins: 200 });
  await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [SHIFT_KEY, JSON.stringify({ state })]);
  await page.reload();
  await blockWrite(page, SAVE_STORAGE_KEY);
  await page.getByTestId('btn-continue-shift').click();
  const receipt = page.getByTestId('modal-shift-result');
  await expect(receipt).toBeVisible();
  const earned = Number(await page.getByTestId('receipt-coins-earned').getAttribute('data-coins'));
  expect(earned).toBeGreaterThan(0);
  const retry = receipt.getByTestId('retry-save');
  await retry.click({ timeout: 3000 });
  await expect(retry).toBeVisible();
  await page.evaluate(() => sessionStorage.setItem('allow-retry', 'yes'));
  await retry.click();
  await expect(retry).toHaveCount(0);
  await page.reload();
  const restored = (await readPersistedSave(page))!;
  expect(restored.coins).toBe(save.coins + earned);
  expect(restored.levels[state.levelId].timesPlayed).toBe(save.levels[state.levelId].timesPlayed + 1);
  assertZeroRuntimeErrors(errors);
});

test('A second open game cannot undo an upgrade by changing a setting @stability', async ({ page, context }) => {
  const other = await context.newPage();
  const errors = [page, other].map(p => attachTelemetry(p));
  await seedProfile(page, RICH_SHOP_PATCH);
  await openGame(other);
  await goToVenueMap(page);
  await page.getByTestId('btn-open-shop').click();
  await page.getByTestId('btn-buy-upgrade-coffee_machine').click();
  const afterPurchase = (await readPersistedSave(page))!;
  expect(afterPurchase.upgradesByVenue.hustle_hash.coffee_machine).toBe(1);
  await other.getByTestId('btn-toggle-bgm').click();
  const afterMute = (await readPersistedSave(page))!;
  expect(afterMute.settings.bgmMuted).toBe(!afterPurchase.settings.bgmMuted);
  expect(afterMute.coins).toBe(afterPurchase.coins);
  expect(afterMute.upgradesByVenue).toEqual(afterPurchase.upgradesByVenue);
  await page.getByTestId('btn-close-shop').click();
  await page.getByTestId('btn-back-title').click();
  await expect(page.getByTestId('btn-toggle-bgm')).toHaveAttribute('aria-pressed', String(afterMute.settings.bgmMuted));
  for (const err of errors) assertZeroRuntimeErrors(err);
});

test('Resize during a guest drag and ignore a stale release over a booth @stability', async ({ page }) => {
  const errors = attachTelemetry(page);
  await openGame(page);
  await launchLevel(page, 'hustle_hash_1');
  const line = await waitForSnapshot(page, s => s.waitingParties.some(isSeatReadyInLine));
  const party = line.waitingParties.find(isSeatReadyInLine)!;
  const guest = await waitForEntityBound(page, 'waiting_party', party.id);
  const canvas = page.getByTestId('game-canvas');
  const touch = { pointerId: 91, pointerType: 'touch', button: 0 };
  await canvas.dispatchEvent('pointerdown', { ...touch, clientX: guest.cx, clientY: guest.cy });
  await canvas.dispatchEvent('pointermove', { ...touch, clientX: guest.cx + 60, clientY: guest.cy });
  await page.setViewportSize({ width: 667, height: 375 });
  await expect.poll(async () => (await canvas.boundingBox())!.width).toBe(667);
  const table = await waitForEntityBound(page, 'table', 'table_1');
  await canvas.dispatchEvent('pointerup', { ...touch, clientX: table.cx, clientY: table.cy });
  const next = await getSnapshot(page);
  expect(next.tables[0].occupiedByPartyId).toBeNull();
  expect(next.selectedPartyId).toBeNull();
  assertZeroRuntimeErrors(errors);
});

test('A swipe with a coalesced move never activates its starting station @stability', async ({ page }) => {
  await openGame(page);
  await launchLevel(page, 'hustle_hash_1');
  const canvas = page.getByTestId('game-canvas');
  const station = await waitForEntityBound(page, 'podium', 'podium');
  const touch = { pointerId: 71, pointerType: 'touch', button: 0, clientX: station.cx, clientY: station.cy };
  await canvas.dispatchEvent('pointerdown', touch);
  await canvas.dispatchEvent('pointerup', { ...touch, clientX: station.cx + 120 });
  expect((await getSnapshot(page)).waitress.currentTask).toBeNull();
});

test('Keyboard focus stays in the active dialog and returns to its opener @stability', async ({ page }) => {
  await openGame(page);
  const how = page.getByTestId('btn-how-to-play');
  await how.click();
  const close = page.getByTestId('btn-close-how-to-play');
  await expect(close).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('modal-how-to-play').getByTestId('copy-install-link')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('modal-how-to-play').getByRole('link', { name: 'Terms' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(how).toBeFocused();
  await openLevelBriefing(page, 'hustle_hash_1');
  const shop = page.getByTestId('btn-pre-shift-shop');
  await shop.click();
  await expect(page.getByTestId('btn-close-shop')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(shop).toBeFocused();
  await expect(page.getByTestId('modal-pre-shift')).toBeVisible();
});

test('Opening a same-origin image leaves the offline game intact @stability @offline-shell', async ({ page, context }) => {
  await page.goto('/?forcepwa');
  await page.getByTestId('btn-install-dismiss').click();
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
  const image = await page.goto('/icons/apple-touch-icon.png');
  expect(image?.headers()['content-type']).toContain('image/png');
  await context.setOffline(true);
  const reopen = await page.goto('/?nopwa');
  expect(reopen?.headers()['content-type']).toContain('text/html');
  await page.getByTestId('btn-play-career').click();
  await expect(page.getByTestId('screen-venue-map')).toBeVisible();
});

async function openWithUpdate(page: Page) {
  await seedProfile(page, RICH_SHOP_PATCH);
  // Give this tab a previous controller. The normal game boot will replace
  // it with /sw.js and fire a real controllerchange before we go offline.
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js?previous', { scope: '/', updateViaCache: 'none' });
  });
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
  await page.goto('/?forcepwa');
  await page.getByTestId('btn-install-dismiss').click();
  const notice = page.getByTestId('update-notice');
  await expect(notice).toBeInViewport();
  return notice;
}

test('Players can copy the clean install link during updates and after Later @stability @offline-shell', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const notice = await openWithUpdate(page);
  await context.setOffline(true);
  const link = 'https://dizzys-diner.vercel.app/';
  const copy = notice.getByTestId('copy-install-link');
  await copy.click();
  await expect(copy).toHaveText('Copied!');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  await notice.getByTestId('update-later').click();
  await page.getByTestId('btn-how-to-play').click();
  const help = page.getByTestId('modal-how-to-play').getByTestId('copy-install-link');
  await help.click();
  await expect(help).toHaveText('Copied!');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
});

test('Clipboard denial offers manual copy without replacing the update actions permanently @stability @offline-shell', async ({ page }) => {
  const notice = await openWithUpdate(page);
  await launchLevel(page, 'hustle_hash_1');
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  await page.setViewportSize({ width: 568, height: 320 });
  await expect(notice.getByTestId('copy-install-link')).toBeInViewport({ ratio: 1 });
  await notice.getByTestId('copy-install-link').click();
  const field = notice.getByRole('textbox', { name: 'Game install link' });
  await expect(field).toHaveValue('https://dizzys-diner.vercel.app/');
  await expect(field).toBeInViewport({ ratio: 1 });
  await expect(notice.getByTestId('update-now')).toBeHidden();
  const countdown = await notice.getByTestId('update-now').textContent();
  await page.waitForTimeout(1200);
  expect(await notice.getByTestId('update-now').textContent()).toBe(countdown);
  await notice.getByRole('button', { name: 'Done' }).click();
  await expect(notice.getByTestId('update-now')).toBeVisible();
  await expect(notice.getByTestId('update-later')).toBeVisible();
  await expect(notice.getByTestId('update-now')).not.toHaveText(countdown!);
});

test('Later on the title defers that update across a shift and back to the map @stability @offline-shell', async ({ page }) => {
  const notice = await openWithUpdate(page);
  await page.getByTestId('update-later').click();
  await expect(notice).toHaveCount(0);
  await launchLevel(page, 'hustle_hash_1');
  await expect(notice).toHaveCount(0);
  await page.getByTestId('btn-pause').click();
  await page.getByTestId('btn-quit-to-map').click();
  await expect(page.getByTestId('screen-venue-map')).toBeVisible();
  await expect(notice).toHaveCount(0);
});

test('A replacement worker can reload a paid shift offline without covering the floor or charging twice @stability', async ({ page, context }) => {
  const errors = attachTelemetry(page);
  const notice = await openWithUpdate(page);
  await page.getByTestId('btn-how-to-play').click();
  await page.getByTestId('btn-close-how-to-play').click();
  await launchLevel(page, 'hustle_hash_1', { boosts: ['carry_four'] });
  await waitForSnapshot(page, s => s.elapsedSec > .25);
  for (const [width, height] of [[568, 320], [667, 375]]) {
    await page.setViewportSize({ width, height });
    await expect(notice).toBeInViewport();
    await expect.poll(() => notice.evaluate(el =>
      el.getBoundingClientRect().top >= document.querySelector('canvas.game-canvas')!.getBoundingClientRect().bottom - 1,
    )).toBe(true);
  }
  await page.getByTestId('btn-pause').click();
  await expect(page.getByTestId('btn-resume')).toBeVisible();
  const before = await getSnapshot(page);
  const paid = await readPersistedSave(page);
  expect(before.waitress.maxHands).toBe(4);
  expect(paid?.coins).toBe(1110);
  await context.setOffline(true);
  await Promise.all([page.waitForEvent('load'), page.getByTestId('update-now').click()]);
  await expect(page.getByTestId('btn-resume')).toBeVisible();
  await expect(notice).toHaveCount(0);
  const after = await getSnapshot(page);
  expect(after.status).toBe('paused');
  expect(after.elapsedSec).toEqual(before.elapsedSec);
  expect(after.waitress.maxHands).toBe(4);
  expect((await readPersistedSave(page))?.coins).toBe(paid!.coins);
  await page.getByTestId('btn-resume').click();
  await waitForSnapshot(page, s => s.elapsedSec > before.elapsedSec + .2);
  assertZeroRuntimeErrors(errors);
});
