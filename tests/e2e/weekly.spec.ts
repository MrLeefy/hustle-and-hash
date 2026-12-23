import { expect, test, type Page } from '@playwright/test';
import { createDefaultSaveData } from '../../src/storage/persistence';
import { assertZeroOverflow, assertZeroRuntimeErrors, attachTelemetry, getSnapshot, goToVenueMap, openGame, waitForDebugHandle } from './helpers/dinerDriver';

async function open(page: Page, beaten: boolean) {
  const save = createDefaultSaveData('2026-12-22T00:00:00.000Z');
  for (let n = 1; beaten && n <= 5; n++) Object.assign(save.levels['hustle_hash_' + n], { unlocked: true, completed: true, bestStars: 1, bestScore: 900, timesPlayed: 1 });
  await page.addInitScript(s => { if (!localStorage.hustle_hash_save_v1) localStorage.hustle_hash_save_v1 = s; }, JSON.stringify(save));
  // Wednesday of ISO week 53.
  await page.clock.setFixedTime(new Date(2026, 11, 30, 12));
  await openGame(page, { path: '/?nopwa' });
  await goToVenueMap(page);
}

test('the weekly special waits for the first five shifts', async ({ page }) => {
  await open(page, false);
  await expect(page.getByTestId('btn-weekly')).toBeDisabled();
  await expect(page.getByTestId('btn-weekly')).toContainText('Beat Diner Shift 5');
});

test('the weekly special starts from the map and can be continued', async ({ page }) => {
  const telemetry = attachTelemetry(page);
  await open(page, true);
  const entry = page.getByTestId('btn-weekly');
  const box = (await entry.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThanOrEqual(100);
  expect(await entry.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await assertZeroOverflow(page);
  await entry.click();
  await expect(page.locator('#preshift-heading')).toContainText('Weekly Special');
  await expect(page.getByTestId('pre-shift-goal')).toContainText('150 coins');
  await page.getByTestId('btn-start-shift').click();
  await waitForDebugHandle(page);
  expect((await getSnapshot(page)).levelId).toBe('weekly_2026-W53_1');
  await page.reload();
  await page.getByTestId('btn-continue-shift').click();
  await waitForDebugHandle(page);
  expect((await getSnapshot(page)).levelId).toBe('weekly_2026-W53_1');
  assertZeroRuntimeErrors(telemetry);
});
