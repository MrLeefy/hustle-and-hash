import { test, expect } from '@playwright/test';
import {
  assertBoundsClearTopHud,
  assertCanvasHiDpiRatio,
  assertCanvasNonBlank,
  assertZeroExternalAudioRequests,
  assertZeroOverflow,
  assertZeroRuntimeErrors,
  attachTelemetry,
  clickBound,
  clickPassSlotForTable,
  clickStation,
  clickTable,
  dragSeatParty,
  ensureSpeed15x,
  findOptionalColorblindControl,
  getSnapshot,
  goToVenueMap,
  isQueuedTaskPreserved,
  isReadyInLine,
  isSeatReadyInLine,
  launchLevel,
  openGame,
  openLevelBriefing,
  playShiftUntil,
  queueGuaranteedFarTask,
  readPersistedSave,
  readTestIdInt,
  seedProfile,
  serveSingleTableFullCycle,
  startEndlessFromTitle,
  startShift,
  tapSeatParty,
  waitForEntityBound,
  waitForSnapshot,
} from './helpers/dinerDriver';

test.describe('Tier 4 — Real-World Application Scenarios (@tier4)', () => {
  test('T4-01 Full Dizzys Diner Shift 1 Win Playthrough & Unlock Persistence', async ({ page }) => {
    test.setTimeout(120_000);
    const telemetry = attachTelemetry(page);

    // 1. Clean Title Screen boot
    await openGame(page, { seed: 40101, clearStorage: true });
    await assertZeroOverflow(page);

    // 2. Venue Map initial state (0 coins, 0 stars, Shift 2 locked)
    await goToVenueMap(page);
    expect(await readTestIdInt(page, 'map-coin-bank')).toBe(0);
    expect(await readTestIdInt(page, 'map-star-total')).toBe(0);
    await expect(page.getByTestId('level-card-hustle_hash_1')).toBeVisible();

    const lockedShift2 = page.getByTestId('level-card-hustle_hash_2');
    if (await lockedShift2.isEnabled().catch(() => false)) {
      await lockedShift2.click();
    }
    await expect(page.getByTestId('modal-pre-shift')).toBeHidden();

    // 3. Pre-Shift Briefing for Shift 1
    await openLevelBriefing(page, 'hustle_hash_1');
    expect((await page.getByTestId('pre-shift-goal').textContent()) ?? '').toMatch(/6/);
    expect(((await page.getByTestId('pre-shift-stars').textContent()) ?? '').replace(/,/g, '')).toMatch(/1600/);

    // 4. Launch Shift 1 & verify animated non-blank canvas (after Wave 1 enters) + zero overflow
    await startShift(page, { speed15x: true });
    await waitForSnapshot(page, (s) => s.elapsedSec >= 2.1, 8_000, 100, 'elapsedSec >= 2.1');
    await assertCanvasNonBlank(page, { requireMotion: true });
    await assertZeroOverflow(page);

    // 5. Play entire Shift 1 honestly through real mouse clicks
    const playResult = await playShiftUntil(
      page,
      (s) => s.status === 'won' || s.status === 'lost',
      95_000,
      { preferColorMatch: true },
    );

    // 6. Verify original 100% table-side service loop milestones occurred
    expect(playResult.observed.sawReadingOrOrdering).toBe(true);
    expect(playResult.observed.sawChefCooking).toBe(true);
    expect(playResult.observed.sawPlateOnPass).toBe(true);
    expect(playResult.observed.sawWaitressCarryingCookedDish).toBe(true);
    expect(playResult.observed.sawDirectTableDelivery).toBe(true);
    expect(playResult.observed.sawDirtyTableCleared).toBe(true);

    // 7. Verify End-of-Shift Diner Check Receipt (WIN, >=1 star, Coins > 0)
    await expect(page.getByTestId('modal-shift-result')).toBeVisible({ timeout: 8_000 });
    expect(playResult.snapshot.status).toBe('won');
    expect(playResult.snapshot.result).not.toBeNull();
    const result = playResult.snapshot.result!;
    expect(result.won).toBe(true);
    expect(result.partiesServed).toBeGreaterThanOrEqual(6);
    expect(result.walkouts).toBeLessThan(5);
    expect(result.starsEarned).toBeGreaterThanOrEqual(1);
    expect(result.totalCoinsEarned).toBeGreaterThan(0);

    expect(await readTestIdInt(page, 'receipt-total-score')).toBe(result.score);
    expect(await readTestIdInt(page, 'receipt-coins-earned')).toBe(result.totalCoinsEarned);
    await expect(page.getByTestId('receipt-stars')).toBeVisible();
    await expect(page.getByTestId('btn-next-shift')).toBeVisible();
    await expect(page.getByTestId('btn-replay-shift')).toBeVisible();

    const earnedCoins = result.totalCoinsEarned;
    const earnedStars = result.starsEarned;

    // 8. Return to Venue Map -> verify Coins, Stars, and Shift 2 unlock
    await page.getByTestId('btn-result-map').click();
    await expect(page.getByTestId('screen-venue-map')).toBeVisible();
    expect(await readTestIdInt(page, 'map-coin-bank')).toBe(earnedCoins);
    expect(await readTestIdInt(page, 'map-star-total')).toBeGreaterThanOrEqual(earnedStars);

    // 9. Reload & verify full persistence of Coins, Stars, and Shift 2 unlock
    await page.reload();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await goToVenueMap(page);
    expect(await readTestIdInt(page, 'map-coin-bank')).toBe(earnedCoins);
    expect(await readTestIdInt(page, 'map-star-total')).toBeGreaterThanOrEqual(earnedStars);

    await page.getByTestId('level-card-hustle_hash_2').click();
    await expect(page.getByTestId('modal-pre-shift')).toBeVisible();

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T4-02 Coin Economy & Live Upgrade Progression Loop (Zero Pre-Seeded Coins)', async ({ page }) => {
    test.setTimeout(330_000);
    const telemetry = attachTelemetry(page);

    // 1. Clean 0-coin start -> play and win Shift 1 honestly to earn real Coins
    await openGame(page, { seed: 40102, clearStorage: true });
    await launchLevel(page, 'hustle_hash_1', { speed15x: true });

    const shift1 = await playShiftUntil(
      page,
      (s) => s.status === 'won' || s.status === 'lost',
      95_000,
      { preferColorMatch: true },
    );

    await expect(page.getByTestId('modal-shift-result')).toBeVisible({ timeout: 8_000 });
    expect(shift1.snapshot.status).toBe('won');
    let coinsEarned = shift1.snapshot.result!.totalCoinsEarned;
    expect(coinsEarned).toBeGreaterThanOrEqual(100);

    // A single win may no longer cover even the first upgrade. Play again
    // with the real saved balance, without seeding money or bypassing the shop.
    for (let replay = 0; coinsEarned < 300 && replay < 2; replay++) {
      await page.reload();
      await expect(page.getByTestId('screen-title')).toBeVisible();
      await launchLevel(page, 'hustle_hash_1', { speed15x: true });
      const result = await playShiftUntil(page, s => s.status === 'won' || s.status === 'lost',
        95_000, { preferColorMatch: true });
      expect(result.snapshot.status).toBe('won');
      coinsEarned += result.snapshot.result!.totalCoinsEarned;
      await expect(page.getByTestId('modal-shift-result')).toBeVisible();
    }
    expect(coinsEarned).toBeGreaterThanOrEqual(300);

    // 2. Open Upgrade Shop straight from End-of-Shift Receipt
    await page.getByTestId('btn-result-shop').click();
    await expect(page.getByTestId('modal-upgrade-shop')).toBeVisible({ timeout: 8_000 });
    expect(await readTestIdInt(page, 'shop-coin-bank')).toBe(coinsEarned);

    // Purchase waitress_shoes T1 (330c) when affordable, fallback to host_podium T1 (300c)
    const upgradeId = coinsEarned >= 330 ? 'waitress_shoes' : 'host_podium';
    const cost = upgradeId === 'waitress_shoes' ? 330 : 300;
    const expectedRemaining = coinsEarned - cost;

    await page.getByTestId(`btn-buy-upgrade-${upgradeId}`).click();
    await expect.poll(() => readTestIdInt(page, 'shop-coin-bank')).toBe(expectedRemaining);

    const saveAfterBuy = await readPersistedSave(page);
    expect(saveAfterBuy?.coins).toBe(expectedRemaining);
    expect(saveAfterBuy?.upgradesByVenue.hustle_hash[upgradeId]).toBe(1);

    await page.getByTestId('btn-close-shop').click();
    await expect(page.getByTestId('modal-upgrade-shop')).toBeHidden();

    // 3. Reload -> verify coin balance & upgrade persist into newly unlocked Shift 2!
    await page.reload();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    await goToVenueMap(page);
    expect(await readTestIdInt(page, 'map-coin-bank')).toBe(expectedRemaining);

    await launchLevel(page, 'hustle_hash_2', { speed15x: true });
    const shift2Snap = await getSnapshot(page);
    if (upgradeId === 'waitress_shoes') {
      expect(shift2Snap.waitress.shoeTier).toBe(1);
      expect(shift2Snap.waitress.speed).toBe(285);
    } else {
      expect(shift2Snap.stations.podiumMaxMenus).toBe(2);
    }

    // Confirm Shift 2 plays cleanly with the live upgrade
    await waitForSnapshot(page, (s) => s.elapsedSec >= 2.1, 8_000, 100, 'elapsedSec >= 2.1');
    await assertCanvasNonBlank(page, { requireMotion: true });
    const wave1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, wave1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_1' && t.partyState === 'READY_TO_ORDER'),
      12_000,
    );
    await clickTable(page, 'table_1');
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET'), 8_000);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T4-03 Multi-Customer & Special Archetype Rush (Jinx, Fizz, Spill, Mopsy, Marlowe)', async ({ page }) => {
    test.setTimeout(150_000);
    const telemetry = attachTelemetry(page);

    await seedProfile(
      page,
      {
        unlockLevels: ['hustle_hash_4', 'lagoon_luau_1', 'lagoon_luau_2'],
        unlockedVenues: ['hustle_hash', 'lagoon_luau'],
        totalStars: 15,
        completeLevels: {
          hustle_hash_1: { stars: 3, score: 6000 },
          hustle_hash_2: { stars: 3, score: 8000 },
          hustle_hash_3: { stars: 3, score: 8600 },
          hustle_hash_4: { stars: 3, score: 9400 },
          hustle_hash_5: { stars: 3, score: 11000 },
        },
      },
      { seed: 40103 },
    );

    // ---- PART A: Dizzys Diner Shift 4 (Jinx catch + Fizz 2-coffee loop + Spill clean) ----
    await launchLevel(page, 'hustle_hash_4', { speed15x: true });

    // Seat Wave 1 Poppy (table_1) and Wave 2 Jinx (table_2)
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');

    const jinxArr = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.archetype === 'jinx' && isSeatReadyInLine(p)),
      15_000,
    );
    const jinx = jinxArr.waitingParties.find(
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

    // Wait for Jinx to sprint (JINX_ESCAPING); queue a guaranteed-valid distant task first, then tap Jinx non-disruptively
    await waitForSnapshot(
      page,
      (s) => s.escapingParties.some((p) => p.id === jinx.id),
      18_000,
      80,
      'Jinx enters JINX_ESCAPING',
    );
    const queued = await queueGuaranteedFarTask(page);
    expect(queued.queuedTaskId).not.toBeNull();
    const preCatchScore = queued.preSnap.score;

    const jinxBound = await waitForEntityBound(page, 'jinx_escaping', jinx.id, 4_000, 60);
    await clickBound(page, jinxBound);

    const postCatch = await waitForSnapshot(
      page,
      (s) => !s.escapingParties.some((p) => p.id === jinx.id),
      6_000,
      80,
      'Jinx caught cleanly',
    );
    expect(postCatch.score).toBeGreaterThan(preCatchScore);
    expect(isQueuedTaskPreserved(postCatch, queued)).toBe(true);

    // Clear any held menu from the queue task if needed so hands are free for Fizz & Spill
    await waitForSnapshot(page, (s) => s.waitress.currentTask === null && s.waitress.queueLength === 0, 8_000);
    if ((await getSnapshot(page)).waitress.hands.length > 0) {
      await clickStation(page, 'dish_bin');
      await waitForSnapshot(page, (s) => s.waitress.hands.length === 0, 8_000);
    }

    // Clean active SlippyDishes spill (spawns every 20s)
    const spillSnap = await waitForSnapshot(
      page,
      (s) => s.hazards.spillCount >= 1 && s.hazards.spills.length >= 1,
      18_000,
      150,
      'Shift 4 spill active',
    );
    const spill = spillSnap.hazards.spills[0];
    const spillBound = await waitForEntityBound(page, 'spill', spill.id, 5_000);
    await clickBound(page, spillBound);
    await waitForSnapshot(
      page,
      (s) => !s.hazards.spills.some((sp) => sp.id === spill.id),
      10_000,
      100,
      'Shift 4 spill mopped',
    );

    // Seat Wave 4 Fizz Malone (t=26s) onto open 4-top table_3 or table_4 & complete 2-coffee loop
    const fizzSnap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.archetype === 'fizz' && isSeatReadyInLine(p)),
      20_000,
      150,
      'Fizz Malone waiting in line',
    );
    const fizz = fizzSnap.waitingParties.find(
      (p) => p.archetype === 'fizz' && isSeatReadyInLine(p),
    )!;
    const openBooth = fizzSnap.tables.find((t) => t.cleanState === 'clean' && t.occupiedByPartyId === null && t.capacity >= fizz.size)!;
    expect(openBooth).toBeDefined();

    await tapSeatParty(page, fizz.id, openBooth.id);
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === openBooth.id && t.partyState === 'READY_TO_ORDER'),
      8_000,
      80,
      'Fizz immediately READY_TO_ORDER (no menu read)',
    );

    // 2 straight coffees without touching Chef Bram's stove
    for (let round = 1; round <= 2; round += 1) {
      await waitForSnapshot(page, (s) => s.stations.coffeeReadyCups >= 1, 10_000);
      await clickStation(page, 'coffee_station');
      await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'COFFEE_CUP'), 8_000);
      await clickTable(page, openBooth.id);
      if (round === 1) {
        await waitForSnapshot(
          page,
          (s) => s.tables.some((t) => t.id === openBooth.id && t.partyState === 'EATING'),
          8_000,
        );
        await waitForSnapshot(
          page,
          (s) => s.tables.some((t) => t.id === openBooth.id && t.partyState === 'READY_TO_ORDER'),
          10_000,
        );
      }
    }

    const fizzDone = await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === openBooth.id && t.partyState === 'READY_FOR_CHECK'),
      12_000,
      100,
      'Fizz READY_FOR_CHECK after 2 coffees',
    );
    expect(fizzDone.kitchen.stoveSlots.every((st) => st.tableId !== openBooth.id)).toBe(true);

    // ---- PART B: Lagoon Luau Lounge Shift 2 (Mopsy cure + Marlowe Jukebox -0.5 penalty) ----
    await openGame(page, { seed: 40104 });
    await launchLevel(page, 'lagoon_luau_2', { speed15x: true });

    const dsW1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, dsW1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');

    // Cure Wave 2 Mopsy (t=9s) with Podium Menu & seat him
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
    );
    await tapSeatParty(page, mopsy.id, 'table_2');
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_2' && t.occupiedByPartyId === mopsy.id),
      6_000,
    );

    // Seat Wave 4 Fizz (t=25s) to keep queue tidy while waiting for Wave 5 Marlowe (t=34s)
    const dsShakes = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.archetype === 'fizz' && isSeatReadyInLine(p)),
      25_000,
    );
    await tapSeatParty(
      page,
      dsShakes.waitingParties.find((p) => p.archetype === 'fizz' && isSeatReadyInLine(p))!.id,
      'table_3',
    );

    const marloweSnap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.archetype === 'marlowe' && isSeatReadyInLine(p)),
      20_000,
      150,
      'Marlowe settled in line',
    );
    const marloweId = marloweSnap.waitingParties.find(
      (p) => p.archetype === 'marlowe' && isSeatReadyInLine(p),
    )!.id;
    const preJuke = await getSnapshot(page);
    const marloweBefore = preJuke.waitingParties.find((p) => p.id === marloweId)!.hearts;

    await clickStation(page, 'jukebox');
    const postJuke = await waitForSnapshot(page, (s) => s.stations.jukeboxCooldown > 0, 8_000, 80);
    const marloweAfter = postJuke.waitingParties.find((p) => p.id === marloweId)!.hearts;
    expect(marloweAfter).toBeLessThan(marloweBefore - 0.35);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T4-04 Endless Shift Arcade Survival Run & High-Score Persistence', async ({ page }) => {
    test.setTimeout(260_000);
    const telemetry = attachTelemetry(page);

    await openGame(page, { seed: 40105, clearStorage: true });
    await startEndlessFromTitle(page, { venueId: 'hustle_hash', speed15x: true });

    const startSnap = await getSnapshot(page);
    expect(startSnap.mode).toBe('endless');
    expect(startSnap.levelId).toBe('endless_hustle_hash');
    expect(startSnap.maxWalkouts).toBe(5);

    // Phase 1: Serve 6 parties using dynamic maxTargetServed=6 (never deadlocks if 1 party walks out!)
    const phase1 = await playShiftUntil(
      page,
      (s) => s.partiesServed >= 6 || s.status === 'lost',
      90_000,
      { maxTargetServed: 6, preferColorMatch: true },
    );
    expect(phase1.snapshot.partiesServed).toBeGreaterThanOrEqual(6);
    expect(phase1.snapshot.score).toBeGreaterThan(0);

    // Phase 2: Stop seating/serving to exhaust all 5 survival walkout lives cleanly
    const lostSnap = await waitForSnapshot(
      page,
      (s) => s.status === 'lost',
      155_000,
      250,
      'Endless run ends on 5th walkout',
    );

    await expect(page.getByTestId('modal-shift-result')).toBeVisible({ timeout: 8_000 });
    expect(lostSnap.walkouts).toBe(5);
    expect(lostSnap.endlessWave).toBeGreaterThanOrEqual(2);
    expect(lostSnap.result).not.toBeNull();
    const res = lostSnap.result!;
    expect(res.mode).toBe('endless');
    expect(res.walkouts).toBe(5);
    expect(res.score).toBeGreaterThan(0);
    expect(await readTestIdInt(page, 'receipt-total-score')).toBe(res.score);

    const finalScore = res.score;
    const minExpectedWave = Math.max(1, res.wavesCleared);

    // Reload and verify persisted Endless record in localStorage
    await page.reload();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    const saved = await readPersistedSave(page);
    expect(saved).not.toBeNull();
    expect(saved!.endlessRecords.hustle_hash.highScore).toBeGreaterThanOrEqual(finalScore);
    expect(saved!.endlessRecords.hustle_hash.bestWave).toBeGreaterThanOrEqual(minExpectedWave);
    expect(saved!.endlessRecords.hustle_hash.bestPartiesServed).toBeGreaterThanOrEqual(6);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T4-05 Mobile Landscape (844x390) Complete Touch/Pointer Session', async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const telemetry = attachTelemetry(page);

    // Enforce exact 844x390 landscape viewport on both projects (preserving native dpr=2, hasTouch=true on mobile-landscape)
    await page.setViewportSize({ width: 844, height: 390 });

    // 1. Zero overflow across Title -> Map -> Pre-Shift -> Gameplay
    await openGame(page, { seed: 40106, clearStorage: true });
    await assertZeroOverflow(page);

    await goToVenueMap(page);
    await assertZeroOverflow(page);

    await openLevelBriefing(page, 'hustle_hash_1');
    await assertZeroOverflow(page);

    await startShift(page);
    await assertZeroOverflow(page);

    // 2. Portrait rotate banner MUST stay hidden in landscape (aspect 2.16 >= 0.85)
    await expect(page.getByTestId('portrait-rotate-banner')).toBeHidden();

    // 3. Verify HUD controls fit top strip without sibling pairwise overlap (skipping ancestor/descendant DOM pairs)
    const hudCheck = await page.evaluate(() => {
      const ids = ['hud-score', 'hud-star-bar', 'hud-clock', 'hud-walkouts', 'btn-speed-toggle', 'btn-pause'];
      const items = ids
        .map((id) => {
          const el = document.querySelector(`[data-testid="${id}"]`);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return {
            id,
            el,
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
          };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null);

      const overlaps: string[] = [];
      for (let i = 0; i < items.length; i += 1) {
        for (let j = i + 1; j < items.length; j += 1) {
          const a = items[i];
          const b = items[j];
          if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
          const hits =
            a.left + 2 < b.right &&
            a.right - 2 > b.left &&
            a.top + 2 < b.bottom &&
            a.bottom - 2 > b.top;
          if (hits) {
            overlaps.push(`${a.id} <-> ${b.id}`);
          }
        }
      }

      return {
        rects: items.map(({ id, width, height, bottom }) => ({ id, width, height, bottom })),
        overlaps,
      };
    });
    expect(hudCheck.rects.length).toBe(6);
    for (const r of hudCheck.rects) {
      expect(r.width).toBeGreaterThan(0);
      expect(r.height).toBeGreaterThan(0);
      expect(r.bottom).toBeLessThanOrEqual(84);
    }
    expect(hudCheck.overlaps, `HUD overlap detected: ${hudCheck.overlaps.join(', ')}`).toEqual([]);

    await assertBoundsClearTopHud(page);
    await assertCanvasHiDpiRatio(page);
    await waitForSnapshot(page, (s) => s.elapsedSec >= 2.1, 8_000, 100, 'elapsedSec >= 2.1');
    await assertCanvasNonBlank(page, { requireMotion: true });

    // 4. Dual seating on 844x390: Wave 1 via Drag-and-Drop, Wave 2 via real Touch Tap (when hasTouch) / Click
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    const wave1Id = w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id;
    await dragSeatParty(page, wave1Id, 'table_1');
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_1' && t.occupiedByPartyId === wave1Id),
      6_000,
      100,
      'Wave 1 drag-seated on 844x390',
    );

    await ensureSpeed15x(page);

    const w2 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      15_000,
    );
    const wave2Id = w2.waitingParties.find((p) => isSeatReadyInLine(p))!.id;
    await tapSeatParty(page, wave2Id, 'table_2', testInfo);
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_2' && t.occupiedByPartyId === wave2Id),
      6_000,
      100,
      'Wave 2 tap-seated on 844x390',
    );

    // 5. Complete full table-side cycle on table_1
    const cycle = await serveSingleTableFullCycle(page, 'table_1', { busToDishBin: true });
    expect(cycle.finalSnap.partiesServed).toBeGreaterThanOrEqual(1);
    expect(cycle.finalSnap.score).toBeGreaterThan(0);
    expect(cycle.finalSnap.tables.find((t) => t.id === 'table_1')?.cleanState).toBe('clean');

    await assertZeroOverflow(page);
    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T4-06 Full Settings, Accessibility & Resilience Workflow', async ({ page }) => {
    test.setTimeout(60_000);
    const telemetry = attachTelemetry(page);

    // 1. Clean start -> open & close How To Play
    await openGame(page, { seed: 40107, clearStorage: true });
    await page.getByTestId('btn-how-to-play').click();
    await expect(page.getByTestId('modal-how-to-play')).toBeVisible();
    await page.getByTestId('btn-close-how-to-play').click();
    await expect(page.getByTestId('modal-how-to-play')).toBeHidden();

    // 2. Toggle SFX & BGM mute on Title Screen
    await page.getByTestId('btn-toggle-sfx').click();
    await page.getByTestId('btn-toggle-bgm').click();
    await expect
      .poll(async () => {
        const s = await readPersistedSave(page);
        return s ? { sfx: s.settings.sfxMuted, bgm: s.settings.bgmMuted } : null;
      })
      .toEqual({ sfx: true, bgm: true });

    // Check optional colorblind toggle if rendered on Title Screen
    const saveInitial = await readPersistedSave(page);
    let expectedColorblind = saveInitial?.settings.colorblindPatterns ?? true;
    let toggledColorblind = false;
    const titleColorblind = await findOptionalColorblindControl(page);
    if (titleColorblind) {
      await titleColorblind.click();
      expectedColorblind = !expectedColorblind;
      toggledColorblind = true;
    }

    // 3. Enter Shift 1 -> confirm HUD mute controls visible & settings synced
    await launchLevel(page, 'hustle_hash_1');
    await expect(page.getByTestId('btn-hud-mute-sfx')).toBeVisible();
    await expect(page.getByTestId('btn-hud-mute-bgm')).toBeVisible();

    // 4. Seat Wave 1, let shift advance >= 3.0s, pause via Space shortcut
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');
    await waitForSnapshot(page, (s) => s.elapsedSec >= 3.0, 8_000);

    await page.keyboard.press('Space');
    await expect(page.getByTestId('modal-pause')).toBeVisible();
    const goalReminderText = (await page.getByTestId('pause-goal-reminder').textContent()) ?? '';
    expect(goalReminderText.trim().length).toBeGreaterThan(0);

    // Also probe Pause Modal for optional colorblind toggle if not yet toggled
    if (!toggledColorblind) {
      const pauseColorblind = await findOptionalColorblindControl(page);
      if (pauseColorblind) {
        await pauseColorblind.click();
        expectedColorblind = !expectedColorblind;
        toggledColorblind = true;
      }
    }

    // 5. Restart Shift via btn-restart-shift -> verify clean full reset
    await page.getByTestId('btn-restart-shift').click();
    await page.getByTestId('btn-restart-shift').click(); // Confirm.
    await expect(page.getByTestId('modal-pause')).toBeHidden();
    const restarted = await waitForSnapshot(
      page,
      (s) => s.status === 'active' && s.score === 0 && s.walkouts === 0 && s.partiesServed === 0 && s.elapsedSec < 2.5,
      8_000,
      100,
      'clean shift restart',
    );
    expect(restarted.score).toBe(0);
    expect(restarted.walkouts).toBe(0);
    expect(restarted.partiesServed).toBe(0);

    // 6. Toggle SFX back ON from HUD (leaving BGM muted)
    await page.getByTestId('btn-hud-mute-sfx').click();
    await expect
      .poll(async () => {
        const s = await readPersistedSave(page);
        return s ? { sfx: s.settings.sfxMuted, bgm: s.settings.bgmMuted } : null;
      })
      .toEqual({ sfx: false, bgm: true });

    // 7. Full browser reload -> verify exact settings & colorblind preference persisted cleanly
    await page.reload();
    await expect(page.getByTestId('screen-title')).toBeVisible();
    const persisted = await readPersistedSave(page);
    expect(persisted).not.toBeNull();
    expect(persisted!.settings.sfxMuted).toBe(false);
    expect(persisted!.settings.bgmMuted).toBe(true);
    expect(typeof persisted!.settings.colorblindPatterns).toBe('boolean');
    expect(persisted!.settings.colorblindPatterns).toBe(expectedColorblind);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });
});
