import { expect, test } from '@playwright/test';
import {
  buyAndEquipHat, clickTable, tapSeatParty, getSnapshot, readPersistedSave, launchLevel, ALL_VENUES_PATCH, assertZeroRuntimeErrors, attachTelemetry, goToVenueMap,
  isSeatReadyInLine, seedProfile, startShift, waitForSnapshot,
} from './helpers/dinerDriver';

test('A small phone seats and takes an individual order, then resumes Extreme on the map @extreme', async ({page}) => {
  const telemetry = attachTelemetry(page);
  await seedProfile(page, ALL_VENUES_PATCH, {seed:1005});
  await goToVenueMap(page);
  await expect(page.getByTestId('btn-mode-extreme')).toContainText('Hard Mode');
  await page.getByTestId('btn-mode-extreme').click();
  await expect(page.getByTestId('map-star-total')).toHaveAttribute('data-stars', '0');
  await expect(page.getByTestId('level-card-extreme_hustle_hash_2')).toBeDisabled();
  await page.getByTestId('level-card-extreme_hustle_hash_1').click();
  await expect(page.locator('#preshift-heading')).toContainText('Hard Mode');
  await startShift(page);
  await expect(page.getByTestId('hud-shift-label')).toHaveAttribute('data-mode','Hard');
  await page.setViewportSize({width:667,height:375});
  const s = await waitForSnapshot(page,s => s.waitingParties.some(isSeatReadyInLine),10000);
  const party = s.waitingParties.find(isSeatReadyInLine)!;
  expect(party.members?.map(m=>m.archetype)).toEqual(['poppy','marlowe']);
  await tapSeatParty(page, party.id, 'table_1');
  await waitForSnapshot(page,s=>s.tables[0].partyState==='READY_TO_ORDER',14000);
  await clickTable(page,'table_1');
  const order = await waitForSnapshot(page,s=>s.tables[0].partyState==='WAITING_FOR_FOOD',6000);
  expect(new Set(order.tables[0].members?.map(m => m.dishId)).size).toBe(2);
  await page.getByTestId('btn-pause').click();
  await expect(page.locator('#pause-heading')).toContainText('Hard Mode');
  await page.getByTestId('btn-quit-to-map').click();
  await expect(page.getByTestId('btn-mode-extreme')).toHaveAttribute('aria-pressed','true');
  await page.getByTestId('btn-mode-story').click();
  await expect(page.getByTestId('map-star-total')).toHaveAttribute('data-stars','30');
  assertZeroRuntimeErrors(telemetry);
});


test('Pair, swap and keep two hats through reload and launch @outfit', async ({page}) => {
  const tel = attachTelemetry(page);
  await seedProfile(page,{...ALL_VENUES_PATCH, coins:1000});
  await goToVenueMap(page);
  await page.getByTestId('btn-open-hats').click();
  await buyAndEquipHat(page,'diner_visor');
  await buyAndEquipHat(page,'red_bandanna');
  await page.getByTestId('btn-pair-diner_visor').click();
  await expect(page.getByTestId('wardrobe-bonus')).toContainText('+4% tips · +8% speed');
  await page.getByTestId('btn-hat-action-diner_visor').click();
  await expect(page.getByTestId('wardrobe-bonus')).toContainText('+8% tips · +4% speed');
  expect(await readPersistedSave(page)).toMatchObject({
    coins:580, equippedHat:'diner_visor', pairedHat:'red_bandanna',
  });
  await page.reload();
  await goToVenueMap(page);
  await launchLevel(page,'hustle_hash_1');
  expect((await getSnapshot(page)).waitress).toMatchObject({
    equippedHat:'diner_visor', pairedHat:'red_bandanna', speed:250,
  });
  assertZeroRuntimeErrors(tel);
});
