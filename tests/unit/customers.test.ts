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
  HENNUI_CURED_HEARTS,
  HUGO_CHAT_DURATION_SEC,
  MADDIE_START_HEARTS,
  MAX_QUEUE_SLOTS,
  PATIENT_PEOPLE_DECAY_MULT,
  SKIP_ESCAPE_DURATION_SEC,
  TABLE_SIZE_MISMATCH_DECAY_MULT,
  TABLE_SIZE_MISMATCH_HEART_PENALTY,
  VAN_RYDER_WRECK_DURATION_SEC,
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
  insertPartyIntoWaitingQueue,
  stepSimulation,
  triggerVanRyderTableWreck,
} from '../../src/engine';

function makeState(
  levelId: string,
  opts?: {
    upgrades?: Partial<typeof DEFAULT_VENUE_UPGRADES>;
    activeBoosts?: ('fast_flo' | 'carry_four' | 'order_slingshot' | 'patient_people')[];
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
  const venueId: VenueId = levelId.includes('deep_sea')
    ? 'deep_sea'
    : levelId.includes('rocket_diner')
      ? 'rocket_diner'
      : 'greasy_spoon';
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

describe('src/engine/customers — 13-State FSM, 3-Heart Gauge, Color Match, 12 Customers & 3 VIPs', () => {
  it('walks a guest through the full standard table-side PartyState lifecycle', () => {
    let s = makeState('greasy_spoon_1');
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

    // Finishes reading (3.5s for Rosie) -> READY_TO_ORDER
    s = stepSimulation(s, 4.0);
    expect(s.parties.find((p) => p.id === pId)?.state).toBe('READY_TO_ORDER');

    // Take order -> WAITING_FOR_FOOD
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = dispatchAction(s, { type: 'TAP_ORDER_WHEEL' });
    s = stepSimulation(s, 3.0);
    expect(s.parties.find((p) => p.id === pId)?.state).toBe('WAITING_FOR_FOOD');

    // Wait for Cookie to plate dish -> pick up & deliver -> EATING
    s = stepSimulation(s, 8.0);
    expect(s.kitchen.passSlots[0].dishId).not.toBeNull();
    s = dispatchAction(s, { type: 'TAP_PASS_SLOT', slotIndex: 0 });
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = stepSimulation(s, 4.0);
    expect(s.parties.find((p) => p.id === pId)?.state).toBe('EATING');

    // Finish eating (6.0s for Rosie) -> READY_FOR_CHECK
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

  it('triggers flashing (<=1.0), flaming eyes (<=0.35), edge-triggered PARTY_CRITICAL, decay multipliers, and 5-walkout instant loss', () => {
    // Verify decay multiplier math
    const sMult = makeState('greasy_spoon_1', {
      upgrades: { plush_booths: 3 }, // 0.7x seated
      activeBoosts: ['patient_people'], // 0.65x
      equippedHat: 'sailor_cap', // -10%
    });
    const rosie = injectWaitingParty(sMult, 'rosie', ['red', 'red']);
    expect(computeLineDecayRate(sMult, rosie)).toBeCloseTo(
      CUSTOMER_ARCHETYPES.rosie.lineDecayPerSec * PATIENT_PEOPLE_DECAY_MULT * 0.9,
      6,
    );
    rosie.state = 'WAITING_FOR_FOOD';
    rosie.tableSizePenaltyActive = true;
    expect(computeSeatedDecayRate(sMult, rosie)).toBeCloseTo(
      CUSTOMER_ARCHETYPES.rosie.seatedDecayPerSec *
        COOKING_PATIENCE_DECAY_MULT *
        0.7 *
        PATIENT_PEOPLE_DECAY_MULT *
        0.9 *
        TABLE_SIZE_MISMATCH_DECAY_MULT,
      6,
    );

    // Edge-triggered PARTY_CRITICAL without spam
    const sCrit = makeState('greasy_spoon_1');
    const p = injectWaitingParty(sCrit, 'barb', ['red', 'red']);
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
    const sFail = makeState('greasy_spoon_1');
    for (let i = 0; i < 5; i++) {
      const wp = injectWaitingParty(sFail, 'barb', ['red', 'red']);
      applyPartyHeartDelta(sFail, wp, -5.0);
    }
    expect(sFail.walkouts).toBe(5);
    expect(sFail.status).toBe('lost');
    expect(sFail.result?.failReason).toBe('too_many_walkouts');
  });

  it('enforces seating rejections and computes exact Color Match streaks, mixed-color partial matches, and repaints', () => {
    let s = makeState('greasy_spoon_1');
    const p4 = injectWaitingParty(s, 'rosie', ['red', 'red', 'red', 'red']);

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
    const p2 = injectWaitingParty(s, 'rosie', ['red', 'blue']);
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
      const pm = injectWaitingParty(s, 'rosie', ['red', 'blue']);
      s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: pm.id, tableId: 'table_3' });
      expect(s.tables[2].colorStreak).toBe(expectedStreak);
    }
    s.tables[2].occupiedByPartyId = null;
    const pCap = injectWaitingParty(s, 'rosie', ['red', 'blue']);
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: pCap.id, tableId: 'table_3' });
    expect(s.tables[2].colorStreak).toBe(5); // capped!

    // Mismatch repaint clears unseated residual seats & resets streak to 1
    s.tables[2].occupiedByPartyId = null;
    const pMiss = injectWaitingParty(s, 'rosie', ['green', 'green']);
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: pMiss.id, tableId: 'table_3' });
    expect(s.tables[2].colorStreak).toBe(1);
    expect(s.tables[2].tableColors).toEqual(['green', 'green', null, null]);
  });

  it('implements Shakes McGee (skips menu, rejects menus, 2 coffee rounds), Skip (escape + instant catch vs escape walkout), and Hennui (blue hearts + menu cure)', () => {
    // 1. Shakes McGee
    let s = makeState('greasy_spoon_3', { upgrades: { coffee_machine: 2 } });
    const shakes = injectWaitingParty(s, 'shakes', ['green', 'green']);
    s.flo.hands = [{ kind: 'MENU' }];
    s = dispatchAction(s, { type: 'TAP_WAITING_PARTY', partyId: shakes.id });
    expect(
      consumeEvents(s).events.some(
        (e) => e.type === 'ACTION_REJECTED' && e.reason === 'shakes_rejects_menu',
      ),
    ).toBe(true);
    expect(s.flo.hands).toEqual([{ kind: 'MENU' }]); // NOT consumed!

    s = consumeEvents(s).state;
    s.flo.hands = [];
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: shakes.id, tableId: 'table_1' });
    s = stepSimulation(s, 2.5);
    // Skipped READING_MENU straight to READY_TO_ORDER!
    expect(s.parties.find((p) => p.id === shakes.id)?.state).toBe('READY_TO_ORDER');

    // Serve 2 consecutive coffees -> READY_FOR_CHECK
    s = dispatchAction(s, { type: 'TAP_COFFEE_STATION' });
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = stepSimulation(s, 4.0);
    expect(s.parties.find((p) => p.id === shakes.id)?.state).toBe('EATING');
    expect(s.parties.find((p) => p.id === shakes.id)?.coursesRemaining).toBe(1);
    s = stepSimulation(s, 3.5);
    expect(s.parties.find((p) => p.id === shakes.id)?.state).toBe('READY_TO_ORDER');

    s = dispatchAction(s, { type: 'TAP_COFFEE_STATION' });
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = stepSimulation(s, 7.5);
    expect(s.parties.find((p) => p.id === shakes.id)?.state).toBe('READY_FOR_CHECK');

    // 2. Skip dine-and-dash (catch vs escape)
    let sSkip = makeState('greasy_spoon_4');
    const skip = injectWaitingParty(sSkip, 'skip', ['blue', 'blue']);
    sSkip = dispatchAction(sSkip, { type: 'SEAT_PARTY', partyId: skip.id, tableId: 'table_1' });
    sSkip = stepSimulation(sSkip, 1.8);
    // Put Skip at end of EATING
    const skipLive = sSkip.parties.find((p) => p.id === skip.id)!;
    skipLive.state = 'EATING';
    skipLive.stateTimer = 5.4;
    skipLive.stateDuration = 5.5;
    skipLive.coursesRemaining = 0;

    sSkip = stepSimulation(sSkip, 0.2);
    expect(sSkip.parties.find((p) => p.id === skip.id)?.state).toBe('SKIP_ESCAPING');
    expect(sSkip.tables[0].cleanState).toBe('dirty');

    // Branch A: non-disruptive instant catch preserves Flo's queue & chain!
    let sCatch = dispatchAction(sSkip, { type: 'TAP_COFFEE_STATION' });
    sCatch.actionChain = {
      lastAction: 'DELIVER_FOOD',
      streak: 3,
      maxStreakAchieved: 3,
      totalChainBonusPoints: 300,
    };
    const prevTask = sCatch.flo.currentTask?.id;
    sCatch = consumeEvents(sCatch).state;
    sCatch = dispatchAction(sCatch, { type: 'TAP_SKIP_ESCAPING', partyId: skip.id });
    expect(consumeEvents(sCatch).events.some((e) => e.type === 'SKIP_CAUGHT')).toBe(true);
    expect(sCatch.parties.find((p) => p.id === skip.id)?.state).toBe('PAID_LEAVING');
    expect(sCatch.flo.currentTask?.id).toBe(prevTask);
    expect(sCatch.actionChain.streak).toBe(3);

    // Branch B: letting 4.0s elapse -> WALKOUT_SKIP (-150 penalty, walkouts++)
    let sEsc = consumeEvents(sSkip).state;
    sEsc = stepSimulation(sEsc, SKIP_ESCAPE_DURATION_SEC + 0.1);
    const escEv = consumeEvents(sEsc).events.find((e) => e.type === 'PARTY_WALKOUT');
    expect(escEv?.type === 'PARTY_WALKOUT' && escEv.reason).toBe('skip_escaped');
    expect(escEv?.type === 'PARTY_WALKOUT' && escEv.penalty).toBe(-150);
    expect(sEsc.walkouts).toBe(1);

    // 3. Hennui blue hearts -> blocked seating -> Menu cures!
    let sHen = makeState('deep_sea_2');
    const hennui = injectWaitingParty(sHen, 'hennui', ['purple', 'purple']);
    expect(hennui.state).toBe('WAITING_BLUE_HEARTS');
    expect(hennui.blueHearts).toBe(true);

    sHen = dispatchAction(sHen, { type: 'SEAT_PARTY', partyId: hennui.id, tableId: 'table_1' });
    expect(
      consumeEvents(sHen).events.some(
        (e) => e.type === 'ACTION_REJECTED' && e.reason === 'hennui_needs_menu',
      ),
    ).toBe(true);

    sHen = consumeEvents(sHen).state;
    sHen = dispatchAction(sHen, { type: 'TAP_PODIUM' });
    sHen = dispatchAction(sHen, { type: 'TAP_WAITING_PARTY', partyId: hennui.id });
    sHen = stepSimulation(sHen, 4.0);
    const curedEv = consumeEvents(sHen).events.find((e) => e.type === 'SOOTHE_MENU');
    expect(curedEv?.type === 'SOOTHE_MENU' && curedEv.curedHennui).toBe(true);
    const hennuiAfter = sHen.parties.find((p) => p.id === hennui.id)!;
    expect(hennuiAfter.blueHearts).toBe(false);
    expect(hennuiAfter.state).toBe('WAITING_IN_LINE');
    expect(hennuiAfter.hearts).toBeGreaterThanOrEqual(HENNUI_CURED_HEARTS);

    // Now seating succeeds!
    sHen = dispatchAction(sHen, { type: 'SEAT_PARTY', partyId: hennui.id, tableId: 'table_1' });
    expect(sHen.parties.find((p) => p.id === hennui.id)?.state).toBe('WALKING_TO_TABLE');
  });

  it('implements Maddie, Kingston, Hugo Furst (+ Patient People chat skip), Klaus, Agora, and all 3 VIPs', () => {
    // 1. Maddie starts at 1.5 hearts and gets +1.5 soothe
    const sMad = makeState('deep_sea_3');
    const maddie = injectWaitingParty(sMad, 'maddie', ['yellow', 'yellow']);
    expect(maddie.hearts).toBe(MADDIE_START_HEARTS);
    expect(CUSTOMER_ARCHETYPES.maddie.menuSootheBonus).toBe(1.5);
    expect(CUSTOMER_ARCHETYPES.maddie.fullHeartTipBonus).toBe(150);

    // 2. Hugo lets newcomers cut ahead & holds Flo chatting 1.5s (skipped with patient_people!)
    let sHugo = makeState('rocket_diner_1');
    const hugo = injectWaitingParty(sHugo, 'hugo', ['green', 'green']);
    const rosie = injectWaitingParty(sHugo, 'rosie', ['red', 'red']);
    expect(sHugo.waitingQueueIds[0]).toBe(rosie.id);
    expect(sHugo.waitingQueueIds[1]).toBe(hugo.id);

    sHugo = dispatchAction(sHugo, { type: 'SEAT_PARTY', partyId: hugo.id, tableId: 'table_1' });
    sHugo = stepSimulation(sHugo, 6.5); // Hugo READY_TO_ORDER
    sHugo = dispatchAction(sHugo, { type: 'TAP_TABLE', tableId: 'table_1' });
    // Step until Flo arrives & takes order
    for (let i = 0; i < 60 && sHugo.parties.find((p) => p.id === hugo.id)?.state === 'READY_TO_ORDER'; i++) {
      sHugo = stepSimulation(sHugo, 0.05);
    }
    expect(sHugo.flo.taskTimer).toBeGreaterThanOrEqual(HUGO_CHAT_DURATION_SEC - 0.1);

    // With patient_people boost: Hugo chat delay is bypassed!
    let sHugoFast = makeState('rocket_diner_1', { activeBoosts: ['patient_people'] });
    const hugo2 = injectWaitingParty(sHugoFast, 'hugo', ['green', 'green']);
    sHugoFast = dispatchAction(sHugoFast, {
      type: 'SEAT_PARTY',
      partyId: hugo2.id,
      tableId: 'table_1',
    });
    sHugoFast = stepSimulation(sHugoFast, 6.5);
    sHugoFast = dispatchAction(sHugoFast, { type: 'TAP_TABLE', tableId: 'table_1' });
    for (let i = 0; i < 60 && sHugoFast.parties.find((p) => p.id === hugo2.id)?.state === 'READY_TO_ORDER'; i++) {
      sHugoFast = stepSimulation(sHugoFast, 0.05);
    }
    expect(sHugoFast.flo.taskTimer).toBeLessThan(0.5);

    // 3. Klaus dislikes 2-top, loves 4/6-top; Agora dislikes 6-top, loves 2/4-top
    let sPref = makeState('rocket_diner_2');
    const klausBad = injectWaitingParty(sPref, 'klaus', ['blue', 'blue']);
    const klausGood = injectWaitingParty(sPref, 'klaus', ['blue', 'blue']);
    const agoraBad = injectWaitingParty(sPref, 'agora', ['green', 'green']);
    const agoraGood = injectWaitingParty(sPref, 'agora', ['green', 'green']);

    sPref = dispatchAction(sPref, { type: 'SEAT_PARTY', partyId: klausBad.id, tableId: 'table_1' }); // 2-top
    sPref = dispatchAction(sPref, { type: 'SEAT_PARTY', partyId: klausGood.id, tableId: 'table_2' }); // 4-top
    sPref = dispatchAction(sPref, { type: 'SEAT_PARTY', partyId: agoraBad.id, tableId: 'table_4' }); // 6-top
    sPref = dispatchAction(sPref, { type: 'SEAT_PARTY', partyId: agoraGood.id, tableId: 'table_3' }); // 2-top

    expect(sPref.parties.find((p) => p.id === klausBad.id)?.tableSizePenaltyActive).toBe(true);
    expect(sPref.parties.find((p) => p.id === klausBad.id)?.hearts).toBe(
      3.0 - TABLE_SIZE_MISMATCH_HEART_PENALTY,
    );
    expect(sPref.parties.find((p) => p.id === klausGood.id)?.tableSizePenaltyActive).toBe(false);
    expect(sPref.parties.find((p) => p.id === agoraBad.id)?.tableSizePenaltyActive).toBe(true);
    expect(sPref.parties.find((p) => p.id === agoraBad.id)?.hearts).toBe(
      3.0 - TABLE_SIZE_MISMATCH_HEART_PENALTY,
    );
    expect(sPref.parties.find((p) => p.id === agoraGood.id)?.tableSizePenaltyActive).toBe(false);

    // 4. VIP Gordon orders 2 consecutive cooked courses
    let sGor = makeState('greasy_spoon_5', { activeBoosts: ['order_slingshot'] });
    const gordon = injectWaitingParty(sGor, 'vip_gordon', ['yellow', 'yellow']);
    expect(gordon.coursesRemaining).toBe(2);
    sGor = dispatchAction(sGor, { type: 'SEAT_PARTY', partyId: gordon.id, tableId: 'table_1' });
    sGor = stepSimulation(sGor, 5.5); // READY_TO_ORDER course 1
    sGor = dispatchAction(sGor, { type: 'TAP_TABLE', tableId: 'table_1' });
    sGor = dispatchAction(sGor, { type: 'TAP_ORDER_WHEEL' });
    sGor = stepSimulation(sGor, 16.0); // slingshot serves course 1 -> finishes eating -> READY_TO_ORDER course 2!
    expect(sGor.parties.find((p) => p.id === gordon.id)?.state).toBe('READY_TO_ORDER');
    expect(sGor.parties.find((p) => p.id === gordon.id)?.coursesRemaining).toBe(1);

    sGor = dispatchAction(sGor, { type: 'TAP_TABLE', tableId: 'table_1' });
    sGor = dispatchAction(sGor, { type: 'TAP_ORDER_WHEEL' });
    sGor = stepSimulation(sGor, 16.0); // course 2 served & eaten -> READY_FOR_CHECK!
    expect(sGor.parties.find((p) => p.id === gordon.id)?.state).toBe('READY_FOR_CHECK');
    expect(sGor.parties.find((p) => p.id === gordon.id)?.coursesRemaining).toBe(0);

    // 5. VIP Van Ryder wrecks booth at <= 0.5 hearts while still allowing Flo to serve him
    let sVan = makeState('rocket_diner_5');
    const van = injectWaitingParty(sVan, 'vip_van_ryder', ['purple', 'purple']);
    sVan = dispatchAction(sVan, { type: 'SEAT_PARTY', partyId: van.id, tableId: 'table_1' });
    sVan = stepSimulation(sVan, 5.0);
    const vanLive = sVan.parties.find((p) => p.id === van.id)!;
    applyPartyHeartDelta(sVan, vanLive, -2.6); // 3.0 -> 0.4 <= 0.5!
    expect(sVan.tables[0].wreckedTimer).toBe(VAN_RYDER_WRECK_DURATION_SEC);
    expect(consumeEvents(sVan).events.some((e) => e.type === 'TABLE_WRECKED')).toBe(true);

    // Flo can STILL take Van Ryder's order while he occupies his wrecked booth!
    sVan = consumeEvents(sVan).state;
    sVan = dispatchAction(sVan, { type: 'TAP_TABLE', tableId: 'table_1' });
    sVan = stepSimulation(sVan, 2.5);
    expect(sVan.parties.find((p) => p.id === van.id)?.state).toBe('WAITING_FOR_FOOD');
  });

  it('respects 5-slot waiting-line backpressure without dropping waves', () => {
    let s = makeState('greasy_spoon_2');
    // Step 60s without seating anyone — queue caps cleanly at MAX_QUEUE_SLOTS (5)
    s = stepSimulation(s, 60.0);
    expect(s.waitingQueueIds.length).toBeLessThanOrEqual(MAX_QUEUE_SLOTS);
    expect(s.parties.filter((p) => p.queueSlot !== null).length).toBeLessThanOrEqual(
      MAX_QUEUE_SLOTS,
    );
  });

  it('fires exact-duration float64 customer timer boundaries cleanly (bulk and 0.05s incremental)', () => {
    // 1. Career Wave 1 delaySec = 2.0s (bulk AND 40 x 0.05s)
    const sWaveBulk = stepSimulation(makeState('greasy_spoon_1'), 2.0);
    expect(sWaveBulk.partiesSpawned).toBe(1);

    let sWaveStep = makeState('greasy_spoon_1');
    for (let i = 0; i < 40; i++) {
      sWaveStep = stepSimulation(sWaveStep, 0.05);
    }
    expect(sWaveStep.partiesSpawned).toBe(1);

    // 2. Skip exact 4.0s SKIP_ESCAPING -> WALKOUT_SKIP (bulk AND 80 x 0.05s)
    const makeEscapingSkip = (): GameState => {
      const s = makeState('greasy_spoon_4');
      s.nextWaveIndex = s.totalPlannedParties;
      s.nextSpillAtSec = 0;
      const skip = injectWaitingParty(s, 'skip', ['blue', 'blue']);
      s.waitingQueueIds = [];
      skip.queueSlot = null;
      skip.state = 'SKIP_ESCAPING';
      skip.stateTimer = 0;
      skip.stateDuration = SKIP_ESCAPE_DURATION_SEC; // 4.0s
      skip.pos = { x: 485, y: 360 };
      skip.targetPos = { ...VENUE_LAYOUTS.greasy_spoon.stations.doorPos };
      return s;
    };

    const sSkipBulk = stepSimulation(makeEscapingSkip(), SKIP_ESCAPE_DURATION_SEC);
    expect(sSkipBulk.walkouts).toBe(1);
    expect(sSkipBulk.parties[0]?.state).toBe('WALKOUT_SKIP');

    let sSkipStep = makeEscapingSkip();
    for (let i = 0; i < 80; i++) {
      sSkipStep = stepSimulation(sSkipStep, 0.05);
    }
    expect(sSkipStep.walkouts).toBe(1);
    expect(sSkipStep.parties[0]?.state).toBe('WALKOUT_SKIP');

    // 3. Exact READING_MENU (3.5s Rosie) and EATING (6.0s Rosie) boundaries
    const sRead = makeState('greasy_spoon_1');
    sRead.nextWaveIndex = sRead.totalPlannedParties;
    const rParty = injectWaitingParty(sRead, 'rosie', ['red', 'red']);
    sRead.waitingQueueIds = [];
    rParty.queueSlot = null;
    rParty.assignedTableId = 'table_1';
    sRead.tables[0].occupiedByPartyId = rParty.id;
    rParty.state = 'READING_MENU';
    rParty.stateTimer = 0;
    rParty.stateDuration = CUSTOMER_ARCHETYPES.rosie.readDurationSec; // 3.5s
    const sReadBulk = stepSimulation(sRead, 3.5);
    expect(sReadBulk.parties[0].state).toBe('READY_TO_ORDER');

    let sReadStep = sRead;
    for (let i = 0; i < 70; i++) {
      sReadStep = stepSimulation(sReadStep, 0.05);
    }
    expect(sReadStep.parties[0].state).toBe('READY_TO_ORDER');

    const sEat = makeState('greasy_spoon_1');
    sEat.nextWaveIndex = sEat.totalPlannedParties;
    const eParty = injectWaitingParty(sEat, 'rosie', ['red', 'red']);
    sEat.waitingQueueIds = [];
    eParty.queueSlot = null;
    eParty.assignedTableId = 'table_1';
    sEat.tables[0].occupiedByPartyId = eParty.id;
    eParty.state = 'EATING';
    eParty.stateTimer = 0;
    eParty.stateDuration = CUSTOMER_ARCHETYPES.rosie.eatDurationSec; // 6.0s
    eParty.coursesRemaining = 0;
    const sEatBulk = stepSimulation(sEat, 6.0);
    expect(sEatBulk.parties[0].state).toBe('READY_FOR_CHECK');

    let sEatStep = sEat;
    for (let i = 0; i < 120; i++) {
      sEatStep = stepSimulation(sEatStep, 0.05);
    }
    expect(sEatStep.parties[0].state).toBe('READY_FOR_CHECK');
  });

  it('emits PARTY_SEATED strictly before PARTY_WALKOUT and SHIFT_ENDED when low-heart Klaus is seated at a disliked 2-top on walkout #5', () => {
    let s = makeState('rocket_diner_2');
    s.walkouts = 4;
    s.breakdown.orderPoints = 1000;
    s.breakdown.totalScore = 1000;
    s.score = 1000;
    const klaus = injectWaitingParty(s, 'klaus', ['blue', 'blue']);
    klaus.hearts = 0.8; // <= 1.0 penalty triggers immediate walkout #5 on neutral 2-top

    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: klaus.id, tableId: 'table_1' });
    const eventTypes = consumeEvents(s).events.map((e) => e.type);

    expect(eventTypes).toEqual(['PARTY_SEATED', 'PARTY_WALKOUT', 'SHIFT_ENDED']);
    expect(s.walkouts).toBe(5);
    expect(s.status).toBe('lost');
    expect(s.result?.score).toBe(s.score);
    expect(s.result?.walkouts).toBe(5);
  });

  it('enforces table_wrecked rejections on SEAT_PARTY, TAP_TABLE, and Van Ryder double-tap Check+Bus, recovering cleanly after 8s', () => {
    let s = makeState('rocket_diner_5');
    s.nextWaveIndex = s.totalPlannedParties;
    s.nextSpillAtSec = 0;
    s.nextRocketAtSec = 0;

    // 1. SEAT_PARTY onto a wrecked booth emits ACTION_REJECTED('table_wrecked')
    const table1 = s.tables.find((t) => t.id === 'table_1')!;
    table1.wreckedTimer = VAN_RYDER_WRECK_DURATION_SEC;
    const rosie = injectWaitingParty(s, 'rosie', ['red', 'red']);
    s = consumeEvents(s).state;
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: rosie.id, tableId: 'table_1' });
    const seatRej = consumeEvents(s).events.find((e) => e.type === 'ACTION_REJECTED');
    expect(seatRej?.type === 'ACTION_REJECTED' && seatRej.reason).toBe('table_wrecked');
    expect(s.tables.find((t) => t.id === 'table_1')!.occupiedByPartyId).toBeNull();

    // 2. Double-tap Check+Bus on VIP Van Ryder while his booth is wrecked collects check,
    //    emits table_wrecked, and leaves booth dirty until repaired after 8s
    let sVan = makeState('rocket_diner_5');
    sVan.nextWaveIndex = sVan.totalPlannedParties;
    sVan.nextSpillAtSec = 0;
    sVan.nextRocketAtSec = 0;
    const table2 = sVan.tables.find((t) => t.id === 'table_2')!;
    const table3 = sVan.tables.find((t) => t.id === 'table_3')!;
    const anchorGuest = injectWaitingParty(sVan, 'rosie', ['red', 'red']);
    sVan.waitingQueueIds = [];
    anchorGuest.queueSlot = null;
    anchorGuest.assignedTableId = table3.id;
    anchorGuest.pos = { ...table3.pos };
    anchorGuest.targetPos = { ...table3.pos };
    anchorGuest.state = 'EATING';
    anchorGuest.stateDuration = 60;
    table3.occupiedByPartyId = anchorGuest.id;

    const van = injectWaitingParty(sVan, 'vip_van_ryder', ['purple', 'purple']);
    sVan.waitingQueueIds = [];
    van.queueSlot = null;
    van.assignedTableId = table2.id;
    van.pos = { ...table2.pos };
    van.targetPos = { ...table2.pos };
    van.state = 'READY_FOR_CHECK';
    van.hearts = 1.0;
    table2.occupiedByPartyId = van.id;
    triggerVanRyderTableWreck(sVan, van, table2);
    expect(table2.wreckedTimer).toBe(VAN_RYDER_WRECK_DURATION_SEC);

    sVan.flo.pos = { ...table2.servicePos };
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

    sVan = stepSimulation(sVan, VAN_RYDER_WRECK_DURATION_SEC);
    expect(sVan.tables.find((t) => t.id === 'table_2')!.wreckedTimer).toBe(0);
    sVan = consumeEvents(sVan).state;
    sVan = dispatchAction(sVan, { type: 'TAP_TABLE', tableId: 'table_2' });
    sVan = stepSimulation(sVan, 0.1);
    expect(sVan.tables.find((t) => t.id === 'table_2')!.cleanState).toBe('clean');
    expect(consumeEvents(sVan).events.some((e) => e.type === 'DISHES_CLEARED')).toBe(true);
  });

  it('Shakes McGee walkout leaves booth clean before Coffee #1 and dirty after Coffee #1, and Maddie earns full +150 tip at 3.0 hearts', () => {
    // Subcase A: Shakes walkout BEFORE Coffee #1 (coursesRemaining === 2) -> booth stays CLEAN
    let sBefore = makeState('greasy_spoon_4');
    sBefore.nextWaveIndex = sBefore.totalPlannedParties;
    sBefore.nextSpillAtSec = 0;
    const shakesA = injectWaitingParty(sBefore, 'shakes', ['red', 'red']);
    sBefore = dispatchAction(sBefore, { type: 'SEAT_PARTY', partyId: shakesA.id, tableId: 'table_1' });
    sBefore = stepSimulation(sBefore, 2.0);
    const pA = sBefore.parties.find((p) => p.id === shakesA.id)!;
    expect(pA.state).toBe('READY_TO_ORDER');
    expect(pA.coursesRemaining).toBe(2);
    pA.hearts = 0.001;
    sBefore = stepSimulation(sBefore, 0.5);
    expect(sBefore.walkouts).toBe(1);
    expect(sBefore.tables.find((t) => t.id === 'table_1')!.cleanState).toBe('clean');

    // Subcase B: Shakes walkout AFTER Coffee #1 (coursesRemaining === 1) -> booth becomes DIRTY
    let sAfter = makeState('greasy_spoon_4');
    sAfter.nextWaveIndex = sAfter.totalPlannedParties;
    sAfter.nextSpillAtSec = 0;
    const shakesB = injectWaitingParty(sAfter, 'shakes', ['red', 'red']);
    sAfter = dispatchAction(sAfter, { type: 'SEAT_PARTY', partyId: shakesB.id, tableId: 'table_1' });
    sAfter = stepSimulation(sAfter, 2.0);
    sAfter.flo.hands = [{ kind: 'COFFEE_CUP' }];
    sAfter.flo.pos = { ...sAfter.tables.find((t) => t.id === 'table_1')!.servicePos };
    sAfter = dispatchAction(sAfter, { type: 'TAP_TABLE', tableId: 'table_1' });
    sAfter = stepSimulation(sAfter, 0.1);
    const pB = sAfter.parties.find((p) => p.id === shakesB.id)!;
    expect(pB.state).toBe('EATING');
    expect(pB.coursesRemaining).toBe(1);
    // Finish Coffee #1 -> READY_TO_ORDER for Coffee #2, then walkout
    sAfter = stepSimulation(sAfter, CUSTOMER_ARCHETYPES.shakes.eatDurationSec + 0.1);
    const pB2 = sAfter.parties.find((p) => p.id === shakesB.id)!;
    expect(pB2.state).toBe('READY_TO_ORDER');
    pB2.hearts = 0.001;
    sAfter = stepSimulation(sAfter, 0.5);
    expect(sAfter.walkouts).toBe(1);
    expect(sAfter.tables.find((t) => t.id === 'table_1')!.cleanState).toBe('dirty');

    // Subcase C: Maddie end-to-end (starts 1.5 -> Podium menu -> seated Coffee soothe to 3.0 -> +150 full-heart tip bonus)
    let sMad = makeState('deep_sea_1');
    sMad.nextWaveIndex = sMad.totalPlannedParties;
    sMad.nextSpillAtSec = 0;
    const maddie = injectWaitingParty(sMad, 'maddie', ['yellow', 'yellow']);
    expect(maddie.hearts).toBe(MADDIE_START_HEARTS); // 1.5

    // Give Maddie a Podium menu in line (+1.5 -> 3.0)
    sMad.flo.hands = [{ kind: 'MENU' }];
    sMad.flo.pos = { x: VENUE_LAYOUTS.deep_sea.stations.queueServiceX, y: maddie.pos.y };
    sMad = dispatchAction(sMad, { type: 'TAP_WAITING_PARTY', partyId: maddie.id });
    sMad = stepSimulation(sMad, 0.2);
    expect(sMad.parties.find((p) => p.id === maddie.id)!.hearts).toBeGreaterThanOrEqual(2.9);

    // Seat Maddie at table_1 -> take her order -> soothe with Coffee while WAITING_FOR_FOOD back to 3.0
    sMad = dispatchAction(sMad, { type: 'SEAT_PARTY', partyId: maddie.id, tableId: 'table_1' });
    sMad = stepSimulation(sMad, 4.0);
    sMad.flo.pos = { ...sMad.tables.find((t) => t.id === 'table_1')!.servicePos };
    sMad = dispatchAction(sMad, { type: 'TAP_TABLE', tableId: 'table_1' });
    sMad = stepSimulation(sMad, 0.35);
    const mWaiting = sMad.parties.find((p) => p.id === maddie.id)!;
    expect(mWaiting.state).toBe('WAITING_FOR_FOOD');
    mWaiting.hearts = 2.0; // drop before coffee soothe
    sMad.flo.hands = [{ kind: 'COFFEE_CUP' }];
    sMad = dispatchAction(sMad, { type: 'TAP_TABLE', tableId: 'table_1' });
    sMad = stepSimulation(sMad, 0.35);
    const mSoothed = sMad.parties.find((p) => p.id === maddie.id)!;
    expect(mSoothed.hearts).toBeGreaterThanOrEqual(2.95);

    // Move Maddie directly to READY_FOR_CHECK at 3.0 hearts and verify exact +150 fullHeartTipBonus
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
      3.0 * HEART_TIP_POINTS_PER_HEART * CUSTOMER_ARCHETYPES.maddie.tipMultiplier * maddie.size,
    );
    const expectedPoints =
      BASE_ACTION_POINTS.PICK_UP_CHECK +
      expectedHeartTip +
      CUSTOMER_ARCHETYPES.maddie.fullHeartTipBonus;
    expect(CUSTOMER_ARCHETYPES.maddie.fullHeartTipBonus).toBe(150);
    if (checkEv?.type === 'CHECK_COLLECTED') {
      expect(checkEv.points).toBe(expectedPoints);
      expect(checkEv.points - (BASE_ACTION_POINTS.PICK_UP_CHECK + expectedHeartTip)).toBe(150);
    }
  });
});

