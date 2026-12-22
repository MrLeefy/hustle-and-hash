import { expect, test } from '@playwright/test';
import {
  RICH_SHOP_PATCH, assertZeroOverflow, assertZeroRuntimeErrors, attachTelemetry, isSeatReadyInLine,
  openLevelBriefing, seedProfile, startShift, tapSeatParty, waitForSnapshot,
} from './helpers/dinerDriver';

for (const earned of [false, true]) {
  test('Diner replay ' + (earned ? 'includes' : 'hides') + ' Wyatt based on Saloon access @regulars', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    const completeLevels = Object.fromEntries(Array.from({ length: 8 }, (_, i) =>
      ['hustle_hash_' + (i + 1), { stars: 1 as const }]));
    await seedProfile(page, { completeLevels, unlockedVenues: earned
      ? ['hustle_hash', 'lagoon_luau', 'moonbase_malt', 'rusty_spur'] : ['hustle_hash', 'lagoon_luau'] });
    await openLevelBriefing(page, 'hustle_hash_9');
    await expect(page.locator('.customer-chip').filter({ hasText: 'Wyatt' })).toHaveCount(earned ? 1 : 0);
    await expect(page.locator('.customer-chip').filter({ hasText: 'Dahlia' })).toHaveCount(1);
    await expect(page.locator('.customer-chip').filter({ hasText: 'Otto' })).toHaveCount(earned ? 1 : 0);
    // A visiting regular has the card at the top. The tip line opens on somebody else.
    if (earned) await expect(page.locator('.comic-speech')).toContainText('Wyatt');
    await expect(page.locator('.customer-tip-line')).toContainText('Tilly');
    assertZeroRuntimeErrors(telemetry);
  });
}

test('Kai arrives alone and can be seated for three courses @regulars', async ({ page }) => {
  const telemetry = attachTelemetry(page);
  await seedProfile(page, RICH_SHOP_PATCH);
  await openLevelBriefing(page, 'lagoon_luau_6');
  await expect(page.locator('.comic-speech')).toContainText('two seats side by side');
  await expect(page.locator('.customer-tip-line')).not.toContainText('Kai');
  await page.locator('.customer-chip').filter({ hasText: 'Kai' }).click();
  await expect(page.locator('.customer-tip-line')).toContainText('two seats side by side');
  await expect(page.locator('.customer-chip-active .guest-face')).toHaveCSS('background-image', /regulars\.webp/);
  await startShift(page);
  const snap = await waitForSnapshot(page, s => s.waitingParties.some(isSeatReadyInLine));
  const guest = snap.waitingParties[0];
  expect(guest.archetype).toBe('kai');
  expect(guest.size).toBe(1);
  const index = snap.tables.findIndex(t => t.capacity === 4);
  await tapSeatParty(page, guest.id, snap.tables[index].id);
  const ready = await waitForSnapshot(page, s => s.tables[index].partyState === 'READY_TO_ORDER', 12000);
  expect(ready.tables[index].occupiedByPartyId).toBe(guest.id);
  await assertZeroOverflow(page);
  assertZeroRuntimeErrors(telemetry);
});

test('Players can inspect the local and visiting guest before a shift @regulars', async ({ page }) => {
  const telemetry = attachTelemetry(page);
  await page.setViewportSize({ width: 667, height: 375 });
  const completeLevels = Object.fromEntries(Array.from({ length: 6 }, (_, i) =>
    ['hollywood_' + (i + 1), { stars: 1 as const }]));
  await seedProfile(page, { unlockedVenues: ['hollywood'], completeLevels });
  await openLevelBriefing(page, 'hollywood_7');
  await expect(page.locator('.comic-speech')).toContainText('Roxie');
  await expect(page.locator('.customer-tip-line')).toContainText('booth color');
  await page.locator('.customer-chip').filter({hasText:'Roxie'}).click();
  await expect(page.locator('.customer-tip-line')).toContainText('Roxie');
  await assertZeroOverflow(page);
  assertZeroRuntimeErrors(telemetry);
});
