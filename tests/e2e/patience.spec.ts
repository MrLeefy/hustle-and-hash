import { expect, test } from '@playwright/test';
import { DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES } from '../../src/data';
import { createInitialState } from '../../src/engine';
import { SHIFT_KEY } from '../../src/storage/shiftCheckpoint';
import {
  ALL_VENUES_PATCH, assertZeroRuntimeErrors, attachTelemetry, clickStation, clickTable, goToVenueMap,
  openGame, readPersistedSave, seedProfile, waitForSnapshot,
} from './helpers/dinerDriver';

test('Extreme shows combined protection before committing coins @patience', async ({ page }) => {
  const telemetry = attachTelemetry(page);
  await seedProfile(page, {
    ...ALL_VENUES_PATCH, coins: 200, upgradesByVenue: { hustle_hash: { plush_booths: 3 } },
  });
  await goToVenueMap(page);
  await page.getByTestId('btn-mode-extreme').click();
  await page.getByTestId('level-card-extreme_hustle_hash_1').click();
  const preview = page.getByTestId('patience-preview');
  await expect(preview).toContainText('Line Normal');
  await expect(preview).toContainText('Booths −30%');
  await page.getByTestId('boost-toggle-patient_people').click();
  await expect(preview).toContainText('Line −35%');
  await expect(preview).toContainText('Booths −54.5%');
  await page.setViewportSize({ width: 375, height: 667 });
  await preview.scrollIntoViewIfNeeded();
  expect(await preview.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.getByTestId('boost-toggle-patient_people').click();
  await expect(preview).toContainText('Booths −30%');
  expect((await readPersistedSave(page))?.coins).toBe(200);
  assertZeroRuntimeErrors(telemetry);
});

test('Portrait Fit shows the live stop number on each tapped booth until service @movement', async ({page}) => {
  const telemetry = attachTelemetry(page);
  const state = createInitialState({
    levelId: 'hustle_hash_1', seed: 1005, upgrades: { ...DEFAULT_VENUE_UPGRADES },
    decor: { ...DEFAULT_VENUE_DECOR.hustle_hash }, activeBoosts: [], equippedHat: 'none',
  });
  state.waitress.pos = {x:1040, y:550};
  for (const i of [0,3]) Object.assign(state.tables[i], {cleanState:'dirty', dirtyDishCount:2});
  await openGame(page);
  await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [SHIFT_KEY, JSON.stringify({state})]);
  await page.reload();
  await page.getByTestId('btn-continue-shift').click();
  await page.setViewportSize({width:375, height:667});
  await page.getByTestId('btn-zoom-fit').click();
  const buttons = page.locator('.fit-booths button');
  const first = buttons.first(), last = buttons.nth(3);
  await first.click();
  await last.click();
  await expect(first).toHaveAccessibleName('Table 1, Bus, stop 1');
  await expect(last.locator('.fit-stop')).toHaveText('2');
  await expect(last.locator('.fit-stop')).toHaveCSS('border-radius', '50%');
  await expect(last.locator('.fit-stop')).toHaveText('1', {timeout:8000});
  await expect(first.locator('.fit-stop')).toHaveCount(0);
  await expect(last.locator('.fit-stop')).toHaveCount(0, {timeout:8000});
  assertZeroRuntimeErrors(telemetry);
});

test('A booth tap diverts Dizzy on the way to the bin and keeps both stacks @patience', async ({ page }) => {
  const telemetry = attachTelemetry(page);
  const state = createInitialState({
    levelId: 'hustle_hash_1', seed: 1005, upgrades: { ...DEFAULT_VENUE_UPGRADES },
    decor: { ...DEFAULT_VENUE_DECOR.hustle_hash }, activeBoosts: [], equippedHat: 'none',
  });
  state.waitress.pos = { x: 320, y: 462 };
  state.waitress.hands.push({ kind: 'DIRTY_DISHES', tableId: 'table_2', dishCount: 2 });
  Object.assign(state.tables[0], { cleanState: 'dirty', dirtyDishCount: 2 });
  await openGame(page);
  await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [SHIFT_KEY, JSON.stringify({state})]);
  await page.reload();
  await page.getByTestId('btn-continue-shift').click();
  await clickStation(page, 'dish_bin');
  await waitForSnapshot(page, s => s.waitress.pos.x > 345 && s.waitress.currentTask?.actionType === 'DROP_DISH_BIN', 3500);
  await clickTable(page, 'table_1');
  // While lifting the stack the original bin stop is still queued. Check
  // that Dizzy resumes that same trip herself after finishing the pickup.
  const bus = await waitForSnapshot(page, s => s.waitress.hands.length === 2 &&
    s.waitress.currentTask?.actionType === 'DROP_DISH_BIN', 5000);
  expect(bus.waitress.hands.map(h => h.kind)).toEqual(['DIRTY_DISHES', 'DIRTY_DISHES']);
  expect(bus.waitress.queueLength).toBe(0);
  await waitForSnapshot(page, s => !s.waitress.hands.length, 8000);
  assertZeroRuntimeErrors(telemetry);
});
