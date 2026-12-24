import { test, expect } from '@playwright/test';
import {
  ALL_VENUES_PATCH,
  RICH_SHOP_PATCH,
  VENUE_LEVEL_IDS,
  assertBoundsClearTopHud,
  assertCanvasHiDpiRatio,
  assertCanvasNonBlank,
  assertZeroExternalAudioRequests,
  assertZeroOverflow,
  assertZeroRuntimeErrors,
  attachTelemetry,
  buyAndEquipHat,
  clickBound,
  clickDecorCard,
  clickPassSlotForTable,
  clickStation,
  clickTable,
  dragSeatParty,
  ensureSpeed15x,
  findBound,
  getBounds,
  getSnapshot,
  goToVenueMap,
  isQueuedTaskPreserved,
  isReadyInLine,
  isSeatReadyInLine,
  launchLevel,
  openGame,
  openHatWardrobe,
  openLevelBriefing,
  openUpgradeShop,
  parseDisplayInt,
  playShiftUntil,
  queueGuaranteedFarTask,
  readButtonVisualState,
  readPersistedSave,
  readTestIdInt,
  seedProfile,
  selectVenue,
  serveSingleTableFullCycle,
  startEndlessFromTitle,
  tapSeatParty,
  waitForEntityBound,
  waitForSnapshot,
} from './helpers/dinerDriver';

