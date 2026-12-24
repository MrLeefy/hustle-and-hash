import { describe, expect, it } from 'vitest';
import {
  BASE_ACTION_POINTS,
  COOKING_PATIENCE_DECAY_MULT,
  CUSTOMER_ARCHETYPES,
  DEFAULT_VENUE_DECOR,
  DEFAULT_VENUE_UPGRADES,
  FLAMING_EYES_HEART_THRESHOLD,
  FLASH_HEART_THRESHOLD,
  HEART_TIP_POINTS_PER_HEART,
  MOPSY_CURED_HEARTS,
  GUS_CHAT_DURATION_SEC,
  DAHLIA_START_HEARTS,
  MAX_QUEUE_SLOTS,
  PATIENT_PEOPLE_DECAY_MULT,
  JINX_ESCAPE_DURATION_SEC,
  TABLE_SIZE_MISMATCH_DECAY_MULT,
  TABLE_SIZE_MISMATCH_HEART_PENALTY,
  BARON_CRUMB_WRECK_DURATION_SEC,
  VENUE_LAYOUTS,
} from '../../src/data';
import type { CustomerArchetypeId, CustomerParty, GameState, SeatColor, VenueId } from '../../src/types';
import {
  applyPartyHeartDelta,
  computeLineDecayRate,
  computeSeatedDecayRate,
  consumeEvents,
  createInitialState,
  dispatchAction,
  evaluateSeatingPreview,
  insertPartyIntoWaitingQueue,
  interactWithTable,
  stepSimulation,
  triggerAngryWalkout,
  triggerBaronCrumbTableWreck,
} from '../../src/engine';

function makeState(
  levelId: string,
  opts?: {
    upgrades?: Partial<typeof DEFAULT_VENUE_UPGRADES>;
    activeBoosts?: ('fast_waitress' | 'carry_four' | 'order_slingshot' | 'patient_people')[];
    equippedHat?:
      | 'none'
      | 'diner_visor'
      | 'red_bandanna'
      | 'sailor_cap'
      | 'astro_helmet'
      | 'coffee_beanie'
      | 'golden_crown';
    seed?: number;
  },
): GameState {
  const venueId: VenueId = levelId.includes('lagoon_luau')
    ? 'lagoon_luau'
    : levelId.includes('moonbase_malt')
      ? 'moonbase_malt'
      : 'hustle_hash';
  return createInitialState({
    levelId,
    seed: opts?.seed ?? 303,
    upgrades: { ...DEFAULT_VENUE_UPGRADES, ...opts?.upgrades },
    decor: { ...DEFAULT_VENUE_DECOR[venueId] },
    activeBoosts: opts?.activeBoosts ?? [],
    equippedHat: opts?.equippedHat ?? 'none',
  });
}

function injectWaitingParty(
  state: GameState,
  archetype: CustomerArchetypeId,
  colors: SeatColor[],
  requestsSnack = false,
): CustomerParty {
  const arch = CUSTOMER_ARCHETYPES[archetype];
  const id = `party_${state.nextEntitySeq++}`;
  const slotPos = VENUE_LAYOUTS[state.venueId].stations.queueSlots[0];
  const party: CustomerParty = {
    id,
    archetype,
    isVip: arch.isVip,
    size: colors.length,
    seatColors: [...colors],
    hearts: arch.initialHearts,
    maxHearts: arch.baseHearts,
    blueHearts: arch.startsBlueHearts,
    moodTier: arch.startsBlueHearts ? 'annoyed' : 'ecstatic',
    state: arch.startsBlueHearts ? 'WAITING_BLUE_HEARTS' : 'WAITING_IN_LINE',
    stateTimer: 0,
    stateDuration: 0,
    assignedTableId: null,
    queueSlot: 0,
    pos: { x: slotPos.x, y: slotPos.y },
    targetPos: { x: slotPos.x, y: slotPos.y },
    facing: 'right',
    coursesRemaining: arch.defaultCourses,
    orderedDishId: null,
    snackRequested: requestsSnack,
    snackRequestedDishId: requestsSnack ? 'ds_key_lime_tart' : null,
    snackServed: false,
    chatTimer: 0,
    isFlashing: !arch.startsBlueHearts && arch.initialHearts <= FLASH_HEART_THRESHOLD,
    hasFlamingEyes: !arch.startsBlueHearts && arch.initialHearts <= FLAMING_EYES_HEART_THRESHOLD,
    escapeProgress: 0,
    eatProgress: 0,
    readProgress: 0,
    tableSizePenaltyActive: false,
    jukeboxAnnoyedTimer: 0,
    sootheSparkleTimer: 0,
    transformedFrom: null,
    colorMatchedOnSeat: false,
    spawnedAtSec: state.elapsedSec,
  };
  state.parties.push(party);
  insertPartyIntoWaitingQueue(state, party);
  party.pos = { ...party.targetPos };
  return party;
}

