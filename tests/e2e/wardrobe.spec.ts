import { expect, test } from '@playwright/test';
import {
  ALL_VENUES_PATCH, assertZeroRuntimeErrors, attachTelemetry, buyAndEquipHat, getSnapshot,
  goToVenueMap, launchLevel, readPersistedSave, seedProfile,
} from './helpers/dinerDriver';

test('Try on, upgrade and reload a complete outfit on two phone sizes @gear', async ({ page }) => {
  const telemetry = attachTelemetry(page);
  const byId = (id: string) => page.getByTestId(id);
  const click = (id: string) => byId(id).click();
  await seedProfile(page, { ...ALL_VENUES_PATCH, coins: 5000 }, { seed: 1005 });
  await goToVenueMap(page);
  await click('btn-open-hats');
  await buyAndEquipHat(page, 'diner_visor');
  await buyAndEquipHat(page, 'red_bandanna');
  await click('btn-pair-diner_visor');
  await click('upgrade-diner_visor');
  await click('confirm-gear-upgrade');
  await expect(byId('wardrobe-bonus')).toContainText('+5% tips');
  await page.setViewportSize({ width: 667, height: 375 });
  await click('wardrobe-tab-uniform');
  await expect(byId('btn-gear-action-midnight')).toBeDisabled();
  await click('preview-midnight');
  await expect(byId('wardrobe-bonus')).toContainText('+16% service');
  await page.getByRole('button', { name: /Trying on/ }).click();
  await expect(byId('wardrobe-bonus')).not.toContainText('service');
  await click('btn-gear-action-mint');
  await click('upgrade-mint');
  await page.getByRole('button', { name: 'Back', exact: true }).last().click();
  await expect(byId('rank-mint')).toHaveAttribute('aria-label', 'Rank 1 of 5');
  await click('upgrade-mint');
  await click('confirm-gear-upgrade');
  await click('wardrobe-tab-shoes');
  await click('btn-gear-action-rainboots');
  await click('wardrobe-tab-cape');
  await click('btn-gear-action-picnic');
  await click('turn-pip');
  for (const [width, height] of [[667, 375], [844, 390]]) {
    await page.setViewportSize({ width, height });
    expect(await page.locator('.dressing-room, .dress-list, .dress-card').evaluateAll(nodes =>
      nodes.every(n => n.scrollWidth <= n.clientWidth + 1))).toBe(true);
  }
  const look = { uniform: 'mint', shoes: 'rainboots', cape: 'picnic' };
  expect(await readPersistedSave(page)).toMatchObject({
    coins: 2847, totalStars: 30, equippedHat: 'red_bandanna', pairedHat: 'diner_visor',
    wardrobe: { look, ranks: { mint: 2, diner_visor: 2, rainboots: 1, picnic: 1 } },
  });
  await page.reload();
  await click('btn-title-wardrobe');
  await expect(byId('wardrobe-bonus')).toContainText('−25% slip time');
  await click('btn-close-hats');
  await goToVenueMap(page);
  await launchLevel(page, 'hustle_hash_1');
  expect((await getSnapshot(page)).waitress.outfit).toEqual({
    ...look, perks: {
      speedBonusPct: 8, tipBonusPct: 5, patienceDecayReductionPct: 7.5, slipRecoveryPct: 25, comboBonusPct: 9,
    },
  });
  assertZeroRuntimeErrors(telemetry);
});
