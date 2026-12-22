import { test, expect } from '@playwright/test';
import {
  ALL_VENUES_PATCH,
  BASE_WAITRESS_SPEED,
  MAX_WAITRESS_ACTION_QUEUE,
  RICH_SHOP_PATCH,
  VALID_BOUND_KINDS,
  assertCanvasMonochrome,
  assertDebugHandleReadOnly,
  assertZeroExternalAudioRequests,
  assertZeroRuntimeErrors,
  attachTelemetry,
  clickBound,
  clickDecorCard,
  clickPassSlotForTable,
  clickStation,
  clickTable,
  discoverSaveStorage,
  doubleClickBound,
  dragBoundToEmptyFloor,
  dragSeatParty,
  ensureSpeed15x,
  findBound,
  getBounds,
  getSnapshot,
  goToVenueMap,
  isReadyInLine,
  isSeatReadyInLine,
  launchLevel,
  openGame,
  openHatWardrobe,
  openLevelBriefing,
  openUpgradeShop,
  parseDisplayInt,
  playShiftUntil,
  readPersistedSave,
  readTestIdInt,
  seedCorruptProfile,
  seedProfile,
  serveSingleTableFullCycle,
  tapSeatParty,
  waitForEntityBound,
  waitForSnapshot,
} from './helpers/dinerDriver';

