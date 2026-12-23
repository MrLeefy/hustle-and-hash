import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES, UPGRADES } from '../../src/data';
import { createInitialState } from '../../src/engine';
import { SHIFT_KEY } from '../../src/storage/shiftCheckpoint';
import {
  assertZeroRuntimeErrors, attachTelemetry, getSnapshot, goToVenueMap, launchLevel, openGame,
  openLevelBriefing, readPersistedSave, RICH_SHOP_PATCH, seedProfile, waitForSnapshot,
} from './helpers/dinerDriver';

// A frozen window may get its first interaction before queued storage events.
async function missStorageEvents(page: Page) {
  await page.addInitScript(() => {
    window.addEventListener('storage', e => e.stopImmediatePropagation());
  });
}

async function resetCareer(page: Page) {
  await openGame(page);
  await goToVenueMap(page);
  await page.getByRole('button', { name: 'Reset Save' }).click();
  await page.getByTestId('btn-erase-save').click();
}

test('Two activations of one displayed price only buy that tier @interruptions', async ({ page }) => {
  const errors = attachTelemetry(page);
  const coins = 8000;
  await seedProfile(page, { ...RICH_SHOP_PATCH, coins });
  await goToVenueMap(page);
  await page.getByTestId('btn-open-shop').click();
  const buy = page.getByTestId('btn-buy-upgrade-coffee_machine');
  const tiers = UPGRADES.coffee_machine.tiers;
  await expect(buy).toContainText(String(tiers[1].costCoins));
  await buy.evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
  });
  const first = (await readPersistedSave(page))!;
  expect(first.upgradesByVenue.hustle_hash.coffee_machine).toBe(1);
  expect(first.coins).toBe(coins - tiers[1].costCoins);
  await expect(buy).toContainText(String(tiers[2].costCoins));
  // A second tap this fast would be a double tap, not a decision.
  await page.waitForTimeout(500);
  await buy.click();
  const second = (await readPersistedSave(page))!;
  expect(second.upgradesByVenue.hustle_hash.coffee_machine).toBe(2);
  expect(second.coins).toBe(first.coins - tiers[2].costCoins);
  assertZeroRuntimeErrors(errors);
});

test('A reset elsewhere closes a briefing that is no longer unlocked @interruptions', async ({ page, context }) => {
  const errors = attachTelemetry(page);
  await seedProfile(page, RICH_SHOP_PATCH);
  await openLevelBriefing(page, 'lagoon_luau_2');
  const other = await context.newPage();
  await resetCareer(other);
  expect((await readPersistedSave(other))!.levels.lagoon_luau_2.unlocked).toBe(false);
  await page.bringToFront();
  await expect(page.getByTestId('modal-pre-shift')).toHaveCount(0);
  await expect(page.getByTestId('venue-tab-lagoon_luau')).toHaveAttribute('data-unlocked', 'false');
  await expect(page.getByTestId('level-card-hustle_hash_1')).toBeEnabled();
  await expect(page.getByTestId('screen-gameplay')).toHaveCount(0);
  assertZeroRuntimeErrors(errors);
});

test('A restored title reads purchases before a settings change can undo them @interruptions', async ({ page, context }) => {
  const errors = attachTelemetry(page);
  await missStorageEvents(page);
  await seedProfile(page, RICH_SHOP_PATCH);
  const other = await context.newPage();
  await openGame(other);
  await goToVenueMap(other);
  await other.getByTestId('btn-open-shop').click();
  await other.getByTestId('btn-buy-upgrade-coffee_machine').click();
  const paid = (await readPersistedSave(other))!;
  expect(paid.upgradesByVenue.hustle_hash.coffee_machine).toBe(1);
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await page.getByTestId('btn-toggle-bgm').click();
  const after = (await readPersistedSave(page))!;
  expect(after.upgradesByVenue.hustle_hash.coffee_machine).toBe(1);
  expect(after.coins).toBe(paid.coins);
  expect(after.settings.bgmMuted).toBe(!paid.settings.bgmMuted);
  assertZeroRuntimeErrors(errors);
});