describe('src/engine/customers — 13-State FSM, 3-Heart Gauge, Color Match, 20 Customers & 3 VIPs', () => {
  it('walks a guest through the full standard table-side PartyState lifecycle', () => {
    let s = makeState('hustle_hash_1');
    // Spawn wave 1 at delaySec = 2
    s = stepSimulation(s, 2.05);
    const pId = s.parties[0].id;
    expect(s.parties[0].state).toBe('ARRIVING');

    // Reaches queue slot -> WAITING_IN_LINE
    s = stepSimulation(s, 1.5);
    expect(s.parties.find((p) => p.id === pId)?.state).toBe('WAITING_IN_LINE');

    // Seat at table_1 -> WALKING_TO_TABLE
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: pId, tableId: 'table_1' });
    expect(s.parties.find((p) => p.id === pId)?.state).toBe('WALKING_TO_TABLE');

    // Arrives at table -> READING_MENU
    s = stepSimulation(s, 2.0);
    expect(s.parties.find((p) => p.id === pId)?.state).toBe('READING_MENU');

    // Finishes reading (3.5s for Poppy) -> READY_TO_ORDER
    s = stepSimulation(s, 4.0);
    expect(s.parties.find((p) => p.id === pId)?.state).toBe('READY_TO_ORDER');

    // Take order -> WAITING_FOR_FOOD
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = dispatchAction(s, { type: 'TAP_ORDER_WHEEL' });
    s = stepSimulation(s, 3.0);
    expect(s.parties.find((p) => p.id === pId)?.state).toBe('WAITING_FOR_FOOD');

    // Wait for Chef Bram to plate dish -> pick up & deliver -> EATING
    expect(s.kitchen.stoveSlots[0].status).toBe('cooking');
    s = stepSimulation(s, s.kitchen.stoveSlots[0].cookDuration);
    expect(s.kitchen.passSlots[0].dishId).not.toBeNull();
    s = dispatchAction(s, { type: 'TAP_PASS_SLOT', slotIndex: 0 });
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = stepSimulation(s, 4.0);
    expect(s.parties.find((p) => p.id === pId)?.state).toBe('EATING');

    // Finish eating (6.0s for Poppy) -> READY_FOR_CHECK
    s = stepSimulation(s, 6.5);
    expect(s.parties.find((p) => p.id === pId)?.state).toBe('READY_FOR_CHECK');

    // Collect check -> PAID_LEAVING -> leaves diner
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = stepSimulation(s, 0.5);
    expect(s.parties.find((p) => p.id === pId)?.state).toBe('PAID_LEAVING');
    expect(s.tables[0].cleanState).toBe('dirty');
    s = stepSimulation(s, 4.0);
    expect(s.parties.find((p) => p.id === pId)).toBeUndefined();
  });

  it('doubles natural patience in line and at a booth for all 23 guests, including VIPs', () => {
    const state = makeState('hustle_hash_1');
    const base = injectWaitingParty(state, 'poppy', ['red', 'red']);
    for (const guest of Object.values(CUSTOMER_ARCHETYPES)) {
      const party = { ...base, archetype: guest.id };
      expect(computeLineDecayRate(state, party)).toBe(guest.lineDecayPerSec / 2);
      party.state = 'READY_TO_ORDER';
      expect(computeSeatedDecayRate(state, party)).toBe(guest.seatedDecayPerSec / 2);
      party.state = 'WAITING_FOR_FOOD';
      expect(computeSeatedDecayRate(state, party)).toBe(
        guest.id === 'nova' ? 0 : guest.seatedDecayPerSec * .5 * COOKING_PATIENCE_DECAY_MULT,
      );
    }
    const after = stepSimulation(state, 10);
    expect(after.elapsedSec).toBeCloseTo(10, 6);
    expect(after.parties.find(p => p.id === base.id)?.hearts).toBeCloseTo(3 - .275, 6);
  });

  it('triggers flashing (<=1.0), flaming eyes (<=0.35), edge-triggered PARTY_CRITICAL, decay multipliers, and 5-walkout instant loss', () => {
    // Verify decay multiplier math
    const sMult = makeState('hustle_hash_1', {
      upgrades: { plush_booths: 3 }, // 0.7x seated
      activeBoosts: ['patient_people'], // 0.65x
      equippedHat: 'sailor_cap', // -10%
    });
    const poppy = injectWaitingParty(sMult, 'poppy', ['red', 'red']);
    expect(computeLineDecayRate(sMult, poppy)).toBeCloseTo(
      CUSTOMER_ARCHETYPES.poppy.lineDecayPerSec * 0.5 * PATIENT_PEOPLE_DECAY_MULT * 0.9,
      6,
    );
    poppy.state = 'WAITING_FOR_FOOD';
    poppy.tableSizePenaltyActive = true;
    expect(computeSeatedDecayRate(sMult, poppy)).toBeCloseTo(
      CUSTOMER_ARCHETYPES.poppy.seatedDecayPerSec * 0.5 *
        COOKING_PATIENCE_DECAY_MULT *
        0.7 *
        PATIENT_PEOPLE_DECAY_MULT *
        0.9 *
        TABLE_SIZE_MISMATCH_DECAY_MULT,
      6,
    );

    // Edge-triggered PARTY_CRITICAL without spam
    const sCrit = makeState('hustle_hash_1');
    const p = injectWaitingParty(sCrit, 'tilly', ['red', 'red']);
    applyPartyHeartDelta(sCrit, p, -2.1); // 3.0 -> 0.9 (flashing!)
    expect(p.isFlashing).toBe(true);
    expect(p.hasFlamingEyes).toBe(false);
    expect(p.moodTier).toBe('critical');
    applyPartyHeartDelta(sCrit, p, -0.1); // 0.9 -> 0.8 (already flashing — NO duplicate event!)
    applyPartyHeartDelta(sCrit, p, -0.5); // 0.8 -> 0.3 (flaming eyes!)
    expect(p.hasFlamingEyes).toBe(true);
    expect(p.moodTier).toBe('flaming');

    const critEvents = consumeEvents(sCrit).events.filter((e) => e.type === 'PARTY_CRITICAL');
    expect(critEvents).toHaveLength(2);
    expect(critEvents[0].type === 'PARTY_CRITICAL' && critEvents[0].flamingEyes).toBe(false);
    expect(critEvents[1].type === 'PARTY_CRITICAL' && critEvents[1].flamingEyes).toBe(true);

    // 5th walkout immediately fails shift with too_many_walkouts
    const sFail = makeState('hustle_hash_1');
    for (let i = 0; i < 5; i++) {
      const wp = injectWaitingParty(sFail, 'tilly', ['red', 'red']);
      applyPartyHeartDelta(sFail, wp, -5.0);
    }
    expect(sFail.walkouts).toBe(5);
    expect(sFail.status).toBe('lost');
    expect(sFail.result?.failReason).toBe('too_many_walkouts');
  });

  it('pays the displayed opening bonus once, then builds a real booth streak', () => {
    let s = makeState('hustle_hash_1');
    const seat = s.tables.find(t => t.capacity === 2 && t.tableColors[0] === 'red')!;
    expect(seat.colorStreak).toBe(0);
    expect(s.colorChain.totalColorMatches).toBe(0);
    for (const streak of [1, 2]) {
      const party = injectWaitingParty(s, 'poppy', ['red', 'red']);
      const before = s.breakdown.colorBonusPoints;
      const preview = evaluateSeatingPreview(s, party.id, seat.id);
      expect(preview).toMatchObject({ matchedSeats: 2, colorBonus: 200 * streak });
      s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: party.id, tableId: seat.id });
      expect(s.breakdown.colorBonusPoints - before).toBe(preview.colorBonus);
      expect(s.colorChain.totalColorMatches).toBe(streak);
      const booth = s.tables.find(t => t.id === seat.id)!;
      expect(booth.colorStreak).toBe(streak);
      booth.occupiedByPartyId = null;
    }
  });

  it('offers the first Endless party a matching seat', () => {
    for (const name of ['hustle_hash', 'lagoon_luau', 'moonbase_malt']) {
      const s = stepSimulation(makeState('endless_' + name), 6);
      const p = s.parties[0];
      expect(s.tables.some(t => evaluateSeatingPreview(s, p.id, t.id).matchedSeats > 0)).toBe(true);
    }
  });

  it('enforces seating rejections and computes exact Color Match streaks, mixed-color partial matches, and repaints', () => {
    let s = makeState('hustle_hash_1');
    const p4 = injectWaitingParty(s, 'poppy', ['red', 'red', 'red', 'red']);

    // Too small (4 at 2-top table_1)
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: p4.id, tableId: 'table_1' });
    expect(
      consumeEvents(s).events.some(
        (e) => e.type === 'ACTION_REJECTED' && e.reason === 'table_too_small',
      ),
    ).toBe(true);
    expect(s.waitingQueueIds).toContain(p4.id);

    // Dirty rejection
    s = consumeEvents(s).state;
    s.tables[2].cleanState = 'dirty';
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: p4.id, tableId: 'table_3' });
    expect(
      consumeEvents(s).events.some(
        (e) => e.type === 'ACTION_REJECTED' && e.reason === 'table_dirty',
      ),
    ).toBe(true);

    // Clean & seat p4 -> first paint sets colorStreak = 1, 0 bonus
    s = consumeEvents(s).state;
    s.tables[2].cleanState = 'clean';
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: p4.id, tableId: 'table_3' });
    expect(s.tables[2].tableColors).toEqual(['red', 'red', 'red', 'red']);
    expect(s.tables[2].colorStreak).toBe(1);
    expect(s.colorChain.totalColorMatches).toBe(0);

    // Occupied rejection
    const p2 = injectWaitingParty(s, 'poppy', ['red', 'blue']);
    s = consumeEvents(s).state;
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: p2.id, tableId: 'table_3' });
    expect(
      consumeEvents(s).events.some(
        (e) => e.type === 'ACTION_REJECTED' && e.reason === 'table_occupied',
      ),
    ).toBe(true);

    // Free table_3, seat mixed-color party ['red', 'blue'] onto ['red','red','red','red'] -> 1 matched seat!
    s = consumeEvents(s).state;
    s.tables[2].occupiedByPartyId = null;
    s.parties.find((p) => p.id === p2.id)!.hearts = 1.5;
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: p2.id, tableId: 'table_3' });
    const seatedEv = consumeEvents(s).events.find((e) => e.type === 'PARTY_SEATED');
    expect(seatedEv?.type).toBe('PARTY_SEATED');
    if (seatedEv?.type === 'PARTY_SEATED') {
      expect(seatedEv.matchedSeats).toBe(1);
      expect(seatedEv.colorStreak).toBe(2);
      expect(seatedEv.colorBonus).toBe(200); // 100 * 1 * 2
    }
    expect(s.colorChain.totalColorMatches).toBe(1);
    expect(s.parties.find((p) => p.id === p2.id)?.hearts).toBeCloseTo(2.5, 5); // +1.0 color relief
    expect(s.tables[2].tableColors).toEqual(['red', 'blue', 'red', 'red']);

    // Consecutive matches cap at streak 5, then mismatch repaints & resets streak to 1
    for (let expectedStreak = 3; expectedStreak <= 5; expectedStreak++) {
      s.tables[2].occupiedByPartyId = null;
      const pm = injectWaitingParty(s, 'poppy', ['red', 'blue']);
      s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: pm.id, tableId: 'table_3' });
      expect(s.tables[2].colorStreak).toBe(expectedStreak);
    }
    s.tables[2].occupiedByPartyId = null;
    const pCap = injectWaitingParty(s, 'poppy', ['red', 'blue']);
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: pCap.id, tableId: 'table_3' });
    expect(s.tables[2].colorStreak).toBe(5); // capped!

    // Mismatch repaint clears unseated residual seats & resets streak to 1
    s.tables[2].occupiedByPartyId = null;
    const pMiss = injectWaitingParty(s, 'poppy', ['green', 'green']);
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: pMiss.id, tableId: 'table_3' });
    expect(s.tables[2].colorStreak).toBe(1);
    expect(s.tables[2].tableColors).toEqual(['green', 'green', null, null]);
  });

  it('implements Fizz Malone (skips menu, rejects menus, 3 coffee rounds), Jinx (escape + instant catch vs escape walkout), and Mopsy (blue hearts + menu cure)', () => {
    // 1. Fizz Malone
    let s = makeState('hustle_hash_3', { upgrades: { coffee_machine: 2 } });
    const fizz = injectWaitingParty(s, 'fizz', ['green', 'green']);
    s.waitress.hands = [{ kind: 'MENU' }];
    s = dispatchAction(s, { type: 'TAP_WAITING_PARTY', partyId: fizz.id });
    expect(
      consumeEvents(s).events.some(
        (e) => e.type === 'ACTION_REJECTED' && e.reason === 'fizz_rejects_menu',
      ),
    ).toBe(true);
    expect(s.waitress.hands).toEqual([{ kind: 'MENU' }]); // NOT consumed!

    s = consumeEvents(s).state;
    s.waitress.hands = [];
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: fizz.id, tableId: 'table_1' });
    s = stepSimulation(s, 2.5);
    // Skipped READING_MENU straight to READY_TO_ORDER!
    expect(s.parties.find((p) => p.id === fizz.id)?.state).toBe('READY_TO_ORDER');

    for (let remaining = 2; remaining >= 0; remaining--) {
      s = dispatchAction(s, { type: 'TAP_COFFEE_STATION' });
      s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
      s = stepSimulation(s, 4.0);
      expect(s.parties.find(p => p.id === fizz.id)).toMatchObject({ state: 'EATING', coursesRemaining: remaining });
      s = stepSimulation(s, 3.5);
      expect(s.parties.find(p => p.id === fizz.id)?.state).toBe(remaining ? 'READY_TO_ORDER' : 'READY_FOR_CHECK');
    }

    // 2. Jinx dine-and-dash (catch vs escape)
    let sSkip = makeState('hustle_hash_4');
    const jinx = injectWaitingParty(sSkip, 'jinx', ['blue', 'blue']);
    sSkip = dispatchAction(sSkip, { type: 'SEAT_PARTY', partyId: jinx.id, tableId: 'table_1' });
    sSkip = stepSimulation(sSkip, 1.8);
    // Put Jinx at end of EATING
    const jinxLive = sSkip.parties.find((p) => p.id === jinx.id)!;
    jinxLive.state = 'EATING';
    jinxLive.stateTimer = 5.4;
    jinxLive.stateDuration = 5.5;
    jinxLive.coursesRemaining = 0;

    sSkip = stepSimulation(sSkip, 0.2);
    expect(sSkip.parties.find((p) => p.id === jinx.id)?.state).toBe('JINX_ESCAPING');
    expect(sSkip.tables[0].cleanState).toBe('dirty');

    // Branch A: non-disruptive instant catch preserves Dizzy's queue & chain!
    let sCatch = dispatchAction(sSkip, { type: 'TAP_COFFEE_STATION' });
    sCatch.actionChain = {
      lastAction: 'DELIVER_FOOD',
      streak: 3,
      maxStreakAchieved: 3,
      totalChainBonusPoints: 300,
    };
    const prevTask = sCatch.waitress.currentTask?.id;
    sCatch = consumeEvents(sCatch).state;
    sCatch = dispatchAction(sCatch, { type: 'TAP_JINX_ESCAPING', partyId: jinx.id });
    expect(consumeEvents(sCatch).events.some((e) => e.type === 'JINX_CAUGHT')).toBe(true);
    expect(sCatch.parties.find((p) => p.id === jinx.id)?.state).toBe('PAID_LEAVING');
    expect(sCatch.waitress.currentTask?.id).toBe(prevTask);
    expect(sCatch.actionChain.streak).toBe(3);

    // Branch B: letting 4.0s elapse -> WALKOUT_JINX (-150 penalty, walkouts++)
    let sEsc = consumeEvents(sSkip).state;
    sEsc = stepSimulation(sEsc, JINX_ESCAPE_DURATION_SEC + 0.1);
    const escEv = consumeEvents(sEsc).events.find((e) => e.type === 'PARTY_WALKOUT');
    expect(escEv?.type === 'PARTY_WALKOUT' && escEv.reason).toBe('jinx_escaped');
    expect(escEv?.type === 'PARTY_WALKOUT' && escEv.penalty).toBe(-150);
    expect(sEsc.walkouts).toBe(1);

    // 3. Mopsy blue hearts -> blocked seating -> Menu cures!
    let sHen = makeState('lagoon_luau_2');
    const mopsy = injectWaitingParty(sHen, 'mopsy', ['purple', 'purple']);
    expect(mopsy.state).toBe('WAITING_BLUE_HEARTS');
    expect(mopsy.blueHearts).toBe(true);

    sHen = dispatchAction(sHen, { type: 'SEAT_PARTY', partyId: mopsy.id, tableId: 'table_1' });
    expect(
      consumeEvents(sHen).events.some(
        (e) => e.type === 'ACTION_REJECTED' && e.reason === 'mopsy_needs_menu',
      ),
    ).toBe(true);

    sHen = consumeEvents(sHen).state;
    sHen = dispatchAction(sHen, { type: 'TAP_PODIUM' });
    sHen = dispatchAction(sHen, { type: 'TAP_WAITING_PARTY', partyId: mopsy.id });
    sHen = stepSimulation(sHen, 4.0);
    const curedEv = consumeEvents(sHen).events.find((e) => e.type === 'SOOTHE_MENU');
    expect(curedEv?.type === 'SOOTHE_MENU' && curedEv.curedMopsy).toBe(true);
    const mopsyAfter = sHen.parties.find((p) => p.id === mopsy.id)!;
    expect(mopsyAfter.blueHearts).toBe(false);
    expect(mopsyAfter.state).toBe('WAITING_IN_LINE');
    expect(mopsyAfter.hearts).toBeGreaterThanOrEqual(MOPSY_CURED_HEARTS);

    // Now seating succeeds!
    sHen = dispatchAction(sHen, { type: 'SEAT_PARTY', partyId: mopsy.id, tableId: 'table_1' });
    expect(sHen.parties.find((p) => p.id === mopsy.id)?.state).toBe('WALKING_TO_TABLE');
  });

  it('ends a conversation if Gus leaves and never starts one on payment', () => {
    let s = makeState('moonbase_malt_1');
    const id = injectWaitingParty(s, 'gus', ['green', 'green']).id;
    s = stepSimulation(dispatchAction(s, { type: 'SEAT_PARTY', partyId: id, tableId: 'table_1' }), 8.5);
    const guest = s.parties.find(p => p.id === id)!;
    s.waitress.pos = { ...s.tables[0].servicePos };
    const takingOrder = stepSimulation(dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' }), .05);
    const waiting = dispatchAction(takingOrder, { type: 'TAP_COFFEE_STATION' });
    const leaving = waiting.parties.find(p => p.id === id)!;
    expect(leaving.chatTimer).toBeGreaterThan(1);
    triggerAngryWalkout(waiting, leaving);
    expect(leaving.chatTimer).toBe(0);
    expect(waiting.waitress.taskTimer).toBe(0);
    expect(stepSimulation(waiting, .05).waitress.currentTask?.targetId).toBe('coffee');

    guest.state = 'READY_FOR_CHECK';
    expect(interactWithTable(s, 'table_1', true)).toBe(true);
    expect(guest.state).toBe('PAID_LEAVING');
    expect(guest.chatTimer).toBe(0);
    expect(s.waitress.taskTimer).toBeLessThanOrEqual(.25);
  });

  it('implements Dahlia, Marlowe, Gus Jabber (+ Patient People chat jinx), Otto, Nook, and all 3 VIPs', () => {
    // 1. Dahlia starts at 1.5 hearts and gets +1.5 soothe
    const sMad = makeState('lagoon_luau_3');
    const dahlia = injectWaitingParty(sMad, 'dahlia', ['yellow', 'yellow']);
    expect(dahlia.hearts).toBe(DAHLIA_START_HEARTS);
    expect(CUSTOMER_ARCHETYPES.dahlia.menuSootheBonus).toBe(1.5);
    expect(CUSTOMER_ARCHETYPES.dahlia.fullHeartTipBonus).toBe(150);

    // 2. Gus lets newcomers cut ahead & holds Dizzy chatting 1.5s (skipped with patient_people!)
    let sGus = makeState('moonbase_malt_1');
    const gus = injectWaitingParty(sGus, 'gus', ['green', 'green']);
    const poppy = injectWaitingParty(sGus, 'poppy', ['red', 'red']);
    expect(sGus.waitingQueueIds[0]).toBe(poppy.id);
    expect(sGus.waitingQueueIds[1]).toBe(gus.id);

    sGus = dispatchAction(sGus, { type: 'SEAT_PARTY', partyId: gus.id, tableId: 'table_1' });
    sGus = stepSimulation(sGus, 8.5); // Gus READY_TO_ORDER
    sGus = dispatchAction(sGus, { type: 'TAP_TABLE', tableId: 'table_1' });
    // Step until Dizzy arrives & takes order
    for (let i = 0; i < 60 && sGus.parties.find((p) => p.id === gus.id)?.state === 'READY_TO_ORDER'; i++) {
      sGus = stepSimulation(sGus, 0.05);
    }
    expect(sGus.waitress.taskTimer).toBeGreaterThanOrEqual(GUS_CHAT_DURATION_SEC - 0.1);
    // Even one tap during the conversation is enough. It must neither
    // interrupt the exchange nor disappear when control returns.
    const floor = dispatchAction(sGus, { type: 'TAP_FLOOR', pos: { x: 659, y: 515 } });
    expect(stepSimulation(floor, .5).waitress.pos).toEqual(sGus.waitress.pos);
    expect(stepSimulation(floor, 5).waitress.pos).toEqual({ x: 659, y: 515 });

    // With patient_people boost: Gus chat delay is bypassed!
    let sGusFast = makeState('moonbase_malt_1', { activeBoosts: ['patient_people'] });
    const gus2 = injectWaitingParty(sGusFast, 'gus', ['green', 'green']);
    sGusFast = dispatchAction(sGusFast, {
      type: 'SEAT_PARTY',
      partyId: gus2.id,
      tableId: 'table_1',
    });
    sGusFast = stepSimulation(sGusFast, 8.5);
    sGusFast = dispatchAction(sGusFast, { type: 'TAP_TABLE', tableId: 'table_1' });
    for (let i = 0; i < 60 && sGusFast.parties.find((p) => p.id === gus2.id)?.state === 'READY_TO_ORDER'; i++) {
      sGusFast = stepSimulation(sGusFast, 0.05);
    }
    expect(sGusFast.waitress.taskTimer).toBeLessThan(0.5);

    // 3. Otto dislikes 2-top, loves 4/6-top; Nook dislikes 6-top, loves 2/4-top
    let sPref = makeState('moonbase_malt_2');
    const ottoBad = injectWaitingParty(sPref, 'otto', ['blue', 'blue']);
    const ottoGood = injectWaitingParty(sPref, 'otto', ['blue', 'blue']);
    const nookBad = injectWaitingParty(sPref, 'nook', ['green', 'green']);
    const nookGood = injectWaitingParty(sPref, 'nook', ['green', 'green']);

    sPref = dispatchAction(sPref, { type: 'SEAT_PARTY', partyId: ottoBad.id, tableId: 'table_1' }); // 2-top
    sPref = dispatchAction(sPref, { type: 'SEAT_PARTY', partyId: ottoGood.id, tableId: 'table_2' }); // 4-top
    sPref = dispatchAction(sPref, { type: 'SEAT_PARTY', partyId: nookBad.id, tableId: 'table_4' }); // 6-top
    sPref = dispatchAction(sPref, { type: 'SEAT_PARTY', partyId: nookGood.id, tableId: 'table_3' }); // 2-top

    expect(sPref.parties.find((p) => p.id === ottoBad.id)?.tableSizePenaltyActive).toBe(true);
    expect(sPref.parties.find((p) => p.id === ottoBad.id)?.hearts).toBe(
      3.0 - TABLE_SIZE_MISMATCH_HEART_PENALTY,
    );
    expect(sPref.parties.find((p) => p.id === ottoGood.id)?.tableSizePenaltyActive).toBe(false);
    expect(sPref.parties.find((p) => p.id === nookBad.id)?.tableSizePenaltyActive).toBe(true);
    expect(sPref.parties.find((p) => p.id === nookBad.id)?.hearts).toBe(
      3.0 - TABLE_SIZE_MISMATCH_HEART_PENALTY,
    );
    expect(sPref.parties.find((p) => p.id === nookGood.id)?.tableSizePenaltyActive).toBe(false);

    // 4. VIP Marguerite orders 2 consecutive cooked courses
    let sGor = makeState('hustle_hash_5', { activeBoosts: ['order_slingshot'] });
    const marguerite = injectWaitingParty(sGor, 'vip_marguerite', ['yellow', 'yellow']);
    expect(marguerite.coursesRemaining).toBe(2);
    sGor = dispatchAction(sGor, { type: 'SEAT_PARTY', partyId: marguerite.id, tableId: 'table_1' });
    sGor = stepSimulation(sGor, 5.5); // READY_TO_ORDER course 1
    sGor = dispatchAction(sGor, { type: 'TAP_TABLE', tableId: 'table_1' });
    sGor = dispatchAction(sGor, { type: 'TAP_ORDER_WHEEL' });
    sGor = stepSimulation(sGor, 28.0); // slingshot serves course 1 -> finishes eating -> READY_TO_ORDER course 2!
    expect(sGor.parties.find((p) => p.id === marguerite.id)?.state).toBe('READY_TO_ORDER');
    expect(sGor.parties.find((p) => p.id === marguerite.id)?.coursesRemaining).toBe(1);

    sGor = dispatchAction(sGor, { type: 'TAP_TABLE', tableId: 'table_1' });
    sGor = dispatchAction(sGor, { type: 'TAP_ORDER_WHEEL' });
    sGor = stepSimulation(sGor, 28.0); // course 2 served & eaten -> READY_FOR_CHECK!
    expect(sGor.parties.find((p) => p.id === marguerite.id)?.state).toBe('READY_FOR_CHECK');
    expect(sGor.parties.find((p) => p.id === marguerite.id)?.coursesRemaining).toBe(0);

    // 5. VIP Baron Von Crumb wrecks booth at <= 0.5 hearts while still allowing Dizzy to serve him
    let sVan = makeState('moonbase_malt_5');
    const van = injectWaitingParty(sVan, 'vip_baron_crumb', ['purple', 'purple']);
    sVan = dispatchAction(sVan, { type: 'SEAT_PARTY', partyId: van.id, tableId: 'table_1' });
    sVan = stepSimulation(sVan, 5.0);
    const vanLive = sVan.parties.find((p) => p.id === van.id)!;
    applyPartyHeartDelta(sVan, vanLive, -2.6); // 3.0 -> 0.4 <= 0.5!
    expect(sVan.tables[0].wreckedTimer).toBe(BARON_CRUMB_WRECK_DURATION_SEC);
    expect(consumeEvents(sVan).events.some((e) => e.type === 'TABLE_WRECKED')).toBe(true);

    // Dizzy can STILL take Baron Von Crumb's order while he occupies his wrecked booth!
    sVan = consumeEvents(sVan).state;
    sVan = dispatchAction(sVan, { type: 'TAP_TABLE', tableId: 'table_1' });
    sVan = stepSimulation(sVan, 2.5);
    expect(sVan.parties.find((p) => p.id === van.id)?.state).toBe('WAITING_FOR_FOOD');
  });

  it('respects 5-slot waiting-line backpressure without dropping waves', () => {
    let s = makeState('hustle_hash_2');
    // Step 60s without seating anyone — queue caps cleanly at MAX_QUEUE_SLOTS (5)
    s = stepSimulation(s, 60.0);
    expect(s.waitingQueueIds.length).toBeLessThanOrEqual(MAX_QUEUE_SLOTS);
    expect(s.parties.filter((p) => p.queueSlot !== null).length).toBeLessThanOrEqual(
      MAX_QUEUE_SLOTS,
    );
  });

  it('fires exact-duration float64 customer timer boundaries cleanly (bulk and 0.05s incremental)', () => {
    // 1. Career Wave 1 delaySec = 2.0s (bulk AND 40 x 0.05s)
    const sWaveBulk = stepSimulation(makeState('hustle_hash_1'), 2.0);
    expect(sWaveBulk.partiesSpawned).toBe(1);

    let sWaveStep = makeState('hustle_hash_1');
    for (let i = 0; i < 40; i++) {
      sWaveStep = stepSimulation(sWaveStep, 0.05);
    }
    expect(sWaveStep.partiesSpawned).toBe(1);

    // 2. Jinx exact 4.0s JINX_ESCAPING -> WALKOUT_JINX (bulk AND 80 x 0.05s)
    const makeEscapingSkip = (): GameState => {
      const s = makeState('hustle_hash_4');
      s.nextWaveIndex = s.totalPlannedParties;
      s.nextSpillAtSec = 0;
      const jinx = injectWaitingParty(s, 'jinx', ['blue', 'blue']);
      s.waitingQueueIds = [];
      jinx.queueSlot = null;
      jinx.state = 'JINX_ESCAPING';
      jinx.stateTimer = 0;
      jinx.stateDuration = JINX_ESCAPE_DURATION_SEC; // 4.0s
      jinx.pos = { x: 485, y: 360 };
      jinx.targetPos = { ...VENUE_LAYOUTS.hustle_hash.stations.doorPos };
      return s;
    };

    const sSkipBulk = stepSimulation(makeEscapingSkip(), JINX_ESCAPE_DURATION_SEC);
    expect(sSkipBulk.walkouts).toBe(1);
    expect(sSkipBulk.parties[0]?.state).toBe('WALKOUT_JINX');

    let sSkipStep = makeEscapingSkip();
    for (let i = 0; i < 80; i++) {
      sSkipStep = stepSimulation(sSkipStep, 0.05);
    }
    expect(sSkipStep.walkouts).toBe(1);
    expect(sSkipStep.parties[0]?.state).toBe('WALKOUT_JINX');

    // 3. Exact READING_MENU (3.5s Poppy) and EATING (6.0s Poppy) boundaries
    const sRead = makeState('hustle_hash_1');
    sRead.nextWaveIndex = sRead.totalPlannedParties;
    const rParty = injectWaitingParty(sRead, 'poppy', ['red', 'red']);
    sRead.waitingQueueIds = [];
    rParty.queueSlot = null;
    rParty.assignedTableId = 'table_1';
    sRead.tables[0].occupiedByPartyId = rParty.id;
    rParty.state = 'READING_MENU';
    rParty.stateTimer = 0;
    rParty.stateDuration = CUSTOMER_ARCHETYPES.poppy.readDurationSec; // 3.5s
    const sReadBulk = stepSimulation(sRead, 3.5);
    expect(sReadBulk.parties[0].state).toBe('READY_TO_ORDER');

    let sReadStep = sRead;
    for (let i = 0; i < 70; i++) {
      sReadStep = stepSimulation(sReadStep, 0.05);
    }
    expect(sReadStep.parties[0].state).toBe('READY_TO_ORDER');

    const sEat = makeState('hustle_hash_1');
    sEat.nextWaveIndex = sEat.totalPlannedParties;
    const eParty = injectWaitingParty(sEat, 'poppy', ['red', 'red']);
    sEat.waitingQueueIds = [];
    eParty.queueSlot = null;
    eParty.assignedTableId = 'table_1';
    sEat.tables[0].occupiedByPartyId = eParty.id;
    eParty.state = 'EATING';
    eParty.stateTimer = 0;
    eParty.stateDuration = CUSTOMER_ARCHETYPES.poppy.eatDurationSec; // 6.0s
    eParty.coursesRemaining = 0;
    const sEatBulk = stepSimulation(sEat, 6.0);
    expect(sEatBulk.parties[0].state).toBe('READY_FOR_CHECK');

    let sEatStep = sEat;
    for (let i = 0; i < 120; i++) {
      sEatStep = stepSimulation(sEatStep, 0.05);
    }
    expect(sEatStep.parties[0].state).toBe('READY_FOR_CHECK');
  });

  it('emits PARTY_SEATED strictly before PARTY_WALKOUT and SHIFT_ENDED when low-heart Otto is seated at a disliked 2-top on walkout #5', () => {
    let s = makeState('moonbase_malt_2');
    s.walkouts = 4;
    s.breakdown.orderPoints = 1000;
    s.breakdown.totalScore = 1000;
    s.score = 1000;
    const otto = injectWaitingParty(s, 'otto', ['blue', 'blue']);
    otto.hearts = 0.8; // <= 1.0 penalty triggers immediate walkout #5 on neutral 2-top

    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: otto.id, tableId: 'table_1' });
    const eventTypes = consumeEvents(s).events.map((e) => e.type);

    expect(eventTypes).toEqual(['PARTY_SEATED', 'PARTY_WALKOUT', 'SHIFT_ENDED']);
    expect(s.walkouts).toBe(5);
    expect(s.status).toBe('lost');
    expect(s.result?.score).toBe(s.score);
    expect(s.result?.walkouts).toBe(5);
  });

  it('enforces table_wrecked rejections on SEAT_PARTY, TAP_TABLE, and Baron Von Crumb double-tap Check+Bus, recovering cleanly after 8s', () => {
    let s = makeState('moonbase_malt_5');
    s.nextWaveIndex = s.totalPlannedParties;
    s.nextSpillAtSec = 0;
    s.nextRocketAtSec = 0;

    // 1. SEAT_PARTY onto a wrecked booth emits ACTION_REJECTED('table_wrecked')
    const table1 = s.tables.find((t) => t.id === 'table_1')!;
    table1.wreckedTimer = BARON_CRUMB_WRECK_DURATION_SEC;
    const poppy = injectWaitingParty(s, 'poppy', ['red', 'red']);
    s = consumeEvents(s).state;
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: poppy.id, tableId: 'table_1' });
    const seatRej = consumeEvents(s).events.find((e) => e.type === 'ACTION_REJECTED');
    expect(seatRej?.type === 'ACTION_REJECTED' && seatRej.reason).toBe('table_wrecked');
    expect(s.tables.find((t) => t.id === 'table_1')!.occupiedByPartyId).toBeNull();

    // 2. Double-tap Check+Bus on VIP Baron Von Crumb while his booth is wrecked collects check,
    //    emits table_wrecked, and leaves booth dirty until repaired after 8s
    let sVan = makeState('moonbase_malt_5');
    sVan.nextWaveIndex = sVan.totalPlannedParties;
    sVan.nextSpillAtSec = 0;
    sVan.nextRocketAtSec = 0;
    const table2 = sVan.tables.find((t) => t.id === 'table_2')!;
    const table3 = sVan.tables.find((t) => t.id === 'table_3')!;
    const anchorGuest = injectWaitingParty(sVan, 'poppy', ['red', 'red']);
    sVan.waitingQueueIds = [];
    anchorGuest.queueSlot = null;
    anchorGuest.assignedTableId = table3.id;
    anchorGuest.pos = { ...table3.pos };
    anchorGuest.targetPos = { ...table3.pos };
    anchorGuest.state = 'EATING';
    anchorGuest.stateDuration = 60;
    table3.occupiedByPartyId = anchorGuest.id;

    const van = injectWaitingParty(sVan, 'vip_baron_crumb', ['purple', 'purple']);
    sVan.waitingQueueIds = [];
    van.queueSlot = null;
    van.assignedTableId = table2.id;
    van.pos = { ...table2.pos };
    van.targetPos = { ...table2.pos };
    van.state = 'READY_FOR_CHECK';
    van.hearts = 1.0;
    table2.occupiedByPartyId = van.id;
    triggerBaronCrumbTableWreck(sVan, van, table2);
    expect(table2.wreckedTimer).toBe(BARON_CRUMB_WRECK_DURATION_SEC);

    sVan.waitress.pos = { ...table2.servicePos };
    sVan = consumeEvents(sVan).state;
    sVan = dispatchAction(sVan, { type: 'TAP_TABLE', tableId: 'table_2', doubleTap: true });
    sVan = stepSimulation(sVan, 0.05);
    const vanEvs = consumeEvents(sVan).events;
    expect(vanEvs.some((e) => e.type === 'CHECK_COLLECTED')).toBe(true);
    expect(
      vanEvs.some((e) => e.type === 'ACTION_REJECTED' && e.reason === 'table_wrecked'),
    ).toBe(true);
    expect(sVan.tables.find((t) => t.id === 'table_2')!.occupiedByPartyId).toBeNull();
    expect(sVan.tables.find((t) => t.id === 'table_2')!.cleanState).toBe('dirty');

    // 3. Tapping unoccupied wrecked dirty booth rejects with table_wrecked, then buses cleanly after 8s repair
    sVan = consumeEvents(sVan).state;
    sVan = dispatchAction(sVan, { type: 'TAP_TABLE', tableId: 'table_2' });
    const dirtyRej = consumeEvents(sVan).events.find((e) => e.type === 'ACTION_REJECTED');
    expect(dirtyRej?.type === 'ACTION_REJECTED' && dirtyRej.reason).toBe('table_wrecked');

    sVan = stepSimulation(sVan, BARON_CRUMB_WRECK_DURATION_SEC);
    expect(sVan.tables.find((t) => t.id === 'table_2')!.wreckedTimer).toBe(0);
    sVan = consumeEvents(sVan).state;
    sVan = dispatchAction(sVan, { type: 'TAP_TABLE', tableId: 'table_2' });
    sVan = stepSimulation(sVan, 0.1);
    expect(sVan.tables.find((t) => t.id === 'table_2')!.cleanState).toBe('clean');
    expect(consumeEvents(sVan).events.some((e) => e.type === 'DISHES_CLEARED')).toBe(true);
  });

  it('Fizz Malone walkout leaves booth clean before Coffee #1 and dirty after Coffee #1, and Dahlia earns full +150 tip at 3.0 hearts', () => {
    // Before the first coffee the booth stays clean.
    let sBefore = makeState('hustle_hash_4');
    sBefore.nextWaveIndex = sBefore.totalPlannedParties;
    sBefore.nextSpillAtSec = 0;
    const fizzA = injectWaitingParty(sBefore, 'fizz', ['red', 'red']);
    sBefore = dispatchAction(sBefore, { type: 'SEAT_PARTY', partyId: fizzA.id, tableId: 'table_1' });
    sBefore = stepSimulation(sBefore, 2.0);
    const pA = sBefore.parties.find((p) => p.id === fizzA.id)!;
    expect(pA.state).toBe('READY_TO_ORDER');
    expect(pA.coursesRemaining).toBe(3);
    pA.hearts = 0.001;
    sBefore = stepSimulation(sBefore, 0.5);
    expect(sBefore.walkouts).toBe(1);
    expect(sBefore.tables.find((t) => t.id === 'table_1')!.cleanState).toBe('clean');

    // After the first coffee the booth needs bussing.
    let sAfter = makeState('hustle_hash_4');
    sAfter.nextWaveIndex = sAfter.totalPlannedParties;
    sAfter.nextSpillAtSec = 0;
    const fizzB = injectWaitingParty(sAfter, 'fizz', ['red', 'red']);
    sAfter = dispatchAction(sAfter, { type: 'SEAT_PARTY', partyId: fizzB.id, tableId: 'table_1' });
    sAfter = stepSimulation(sAfter, 2.0);
    sAfter.waitress.hands = [{ kind: 'COFFEE_CUP' }];
    sAfter.waitress.pos = { ...sAfter.tables.find((t) => t.id === 'table_1')!.servicePos };
    sAfter = dispatchAction(sAfter, { type: 'TAP_TABLE', tableId: 'table_1' });
    sAfter = stepSimulation(sAfter, 0.1);
    const pB = sAfter.parties.find((p) => p.id === fizzB.id)!;
    expect(pB.state).toBe('EATING');
    expect(pB.coursesRemaining).toBe(2);
    // Finish Coffee #1 -> READY_TO_ORDER for Coffee #2, then walkout
    sAfter = stepSimulation(sAfter, CUSTOMER_ARCHETYPES.fizz.eatDurationSec + 0.1);
    const pB2 = sAfter.parties.find((p) => p.id === fizzB.id)!;
    expect(pB2.state).toBe('READY_TO_ORDER');
    pB2.hearts = 0.001;
    sAfter = stepSimulation(sAfter, 0.5);
    expect(sAfter.walkouts).toBe(1);
    expect(sAfter.tables.find((t) => t.id === 'table_1')!.cleanState).toBe('dirty');

    // Subcase C: Dahlia end-to-end (starts 1.5 -> Podium menu -> seated Coffee soothe to 3.0 -> +150 full-heart tip bonus)
    let sMad = makeState('lagoon_luau_1');
    sMad.nextWaveIndex = sMad.totalPlannedParties;
    sMad.nextSpillAtSec = 0;
    const dahlia = injectWaitingParty(sMad, 'dahlia', ['yellow', 'yellow']);
    expect(dahlia.hearts).toBe(DAHLIA_START_HEARTS); // 1.5

    // Give Dahlia a Podium menu in line (+1.5 -> 3.0)
    sMad.waitress.hands = [{ kind: 'MENU' }];
    sMad.waitress.pos = { x: VENUE_LAYOUTS.lagoon_luau.stations.queueServiceX, y: dahlia.pos.y };
    sMad = dispatchAction(sMad, { type: 'TAP_WAITING_PARTY', partyId: dahlia.id });
    sMad = stepSimulation(sMad, 0.2);
    expect(sMad.parties.find((p) => p.id === dahlia.id)!.hearts).toBeGreaterThanOrEqual(2.9);

    // Seat Dahlia at table_1 -> take her order -> soothe with Coffee while WAITING_FOR_FOOD back to 3.0
    sMad = dispatchAction(sMad, { type: 'SEAT_PARTY', partyId: dahlia.id, tableId: 'table_1' });
    sMad = stepSimulation(sMad, 4.0);
    sMad.waitress.pos = { ...sMad.tables.find((t) => t.id === 'table_1')!.servicePos };
    sMad = dispatchAction(sMad, { type: 'TAP_TABLE', tableId: 'table_1' });
    sMad = stepSimulation(sMad, 0.35);
    const mWaiting = sMad.parties.find((p) => p.id === dahlia.id)!;
    expect(mWaiting.state).toBe('WAITING_FOR_FOOD');
    mWaiting.hearts = 2.0; // drop before coffee soothe
    sMad.waitress.hands = [{ kind: 'COFFEE_CUP' }];
    sMad = dispatchAction(sMad, { type: 'TAP_TABLE', tableId: 'table_1' });
    sMad = stepSimulation(sMad, 0.35);
    const mSoothed = sMad.parties.find((p) => p.id === dahlia.id)!;
    expect(mSoothed.hearts).toBeGreaterThanOrEqual(2.95);

    // Move Dahlia directly to READY_FOR_CHECK at 3.0 hearts and verify exact +150 fullHeartTipBonus
    mSoothed.state = 'READY_FOR_CHECK';
    mSoothed.hearts = 3.0;
    sMad.actionChain.lastAction = null;
    sMad.actionChain.streak = 0;
    sMad = consumeEvents(sMad).state;
    sMad = dispatchAction(sMad, { type: 'TAP_TABLE', tableId: 'table_1' });
    sMad = stepSimulation(sMad, 0.2);

    const checkEv = consumeEvents(sMad).events.find((e) => e.type === 'CHECK_COLLECTED');
    expect(checkEv?.type).toBe('CHECK_COLLECTED');
    const expectedHeartTip = Math.round(
      3.0 * HEART_TIP_POINTS_PER_HEART * CUSTOMER_ARCHETYPES.dahlia.tipMultiplier * dahlia.size,
    );
    const expectedPoints =
      BASE_ACTION_POINTS.PICK_UP_CHECK +
      expectedHeartTip +
      CUSTOMER_ARCHETYPES.dahlia.fullHeartTipBonus;
    expect(CUSTOMER_ARCHETYPES.dahlia.fullHeartTipBonus).toBe(150);
    if (checkEv?.type === 'CHECK_COLLECTED') {
      expect(checkEv.points).toBe(expectedPoints);
      expect(checkEv.points - (BASE_ACTION_POINTS.PICK_UP_CHECK + expectedHeartTip)).toBe(150);
    }
  });
});

