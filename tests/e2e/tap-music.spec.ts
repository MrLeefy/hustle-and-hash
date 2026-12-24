import { expect, test } from '@playwright/test';
import { DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES } from '../../src/data';
import { createInitialState } from '../../src/engine';
import { SHIFT_KEY } from '../../src/storage/shiftCheckpoint';
import {
  assertZeroExternalAudioRequests, assertZeroRuntimeErrors, attachTelemetry, getSnapshot,
  isSeatReadyInLine, launchLevel, openGame, RICH_SHOP_PATCH, seedProfile, tapOrClickBound,
  waitForEntityBound, waitForSnapshot,
} from './helpers/dinerDriver';

test('One thumb tap walks with slight drift and a quick repeat leaves a guest selected @movement', async ({ page }, info) => {
  const errors = attachTelemetry(page);
  await openGame(page);
  await launchLevel(page, 'hustle_hash_1');
  const booth = await waitForEntityBound(page, 'table', 'table_1');
  const scale = booth.width / 108;
  const x = booth.cx + (615 - 485) * scale, y = booth.cy + (310 - 360) * scale;
  const canvas = page.getByTestId('game-canvas');
  const finger = { pointerId: 88, pointerType: 'touch', clientX: x - 13, clientY: y };
  await canvas.dispatchEvent('pointerdown', finger);
  await canvas.dispatchEvent('pointerup', { ...finger, clientX: x });
  await waitForSnapshot(page, s => Math.hypot(s.waitress.pos.x - 615, s.waitress.pos.y - 310) < 3);
  const state = await waitForSnapshot(page, s => s.waitingParties.some(isSeatReadyInLine));
  const id = state.waitingParties.find(isSeatReadyInLine)!.id;
  const guest = await waitForEntityBound(page, 'waiting_party', id);
  await tapOrClickBound(page, guest, info);
  expect((await getSnapshot(page)).selectedPartyId).toBe(id);
  await tapOrClickBound(page, guest, info);
  expect((await getSnapshot(page)).selectedPartyId).toBe(id);
  await tapOrClickBound(page, booth, info);
  await waitForSnapshot(page, s => s.tables[0].occupiedByPartyId === id);
  assertZeroRuntimeErrors(errors);
});

test('Pinches do not issue jobs and two overlapping taps keep their original order @movement', async ({ page }) => {
  const errors = attachTelemetry(page);
  await openGame(page);
  await launchLevel(page, 'hustle_hash_1');
  const canvas = page.getByTestId('game-canvas');
  const state = await waitForSnapshot(page, s => s.waitingParties.some(isSeatReadyInLine));
  const id = state.waitingParties.find(isSeatReadyInLine)!.id;
  const fingers = async () => {
    const guest = await waitForEntityBound(page, 'waiting_party', id);
    const table = await waitForEntityBound(page, 'table', 'table_1');
    const a = { pointerId: 62, pointerType: 'touch', clientX: guest.cx, clientY: guest.cy };
    const b = { pointerId: 63, pointerType: 'touch', clientX: table.cx, clientY: table.cy };
    await canvas.dispatchEvent('pointerdown', a);
    await canvas.dispatchEvent('pointerdown', b);
    return { a, b };
  };
  const pinch = await fingers();
  await canvas.dispatchEvent('pointerup', { ...pinch.b, clientX: pinch.b.clientX + 45 });
  await canvas.dispatchEvent('pointerup', pinch.a);
  const afterPinch = await getSnapshot(page);
  expect(afterPinch.selectedPartyId).toBeNull();
  expect(afterPinch.tables[0].occupiedByPartyId).toBeNull();
  const pair = await fingers();
  await canvas.dispatchEvent('pointerup', pair.b);
  await canvas.dispatchEvent('pointerup', pair.a);
  expect((await getSnapshot(page)).tables[0].occupiedByPartyId).toBe(id);
  assertZeroRuntimeErrors(errors);
});

test('Guest guide keeps the shift frozen, groups current guests and closes to Pause @guestguide', async ({ page }) => {
  const errors = attachTelemetry(page);
  await page.setViewportSize({ width: 667, height: 375 });
  await openGame(page);
  await launchLevel(page, 'hustle_hash_1');
  await waitForSnapshot(page, s => s.waitingParties.some(isSeatReadyInLine));
  await page.getByTestId('btn-pause').click();
  const paused = await getSnapshot(page);
  const open = page.getByTestId('btn-guest-guide');
  await open.click();
  const guide = page.getByTestId('guest-guide');
  await expect(guide.getByRole('heading', { name: 'Here now' })).toBeVisible();
  await expect(guide.locator('[data-guest="gus"]')).toHaveCount(0);
  await guide.locator('article').last().scrollIntoViewIfNeeded();
  await expect(guide.locator('article').last()).toBeInViewport();
  expect(await guide.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(guide).toHaveCount(0);
  await expect(page.getByTestId('btn-resume')).toBeFocused();
  await open.click();
  await page.getByTestId('btn-guide-back').click();
  expect((await getSnapshot(page)).elapsedSec).toBe(paused.elapsedSec);
  await page.getByTestId('btn-resume').click();
  await waitForSnapshot(page, s => s.elapsedSec > paused.elapsedSec);
  assertZeroRuntimeErrors(errors);
});

for (const venue of ['hustle_hash', 'lagoon_luau', 'moonbase_malt'] as const) {
  test(`The ${venue} theme loops offline and resumes in place @audio @themes`, async ({ page, context }) => {
    const errors = attachTelemetry(page);
    await page.addInitScript(() => {
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        start.apply(this, args);
        if (this.loop && this.buffer && this.buffer.duration > 40) {
          performance.mark('theme-start', { detail: args[1] ?? 0 });
          this.addEventListener('ended', () => performance.mark('theme-end'));
        }
      };
    });
    const state = createInitialState({
      levelId: venue + '_1', seed: 1005, upgrades: { ...DEFAULT_VENUE_UPGRADES },
      decor: { ...DEFAULT_VENUE_DECOR[venue] }, activeBoosts: [], equippedHat: 'none',
    });
    await seedProfile(page, { ...RICH_SHOP_PATCH, settings: { bgmMuted: false, sfxMuted: true } });
    await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [SHIFT_KEY, JSON.stringify({ state })]);
    await page.goto('/?forcepwa');
    await page.getByTestId('btn-install-dismiss').click();
    await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
    await context.setOffline(true);
    await page.reload();
    await page.getByTestId('btn-continue-shift').click();
    const starts = () => page.evaluate(() => performance.getEntriesByName('theme-start')
      .map(entry => (entry as PerformanceMark).detail as number));
    const ends = () => page.evaluate(() => performance.getEntriesByName('theme-end').length);
    await expect.poll(starts).toEqual([0]);
    await waitForSnapshot(page, s => s.elapsedSec > .6);
    const mute = page.getByTestId('btn-hud-mute-bgm');
    await mute.click();
    await expect.poll(ends).toBe(1);
    await mute.click();
    await expect.poll(starts).toHaveLength(2);
    expect((await starts())[1]).toBeGreaterThan(0);
    await page.getByTestId('btn-pause').click();
    await expect.poll(ends).toBe(2);
    await page.getByTestId('btn-resume').click();
    await expect.poll(starts).toHaveLength(3);
    const offsets = await starts();
    expect(offsets[2]).toBeGreaterThan(offsets[1]);
    assertZeroExternalAudioRequests(errors);
    assertZeroRuntimeErrors(errors);
  });
}