test('A frozen paid shift yields to the window that resumed it @interruptions', async ({ page, context }) => {
  const errors = attachTelemetry(page);
  await missStorageEvents(page);
  await seedProfile(page, RICH_SHOP_PATCH);
  await launchLevel(page, 'hustle_hash_1', { boosts: ['carry_four'] });
  await page.getByTestId('btn-pause').click();
  await expect(page.getByTestId('btn-resume')).toBeVisible();
  const paid = (await readPersistedSave(page))!;
  const before = await getSnapshot(page);
  const other = await context.newPage();
  const otherErrors = attachTelemetry(other);
  await openGame(other);
  await other.getByTestId('btn-continue-shift').click();
  await waitForSnapshot(other, s => s.elapsedSec > before.elapsedSec + .25);
  await other.getByTestId('btn-pause').click();
  await expect(other.getByTestId('btn-resume')).toBeVisible();
  const resumed = await getSnapshot(other);
  await page.bringToFront();
  await page.evaluate(() => document.dispatchEvent(new Event('resume')));
  await expect(page.getByTestId('btn-continue-shift')).toBeVisible();
  await expect(page.getByTestId('screen-gameplay')).toHaveCount(0);
  await page.close();
  await other.reload();
  await other.getByTestId('btn-continue-shift').click();
  const after = await getSnapshot(other);
  expect(after.elapsedSec).toBeGreaterThanOrEqual(resumed.elapsedSec);
  expect(after.waitress.maxHands).toBe(4);
  expect((await readPersistedSave(other))!.coins).toBe(paid.coins);
  assertZeroRuntimeErrors(errors);
  assertZeroRuntimeErrors(otherErrors);
});

test('A damaged checkpoint in another window never advertises Continue @interruptions', async ({ page, context }) => {
  const errors = attachTelemetry(page);
  await openGame(page);
  const other = await context.newPage();
  await openGame(other);
  await other.evaluate(key => localStorage.setItem(key, '{"state":{}}'), SHIFT_KEY);
  await other.getByTestId('btn-toggle-bgm').click();
  await expect(page.getByTestId('btn-toggle-bgm')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('btn-continue-shift')).toHaveCount(0);
  assertZeroRuntimeErrors(errors);
});

test('A malformed device profile cannot blank the open career on wake @interruptions', async ({ page }) => {
  const errors = attachTelemetry(page);
  const { key, save } = await seedProfile(page, RICH_SHOP_PATCH);
  await page.evaluate(storageKey => {
    localStorage.setItem(storageKey, 'null');
    document.dispatchEvent(new Event('resume'));
  }, key);
  await page.getByTestId('btn-toggle-bgm').click();
  const recovered = (await readPersistedSave(page))!;
  expect(recovered.coins).toBe(save.coins);
  expect(recovered.levels.lagoon_luau_2.unlocked).toBe(true);
  assertZeroRuntimeErrors(errors);
});

test('A receipt survives wake but a career reset retires its locked replay @interruptions', async ({ page, context }) => {
  const errors = attachTelemetry(page);
  await seedProfile(page, RICH_SHOP_PATCH);
  const state = createInitialState({
    levelId: 'lagoon_luau_2', seed: 22, upgrades: { ...DEFAULT_VENUE_UPGRADES },
    decor: { ...DEFAULT_VENUE_DECOR.lagoon_luau }, activeBoosts: [], equippedHat: 'none',
  });
  state.nextWaveIndex = state.totalPlannedParties;
  await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [SHIFT_KEY, JSON.stringify({ state })]);
  await page.reload();
  await page.getByTestId('btn-continue-shift').click();
  const receipt = page.getByTestId('modal-shift-result');
  await expect(receipt).toBeVisible();
  await page.evaluate(() => document.dispatchEvent(new Event('resume')));
  await expect(page.getByTestId('btn-replay-shift')).toBeVisible();
  await resetCareer(await context.newPage());
  await page.bringToFront();
  await expect(receipt).toHaveCount(0);
  await expect(page.getByTestId('level-card-hustle_hash_1')).toBeEnabled();
  assertZeroRuntimeErrors(errors);
});
