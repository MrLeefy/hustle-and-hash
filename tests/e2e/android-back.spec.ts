import { expect, test } from '@playwright/test';
import { attachTelemetry, assertZeroRuntimeErrors, goToVenueMap, launchLevel, readPersistedSave, RICH_SHOP_PATCH, seedProfile } from './helpers/dinerDriver';

const back = (page: import('@playwright/test').Page) => page.evaluate(() => window.dinerBack!());

test('Back closes one thing at a time and only leaves from the title @back', async ({ page }) => {
  const errors = attachTelemetry(page);
  await seedProfile(page, RICH_SHOP_PATCH);
  expect(await back(page)).toBe(false);
  await goToVenueMap(page);
  await page.getByTestId('btn-open-shop').click();
  expect(await back(page)).toBe(true);
  await expect(page.getByTestId('btn-close-shop')).toHaveCount(0);
  await expect(page.getByTestId('screen-venue-map')).toBeVisible();
  expect(await back(page)).toBe(true);
  await expect(page.getByTestId('screen-venue-map')).toHaveCount(0);
  await launchLevel(page, 'hustle_hash_1');
  expect(await back(page)).toBe(true);
  await expect(page.getByTestId('btn-resume')).toBeVisible();
  expect(await back(page)).toBe(true);
  await expect(page.getByTestId('btn-resume')).toHaveCount(0);
  assertZeroRuntimeErrors(errors);
});

test('A double tap on Reset Save cannot erase a career @back', async ({ page }) => {
  await seedProfile(page, RICH_SHOP_PATCH);
  await goToVenueMap(page);
  const before = (await readPersistedSave(page))!;
  await page.getByRole('button', { name: 'Reset Save' }).dblclick();
  await page.waitForTimeout(300);
  expect((await readPersistedSave(page))!.coins).toBe(before.coins);
  await page.getByRole('button', { name: 'Reset Save' }).click();
  await expect(page.getByTestId('modal-reset')).toBeInViewport({ ratio: 1 });
  expect(await back(page)).toBe(true);
  await expect(page.getByTestId('modal-reset')).toHaveCount(0);
});

test('A double tap on Buy pays for one tier @back', async ({ page }) => {
  await seedProfile(page, RICH_SHOP_PATCH);
  await goToVenueMap(page);
  await page.getByTestId('btn-open-shop').click();
  await page.getByTestId('btn-buy-upgrade-coffee_machine').dblclick();
  await page.waitForTimeout(200);
  expect((await readPersistedSave(page))!.upgradesByVenue.hustle_hash.coffee_machine).toBe(1);
});
