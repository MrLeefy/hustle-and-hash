import { test, expect } from '@playwright/test';
import {
  ALL_VENUES_PATCH,
  BASE_WAITRESS_SPEED,
  assertCanvasNonBlank,
  assertZeroExternalAudioRequests,
  assertZeroRuntimeErrors,
  attachTelemetry,
  buyAndEquipHat,
  clickBound,
  clickPassSlotForTable,
  clickStation,
  clickTable,
  findBound,
  getBounds,
  getSnapshot,
  goToVenueMap,
  isReadyInLine,
  isSeatReadyInLine,
  launchLevel,
  openGame,
  openHatWardrobe,
  openUpgradeShop,
  readButtonVisualState,
  readPersistedSave,
  readTestIdInt,
  seedProfile,
  serveSingleTableFullCycle,
  tapSeatParty,
  waitForEntityBound,
  waitForSnapshot,
} from './helpers/dinerDriver';

test.describe('Tier 3 — Cross-Feature Pairwise Combinations (@tier3)', () => {
  test('T3-01 Simultaneous Color Chain + Action Chain Scoring (SEAT preserves action combo)', async ({ page }) => {
    test.setTimeout(75_000);
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 30101, clearStorage: true });
    await launchLevel(page, 'hustle_hash_1', { speed15x: true });

    // 1. Seat Wave 1 (t=2s, 2R) at table_1, serve completely & bus clean so table_1 stays painted red (streak=1)
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');
    await serveSingleTableFullCycle(page, 'table_1', { busToDishBin: true });

    // 2. Seat Wave 2 (t=11s, 2B) at table_2 and hold Wave 3 (t=21s, 2R) in line for color match
    const afterW1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.seatColors[0] === 'blue' && isSeatReadyInLine(p)),
      10_000,
    );
    const wave2Blue = afterW1.waitingParties.find(
      (p) => p.seatColors[0] === 'blue' && isSeatReadyInLine(p),
    );
    expect(wave2Blue).toBeDefined();
    await tapSeatParty(page, wave2Blue!.id, 'table_2');

    // Wait for Wave 4 (t=31s, 4B) and seat at 4-top table_3
    const w4Snap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.size === 4 && isSeatReadyInLine(p)),
      25_000,
      150,
      'Wave 4 4-top waiting in line',
    );
    const wave4 = w4Snap.waitingParties.find((p) => p.size === 4 && isSeatReadyInLine(p))!;
    await tapSeatParty(page, wave4.id, 'table_3');

    // Wait until BOTH table_2 and table_3 are READY_TO_ORDER and Wave 3 (2R) is waiting in line
    await waitForSnapshot(
      page,
      (s) =>
        s.tables.some((t) => t.id === 'table_2' && t.partyState === 'READY_TO_ORDER') &&
        s.tables.some((t) => t.id === 'table_3' && t.partyState === 'READY_TO_ORDER') &&
        s.waitingParties.some(
          (p) => p.seatColors[0] === 'red' && p.size === 2 && isSeatReadyInLine(p),
        ),
      15_000,
      120,
      'table_2 & table_3 READY_TO_ORDER with red Wave 3 in line',
    );

    // 3. Build TAKE_ORDER x2 Action Chain
    await clickTable(page, 'table_2');
    await waitForSnapshot(page, (s) => s.comboAction === 'TAKE_ORDER' && s.combo === 1, 8_000);
    await clickTable(page, 'table_3');
    const combo2Snap = await waitForSnapshot(
      page,
      (s) => s.comboAction === 'TAKE_ORDER' && s.combo === 2,
      8_000,
      100,
      'TAKE_ORDER x2 active',
    );

    const scoreBeforeColorSeat = combo2Snap.score;
    const redWave3 = combo2Snap.waitingParties.find(
      (p) => p.seatColors[0] === 'red' && p.size === 2 && isSeatReadyInLine(p),
    )!;
    expect(redWave3).toBeDefined();

    // 4. While combo === 2 (TAKE_ORDER), seat red Wave 3 onto red table_1
    await tapSeatParty(page, redWave3.id, 'table_1');
    const postSeat = await waitForSnapshot(
      page,
      (s) => s.colorMatches >= 1 && s.tables.some((t) => t.id === 'table_1' && t.colorStreak >= 2),
      8_000,
      100,
      'Color Match triggered while action chain active',
    );

    expect(postSeat.tables.find((t) => t.id === 'table_1')?.colorStreak).toBe(2);
    expect(postSeat.colorMatches).toBeGreaterThanOrEqual(1);
    expect(postSeat.score).toBeGreaterThanOrEqual(scoreBeforeColorSeat + 200);
    // SEAT_CUSTOMER is non-breaking: action chain MUST stay intact!
    expect(postSeat.combo).toBe(2);
    expect(postSeat.comboAction).toBe('TAKE_ORDER');

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T3-02 Order Wheel Auto-Drop on Kitchen Pass Tap Preserving Take-Order Chain', async ({ page }) => {
    test.setTimeout(75_000);
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 30102, clearStorage: true });
    await launchLevel(page, 'hustle_hash_1', { speed15x: true });

    // 1. Seat Wave 1 at table_1, take order (TAKE_ORDER x1), drop on wheel, wait for Plate 1 on pass (leave on pass!)
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_1' && t.partyState === 'READY_TO_ORDER'),
      12_000,
    );
    await clickTable(page, 'table_1');
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET'), 8_000);
    await clickStation(page, 'order_wheel');
    await waitForSnapshot(
      page,
      (s) => s.kitchen.passSlots.some((slot) => slot.tableId === 'table_1' && slot.dishId !== null),
      18_000,
      120,
      'Plate 1 ready on pass',
    );

    // 2. Seat Wave 2 (t=11s) at table_2 and Wave 3 (t=21s) at table_3 (non-breaking SEAT_CUSTOMER preserves TAKE_ORDER x1!)
    const w2Snap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      12_000,
    );
    await tapSeatParty(page, w2Snap.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_2');

    const w3Snap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      18_000,
    );
    await tapSeatParty(page, w3Snap.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_3');

    await waitForSnapshot(
      page,
      (s) =>
        s.tables.some((t) => t.id === 'table_2' && t.partyState === 'READY_TO_ORDER') &&
        s.tables.some((t) => t.id === 'table_3' && t.partyState === 'READY_TO_ORDER') &&
        s.waitress.hands.length === 0,
      15_000,
      120,
      'table_2 & table_3 READY_TO_ORDER',
    );

    // 3. Take table_2's order -> 2nd consecutive TAKE_ORDER (order_wheel & SEAT_CUSTOMER are non-breaking -> combo === 2!)
    await clickTable(page, 'table_2');
    const holdingTicket = await waitForSnapshot(
      page,
      (s) =>
        s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET' && h.tableId === 'table_2') &&
        s.combo === 2 &&
        s.comboAction === 'TAKE_ORDER',
      8_000,
      100,
      'TAKE_ORDER x2 with table_2 ticket in hand',
    );
    expect(holdingTicket.combo).toBe(2);

    // 4. Tap Kitchen Pass slot for Plate 1 WITHOUT manually tapping order_wheel!
    await clickPassSlotForTable(page, 'table_1', 6_000);
    const afterAutoDrop = await waitForSnapshot(
      page,
      (s) =>
        !s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET' && h.tableId === 'table_2') &&
        s.waitress.hands.some((h) => h.kind === 'COOKED_DISH' && h.tableId === 'table_1'),
      8_000,
      100,
      'auto-drop order ticket & pick up Plate 1',
    );

    const ticketEnteredKitchen =
      afterAutoDrop.kitchen.orderWheelCount > 0 ||
      afterAutoDrop.kitchen.stoveSlots.some((slot) => slot.tableId === 'table_2') ||
      afterAutoDrop.kitchen.passSlots.some((slot) => slot.tableId === 'table_2');
    expect(ticketEnteredKitchen).toBe(true);
    expect(afterAutoDrop.combo).toBe(2);
    expect(afterAutoDrop.comboAction).toBe('TAKE_ORDER');

    // 5. Immediately tap table_3 (1 free hand left!) -> action chain escalates cleanly to TAKE_ORDER x3!
    await clickTable(page, 'table_3');
    const afterChain3 = await waitForSnapshot(
      page,
      (s) => s.combo === 3 && s.comboAction === 'TAKE_ORDER',
      8_000,
      100,
      'TAKE_ORDER x3 preserved after pass auto-drop',
    );
    expect(afterChain3.combo).toBe(3);
    expect(afterChain3.comboAction).toBe('TAKE_ORDER');

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T3-03 Seating, Coffee Soothing & Spill Cleaning All Preserve Clear-Dishes Chain', async ({ page }) => {
    test.setTimeout(90_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, { ...ALL_VENUES_PATCH }, { seed: 30103 });
    await launchLevel(page, 'hustle_hash_4', { speed15x: true });

    // Seat Wave 1 (Poppy) at table_1 and Wave 2 (Jinx) at table_2
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');

    const w2 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.archetype === 'jinx' && isSeatReadyInLine(p)),
      15_000,
    );
    const jinx = w2.waitingParties.find((p) => p.archetype === 'jinx' && isSeatReadyInLine(p))!;
    await tapSeatParty(page, jinx.id, 'table_2');

    // Take both orders and drop on Order Wheel
    await waitForSnapshot(
      page,
      (s) =>
        s.tables.some((t) => t.id === 'table_1' && t.partyState === 'READY_TO_ORDER') &&
        s.tables.some((t) => t.id === 'table_2' && t.partyState === 'READY_TO_ORDER'),
      15_000,
    );
    await clickTable(page, 'table_1');
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET' && h.tableId === 'table_1'), 8_000);
    await clickTable(page, 'table_2');
    await waitForSnapshot(page, (s) => s.waitress.hands.length === 2, 8_000);
    await clickStation(page, 'order_wheel');
    await waitForSnapshot(page, (s) => s.waitress.hands.length === 0, 8_000);

    // Seat Wave 3 (t=17s Tilly, 4-top) at table_3 & take her order (leaving her plate on pass — zero burn!)
    // so Tilly stays healthy in WAITING_FOR_FOOD (zero walkout risk & zero TAKE_ORDER vs soothing coffee conflict!)
    const w3Snap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.archetype === 'tilly' && isSeatReadyInLine(p)),
      18_000,
    );
    const tilly = w3Snap.waitingParties.find((p) => p.archetype === 'tilly' && isSeatReadyInLine(p))!;
    await tapSeatParty(page, tilly.id, 'table_3');

    // Deliver table_1 and table_2 meals
    await clickPassSlotForTable(page, 'table_1', 15_000);
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'COOKED_DISH' && h.tableId === 'table_1'), 8_000);
    await clickTable(page, 'table_1');
    await waitForSnapshot(page, (s) => !s.waitress.hands.some((h) => h.kind === 'COOKED_DISH' && h.tableId === 'table_1'), 8_000);

    await clickPassSlotForTable(page, 'table_2', 15_000);
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'COOKED_DISH' && h.tableId === 'table_2'), 8_000);
    await clickTable(page, 'table_2');
    await waitForSnapshot(page, (s) => !s.waitress.hands.some((h) => h.kind === 'COOKED_DISH' && h.tableId === 'table_2'), 8_000);

    // Take Tilly's order & drop ticket on wheel BEFORE Step 1 so table_3 is unambiguously WAITING_FOR_FOOD
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_3' && t.partyState === 'READY_TO_ORDER'),
      10_000,
    );
    await clickTable(page, 'table_3');
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET' && h.tableId === 'table_3'), 8_000);
    await clickStation(page, 'order_wheel');
    await waitForSnapshot(page, (s) => s.waitress.hands.length === 0, 8_000);

    // Collect table_1 check & catch escaping Jinx on table_2 using one-shot click flags
    // (NEVER double-taps table_1/table_2 so both booths remain dirty & empty!)
    let clickedT1Check = false;
    let clickedT2Check = false;
    let lastSkipTapMs = 0;
    const deadline = Date.now() + 25_000;
    while (Date.now() < deadline) {
      const s = await getSnapshot(page);
      const t1Dirty = s.tables.some((t) => t.id === 'table_1' && t.cleanState === 'dirty' && t.occupiedByPartyId === null);
      const t2Dirty = s.tables.some((t) => t.id === 'table_2' && t.cleanState === 'dirty' && t.occupiedByPartyId === null);
      if (t1Dirty && t2Dirty) break;

      if (s.escapingParties.length > 0 && Date.now() - lastSkipTapMs > 300) {
        const b = findBound(await getBounds(page), 'jinx_escaping', s.escapingParties[0].id);
        if (b) {
          lastSkipTapMs = Date.now();
          await clickBound(page, b);
        }
      }
      if (!clickedT1Check && s.tables.some((t) => t.id === 'table_1' && t.partyState === 'READY_FOR_CHECK')) {
        clickedT1Check = true;
        await clickTable(page, 'table_1');
      }
      if (!clickedT2Check && s.tables.some((t) => t.id === 'table_2' && t.partyState === 'READY_FOR_CHECK')) {
        clickedT2Check = true;
        await clickTable(page, 'table_2');
      }
      await page.waitForTimeout(150);
    }

    // Wait for both tables dirty, a waiting party in line, and seated Tilly in WAITING_FOR_FOOD with hearts < 2.35
    await waitForSnapshot(
      page,
      (s) =>
        s.tables.some((t) => t.id === 'table_1' && t.cleanState === 'dirty' && t.occupiedByPartyId === null) &&
        s.tables.some((t) => t.id === 'table_2' && t.cleanState === 'dirty' && t.occupiedByPartyId === null) &&
        s.waitingParties.some((p) => isSeatReadyInLine(p)) &&
        s.tables.some(
          (t) =>
            t.id === 'table_3' &&
            t.partyState === 'WAITING_FOR_FOOD' &&
            (t.partyHearts ?? 3) < 2.35,
        ),
      25_000,
      150,
      'two dirty tables + waiting guest + seated Tilly < 2.35 hearts',
    );

    // Step 1: Clear table_1 dirty dishes -> CLEAR_DISHES x1
    await clickTable(page, 'table_1');
    const clear1 = await waitForSnapshot(
      page,
      (s) => s.comboAction === 'CLEAR_DISHES' && s.combo === 1,
      8_000,
    );
    expect(clear1.combo).toBe(1);

    // The messes left for Step 5 drain Tilly's patience, so her coffee comes before the longer errands.
    // Step 2: Serve soothing Coffee to seated Tilly on table_3 (DELIVER_SOOTHING_COFFEE is non-breaking!)
    await waitForSnapshot(page, (s) => s.stations.coffeeReadyCups >= 1, 8_000);
    await clickStation(page, 'coffee_station');
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'COFFEE_CUP'), 8_000);
    const tillyPreCoffee = (await getSnapshot(page)).tables.find((t) => t.id === 'table_3')!.partyHearts!;
    await clickTable(page, 'table_3');
    const afterCoffee = await waitForSnapshot(
      page,
      (s) => !s.waitress.hands.some((h) => h.kind === 'COFFEE_CUP'),
      8_000,
    );
    expect(afterCoffee.tables.find((t) => t.id === 'table_3')!.partyHearts!).toBeGreaterThan(tillyPreCoffee + 0.35);
    expect(afterCoffee.comboAction).toBe('CLEAR_DISHES');
    expect(afterCoffee.combo).toBe(1);

    // Step 3: Drop at Dish Bin (non-breaking)
    await clickStation(page, 'dish_bin');
    const afterBin = await waitForSnapshot(page, (s) => s.waitress.hands.length === 0, 8_000);
    expect(afterBin.comboAction).toBe('CLEAR_DISHES');
    expect(afterBin.combo).toBe(1);

    // Step 4: Seat waiting party at table_4 (SEAT_CUSTOMER is non-breaking)
    const seatSnap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      8_000,
    );
    const wave4Party = seatSnap.waitingParties.find((p) => isSeatReadyInLine(p))!;
    expect(wave4Party).toBeDefined();
    await tapSeatParty(page, wave4Party.id, 'table_4');
    const afterSeat = await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_4' && t.occupiedByPartyId === wave4Party.id),
      6_000,
    );
    expect(afterSeat.comboAction).toBe('CLEAR_DISHES');
    expect(afterSeat.combo).toBe(1);

    // Step 5: Clean active Spill (CLEAN_SPILL is non-breaking; wait for next spill if walking auto-cleaned Spill #1)
    const spillReadySnap =
      afterSeat.hazards.spills.length >= 1
        ? afterSeat
        : await waitForSnapshot(
            page,
            (s) => s.hazards.spills.length >= 1,
            22_000,
            150,
            'active spill ready for Step 5',
          );
    const activeSpill = spillReadySnap.hazards.spills[0];
    expect(activeSpill).toBeDefined();
    const spillBound = await waitForEntityBound(page, 'spill', activeSpill.id, 5_000);
    await clickBound(page, spillBound);
    const afterSpill = await waitForSnapshot(
      page,
      (s) => !s.hazards.spills.some((sp) => sp.id === activeSpill.id),
      10_000,
    );
    expect(afterSpill.comboAction).toBe('CLEAR_DISHES');
    expect(afterSpill.combo).toBe(1);

    // Step 6: Clear table_2 dirty dishes -> CLEAR_DISHES escalates cleanly to x2!
    await clickTable(page, 'table_2');
    const clear2 = await waitForSnapshot(
      page,
      (s) => s.comboAction === 'CLEAR_DISHES' && s.combo === 2,
      8_000,
      100,
      'CLEAR_DISHES x2 preserved across all non-breaking actions',
    );
    expect(clear2.combo).toBe(2);
    expect(clear2.comboAction).toBe('CLEAR_DISHES');

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T3-04 Buying Upgrade in Shop Visibly Alters Live Gameplay Stats & Persists Across Reload', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, { coins: 860 }, { seed: 30104 });

    // Baseline check at Tier 0
    await launchLevel(page, 'hustle_hash_1');
    const baseline = await getSnapshot(page);
    expect(baseline.waitress.shoeTier).toBe(0);
    expect(baseline.waitress.speed).toBe(BASE_WAITRESS_SPEED);
    expect(baseline.stations.coffeeMaxCups).toBe(1);

    await page.getByTestId('btn-pause').click();
    await page.getByTestId('btn-quit-to-map').click();
    await expect(page.getByTestId('screen-venue-map')).toBeVisible();

    // Purchase waitress_shoes T1 (330c) & coffee_machine T1 (360c) -> 860 - 690 = 170c
    await openUpgradeShop(page, 'hustle_hash');
    expect(await readTestIdInt(page, 'shop-coin-bank')).toBe(860);

    await page.getByTestId('btn-buy-upgrade-waitress_shoes').click();
    await expect.poll(() => readTestIdInt(page, 'shop-coin-bank')).toBe(530);

    await page.getByTestId('btn-buy-upgrade-coffee_machine').click();
    await expect.poll(() => readTestIdInt(page, 'shop-coin-bank')).toBe(170);

    await page.getByTestId('btn-close-shop').click();

    // Full page reload -> confirm coins & upgrades persist
    await page.reload();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await goToVenueMap(page);
    expect(await readTestIdInt(page, 'map-coin-bank')).toBe(170);

    // Relaunch Shift 1 -> verify upgraded stats apply live in-shift
    await launchLevel(page, 'hustle_hash_1');
    const upgraded = await getSnapshot(page);
    expect(upgraded.waitress.shoeTier).toBe(1);
    expect(upgraded.waitress.speed).toBe(285);
    expect(upgraded.stations.coffeeMaxCups).toBe(2);
    await waitForSnapshot(page, (s) => s.elapsedSec >= 2.1, 8_000, 100, 'elapsedSec >= 2.1');
    await assertCanvasNonBlank(page, { requireMotion: true });

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T3-05 Equipping a Hat + Toggling Pre-Shift Boosts Together in Live Shift', async ({ page }) => {
    test.setTimeout(60_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(
      page,
      {
        coins: 500,
        totalStars: 5,
        completeLevels: {
          hustle_hash_1: { stars: 3, score: 6000 },
          hustle_hash_2: { stars: 2, score: 5000 },
        },
      },
      { seed: 30105 },
    );

    // Buy & equip red_bandanna (240c, requiredStars: 3, +8% speed)
    await goToVenueMap(page);
    await openHatWardrobe(page);
    await buyAndEquipHat(page, 'red_bandanna');
    await page.getByTestId('btn-close-hats').click();

    // Toggle fast_waitress (75c) + carry_four (90c) -> total spent 405c (500 -> 95c)
    await launchLevel(page, 'hustle_hash_1', {
      boosts: ['fast_waitress', 'carry_four'],
      speed15x: true,
    });

    const liveSnap = await getSnapshot(page);
    expect(liveSnap.waitress.equippedHat).toBe('red_bandanna');
    expect(liveSnap.waitress.maxHands).toBe(4);
    // Stacked speed (240 * 1.08 * 1.45 ≈ 375.84) strictly exceeds fast_waitress alone (348)
    expect(liveSnap.waitress.speed).toBeGreaterThan(350);

    // Pick up 3 items simultaneously: ORDER_TICKET FIRST, then COFFEE_CUP, then MENU (zero coffee-vs-order conflict!)
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_1' && t.partyState === 'READY_TO_ORDER'),
      12_000,
    );

    await clickTable(page, 'table_1');
    await waitForSnapshot(
      page,
      (s) => s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET'),
      8_000,
    );
    await clickStation(page, 'coffee_station');
    await waitForSnapshot(
      page,
      (s) => s.waitress.hands.some((h) => h.kind === 'COFFEE_CUP') && s.waitress.hands.length >= 2,
      8_000,
    );
    await clickStation(page, 'podium');
    const threeHands = await waitForSnapshot(page, (s) => s.waitress.hands.length >= 3, 8_000);
    expect(threeHands.waitress.hands.length).toBeGreaterThanOrEqual(3);

    // Verify exact coin balance on Venue Map
    await page.getByTestId('btn-pause').click();
    await page.getByTestId('btn-quit-to-map').click();
    await expect(page.getByTestId('screen-venue-map')).toBeVisible();
    expect(await readTestIdInt(page, 'map-coin-bank')).toBe(95);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T3-06 Pause/Resume Preserves Exact Shift Clock, Action Queue & Customer Hearts', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 30106, clearStorage: true });
    await launchLevel(page, 'hustle_hash_1');

    // Seat Wave 1 and wait until READY_TO_ORDER so hearts are actively decaying & stations are ready
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');
    await waitForSnapshot(
      page,
      (s) =>
        s.tables.some((t) => t.id === 'table_1' && t.partyState === 'READY_TO_ORDER') &&
        s.stations.podiumReadyMenus >= 1 &&
        s.stations.coffeeReadyCups >= 1,
      12_000,
    );

    // Queue guaranteed-valid far tasks (podium + coffee_station) so Dizzy has an active currentTask + queued task
    const bounds = await getBounds(page);
    const podium = findBound(bounds, 'podium')!;
    const coffeeStation = findBound(bounds, 'coffee_station')!;
    await page.mouse.click(podium.cx, podium.cy);
    await page.mouse.click(coffeeStation.cx, coffeeStation.cy);

    await waitForSnapshot(page, (s) => s.waitress.currentTask !== null && s.waitress.queueLength >= 1, 4_000, 50);

    // Pause immediately
    await page.getByTestId('btn-pause').click();
    await expect(page.getByTestId('modal-pause')).toBeVisible();
    await expect(page.getByTestId('pause-goal-reminder')).toBeVisible();

    const snapA = await getSnapshot(page);
    expect(snapA.status).toBe('paused');
    const heartsA = snapA.tables.find((t) => t.id === 'table_1')!.partyHearts;

    // Wait 1.5s wall-clock and assert exact state freeze
    await page.waitForTimeout(1_500);
    const snapB = await getSnapshot(page);
    expect(snapB.elapsedSec).toBe(snapA.elapsedSec);
    expect(snapB.tables.find((t) => t.id === 'table_1')!.partyHearts).toBe(heartsA);
    expect(snapB.waitress.pos.x).toBe(snapA.waitress.pos.x);
    expect(snapB.waitress.pos.y).toBe(snapA.waitress.pos.y);
    expect(snapB.waitress.queueLength).toBe(snapA.waitress.queueLength);
    expect(snapB.waitress.currentTask?.id).toBe(snapA.waitress.currentTask?.id);

    // Resume and verify clock advances & Dizzy finishes her preserved tasks
    await page.getByTestId('btn-resume').click();
    await expect(page.getByTestId('modal-pause')).toBeHidden();
    const resumed = await waitForSnapshot(
      page,
      (s) => s.status === 'active' && s.elapsedSec > snapA.elapsedSec + 0.5 && s.waitress.queueLength === 0 && s.waitress.currentTask === null,
      15_000,
      120,
      'Dizzy completes preserved queue after resume',
    );
    expect(resumed.elapsedSec).toBeGreaterThan(snapA.elapsedSec);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T3-07 1x/1.5x Speed Toggle Combined with Multi-Step Action Queue', async ({ page }) => {
    test.setTimeout(50_000);
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 30107, clearStorage: true });
    await launchLevel(page, 'hustle_hash_1');

    expect((await getSnapshot(page)).speedMultiplier).toBe(1);
    await waitForSnapshot(
      page,
      (s) => s.stations.podiumReadyMenus >= 1 && s.stations.coffeeReadyCups >= 1,
      8_000,
    );

    const bounds = await getBounds(page);
    const podium = findBound(bounds, 'podium')!;
    const coffeeStation = findBound(bounds, 'coffee_station')!;

    // Queue 2 guaranteed-valid far-station actions (podium + coffee_station, 642px apart)
    await page.mouse.click(podium.cx, podium.cy);
    await page.mouse.click(coffeeStation.cx, coffeeStation.cy);

    await waitForSnapshot(
      page,
      (s) => s.waitress.queueLength + (s.waitress.currentTask ? 1 : 0) >= 2,
      4_000,
      50,
    );

    // Toggle 1.5x mid-walk -> queue preserved and simulation runs ~1.5x faster
    await page.getByTestId('btn-speed-toggle').click();
    const snap15Start = await waitForSnapshot(page, (s) => s.speedMultiplier === 1.5, 4_000, 50);
    expect(snap15Start.waitress.queueLength + (snap15Start.waitress.currentTask ? 1 : 0)).toBeGreaterThanOrEqual(1);

    await page.waitForTimeout(1_000);
    const snap15End = await getSnapshot(page);
    expect(snap15End.elapsedSec - snap15Start.elapsedSec).toBeGreaterThanOrEqual(1.15);

    // Let Phase 1 queue finish, empty held items at Dish Bin, then queue 2 valid far stations before toggling 1x
    await waitForSnapshot(page, (s) => s.waitress.queueLength === 0 && s.waitress.currentTask === null, 12_000);
    if ((await getSnapshot(page)).waitress.hands.length > 0) {
      await clickStation(page, 'dish_bin');
      await waitForSnapshot(page, (s) => s.waitress.hands.length === 0, 8_000);
    }
    await waitForSnapshot(
      page,
      (s) => s.stations.podiumReadyMenus >= 1 && s.stations.coffeeReadyCups >= 1,
      10_000,
    );

    await page.mouse.click(podium.cx, podium.cy);
    await page.mouse.click(coffeeStation.cx, coffeeStation.cy);
    await waitForSnapshot(
      page,
      (s) => s.waitress.queueLength + (s.waitress.currentTask ? 1 : 0) >= 2,
      4_000,
      50,
    );

    await page.getByTestId('btn-speed-toggle').click();
    const snap1Start = await waitForSnapshot(page, (s) => s.speedMultiplier === 1, 4_000, 50);

    await page.waitForTimeout(1_000);
    const snap1End = await getSnapshot(page);
    const delta1x = snap1End.elapsedSec - snap1Start.elapsedSec;
    expect(delta1x).toBeGreaterThanOrEqual(0.65);
    expect(delta1x).toBeLessThanOrEqual(1.25);

    // Confirm Dizzy completes remaining queue cleanly
    await waitForSnapshot(page, (s) => s.waitress.queueLength === 0 && s.waitress.currentTask === null, 15_000);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T3-08 Keyboard Shortcuts (Space/Esc/M/1-5) Combined with Pointer/Canvas Play', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 30108, clearStorage: true });
    await launchLevel(page, 'hustle_hash_1');

    // 1. Wait Wave 1 settled in line -> press Digit1 to select queue slot 0 -> click table_1 to seat!
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    const partyId = w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id;
    await page.keyboard.press('Digit1');
    const selected = await waitForSnapshot(
      page,
      (s) => s.selectedPartyId === partyId,
      4_000,
      80,
      'Digit1 selects queue slot 0',
    );
    expect(selected.selectedPartyId).toBe(partyId);

    await clickTable(page, 'table_1');
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_1' && t.occupiedByPartyId === partyId),
      6_000,
      100,
      'pointer click seats keyboard-selected party',
    );

    // 2. Press KeyM to toggle audio mute, then KeyM again to restore
    const sfxBtn = page.getByTestId('btn-hud-mute-sfx');
    const muteVisBefore = await readButtonVisualState(sfxBtn);
    const saveBeforeM = await readPersistedSave(page);

    await page.keyboard.press('KeyM');
    await page.waitForTimeout(200);
    const muteVisAfter1 = await readButtonVisualState(sfxBtn);
    const saveAfterM1 = await readPersistedSave(page);
    const muteChanged =
      JSON.stringify(muteVisAfter1) !== JSON.stringify(muteVisBefore) ||
      saveAfterM1?.settings.sfxMuted !== saveBeforeM?.settings.sfxMuted ||
      saveAfterM1?.settings.bgmMuted !== saveBeforeM?.settings.bgmMuted;
    expect(muteChanged).toBe(true);

    await page.keyboard.press('KeyM');
    await page.waitForTimeout(200);

    // 3. Space pauses -> Escape resumes
    await page.keyboard.press('Space');
    await expect(page.getByTestId('modal-pause')).toBeVisible();
    expect((await getSnapshot(page)).status).toBe('paused');

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('modal-pause')).toBeHidden();
    await waitForSnapshot(page, (s) => s.status === 'active', 4_000);

    // 4. Pointer/canvas remains fully responsive after keyboard shortcuts
    await clickStation(page, 'podium');
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'MENU'), 8_000);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T3-09 Mopsy Menu Cure + Line-Only Jukebox + Marlowe Penalty', async ({ page }) => {
    test.setTimeout(75_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 30109 });
    // lagoon_luau_2: 2s Poppy, 9s Mopsy, 17s Odo, 25s Fizz, 34s Marlowe
    await launchLevel(page, 'lagoon_luau_2', { speed15x: true });

    // 1. Seat Wave 1 Poppy at table_1 (leave seated so hearts decay < 2.5)
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');

    // 2. Wait for Wave 2 Mopsy settled in line (blueHearts: true), cure via Podium Menu, then seat at table_2
    const mopsySnap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.archetype === 'mopsy' && p.blueHearts && isReadyInLine(p)),
      15_000,
    );
    const mopsy = mopsySnap.waitingParties.find(
      (p) => p.archetype === 'mopsy' && p.blueHearts && isReadyInLine(p),
    )!;

    await clickStation(page, 'podium');
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'MENU'), 8_000);
    const mopsyBound = await waitForEntityBound(page, 'waiting_party', mopsy.id, 5_000);
    await clickBound(page, mopsyBound);

    await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.id === mopsy.id && !p.blueHearts),
      10_000,
      100,
      'Mopsy cured via Podium Menu',
    );
    await tapSeatParty(page, mopsy.id, 'table_2');
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_2' && t.occupiedByPartyId === mopsy.id),
      6_000,
    );

    // 3. Seat Wave 4 Fizz (t=25s) out of line so Odo (t=17s) & Marlowe (t=34s) share the waiting line
    const fizzSnap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.archetype === 'fizz' && isSeatReadyInLine(p)),
      25_000,
    );
    const fizz = fizzSnap.waitingParties.find(
      (p) => p.archetype === 'fizz' && isSeatReadyInLine(p),
    )!;
    await tapSeatParty(page, fizz.id, 'table_3');

    // Wait for Wave 5 Marlowe (t=34s) settled in line alongside Odo
    const readySnap = await waitForSnapshot(
      page,
      (s) =>
        s.waitingParties.some((p) => p.archetype === 'marlowe' && isSeatReadyInLine(p)) &&
        s.waitingParties.some((p) => p.archetype === 'odo' && isSeatReadyInLine(p) && p.hearts < 2.85),
      20_000,
      150,
      'Odo & Marlowe waiting together',
    );
    const odoId = readySnap.waitingParties.find(
      (p) => p.archetype === 'odo' && isSeatReadyInLine(p),
    )!.id;
    const marloweId = readySnap.waitingParties.find(
      (p) => p.archetype === 'marlowe' && isSeatReadyInLine(p),
    )!.id;

    // 4. Trigger Jukebox: waiting Odo healed, waiting Marlowe penalized -0.5, seated Poppy unaffected!
    const preSnap = await getSnapshot(page);
    const poppyBefore = preSnap.tables.find((t) => t.id === 'table_1')!.partyHearts!;
    const odoBefore = preSnap.waitingParties.find((p) => p.id === odoId)!.hearts;
    const marloweBefore = preSnap.waitingParties.find((p) => p.id === marloweId)!.hearts;

    await clickStation(page, 'jukebox');
    const postSnap = await waitForSnapshot(page, (s) => s.stations.jukeboxCooldown > 0, 8_000, 80);

    const poppyAfter = postSnap.tables.find((t) => t.id === 'table_1')!.partyHearts!;
    const odoAfter = postSnap.waitingParties.find((p) => p.id === odoId)!.hearts;
    const marloweAfter = postSnap.waitingParties.find((p) => p.id === marloweId)!.hearts;

    expect(odoAfter).toBeGreaterThan(odoBefore + 0.1);
    expect(marloweAfter).toBeLessThan(marloweBefore - 0.35);
    expect(poppyAfter).toBeLessThanOrEqual(poppyBefore + 0.05);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T3-10 Order Slingshot Boost Direct Table Delivery (Zero Counter-Service)', async ({ page }) => {
    test.setTimeout(60_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(
      page,
      {
        coins: 300,
        unlockLevels: ['hustle_hash_5'],
        completeLevels: {
          hustle_hash_1: { stars: 1, score: 2000 },
          hustle_hash_2: { stars: 1, score: 2600 },
          hustle_hash_3: { stars: 1, score: 2800 },
          hustle_hash_4: { stars: 1, score: 3100 },
        },
      },
      { seed: 30110 },
    );

    await launchLevel(page, 'hustle_hash_5', {
      boosts: ['order_slingshot'],
      speed15x: true,
    });

    const startSnap = await getSnapshot(page);
    expect(startSnap.kitchen.slingshotActive).toBe(true);

    // Seat Wave 1 at table_1, take order, drop on Order Wheel, and DO NOT touch Kitchen Pass!
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_1' && t.partyState === 'READY_TO_ORDER'),
      12_000,
    );
    await clickTable(page, 'table_1');
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET'), 8_000);

    const scoreBeforeDrop = (await getSnapshot(page)).score;
    await clickStation(page, 'order_wheel');
    await waitForSnapshot(page, (s) => s.waitress.hands.length === 0, 8_000);

    // Chef Bram cooks & Order Slingshot launches hot dish straight to seated table_1 -> EATING without Dizzy touching pass!
    const eatingSnap = await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_1' && t.partyState === 'EATING'),
      20_000,
      120,
      'Order Slingshot air-launches dish directly to table_1',
    );

    expect(eatingSnap.score).toBeGreaterThan(scoreBeforeDrop);
    expect(eatingSnap.waitress.hands.length).toBe(0);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });
});
