import { expect, test } from '@playwright/test';
import {
  assertZeroRuntimeErrors, attachTelemetry, getSnapshot, goToVenueMap, isSeatReadyInLine,
  launchLevel, openGame, openLevelBriefing, readPersistedSave, RICH_SHOP_PATCH, seedProfile,
  waitForEntityBound, waitForSnapshot,
} from './helpers/dinerDriver';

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

test('Rotate during a guest drag and ignore a stale release over a booth @stability', async ({ page }) => {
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
  await page.setViewportSize({ width: 375, height: 667 });
  await expect(page.getByTestId('btn-view-line')).toBeVisible();
  const table = await waitForEntityBound(page, 'table', 'table_1');
  await canvas.dispatchEvent('pointerup', { ...touch, clientX: table.cx, clientY: table.cy });
  const next = await getSnapshot(page);
  expect(next.tables[0].occupiedByPartyId).toBeNull();
  expect(next.selectedPartyId).toBeNull();
  await page.getByTestId('btn-view-tables').click();
  await expect(page.getByTestId('btn-zoom-fit')).toBeVisible();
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

test('A replacement worker can reload a paid shift offline without covering the floor or charging twice @stability', async ({ page, context }) => {
  const errors = attachTelemetry(page);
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
  await page.getByTestId('btn-how-to-play').click();
  await page.getByTestId('btn-close-how-to-play').click();
  await launchLevel(page, 'hustle_hash_1', { boosts: ['carry_four'] });
  await waitForSnapshot(page, s => s.elapsedSec > .25);
  for (const [width, height] of [[568, 320], [375, 667]]) {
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
