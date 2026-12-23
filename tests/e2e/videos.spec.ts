import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES, localDay } from '../../src/data';
import { createInitialState } from '../../src/engine';
import { createDefaultSaveData } from '../../src/storage/persistence';
import { SHIFT_KEY } from '../../src/storage/shiftCheckpoint';
import type { SaveData } from '../../src/types';
import { assertZeroRuntimeErrors, attachTelemetry, goToVenueMap, openGame, openLevelBriefing, readPersistedSave } from './helpers/dinerDriver';
import { usePlayStore } from './helpers/playStore';

const NOON = new Date(2026, 11, 9, 12);
const DAY = localDay(NOON);
const START = 40;
const stored = async (page: Page): Promise<SaveData> => (await readPersistedSave(page))!;
const set = (page: Page, values: Record<string, string>) => page.evaluate(v => {
  for (const [key, value] of Object.entries(v)) sessionStorage.setItem(key, value);
}, values);
const unset = (page: Page, key: string) => page.evaluate(k => sessionStorage.removeItem(k), key);
const count = (page: Page, key: string) => page.evaluate(k => Number(sessionStorage.getItem(k)), key);
const videosUsed = (page: Page) => page.evaluate(() => JSON.parse(localStorage.diner_videos_v1 ?? '{"count":0}').count);

async function open(page: Page, { save, before, android = true, path = '/?nopwa', account }:
  { save?: Partial<SaveData>; before?: Record<string, string>; android?: boolean; path?: string; account?: boolean } = {}) {
  await page.clock.setFixedTime(NOON);
  await page.addInitScript(([s, session]) => {
    if (localStorage.hustle_hash_save_v1) return;
    localStorage.hustle_hash_save_v1 = s;
    for (const [key, value] of Object.entries(JSON.parse(session))) sessionStorage.setItem(key, String(value));
  }, [JSON.stringify({
    ...createDefaultSaveData(), coins: START, updatedAtIso: '2026-12-01T00:00:00.000Z',
    chests: { seed: 'ctest', wins: { dtest: 2 }, days: [], prizes: [] }, ...save,
  }), JSON.stringify(before ?? {})] as const);
  if (android) await usePlayStore(page, { account });
  await openGame(page, { path });
}

interface Place {
  button: string;
  /** Everything up to the moment the button could be on screen. */
  go: (page: Page) => Promise<void>;
  dialog: string;
  says: string;
  paid: (save: SaveData, page: Page) => Promise<boolean>;
  late: string;
}
const freeBoost = (page: Page) => page.evaluate(() => localStorage.diner_free_boost_v1 === '1');
const SHIFT_COINS = 60;
/** Puts a shift one step from its end, then finishes it for real. */
async function finishShift(page: Page, score: number) {
  const state = createInitialState({ levelId: 'hustle_hash_1', seed: 425, upgrades: { ...DEFAULT_VENUE_UPGRADES },
    decor: { ...DEFAULT_VENUE_DECOR.hustle_hash }, activeBoosts: [], equippedHat: 'none' });
  state.nextWaveIndex = state.totalPlannedParties;
  state.breakdown.checkAndTipPoints = score;
  state.partiesServed = state.objective.target;
  await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [SHIFT_KEY, JSON.stringify({ state })]);
  await page.reload();
  await page.getByTestId('btn-continue-shift').click();
}
const places: Record<string, Place> = {
  'daily gift': {
    button: 'btn-double-gift', dialog: 'modal-daily-gift', says: '+50 coins', late: '+50 coins',
    go: async page => {
      await page.getByTestId('btn-daily-gift').click();
      await page.getByTestId('btn-collect-gift').click();
    },
    paid: async save => save.coins === START + 50 + 50,
  },
  'pre-shift boost': {
    button: 'btn-free-boost', dialog: 'modal-pre-shift', says: 'one free boost', late: 'next boost is free',
    go: async page => { await goToVenueMap(page); await openLevelBriefing(page, 'hustle_hash_1'); },
    paid: async (save, page) => save.coins === START && await freeBoost(page),
  },
  'shift results': {
    button: 'btn-double-coins', dialog: 'modal-shift-result', says: `+${SHIFT_COINS} coins`, late: `+${SHIFT_COINS} coins`,
    go: async page => {
      await finishShift(page, SHIFT_COINS * 20);
      await expect(page.getByTestId('receipt-coins-earned')).toHaveAttribute('data-coins', String(SHIFT_COINS));
    },
    paid: async save => save.coins === START + 2 * SHIFT_COINS,
  },
  chest: {
    button: 'btn-video-chest', dialog: 'modal-chest', says: 'for a chest', late: 'chest is ready',
    go: page => page.getByTestId('btn-title-chest').click(),
    paid: async save => save.chests!.days.join() === DAY && save.coins === START,
  },
};

