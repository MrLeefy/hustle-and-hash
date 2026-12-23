import { expect, test } from '@playwright/test';
import { DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES } from '../../src/data';
import { createInitialState, stepSimulation } from '../../src/engine';
import { SHIFT_KEY } from '../../src/storage/shiftCheckpoint';
import { ALL_VENUES_PATCH, openLevelBriefing, seedProfile } from './helpers/dinerDriver';

const upgrades = { stove_grill: 3, waitress_shoes: 3, plush_booths: 3 };

test('A lost no-walkout goal offers a restart that can be turned down @goals', async ({ page }) => {
  await seedProfile(page, ALL_VENUES_PATCH);
  const state = stepSimulation(createInitialState({
    levelId: 'hustle_hash_15', seed: 5, upgrades: { ...DEFAULT_VENUE_UPGRADES }, decor: { ...DEFAULT_VENUE_DECOR.hustle_hash },
    activeBoosts: [], equippedHat: 'none',
  }), 20);
  state.objective.failed = true;
  state.walkouts = 1;
  const resume = async () => {
    await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [SHIFT_KEY, JSON.stringify({ state })]);
    await page.reload();
    await page.getByTestId('btn-continue-shift').click();
    await expect(page.getByTestId('goal-lost')).toBeVisible();
  };
  await resume();
  await expect(page.getByTestId('hud-clock')).toContainText('left');
  await page.getByTestId('btn-goal-keep').click();
  await expect(page.getByTestId('goal-lost')).toBeHidden();
  await expect(page.getByTestId('hud-walkouts')).toHaveAttribute('data-walkouts', '1');
  await page.goto('/?seed=6');
  await resume();
  await page.getByTestId('btn-goal-restart').click();
  await expect(page.getByTestId('hud-walkouts')).toHaveAttribute('data-walkouts', '0');
  await expect(page.getByTestId('goal-lost')).toBeHidden();
});

test('The clipboard shows the higher star goals that come with upgrades @goals', async ({ page }) => {
  await seedProfile(page, { ...ALL_VENUES_PATCH, upgradesByVenue: { hustle_hash: upgrades } });
  await openLevelBriefing(page, 'hustle_hash_1');
  await expect(page.getByTestId('pre-shift-stars')).toContainText('1,600');
  await expect(page.getByTestId('pre-shift-stars')).toContainText('5,800');
  await expect(page.getByTestId('goals-raised')).toBeVisible();
});