test.describe('Tier 2 — Boundaries, Negative Inputs & Anti-Cheat (@tier2)', () => {
  test('T2-01 4-top party rejected cleanly at 2-top booth (no crash, zero heart penalty)', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 2001 });
    // lagoon_luau_1 Wave 2 is Odo (size 4) at t=9s with ultra-slow 0.025/s decay
    await launchLevel(page, 'lagoon_luau_1', { speed15x: true });

    const arrived = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.size === 4 && isSeatReadyInLine(p)),
      18_000,
      120,
      'Wave 2 4-top party waiting in line',
    );
    const fourTop = arrived.waitingParties.find((p) => p.size === 4 && isSeatReadyInLine(p))!;
    const preHearts = fourTop.hearts;
    const preSlot = fourTop.queueSlot;

    // Attempt 1: Tap-to-seat 4-top on 2-top table_1
    await tapSeatParty(page, fourTop.id, 'table_1');
    const afterTap = await getSnapshot(page);
    const table1AfterTap = afterTap.tables.find((t) => t.id === 'table_1')!;
    const partyAfterTap = afterTap.waitingParties.find((p) => p.id === fourTop.id);
    expect(table1AfterTap.capacity).toBe(2);
    expect(table1AfterTap.occupiedByPartyId).toBeNull();
    expect(partyAfterTap).toBeDefined();
    expect(partyAfterTap!.queueSlot).toBe(preSlot);

    // Attempt 2: Drag-to-seat 4-top on 2-top table_1
    await dragSeatParty(page, fourTop.id, 'table_1');
    const afterDrag = await getSnapshot(page);
    const table1AfterDrag = afterDrag.tables.find((t) => t.id === 'table_1')!;
    const partyAfterDrag = afterDrag.waitingParties.find((p) => p.id === fourTop.id);
    expect(table1AfterDrag.occupiedByPartyId).toBeNull();
    expect(partyAfterDrag).toBeDefined();
    expect(partyAfterDrag!.queueSlot).toBe(preSlot);
    expect(partyAfterDrag!.hearts).toBeGreaterThanOrEqual(preHearts - 0.25);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T2-02 Cancelled drag-and-drop over empty floor springs back cleanly', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 2002, clearStorage: true });
    await launchLevel(page, 'hustle_hash_1');

    const arrived = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    const party = arrived.waitingParties.find((p) => isSeatReadyInLine(p))!;
    const partyBound = await waitForEntityBound(page, 'waiting_party', party.id, 5_000);

    await dragBoundToEmptyFloor(page, partyBound);

    const afterCancel = await getSnapshot(page);
    expect(afterCancel.waitingParties.some((p) => p.id === party.id && p.queueSlot === 0)).toBe(true);
    expect(afterCancel.tables.every((t) => t.occupiedByPartyId === null)).toBe(true);

    // Subsequent tap-to-seat still succeeds cleanly (no stuck pointer capture!)
    await tapSeatParty(page, party.id, 'table_1');
    const afterSeat = await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_1' && t.occupiedByPartyId === party.id),
      6_000,
    );
    expect(afterSeat.tables.find((t) => t.id === 'table_1')?.occupiedByPartyId).toBe(party.id);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T2-03 Occupied and dirty booths both reject seating cleanly', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 2003, clearStorage: true });
    await launchLevel(page, 'hustle_hash_1', { speed15x: true });

    // Seat Wave 1 at table_1
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    const p1 = w1.waitingParties.find((p) => isSeatReadyInLine(p))!;
    await tapSeatParty(page, p1.id, 'table_1');

    // Wait for Wave 2 (t=11s) and attempt seating onto occupied table_1
    const w2 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      15_000,
    );
    const p2 = w2.waitingParties.find((p) => isSeatReadyInLine(p))!;
    await tapSeatParty(page, p2.id, 'table_1');
    const afterOccupied = await getSnapshot(page);
    expect(afterOccupied.tables.find((t) => t.id === 'table_1')?.occupiedByPartyId).toBe(p1.id);
    expect(afterOccupied.waitingParties.some((p) => p.id === p2.id)).toBe(true);

    // Serve Wave 1 through check WITHOUT bussing so table_1 becomes dirty
    await serveSingleTableFullCycle(page, 'table_1', { busToDishBin: false });
    const dirtySnap = await waitForSnapshot(
      page,
      (s) =>
        s.tables.some((t) => t.id === 'table_1' && t.cleanState === 'dirty' && t.occupiedByPartyId === null) &&
        s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    expect(dirtySnap.tables.find((t) => t.id === 'table_1')?.cleanState).toBe('dirty');

    // Attempt seating waiting party onto dirty table_1 -> rejected
    const waitingNow = dirtySnap.waitingParties.find((p) => isSeatReadyInLine(p))!;
    expect(waitingNow).toBeDefined();
    await tapSeatParty(page, waitingNow.id, 'table_1');
    const afterDirty = await getSnapshot(page);
    expect(afterDirty.tables.find((t) => t.id === 'table_1')?.occupiedByPartyId).toBeNull();
    expect(afterDirty.waitingParties.some((p) => p.id === waitingNow.id)).toBe(true);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T2-04 Double-tap Check+Bus with FULL hands collects check and gracefully skips bus', async ({ page }) => {
    test.setTimeout(55_000);
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 2004, clearStorage: true });
    await launchLevel(page, 'hustle_hash_1', { speed15x: true });

    // Seat Wave 1 at table_1
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');

    // Take Wave 1 order & drop on Order Wheel
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_1' && t.partyState === 'READY_TO_ORDER'),
      12_000,
    );
    await clickTable(page, 'table_1');
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET'), 8_000);
    await clickStation(page, 'order_wheel');
    await waitForSnapshot(page, (s) => s.waitress.hands.length === 0, 8_000);

    // Seat Wave 2 (t=11s) at table_2 so we can fill Dizzy's hands with [ORDER_TICKET(table_2), MENU]
    // (zero COFFEE_CUP soothe conflict when double-tapping table_1!)
    const w2 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      15_000,
    );
    await tapSeatParty(page, w2.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_2');

    // Deliver Wave 1 plate to table_1
    await clickPassSlotForTable(page, 'table_1', 15_000);
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'COOKED_DISH'), 8_000);
    await clickTable(page, 'table_1');

    // Wait for table_1 READY_FOR_CHECK and table_2 READY_TO_ORDER
    await waitForSnapshot(
      page,
      (s) =>
        s.tables.some((t) => t.id === 'table_1' && t.partyState === 'READY_FOR_CHECK') &&
        s.tables.some((t) => t.id === 'table_2' && t.partyState === 'READY_TO_ORDER'),
      18_000,
      120,
      'table_1 READY_FOR_CHECK & table_2 READY_TO_ORDER',
    );

    // Fill BOTH hands with non-table_1-deliverable items: ORDER_TICKET(table_2) + MENU
    await clickTable(page, 'table_2');
    await waitForSnapshot(
      page,
      (s) => s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET' && h.tableId === 'table_2'),
      8_000,
    );
    await clickStation(page, 'podium');
    const fullHandsSnap = await waitForSnapshot(
      page,
      (s) => s.waitress.hands.length === 2,
      8_000,
      100,
      'Dizzy hands full (2/2: ORDER_TICKET + MENU)',
    );
    const scoreBefore = fullHandsSnap.score;

    // Double-tap table_1 with full hands -> check collected, dirty dishes remain safely on table
    const tableBound = await waitForEntityBound(page, 'table', 'table_1', 5_000);
    await doubleClickBound(page, tableBound);

    const postSnap = await waitForSnapshot(
      page,
      (s) => s.partiesServed >= 1 && s.tables.some((t) => t.id === 'table_1' && t.occupiedByPartyId === null),
      8_000,
      100,
      'check collected with full hands',
    );

    expect(postSnap.score).toBeGreaterThan(scoreBefore);
    expect(postSnap.tables.find((t) => t.id === 'table_1')?.cleanState).toBe('dirty');
    expect(postSnap.waitress.hands.length).toBe(2);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T2-05 5th walkout triggers immediate mid-shift fail receipt', async ({ page }) => {
    test.setTimeout(90_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 2005 });
    // lagoon_luau_4 (duration 120s) reaches 5 hands-free line walkouts at ~112s sim-time (~75s wall-clock at 1.5x)
    await launchLevel(page, 'lagoon_luau_4', { speed15x: true });

    const lostSnap = await waitForSnapshot(
      page,
      (s) => s.status === 'lost' || s.walkouts >= 5,
      85_000,
      250,
      '5th walkout triggers immediate shift loss',
    );

    await expect(page.getByTestId('modal-shift-result')).toBeVisible({ timeout: 8_000 });
    expect(lostSnap.status).toBe('lost');
    expect(lostSnap.walkouts).toBe(5);
    // With doubled patience, Poppy is last to walk out at about 112s.
    // Check the narrow new window, well before the shift ends at 120s.
    expect(lostSnap.elapsedSec).toBeGreaterThan(111.5);
    expect(lostSnap.elapsedSec).toBeLessThan(112.5);
    expect(lostSnap.result?.won).toBe(false);
    expect(lostSnap.result?.failReason).toBe('too_many_walkouts');
    expect(lostSnap.result?.starsEarned).toBe(0);

    await expect(page.getByTestId('receipt-status')).toBeVisible();
    const statusText = ((await page.getByTestId('receipt-status').textContent()) ?? '').trim();
    expect(statusText.length).toBeGreaterThan(0);
    expect(statusText).not.toMatch(/\b(win|won|victory|complete|cleared|success)\b/i);

    await expect(page.getByTestId('receipt-stars')).toBeVisible();
    const starsText = (await page.getByTestId('receipt-stars').textContent()) ?? '';
    expect(starsText).not.toMatch(/(?<!(?:\/|\bof)\s*)\b[1-3]\s*(?:\/\s*3|of\s*3|stars?)\b/i);
    if (/\d/.test(starsText)) {
      expect(parseDisplayInt(starsText)).toBe(0);
    }

    await expect(page.getByTestId('btn-replay-shift')).toBeVisible();

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T2-06 Jukebox calms ONLY waiting line (not seated) & annoys Marlowe (-0.5 heart)', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 2006 });
    // lagoon_luau_4: Wave 1 Poppy (2s) seated, Wave 2 Tilly (8s) in line, Wave 3 Marlowe (15s) in line
    await launchLevel(page, 'lagoon_luau_4', { speed15x: true });

    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');

    // Wait until Marlowe & Tilly are both settled in line, Tilly < 2.35, and seated Poppy < 2.65
    const readySnap = await waitForSnapshot(
      page,
      (s) =>
        s.waitingParties.some((p) => p.archetype === 'marlowe' && isSeatReadyInLine(p)) &&
        s.waitingParties.some((p) => p.archetype === 'tilly' && isSeatReadyInLine(p) && p.hearts < 2.35) &&
        s.tables.some((t) => t.id === 'table_1' && (t.partyHearts ?? 3) < 2.65),
      25_000,
      150,
      'Poppy seated + Tilly & Marlowe waiting in line',
    );

    const tillyId = readySnap.waitingParties.find(
      (p) => p.archetype === 'tilly' && isSeatReadyInLine(p),
    )!.id;
    const marloweId = readySnap.waitingParties.find(
      (p) => p.archetype === 'marlowe' && isSeatReadyInLine(p),
    )!.id;

    // Sample hearts right before tapping Jukebox
    const preSnap = await getSnapshot(page);
    const poppyBefore = preSnap.tables.find((t) => t.id === 'table_1')!.partyHearts!;
    const tillyBefore = preSnap.waitingParties.find((p) => p.id === tillyId)!.hearts;
    const marloweBefore = preSnap.waitingParties.find((p) => p.id === marloweId)!.hearts;

    await clickStation(page, 'jukebox');
    const postSnap = await waitForSnapshot(
      page,
      (s) => s.stations.jukeboxCooldown > 0,
      8_000,
      80,
      'Jukebox triggered',
    );

    const poppyAfter = postSnap.tables.find((t) => t.id === 'table_1')!.partyHearts!;
    const tillyAfter = postSnap.waitingParties.find((p) => p.id === tillyId)!.hearts;
    const marloweAfter = postSnap.waitingParties.find((p) => p.id === marloweId)!.hearts;

    // Waiting Tilly calmed (+1.0 capped at 3.0)
    expect(tillyAfter).toBeGreaterThan(tillyBefore + 0.4);
    // Waiting Marlowe annoyed (-0.5 heart penalty)
    expect(marloweAfter).toBeLessThan(marloweBefore - 0.35);
    // Seated Poppy NOT healed by line-only Jukebox
    expect(poppyAfter).toBeLessThanOrEqual(poppyBefore + 0.05);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T2-07 Jukebox empty-line tap & active cooldown repeat tap are safe no-ops', async ({ page }) => {
    test.setTimeout(50_000);
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 2007, clearStorage: true });
    await launchLevel(page, 'hustle_hash_1', { speed15x: true });

    // Seat Wave 1 at table_1 first to guarantee an empty waiting line from t~3.5s until Wave 2 at t=11.0s
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');
    const emptySnap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.length === 0 && s.tables.some((t) => t.id === 'table_1' && t.occupiedByPartyId !== null),
      5_000,
    );
    const seatedHeartsBefore = emptySnap.tables.find((t) => t.id === 'table_1')!.partyHearts!;

    // Tap Jukebox while waiting line is genuinely empty -> wait for Dizzy's task to settle
    await clickStation(page, 'jukebox');
    await waitForSnapshot(
      page,
      (s) => s.waitress.currentTask === null && s.waitress.queueLength === 0,
      6_000,
      80,
      'Dizzy settles after empty-line Jukebox tap',
    );
    const postEmpty = await getSnapshot(page);
    const seatedHeartsAfter = postEmpty.tables.find((t) => t.id === 'table_1')!.partyHearts!;
    expect(seatedHeartsAfter).toBeLessThanOrEqual(seatedHeartsBefore + 0.05);

    // If empty-line tap started cooldown, restart cleanly so cooldown === 0 before testing waiting-line heal
    if (postEmpty.stations.jukeboxCooldown > 0) {
      await page.getByTestId('btn-pause').click();
      await page.getByTestId('btn-restart-shift').click();
      await page.getByTestId('btn-restart-shift').click(); // Confirm.
      await waitForSnapshot(page, (s) => s.status === 'active' && s.stations.jukeboxCooldown <= 0, 8_000);
      await ensureSpeed15x(page);
    }

    // Wait for a settled waiting-line party to decay < 2.65, then activate Jukebox -> heals & enters cooldown
    const waitingSnap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p) && p.hearts < 2.65),
      20_000,
      150,
      'waiting party in line < 2.65 hearts',
    );
    const targetParty = waitingSnap.waitingParties.find(
      (p) => isSeatReadyInLine(p) && p.hearts < 2.65,
    )!;
    const partyId = targetParty.id;
    const preHearts = targetParty.hearts;

    await clickStation(page, 'jukebox');
    const onCooldown = await waitForSnapshot(
      page,
      (s) => s.stations.jukeboxCooldown > 0,
      8_000,
      100,
      'Jukebox enters cooldown',
    );
    expect(onCooldown.waitingParties.find((p) => p.id === partyId)!.hearts).toBeGreaterThan(preHearts + 0.25);

    // Let hearts dip slightly while still on cooldown, then tap Jukebox again -> no extra heal, zero errors
    await page.waitForTimeout(1_400);
    const duringCdPre = await getSnapshot(page);
    expect(duringCdPre.stations.jukeboxCooldown).toBeGreaterThan(0);
    const heartsBeforeRepeat = duringCdPre.waitingParties.find((p) => p.id === partyId)!.hearts;

    await clickStation(page, 'jukebox');
    await page.waitForTimeout(1_200);
    const duringCdPost = await getSnapshot(page);
    const heartsAfterRepeat = duringCdPost.waitingParties.find((p) => p.id === partyId)!.hearts;
    expect(heartsAfterRepeat).toBeLessThanOrEqual(heartsBeforeRepeat + 0.05);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T2-08 Mopsy blue-heart seating blocked until Podium Menu delivered', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 2008 });
    await launchLevel(page, 'lagoon_luau_2', { speed15x: true });

    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');

    const mopsySnap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.archetype === 'mopsy' && p.blueHearts && isReadyInLine(p)),
      18_000,
      120,
      'Mopsy blue-heart settled in line',
    );
    const mopsy = mopsySnap.waitingParties.find(
      (p) => p.archetype === 'mopsy' && p.blueHearts && isReadyInLine(p),
    )!;

    // Tap-to-seat blocked
    await tapSeatParty(page, mopsy.id, 'table_2');
    let check = await getSnapshot(page);
    expect(check.tables.find((t) => t.id === 'table_2')?.occupiedByPartyId).toBeNull();
    expect(check.waitingParties.find((p) => p.id === mopsy.id)?.state).toBe('WAITING_BLUE_HEARTS');
    expect(check.waitingParties.find((p) => p.id === mopsy.id)?.blueHearts).toBe(true);

    // Drag-to-seat also blocked
    await dragSeatParty(page, mopsy.id, 'table_2');
    check = await getSnapshot(page);
    expect(check.tables.find((t) => t.id === 'table_2')?.occupiedByPartyId).toBeNull();
    expect(check.waitingParties.find((p) => p.id === mopsy.id)?.blueHearts).toBe(true);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T2-09 Fizz Malone rejects Menu and preserves MENU in Dizzy hand', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 2009 });
    await launchLevel(page, 'hustle_hash_3', { speed15x: true });

    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');

    const fizzSnap = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.archetype === 'fizz' && isSeatReadyInLine(p)),
      18_000,
      120,
      'Fizz waiting in line',
    );
    const fizz = fizzSnap.waitingParties.find(
      (p) => p.archetype === 'fizz' && isSeatReadyInLine(p),
    )!;

    await clickStation(page, 'podium');
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'MENU'), 8_000);

    const fizzBound = await waitForEntityBound(page, 'waiting_party', fizz.id, 5_000);
    await clickBound(page, fizzBound);

    // Wait for Dizzy to reach Fizz or reject the menu action
    await waitForSnapshot(
      page,
      (s) => s.waitress.currentTask === null && s.waitress.queueLength === 0,
      8_000,
      100,
      'Dizzy task settled after menu offer to Fizz',
    );

    const afterOffer = await getSnapshot(page);
    expect(afterOffer.waitress.hands.some((h) => h.kind === 'MENU')).toBe(true);
    expect(afterOffer.waitingParties.some((p) => p.id === fizz.id)).toBe(true);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T2-10 Otto (2-top) & Nook (6-top) suffer table-size preference heart penalty', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 2010 });
    // moonbase_malt_2: Wave 1 Nook (t=2s, size 2), Wave 2 Otto (t=9s, size 2)
    // Tables: table_1 (2-top), table_4 (6-top)
    await launchLevel(page, 'moonbase_malt_2', { speed15x: true });

    const nookArrival = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.archetype === 'nook' && isSeatReadyInLine(p)),
      10_000,
      100,
      'Nook waiting in line',
    );
    const nook = nookArrival.waitingParties.find(
      (p) => p.archetype === 'nook' && isSeatReadyInLine(p),
    )!;
    const nookPreHearts = nook.hearts;
    await tapSeatParty(page, nook.id, 'table_4'); // 6-top (disliked by Nook!)

    // Wait until Nook finishes walking and sits down (partyState !== 'WALKING_TO_TABLE')
    const nookSeated = await waitForSnapshot(
      page,
      (s) =>
        s.tables.some(
          (t) =>
            t.id === 'table_4' &&
            t.occupiedByPartyId === nook.id &&
            t.partyState !== null &&
            t.partyState !== 'WALKING_TO_TABLE',
        ),
      8_000,
      100,
      'Nook seated at disliked 6-top table_4',
    );
    const nookTable = nookSeated.tables.find((t) => t.id === 'table_4')!;
    expect(nookTable.capacity).toBe(6);
    expect(nookTable.partyHearts!).toBeLessThanOrEqual(nookPreHearts - 0.8);
    expect(nookTable.partyHearts!).toBeLessThanOrEqual(2.2);

    const ottoArrival = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.archetype === 'otto' && isSeatReadyInLine(p)),
      15_000,
      100,
      'Otto waiting in line',
    );
    const otto = ottoArrival.waitingParties.find(
      (p) => p.archetype === 'otto' && isSeatReadyInLine(p),
    )!;
    const ottoPreHearts = otto.hearts;
    await tapSeatParty(page, otto.id, 'table_1'); // 2-top (disliked by Otto!)

    // Wait until Otto finishes walking and sits down (partyState !== 'WALKING_TO_TABLE')
    const ottoSeated = await waitForSnapshot(
      page,
      (s) =>
        s.tables.some(
          (t) =>
            t.id === 'table_1' &&
            t.occupiedByPartyId === otto.id &&
            t.partyState !== null &&
            t.partyState !== 'WALKING_TO_TABLE',
        ),
      8_000,
      100,
      'Otto seated at disliked 2-top table_1',
    );
    const ottoTable = ottoSeated.tables.find((t) => t.id === 'table_1')!;
    expect(ottoTable.capacity).toBe(2);
    expect(ottoTable.partyHearts!).toBeLessThanOrEqual(ottoPreHearts - 0.8);
    expect(ottoTable.partyHearts!).toBeLessThanOrEqual(2.2);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T2-11 Action Queue max capacity (8), desktop undo & Dish Bin unwanted-item discard', async ({ page }) => {
    test.setTimeout(60_000);
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 2011, clearStorage: true });
    await launchLevel(page, 'hustle_hash_1');

    // Shared setup: wait for Wave 1 in line, then pick up 1 MENU so dish_bin is genuinely valid alongside podium/coffee/jukebox
    const prepareMenuHeldAtPodium = async () => {
      await waitForSnapshot(
        page,
        (s) =>
          s.waitingParties.some((p) => isSeatReadyInLine(p)) &&
          s.stations.podiumReadyMenus >= 1 &&
          s.stations.coffeeReadyCups >= 1,
        12_000,
        100,
        'Wave 1 waiting & stations ready',
      );
      await clickStation(page, 'podium');
      await waitForSnapshot(
        page,
        (s) =>
          s.waitress.hands.some((h) => h.kind === 'MENU') &&
          s.waitress.currentTask === null &&
          s.waitress.queueLength === 0 &&
          s.waitingParties.some((p) => isSeatReadyInLine(p)) &&
          s.stations.podiumReadyMenus >= 1 &&
          s.stations.coffeeReadyCups >= 1 &&
          s.stations.jukeboxCooldown <= 0,
        12_000,
        100,
        'Dizzy idle holding MENU with podium/coffee/jukebox ready',
      );
    };

    const resolveFourStations = async () => {
      const bounds = await getBounds(page);
      // Start with dish_bin (~807px away from podium -> ~3.36s walk at 1x) so all subsequent clicks queue cleanly
      const targets = [
        findBound(bounds, 'dish_bin'),
        findBound(bounds, 'jukebox'),
        findBound(bounds, 'coffee_station'),
        findBound(bounds, 'podium'),
      ].filter((b): b is NonNullable<typeof b> => b !== undefined);
      expect(targets.length).toBe(4);
      return targets;
    };

    // Phase A checks that right-clicking a station removes its exact queued task.
    await prepareMenuHeldAtPodium();
    const uniqueTargets = await resolveFourStations();
    for (const target of uniqueTargets) {
      await page.mouse.click(target.cx, target.cy);
    }

    const preCancel = await waitForSnapshot(
      page,
      (s) => s.waitress.queue.length >= 2,
      2_000,
      30,
      'Dizzy has at least two queued station tasks',
    );
    expect(preCancel.waitress.queue.length).toBeGreaterThanOrEqual(2);

    const boundsForCancel = await getBounds(page);
    const lastIdx = preCancel.waitress.queue.length - 1;
    const lastQueuedId = preCancel.waitress.queue[lastIdx]!.id;
    expect(boundsForCancel.some((b) => b.id.startsWith('queue_badge_'))).toBe(false);
    const lastTarget = uniqueTargets[uniqueTargets.length - 1]!;
    await page.mouse.click(lastTarget.cx, lastTarget.cy, { button: 'right' });

    const postCancel = await waitForSnapshot(
      page,
      (s) =>
        !s.waitress.queue.some((q) => q.id === lastQueuedId) &&
        s.waitress.currentTask?.id !== lastQueuedId,
      4_000,
      60,
      'desktop undo removes targeted queued task',
    );
    expect(postCancel.waitress.queue.some((q) => q.id === lastQueuedId)).toBe(false);
    expect(postCancel.waitress.currentTask?.id).not.toBe(lastQueuedId);

    // Phase B: Restart cleanly at 1x, then issue 10 rapid alternating clicks -> queueLength must NEVER exceed MAX_WAITRESS_ACTION_QUEUE (8)
    await page.getByTestId('btn-pause').click();
    await page.getByTestId('btn-restart-shift').click();
    await page.getByTestId('btn-restart-shift').click(); // Confirm.
    await waitForSnapshot(
      page,
      (s) =>
        s.status === 'active' &&
        s.elapsedSec < 2 &&
        s.waitress.hands.length === 0 &&
        s.waitress.currentTask === null &&
        s.waitress.queueLength === 0,
      8_000,
      60,
      'clean shift restart for 10-click queue cap phase',
    );

    await prepareMenuHeldAtPodium();
    const capTargets = await resolveFourStations();
    let peakQueue = 0;
    for (let i = 0; i < 10; i += 1) {
      const target = capTargets[i % capTargets.length];
      await page.mouse.click(target.cx, target.cy);
      const snap = await getSnapshot(page);
      expect(snap.waitress.queueLength).toBeLessThanOrEqual(MAX_WAITRESS_ACTION_QUEUE);
      peakQueue = Math.max(peakQueue, snap.waitress.queueLength);
    }
    expect(peakQueue).toBeGreaterThanOrEqual(3);

    // Phase C: Restart cleanly, then fill both hands with unwanted Coffee + Menu and discard via Dish Bin
    await page.getByTestId('btn-pause').click();
    await page.getByTestId('btn-restart-shift').click();
    await page.getByTestId('btn-restart-shift').click(); // Confirm.
    await waitForSnapshot(
      page,
      (s) =>
        s.status === 'active' &&
        s.elapsedSec < 2 &&
        s.waitress.hands.length === 0 &&
        s.waitress.currentTask === null &&
        s.waitress.queueLength === 0,
      8_000,
      60,
      'clean shift restart for Dish Bin discard phase',
    );
    await ensureSpeed15x(page);

    await clickStation(page, 'coffee_station');
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'COFFEE_CUP'), 8_000);
    await clickStation(page, 'podium');
    await waitForSnapshot(page, (s) => s.waitress.hands.length === 2, 8_000);

    await clickStation(page, 'dish_bin');
    const afterDiscard = await waitForSnapshot(
      page,
      (s) => s.waitress.hands.length === 0,
      8_000,
      100,
      'Dish Bin discards unwanted items',
    );
    expect(afterDiscard.waitress.hands.length).toBe(0);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T2-12 Kitchen Pass full backpressure (4/4 full, 5th holding_ready, zero burnt food)', async ({ page }) => {
    test.setTimeout(90_000);
    const telemetry = attachTelemetry(page);
    // Opening shifts have just four booths. The first five parties on
    // Lagoon 12 all order cooked meals and can occupy separate booths.
    const completeLevels = { ...ALL_VENUES_PATCH.completeLevels };
    for (let i = 6; i < 12; i++) completeLevels['lagoon_luau_' + i] = { stars: 2, score: 8000 };
    // Keep the first guests at their booths while deliberately ignoring their
    // plates. Leave the heat lamp at its original four-slot capacity.
    await seedProfile(page, {
      ...ALL_VENUES_PATCH, completeLevels, coins: 80,
      upgradesByVenue: { lagoon_luau: { plush_booths: 3, stove_grill: 3, waitress_shoes: 3 } },
    }, { seed: 2012 });
    await launchLevel(page, 'lagoon_luau_12', { speed15x: true, boosts: ['patient_people'] });
    const opening = await getSnapshot(page);
    expect(opening.tables.length).toBeGreaterThanOrEqual(5);
    expect(opening.kitchen.passSlots).toHaveLength(4);

    // Seat all 5 waves and drop all 5 orders WITHOUT picking up any plated dishes from Kitchen Pass
    const backpressureRes = await playShiftUntil(
      page,
      (s) => {
        const filledPass = s.kitchen.passSlots.filter((p) => p.dishId !== null).length;
        const holdingStove = s.kitchen.stoveSlots.some((st) => st.status === 'holding_ready');
        return filledPass >= 4 && holdingStove;
      },
      65_000,
      {
        maxSeatedTotal: 5,
        enablePassPickup: false,
        enableSnacks: false,
        enableChecks: false,
        enableBussing: false,
        enableSoothe: false,
        enableSpills: false,
      },
    );

    const filledPassCount = backpressureRes.snapshot.kitchen.passSlots.filter((p) => p.dishId !== null).length;
    expect(filledPassCount).toBe(4);
    expect(backpressureRes.snapshot.kitchen.stoveSlots.some((st) => st.status === 'holding_ready')).toBe(true);

    // Wait 1.5s to prove ZERO burnt / lost food while pass is full
    await page.waitForTimeout(1_500);
    const stillHeld = await waitForSnapshot(
      page,
      (s) =>
        s.waitress.hands.length < s.waitress.maxHands &&
        s.waitress.currentTask === null &&
        s.waitress.queueLength === 0,
      8_000,
      100,
      'Dizzy hands free & idle before pass pickup',
    );
    expect(stillHeld.kitchen.passSlots.filter((p) => p.dishId !== null).length).toBe(4);
    expect(stillHeld.kitchen.stoveSlots.some((st) => st.status === 'holding_ready')).toBe(true);

    // Pick up 1 dish from pass_slot -> held stove dish slides cleanly onto the freed pass slot
    const firstSlot = stillHeld.kitchen.passSlots.find((p) => p.dishId !== null && p.tableId !== null)!;
    await clickPassSlotForTable(page, firstSlot.tableId!, 6_000);

    const afterPickup = await waitForSnapshot(
      page,
      (s) =>
        s.waitress.hands.some((h) => h.kind === 'COOKED_DISH') &&
        !s.kitchen.stoveSlots.some((st) => st.status === 'holding_ready'),
      10_000,
      120,
      'held stove dish slides onto freed pass slot',
    );

    expect(afterPickup.kitchen.passSlots.filter((p) => p.dishId !== null).length).toBe(4);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T2-13 Color mismatch repaints booth (resets streak to 1) & switching chainable action resets combo', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 2013, clearStorage: true });
    await launchLevel(page, 'hustle_hash_1', { speed15x: true });

    // Seat Wave 1 (2R) at table_1
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');

    // Take order -> combo === 1, TAKE_ORDER
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_1' && t.partyState === 'READY_TO_ORDER'),
      12_000,
    );
    await clickTable(page, 'table_1');
    const afterTake = await waitForSnapshot(
      page,
      (s) => s.comboAction === 'TAKE_ORDER' && s.combo === 1,
      8_000,
    );
    expect(afterTake.combo).toBe(1);

    // Drop on Order Wheel, pick up plate, deliver food -> switching to DELIVER_FOOD keeps combo === 1 (resets action chain)
    await clickStation(page, 'order_wheel');
    await clickPassSlotForTable(page, 'table_1', 15_000);
    await waitForSnapshot(page, (s) => s.waitress.hands.some((h) => h.kind === 'COOKED_DISH'), 8_000);
    await clickTable(page, 'table_1');

    const afterDeliver = await waitForSnapshot(
      page,
      (s) => s.comboAction === 'DELIVER_FOOD' && s.tables.some((t) => t.id === 'table_1' && t.partyState === 'EATING'),
      8_000,
    );
    expect(afterDeliver.combo).toBe(1);
    expect(afterDeliver.comboAction).toBe('DELIVER_FOOD');

    // Finish & bus table_1 so it remains painted red
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_1' && t.partyState === 'READY_FOR_CHECK'),
      15_000,
    );
    await clickTable(page, 'table_1');
    await waitForSnapshot(page, (s) => s.tables.some((t) => t.id === 'table_1' && t.cleanState === 'dirty'), 8_000);
    await clickTable(page, 'table_1');
    await waitForSnapshot(page, (s) => s.tables.some((t) => t.id === 'table_1' && t.cleanState === 'clean'), 8_000);
    await clickStation(page, 'dish_bin');
    await waitForSnapshot(page, (s) => s.waitress.hands.length === 0, 8_000);

    // Seat Wave 2 (2B) onto red table_1 -> repaints booth blue, streak resets to 1, colorMatches === 0
    const preMismatch = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => p.seatColors[0] === 'blue' && isSeatReadyInLine(p)),
      10_000,
    );
    const blueParty = preMismatch.waitingParties.find(
      (p) => p.seatColors[0] === 'blue' && isSeatReadyInLine(p),
    )!;
    expect(blueParty).toBeDefined();
    await tapSeatParty(page, blueParty.id, 'table_1');

    const postMismatch = await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_1' && t.occupiedByPartyId === blueParty.id),
      6_000,
    );
    const table1 = postMismatch.tables.find((t) => t.id === 'table_1')!;
    expect(table1.tableColors.slice(0, 2)).toEqual(['blue', 'blue']);
    expect(table1.colorStreak).toBe(1);
    expect(postMismatch.colorMatches).toBe(0);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T2-14 Shift 14 Monochrome Power-Outage renders grayscale & Color Match still awards bonus', async ({ page }) => {
    test.setTimeout(75_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 2014 });
    // moonbase_malt_4: isPowerOutageShift: true; Wave 1 Poppy(2R) at 2s, Wave 4 Tilly(2R) at 24s
    await launchLevel(page, 'moonbase_malt_4', { speed15x: true });

    const initSnap = await getSnapshot(page);
    expect(initSnap.powerOutageActive).toBe(true);
    await assertCanvasMonochrome(page);

    // Seat Wave 1 (2R) at table_1, then serve via playShiftUntil (shields any early rocket blast cleanly!)
    const w1 = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, w1.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');
    await playShiftUntil(
      page,
      (s) =>
        s.partiesServed >= 1 &&
        s.tables.some((t) => t.id === 'table_1' && t.cleanState === 'clean' && t.occupiedByPartyId === null) &&
        s.waitress.hands.length === 0,
      35_000,
      {
        maxTargetServed: 1,
        allowSeating: false,
        enableInterrupts: true,
        enableSnacks: false,
        // The longer starter cook overlaps Mopsy’s arrival. Keep the bot from
        // queuing a menu pickup that would turn Tilly’s seating tap into a handoff.
        enableMopsyCure: false,
        enableSoothe: false,
      },
    );
    await assertCanvasMonochrome(page);

    // Wait for Wave 4 (2R, t=24s) while protecting against rockets/spills; do not seat anyone on table_1
    const w4Res = await playShiftUntil(
      page,
      (s) =>
        s.waitingParties.some(
          (p) => p.seatColors[0] === 'red' && p.size === 2 && isSeatReadyInLine(p),
        ),
      30_000,
      { jinxTableIds: ['table_1'], jinxPartyArchetypes: ['tilly'], enableInterrupts: true },
    );

    const redParty = w4Res.snapshot.waitingParties.find(
      (p) => p.seatColors[0] === 'red' && p.size === 2 && isSeatReadyInLine(p),
    )!;
    expect(redParty).toBeDefined();

    await tapSeatParty(page, redParty.id, 'table_1');
    const matched = await waitForSnapshot(
      page,
      (s) => s.colorMatches >= 1 && s.tables.some((t) => t.id === 'table_1' && t.colorStreak === 2),
      8_000,
      100,
      'Color Match awarded during Shift 14 Monochrome Power Outage',
    );

    expect(matched.powerOutageActive).toBe(true);
    expect(matched.colorMatches).toBeGreaterThanOrEqual(1);
    expect(matched.tables.find((t) => t.id === 'table_1')?.colorStreak).toBe(2);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T2-15 Corrupt, truncated & invalid-schema localStorage falls back cleanly', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 2015, clearStorage: true });

    const { key } = await discoverSaveStorage(page);

    // Case 1: Truncated / corrupt JSON string
    await seedCorruptProfile(page, '{corrupt_json_truncated', { seed: 2015, knownKey: key });
    await expect(page.getByTestId('screen-title')).toBeVisible();

    // Case 2: Wrong schemaVersion & malformed negative/null fields
    await seedCorruptProfile(
      page,
      JSON.stringify({ schemaVersion: 999999, coins: -500, levels: null, settings: 'bad' }),
      { seed: 2015, knownKey: key },
    );
    await expect(page.getByTestId('screen-title')).toBeVisible();

    // Verify safe default progression restored
    await goToVenueMap(page);
    expect(await readTestIdInt(page, 'map-coin-bank')).toBe(0);
    await expect(page.getByTestId('level-card-hustle_hash_1')).toBeVisible();

    // Clicking locked shift 2 must not launch
    await page
      .getByTestId('level-card-hustle_hash_2')
      .click({ force: true, timeout: 3_000 })
      .catch(() => undefined);
    await expect(page.getByTestId('modal-pre-shift')).toBeHidden();

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T2-16 Narrow mobile portrait (375x667) rotate banner, dismissal & tap-to-seat', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 2016, clearStorage: true });
    await launchLevel(page, 'hustle_hash_1');

    // Switch to narrow portrait viewport inside gameplay so a global portrait banner cannot block launchLevel
    await page.setViewportSize({ width: 375, height: 667 });

    const banner = page.getByTestId('portrait-rotate-banner');
    await expect(banner).toBeVisible({ timeout: 6_000 });
    await page.getByTestId('btn-dismiss-rotate').click();
    await expect(banner).toBeHidden();

    // Zero horizontal overflow in portrait
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);

    // Canvas seating still functions after dismissing rotate hint
    const arrived = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, arrived.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');
    const seated = await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_1' && t.occupiedByPartyId !== null),
      6_000,
    );
    expect(seated.tables.find((t) => t.id === 'table_1')?.occupiedByPartyId).not.toBeNull();

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T2-17 Zero external .mp3/.wav/.ogg network requests across entire app tour & gameplay', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 2017, clearStorage: true });

    // Title audio toggles & How To Play
    await page.getByTestId('btn-toggle-sfx').click();
    await page.getByTestId('btn-toggle-sfx').click();
    await page.getByTestId('btn-toggle-bgm').click();
    await page.getByTestId('btn-toggle-bgm').click();
    await page.getByTestId('btn-how-to-play').click();
    await page.getByTestId('btn-close-how-to-play').click();

    // Venue Map & Upgrade Shop
    await goToVenueMap(page);
    await openUpgradeShop(page);
    await page.getByTestId('btn-close-shop').click();

    // Gameplay seat + order SFX triggers
    await launchLevel(page, 'hustle_hash_1', { speed15x: true });
    const arrived = await waitForSnapshot(
      page,
      (s) => s.waitingParties.some((p) => isSeatReadyInLine(p)),
      10_000,
    );
    await tapSeatParty(page, arrived.waitingParties.find((p) => isSeatReadyInLine(p))!.id, 'table_1');
    await waitForSnapshot(
      page,
      (s) => s.tables.some((t) => t.id === 'table_1' && t.partyState === 'READY_TO_ORDER'),
      12_000,
    );
    await clickTable(page, 'table_1');

    assertZeroExternalAudioRequests(telemetry);
    expect(telemetry.failedRequests).toEqual([]);
    assertZeroRuntimeErrors(telemetry);
  });

  test('T2-18 Strictly read-only window.__HUSTLE_DEBUG__ (zero mutators + frozen snapshot)', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 2018, clearStorage: true });
    await launchLevel(page, 'hustle_hash_1');

    await assertDebugHandleReadOnly(page);

    // Explicit negative verification that no cheat mutator keys exist on the debug handle
    const mutatorCheck = await page.evaluate(() => {
      const dbg = window.__HUSTLE_DEBUG__ as unknown as Record<string, unknown>;
      return {
        forceWin: dbg.forceWin,
        addScore: dbg.addScore,
        teleportWaitress: dbg.teleportWaitress,
        spawnCustomer: dbg.spawnCustomer,
        setState: dbg.setState,
        jinxCook: dbg.jinxCook,
      };
    });
    expect(mutatorCheck.forceWin).toBeUndefined();
    expect(mutatorCheck.addScore).toBeUndefined();
    expect(mutatorCheck.teleportWaitress).toBeUndefined();
    expect(mutatorCheck.spawnCustomer).toBeUndefined();
    expect(mutatorCheck.setState).toBeUndefined();
    expect(mutatorCheck.jinxCook).toBeUndefined();

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T2-19 Insufficient coins blocks Shop/Decor/Hat/Boost, max upgrade tier & Max-3 Boost cap', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);

    // Part A: 0 coins blocks every paid purchase
    await openGame(page, { seed: 2019, clearStorage: true });
    await discoverSaveStorage(page);
    await goToVenueMap(page);

    await openUpgradeShop(page, 'hustle_hash');
    expect(await readTestIdInt(page, 'shop-coin-bank')).toBe(0);
    await page
      .getByTestId('btn-buy-upgrade-waitress_shoes')
      .click({ force: true, timeout: 3_000 })
      .catch(() => undefined);
    await clickDecorCard(page, 'floor_cherry_check', { force: true, timeout: 3_000 }).catch(
      () => undefined,
    );
    expect(await readTestIdInt(page, 'shop-coin-bank')).toBe(0);
    await page.getByTestId('btn-close-shop').click();

    await openHatWardrobe(page);
    await page
      .getByTestId('btn-hat-action-diner_visor')
      .click({ force: true, timeout: 3_000 })
      .catch(() => undefined);
    await page.getByTestId('btn-close-hats').click();

    const saveAfterZero = await readPersistedSave(page);
    expect(saveAfterZero?.coins).toBe(0);
    expect(saveAfterZero?.upgradesByVenue.hustle_hash.waitress_shoes).toBe(0);
    expect(saveAfterZero?.ownedDecor.includes('floor_cherry_check')).toBe(false);
    expect(saveAfterZero?.unlockedHats.includes('diner_visor')).toBe(false);

    // Attempting to toggle boost with 0 coins must not activate fast_waitress
    await openLevelBriefing(page, 'hustle_hash_1');
    await page
      .getByTestId('boost-toggle-fast_waitress')
      .click({ force: true, timeout: 3_000 })
      .catch(() => undefined);
    await page.getByTestId('btn-start-shift').click();
    await expect(page.getByTestId('screen-gameplay')).toBeVisible();
    const zeroSnap = await waitForSnapshot(page, (s) => s.status === 'active', 8_000);
    expect(zeroSnap.waitress.speed).toBe(BASE_WAITRESS_SPEED);

    // Part B: Max upgrade tier cap (venue_helper maxTier = 1, 900c) & Max-3 Boost cap
    await seedProfile(page, { ...RICH_SHOP_PATCH, coins: 1800 }, { seed: 2019 });
    await openUpgradeShop(page, 'hustle_hash');
    expect(await readTestIdInt(page, 'shop-coin-bank')).toBe(1800);
    await page.getByTestId('btn-buy-upgrade-venue_helper').click();
    await expect.poll(() => readTestIdInt(page, 'shop-coin-bank')).toBe(900);
    // Second click at maxTier=1 cannot overspend or exceed tier 1
    const helperBtn = page.getByTestId('btn-buy-upgrade-venue_helper');
    if (await helperBtn.isEnabled().catch(() => false)) {
      await helperBtn.click();
    }
    expect(await readTestIdInt(page, 'shop-coin-bank')).toBe(900);
    const saveAfterMax = await readPersistedSave(page);
    expect(saveAfterMax?.upgradesByVenue.hustle_hash.venue_helper).toBe(1);
    await page.getByTestId('btn-close-shop').click();

    // Toggle all 4 boosts (costs: 75 + 90 + 110 + 80 = 355, max 3 sum <= 280)
    await openLevelBriefing(page, 'hustle_hash_1');
    for (const boostId of ['fast_waitress', 'carry_four', 'order_slingshot', 'patient_people'] as const) {
      const btn = page.getByTestId(`boost-toggle-${boostId}`);
      if (await btn.isEnabled().catch(() => false)) {
        await btn.click();
      }
    }
    await page.getByTestId('btn-start-shift').click();
    await expect(page.getByTestId('screen-gameplay')).toBeVisible();
    await waitForSnapshot(page, (s) => s.status === 'active', 8_000);

    const saveAfterBoosts = await readPersistedSave(page);
    const spentOnBoosts = 900 - (saveAfterBoosts?.coins ?? 900);
    expect(spentOnBoosts).toBeGreaterThan(0);
    // Sum of any 3 boosts is at most 90 + 110 + 80 = 280; all 4 would be 355
    expect(spentOnBoosts).toBeLessThanOrEqual(280);

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T2-20 Locked shift & locked venue gating blocks launch cleanly', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await openGame(page, { seed: 2020, clearStorage: true });
    await goToVenueMap(page);

    // Locked shift 2 in Dizzys Diner must never open pre-shift modal
    const shift2Card = page.getByTestId('level-card-hustle_hash_2');
    await expect(shift2Card).toBeVisible();
    if (await shift2Card.isEnabled().catch(() => false)) {
      await shift2Card.click();
    }
    await expect(page.getByTestId('modal-pre-shift')).toBeHidden();
    await expect(page.getByTestId('screen-venue-map')).toBeVisible();

    // Locked venues (Lagoon Luau & Moonbase Malt Shop)
    for (const lockedVenue of ['lagoon_luau', 'moonbase_malt'] as const) {
      const tab = page.getByTestId(`venue-tab-${lockedVenue}`);
      await expect(tab).toBeVisible();
      const tabDisabled =
        (await tab.isDisabled().catch(() => false)) ||
        (await tab.getAttribute('aria-disabled')) === 'true';

      if (!tabDisabled) {
        await tab.click();
        const firstShift = page.getByTestId(`level-card-${lockedVenue}_1`);
        if (await firstShift.isVisible().catch(() => false)) {
          if (await firstShift.isEnabled().catch(() => false)) {
            await firstShift.click();
          }
          await expect(page.getByTestId('modal-pre-shift')).toBeHidden();
          await expect(page.getByTestId('screen-gameplay')).toBeHidden();
        }
        const mapText = (await page.getByTestId('screen-venue-map').textContent()) ?? '';
        expect(mapText).toMatch(/lock|star|10|complete|unlock|shift/i);
      } else {
        expect(tabDisabled).toBe(true);
      }
    }

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T2-21 Invalid ?seed= values & unknown SPA routes fallback cleanly', async ({ page }) => {
    const telemetry = attachTelemetry(page);

    for (const badPath of ['/?seed=abc', '/?seed=NaN', '/nonexistent/deep/route']) {
      await openGame(page, { path: badPath });
      await expect(page.getByTestId('screen-title')).toBeVisible();
    }

    await launchLevel(page, 'hustle_hash_1');
    const snap = await getSnapshot(page);
    expect(Number.isFinite(snap.seed)).toBe(true);
    expect(snap.status).toBe('active');

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });

  test('T2-22 Zero counter-service / pickup-counter UI, zero flynn/ariel & zero F2P paywalls', async ({ page }) => {
    test.setTimeout(45_000);
    const telemetry = attachTelemetry(page);
    await seedProfile(page, ALL_VENUES_PATCH, { seed: 2022 });

    // Check How To Play copy for forbidden counter-service or F2P paywall language
    await page.getByTestId('btn-how-to-play').click();
    const helpCopy = (await page.getByTestId('modal-how-to-play').textContent()) ?? '';
    expect(helpCopy).not.toMatch(/to-?go counter|pickup counter|dinero|stamina|energy bolt|flynn|ariel/i);
    await page.getByTestId('btn-close-how-to-play').click();

    // Spot-check all 3 venues live
    for (const levelId of ['hustle_hash_1', 'lagoon_luau_1', 'moonbase_malt_1'] as const) {
      await launchLevel(page, levelId, { speed15x: true });
      const snap = await waitForSnapshot(
        page,
        (s) => s.waitingParties.some((p) => isReadyInLine(p)),
        10_000,
      );
      const bounds = await getBounds(page);

      // Every interactive bound must belong strictly to the 15 table-service kinds
      for (const b of bounds) {
        expect(VALID_BOUND_KINDS).toContain(b.kind);
        expect(b.id.toLowerCase()).not.toMatch(/pickup_counter|togo_counter|counter_seat/);
      }

      // Zero flynn / ariel archetypes anywhere in waiting or seated parties
      for (const p of [...snap.waitingParties, ...snap.escapingParties]) {
        expect(p.archetype as string).not.toBe('flynn');
        expect(p.archetype as string).not.toBe('ariel');
      }
      for (const t of snap.tables) {
        expect((t.partyArchetype ?? '') as string).not.toBe('flynn');
        expect((t.partyArchetype ?? '') as string).not.toBe('ariel');
      }

      const stageText = (await page.getByTestId('screen-gameplay').textContent()) ?? '';
      expect(stageText).not.toMatch(/to-?go counter|pickup counter|dinero|stamina/i);

      await page.getByTestId('btn-pause').click();
      await page.getByTestId('btn-quit-to-map').click();
      await expect(page.getByTestId('screen-venue-map')).toBeVisible();
    }

    assertZeroRuntimeErrors(telemetry);
    assertZeroExternalAudioRequests(telemetry);
  });
});
