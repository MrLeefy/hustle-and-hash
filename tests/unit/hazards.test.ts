import { describe, expect, it } from 'vitest';
import {
  BOSS_ATTACK_FLIGHT_DURATION_SEC,
  BOSS_BROKEN_HEART_PENALTY,
  BOSS_STATION_BOMB_COOLDOWNS,
  DEFAULT_VENUE_DECOR,
  DEFAULT_VENUE_UPGRADES,
  WAITRESS_MOP_DURATION_SEC,
  HAZARD_INTERRUPT_BONUS_POINTS,
  MAX_WAITRESS_ACTION_QUEUE,
  PAPARAZZI_APPROACH_DURATION_SEC,
  PAPARAZZI_HEART_PENALTY,
  PAPARAZZI_SPAWN_INTERVAL_SEC,
  OPENING_HAZARD_EXTRA_SEC,
  ROCKET_WARNING_DURATION_SEC,
  SPILL_STINK_DELAY_SEC,
  SPILL_STINK_DRAIN_PER_SEC,
  BARON_CRUMB_WRECK_DURATION_SEC,
} from '../../src/data';
import type { CustomerArchetypeId, CustomerParty, GameState, VenueId } from '../../src/types';
import {
  cloneGameState,
  applyPartyHeartDelta,
  cleanSpill,
  consumeEvents,
  interactWithTable,
  spawnSpillNearTable,
  createInitialState,
  dispatchAction,
  spawnPaparazziForVip,
  spawnRocketWarning,
  spawnSpillAtAnchor,
  spawnVipBossAttack,
  stepSimulation,
} from '../../src/engine';

// These locations are in their first ten shifts, when rockets and photographers are slower.
const OPENING_ROCKET_SEC = ROCKET_WARNING_DURATION_SEC + OPENING_HAZARD_EXTRA_SEC;
const OPENING_PAPARAZZI_SEC = PAPARAZZI_APPROACH_DURATION_SEC + OPENING_HAZARD_EXTRA_SEC;

function makeState(
  levelId: string,
  opts?: {
    upgrades?: Partial<typeof DEFAULT_VENUE_UPGRADES>;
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
    seed: opts?.seed ?? 505,
    upgrades: { ...DEFAULT_VENUE_UPGRADES, ...opts?.upgrades },
    decor: { ...DEFAULT_VENUE_DECOR[venueId] },
    activeBoosts: [],
    equippedHat: 'none',
  });
}

function seatPartyDirectly(
  state: GameState,
  tableId: string,
  archetype: CustomerArchetypeId,
  partyState: CustomerParty['state'] = 'EATING',
  hearts = 3.0,
): CustomerParty {
  const table = state.tables.find((t) => t.id === tableId)!;
  const id = `party_${state.nextEntitySeq++}`;
  const party: CustomerParty = {
    id,
    archetype,
    isVip: archetype.startsWith('vip_'),
    size: 2,
    seatColors: ['purple', 'purple'],
    hearts,
    maxHearts: 3.0,
    blueHearts: false,
    moodTier: 'ecstatic',
    state: partyState,
    stateTimer: 0,
    stateDuration: partyState === 'EATING' || partyState === 'READING_MENU' ? 60 : 0, // long paused window for hazard tests
    assignedTableId: table.id,
    queueSlot: null,
    pos: { ...table.pos },
    targetPos: { ...table.pos },
    facing: 'down',
    coursesRemaining: partyState === 'WAITING_FOR_FOOD' ? 1 : 0,
    orderedDishId: partyState === 'WAITING_FOR_FOOD' ? 'rd_astro_burger' : null,
    snackRequested: false,
    snackRequestedDishId: null,
    snackServed: false,
    chatTimer: 0,
    isFlashing: false,
    hasFlamingEyes: false,
    escapeProgress: 0,
    eatProgress: 0,
    readProgress: 1,
    tableSizePenaltyActive: false,
    jukeboxAnnoyedTimer: 0,
    sootheSparkleTimer: 0,
    transformedFrom: null,
    colorMatchedOnSeat: false,
    spawnedAtSec: state.elapsedSec,
  };
  table.occupiedByPartyId = id;
  state.parties.push(party);
  return party;
}