for (const [name, { button, go, dialog, says, paid, late }] of Object.entries(places)) {
  test.describe('the video button: ' + name, () => {
    const isPaid = async (page: Page) => paid(await stored(page), page);

    test('pays what it says, once, even for a double tap', async ({ page }) => {
      const telemetry = attachTelemetry(page);
      await open(page);
      await go(page);
      expect(await count(page, 'watched')).toBe(0);
      await expect(page.getByTestId(button)).toContainText(says);
      expect(await isPaid(page)).toBe(false);
      await set(page, { playing: 'yes' });
      await page.getByTestId(button).evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
      await expect(page.getByTestId(button)).toHaveCount(0);
      expect(await isPaid(page)).toBe(false);
      await unset(page, 'playing');
      await expect.poll(() => isPaid(page)).toBe(true);
      await expect(page.getByTestId(button)).toHaveCount(0);
      expect([await count(page, 'watched'), await videosUsed(page)]).toEqual([1, 1]);
      await expect.poll(() => count(page, 'settled')).toBe(1);
      await page.reload();
      await page.waitForTimeout(300);
      expect(await isPaid(page)).toBe(true);
      assertZeroRuntimeErrors(telemetry);
    });

    test('pays nothing when closed early or not loaded, says why, and can be tried again', async ({ page }) => {
      await open(page);
      await go(page);
      await set(page, { 'close-early': 'yes' });
      await page.getByTestId(button).click();
      await expect(page.getByTestId(dialog)).toContainText('stopped early');
      expect(await isPaid(page)).toBe(false);
      await unset(page, 'close-early');
      await set(page, { 'no-video': 'yes' });
      await page.getByTestId(button).click();
      await expect(page.getByTestId(dialog)).toContainText('didn’t load');
      expect([await isPaid(page), await videosUsed(page)]).toEqual([false, 0]);
      await unset(page, 'no-video');
      await page.getByTestId(button).click();
      await expect.poll(() => isPaid(page)).toBe(true);
    });

    test('pays on the next visit when the app closed before the reward was saved', async ({ page }) => {
      await open(page);
      await go(page);
      await set(page, { crash: 'yes' });
      await page.getByTestId(button).click();
      await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.owed ?? '[]').length)).toBe(1);
      expect(await isPaid(page)).toBe(false);
      await unset(page, 'crash');
      await page.reload();
      await expect(page.getByTestId('store-thanks')).toContainText(late);
      expect([await isPaid(page), await videosUsed(page)]).toEqual([true, 1]);
      await page.reload();
      await page.waitForTimeout(300);
      expect([await isPaid(page), await videosUsed(page)]).toEqual([true, 1]);
    });

    test('pays nothing after a reload in the middle of the video', async ({ page }) => {
      await open(page);
      await go(page);
      await set(page, { playing: 'yes' });
      await page.getByTestId(button).click();
      await page.reload();
      await unset(page, 'playing');
      await page.waitForTimeout(300);
      expect([await isPaid(page), await videosUsed(page)]).toEqual([false, 0]);
    });

    test('is missing when no video is ready, offline, or on the website', async ({ page, browser }) => {
      await open(page, { before: { 'not-ready': 'yes' } });
      await go(page);
      await expect(page.getByTestId(dialog)).toContainText('No video to watch right now');
      await expect(page.getByTestId(button)).toHaveCount(0);
      for (const [android, before] of [[true, { offline: 'yes' }], [false, {}]] as const) {
        const other = await (await browser.newContext()).newPage();
        await open(other, { android, before });
        await go(other);
        await expect(other.getByTestId(dialog)).toBeVisible();
        await other.waitForTimeout(200);
        await expect(other.getByTestId(button)).toHaveCount(0);
        await other.context().close();
      }
    });

    test('stops at eight a day, counting this one', async ({ page }) => {
      await open(page);
      await page.evaluate(day => { localStorage.diner_videos_v1 = JSON.stringify({ day, count: 8 }); }, DAY);
      await page.reload();
      await go(page);
      await expect(page.getByTestId(dialog)).toContainText('every video for today');
      await expect(page.getByTestId(button)).toHaveCount(0);
      await page.evaluate(day => { localStorage.diner_videos_v1 = JSON.stringify({ day, count: 7 }); }, DAY);
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await page.getByTestId(button).click();
      await expect.poll(() => isPaid(page)).toBe(true);
      expect(await videosUsed(page)).toBe(8);
      expect(await page.evaluate(() => JSON.parse(localStorage.diner_videos_v1).day)).toBe(DAY);
    });
  });
}

