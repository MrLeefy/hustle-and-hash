import { expect, test } from '@playwright/test';
import {
  assertZeroOverflow, assertZeroRuntimeErrors, attachTelemetry, goToVenueMap,
  launchLevel, seedProfile, selectVenue, startShift, waitForSnapshot,
} from './helpers/dinerDriver';

const route = ['rusty_spur', 'frostbite', 'hollywood'] as const;
for (const venue of route) {
  test('First service and Endless at ' + venue + ' @road-trip', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await seedProfile(page, { unlockedVenues: [venue] });
    await launchLevel(page, venue + '_1');
    await waitForSnapshot(page, s => s.venueId === venue && s.tables.length === 4 && s.elapsedSec > 2);
    await page.getByTestId('btn-pause').click();
    await page.getByTestId('btn-quit-to-map').click();
    await selectVenue(page, venue);
    await page.getByTestId('btn-start-endless').click();
    await startShift(page);
    await waitForSnapshot(page, s => s.mode === 'endless' && s.venueId === venue && s.tables.length === 6);
    await assertZeroOverflow(page);
    assertZeroRuntimeErrors(telemetry);
  });
}

test('Six venues fit a small phone and the final Hard shift starts @road-trip', async ({ page }) => {
  const telemetry = attachTelemetry(page);
  await page.setViewportSize({ width: 667, height: 375 });
  const completeLevels = Object.fromEntries(Array.from({ length: 30 }, (_, i) =>
    ['hollywood_' + (i + 1), { stars: 3 as const }]));
  for (let i = 1; i < 30; i++) completeLevels['extreme_hollywood_' + i] = { stars: 3 };
  await seedProfile(page, { completeLevels, unlockedVenues: [...route] });
  await goToVenueMap(page);
  await expect(page.locator('.venue-tab')).toHaveCount(6);
  await assertZeroOverflow(page);
  await page.getByTestId('btn-mode-extreme').click();
  await launchLevel(page, 'extreme_hollywood_30');
  await waitForSnapshot(page, s => s.levelId === 'extreme_hollywood_30' && s.tables.length === 7);
  await assertZeroOverflow(page);
  assertZeroRuntimeErrors(telemetry);
});
