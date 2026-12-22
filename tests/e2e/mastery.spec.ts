import { expect, test } from '@playwright/test';
import { DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES } from '../../src/data';
import { createInitialState } from '../../src/engine';
import { SHIFT_KEY } from '../../src/storage/shiftCheckpoint';
import {
  assertZeroOverflow, assertZeroRuntimeErrors, attachTelemetry, goToVenueMap, launchLevel,
  seedProfile, waitForSnapshot,
} from './helpers/dinerDriver';

const story = Object.fromEntries(Array.from({length:30}, (_, i) =>
  ['hustle_hash_' + (i + 1), {stars:2 as const}]));

test('The map separates shifts and stars and locks Mastery until this restaurant is complete @mastery', async ({page}) => {
  const telemetry = attachTelemetry(page);
  await page.setViewportSize({width:667,height:375});
  await seedProfile(page, {completeLevels:{hustle_hash_1:{stars:3}}});
  await goToVenueMap(page);
  const progress = page.getByTestId('venue-progress');
  await expect(progress).toContainText('1/30 Shifts');
  await expect(progress).toContainText('3/90 Stars');
  await page.getByTestId('btn-mode-mastery').click();
  await expect(progress).toContainText('0/30 Challenges');
  await expect(page.getByTestId('level-card-mastery_hustle_hash_1')).toBeDisabled();
  await expect(page.getByText(/Finish all 30 Story shifts/)).toBeVisible();
  await assertZeroOverflow(page);
  await page.getByTestId('btn-open-hats').click();
  await page.getByTestId('wardrobe-tab-uniform').click();
  await expect(page.getByTestId('btn-gear-action-checkers')).toBeDisabled();
  await page.getByTestId('preview-checkers').click();
  await assertZeroOverflow(page);
  assertZeroRuntimeErrors(telemetry);
});

test('Two parties arrive together and a reload keeps Mastery selected @mastery', async ({page}) => {
  const telemetry = attachTelemetry(page);
  await seedProfile(page, {completeLevels:story});
  await goToVenueMap(page);
  await page.getByTestId('btn-mode-mastery').click();
  await expect(page.getByTestId('level-card-mastery_hustle_hash_2')).toBeDisabled();
  await launchLevel(page, 'mastery_hustle_hash_1');
  await waitForSnapshot(page, s => s.waitingParties.length === 2);
  await expect(page.getByTestId('hud-shift-label')).toHaveAttribute('data-mode','Mastery');
  await page.getByTestId('btn-pause').click();
  await page.reload();
  await page.getByTestId('btn-continue-shift').click();
  await page.getByTestId('btn-pause').click();
  await expect(page.getByTestId('pause-goal-reminder')).toContainText('Two parties arrive together');
  await page.getByTestId('btn-quit-to-map').click();
  await expect(page.getByTestId('btn-mode-mastery')).toHaveAttribute('aria-pressed','true');
  assertZeroRuntimeErrors(telemetry);
});

test('Mastery prizes are wearable and the last challenge is a VIP blackout @mastery', async ({page}) => {
  const telemetry = attachTelemetry(page);
  const completeLevels = {...story, ...Object.fromEntries(Array.from({length:29}, (_, i) =>
    ['mastery_hustle_hash_' + (i + 1), {stars:1 as const}]))};
  await seedProfile(page, {completeLevels});
  const state = createInitialState({
    levelId:'mastery_hustle_hash_30', seed:425, upgrades:{...DEFAULT_VENUE_UPGRADES},
    decor:{...DEFAULT_VENUE_DECOR.hustle_hash}, activeBoosts:[], equippedHat:'none',
  });
  state.nextWaveIndex = state.totalPlannedParties;
  state.breakdown.checkAndTipPoints = state.starThresholds[0];
  state.partiesServed = state.objective.target;
  await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [SHIFT_KEY, JSON.stringify({state})]);
  await page.reload();
  await page.getByTestId('btn-continue-shift').click();
  await expect(page.getByTestId('modal-shift-result')).toContainText('Soda Shop Swing is in your wardrobe');
  await page.getByTestId('btn-result-map').click();
  await expect(page.getByTestId('venue-progress')).toContainText('30/30 Challenges');
  await expect(page.getByTestId('venue-progress')).toContainText('30/90 Stars');
  await page.getByTestId('btn-open-hats').click();
  await page.getByTestId('wardrobe-tab-uniform').click();
  const prize = page.getByTestId('btn-gear-action-checkers');
  await expect(prize).toHaveText('Equip');
  await prize.click();
  await expect(prize).toHaveText('Remove');
  await page.getByRole('button',{name:'Close Wardrobe'}).first().click();
  await launchLevel(page,'mastery_hustle_hash_30');
  await waitForSnapshot(page,s => s.powerOutageActive && s.tables.length === 7 && s.waitingParties.length === 2);
  await assertZeroOverflow(page);
  assertZeroRuntimeErrors(telemetry);
});