test('a reward waits for room on a full device, then arrives once', async ({ page }) => {
  await open(page);
  await places['daily gift'].go(page);
  await page.evaluate(() => {
    const real = Storage.prototype.setItem;
    Object.assign(window, { room: () => { Storage.prototype.setItem = real; } });
    Storage.prototype.setItem = function (key: string, value: string) {
      if (this === localStorage) throw new DOMException('full', 'QuotaExceededError');
      real.call(this, key, value);
    };
  });
  await page.getByTestId('btn-double-gift').click();
  await expect(page.getByTestId('modal-daily-gift')).toContainText('Thanks for watching');
  expect((await stored(page)).coins).toBe(START + 50);
  expect(await count(page, 'settled')).toBe(0);
  // Closing the game now loses the unsaved coins, but the phone still owes them.
  await page.reload();
  await expect.poll(async () => (await stored(page)).coins).toBe(START + 100);
  expect(await count(page, 'settled')).toBe(1);
});

test('the limit lifts at midnight while the game stays open', async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 11, 9, 23, 59, 30) });
  await page.addInitScript(() => {
    localStorage.diner_videos_v1 ??= JSON.stringify({ day: '2026-12-09', count: 8 });
  });
  await usePlayStore(page);
  await openGame(page, { path: '/?nopwa' });
  await goToVenueMap(page);
  await openLevelBriefing(page, 'hustle_hash_1');
  await expect(page.getByTestId('modal-pre-shift')).toContainText('every video for today');
  await page.clock.fastForward(40_000);
  await expect(page.getByTestId('btn-free-boost')).toBeVisible();
  await expect(page.getByTestId('modal-pre-shift')).not.toContainText('every video for today');
});

test('a video chest comes once a day, on top of chests from shifts', async ({ page }) => {
  await open(page);
  await page.getByTestId('btn-title-chest').click();
  await page.getByTestId('btn-video-chest').click();
  await expect(page.getByTestId('chest-ready')).toHaveText('A chest is ready');
  await page.getByTestId('btn-open-chest').click();
  await page.getByTestId('btn-skip-chest').click();
  await page.getByTestId('btn-chest-back').click();
  await expect(page.getByTestId('chest-ready')).toHaveText('Win 3 more shifts');
  await expect(page.getByTestId('btn-video-chest')).toHaveCount(0);
  await page.clock.setFixedTime(new Date(2026, 11, 10, 8));
  await page.reload();
  await page.getByTestId('btn-title-chest').click();
  await expect(page.getByTestId('btn-video-chest')).toBeVisible();
});

test('a win fills the chest meter, and the results screen opens the chest', async ({ page }) => {
  await open(page, { save: { chests: { seed: 'ctest', wins: { dtest: 4 }, days: [], prizes: [] } } });
  await finishShift(page, 9000);
  await expect(page.getByTestId('receipt-status')).toHaveAttribute('data-won', 'true');
  await expect(page.getByTestId('receipt-chest')).toContainText('chest is ready');
  if (process.env.SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: process.env.SHOTS + '/results.png' }); }
  await page.getByTestId('btn-result-chest').click();
  await expect(page.getByTestId('chest-ready')).toHaveText('A chest is ready');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('modal-chest')).toHaveCount(0);
  await expect(page.getByTestId('modal-shift-result')).toBeVisible();
});

test('a signed-in player’s video coins and chest reach the cloud', async ({ page }) => {
  await open(page, { account: true, path: '/?forcepwa' });
  await page.getByTestId('btn-title-chest').click();
  await page.getByTestId('btn-video-chest').click();
  await page.getByTestId('btn-open-chest').click();
  await page.getByTestId('btn-close-chest').click();
  await places['daily gift'].go(page);
  await page.getByTestId('btn-double-gift').click();
  await expect(page.getByTestId('modal-daily-gift')).toContainText('Thanks for watching');
  const { coins, chests, styles } = await stored(page);
  expect(chests!.prizes).toHaveLength(1);
  await expect.poll(() => page.evaluate(() => {
    const remote = JSON.parse(sessionStorage.remote);
    return [remote.coins, remote.chests, remote.styles.owned];
  })).toEqual([coins, chests, styles!.owned]);
});