test.describe('Tier 1 — Core Feature Coverage (@tier1)', () => {
  test('T1-01 Title Storefront renders cleanly with all controls', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 1001, clearStorage: true });
    await expect(page).toHaveTitle('Dizzys Diner — Diner Management Game');
    await expect(page.getByRole('img', { name: 'Dizzys Diner' })).toBeVisible();
    await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', 'Dizzys Diner');

    await expect(page.getByTestId('screen-title')).toBeVisible();
    // Somebody new starts in the diner. Endless waits on the map until they have played.
    await expect(page.getByTestId('btn-first-shift')).toBeVisible();
    await expect(page.getByTestId('btn-play-career')).toBeVisible();
    await expect(page.getByTestId('btn-endless-shift')).toHaveCount(0);
    await expect(page.getByTestId('btn-how-to-play')).toBeVisible();
    await expect(page.getByTestId('btn-toggle-sfx')).toBeVisible();
    await expect(page.getByTestId('btn-toggle-bgm')).toBeVisible();

    await assertZeroOverflow(page);
    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-02 How To Play modal opens, explains table-side service, and closes', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 1002, clearStorage: true });

    await page.getByTestId('btn-how-to-play').click();
    const modal = page.getByTestId('modal-how-to-play');
    await expect(modal).toBeVisible();

    const modalText = (await modal.textContent()) ?? '';
    expect(modalText).toContain('Dizzy');
    expect(modalText).toMatch(/seat|booth|table/i);
    expect(modalText).toMatch(/order|cook|dish|food/i);
    expect(modalText).not.toMatch(/to-?go counter|pickup counter|counter service/i);

    await page.getByTestId('btn-close-how-to-play').click();
    await expect(modal).toBeHidden();
    await expect(page.getByTestId('screen-title')).toBeVisible();

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-03 Venue Map exposes all 6 venues, 180 shifts, Endless & navigation', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 1003 });

    await goToVenueMap(page);
    await expect(page.getByTestId('screen-venue-map').locator('h1')).toHaveText('Story Mode');
    await expect(page.getByTestId('screen-venue-map')).toContainText('Dizzys Diner');
    await expect(page.getByTestId('map-coin-bank')).toBeVisible();
    await expect(page.getByTestId('map-star-total')).toBeVisible();
    await expect(page.getByTestId('btn-start-endless')).toBeVisible();
    await expect(page.getByTestId('btn-open-shop')).toBeVisible();
    await expect(page.getByTestId('btn-open-hats')).toBeVisible();

    for (const venueId of ['hustle_hash', 'lagoon_luau', 'moonbase_malt', 'rusty_spur', 'frostbite', 'hollywood'] as const) {
      await selectVenue(page, venueId);
      for (const start of [6, 11, 16, 21, 26, 1]) {
        await page.getByTestId('shift-range-' + start).click();
        for (let n = start; n < start + 5; ++n) {
          await expect(page.getByTestId('level-card-' + venueId + '_' + n)).toBeVisible();
        }
      }
      for (const levelId of VENUE_LEVEL_IDS[venueId]) {
        await expect(page.getByTestId(`level-card-${levelId}`)).toBeVisible();
      }
    }

    await page.getByTestId('btn-back-title').click();
    await expect(page.getByTestId('screen-title')).toBeVisible();

    await assertZeroOverflow(page);
    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('@growth Shift 21 unlocks the seventh booth and accepts an order there', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    const completeLevels = Object.fromEntries(Array.from({ length: 20 }, (_, i) =>
      ['hustle_hash_' + (i + 1), { stars: 2 as const, score: 8000 }]));
    await seedProfile(page, { completeLevels });
    await goToVenueMap(page);
    await expect(page.getByTestId('level-card-hustle_hash_21')).toBeEnabled();
    await expect(page.getByTestId('level-card-hustle_hash_22')).toBeDisabled();
    await launchLevel(page, 'hustle_hash_21');
    const s = await waitForSnapshot(page, snap => snap.waitingParties.some(isSeatReadyInLine), 10000);
    expect(s.tables).toHaveLength(7);
    await tapSeatParty(page, s.waitingParties.find(isSeatReadyInLine)!.id, 'table_7');
    await waitForSnapshot(page, snap => snap.tables[6].partyState === 'READY_TO_ORDER', 14000);
    await clickTable(page, 'table_7');
    await waitForSnapshot(page, snap => snap.waitress.hands.some(h => h.kind === 'ORDER_TICKET'), 6500);
    assertZeroRuntimeErrors(telemetry);
  });

  test('T1-04 Pre-Shift Clipboard briefing displays Shift 1 goal, star targets & navigation', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 1004, clearStorage: true });

    await openLevelBriefing(page, 'hustle_hash_1');
    await expect(page.getByTestId('modal-pre-shift')).toBeVisible();

    const goalText = (await page.getByTestId('pre-shift-goal').textContent()) ?? '';
    expect(goalText).toMatch(/6/);

    const starsText = (await page.getByTestId('pre-shift-stars').textContent()) ?? '';
    expect(starsText.replace(/,/g, '')).toMatch(/1600/);
    expect(starsText.replace(/,/g, '')).toMatch(/3400/);
    expect(starsText.replace(/,/g, '')).toMatch(/4900/);

    await expect(page.getByTestId('btn-start-shift')).toBeVisible();
    await expect(page.getByTestId('btn-pre-shift-shop')).toBeVisible();
    await expect(page.getByTestId('btn-pre-shift-back')).toBeVisible();

    await page.getByTestId('btn-pre-shift-back').click();
    await expect(page.getByTestId('modal-pre-shift')).toBeHidden();
    await expect(page.getByTestId('screen-venue-map')).toBeVisible();

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-05 Retro Chrome HUD, non-blank canvas, bounds safety & Pause/Resume/Restart/Quit', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 1005, clearStorage: true });
    await launchLevel(page, 'hustle_hash_1');

    // Verify all gameplay HUD controls
    for (const id of [
      'screen-gameplay',
      'game-canvas',
      'hud-score',
      'hud-star-bar',
      'hud-goal',
      'hud-color-wheel',
      'hud-clock',
      'hud-walkouts',
      'hud-shift-label',
      'btn-speed-toggle',
      'btn-pause',
      'btn-hud-mute-sfx',
      'btn-hud-mute-bgm',
    ]) {
      await expect(page.getByTestId(id)).toBeVisible();
    }

    // Wait until Wave 1 enters so canvas motion check observes unambiguous sprite movement
    await waitForSnapshot(page, (s) => s.elapsedSec >= 2.1, 8_000, 100, 'elapsedSec >= 2.1');
    await assertCanvasNonBlank(page, { requireMotion: true });
    await assertBoundsClearTopHud(page);
    await assertZeroOverflow(page);

    // Pause freeze check
    await page.getByTestId('btn-pause').click();
    await expect(page.getByTestId('modal-pause')).toBeVisible();
    await expect(page.getByTestId('pause-goal-reminder')).toBeVisible();

    const pausedA = await getSnapshot(page);
    expect(pausedA.status).toBe('paused');
    const pause = page.getByTestId('modal-pause');
    const panel = (await pause.boundingBox())!;
    const screen = page.viewportSize()!;
    expect(panel.width * panel.height).toBeLessThan(screen.width * screen.height * 0.22);
    // Three shift controls in the footer and a single guest guide in the header.
    await expect(pause.getByRole('button')).toHaveCount(4);
    await expect(pause.locator('.modal-footer').getByRole('button')).toHaveCount(3);
    await expect(pause.getByRole('button', { name: 'Guest personalities' })).toBeVisible();
    await page.getByTestId('pause-backdrop').click({ position: { x: 12, y: 12 } });
    await expect(page.getByTestId('pause-goal-reminder')).toBeHidden();
    await expect(page.getByTestId('btn-resume')).toBeVisible();
    expect((await pause.boundingBox())!.height).toBeLessThan(80);
    await page.waitForTimeout(900);
    await page.getByTestId('btn-pause-menu').click();
    await expect(page.getByTestId('pause-goal-reminder')).toBeVisible();
    const pausedB = await getSnapshot(page);
    expect(pausedB.elapsedSec).toBe(pausedA.elapsedSec);

    // Resume advances simulation clock
    await page.getByTestId('btn-resume').click();
    await expect(page.getByTestId('modal-pause')).toBeHidden();
    const afterResume = await waitForSnapshot(
      page,
      (s) => s.status === 'active' && s.elapsedSec > pausedA.elapsedSec + 0.4,
      6_000,
      100,
      'clock advances after resume',
    );
    expect(afterResume.elapsedSec).toBeGreaterThan(pausedA.elapsedSec);

    // Restart resets shift clock and score
    await page.getByTestId('btn-pause').click();
    await expect(page.getByTestId('modal-pause')).toBeVisible();
    await page.getByTestId('btn-restart-shift').click();
    await page.getByTestId('btn-restart-shift').click(); // Confirm.
    await expect(page.getByTestId('modal-pause')).toBeHidden();
    const restarted = await waitForSnapshot(
      page,
      (s) => s.status === 'active' && s.elapsedSec < 2.0 && s.score === 0,
      8_000,
      100,
      'restarted shift state',
    );
    expect(restarted.score).toBe(0);
    expect(restarted.walkouts).toBe(0);

    // Quit returns cleanly to Venue Map
    await page.getByTestId('btn-pause').click();
    await page.getByTestId('btn-quit-to-map').click();
    await expect(page.getByTestId('screen-venue-map')).toBeVisible();

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-06 Tap-to-Seat places waiting party at clean booth & paints booth color', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 1006, clearStorage: true });
    await launchLevel(page, 'hustle_hash_1');

    const arrived = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
      100,
      'Wave 1 party waiting in line',
    );
    const party = arrived.waitingParties.find((p) => isSeatReadyInLine(p))!;

    const partyBound = await waitForEntityBound(page, 'waiting_party', party.id, 5_000);
    await clickBound(page, partyBound);

    const afterSelect = await waitForSnapshot(
      page,
      (s) => s.selectedPartyId === party.id,
      4_000,
      80,
      'party selected',
    );
    expect(afterSelect.selectedPartyId).toBe(party.id);

    await clickTable(page, 'table_1');
    const afterSeat = await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_1' && t.occupiedByPartyId === party.id),
      6_000,
      100,
      'party seated at table_1',
    );

    const table1 = afterSeat.tables.find((t) => t.id === 'table_1')!;
    expect(afterSeat.waitingParties.some((p) => p.id === party.id)).toBe(false);
    expect(table1.tableColors.slice(0, party.size)).toEqual(party.seatColors);
    expect(['WALKING_TO_TABLE', 'READING_MENU', 'READY_TO_ORDER']).toContain(table1.partyState);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-07 Drag-and-Drop seats waiting party cleanly onto open booth', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 1007, clearStorage: true });
    await launchLevel(page, 'hustle_hash_1');

    const arrived = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
      100,
      'Wave 1 party waiting in line',
    );
    const party = arrived.waitingParties.find((p) => isSeatReadyInLine(p))!;

    await dragSeatParty(page, party.id, 'table_2');

    const afterSeat = await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_2' && t.occupiedByPartyId === party.id),
      6_000,
      100,
      'party drag-seated at table_2',
    );

    const table2 = afterSeat.tables.find((t) => t.id === 'table_2')!;
    expect(afterSeat.waitingParties.some((p) => p.id === party.id)).toBe(false);
    expect(table2.tableColors.slice(0, party.size)).toEqual(party.seatColors);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-08 Full Table-Side Service Flow (Seat->Order->Wheel->Cook->Pass->Table->Check->Bus)', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 1008, clearStorage: true });
    await launchLevel(page, 'hustle_hash_1', { speed15x: true });

    // Seat Wave 1 at table_1
    const arrived = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    const w1Party = arrived.waitingParties.find((p) => isSeatReadyInLine(p))!;
    await tapSeatParty(page, w1Party.id, 'table_1');

    // Wait READY_TO_ORDER & take order
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_1' && t.partyState === 'READY_TO_ORDER'),
      12_000,
    );
    await clickTable(page, 'table_1');
    const holdingTicket = await waitForSnapshot(
      page,
      (s) => s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET' && h.tableId === 'table_1'),
      8_000,
      80,
      'ORDER_TICKET in Dizzy hand',
    );
    expect(holdingTicket.waitress.hands.some((h) => h.kind === 'ORDER_TICKET')).toBe(true);

    // Drop on Order Wheel -> verify Chef Bram cooks on stove
    await clickStation(page, 'order_wheel');
    await waitForSnapshot(
      page,
      (s) =>
        s.kitchen.stoveSlots.some((slot) => slot.tableId === 'table_1' && slot.status === 'cooking') ||
        s.kitchen.passSlots.some((slot) => slot.tableId === 'table_1' && slot.dishId !== null),
      10_000,
      80,
      'Chef Bram cooking table_1 dish',
    );

    // Pick up plated dish from Kitchen Pass & deliver directly to table_1
    await clickPassSlotForTable(page, 'table_1', 15_000);
    await waitForSnapshot(
      page,
      (s) => s.waitress.hands.some((h) => h.kind === 'COOKED_DISH' && h.tableId === 'table_1'),
      8_000,
      80,
      'Dizzy carrying COOKED_DISH for table_1',
    );
    await clickTable(page, 'table_1');

    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_1' && t.partyState === 'EATING'),
      8_000,
      100,
      'table_1 EATING after direct delivery',
    );

    // Collect check
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_1' && t.partyState === 'READY_FOR_CHECK'),
      15_000,
      120,
      'table_1 READY_FOR_CHECK',
    );
    await clickTable(page, 'table_1');
    const postCheck = await waitForSnapshot(
      page,
      (s) =>
        s.partiesServed >= 1 &&
        s.tables.some((t) => t.id === 'table_1' && t.cleanState === 'dirty' && t.occupiedByPartyId === null),
      8_000,
      100,
      'check collected & table_1 dirty',
    );
    expect(postCheck.score).toBeGreaterThan(0);

    // Bus dirty dishes to Dish Bin
    await clickTable(page, 'table_1');
    await waitForSnapshot(
      page,
      (s) =>
        s.tables.some((t) => t.id === 'table_1' && t.cleanState === 'clean') &&
        s.waitress.hands.some((h) => h.kind === 'DIRTY_DISHES'),
      8_000,
      100,
      'dirty dishes picked up',
    );
    // Land on the floor beside the rim, well outside the original small rectangle.
    const bin = await waitForEntityBound(page, 'dish_bin', 'dish_bin');
    const x = bin.cx - Math.max(36, bin.width * .78);
    if (test.info().project.use.hasTouch) await page.touchscreen.tap(x, bin.cy);
    else await page.mouse.click(x, bin.cy);
    const afterBus = await waitForSnapshot(
      page,
      (s) => s.waitress.hands.length === 0,
      8_000,
      100,
      'dirty dishes deposited in dish_bin',
    );

    expect(await readTestIdInt(page, 'hud-score')).toBe(afterBus.score);
    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-09 Multi-step Action Queue without tappable markers & Double-Tap Check+Bus shortcut (empty hands)', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 1009, clearStorage: true });
    await launchLevel(page, 'hustle_hash_1');

    // Wait for Wave 1 in line & ready stock so podium, coffee_station & jukebox are all unconditionally valid
    await waitForSnapshot(
      page,
      (s) =>
        s.waitingParties.some((p) => isSeatReadyInLine(p)) &&
        s.stations.podiumReadyMenus >= 1 &&
        s.stations.coffeeReadyCups >= 1 &&
        s.stations.jukeboxCooldown <= 0,
      12_000,
      100,
      'Wave 1 waiting & stations ready for queue test',
    );

    const bounds = await getBounds(page);
    const podium = findBound(bounds, 'podium')!;
    const coffeeStation = findBound(bounds, 'coffee_station')!;
    const jukebox = findBound(bounds, 'jukebox')!;
    expect(podium).toBeDefined();
    expect(coffeeStation).toBeDefined();
    expect(jukebox).toBeDefined();

    // Queue 3 valid far-station tasks rapidly -> 1 currentTask + 2 queued (queueLength >= 2)
    await page.mouse.click(podium.cx, podium.cy);
    await page.mouse.click(coffeeStation.cx, coffeeStation.cy);
    await page.mouse.click(jukebox.cx, jukebox.cy);

    const queuedSnap = await waitForSnapshot(
      page,
      (s) => s.waitress.queueLength >= 2,
      4_000,
      50,
      'Dizzy queueLength >= 2',
    );
    expect(queuedSnap.waitress.queueLength).toBeGreaterThanOrEqual(2);
    const queueBadges = (await getBounds(page)).filter((b) => b.id.startsWith('queue_badge_'));
    expect(queueBadges).toHaveLength(0);

    // Speed up to 1.5x, let queue drain cleanly, then explicitly empty any held items at Dish Bin
    await ensureSpeed15x(page);
    await waitForSnapshot(
      page,
      (s) => s.waitress.queueLength === 0 && s.waitress.currentTask === null,
      14_000,
      100,
      'Dizzy queue drained',
    );
    if ((await getSnapshot(page)).waitress.hands.length > 0) {
      await clickStation(page, 'dish_bin');
      await waitForSnapshot(
        page,
        (s) => s.waitress.hands.length === 0,
        8_000,
        100,
        'Dizzy hands emptied at dish_bin',
      );
    }

    // Seat Wave 1 & serve to READY_FOR_CHECK, then double-tap Check+Bus with empty hands
    const wave1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      8_000,
    );
    const w1Party = wave1.waitingParties.find((p) => isSeatReadyInLine(p))!;
    await tapSeatParty(page, w1Party.id, 'table_1');
    const result = await serveSingleTableFullCycle(page, 'table_1', {
      doubleTapCheckBus: true,
      busToDishBin: false,
    });

    expect(result.postCheckSnap.partiesServed).toBeGreaterThanOrEqual(1);
    expect(result.postCheckSnap.score).toBeGreaterThan(0);
    // Double-tap with empty hands collects check AND clears dirty dishes into hands in one stop
    const postDoubleTap = await waitForSnapshot(
      page,
      (s) =>
        s.tables.some((t) => t.id === 'table_1' && t.cleanState === 'clean') &&
        s.waitress.hands.some((h) => h.kind === 'DIRTY_DISHES'),
      6_000,
      100,
      'double-tap Check+Bus clears table into hands',
    );
    expect(postDoubleTap.waitress.hands.some((h) => h.kind === 'DIRTY_DISHES')).toBe(true);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-10 3-Heart Happiness Decay, 1-Heart Flash (<=1.0), Flaming Eyes (<=0.35) & Walkout', async ({ page }) => {
    test.setTimeout(100_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 1010 });
    // moonbase_malt_3 starts with Wave 1 Tilly at t=2s (0.0475/s decay, less early on) and serve_snacks objective (won't end on 1 walkout)
    await launchLevel(page, 'moonbase_malt_3', { speed15x: true });

    const walkoutHud = page.getByTestId('hud-walkouts');
    await expect(walkoutHud).toBeVisible();
    const initialWalkoutDom = await walkoutHud.evaluate((el) => ({
      text: (el.textContent ?? '').trim(),
      className: el.className,
      html: el.innerHTML,
    }));

    const arrived = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.archetype === 'tilly' && isReadyInLine(p)),
      10_000,
      100,
      'Wave 1 Tilly waiting in line',
    );
    const tilly = arrived.waitingParties.find((p) => p.archetype === 'tilly' && isReadyInLine(p))!;
    expect(tilly.hearts).toBeGreaterThan(1.0);
    expect(tilly.isFlashing).toBe(false);
    expect(tilly.hasFlamingEyes).toBe(false);

    // Wait for <= 1.0 heart flashing warning
    const flashingSnap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.id === tilly.id && p.isFlashing && p.hearts <= 1.0),
      55_000,
      150,
      'Tilly 1-heart flashing',
    );
    // Two hearts at 0.0475 per second take 42.1 simulated seconds, or 64.8 while Moonbase is new.
    expect(flashingSnap.elapsedSec - arrived.elapsedSec).toBeGreaterThan(62);
    expect(flashingSnap.elapsedSec - arrived.elapsedSec).toBeLessThan(67);
    expect(flashingSnap.waitingParties.find((p) => p.id === tilly.id)?.isFlashing).toBe(true);

    // Wait for <= 0.35 heart flaming eyes warning
    const flamingSnap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.id === tilly.id && p.hasFlamingEyes && p.hearts <= 0.35),
      22_000,
      100,
      'Tilly flaming eyes <= 0.35',
    );
    expect(flamingSnap.waitingParties.find((p) => p.id === tilly.id)?.hasFlamingEyes).toBe(true);

    // Wait for walkout
    const walkedOut = await waitForSnapshot(
      page,
      (s) => s.walkouts >= 1,
      16_000,
      120,
      'Tilly walkout recorded',
    );
    expect(walkedOut.walkouts).toBeGreaterThanOrEqual(1);
    await expect(walkoutHud).toBeVisible();
    const postWalkoutDom = await walkoutHud.evaluate((el) => ({
      text: (el.textContent ?? '').trim(),
      className: el.className,
      html: el.innerHTML,
    }));
    if (/\d/.test(postWalkoutDom.text)) {
      expect(parseDisplayInt(postWalkoutDom.text)).toBeGreaterThanOrEqual(1);
    } else {
      expect(postWalkoutDom).not.toEqual(initialWalkoutDom);
    }

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-11 Color Match booth painting, seat-streak bonus & Color Wheel HUD', async ({ page }) => {
    test.setTimeout(60_000);
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 1011, clearStorage: true });
    await launchLevel(page, 'hustle_hash_1', { speed15x: true });

    // Wave 1 (t=2s, 2 red) -> seat at table_1, serve & bus clean so table_1 stays painted red
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    const wave1Party = w1.waitingParties.find((p) => isSeatReadyInLine(p))!;
    await tapSeatParty(page, wave1Party.id, 'table_1');

    // Seat Wave 2 (t=11s, 2 blue) at table_2 once arrived to keep waiting line clear
    await serveSingleTableFullCycle(page, 'table_1', { busToDishBin: true });

    const snapAfterW1 = await getSnapshot(page);
    const blueParty = snapAfterW1.waitingParties.find(
      (p) => p.seatColors[0] === 'blue' && isSeatReadyInLine(p),
    );
    if (blueParty) {
      await tapSeatParty(page, blueParty.id, 'table_2');
    }

    // Wait for Wave 3 (t=21s, 2 red) and seat on red-painted table_1
    const w3Snap = await waitForSnapshot(
      page,
      (s) =>
        s.waitingParties.some(
          (p) => p.seatColors[0] === 'red' && p.size === 2 && isSeatReadyInLine(p),
        ),
      25_000,
      150,
      'Wave 3 red party waiting in line',
    );
    const redParty = w3Snap.waitingParties.find(
      (p) => p.seatColors[0] === 'red' && p.size === 2 && isSeatReadyInLine(p),
    )!;
    const scoreBefore = w3Snap.score;

    await tapSeatParty(page, redParty.id, 'table_1');
    const matchedSnap = await waitForSnapshot(
      page,
      (s) => s.colorMatches >= 1 && s.tables.some((t) => t.id === 'table_1' && t.colorStreak >= 2),
      8_000,
      100,
      'Color Match bonus on table_1',
    );

    const table1 = matchedSnap.tables.find((t) => t.id === 'table_1')!;
    expect(matchedSnap.colorMatches).toBeGreaterThanOrEqual(1);
    expect(table1.colorStreak).toBe(2);
    expect(matchedSnap.score).toBeGreaterThanOrEqual(scoreBefore + 200);
    await expect(page.getByTestId('hud-color-wheel')).toBeVisible();

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-12 original Action Chain escalation (x2+) & HUD combo badge', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 1012 });
    await launchLevel(page, 'hustle_hash_2', { speed15x: true });

    // Seat Wave 1 (Poppy t=2s) at table_1 & Wave 2 (Tilly t=10s) at table_2
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');

    const w2 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      15_000,
    );
    await tapSeatParty(page, w2.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_2');

    await waitForSnapshot(
      page,
      (s) =>
        s.tables.some((t) => t.id === 'table_1' && t.partyState === 'READY_TO_ORDER') &&
        s.tables.some((t) => t.id === 'table_2' && t.partyState === 'READY_TO_ORDER'),
      15_000,
      120,
      'both tables READY_TO_ORDER',
    );

    await clickTable(page, 'table_1');
    const afterFirst = await waitForSnapshot(
      page,
      (s) => s.comboAction === 'TAKE_ORDER' && s.combo === 1,
      8_000,
      100,
      'first TAKE_ORDER',
    );
    const scoreAfterFirst = afterFirst.score;

    await clickTable(page, 'table_2');
    const afterSecond = await waitForSnapshot(
      page,
      (s) => s.comboAction === 'TAKE_ORDER' && s.combo === 2,
      8_000,
      100,
      'second TAKE_ORDER chain x2',
    );

    expect(afterSecond.combo).toBe(2);
    expect(afterSecond.comboAction).toBe('TAKE_ORDER');
    expect(afterSecond.score - scoreAfterFirst).toBeGreaterThanOrEqual(40);
    await expect(page.getByTestId('hud-combo')).toBeVisible();
    expect((await page.getByTestId('hud-combo').textContent()) ?? '').toMatch(/2/);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-13 Coffee Machine brews & soothes seated customer (+1.0 heart)', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 1013 });
    await launchLevel(page, 'hustle_hash_2', { speed15x: true });

    // Seat Wave 1 Poppy at table_1 and Wave 2 Tilly (t=10s, fast 0.0425/s decay) at table_2
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');

    const w2 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.archetype === 'tilly' && isSeatReadyInLine(p)),
      15_000,
      120,
      'Wave 2 Tilly waiting in line',
    );
    const tilly = w2.waitingParties.find((p) => p.archetype === 'tilly' && isSeatReadyInLine(p))!;
    await tapSeatParty(page, tilly.id, 'table_2');

    // Take Tilly's order & drop ticket on Order Wheel (leave cooked plate on pass — zero burn!)
    // so table_2 is unambiguously in WAITING_FOR_FOOD (zero TAKE_ORDER vs soothing coffee conflict)
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_2' && t.partyState === 'READY_TO_ORDER'),
      12_000,
    );
    await clickTable(page, 'table_2');
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET'), 8_000);
    await clickStation(page, 'order_wheel');
    await waitForSnapshot(page, (s) => s.waitress.hands.length === 0, 8_000);

    // Wait until Tilly's hearts decay below 2.15 (guaranteed headroom for +1.0 heart <= 3.0 cap!)
    const beforeSnap = await waitForSnapshot(
      page,
      (s) =>
        s.tables.some(
          (t) =>
            t.id === 'table_2' &&
            t.partyState === 'WAITING_FOR_FOOD' &&
            (t.partyHearts ?? 3) < 2.15,
        ),
      18_000,
      150,
      'Tilly WAITING_FOR_FOOD with hearts < 2.15',
    );
    const cupsBefore = beforeSnap.stations.coffeeReadyCups;
    expect(cupsBefore).toBeGreaterThanOrEqual(1);

    await clickStation(page, 'coffee_station');
    const carryingCoffee = await waitForSnapshot(
      page,
      (s) => s.waitress.hands.some((h) => h.kind === 'COFFEE_CUP'),
      8_000,
      100,
      'Dizzy picked up COFFEE_CUP',
    );
    expect(carryingCoffee.stations.coffeeReadyCups).toBeLessThan(cupsBefore);

    // Re-sample hearts right before tapping table_2 for exact delta measurement
    const preDeliverSnap = await getSnapshot(page);
    const heartsBefore = preDeliverSnap.tables.find((t) => t.id === 'table_2')!.partyHearts!;
    await clickTable(page, 'table_2');
    const afterSoothe = await waitForSnapshot(
      page,
      (s) => !s.waitress.hands.some((h) => h.kind === 'COFFEE_CUP'),
      8_000,
      100,
      'Dizzy delivered soothing coffee',
    );
    const heartsAfter = afterSoothe.tables.find((t) => t.id === 'table_2')!.partyHearts!;
    expect(heartsAfter).toBeGreaterThan(heartsBefore + 0.5);

    // Confirm Coffee Machine brews back up automatically
    await waitForSnapshot(
      page,
      (s) => s.stations.coffeeReadyCups >= 1,
      10_000,
      150,
      'Coffee Machine re-brews cup',
    );

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-14 Host Podium dispenses Menu & soothes waiting-line guest (+1.0 heart)', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 1014 });
    await launchLevel(page, 'hustle_hash_2', { speed15x: true });

    // Seat Wave 1 Poppy so Wave 2 Tilly (t=10s, fast 0.0475/s decay) waits cleanly in line
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');

    const beforeSnap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.archetype === 'tilly' && isSeatReadyInLine(p) && p.hearts < 2.45),
      20_000,
      150,
      'waiting Tilly hearts < 2.45',
    );
    const tilly = beforeSnap.waitingParties.find((p) => p.archetype === 'tilly' && isSeatReadyInLine(p))!;
    const menusBefore = beforeSnap.stations.podiumReadyMenus;
    expect(menusBefore).toBeGreaterThanOrEqual(1);

    await clickStation(page, 'podium');
    const holdingMenu = await waitForSnapshot(
      page,
      (s) => s.waitress.hands.some((h) => h.kind === 'MENU'),
      8_000,
      100,
      'Dizzy picked up MENU from podium',
    );
    expect(holdingMenu.stations.podiumReadyMenus).toBeLessThan(menusBefore);

    const tillyBound = await waitForEntityBound(page, 'waiting_party', tilly.id, 5_000);
    const snapRightBefore = await getSnapshot(page);
    const tillyHeartsPre = snapRightBefore.waitingParties.find((p) => p.id === tilly.id)!.hearts;
    await clickBound(page, tillyBound);

    const afterMenu = await waitForSnapshot(
      page,
      (s) => !s.waitress.hands.some((h) => h.kind === 'MENU'),
      8_000,
      100,
      'Dizzy delivered MENU to waiting Tilly',
    );
    const tillyHeartsPost = afterMenu.waitingParties.find((p) => p.id === tilly.id)!.hearts;
    expect(tillyHeartsPost).toBeGreaterThan(tillyHeartsPre + 0.5);

    // Podium restocks automatically
    await waitForSnapshot(
      page,
      (s) => s.stations.podiumReadyMenus >= 1,
      10_000,
      150,
      'Host Podium restocks menu',
    );

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-15 Line-Only Wurlitzer Jukebox calms waiting line & enters cooldown', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 1015 });
    await launchLevel(page, 'hustle_hash_2', { speed15x: true });

    const beforeSnap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.archetype === 'tilly' && isSeatReadyInLine(p) && p.hearts < 2.4),
      20_000,
      150,
      'Wave 2 Tilly waiting with < 2.4 hearts',
    );
    const tilly = beforeSnap.waitingParties.find((p) => p.archetype === 'tilly' && isSeatReadyInLine(p))!;
    const heartsBefore = tilly.hearts;

    await clickStation(page, 'jukebox');
    const afterJukebox = await waitForSnapshot(
      page,
      (s) => s.stations.jukeboxCooldown > 0,
      8_000,
      100,
      'Jukebox activated & entered cooldown',
    );

    const tillyAfter = afterJukebox.waitingParties.find((p) => p.id === tilly.id)!;
    expect(afterJukebox.stations.jukeboxCooldown).toBeGreaterThan(0);
    expect(tillyAfter.hearts).toBeGreaterThan(heartsBefore + 0.45);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-16 Snack & Dessert Counter fulfills Venue 2 side order (+100 pts)', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 1016 });
    await launchLevel(page, 'lagoon_luau_1', { speed15x: true });

    const initSnap = await getSnapshot(page);
    expect(initSnap.stations.snackUnlocked).toBe(true);

    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');

    const snackReqSnap = await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_1' && t.snackRequestedDishId !== null),
      12_000,
      120,
      'table_1 requests snack side order',
    );
    const scoreBefore = snackReqSnap.score;

    await clickStation(page, 'snack_station');
    await waitForSnapshot(
      page,
      (s) => s.waitress.hands.some((h) => h.kind === 'SNACK_PLATE'),
      8_000,
      100,
      'Dizzy picked up SNACK_PLATE',
    );

    await clickTable(page, 'table_1');
    const afterSnack = await waitForSnapshot(
      page,
      (s) =>
        !s.waitress.hands.some((h) => h.kind === 'SNACK_PLATE') &&
        s.tables.some((t) => t.id === 'table_1' && t.snackRequestedDishId === null),
      8_000,
      100,
      'Snack delivered to table_1',
    );

    expect(afterSnack.score).toBeGreaterThanOrEqual(scoreBefore + 100);
    expect(afterSnack.objectiveProgress.type).toBe('serve_snacks');
    expect(afterSnack.objectiveProgress.current).toBeGreaterThanOrEqual(1);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-17 Fizz Malone skips menu reading & completes 3-cup coffee-only loop', async ({ page }) => {
    test.setTimeout(60_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 1017 });
    await launchLevel(page, 'hustle_hash_3', { speed15x: true });

    // Seat Wave 1 Poppy out of the way, wait for Wave 2 Fizz (t=9s)
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');

    const fizzSnap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.archetype === 'fizz' && isSeatReadyInLine(p)),
      15_000,
      120,
      'Fizz Malone waiting in line',
    );
    const fizz = fizzSnap.waitingParties.find(
      (p) => p.archetype === 'fizz' && isSeatReadyInLine(p),
    )!;
    expect(fizz.coursesRemaining).toBe(3);

    await tapSeatParty(page, fizz.id, 'table_2');
    // Fizz skips READING_MENU and jumps directly to READY_TO_ORDER
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_2' && t.partyState === 'READY_TO_ORDER'),
      8_000,
      80,
      'Fizz immediately READY_TO_ORDER',
    );

    // Serve Coffee #1 (no Order Wheel / stove!)
    await waitForSnapshot(page, (s) => s.stations.coffeeReadyCups >= 1, 10_000);
    await clickStation(page, 'coffee_station');
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'COFFEE_CUP'), 8_000);
    await clickTable(page, 'table_2');

    // Wait for Fizz to drink Coffee #1 (EATING) and request Coffee #2 (READY_TO_ORDER again)
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_2' && t.partyState === 'EATING'),
      8_000,
      80,
      'Fizz drinking Coffee #1',
    );
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_2' && t.partyState === 'READY_TO_ORDER'),
      10_000,
      100,
      'Fizz ready for Coffee #2',
    );

    // Fizz must finish the second cup and ask for a third before the check.
    await waitForSnapshot(page, (s) => s.stations.coffeeReadyCups >= 1, 10_000);
    await clickStation(page, 'coffee_station');
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'COFFEE_CUP'), 8_000);
    await clickTable(page, 'table_2');
    await waitForSnapshot(page, s => s.tables[1].partyState === 'EATING', 8_000);
    await waitForSnapshot(page, s => s.tables[1].partyState === 'READY_TO_ORDER', 10_000);

    // Serve Coffee #3
    await waitForSnapshot(page, (s) => s.stations.coffeeReadyCups >= 1, 10_000);
    await clickStation(page, 'coffee_station');
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'COFFEE_CUP'), 8_000);
    await clickTable(page, 'table_2');

    const readyCheck = await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_2' && t.partyState === 'READY_FOR_CHECK'),
      12_000,
      100,
      'Fizz READY_FOR_CHECK after 3 coffees',
    );

    // Confirm Chef Bram's stove was never used for Fizz
    expect(readyCheck.kitchen.stoveSlots.every((slot) => slot.tableId !== 'table_2')).toBe(true);
    expect(readyCheck.objectiveProgress.type).toBe('serve_coffees');
    expect(readyCheck.objectiveProgress.current).toBe(3);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-18 Jinx dine-and-dash sprint & instant non-disruptive tap-to-catch', async ({ page }) => {
    test.setTimeout(60_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 1018 });
    await launchLevel(page, 'hustle_hash_4', { speed15x: true });

    // Seat Wave 1 Poppy at table_1, wait for Wave 2 Jinx (t=9s) and seat at table_2
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');

    const jinxArrival = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.archetype === 'jinx' && isSeatReadyInLine(p)),
      15_000,
      120,
      'Jinx waiting in line',
    );
    const jinx = jinxArrival.waitingParties.find(
      (p) => p.archetype === 'jinx' && isSeatReadyInLine(p),
    )!;
    await tapSeatParty(page, jinx.id, 'table_2');

    // Serve Jinx his main dish
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_2' && t.partyState === 'READY_TO_ORDER'),
      12_000,
    );
    await clickTable(page, 'table_2');
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET'), 8_000);
    await clickStation(page, 'order_wheel');
    await clickPassSlotForTable(page, 'table_2', 18_000);
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'COOKED_DISH'), 8_000);
    await clickTable(page, 'table_2');

    // Wait for Jinx to finish eating and dash (JINX_ESCAPING)
    await waitForSnapshot(
      page,
      (s) => s.escapingParties.some((p) => p.id === jinx.id),
      18_000,
      80,
      'Jinx entering JINX_ESCAPING',
    );

    // Queue a guaranteed-valid distant station task right before catching Jinx to prove non-disruptive tap
    const queued = await queueGuaranteedFarTask(page);
    expect(queued.queuedTaskId).not.toBeNull();
    const scoreBeforeCatch = queued.preSnap.score;

    const jinxBound = await waitForEntityBound(
      page,
      'jinx_escaping',
      jinx.id,
      4_000,
      60,
      'jinx_escaping bound',
    );
    await clickBound(page, jinxBound);

    const afterCatch = await waitForSnapshot(
      page,
      (s) => !s.escapingParties.some((p) => p.id === jinx.id) && s.partiesServed >= 1,
      6_000,
      80,
      'Jinx caught cleanly',
    );

    expect(afterCatch.score).toBeGreaterThan(scoreBeforeCatch);
    expect(afterCatch.walkouts).toBe(0);
    expect(afterCatch.tables.find((t) => t.id === 'table_2')?.cleanState).toBe('dirty');
    expect(isQueuedTaskPreserved(afterCatch, queued)).toBe(true);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-19 Mopsy blue-heart arrival cured by Podium Menu then seated cleanly', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 1019 });
    await launchLevel(page, 'lagoon_luau_2', { speed15x: true });

    // Seat Wave 1 Poppy at table_1
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');

    // Wait for Wave 2 Mopsy (t=9s) settled in line with blue hearts
    const mopsySnap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.archetype === 'mopsy' && isReadyInLine(p)),
      15_000,
      120,
      'Mopsy settled in waiting line',
    );
    const mopsy = mopsySnap.waitingParties.find(
      (p) => p.archetype === 'mopsy' && isReadyInLine(p),
    )!;
    expect(mopsy.blueHearts).toBe(true);
    expect(mopsy.state).toBe('WAITING_BLUE_HEARTS');

    // Deliver Menu from Podium to cure Mopsy
    await clickStation(page, 'podium');
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'MENU'), 8_000);

    const mopsyBound = await waitForEntityBound(page, 'waiting_party', mopsy.id, 5_000);
    await clickBound(page, mopsyBound);

    const curedSnap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.id === mopsy.id && !p.blueHearts && p.state === 'WAITING_IN_LINE'),
      10_000,
      100,
      'Mopsy cured to red hearts',
    );
    const curedMopsy = curedSnap.waitingParties.find((p) => p.id === mopsy.id)!;
    expect(curedMopsy.blueHearts).toBe(false);
    expect(curedMopsy.hearts).toBeGreaterThanOrEqual(1.7);

    // Seat cured Mopsy cleanly at table_2
    await tapSeatParty(page, mopsy.id, 'table_2');
    const seatedSnap = await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_2' && t.occupiedByPartyId === mopsy.id),
      6_000,
      100,
      'Mopsy seated at table_2',
    );
    expect(seatedSnap.tables.find((t) => t.id === 'table_2')?.partyArchetype).toBe('mopsy');

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-20 VIP Marguerite (Shift 5 Boss) spawns & orders 2 cooked courses back-to-back', async ({ page }) => {
    test.setTimeout(75_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 1020 });
    await launchLevel(page, 'hustle_hash_5', { speed15x: true });

    const initial = await getSnapshot(page);
    expect(initial.objectiveProgress.type).toBe('satisfy_vip');

    // Play early waves cleanly until VIP Marguerite arrives & settles in line (t=27s)
    const arrivalRes = await playShiftUntil(
      page,
      (s) =>
        s.waitingParties.some((p) => p.archetype === 'vip_marguerite' && isSeatReadyInLine(p)) ||
        s.tables.some((t) => t.partyArchetype === 'vip_marguerite'),
      40_000,
      { jinxPartyArchetypes: ['vip_marguerite'] },
    );

    const margueriteWaiting = arrivalRes.snapshot.waitingParties.find(
      (p) => p.archetype === 'vip_marguerite' && isSeatReadyInLine(p),
    );
    expect(margueriteWaiting).toBeDefined();
    expect(margueriteWaiting!.isVip).toBe(true);
    expect(margueriteWaiting!.coursesRemaining).toBe(2);

    // Wait for any clean open booth and seat VIP Marguerite
    const openSnap = await playShiftUntil(
      page,
      (s) => s.tables.some((t) => t.cleanState === 'clean' && t.occupiedByPartyId === null && t.capacity >= 2),
      15_000,
      { allowSeating: false },
    );
    const margueriteTable = openSnap.snapshot.tables.find(
      (t) => t.cleanState === 'clean' && t.occupiedByPartyId === null && t.capacity >= 2,
    )!;
    await tapSeatParty(page, margueriteWaiting!.id, margueriteTable.id);

    // Serve Course 1 to VIP Marguerite while stopping before Course 2 order is taken
    await playShiftUntil(
      page,
      (s) => s.tables.some((t) => t.id === margueriteTable.id && t.partyState === 'EATING'),
      25_000,
      { allowSeating: false },
    );

    // After eating Course 1, Marguerite MUST re-enter READY_TO_ORDER (Course 2), NOT READY_FOR_CHECK!
    const course2Snap = await waitForSnapshot(
      page,
      (s) =>
        s.tables.some(
          (t) =>
            t.id === margueriteTable.id &&
            t.partyArchetype === 'vip_marguerite' &&
            t.partyState !== 'EATING',
        ),
      15_000,
      100,
      'VIP Marguerite transitions after Course 1',
    );

    const margueriteAfterC1 = course2Snap.tables.find((t) => t.id === margueriteTable.id)!;
    expect(['READING_MENU', 'READY_TO_ORDER']).toContain(margueriteAfterC1.partyState);
    expect(margueriteAfterC1.partyState).not.toBe('READY_FOR_CHECK');

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-21 VIP Lola Starling (Shift 10 Boss) Paparazzi swarm shooed via 2 non-disruptive taps', async ({ page }) => {
    test.setTimeout(75_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 1021 });
    await launchLevel(page, 'lagoon_luau_5', { speed15x: true });

    expect((await getSnapshot(page)).objectiveProgress.type).toBe('satisfy_vip');

    // Play cleanly until VIP Lola arrives (t=24s) & is seated, then wait for Paparazzi (disable auto-interrupts!)
    const papRes = await playShiftUntil(
      page,
      (s) => s.hazards.paparazziCount >= 1 && s.hazards.paparazzi.length >= 1,
      50_000,
      { enableInterrupts: false },
    );

    const pap = papRes.snapshot.hazards.paparazzi[0];
    expect(pap.tapsRemaining).toBeGreaterThanOrEqual(1);

    // Queue a guaranteed-valid distant Dizzy task beforehand to prove tapping Paparazzi does NOT disrupt Dizzy's queue
    const queued = await queueGuaranteedFarTask(page);
    expect(queued.queuedTaskId).not.toBeNull();
    const scoreBefore = queued.preSnap.score;

    // Tap Paparazzi twice (PAPARAZZI_TAPS_TO_SHOO = 2)
    for (let tap = 0; tap < 2; tap += 1) {
      const snapCheck = await getSnapshot(page);
      if (!snapCheck.hazards.paparazzi.some((p) => p.id === pap.id)) break;
      const papBound = await waitForEntityBound(
        page,
        'paparazzi',
        pap.id,
        3_000,
        60,
        `paparazzi:${pap.id} tap ${tap + 1}`,
      );
      await clickBound(page, papBound);
    }

    const postShoo = await waitForSnapshot(
      page,
      (s) => !s.hazards.paparazzi.some((p) => p.id === pap.id),
      5_000,
      80,
      'Paparazzi shooed away',
    );
    expect(postShoo.score).toBeGreaterThanOrEqual(scoreBefore + 50);
    expect(isQueuedTaskPreserved(postShoo, queued)).toBe(true);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-22 SlippyDishes spill spawns & Dizzy mops it cleanly (+50 pts)', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 1022 });
    // hustle_hash_4: spillIntervalSec=20 (~13.3s real-time at 1.5x); all 6 spill anchors >= 103.9px from waitressStartPos
    await launchLevel(page, 'hustle_hash_4', { speed15x: true });

    // Seat Wave 1 Poppy (hand-free; Dizzy stays idle at waitressStartPos far from all spill anchors)
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');

    const spillSnap = await waitForSnapshot(
      page,
      (s) => s.hazards.spillCount >= 1 && s.hazards.spills.length >= 1,
      25_000,
      150,
      'first SlippyDishes spill',
    );
    const spill = spillSnap.hazards.spills[0];
    expect(spill.kind).toBe('trash'); // Poppy hasn't been served anything yet.
    const scoreBefore = spillSnap.score;

    const spillBound = await waitForEntityBound(page, 'spill', spill.id, 5_000);
    await clickBound(page, spillBound);

    const working = await waitForSnapshot(page, s => s.waitress.animState === 'mop_spill', 6000);
    expect(working.hazards.spills.some(sp => sp.id === spill.id)).toBe(true);
    expect(working.score).toBe(scoreBefore);
    const afterClean = await waitForSnapshot(
      page,
      (s) => !s.hazards.spills.some((sp) => sp.id === spill.id),
      10_000,
      100,
      'spill mopped cleanly',
    );

    expect(afterClean.elapsedSec - working.elapsedSec).toBeGreaterThan(2.4);
    expect(afterClean.score).toBeGreaterThanOrEqual(scoreBefore + 50);
    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-23 Moonbase Malt Shop exhaust blast warning appears & Dizzy shields booth', async ({ page }) => {
    test.setTimeout(60_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 1023 });
    await launchLevel(page, 'moonbase_malt_1', { speed15x: true });

    // Keep Dizzy's queue uncontested (maxQueuedWaitressTasks=1, no soothe/spills/snacks/bussing)
    // so Dizzy reaches rocket_warning well inside the 4.5s sim window
    const rocketRes = await playShiftUntil(
      page,
      (s) => s.hazards.rocketWarningCount >= 1 && s.hazards.rocketWarnings.length >= 1,
      35_000,
      {
        enableInterrupts: false,
        maxQueuedWaitressTasks: 1,
        maxSeatedTotal: 2,
        enableSoothe: false,
        enableSpills: false,
        enableSnacks: false,
        enableBussing: false,
      },
    );

    const rocket = rocketRes.snapshot.hazards.rocketWarnings[0];
    const scoreBefore = rocketRes.snapshot.score;
    const prevObjective = rocketRes.snapshot.objectiveProgress.current;

    const rocketBound = await waitForEntityBound(
      page,
      'rocket_warning',
      rocket.id,
      4_000,
      60,
      `rocket_warning:${rocket.id}`,
    );
    await clickBound(page, rocketBound);

    // Wait strictly for objective completion (never exit early on shieldedBy before score/objective increments)
    const afterShield = await waitForSnapshot(
      page,
      (s) => s.objectiveProgress.current > prevObjective,
      12_000,
      100,
      'Dizzy shields Moonbase Malt Shop exhaust blast & increments objective',
    );

    expect(afterShield.objectiveProgress.type).toBe('shield_rockets');
    expect(afterShield.objectiveProgress.current).toBeGreaterThanOrEqual(1);
    expect(afterShield.score).toBeGreaterThanOrEqual(scoreBefore + 50);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-24 Upgrade Shop deducts exact Coins, advances tier & applies live in-shift', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await seedProfile(page, RICH_SHOP_PATCH, { seed: 1024 });

    await openUpgradeShop(page, 'hustle_hash');
    expect(await readTestIdInt(page, 'shop-coin-bank')).toBe(1200);

    // Purchase waitress_shoes T1 (330 coins)
    await expect(page.getByTestId('upgrade-card-waitress_shoes')).toBeVisible();
    await page.getByTestId('btn-buy-upgrade-waitress_shoes').click();
    await expect.poll(() => readTestIdInt(page, 'shop-coin-bank')).toBe(870);

    // Purchase & select floor_cherry_check decor (160 coins)
    await clickDecorCard(page, 'floor_cherry_check');
    await expect.poll(() => readTestIdInt(page, 'shop-coin-bank')).toBe(710);

    const saved = await readPersistedSave(page);
    expect(saved?.coins).toBe(710);
    expect(saved?.upgradesByVenue.hustle_hash.waitress_shoes).toBe(1);
    expect(saved?.decorByVenue.hustle_hash.floor).toBe('floor_cherry_check');

    await page.getByTestId('btn-close-shop').click();
    await expect(page.getByTestId('modal-upgrade-shop')).toBeHidden();

    await launchLevel(page, 'hustle_hash_1');
    const liveSnap = await getSnapshot(page);
    expect(liveSnap.waitress.shoeTier).toBe(1);
    expect(liveSnap.waitress.speed).toBe(285);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-25 Hat Wardrobe purchase/equip & Pre-Shift Boosts active live in-shift', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await seedProfile(page, RICH_SHOP_PATCH, { seed: 1025 });

    await goToVenueMap(page);
    await openHatWardrobe(page);
    await expect(page.getByTestId('hat-card-diner_visor')).toBeVisible();
    await buyAndEquipHat(page, 'diner_visor'); // 180 coins
    await page.getByTestId('btn-close-hats').click();
    await expect(page.getByTestId('modal-hat-wardrobe')).toBeHidden();

    // Launch hustle_hash_1 with carry_four (90c) + order_slingshot (110c) -> total 380c spent (1200 -> 820)
    await launchLevel(page, 'hustle_hash_1', {
      boosts: ['carry_four', 'order_slingshot'],
    });

    const liveSnap = await getSnapshot(page);
    expect(liveSnap.waitress.equippedHat).toBe('diner_visor');
    expect(liveSnap.waitress.maxHands).toBe(4);
    expect(liveSnap.kitchen.slingshotActive).toBe(true);

    const saved = await readPersistedSave(page);
    expect(saved?.coins).toBe(820);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-26 Endless Shift launches from Title/Map & scores escalating waves', async ({ page }) => {
    test.setTimeout(60_000);
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 1026, clearStorage: true });

    await startEndlessFromTitle(page, { venueId: 'hustle_hash', speed15x: true });
    const startSnap = await getSnapshot(page);
    expect(startSnap.mode).toBe('endless');
    expect(startSnap.levelId).toBe('endless_hustle_hash');
    expect(startSnap.endlessWave).toBeGreaterThanOrEqual(1);
    expect(startSnap.maxWalkouts).toBe(5);
    expect(startSnap.objectiveProgress.type).toBe('survive_waves');

    // Serve at least 1 party completely in Endless mode
    const res = await playShiftUntil(page, (s) => s.partiesServed >= 1, 35_000);
    expect(res.snapshot.partiesServed).toBeGreaterThanOrEqual(1);
    expect(res.snapshot.score).toBeGreaterThan(0);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-27 Audio SFX/BGM Mute toggles persist across reload & sync with HUD', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 1027, clearStorage: true });

    const sfxTitle = page.getByTestId('btn-toggle-sfx');
    const bgmTitle = page.getByTestId('btn-toggle-bgm');
    const sfxBefore = await readButtonVisualState(sfxTitle);
    const bgmBefore = await readButtonVisualState(bgmTitle);

    await sfxTitle.click();
    await bgmTitle.click();

    await expect
      .poll(async () => {
        const save = await readPersistedSave(page);
        return save ? { sfx: save.settings.sfxMuted, bgm: save.settings.bgmMuted } : null;
      })
      .toEqual({ sfx: true, bgm: true });

    const sfxMutedState = await readButtonVisualState(sfxTitle);
    const bgmMutedState = await readButtonVisualState(bgmTitle);
    expect(sfxMutedState).not.toEqual(sfxBefore);
    expect(bgmMutedState).not.toEqual(bgmBefore);

    // Reload and verify persisted mute states stay active
    await page.reload();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    const saveAfterReload = await readPersistedSave(page);
    expect(saveAfterReload?.settings.sfxMuted).toBe(true);
    expect(saveAfterReload?.settings.bgmMuted).toBe(true);
    expect(await readButtonVisualState(page.getByTestId('btn-toggle-sfx'))).toEqual(sfxMutedState);
    expect(await readButtonVisualState(page.getByTestId('btn-toggle-bgm'))).toEqual(bgmMutedState);

    // Verify HUD mute buttons reflect synced state in gameplay
    await launchLevel(page, 'hustle_hash_1');
    await expect(page.getByTestId('btn-hud-mute-sfx')).toBeVisible();
    await expect(page.getByTestId('btn-hud-mute-bgm')).toBeVisible();

    const saveInShift = await readPersistedSave(page);
    expect(saveInShift?.settings.sfxMuted).toBe(true);
    expect(saveInShift?.settings.bgmMuted).toBe(true);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-28 Desktop (1280x720) & Mobile Landscape (844x390) zero-overflow, HiDPI & ?seed= determinism', async ({ page }) => {
    test.setTimeout(60_000);
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 424242, clearStorage: true });
    await assertZeroOverflow(page);

    await goToVenueMap(page);
    await assertZeroOverflow(page);

    const captureSeededRun = async () => {
      await launchLevel(page, 'hustle_hash_1', { speed15x: true });
      await assertZeroOverflow(page);
      await assertCanvasHiDpiRatio(page);

      const arrived = await waitForSnapshot(
        page,
        (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
        10_000,
      );
      expect(arrived.seed).toBe(424242);
      const w1 = arrived.waitingParties.find((p) => isSeatReadyInLine(p))!;
      await tapSeatParty(page, w1.id, 'table_1');
      await waitForSnapshot(
        page,
        (s) => s.tables.some((t) => t.id === 'table_1' && t.partyState === 'READY_TO_ORDER'),
        12_000,
      );
      await clickTable(page, 'table_1');
      const ordered = await waitForSnapshot(
        page,
        (s) =>
          s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET' && h.tableId === 'table_1') ||
          s.tables.some((t) => t.id === 'table_1' && t.partyOrderedDishId !== null),
        8_000,
        80,
        'RNG-picked ordered dish captured',
      );
      const ticket = ordered.waitress.hands.find(
        (h) => h.kind === 'ORDER_TICKET' && h.tableId === 'table_1',
      );
      const orderedDishId =
        ordered.tables.find((t) => t.id === 'table_1')?.partyOrderedDishId ??
        (ticket && ticket.kind === 'ORDER_TICKET' ? ticket.dishId : null);

      return {
        seed: ordered.seed,
        archetype: w1.archetype,
        size: w1.size,
        seatColors: [...w1.seatColors],
        orderedDishId,
      };
    };

    const run1 = await captureSeededRun();
    expect(run1.orderedDishId).not.toBeNull();

    // Reload with identical ?seed=424242 and confirm deterministic Wave 1 & RNG-selected dish
    await openGame(page, { seed: 424242 });
    const run2 = await captureSeededRun();

    expect(run2).toEqual(run1);
    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T1-29 VIP Baron Von Crumb (Shift 15 Boss) spawns & Boss Attack canceled cleanly without disrupting Dizzy queue', async ({ page }) => {
    test.setTimeout(90_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 1029 });
    await launchLevel(page, 'moonbase_malt_5', { speed15x: true });

    const initSnap = await getSnapshot(page);
    expect(initSnap.objectiveProgress.type).toBe('satisfy_vip');

    // Play early waves cleanly until VIP Baron Von Crumb is seated or triggers a Boss Attack
    let attackSnap = (
      await playShiftUntil(
        page,
        (s) =>
          (s.hazards.bossAttackCount >= 1 && s.hazards.bossAttacks.length >= 1) ||
          s.tables.some((t) => t.partyArchetype === 'vip_baron_crumb'),
        40_000,
        { enableInterrupts: false },
      )
    ).snapshot;

    // Keep Baron Von Crumb seated (jinx serving his booth first so he cannot depart before firing a Boss Attack)
    if (attackSnap.hazards.bossAttacks.length === 0) {
      const vanTableId = attackSnap.tables.find((t) => t.partyArchetype === 'vip_baron_crumb')?.id;
      const jinxIds = vanTableId ? [vanTableId] : [];
      const waited = await playShiftUntil(
        page,
        (s) => s.hazards.bossAttackCount >= 1 && s.hazards.bossAttacks.length >= 1,
        15_000,
        { enableInterrupts: false, jinxTableIds: jinxIds },
      ).catch(() => null);
      if (waited) {
        attackSnap = waited.snapshot;
      } else {
        // Fallback if Boss Attacks trigger upon food service
        attackSnap = (
          await playShiftUntil(
            page,
            (s) => s.hazards.bossAttackCount >= 1 && s.hazards.bossAttacks.length >= 1,
            25_000,
            { enableInterrupts: false },
          )
        ).snapshot;
      }
    }

    const attack = attackSnap.hazards.bossAttacks[0];
    expect(attack).toBeDefined();
    expect(['broken_heart', 'station_bomb', 'character_transform']).toContain(attack.kind);

    // Queue a guaranteed-valid distant Dizzy task beforehand to prove tapping boss_attack does NOT disrupt Dizzy's queue
    const queued = await queueGuaranteedFarTask(page);
    expect(queued.queuedTaskId).not.toBeNull();
    const scoreBefore = queued.preSnap.score;

    // Query live moving boss_attack bound right before clicking
    const attackBound = await waitForEntityBound(
      page,
      'boss_attack',
      attack.id,
      3_000,
      40,
      `boss_attack:${attack.id}`,
    );
    await clickBound(page, attackBound);

    const postSnap = await waitForSnapshot(
      page,
      (s) => !s.hazards.bossAttacks.some((a) => a.id === attack.id),
      5_000,
      60,
      'Boss Attack canceled cleanly',
    );

    expect(postSnap.hazards.bossAttacks.some((a) => a.id === attack.id)).toBe(false);
    // +50 cancel bonus proves the attack was genuinely canceled rather than missed/impacted
    expect(postSnap.score).toBeGreaterThanOrEqual(scoreBefore + 50);
    expect(isQueuedTaskPreserved(postSnap, queued)).toBe(true);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });
});