describe('src/engine/hazards — Spills, Moppo/Swabbo, Rockets, Divert-O, Paparazzi, Boss Attacks & Power Outage', () => {
  it('spawns spills only on spill-enabled shifts, stinks after 6s draining <=220px booths, and only cleans after a tap and full scrub while preserving queue & chain', () => {
    // Zero spills on hustle_hash_1
    let sNo = makeState('hustle_hash_1');
    sNo = stepSimulation(sNo, 40.0);
    expect(sNo.hazards.spills).toHaveLength(0);

    // Spill stinking drains nearby booth (<=220px) and leaves far booth untouched
    let sStink = makeState('hustle_hash_4');
    const nearParty = seatPartyDirectly(sStink, 'table_1', 'poppy', 'EATING', 3.0); // (485, 360)
    const farParty = seatPartyDirectly(sStink, 'table_4', 'poppy', 'EATING', 3.0); // (835, 566)
    // Spawn spill right next to table_1 at (485, 462) (dist to table_1 = 102px <= 220; dist to table_4 = 365px > 220)
    sStink.hazards.spills.push({
      id: 'spill_test_1',
      pos: { x: 485, y: 462 },
      radius: 28,
      ageSec: 0,
      isStinking: false,
      nearTableId: 'table_1',
      claimedByHelper: false,
    });

    // At 5.5s: not stinking yet -> zero heart drain
    sStink = stepSimulation(sStink, SPILL_STINK_DELAY_SEC - 0.5);
    expect(sStink.hazards.spills[0].isStinking).toBe(false);
    expect(sStink.parties.find((p) => p.id === nearParty.id)!.hearts).toBe(3.0);

    // Advance 2.5s more -> stinking for 2.0s -> drains nearParty ~0.08 hearts, farParty untouched!
    sStink = stepSimulation(sStink, 2.5);
    expect(sStink.hazards.spills[0].isStinking).toBe(true);
    expect(sStink.parties.find((p) => p.id === nearParty.id)!.hearts).toBeCloseTo(
      3.0 - SPILL_STINK_DRAIN_PER_SEC * 2.0,
      2,
    );
    expect(sStink.parties.find((p) => p.id === farParty.id)!.hearts).toBe(3.0);

    // Walking past a spill never starts a cleaning task.
    let sAuto = makeState('hustle_hash_4');
    sAuto.waitress.pos = { x: 420, y: 462 };
    sAuto.actionChain = {
      lastAction: 'TAKE_ORDER',
      streak: 3,
      maxStreakAchieved: 3,
      totalChainBonusPoints: 120,
    };
    sAuto.hazards.spills.push({
      id: 'spill_path',
      pos: { x: 520, y: 462 },
      radius: 28,
      ageSec: 1,
      isStinking: false,
      nearTableId: 'table_1',
      claimedByHelper: false,
    });
    // Queue walking to Dish Bin (to the right, crossing x=520,y=462)
    sAuto.waitress.hands = [{ kind: 'COFFEE_CUP' }];
    sAuto = dispatchAction(sAuto, { type: 'TAP_DISH_BIN' });
    const binTaskId = sAuto.waitress.currentTask?.id;

    sAuto = stepSimulation(sAuto, .75);
    expect(sAuto.waitress.currentTask?.id).toBe(binTaskId);
    expect(sAuto.waitress.slipRemaining).toBeGreaterThan(2);
    expect(sAuto.waitress.pos.x).toBeLessThan(520);
    sAuto = stepSimulation(sAuto, 3);
    expect(sAuto.waitress.currentTask?.id).toBe(binTaskId);
    expect(sAuto.waitress.pos.x).toBeGreaterThan(520);
    expect(sAuto.hazards.spills).toHaveLength(1);
    expect(sAuto.objective.current).toBe(0);
    sAuto = dispatchAction(sAuto, { type: 'CLEAR_QUEUE' });
    sAuto = dispatchAction(sAuto, { type: 'TAP_SPILL', spillId: 'spill_path' });
    sAuto = dispatchAction(sAuto, { type: 'TAP_DISH_BIN' });
    for (let i = 0; i < 40 && !sAuto.waitress.moppingSpillId; i++) sAuto = stepSimulation(sAuto, .05);
    expect(sAuto.waitress.animState).toBe('mop_spill');
    expect(sAuto.waitress.taskTimer).toBeCloseTo(WAITRESS_MOP_DURATION_SEC, 1);
    sAuto = dispatchAction(sAuto, { type: 'TAP_SPILL', spillId: 'spill_path' });
    expect(sAuto.waitress.queue.map(q => q.actionType)).toEqual(['DROP_DISH_BIN']);
    sAuto = stepSimulation(sAuto, 2.8);
    expect(sAuto.hazards.spills).toHaveLength(1);
    expect(sAuto.objective.current).toBe(0);
    sAuto = stepSimulation(sAuto, .25);
    expect(sAuto.hazards.spills).toHaveLength(0);
    expect(sAuto.objective.current).toBe(1); // clean_spills incremented!
    expect(sAuto.actionChain.streak).toBe(3); // chain preserved!
    expect(
      consumeEvents(sAuto).events.some(
        (e) => e.type === 'SPILL_CLEANED' && !e.byHelper && e.points === HAZARD_INTERRUPT_BONUS_POINTS,
      ),
    ).toBe(true);
    // And Dizzy completes her Dish Bin task right after mopping!
    sAuto = stepSimulation(sAuto, 5.0);
    expect(sAuto.waitress.hands).toHaveLength(0);
  });

  it('waits for a seated customer before spilling and lands beside that booth', () => {
    let s = stepSimulation(makeState('hustle_hash_4'), 26);
    expect(s.hazards.spills).toHaveLength(0);
    const booth = s.tables[2];
    const guest = s.parties.find(p => p.state === 'WAITING_IN_LINE')!;
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: guest.id, tableId: booth.id });
    s.nextSpillAtSec = s.elapsedSec + .05;
    s = stepSimulation(s, .1);
    expect(s.parties.find(p => p.id === guest.id)?.state).toBe('WALKING_TO_TABLE');
    expect(s.hazards.spills).toHaveLength(0);
    s = stepSimulation(s, 9);
    expect(s.hazards.spills).toHaveLength(1);
    const spill = s.hazards.spills[0];
    expect(spill.nearTableId).toBe(booth.id);
    expect(spill.kind).toBe('trash');
    expect(Math.abs(spill.pos.x - booth.pos.x)).toBeGreaterThan(booth.size.width / 2 + spill.radius);
    expect(Math.hypot(spill.pos.x - booth.pos.x, spill.pos.y - booth.pos.y)).toBeLessThan(120);
  });

  it('spills each ordered coffee at most once, only after delivery', () => {
    const s = makeState('hustle_hash_3');
    const t = s.tables[0];
    const p = seatPartyDirectly(s, t.id, 'fizz', 'READY_TO_ORDER');
    p.coursesRemaining = 2;
    s.waitress.hands = [{kind: 'COFFEE_CUP'}];
    const before = spawnSpillNearTable(s, t)!;
    expect(before.kind).toBe('trash');
    cleanSpill(s, before.id, false);
    expect(interactWithTable(s, t.id)).toBe(true);
    s.nextSpillAtSec = .01;
    const after = stepSimulation(s, .1);
    const [cup] = after.hazards.spills;
    expect(cup).toMatchObject({ kind: 'drink', dishId: 'diner_coffee', nearTableId: t.id });
    expect(p.orderedCoffeeOnTable).toBe(true); // stepSimulation preserves the original state
    cleanSpill(after, cup.id, false);
    expect(spawnSpillNearTable(after, after.tables[0])?.kind).toBe('trash');
  });

  it('uses the dish being eaten, never an order ticket, courtesy coffee or finished plate', () => {
    const s = makeState('hustle_hash_4');
    const t = s.tables[0];
    const p = seatPartyDirectly(s, t.id, 'poppy', 'WAITING_FOR_FOOD');
    p.orderedDishId = 'gs_pancakes';
    s.waitress.hands = [{kind: 'COFFEE_CUP'}];
    expect(interactWithTable(s, t.id)).toBe(true);
    const waiting = spawnSpillNearTable(s, t)!;
    expect(waiting.kind).toBe('trash');
    cleanSpill(s, waiting.id, false);
    s.waitress.hands = [{kind: 'COOKED_DISH', dishId: 'gs_pancakes', tableId: t.id}];
    expect(interactWithTable(s, t.id)).toBe(true);
    const food = spawnSpillNearTable(s, t)!;
    expect(food).toMatchObject({kind: 'food', dishId: 'gs_pancakes'});
    cleanSpill(s, food.id, false);
    expect(s.objective.completed).toBe(true);
    p.eatProgress = .9;
    expect(spawnSpillNearTable(s, t)?.kind).toBe('trash');
  });

  it.each(['', 'extreme_'])('waits for floor cleanup at %slast call, including auto-cleaning', prefix => {
    for (const helper of [0, 1]) {
      let s = makeState(prefix + 'hustle_hash_4', { upgrades: {venue_helper: helper} });
      s.nextWaveIndex = s.totalPlannedParties;
      const spill = spawnSpillAtAnchor(s)!;
      s = stepSimulation(s, .1);
      expect(s.status).toBe('last_call');
      if (!helper) s = dispatchAction(s, { type: 'TAP_SPILL', spillId: spill.id });
      s = stepSimulation(s, 10);
      expect(s.hazards.spills).toHaveLength(0);
      const events = s.pendingEvents.map(e => e.type);
      expect(events).toContain('SPILL_CLEANED');
      expect(events.indexOf('SHIFT_ENDED')).toBeGreaterThan(events.indexOf('SPILL_CLEANED'));
    }
  });

  it.each(['hustle_hash', 'lagoon_luau', 'moonbase_malt'])('lets the %s helper clean a mix of all three messes', venue => {
    const s = makeState(venue + '_4', { upgrades: { venue_helper: 1 } });
    s.nextWaveIndex = s.totalPlannedParties;
    const kinds = ['drink', 'trash', 'food'] as const;
    kinds.forEach((kind, i) => {
      const spill = spawnSpillNearTable(s, s.tables[i])!;
      spill.kind = kind;
    });
    const after = stepSimulation(s, 22);
    expect(after.hazards.spills).toHaveLength(0);
    expect(after.pendingEvents.filter(e => e.type === 'SPILL_CLEANED' && e.byHelper)).toHaveLength(3);
    expect(after.score).toBe(3 * HAZARD_INTERRUPT_BONUS_POINTS);
  });

  it('keeps a hired Moppo cleaning after a stale claim, a pause and repeated trips to the dock', () => {
    let s = makeState('hustle_hash_5', { upgrades: { venue_helper: 1 } });
    const spill = spawnSpillAtAnchor(s)!;
    spill.claimedByHelper = true;
    s = stepSimulation(s, .05);
    expect(s.stations.helper?.targetHazardId).toBe(spill.id);
    s = dispatchAction(s, { type: 'SET_PAUSED', paused: true });
    const paused = stepSimulation(s, 3);
    expect(paused.stations.helper).toEqual(s.stations.helper);
    s = dispatchAction(paused, { type: 'SET_PAUSED', paused: false });
    const cleaned = new Set<string>();
    // The initial spill, then three accidents by a seated guest at 20, 40 and 60s.
    seatPartyDirectly(s, 'table_2', 'poppy', 'EATING').stateDuration = 90;
    for (const end of [10, 30, 50, 70]) {
      const result = consumeEvents(stepSimulation(s, end - s.elapsedSec));
      s = result.state;
      const events = result.events.filter(e => e.type === 'SPILL_CLEANED');
      expect(events).toHaveLength(1);
      expect(events[0].byHelper).toBe(true);
      cleaned.add(events[0].spillId);
      expect(s.hazards.spills).toHaveLength(0);
      expect(s.stations.helper?.state).toBe('docked');
    }
    expect(cleaned.size).toBe(4);
  });

  it('operates Moppo/Swabbo helper bot cleanly and reconciles Dizzy-vs-Moppo races with zero double-points', () => {
    let s = makeState('hustle_hash_4', { upgrades: { venue_helper: 1 } });
    expect(s.stations.helper?.kind).toBe('moppo');
    const spill1 = spawnSpillAtAnchor(s)!;
    expect(spill1).not.toBeNull();

    // Let Moppo travel from dock (1145, 585), work 1.0s, clean spill, and return
    s = stepSimulation(s, 6.0);
    const evs = consumeEvents(s).events;
    expect(evs.filter((e) => e.type === 'SPILL_CLEANED')).toHaveLength(1);
    expect(evs.some((e) => e.type === 'SPILL_CLEANED' && e.byHelper)).toBe(true);
    expect(s.objective.current).toBe(1); // Moppo counts toward clean_spills!
    expect(s.breakdown.hazardBonusPoints).toBe(HAZARD_INTERRUPT_BONUS_POINTS);

    // Race test: Dizzy cleans spill while Moppo is mid-approach -> Moppo cleanly returns/redirects with zero double award!
    let sRace = makeState('hustle_hash_4', { upgrades: { venue_helper: 1 } });
    const spillRace = spawnSpillAtAnchor(sRace)!;
    sRace = stepSimulation(sRace, 0.5);
    expect(sRace.stations.helper?.state).toBe('moving_to_target');
    expect(sRace.stations.helper?.targetHazardId).toBe(spillRace.id);

    // Dizzy taps spill and gets there first (place Dizzy close)
    sRace.waitress.pos = { x: spillRace.pos.x - 10, y: spillRace.pos.y };
    sRace = consumeEvents(sRace).state;
    sRace = dispatchAction(sRace, { type: 'TAP_SPILL', spillId: spillRace.id });
    sRace = stepSimulation(sRace, 0.2);

    expect(sRace.hazards.spills).toHaveLength(1);
    expect(sRace.stations.helper?.targetHazardId).toBeNull();
    expect(sRace.stations.helper?.state).toBe('returning');
    sRace = stepSimulation(sRace, WAITRESS_MOP_DURATION_SEC);
    const raceEvs = consumeEvents(sRace).events.filter((e) => e.type === 'SPILL_CLEANED');
    expect(raceEvs).toHaveLength(1);
    expect(raceEvs[0].type === 'SPILL_CLEANED' && raceEvs[0].byHelper).toBe(false);
    expect(sRace.stations.helper?.targetHazardId).toBeNull();
    expect(sRace.stations.helper?.state).toBe('docked');
    expect(sRace.breakdown.hazardBonusPoints).toBe(HAZARD_INTERRUPT_BONUS_POINTS);
  });

  it('lets Divert-O mop, interrupt for a rocket and then finish cleaning', () => {
    let s = makeState('moonbase_malt_1', { upgrades: { venue_helper: 1 } });
    seatPartyDirectly(s, 'table_1', 'poppy');
    const spill = spawnSpillAtAnchor(s, 'table_2')!;
    s = stepSimulation(s, .3);
    expect(s.stations.helper?.targetHazardId).toBe(spill.id);
    spawnRocketWarning(s, 'table_1');
    s = stepSimulation(s, .1);
    expect(s.hazards.spills[0].claimedByHelper).toBe(false);
    s = stepSimulation(s, 9);
    expect(s.hazards.spills).toHaveLength(0);
    const events = consumeEvents(s).events;
    expect(events.some(e => e.type === 'ROCKET_HIT')).toBe(false);
    expect(events.filter(e => e.type === 'SPILL_CLEANED' && e.byHelper)).toHaveLength(1);
  });

  it('handles Moonbase Malt Shop warnings, Dizzy shielding, Divert-O 2nd-blast auto-shield, and unshielded ROCKET_HIT food drop + reorder', () => {
    // Case 1: Simultaneous 2 blasts — Dizzy shields #1, Divert-O auto-shields #2 (even farthest table_1!)
    let sDiv = makeState('moonbase_malt_1', { upgrades: { venue_helper: 1 } });
    expect(sDiv.stations.helper?.kind).toBe('divert_o');
    seatPartyDirectly(sDiv, 'table_1', 'poppy', 'EATING', 3.0); // farthest from dock!
    seatPartyDirectly(sDiv, 'table_4', 'poppy', 'EATING', 3.0);

    const w1 = spawnRocketWarning(sDiv, 'table_4')!;
    const w2 = spawnRocketWarning(sDiv, 'table_1')!;
    sDiv = dispatchAction(sDiv, { type: 'TAP_ROCKET_WARNING', rocketId: w1.id });

    // Advance the full warning window — BOTH blasts shielded with zero hits!
    sDiv = stepSimulation(sDiv, OPENING_ROCKET_SEC + 0.2);
    const divEvs = consumeEvents(sDiv).events;
    expect(divEvs.filter((e) => e.type === 'ROCKET_HIT')).toHaveLength(0);
    const shieldedEvs = divEvs.filter((e) => e.type === 'ROCKET_SHIELDED');
    expect(shieldedEvs).toHaveLength(2);
    expect(shieldedEvs.some((e) => e.type === 'ROCKET_SHIELDED' && !e.byHelper)).toBe(true);
    expect(shieldedEvs.some((e) => e.type === 'ROCKET_SHIELDED' && e.byHelper)).toBe(true);
    expect(sDiv.objective.current).toBe(2); // shield_rockets target 2 met!
    expect(sDiv.objective.completed).toBe(true);
    void w2;

    // Case 2: Unshielded Rocket Hit on WAITING_FOR_FOOD table -> ROCKET_HIT, spill spawned, -0.5 heart, in-flight food purged, party resets to READY_TO_ORDER
    let sHit = makeState('moonbase_malt_1');
    const victim = seatPartyDirectly(sHit, 'table_2', 'poppy', 'WAITING_FOR_FOOD', 2.5);
    sHit.kitchen.stoveSlots[0].status = 'cooking';
    sHit.kitchen.stoveSlots[0].tableId = 'table_2';
    sHit.kitchen.stoveSlots[0].dishId = 'rd_astro_burger';
    sHit.waitress.hands = [{ kind: 'COOKED_DISH', tableId: 'table_2', dishId: 'rd_astro_burger' }];

    spawnRocketWarning(sHit, 'table_2');
    sHit = consumeEvents(sHit).state;
    sHit = stepSimulation(sHit, OPENING_ROCKET_SEC + 0.1);
    const hitEvs = consumeEvents(sHit).events;

    expect(hitEvs.some((e) => e.type === 'ROCKET_HIT' && e.tableId === 'table_2')).toBe(true);
    expect(hitEvs.some((e) => e.type === 'SPILL_SPAWNED')).toBe(true);
    expect(sHit.hazards.spills.length).toBeGreaterThanOrEqual(1);
    expect(sHit.hazards.spills[0].kind).toBe('trash');
    expect(sHit.kitchen.stoveSlots[0].status).toBe('empty');
    expect(sHit.waitress.hands).toHaveLength(0);
    const victimAfter = sHit.parties.find((p) => p.id === victim.id)!;
    expect(victimAfter.state).toBe('READY_TO_ORDER');
    expect(victimAfter.orderedDishId).toBeNull();
    expect(victimAfter.hearts).toBeLessThan(2.1);
  });

  it('runs VIP Lola Paparazzi spawn/flash/despawn and 2-tap non-disruptive TAP_PAPARAZZI shoo', () => {
    let s = makeState('lagoon_luau_5');
    const lola = seatPartyDirectly(s, 'table_1', 'vip_lola', 'EATING', 3.0);

    // Advance past the wait -> Paparazzi spawns automatically
    s = stepSimulation(s, PAPARAZZI_SPAWN_INTERVAL_SEC * 2 + 0.1);
    expect(s.hazards.paparazzi).toHaveLength(1);
    expect(consumeEvents(s).events.some((e) => e.type === 'PAPARAZZI_SPAWNED')).toBe(true);

    // Queue Dizzy task & set action chain -> 2 non-disruptive taps shoo paparazzi WITHOUT disrupting Dizzy or chain!
    s = consumeEvents(s).state;
    s = dispatchAction(s, { type: 'TAP_COFFEE_STATION' });
    s.actionChain = {
      lastAction: 'PICK_UP_CHECK',
      streak: 4,
      maxStreakAchieved: 4,
      totalChainBonusPoints: 300,
    };
    const waitressTaskId = s.waitress.currentTask?.id;
    const papaId = s.hazards.paparazzi[0].id;

    s = dispatchAction(s, { type: 'TAP_PAPARAZZI', paparazziId: papaId });
    expect(s.hazards.paparazzi).toHaveLength(1);
    expect(s.hazards.paparazzi[0].tapsRemaining).toBe(1);

    s = dispatchAction(s, { type: 'TAP_PAPARAZZI', paparazziId: papaId });
    expect(s.hazards.paparazzi).toHaveLength(0);
    expect(consumeEvents(s).events.some((e) => e.type === 'PAPARAZZI_SHOOED')).toBe(true);
    expect(s.waitress.currentTask?.id).toBe(waitressTaskId);
    expect(s.actionChain.streak).toBe(4);

    // Unshooed Paparazzi flashes -0.5 heart after 9.5s
    const p2 = spawnPaparazziForVip(s, s.parties.find((p) => p.id === lola.id)!)!;
    expect(p2).not.toBeNull();
    // Lola also gets restless once her meal is over, so compare with the same wait undisturbed.
    const calm = cloneGameState(s);
    calm.hazards.paparazzi = [];
    const heartsBefore = stepSimulation(calm, OPENING_PAPARAZZI_SEC + 0.1).parties.find((p) => p.id === lola.id)!.hearts;
    s = stepSimulation(s, OPENING_PAPARAZZI_SEC + 0.1);
    expect(s.parties.find((p) => p.id === lola.id)!.hearts).toBeCloseTo(
      heartsBefore - PAPARAZZI_HEART_PENALTY,
      2,
    );
  });

  it('executes VIP Baron Von Crumb Boss Attacks (cancel + broken_heart + station_bomb + character_transform) & table wreck', () => {
    let s = makeState('moonbase_malt_5');
    // Isolate boss-attack behavior from unrelated scheduled waves/spills/rockets during 2-cooldown lock recovery
    s.nextWaveIndex = s.totalPlannedParties;
    s.nextSpillAtSec = 0;
    s.nextRocketAtSec = 0;
    const van = seatPartyDirectly(s, 'table_1', 'vip_baron_crumb', 'EATING', 3.0);
    const bystander = seatPartyDirectly(s, 'table_2', 'poppy', 'READING_MENU', 3.0);

    // 1. Non-disruptive mid-air cancel
    const atkCancel = spawnVipBossAttack(s, van, 'broken_heart')!;
    s = dispatchAction(s, { type: 'TAP_COFFEE_STATION' });
    s.actionChain = {
      lastAction: 'DELIVER_FOOD',
      streak: 3,
      maxStreakAchieved: 3,
      totalChainBonusPoints: 150,
    };
    const taskBefore = s.waitress.currentTask?.id;
    s = consumeEvents(s).state;
    s = dispatchAction(s, { type: 'TAP_BOSS_ATTACK', attackId: atkCancel.id });
    expect(s.hazards.bossAttacks).toHaveLength(0);
    expect(consumeEvents(s).events.some((e) => e.type === 'BOSS_ATTACK_CANCELLED')).toBe(true);
    expect(s.waitress.currentTask?.id).toBe(taskBefore);
    expect(s.actionChain.streak).toBe(3);

    // 2. Uncancelled broken_heart -> -1.0 heart on target party
    const atkHeart = spawnVipBossAttack(s, van, 'broken_heart')!;
    expect(atkHeart.targetId).toBe(bystander.id);
    s = stepSimulation(s, BOSS_ATTACK_FLIGHT_DURATION_SEC + 0.1);
    expect(s.parties.find((p) => p.id === bystander.id)!.hearts).toBeCloseTo(
      3.0 - BOSS_BROKEN_HEART_PENALTY,
      1,
    );

    // 3. Uncancelled station_bomb -> locks station for 2 cooldowns, syncs disabledStations, and recovers to 0
    const atkBomb = spawnVipBossAttack(s, van, 'station_bomb')!;
    const bombedStation = atkBomb.targetId as 'coffee' | 'podium' | 'jukebox' | 'snack';
    s = stepSimulation(s, BOSS_ATTACK_FLIGHT_DURATION_SEC + 0.1);
    expect(s.stations[bombedStation].disabledCooldowns).toBe(BOSS_STATION_BOMB_COOLDOWNS);
    expect(s.hazards.disabledStations[bombedStation]).toBeGreaterThan(0);

    const remainingLock = s.stations[bombedStation].disabledTimer;
    s = stepSimulation(s, remainingLock + 0.2);
    expect(s.stations[bombedStation].disabledTimer).toBe(0);
    expect(s.stations[bombedStation].disabledCooldowns).toBe(0);
    expect(s.hazards.disabledStations[bombedStation]).toBeUndefined();

    // 4. Uncancelled character_transform -> transforms non-VIP safely into tilly/dahlia/jinx (never fizz/mopsy)
    const bystanderLive = s.parties.find((p) => p.id === bystander.id)!;
    bystanderLive.state = 'READING_MENU';
    bystanderLive.stateTimer = 0;
    bystanderLive.stateDuration = 30;
    const atkTrans = spawnVipBossAttack(s, s.parties.find((p) => p.id === van.id)!, 'character_transform')!;
    expect(atkTrans).not.toBeNull();
    s = stepSimulation(s, BOSS_ATTACK_FLIGHT_DURATION_SEC + 0.1);
    const transformed = s.parties.find((p) => p.id === bystander.id)!;
    expect(transformed.transformedFrom).toBe('poppy');
    expect(['tilly', 'dahlia', 'jinx']).toContain(transformed.archetype);

    // 5. Heart-loss triggers Boss Attack on crossing 2.0 and wrecks table at <= 0.5
    const vanLive = s.parties.find((p) => p.id === van.id)!;
    applyPartyHeartDelta(s, vanLive, -1.2); // 3.0 -> 1.8 crosses 2.0
    expect(s.hazards.bossAttacks.length).toBeGreaterThanOrEqual(1);
    applyPartyHeartDelta(s, vanLive, -1.4); // 1.8 -> 0.4 crosses 0.5
    expect(s.tables[0].wreckedTimer).toBe(BARON_CRUMB_WRECK_DURATION_SEC);
  });

  it('activates Shift 14 Monochrome Power Outage exclusively on moonbase_malt_4 while keeping full Color Match scoring active', () => {
    const s14 = makeState('moonbase_malt_4');
    const s13 = makeState('moonbase_malt_3');
    const sEnd = makeState('endless_moonbase_malt');

    expect(s14.hazards.powerOutageActive).toBe(true);
    expect(s13.hazards.powerOutageActive).toBe(false);
    expect(sEnd.hazards.powerOutageActive).toBe(false);

    // Advance so 2 parties arrive and verify color match still scores & increments objective in the dark!
    let s = stepSimulation(s14, 15.0);
    const p1 = s.waitingQueueIds[0];
    // Pre-paint table_1 to match p1's colors so seating yields a color match in the dark
    const party1 = s.parties.find((p) => p.id === p1)!;
    s.tables[1].tableColors = Array.from(
      { length: s.tables[1].capacity },
      (_, idx) => party1.seatColors[idx] ?? null,
    );
    s.tables[1].colorStreak = 1;

    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: p1, tableId: 'table_2' });
    expect(s.colorChain.totalColorMatches).toBe(1);
    expect(s.breakdown.colorBonusPoints).toBeGreaterThan(0);
    expect(s.objective.current).toBe(1);
  });

  it('handles VIP Lola 2-Paparazzi walkout without mid-loop array-mutation crash', () => {
    // Subcase A: paparazzi[1] triggers Lola's walkout while paparazzi[0] is still in array
    let sA = makeState('lagoon_luau_5');
    sA.nextWaveIndex = sA.totalPlannedParties;
    sA.nextSpillAtSec = 0;
    const lolaA = seatPartyDirectly(sA, 'table_1', 'vip_lola', 'EATING', 0.3);
    const p0 = spawnPaparazziForVip(sA, lolaA)!;
    const p1 = spawnPaparazziForVip(sA, lolaA)!;
    p0.flashTimer = 3.0;
    p1.flashTimer = 0.02;

    expect(() => {
      sA = stepSimulation(sA, 0.05);
    }).not.toThrow();
    expect(sA.hazards.paparazzi).toHaveLength(0);
    expect(sA.walkouts).toBe(1);
    expect(sA.parties.find((p) => p.id === lolaA.id)?.state).toBe('WALKOUT_ANGRY');

    // Subcase B: paparazzi[0] triggers Lola's walkout while paparazzi[1] is also ready to flash
    let sB = makeState('lagoon_luau_5');
    sB.nextWaveIndex = sB.totalPlannedParties;
    sB.nextSpillAtSec = 0;
    const lolaB = seatPartyDirectly(sB, 'table_1', 'vip_lola', 'EATING', 0.3);
    const q0 = spawnPaparazziForVip(sB, lolaB)!;
    const q1 = spawnPaparazziForVip(sB, lolaB)!;
    q0.flashTimer = 0.02;
    q1.flashTimer = 0.02;

    expect(() => {
      sB = stepSimulation(sB, 0.05);
    }).not.toThrow();
    expect(sB.hazards.paparazzi).toHaveLength(0);
    expect(sB.walkouts).toBe(1);
  });

  it('enforces atomic walkout-#5 termination with zero score drift or post-SHIFT_ENDED events across spills+Moppo, dual rockets, and dual broken_heart attacks', () => {
    // (a) Stinking spill draining 2 critical tables + Moppo finishing mop on same 0.05s substep
    let sSpill = makeState('hustle_hash_4', { upgrades: { venue_helper: 1 } });
    sSpill.nextWaveIndex = sSpill.totalPlannedParties;
    sSpill.nextSpillAtSec = 0;
    sSpill.walkouts = 4;
    sSpill.breakdown.orderPoints = 1000;
    sSpill.breakdown.totalScore = 1000;
    sSpill.score = 1000;

    seatPartyDirectly(sSpill, 'table_1', 'poppy', 'EATING', 0.001); // (485, 360)
    seatPartyDirectly(sSpill, 'table_2', 'poppy', 'EATING', 0.001); // (835, 360)
    // Spill at (660, 360) is 175px <= 220px from BOTH table_1 and table_2
    sSpill.hazards.spills.push({
      id: 'spill_atomic',
      pos: { x: 660, y: 360 },
      radius: 28,
      ageSec: SPILL_STINK_DELAY_SEC,
      isStinking: true,
      nearTableId: 'table_1',
      claimedByHelper: true,
    });
    sSpill.stations.helper!.state = 'working';
    sSpill.stations.helper!.targetHazardId = 'spill_atomic';
    sSpill.stations.helper!.workTimer = 0.02;

    sSpill = stepSimulation(sSpill, 0.05);
    const spillEvents = consumeEvents(sSpill).events.map((e) => e.type);
    expect(sSpill.status).toBe('lost');
    expect(sSpill.walkouts).toBe(5);
    expect(sSpill.score).toBe(700);
    expect(sSpill.result?.score).toBe(sSpill.score);
    expect(sSpill.result?.walkouts).toBe(5);
    expect(spillEvents[spillEvents.length - 1]).toBe('SHIFT_ENDED');
    expect(spillEvents.filter((t) => t === 'PARTY_WALKOUT')).toHaveLength(1);
    expect(spillEvents).not.toContain('SPILL_CLEANED');

    // (b) Dual unshielded Rocket Blasts expiring on same 0.05s substep with 2 critical tables
    let sRock = makeState('moonbase_malt_1');
    sRock.nextWaveIndex = sRock.totalPlannedParties;
    sRock.nextSpillAtSec = 0;
    sRock.nextRocketAtSec = 0;
    sRock.walkouts = 4;
    sRock.breakdown.orderPoints = 1000;
    sRock.breakdown.totalScore = 1000;
    sRock.score = 1000;

    seatPartyDirectly(sRock, 'table_1', 'poppy', 'EATING', 0.3);
    seatPartyDirectly(sRock, 'table_2', 'poppy', 'EATING', 0.3);
    const r1 = spawnRocketWarning(sRock, 'table_1')!;
    const r2 = spawnRocketWarning(sRock, 'table_2')!;
    r1.timeRemaining = 0.02;
    r2.timeRemaining = 0.02;
    sRock = consumeEvents(sRock).state;

    sRock = stepSimulation(sRock, 0.05);
    const rockEvents = consumeEvents(sRock).events.map((e) => e.type);
    expect(sRock.status).toBe('lost');
    expect(sRock.walkouts).toBe(5);
    expect(sRock.score).toBe(700);
    expect(sRock.result?.score).toBe(sRock.score);
    expect(sRock.result?.walkouts).toBe(5);
    expect(rockEvents[rockEvents.length - 1]).toBe('SHIFT_ENDED');
    expect(rockEvents.filter((t) => t === 'PARTY_WALKOUT')).toHaveLength(1);

    // (c) Dual Baron Von Crumb broken_heart attacks impacting on same 0.05s substep on 2 critical parties
    let sBoss = makeState('moonbase_malt_5');
    sBoss.nextWaveIndex = sBoss.totalPlannedParties;
    sBoss.nextSpillAtSec = 0;
    sBoss.nextRocketAtSec = 0;
    sBoss.walkouts = 4;
    sBoss.breakdown.orderPoints = 1000;
    sBoss.breakdown.totalScore = 1000;
    sBoss.score = 1000;

    const van = seatPartyDirectly(sBoss, 'table_1', 'vip_baron_crumb', 'EATING', 3.0);
    const v1 = seatPartyDirectly(sBoss, 'table_2', 'poppy', 'EATING', 0.5);
    const v2 = seatPartyDirectly(sBoss, 'table_3', 'poppy', 'EATING', 0.5);
    const a1 = spawnVipBossAttack(sBoss, van, 'broken_heart')!;
    const a2 = spawnVipBossAttack(sBoss, van, 'broken_heart')!;
    a1.targetId = v1.id;
    a1.progress = 0.995;
    a2.targetId = v2.id;
    a2.progress = 0.995;
    sBoss = consumeEvents(sBoss).state;

    sBoss = stepSimulation(sBoss, 0.05);
    const bossEvents = consumeEvents(sBoss).events.map((e) => e.type);
    expect(sBoss.status).toBe('lost');
    expect(sBoss.walkouts).toBe(5);
    expect(sBoss.score).toBe(700);
    expect(sBoss.result?.score).toBe(sBoss.score);
    expect(sBoss.result?.walkouts).toBe(5);
    expect(bossEvents[bossEvents.length - 1]).toBe('SHIFT_ENDED');
    expect(bossEvents.filter((t) => t === 'PARTY_WALKOUT')).toHaveLength(1);
  });

  it('redirects Divert-O dynamically to the 2nd Rocket Blast when player taps Blast #1 after a 0.5s reaction delay', () => {
    let s = makeState('moonbase_malt_1', { upgrades: { venue_helper: 1 } });
    s.nextWaveIndex = s.totalPlannedParties;
    s.nextSpillAtSec = 0;
    s.nextRocketAtSec = 0;
    seatPartyDirectly(s, 'table_1', 'poppy', 'EATING', 3.0);
    seatPartyDirectly(s, 'table_4', 'poppy', 'EATING', 3.0);

    const w1 = spawnRocketWarning(s, 'table_4')!;
    const w2 = spawnRocketWarning(s, 'table_1')!;

    // Step 0.5s before player reacts -> Divert-O commits to w1 first
    s = stepSimulation(s, 0.5);
    expect(s.stations.helper?.state).toBe('moving_to_target');
    const initialDivertTarget = s.stations.helper!.targetHazardId!;
    const otherWarningId = initialDivertTarget === w1.id ? w2.id : w1.id;

    // Player taps the exact blast Divert-O was chasing!
    s = dispatchAction(s, { type: 'TAP_ROCKET_WARNING', rocketId: initialDivertTarget });
    s = stepSimulation(s, 0.05);
    // Divert-O immediately peels off to the other unshielded blast!
    expect(s.stations.helper?.targetHazardId).toBe(otherWarningId);

    // Finish warning window -> BOTH blasts shielded with zero hits!
    s = stepSimulation(s, OPENING_ROCKET_SEC);
    const evs = consumeEvents(s).events;
    expect(evs.filter((e) => e.type === 'ROCKET_HIT')).toHaveLength(0);
    const shielded = evs.filter((e) => e.type === 'ROCKET_SHIELDED');
    expect(shielded).toHaveLength(2);
    expect(shielded.some((e) => e.type === 'ROCKET_SHIELDED' && !e.byHelper)).toBe(true);
    expect(shielded.some((e) => e.type === 'ROCKET_SHIELDED' && e.byHelper)).toBe(true);
  });

  it('normalizes tableSizePenaltyActive & coursesRemaining on character_transform and excludes Fizz/JINX_ESCAPING', () => {
    // 1. Otto on disliked 2-top clears tableSizePenaltyActive upon transform
    let sKlaus = makeState('moonbase_malt_5');
    sKlaus.nextWaveIndex = sKlaus.totalPlannedParties;
    sKlaus.nextSpillAtSec = 0;
    sKlaus.nextRocketAtSec = 0;
    const van = seatPartyDirectly(sKlaus, 'table_2', 'vip_baron_crumb', 'EATING', 3.0);
    const otto = seatPartyDirectly(sKlaus, 'table_1', 'otto', 'READING_MENU', 2.0); // table_1 is 2-top
    otto.tableSizePenaltyActive = true;

    const atk = spawnVipBossAttack(sKlaus, van, 'character_transform')!;
    expect(atk).not.toBeNull();
    expect(atk.targetId).toBe(otto.id);

    sKlaus = stepSimulation(sKlaus, BOSS_ATTACK_FLIGHT_DURATION_SEC);
    const ottoAfter = sKlaus.parties.find((p) => p.id === otto.id)!;
    expect(ottoAfter.transformedFrom).toBe('otto');
    expect(['tilly', 'dahlia', 'jinx']).toContain(ottoAfter.archetype);
    expect(ottoAfter.tableSizePenaltyActive).toBe(false);

    // 2. Fizz Malone (coffeeOnly, defaultCourses=2) is excluded from transformCandidates
    const sShakes = makeState('moonbase_malt_5');
    sShakes.nextWaveIndex = sShakes.totalPlannedParties;
    const van2 = seatPartyDirectly(sShakes, 'table_2', 'vip_baron_crumb', 'EATING', 3.0);
    const fizz = seatPartyDirectly(sShakes, 'table_1', 'fizz', 'READY_TO_ORDER', 3.0);
    fizz.coursesRemaining = 2;
    expect(spawnVipBossAttack(sShakes, van2, 'character_transform')).toBeNull();

    // Even if an in-flight transform targets a 2-course party, coursesRemaining clamps to 1
    const sClamp = makeState('moonbase_malt_5');
    sClamp.nextWaveIndex = sClamp.totalPlannedParties;
    sClamp.nextSpillAtSec = 0;
    sClamp.nextRocketAtSec = 0;
    const van3 = seatPartyDirectly(sClamp, 'table_2', 'vip_baron_crumb', 'EATING', 3.0);
    const multi = seatPartyDirectly(sClamp, 'table_1', 'poppy', 'READY_TO_ORDER', 3.0);
    multi.coursesRemaining = 2;
    const atkClamp = spawnVipBossAttack(sClamp, van3, 'character_transform')!;
    expect(atkClamp).not.toBeNull();
    const sClampAfter = stepSimulation(sClamp, BOSS_ATTACK_FLIGHT_DURATION_SEC);
    expect(sClampAfter.parties.find((p) => p.id === multi.id)!.coursesRemaining).toBe(1);

    // 3. Party transitioning to JINX_ESCAPING mid-flight is NOT transformed on impact
    let sEsc = makeState('moonbase_malt_5');
    sEsc.nextWaveIndex = sEsc.totalPlannedParties;
    sEsc.nextSpillAtSec = 0;
    sEsc.nextRocketAtSec = 0;
    const van4 = seatPartyDirectly(sEsc, 'table_2', 'vip_baron_crumb', 'EATING', 3.0);
    const jinx = seatPartyDirectly(sEsc, 'table_1', 'jinx', 'READING_MENU', 3.0);
    const atkEsc = spawnVipBossAttack(sEsc, van4, 'character_transform')!;
    atkEsc.progress = 0.99;
    jinx.state = 'JINX_ESCAPING';
    jinx.stateDuration = 4.0;
    sEsc = stepSimulation(sEsc, 0.05);
    const jinxAfter = sEsc.parties.find((p) => p.id === jinx.id)!;
    expect(jinxAfter.archetype).toBe('jinx');
    expect(jinxAfter.transformedFrom).toBeNull();
  });

  it('restores spilled course on unshielded Rocket Blast hitting VIP Marguerite while EATING Course 1', () => {
    let s = makeState('moonbase_malt_1');
    s.nextWaveIndex = s.totalPlannedParties;
    s.nextSpillAtSec = 0;
    s.nextRocketAtSec = 0;

    // VIP Marguerite (defaultCourses = 2) currently EATING Course 1 -> coursesRemaining === 1
    const marguerite = seatPartyDirectly(s, 'table_1', 'vip_marguerite', 'EATING', 3.0);
    marguerite.coursesRemaining = 1;
    // Regular party in READY_FOR_CHECK -> coursesRemaining === 0
    const doneParty = seatPartyDirectly(s, 'table_2', 'poppy', 'READY_FOR_CHECK', 3.0);
    doneParty.coursesRemaining = 0;

    spawnRocketWarning(s, 'table_1');
    spawnRocketWarning(s, 'table_2');
    s = stepSimulation(s, OPENING_ROCKET_SEC);

    const margueriteAfter = s.parties.find((p) => p.id === marguerite.id)!;
    expect(margueriteAfter.state).toBe('READY_TO_ORDER');
    expect(margueriteAfter.coursesRemaining).toBe(2); // Course 1 spilled -> restored to 2!

    const doneAfter = s.parties.find((p) => p.id === doneParty.id)!;
    expect(doneAfter.state).toBe('READY_TO_ORDER');
    expect(doneAfter.coursesRemaining).toBe(1);
  });

  it('fires exact-duration float64 hazard boundaries cleanly (6.0s spill stink, 8.5s rocket, 9.5s paparazzi, 4.5s boss attack)', () => {
    // 1. Spill stink exact 6.0s (bulk + 120 x 0.05s)
    const makeSpillState = (): GameState => {
      const s = makeState('hustle_hash_4');
      s.nextWaveIndex = s.totalPlannedParties;
      s.nextSpillAtSec = 0;
      seatPartyDirectly(s, 'table_4', 'poppy', 'EATING', 3.0); // keep shift active without interfering with spill
      s.hazards.spills.push({
        id: 'spill_exact',
        pos: { x: 485, y: 462 },
        radius: 28,
        ageSec: 0,
        isStinking: false,
        nearTableId: 'table_1',
        claimedByHelper: false,
      });
      return s;
    };
    expect(stepSimulation(makeSpillState(), SPILL_STINK_DELAY_SEC).hazards.spills[0].isStinking).toBe(true);
    let sSpillInc = makeSpillState();
    for (let i = 0; i < 120; i++) sSpillInc = stepSimulation(sSpillInc, 0.05);
    expect(sSpillInc.hazards.spills[0].isStinking).toBe(true);

    // 2. Rocket warning exact 8.5s (bulk + 170 x 0.05s)
    const makeRocketState = (): GameState => {
      const s = makeState('moonbase_malt_1');
      s.nextWaveIndex = s.totalPlannedParties;
      s.nextSpillAtSec = 0;
      s.nextRocketAtSec = 0;
      seatPartyDirectly(s, 'table_1', 'poppy', 'EATING', 3.0);
      spawnRocketWarning(s, 'table_1');
      return consumeEvents(s).state;
    };
    expect(
      consumeEvents(stepSimulation(makeRocketState(), OPENING_ROCKET_SEC)).events.some(
        (e) => e.type === 'ROCKET_HIT',
      ),
    ).toBe(true);
    let sRockInc = makeRocketState();
    for (let i = 0; i < Math.round(OPENING_ROCKET_SEC / 0.05); i++) sRockInc = stepSimulation(sRockInc, 0.05);
    expect(consumeEvents(sRockInc).events.some((e) => e.type === 'ROCKET_HIT')).toBe(true);

    // 3. Paparazzi flash exact 9.5s (bulk + 190 x 0.05s)
    const makePapaState = (): GameState => {
      const s = makeState('lagoon_luau_5');
      s.nextWaveIndex = s.totalPlannedParties;
      s.nextSpillAtSec = 0;
      const lola = seatPartyDirectly(s, 'table_1', 'vip_lola', 'EATING', 3.0);
      spawnPaparazziForVip(s, lola);
      return s;
    };
    expect(
      stepSimulation(makePapaState(), OPENING_PAPARAZZI_SEC).parties[0].hearts,
    ).toBeCloseTo(3.0 - PAPARAZZI_HEART_PENALTY, 2);
    let sPapaInc = makePapaState();
    for (let i = 0; i < Math.round(OPENING_PAPARAZZI_SEC / 0.05); i++) sPapaInc = stepSimulation(sPapaInc, 0.05);
    expect(sPapaInc.parties[0].hearts).toBeCloseTo(3.0 - PAPARAZZI_HEART_PENALTY, 2);

    // 4. Boss attack exact 4.5s (bulk + 90 x 0.05s)
    const makeBossState = (): GameState => {
      const s = makeState('moonbase_malt_5');
      s.nextWaveIndex = s.totalPlannedParties;
      s.nextSpillAtSec = 0;
      s.nextRocketAtSec = 0;
      const van = seatPartyDirectly(s, 'table_1', 'vip_baron_crumb', 'EATING', 3.0);
      seatPartyDirectly(s, 'table_2', 'poppy', 'EATING', 3.0);
      spawnVipBossAttack(s, van, 'broken_heart');
      return consumeEvents(s).state;
    };
    expect(
      consumeEvents(stepSimulation(makeBossState(), BOSS_ATTACK_FLIGHT_DURATION_SEC)).events.some(
        (e) => e.type === 'BOSS_ATTACK_HIT',
      ),
    ).toBe(true);
    let sBossInc = makeBossState();
    for (let i = 0; i < 90; i++) sBossInc = stepSimulation(sBossInc, 0.05);
    expect(consumeEvents(sBossInc).events.some((e) => e.type === 'BOSS_ATTACK_HIT')).toBe(true);
  });

  it('preserves routine tasks ahead of TAP_ROCKET_WARNING during Gus chat and active cross-diner DROP_ORDER_WHEEL while enforcing MAX_WAITRESS_ACTION_QUEUE', () => {
    // 1. moonbase_malt_1 Gus Gobble 1.5s chat taskTimer + queued DROP_ORDER_WHEEL + TAP_ROCKET_WARNING at t=22s
    let sGus = makeState('moonbase_malt_1', { seed: 1023 });
    sGus.nextWaveIndex = sGus.totalPlannedParties;
    sGus.nextSpillAtSec = 0;
    sGus.nextRocketAtSec = 0;
    const gus = seatPartyDirectly(sGus, 'table_2', 'gus', 'READY_TO_ORDER', 3.0);
    const table2 = sGus.tables.find((t) => t.id === 'table_2')!;
    sGus.waitress.pos = { ...table2.servicePos };
    sGus.elapsedSec = 21.0;

    // Take Gus's order -> triggers 1.5s chat delay (taskTimer > 0) and holds ORDER_TICKET
    sGus = dispatchAction(sGus, { type: 'TAP_TABLE', tableId: 'table_2' });
    sGus = stepSimulation(sGus, 0.05);
    expect(sGus.waitress.taskTimer).toBeGreaterThan(1.0);
    expect(sGus.waitress.hands.some((h) => h.kind === 'ORDER_TICKET' && h.tableId === 'table_2')).toBe(true);

    // Player immediately taps Order Wheel while Gus is still chatting
    sGus = dispatchAction(sGus, { type: 'TAP_ORDER_WHEEL' });
    expect(sGus.waitress.queue.map((q) => q.actionType)).toEqual(['DROP_ORDER_WHEEL']);

    // Advance to t=22.0s (Gus still has ~0.5s chat remaining) and spawn rocket blast on table_2
    sGus = stepSimulation(sGus, 0.95);
    expect(sGus.waitress.taskTimer).toBeGreaterThan(0.2);
    const wGus = spawnRocketWarning(sGus, 'table_2')!;
    sGus = consumeEvents(sGus).state;

    // A warning tapped after the order wheel stays behind it.
    sGus = dispatchAction(sGus, { type: 'TAP_ROCKET_WARNING', rocketId: wGus.id });
    expect(sGus.waitress.queue.map((q) => q.actionType)).toEqual(['DROP_ORDER_WHEEL', 'SHIELD_ROCKET']);

    // The ticket must post first, then Dizzy reaches the nearest side of the booth.
    sGus = stepSimulation(sGus, OPENING_ROCKET_SEC + 0.5);
    const gusEvs = consumeEvents(sGus).events;
    expect(gusEvs.some((e) => e.type === 'ROCKET_SHIELDED' && e.tableId === 'table_2' && !e.byHelper)).toBe(true);
    expect(gusEvs.some((e) => e.type === 'ROCKET_HIT')).toBe(false);
    expect(sGus.waitress.hands.some((h) => h.kind === 'ORDER_TICKET')).toBe(false);
    expect(
      sGus.kitchen.stoveSlots.some((slot) => slot.tableId === 'table_2' && slot.status === 'cooking') ||
        sGus.kitchen.passSlots.some((slot) => slot.tableId === 'table_2' && slot.dishId !== null),
    ).toBe(true);
    void gus;

    // 2. Active cross-diner currentTask = DROP_ORDER_WHEEL (no Gus chat) + TAP_ROCKET_WARNING
    let sCross = makeState('moonbase_malt_1', { seed: 1023 });
    sCross.nextWaveIndex = sCross.totalPlannedParties;
    sCross.nextSpillAtSec = 0;
    sCross.nextRocketAtSec = 0;
    seatPartyDirectly(sCross, 'table_3', 'poppy', 'WAITING_FOR_FOOD', 3.0);
    const t3 = sCross.tables.find((t) => t.id === 'table_3')!;
    sCross.waitress.pos = { ...t3.servicePos };
    sCross.waitress.hands = [{ kind: 'ORDER_TICKET', tableId: 'table_3', dishId: 'rd_astro_burger', tableNumber: 3 }];

    // Start walking cross-diner toward Order Wheel
    sCross = dispatchAction(sCross, { type: 'TAP_ORDER_WHEEL' });
    sCross = stepSimulation(sCross, 0.5); // mid-walk away from table_3
    expect(sCross.waitress.currentTask?.actionType).toBe('DROP_ORDER_WHEEL');
    expect(sCross.waitress.taskTimer).toBe(0);

    const wCross = spawnRocketWarning(sCross, 'table_3')!;
    sCross = consumeEvents(sCross).state;

    // A warning cannot cut in front of a walk already in progress.
    const orderTrip = sCross.waitress.currentTask;
    sCross = dispatchAction(sCross, { type: 'TAP_ROCKET_WARNING', rocketId: wCross.id });
    expect(sCross.waitress.currentTask).toEqual(orderTrip);
    expect(sCross.waitress.queue).toMatchObject([{ actionType: 'SHIELD_ROCKET', targetId: wCross.id }]);

    // Reach both stations before the rocket lands.
    sCross = stepSimulation(sCross, OPENING_ROCKET_SEC + 0.5);
    const crossEvs = consumeEvents(sCross).events;
    expect(crossEvs.some((e) => e.type === 'ROCKET_SHIELDED' && e.tableId === 'table_3' && !e.byHelper)).toBe(true);
    expect(crossEvs.some((e) => e.type === 'ROCKET_HIT')).toBe(false);
    expect(sCross.waitress.hands.some((h) => h.kind === 'ORDER_TICKET')).toBe(false);
    expect(
      sCross.kitchen.stoveSlots.some((slot) => slot.tableId === 'table_3' && slot.status === 'cooking') ||
        sCross.kitchen.passSlots.some((slot) => slot.tableId === 'table_3' && slot.dishId !== null),
    ).toBe(true);

    // 3. MAX_WAITRESS_ACTION_QUEUE cap enforcement (both active walk and busy timer)
    let sFull = makeState('moonbase_malt_1', { seed: 1023 });
    sFull.nextWaveIndex = sFull.totalPlannedParties;
    sFull.nextSpillAtSec = 0;
    sFull.nextRocketAtSec = 0;
    seatPartyDirectly(sFull, 'table_1', 'poppy', 'EATING', 3.0);
    const wFull = spawnRocketWarning(sFull, 'table_1')!;
    sFull.waitress.currentTask = {
      id: 'act_cur',
      actionType: 'DROP_DISH_BIN',
      targetId: 'dish_bin',
      targetPos: { ...sFull.stations.dishBin.servicePos },
    };
    sFull.waitress.queue = Array.from({ length: MAX_WAITRESS_ACTION_QUEUE }, (_, idx) => ({
      id: `act_fill_${idx}`,
      actionType: 'DROP_DISH_BIN',
      targetId: 'dish_bin',
      targetPos: { ...sFull.stations.dishBin.servicePos },
    }));
    sFull = consumeEvents(sFull).state;

    // Case A (walking routine task with full queue): rejected with queue_full
    sFull = dispatchAction(sFull, { type: 'TAP_ROCKET_WARNING', rocketId: wFull.id });
    expect(sFull.waitress.queue).toHaveLength(MAX_WAITRESS_ACTION_QUEUE);
    expect(sFull.waitress.currentTask?.id).toBe('act_cur');
    expect(
      consumeEvents(sFull).events.some((e) => e.type === 'ACTION_REJECTED' && e.reason === 'queue_full'),
    ).toBe(true);

    // Case C (taskTimer > 0 with full queue): also rejected with queue_full
    sFull = consumeEvents(sFull).state;
    sFull.waitress.currentTask = null;
    sFull.waitress.taskTimer = 1.0;
    sFull = dispatchAction(sFull, { type: 'TAP_ROCKET_WARNING', rocketId: wFull.id });
    expect(sFull.waitress.queue).toHaveLength(MAX_WAITRESS_ACTION_QUEUE);
    expect(
      consumeEvents(sFull).events.some((e) => e.type === 'ACTION_REJECTED' && e.reason === 'queue_full'),
    ).toBe(true);
  });

  it('prefers non-READY_FOR_CHECK guests for broken_heart and keeps airborne Boss Attacks tappable or harmlessly fizzling when a target leaves mid-flight', () => {
    // 1. Target priority: prefers non-READY_FOR_CHECK seated guests over READY_FOR_CHECK guests
    for (let seed = 1; seed <= 12; seed++) {
      const sPref = makeState('moonbase_malt_5', { seed });
      sPref.nextWaveIndex = sPref.totalPlannedParties;
      const van = seatPartyDirectly(sPref, 'table_3', 'vip_baron_crumb', 'EATING', 3.0);
      seatPartyDirectly(sPref, 'table_1', 'poppy', 'READY_FOR_CHECK', 3.0);
      const activeGuest = seatPartyDirectly(sPref, 'table_2', 'tilly', 'EATING', 3.0);

      const atk = spawnVipBossAttack(sPref, van, 'broken_heart')!;
      expect(atk).not.toBeNull();
      expect(atk.targetId).toBe(activeGuest.id);
    }

    // Fallback: targets READY_FOR_CHECK when it is the ONLY seated party
    const sFallback = makeState('moonbase_malt_5', { seed: 1029 });
    sFallback.nextWaveIndex = sFallback.totalPlannedParties;
    const vanFb = seatPartyDirectly(sFallback, 'table_3', 'vip_baron_crumb', 'EATING', 3.0);
    const onlyCheck = seatPartyDirectly(sFallback, 'table_1', 'poppy', 'READY_FOR_CHECK', 3.0);
    const atkFb = spawnVipBossAttack(sFallback, vanFb, 'broken_heart')!;
    expect(atkFb).not.toBeNull();
    expect(atkFb.targetId).toBe(onlyCheck.id);

    // 2A. Check collected mid-flight -> airborne attack stays alive & tappable for +50 BOSS_ATTACK_CANCELLED
    let sCancel = makeState('moonbase_malt_5', { seed: 1029 });
    sCancel.nextWaveIndex = sCancel.totalPlannedParties;
    sCancel.nextSpillAtSec = 0;
    sCancel.nextRocketAtSec = 0;
    const vanC = seatPartyDirectly(sCancel, 'table_3', 'vip_baron_crumb', 'EATING', 3.0);
    const checkGuestC = seatPartyDirectly(sCancel, 'table_1', 'poppy', 'READY_FOR_CHECK', 3.0);
    const table1C = sCancel.tables.find((t) => t.id === 'table_1')!;
    sCancel.waitress.pos = { ...table1C.servicePos };

    const atkC = spawnVipBossAttack(sCancel, vanC, 'broken_heart')!;
    expect(atkC.targetId).toBe(checkGuestC.id);
    sCancel = stepSimulation(sCancel, 0.5);
    const frozenTargetPos = { ...sCancel.hazards.bossAttacks[0].targetPos };

    // Collect check while attack is airborne -> guest enters PAID_LEAVING, attack remains airborne!
    sCancel = dispatchAction(sCancel, { type: 'TAP_TABLE', tableId: 'table_1' });
    sCancel = stepSimulation(sCancel, 0.5);
    expect(sCancel.parties.find((p) => p.id === checkGuestC.id)?.state).toBe('PAID_LEAVING');
    expect(sCancel.hazards.bossAttacks).toHaveLength(1);
    expect(sCancel.hazards.bossAttacks[0].id).toBe(atkC.id);
    expect(sCancel.hazards.bossAttacks[0].targetPos).toEqual(frozenTargetPos);

    // Tapping the airborne attack awards +50 and emits BOSS_ATTACK_CANCELLED
    const scoreBeforeCancel = sCancel.score;
    sCancel = consumeEvents(sCancel).state;
    sCancel = dispatchAction(sCancel, { type: 'TAP_BOSS_ATTACK', attackId: atkC.id });
    expect(sCancel.hazards.bossAttacks).toHaveLength(0);
    expect(sCancel.score).toBe(scoreBeforeCancel + HAZARD_INTERRUPT_BONUS_POINTS);
    expect(
      consumeEvents(sCancel).events.some(
        (e) => e.type === 'BOSS_ATTACK_CANCELLED' && e.attackId === atkC.id && e.points === HAZARD_INTERRUPT_BONUS_POINTS,
      ),
    ).toBe(true);

    // 2B. Check collected mid-flight & NOT tapped -> flies to progress=1 and fizzles harmlessly with ZERO BOSS_ATTACK_HIT
    let sFizzle = makeState('moonbase_malt_5', { seed: 1029 });
    sFizzle.nextWaveIndex = sFizzle.totalPlannedParties;
    sFizzle.nextSpillAtSec = 0;
    sFizzle.nextRocketAtSec = 0;
    const vanF = seatPartyDirectly(sFizzle, 'table_3', 'vip_baron_crumb', 'EATING', 3.0);
    const checkGuestF = seatPartyDirectly(sFizzle, 'table_1', 'poppy', 'READY_FOR_CHECK', 3.0);
    const table1F = sFizzle.tables.find((t) => t.id === 'table_1')!;
    sFizzle.waitress.pos = { ...table1F.servicePos };

    const atkF = spawnVipBossAttack(sFizzle, vanF, 'broken_heart')!;
    sFizzle = stepSimulation(sFizzle, 0.5);
    sFizzle = dispatchAction(sFizzle, { type: 'TAP_TABLE', tableId: 'table_1' });
    sFizzle = stepSimulation(sFizzle, 0.3);
    expect(sFizzle.parties.find((p) => p.id === checkGuestF.id)?.state).toBe('PAID_LEAVING');
    expect(sFizzle.hazards.bossAttacks).toHaveLength(1);
    expect(sFizzle.hazards.bossAttacks[0].id).toBe(atkF.id);

    sFizzle = consumeEvents(sFizzle).state;
    const heartsBeforeFizzle = sFizzle.parties.find((p) => p.id === checkGuestF.id)?.hearts ?? 3.0;
    sFizzle = stepSimulation(sFizzle, BOSS_ATTACK_FLIGHT_DURATION_SEC);
    expect(sFizzle.hazards.bossAttacks).toHaveLength(0);
    const fizzleEvs = consumeEvents(sFizzle).events;
    expect(fizzleEvs.some((e) => e.type === 'BOSS_ATTACK_HIT')).toBe(false);
    expect(sFizzle.walkouts).toBe(0);
    const guestAfterFizzle = sFizzle.parties.find((p) => p.id === checkGuestF.id);
    if (guestAfterFizzle) {
      expect(guestAfterFizzle.hearts).toBe(heartsBeforeFizzle);
    }
  });

  it('handles simultaneous Spill + Dirty Booth at table_1.servicePos and Moppo retargetSpillHelper redirect to 2nd unclaimed spill', () => {
    // Subcase A: Simultaneous Spill + Dirty Booth at table_1.servicePos
    let sSimul = makeState('hustle_hash_4', { seed: 97001 });
    sSimul.nextWaveIndex = sSimul.totalPlannedParties;
    sSimul.nextSpillAtSec = 0;
    // Keep shift active with a seated guest at table_4
    seatPartyDirectly(sSimul, 'table_4', 'poppy', 'EATING', 3.0);
    const t1 = sSimul.tables.find((t) => t.id === 'table_1')!;
    t1.cleanState = 'dirty';
    t1.dirtyDishCount = 2;
    sSimul.hazards.spills.push({
      id: 'spill_at_service',
      pos: { ...t1.servicePos },
      radius: 28,
      ageSec: 0,
      isStinking: false,
      nearTableId: 'table_1',
      claimedByHelper: false,
    });
    sSimul.waitress.pos = { x: t1.servicePos.x - 90, y: t1.servicePos.y };

    sSimul = consumeEvents(sSimul).state;
    sSimul = dispatchAction(sSimul, { type: 'TAP_SPILL', spillId: 'spill_at_service' });
    sSimul = dispatchAction(sSimul, { type: 'TAP_TABLE', tableId: 'table_1' });
    sSimul = stepSimulation(sSimul, 4.5);
    const evs = consumeEvents(sSimul).events;
    expect(evs.some((e) => e.type === 'SPILL_CLEANED')).toBe(true);
    expect(evs.some((e) => e.type === 'DISHES_CLEARED' && e.tableId === 'table_1')).toBe(true);
    expect(sSimul.hazards.spills).toHaveLength(0);
    expect(sSimul.tables.find((t) => t.id === 'table_1')!.cleanState).toBe('clean');

    // Subcase B: retargetSpillHelper redirects Moppo straight to unclaimed Spill #2 when Dizzy cleans Spill #1
    let sRetarget = makeState('hustle_hash_4', {
      seed: 97002,
      upgrades: { venue_helper: 1 },
    });
    sRetarget.nextWaveIndex = sRetarget.totalPlannedParties;
    sRetarget.nextSpillAtSec = 0;
    seatPartyDirectly(sRetarget, 'table_4', 'poppy');
    const spill1 = {
      id: 'spill_first',
      pos: { x: 420, y: 420 },
      radius: 28,
      ageSec: 0,
      isStinking: false,
      nearTableId: null,
      claimedByHelper: true,
    };
    const spill2 = {
      id: 'spill_second',
      pos: { x: 760, y: 520 },
      radius: 28,
      ageSec: 0,
      isStinking: false,
      nearTableId: null,
      claimedByHelper: false,
    };
    sRetarget.hazards.spills.push(spill1, spill2);
    const moppo = sRetarget.stations.helper!;
    moppo.state = 'moving_to_target';
    moppo.targetHazardId = spill1.id;
    moppo.pos = { x: 950, y: 500 };

    // Dizzy taps and cleans spill1 right under her feet
    sRetarget.waitress.pos = { x: spill1.pos.x, y: spill1.pos.y };
    sRetarget = dispatchAction(sRetarget, { type: 'TAP_SPILL', spillId: spill1.id });
    sRetarget = stepSimulation(sRetarget, 0.05);

    expect(sRetarget.hazards.spills.map((sp) => sp.id)).toEqual(['spill_first', 'spill_second']);
    expect(sRetarget.stations.helper!.state).toBe('moving_to_target');
    expect(sRetarget.stations.helper!.targetHazardId).toBe('spill_second');
    expect(sRetarget.hazards.spills[1].claimedByHelper).toBe(true);
    sRetarget = stepSimulation(sRetarget, 4);
    expect(sRetarget.hazards.spills).toHaveLength(0);
    expect(consumeEvents(sRetarget).events.filter(e => e.type === 'SPILL_CLEANED')).toHaveLength(2);
  });

  it('unshielded Rocket Blast restores Fizz Malone coursesRemaining cleanly from EATING Coffee #1 (2) and READY_FOR_CHECK (1), and broken_heart handles WALKING_TO_TABLE walkout', () => {
    // Subcase A: Unshielded Rocket Blast hits Fizz while EATING Coffee #1 (coursesRemaining 1 -> restored to 2)
    let sEat = makeState('moonbase_malt_1', { seed: 97003 });
    sEat.nextWaveIndex = sEat.totalPlannedParties;
    sEat.nextSpillAtSec = 0;
    sEat.nextRocketAtSec = 0;
    const fizzEat = seatPartyDirectly(sEat, 'table_1', 'fizz', 'EATING', 3.0);
    fizzEat.coursesRemaining = 1; // Eating Coffee #1, 1 more coffee remaining after
    const wEat = spawnRocketWarning(sEat)!;
    expect(wEat.tableId).toBe('table_1');
    sEat = stepSimulation(sEat, OPENING_ROCKET_SEC + 0.1);
    const fizzEatAfter = sEat.parties.find((p) => p.id === fizzEat.id)!;
    expect(fizzEatAfter.state).toBe('READY_TO_ORDER');
    expect(fizzEatAfter.coursesRemaining).toBe(2);

    // Subcase B: Unshielded Rocket Blast hits Fizz while READY_FOR_CHECK (coursesRemaining 0 -> restored to 1)
    let sCheck = makeState('moonbase_malt_1', { seed: 97004 });
    sCheck.nextWaveIndex = sCheck.totalPlannedParties;
    sCheck.nextSpillAtSec = 0;
    sCheck.nextRocketAtSec = 0;
    const fizzChk = seatPartyDirectly(sCheck, 'table_1', 'fizz', 'READY_FOR_CHECK', 3.0);
    fizzChk.coursesRemaining = 0;
    const wChk = spawnRocketWarning(sCheck)!;
    expect(wChk.tableId).toBe('table_1');
    sCheck = stepSimulation(sCheck, OPENING_ROCKET_SEC + 0.1);
    const fizzChkAfter = sCheck.parties.find((p) => p.id === fizzChk.id)!;
    expect(fizzChkAfter.state).toBe('READY_TO_ORDER');
    expect(fizzChkAfter.coursesRemaining).toBe(1);

    // Subcase C: broken_heart boss attack targets waiting guest who gets seated mid-flight -> impacts while WALKING_TO_TABLE
    let sWalk = makeState('moonbase_malt_5', { seed: 97005 });
    sWalk.nextWaveIndex = sWalk.totalPlannedParties;
    sWalk.nextSpillAtSec = 0;
    sWalk.nextRocketAtSec = 0;
    const van = seatPartyDirectly(sWalk, 'table_3', 'vip_baron_crumb', 'EATING', 3.0);
    const walker = seatPartyDirectly(sWalk, 'table_1', 'poppy', 'READING_MENU', 0.8);
    // Place walker in waiting line first so broken_heart locks on, then seat them mid-flight into WALKING_TO_TABLE
    sWalk.tables.find((t) => t.id === 'table_1')!.occupiedByPartyId = null;
    walker.assignedTableId = null;
    walker.coursesRemaining = 1;
    walker.state = 'WAITING_IN_LINE';
    walker.queueSlot = 0;
    walker.pos = { x: 95, y: 260 };
    walker.targetPos = { x: 95, y: 260 };
    sWalk.waitingQueueIds = [walker.id];

    const atk = spawnVipBossAttack(sWalk, van, 'broken_heart')!;
    expect(atk).not.toBeNull();
    expect(atk.targetId).toBe(walker.id);

    // Advance most of flight, then seat walker at far table_2 so they are WALKING_TO_TABLE on impact
    sWalk = stepSimulation(sWalk, BOSS_ATTACK_FLIGHT_DURATION_SEC - 0.15);
    sWalk = dispatchAction(sWalk, { type: 'SEAT_PARTY', partyId: walker.id, tableId: 'table_2' });
    expect(sWalk.parties.find((p) => p.id === walker.id)?.state).toBe('WALKING_TO_TABLE');

    sWalk = stepSimulation(sWalk, 0.25);
    expect(sWalk.walkouts).toBe(1);
    const t5After = sWalk.tables.find((t) => t.id === 'table_2')!;
    expect(t5After.occupiedByPartyId).toBeNull();
    expect(t5After.cleanState).toBe('clean');
    const walkerAfter = sWalk.parties.find((p) => p.id === walker.id);
    if (walkerAfter) {
      expect(walkerAfter.state).toBe('WALKOUT_ANGRY');
      expect(walkerAfter.assignedTableId).toBeNull();
    }
  });
});

