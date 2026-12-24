import { expect, test } from '@playwright/test';
import {
  assertZeroRuntimeErrors, attachTelemetry, launchLevel, RICH_SHOP_PATCH, seedProfile,
  waitForEntityBound, waitForSnapshot,
} from './helpers/dinerDriver';

test('Rusty Spur tumbleweeds blow in and can be swept by tapping them @saloon', async ({ page }, info) => {
  test.setTimeout(45_000);
  const errors = attachTelemetry(page);
  await seedProfile(page, { ...RICH_SHOP_PATCH, unlockedVenues: ['hustle_hash', 'lagoon_luau', 'moonbase_malt', 'rusty_spur'],
    unlockLevels: ['rusty_spur_21'] }, { seed: 12345 });
  await launchLevel(page, 'rusty_spur_21');
  const rolling = await waitForSnapshot(page, s => s.elapsedSec > 7.7, 12000, 50);
  expect(rolling.hazards.spills.some(s => s.debris === 'tumbleweed')).toBe(false);
  await page.screenshot({path: info.outputPath('rolling.png'), scale: 'css'});
  const floor = await waitForSnapshot(page, s => s.hazards.spills.filter(m => m.debris === 'tumbleweed').length >= 2, 8000);
  const weed = floor.hazards.spills.find(m => m.debris === 'tumbleweed')!;
  const spot = await waitForEntityBound(page, 'spill', weed.id);
  await page.screenshot({path: info.outputPath('floor.png'), scale: 'css'});
  if (info.project.use.hasTouch) await page.touchscreen.tap(spot.cx, spot.cy);
  else await page.mouse.click(spot.cx, spot.cy);
  await waitForSnapshot(page, s => !s.hazards.spills.some(m => m.id === weed.id), 8000);
  assertZeroRuntimeErrors(errors);
});
