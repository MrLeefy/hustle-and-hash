import { describe, expect, it } from 'vitest';
import { platePose } from '../../src/renderer/platePose';
import { hitTestWorld } from '../../src/renderer/hitTest';
import {
  DEFAULT_VENUE_DECOR,
  DEFAULT_VENUE_UPGRADES,
  MARLOWE_JUKEBOX_HEART_PENALTY,
  VENUE_LAYOUTS,
} from '../../src/data';
import type { CustomerArchetypeId, CustomerParty, GameState, SeatColor, VenueId } from '../../src/types';
import {
  applyPartyHeartDelta,
  applyStationBomb,
  consumeEvents,
  createInitialState,
  dispatchAction,
  insertPartyIntoWaitingQueue,
  stepSimulation,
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
  },
): GameState {
  const venueId: VenueId = levelId.includes('lagoon_luau')
    ? 'lagoon_luau'
    : levelId.includes('moonbase_malt')
      ? 'moonbase_malt'
      : 'hustle_hash';
  return createInitialState({
    levelId,
    seed: 404,
    upgrades: { ...DEFAULT_VENUE_UPGRADES, ...opts?.upgrades },
    decor: { ...DEFAULT_VENUE_DECOR[venueId] },
    activeBoosts: opts?.activeBoosts ?? [],
    equippedHat: opts?.equippedHat ?? 'none',
  });
}

function addSeatedParty(
  state: GameState,
  tableId: string,
  archetype: CustomerArchetypeId,
  partyState: CustomerParty['state'],
  snackRequested = false,
): CustomerParty {
  const table = state.tables.find((t) => t.id === tableId)!;
  const id = `party_${state.nextEntitySeq++}`;
  const party: CustomerParty = {
    id,
    archetype,
    isVip: false,
    size: 2,
    seatColors: ['red', 'red'],
    hearts: 2.0,
    maxHearts: 3.0,
    blueHearts: false,
    moodTier: 'neutral',
    state: partyState,
    stateTimer: 0,
    stateDuration: partyState === 'READING_MENU' ? 30 : 0,
    assignedTableId: table.id,
    queueSlot: null,
    pos: { ...table.pos },
    targetPos: { ...table.pos },
    facing: 'down',
    coursesRemaining: 1,
    orderedDishId: partyState === 'WAITING_FOR_FOOD' ? 'gs_cheeseburger' : null,
    snackRequested,
    snackRequestedDishId: snackRequested ? 'ds_key_lime_tart' : null,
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
    spawnedAtSec: 0,
  };
  table.occupiedByPartyId = id;
  table.snackRequestedDishId = party.snackRequestedDishId;
  state.parties.push(party);
  return party;
}

function addWaitingParty(
  state: GameState,
  archetype: CustomerArchetypeId,
  colors: SeatColor[],
  hearts = 2.0,
): CustomerParty {
  const id = `party_${state.nextEntitySeq++}`;
  const slot = VENUE_LAYOUTS[state.venueId].stations.queueSlots[0];
  const party: CustomerParty = {
    id,
    archetype,
    isVip: false,
    size: colors.length,
    seatColors: [...colors],
    hearts,
    maxHearts: 3.0,
    blueHearts: false,
    moodTier: 'neutral',
    state: 'WAITING_IN_LINE',
    stateTimer: 0,
    stateDuration: 0,
    assignedTableId: null,
    queueSlot: 0,
    pos: { ...slot },
    targetPos: { ...slot },
    facing: 'right',
    coursesRemaining: 1,
    orderedDishId: null,
    snackRequested: false,
    snackRequestedDishId: null,
    snackServed: false,
    chatTimer: 0,
    isFlashing: false,
    hasFlamingEyes: false,
    escapeProgress: 0,
    eatProgress: 0,
    readProgress: 0,
    tableSizePenaltyActive: false,
    jukeboxAnnoyedTimer: 0,
    sootheSparkleTimer: 0,
    transformedFrom: null,
    colorMatchedOnSeat: false,
    spawnedAtSec: 0,
  };
  state.parties.push(party);
  insertPartyIntoWaitingQueue(state, party);
  party.pos = { ...party.targetPos };
  return party;
}

describe('src/engine/kitchen — 100% Table-Side Chef Bram Kitchen, Zero-Burn Backpressure, Slingshot & Stations', () => {
  it('fits four full booth orders on the starter pass without collecting any early', () => {
    let s = makeState('hustle_hash_4');
    expect(s.kitchen.passSlots).toHaveLength(4);
    for (const table of s.tables) {
      const party = addSeatedParty(s, table.id, 'poppy', 'WAITING_FOR_FOOD');
      party.size = table.capacity;
      party.seatColors = Array(party.size).fill('red');
      s.kitchen.orderWheel.push({ id: 'ticket_' + table.id, tableId: table.id, partyId: party.id,
        tableNumber: table.tableNumber, dishId: 'gs_cheeseburger', placedAtSec: 0 });
    }
    s = stepSimulation(s, 41);
    expect(s.kitchen.passSlots.map(slot => slot.tableId).sort()).toEqual(s.tables.map(t => t.id).sort());
    expect(s.kitchen.passSlots.every(slot => slot.dishId && slot.fromBurner === undefined)).toBe(true);
    expect(s.kitchen.orderWheel).toHaveLength(0);
  });

  it('keeps simultaneous dishes in their own lanes and plates one at a time', () => {
    let s = makeState('hustle_hash_4');
    for (const n of [1, 2]) {
      const tableId = 'table_' + n;
      const party = addSeatedParty(s, tableId, 'poppy', 'WAITING_FOR_FOOD');
      s.kitchen.orderWheel.push({ id: 'ticket_' + n, tableId, partyId: party.id,
        tableNumber: n, dishId: 'gs_cheeseburger', placedAtSec: 0 });
    }
    s = stepSimulation(s, 18.1);
    const starts = consumeEvents(s).events.filter(e => e.type === 'COOK_STARTED');
    expect(starts.map(e => e.pos.x)).toEqual(s.kitchen.passSlots.slice(0, 2).map(p => p.pos.x));
    const [first, second] = s.kitchen.passSlots;
    expect(first.fromBurner).toBe(0);
    expect(second.fromBurner).toBe(1);
    expect(first.handoff).toBeGreaterThan(0);
    expect(second.handoff).toBe(0);
    s = stepSimulation(s, 2);
    expect(s.kitchen.passSlots.slice(0, 2).map(p => p.tableNumber)).toEqual([1, 2]);
    expect(s.kitchen.passSlots.every(p => p.fromBurner === undefined)).toBe(true);
  });

  it('carries food to a spare pad without letting Dizzy grab it mid-transfer', () => {
    let s = makeState('hustle_hash_4');
    const party = addSeatedParty(s, 'table_1', 'poppy', 'WAITING_FOR_FOOD');
    s.kitchen.orderWheel.push({ id: 'meal', tableId: 'table_1', partyId: party.id,
      tableNumber: 1, dishId: 'gs_cheeseburger', placedAtSec: 0 });
    s = stepSimulation(s, 17);
    Object.assign(s.kitchen.passSlots[0], { dishId: 'gs_cherry_pie', tableId: 'table_2' });
    s.waitress.pos = { x: s.kitchen.passSlots[2].pos.x, y: 232 };
    s = stepSimulation(s, 1.5);
    const spare = s.kitchen.passSlots[2];
    expect(spare.tableId).toBe('table_1');
    const dish = platePose(s.kitchen, spare);
    expect(dish.x).toBeGreaterThan(s.kitchen.passSlots[0].pos.x);
    expect(dish.x).toBeLessThan(spare.pos.x);
    expect(dish.x).toBeCloseTo(s.kitchen.chefPos.x - 30);
    expect(hitTestWorld(s, dish.x, dish.y, 1)?.slotIndex).toBe(2);
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = stepSimulation(s, 0.1);
    expect(s.waitress.hands).toHaveLength(0);
    expect(s.waitress.currentTask?.actionType).toBe('PICK_UP_COOKED_DISH');
    expect(s.waitress.queue.map(q => q.targetId)).toEqual(['table_1']);
    s = stepSimulation(s, 4);
    expect(s.kitchen.passSlots[0].dishId).toBe('gs_cherry_pie');
    expect(s.kitchen.passSlots[2].dishId).toBeNull();
    expect(s.parties.find(p => p.id === party.id)?.state).toBe('EATING');
  });

  it.each([
    { tier: 0, burners: 2, seconds: 18 },
    { tier: 1, burners: 2, seconds: 12 },
    { tier: 2, burners: 3, seconds: 9 },
    { tier: 3, burners: 4, seconds: 6 },
  ])('plates a burger in exactly $seconds seconds on the tier $tier grill', ({ tier, burners, seconds }) => {
    let s = makeState('hustle_hash_4', { upgrades: { stove_grill: tier } });
    const party = addSeatedParty(s, 'table_1', 'poppy', 'WAITING_FOR_FOOD');
    s.kitchen.orderWheel.push({
      id: 'ticket_grill',
      tableId: 'table_1',
      tableNumber: 1,
      partyId: party.id,
      dishId: 'gs_cheeseburger',
      placedAtSec: 0,
    });
    s = stepSimulation(s, seconds - 0.1);
    expect(s.kitchen.stoveSlots).toHaveLength(burners);
    expect(s.kitchen.stoveSlots[0].status).toBe('cooking');
    expect(s.kitchen.stoveSlots[0].cookDuration).toBeCloseTo(seconds, 5);
    expect(s.kitchen.passSlots[0].dishId).toBeNull();
    s = stepSimulation(s, 0.1);
    expect(s.kitchen.passSlots[0].dishId).toBe('gs_cheeseburger');
    expect(s.kitchen.stoveSlots[0].status).toBe('empty');
  });

  it('bulk-drops all held tickets onto Order Wheel (chain-safe), cooks on upgraded stoves with astro_helmet, and rejects wrong-table delivery', () => {
    let s = makeState('hustle_hash_4', {
      upgrades: { stove_grill: 3, pass_heat_lamp: 2 },
      equippedHat: 'astro_helmet',
    });
    expect(s.kitchen.maxStoveSlots).toBe(4);
    expect(s.kitchen.stoveSlots).toHaveLength(4);
    expect(s.kitchen.maxPassSlots).toBe(6);
    expect(s.kitchen.passSlots).toHaveLength(6);
    expect(s.kitchen.cookSpeedMultiplier).toBeCloseTo(3 * 1.12, 5);

    addSeatedParty(s, 'table_1', 'poppy', 'READY_TO_ORDER');
    addSeatedParty(s, 'table_2', 'poppy', 'READY_TO_ORDER');

    // Take both orders (TAKE_ORDER x2), then drop BOTH tickets in 1 beat at Order Wheel
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_2' });
    s = dispatchAction(s, { type: 'TAP_ORDER_WHEEL' });
    s = stepSimulation(s, 6.0);

    const evs = consumeEvents(s).events;
    expect(evs.some((e) => e.type === 'TICKETS_DROPPED' && e.count === 2)).toBe(true);
    expect(evs.filter((e) => e.type === 'COOK_STARTED')).toHaveLength(2);
    // Order wheel drop did NOT break TAKE_ORDER x2 chain!
    expect(s.actionChain.lastAction).toBe('TAKE_ORDER');
    expect(s.actionChain.streak).toBe(2);

    // Wait for dishes to plate on pass slots (fast cook with tier 3 + astro_helmet at most 5.36s)
    s = consumeEvents(s).state;
    s = stepSimulation(s, 5.36);
    const readyEvs = consumeEvents(s).events.filter((e) => e.type === 'DISH_READY');
    expect(readyEvs).toHaveLength(2);
    const slotForTable1 = s.kitchen.passSlots.find((p) => p.tableId === 'table_1');
    const slotForTable2 = s.kitchen.passSlots.find((p) => p.tableId === 'table_2');
    expect(slotForTable1?.tableNumber).toBe(1);
    expect(slotForTable2?.tableNumber).toBe(2);

    // Pick up table_1 dish and try delivering to table_2 -> wrong_table rejection!
    s = consumeEvents(s).state;
    s = dispatchAction(s, { type: 'TAP_PASS_SLOT', slotIndex: slotForTable1!.slotIndex });
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_2' });
    s = stepSimulation(s, 4.0);
    expect(
      consumeEvents(s).events.some(
        (e) => e.type === 'ACTION_REJECTED' && e.reason === 'wrong_table',
      ),
    ).toBe(true);
    expect(s.waitress.hands).toHaveLength(1); // dish still held safely!

    // Now deliver to matching table_1 -> DISH_SERVED!
    s = consumeEvents(s).state;
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = stepSimulation(s, 4.0);
    expect(consumeEvents(s).events.some((e) => e.type === 'DISH_SERVED')).toBe(true);
    expect(s.parties.find((p) => p.assignedTableId === 'table_1')?.state).toBe('EATING');
  });

  it('implements zero-burn Kitchen Pass backpressure (holding_ready) that releases immediately when a slot opens', () => {
    let s = makeState('hustle_hash_4');
    expect(s.kitchen.maxPassSlots).toBe(4);
    addSeatedParty(s, 'table_1', 'bruno', 'WAITING_FOR_FOOD');

    // Fill all 4 pass slots
    for (let i = 0; i < 4; i++) {
      s.kitchen.passSlots[i].dishId = 'gs_cheeseburger';
      s.kitchen.passSlots[i].tableId = `table_${i + 1}`;
      s.kitchen.passSlots[i].tableNumber = i + 1;
      s.kitchen.passSlots[i].partyId = 'party_dummy';
    }

    // Put a 5th order on the Order Wheel for table_1
    s.kitchen.orderWheel.push({
      id: 'ticket_bp',
      tableId: 'table_1',
      tableNumber: 1,
      partyId: s.parties[0].id,
      dishId: 'gs_cherry_pie', // 14.4s cook
      placedAtSec: 0,
    });

    // Advance 15 seconds — dish finishes cooking and stays holding_ready forever with ZERO burning!
    s = stepSimulation(s, 15.0);
    expect(s.kitchen.stoveSlots[0].status).toBe('holding_ready');
    expect(s.kitchen.stoveSlots[0].progress).toBe(1);
    expect(s.kitchen.stoveSlots[0].dishId).toBe('gs_cherry_pie');

    // Pick up pass slot 0 -> holding_ready stove immediately slides onto freed slot 0!
    s = consumeEvents(s).state;
    s = dispatchAction(s, { type: 'TAP_PASS_SLOT', slotIndex: 0 });
    s = stepSimulation(s, 3.0);
    const evs = consumeEvents(s).events;
    expect(
      evs.some(
        (e) => e.type === 'DISH_READY' && e.slotIndex === 0 && e.dishId === 'gs_cherry_pie',
      ),
    ).toBe(true);
    expect(s.kitchen.stoveSlots[0].status).toBe('empty');
    expect(s.kitchen.passSlots[0].dishId).toBe('gs_cherry_pie');
  });

  it('launches cooked dishes directly to booths with Order Slingshot boost (full delivery credit & chains)', () => {
    let s = makeState('hustle_hash_4', { activeBoosts: ['order_slingshot'] });
    expect(s.kitchen.slingshotActive).toBe(true);
    const p1 = addSeatedParty(s, 'table_1', 'poppy', 'WAITING_FOR_FOOD');
    p1.hearts = 2.0;

    s.kitchen.orderWheel.push({
      id: 'ticket_sling',
      tableId: 'table_1',
      tableNumber: 1,
      partyId: p1.id,
      dishId: 'gs_cherry_pie', // 14.4s
      placedAtSec: 0,
    });

    s = stepSimulation(s, 14.6);
    const launchEvs = consumeEvents(s).events;
    expect(launchEvs.some((e) => e.type === 'SLINGSHOT_LAUNCH' && e.tableId === 'table_1')).toBe(
      true,
    );
    expect(s.kitchen.slingshotProjectiles).toHaveLength(1);

    // Complete 0.65s flight -> lands straight at booth with DISH_SERVED & DELIVER_FOOD chain!
    s = consumeEvents(s).state;
    s = stepSimulation(s, 1.0);
    const landEvs = consumeEvents(s).events;
    expect(landEvs.some((e) => e.type === 'DISH_SERVED' && e.tableId === 'table_1')).toBe(true);
    expect(s.kitchen.slingshotProjectiles).toHaveLength(0);
    expect(s.parties.find((p) => p.id === p1.id)?.state).toBe('EATING');
    expect(s.actionChain.lastAction).toBe('DELIVER_FOOD');
    expect(s.actionChain.streak).toBe(1);
    expect(s.breakdown.deliveryPoints).toBe(50);
  });

  it('cleans up orphaned orders across wheel, stove, pass, slingshot, and Dizzy hands on seated walkout', () => {
    const s = makeState('hustle_hash_4');
    const p1 = addSeatedParty(s, 'table_1', 'poppy', 'WAITING_FOR_FOOD');
    s.kitchen.orderWheel.push({
      id: 't_w',
      tableId: 'table_1',
      tableNumber: 1,
      partyId: p1.id,
      dishId: 'gs_cheeseburger',
      placedAtSec: 0,
    });
    s.kitchen.stoveSlots[0].status = 'cooking';
    s.kitchen.stoveSlots[0].tableId = 'table_1';
    s.kitchen.stoveSlots[0].dishId = 'gs_cheeseburger';
    s.kitchen.passSlots[0].tableId = 'table_1';
    s.kitchen.passSlots[0].dishId = 'gs_cheeseburger';
    s.kitchen.slingshotProjectiles.push({
      id: 's_1',
      tableId: 'table_1',
      partyId: p1.id,
      dishId: 'gs_cheeseburger',
      fromPos: { x: 500, y: 174 },
      toPos: { x: 485, y: 360 },
      progress: 0.4,
    });
    s.waitress.hands = [
      { kind: 'ORDER_TICKET', tableId: 'table_1', dishId: 'gs_cheeseburger' },
      { kind: 'COOKED_DISH', tableId: 'table_1', dishId: 'gs_cheeseburger' },
    ];

    // Trigger walkout
    applyPartyHeartDelta(s, p1, -10.0);
    expect(s.kitchen.orderWheel).toHaveLength(0);
    expect(s.kitchen.stoveSlots[0].status).toBe('empty');
    expect(s.kitchen.passSlots[0].dishId).toBeNull();
    expect(s.kitchen.slingshotProjectiles).toHaveLength(0);
    expect(s.waitress.hands).toHaveLength(0);
  });

  it('validates Coffee Machine, Host Podium, line-only Jukebox (+ Marlowe -0.5), Venue 2+ Snack Counter, and Station Bomb lock', () => {
    // 1. Coffee Machine & Host Podium upgrade tiers & timers
    let s1 = makeState('hustle_hash_4', { upgrades: { coffee_machine: 3, host_podium: 2 } });
    expect(s1.stations.coffee.maxCups).toBe(3);
    expect(s1.stations.coffee.brewDuration).toBe(2.2);
    expect(s1.stations.podium.maxMenus).toBe(3);
    expect(s1.stations.podium.restockDuration).toBe(1.5);
    expect(s1.stations.snack.unlocked).toBe(false);

    // Exhaust coffee cup and verify brew replenishment
    s1.stations.coffee.readyCups = 0;
    s1 = dispatchAction(s1, { type: 'TAP_COFFEE_STATION' });
    expect(
      consumeEvents(s1).events.some(
        (e) => e.type === 'ACTION_REJECTED' && e.reason === 'station_not_ready',
      ),
    ).toBe(true);
    s1 = stepSimulation(s1, 2.3);
    expect(s1.stations.coffee.readyCups).toBe(1);

    // 2. Jukebox: waiting-line ONLY, rejects empty line, annoys Marlowe (-0.5) while calming Poppy (+1.0), leaves seated untouched
    let sJuke = makeState('lagoon_luau_1', { upgrades: { jukebox: 3 } }); // 9s cooldown
    expect(sJuke.stations.jukebox.cooldownDuration).toBe(9);
    const seatedRosie = addSeatedParty(sJuke, 'table_1', 'poppy', 'READY_TO_ORDER');
    seatedRosie.hearts = 1.5;

    // Empty line -> rejected without triggering cooldown
    sJuke = dispatchAction(sJuke, { type: 'TAP_JUKEBOX' });
    expect(
      consumeEvents(sJuke).events.some(
        (e) => e.type === 'ACTION_REJECTED' && e.reason === 'jukebox_empty_line',
      ),
    ).toBe(true);
    expect(sJuke.stations.jukebox.cooldownTimer).toBe(0);

    // Add Poppy & Marlowe in line
    sJuke = consumeEvents(sJuke).state;
    const lineRosie = addWaitingParty(sJuke, 'poppy', ['red', 'red'], 1.5);
    const lineKingston = addWaitingParty(sJuke, 'marlowe', ['blue', 'blue'], 2.5);
    sJuke = dispatchAction(sJuke, { type: 'TAP_JUKEBOX' });
    sJuke = stepSimulation(sJuke, 3.0);

    const jukeEv = consumeEvents(sJuke).events.find((e) => e.type === 'JUKEBOX_PLAYED');
    expect(jukeEv?.type).toBe('JUKEBOX_PLAYED');
    if (jukeEv?.type === 'JUKEBOX_PLAYED') {
      expect(jukeEv.calmedPartyIds).toContain(lineRosie.id);
      expect(jukeEv.annoyedPartyIds).toContain(lineKingston.id);
    }
    expect(sJuke.parties.find((p) => p.id === lineRosie.id)!.hearts).toBeGreaterThan(2.0);
    expect(sJuke.parties.find((p) => p.id === lineKingston.id)!.hearts).toBeLessThan(
      2.5 - MARLOWE_JUKEBOX_HEART_PENALTY + 0.05,
    );
    expect(sJuke.parties.find((p) => p.id === lineKingston.id)!.jukeboxAnnoyedTimer).toBeGreaterThan(
      0,
    );
    // Seated Poppy gained ZERO hearts from Jukebox!
    expect(sJuke.parties.find((p) => p.id === seatedRosie.id)!.hearts).toBeLessThanOrEqual(1.5);

    // 3. Snack Counter (Venue 2+): serves requesting table (+100 chainable), rejects non-requesting table
    let sSnack = makeState('lagoon_luau_1', { upgrades: { snack_counter: 2 } });
    expect(sSnack.stations.snack.unlocked).toBe(true);
    expect(sSnack.stations.snack.maxSnacks).toBe(3);
    expect(sSnack.stations.snack.restockDuration).toBe(4.0);

    addSeatedParty(sSnack, 'table_1', 'poppy', 'READING_MENU', true);
    addSeatedParty(sSnack, 'table_2', 'poppy', 'READING_MENU', false);

    sSnack = dispatchAction(sSnack, { type: 'TAP_SNACK_STATION' });
    sSnack = dispatchAction(sSnack, { type: 'TAP_TABLE', tableId: 'table_2' });
    sSnack = stepSimulation(sSnack, 4.0);
    expect(
      consumeEvents(sSnack).events.some(
        (e) => e.type === 'ACTION_REJECTED' && e.reason === 'no_snack_requested',
      ),
    ).toBe(true);

    sSnack = consumeEvents(sSnack).state;
    sSnack = dispatchAction(sSnack, { type: 'TAP_TABLE', tableId: 'table_1' });
    sSnack = stepSimulation(sSnack, 3.0);
    const snackEv = consumeEvents(sSnack).events.find(
      (e) => e.type === 'SNACK_OR_COFFEE_ORDER_SERVED',
    );
    expect(snackEv?.type === 'SNACK_OR_COFFEE_ORDER_SERVED' && snackEv.kind).toBe('snack');
    expect(sSnack.breakdown.snackAndDrinkPoints).toBe(100);
    expect(sSnack.actionChain.lastAction).toBe('DELIVER_DRINK_OR_DESSERT');

    // 4. Station Bomb locks station for 2 cooldowns and rejects with station_disabled
    let sBomb = makeState('moonbase_malt_5');
    applyStationBomb(sBomb, 'coffee');
    expect(sBomb.stations.coffee.disabledCooldowns).toBe(2);
    expect(sBomb.hazards.disabledStations.coffee).toBeGreaterThan(0);
    sBomb = dispatchAction(sBomb, { type: 'TAP_COFFEE_STATION' });
    expect(
      consumeEvents(sBomb).events.some(
        (e) => e.type === 'ACTION_REJECTED' && e.reason === 'station_disabled',
      ),
    ).toBe(true);
  });

  it('emits JUKEBOX_PLAYED strictly before PARTY_WALKOUT/SHIFT_ENDED and halts at walkout #5 with 2 critical Marlowes', () => {
    let s = makeState('lagoon_luau_1');
    s.nextWaveIndex = s.totalPlannedParties;
    s.nextSpillAtSec = 0;
    s.walkouts = 4;
    s.breakdown.orderPoints = 1000;
    s.breakdown.totalScore = 1000;
    s.score = 1000;

    addWaitingParty(s, 'marlowe', ['blue', 'blue'], 0.3);
    addWaitingParty(s, 'marlowe', ['red', 'red'], 0.3);
    // Position Dizzy right at Jukebox so activation runs on first 0.05s tick
    s.waitress.pos = { ...s.stations.jukebox.servicePos };

    s = dispatchAction(s, { type: 'TAP_JUKEBOX' });
    s = stepSimulation(s, 0.05);

    const events = consumeEvents(s).events;
    const types = events.map((e) => e.type);
    expect(types).toEqual(['JUKEBOX_PLAYED', 'PARTY_WALKOUT', 'SHIFT_ENDED']);
    expect(s.status).toBe('lost');
    expect(s.walkouts).toBe(5);
    expect(s.score).toBe(800); // 1000 - 200 line walkout penalty (NOT 600!)
    expect(s.result?.score).toBe(s.score);
    expect(s.result?.walkouts).toBe(5);
  });

  it('skips uncured Mopsy (WAITING_BLUE_HEARTS) on Jukebox activation and rejects with jukebox_empty_line when only uncured Mopsy waits', () => {
    let s = makeState('lagoon_luau_2');
    s.nextWaveIndex = s.totalPlannedParties;
    s.nextSpillAtSec = 0;

    const mopsy = addWaitingParty(s, 'mopsy', ['purple', 'purple'], 1.2);
    mopsy.blueHearts = true;
    mopsy.state = 'WAITING_BLUE_HEARTS';
    mopsy.moodTier = 'annoyed';

    // Only uncured Mopsy waiting -> rejected with jukebox_empty_line, no cooldown
    s = dispatchAction(s, { type: 'TAP_JUKEBOX' });
    expect(
      consumeEvents(s).events.some(
        (e) => e.type === 'ACTION_REJECTED' && e.reason === 'jukebox_empty_line',
      ),
    ).toBe(true);
    expect(s.stations.jukebox.cooldownTimer).toBe(0);

    // Add Poppy alongside uncured Mopsy -> Jukebox plays for Poppy ONLY, leaving Mopsy untouched!
    s = consumeEvents(s).state;
    const poppy = addWaitingParty(s, 'poppy', ['red', 'red'], 1.5);
    s.waitress.pos = { ...s.stations.jukebox.servicePos };
    s = dispatchAction(s, { type: 'TAP_JUKEBOX' });
    s = stepSimulation(s, 0.05);

    const jukeEv = consumeEvents(s).events.find((e) => e.type === 'JUKEBOX_PLAYED');
    expect(jukeEv?.type).toBe('JUKEBOX_PLAYED');
    if (jukeEv?.type === 'JUKEBOX_PLAYED') {
      expect(jukeEv.calmedPartyIds).toEqual([poppy.id]);
      expect(jukeEv.calmedPartyIds).not.toContain(mopsy.id);
    }

    const mopsyAfter = s.parties.find((p) => p.id === mopsy.id)!;
    expect(mopsyAfter.blueHearts).toBe(true);
    expect(mopsyAfter.state).toBe('WAITING_BLUE_HEARTS');
    expect(mopsyAfter.sootheSparkleTimer).toBe(0);
    expect(mopsyAfter.hearts).toBeLessThanOrEqual(1.2);
  });

  it('fires exact-duration float64 timers cleanly for stove (6.0s), coffee (4.5s), podium (4.0s), and snack (8.0s)', () => {
    const makeStationState = (): GameState => {
      const s = makeState('lagoon_luau_1');
      s.nextWaveIndex = s.totalPlannedParties;
      s.nextSpillAtSec = 0;
      s.stations.coffee.readyCups = 0;
      s.stations.coffee.brewTimer = 0;
      s.stations.podium.readyMenus = 0;
      s.stations.podium.restockTimer = 0;
      s.stations.snack.readySnacks = 0;
      s.stations.snack.restockTimer = 0;
      const p = addSeatedParty(s, 'table_1', 'poppy', 'WAITING_FOR_FOOD');
      p.hearts = 3.0;
      // Set stove slot 0 directly cooking a 6.0s dish
      s.kitchen.stoveSlots[0].status = 'cooking';
      s.kitchen.stoveSlots[0].ticketId = 'ticket_exact';
      s.kitchen.stoveSlots[0].tableId = 'table_1';
      s.kitchen.stoveSlots[0].tableNumber = 1;
      s.kitchen.stoveSlots[0].partyId = p.id;
      s.kitchen.stoveSlots[0].dishId = 'gs_cheeseburger';
      s.kitchen.stoveSlots[0].cookElapsed = 0;
      s.kitchen.stoveSlots[0].cookDuration = 6.0;
      return s;
    };

    // Podium exact 4.0s (bulk + 80 x 0.05s)
    expect(stepSimulation(makeStationState(), 4.0).stations.podium.readyMenus).toBe(1);
    let sPod = makeStationState();
    for (let i = 0; i < 80; i++) sPod = stepSimulation(sPod, 0.05);
    expect(sPod.stations.podium.readyMenus).toBe(1);

    // Coffee exact 4.5s (bulk + 90 x 0.05s)
    expect(stepSimulation(makeStationState(), 4.5).stations.coffee.readyCups).toBe(1);
    let sCof = makeStationState();
    for (let i = 0; i < 90; i++) sCof = stepSimulation(sCof, 0.05);
    expect(sCof.stations.coffee.readyCups).toBe(1);

    // Stove exact 6.0s (bulk + 120 x 0.05s)
    const sStoveBulk = stepSimulation(makeStationState(), 6.0);
    expect(sStoveBulk.kitchen.passSlots[0].dishId).toBe('gs_cheeseburger');
    let sStoveStep = makeStationState();
    for (let i = 0; i < 120; i++) sStoveStep = stepSimulation(sStoveStep, 0.05);
    expect(sStoveStep.kitchen.passSlots[0].dishId).toBe('gs_cheeseburger');

    // Snack exact 8.0s (bulk + 160 x 0.05s)
    expect(stepSimulation(makeStationState(), 8.0).stations.snack.readySnacks).toBe(1);
    let sSnk = makeStationState();
    for (let i = 0; i < 160; i++) sSnk = stepSimulation(sSnk, 0.05);
    expect(sSnk.stations.snack.readySnacks).toBe(1);
  });

  it('discards stale SlingshotProjectile, OrderWheelTicket, and holding_ready StoveSlotState when partyId mismatches newly seated WAITING_FOR_FOOD party', () => {
    // 1. Stale SlingshotProjectile for departed party_old must NOT deliver to new party_new at table_1
    let sSling = makeState('hustle_hash_4', { activeBoosts: ['order_slingshot'] });
    sSling.nextWaveIndex = sSling.totalPlannedParties;
    const newPartySling = addSeatedParty(sSling, 'table_1', 'poppy', 'WAITING_FOR_FOOD');
    newPartySling.orderedDishId = 'gs_pie_slice';
    sSling.kitchen.slingshotProjectiles.push({
      id: 'sling_stale',
      tableId: 'table_1',
      partyId: 'party_departed_old',
      dishId: 'gs_cheeseburger',
      fromPos: { x: 500, y: 170 },
      toPos: { ...sSling.tables[0].pos },
      progress: 0.95,
    });

    sSling = consumeEvents(sSling).state;
    sSling = stepSimulation(sSling, 0.2);
    const evSling = consumeEvents(sSling).events;
    expect(sSling.kitchen.slingshotProjectiles).toHaveLength(0);
    expect(evSling.some((e) => e.type === 'DISH_SERVED')).toBe(false);
    expect(sSling.parties.find((p) => p.id === newPartySling.id)?.state).toBe('WAITING_FOR_FOOD');

    // 2. Stale OrderWheelTicket for departed party must NOT start cooking for new party_new at table_1
    let sWheel = makeState('hustle_hash_4');
    sWheel.nextWaveIndex = sWheel.totalPlannedParties;
    const newPartyWheel = addSeatedParty(sWheel, 'table_1', 'tilly', 'WAITING_FOR_FOOD');
    newPartyWheel.orderedDishId = 'gs_pancakes';
    sWheel.kitchen.orderWheel.push({
      id: 'ticket_stale',
      tableId: 'table_1',
      tableNumber: 1,
      partyId: 'party_departed_old',
      dishId: 'gs_cheeseburger',
      placedAtSec: 0,
    });

    sWheel = consumeEvents(sWheel).state;
    sWheel = stepSimulation(sWheel, 0.1);
    expect(sWheel.kitchen.orderWheel).toHaveLength(0);
    expect(sWheel.kitchen.stoveSlots.every((slot) => slot.status === 'empty')).toBe(true);
    expect(consumeEvents(sWheel).events.some((e) => e.type === 'COOK_STARTED')).toBe(false);

    // 3. Stale holding_ready StoveSlotState for departed party must clear cleanly without plating or slingshotting
    let sStove = makeState('hustle_hash_4');
    sStove.nextWaveIndex = sStove.totalPlannedParties;
    const newPartyStove = addSeatedParty(sStove, 'table_1', 'bruno', 'WAITING_FOR_FOOD');
    newPartyStove.orderedDishId = 'gs_pancakes';
    const stove0 = sStove.kitchen.stoveSlots[0];
    stove0.status = 'holding_ready';
    stove0.ticketId = 'ticket_stale_stove';
    stove0.tableId = 'table_1';
    stove0.tableNumber = 1;
    stove0.partyId = 'party_departed_old';
    stove0.dishId = 'gs_cheeseburger';
    stove0.cookElapsed = 6;
    stove0.cookDuration = 6;
    stove0.progress = 1;

    sStove = consumeEvents(sStove).state;
    sStove = stepSimulation(sStove, 0.1);
    expect(sStove.kitchen.stoveSlots[0].status).toBe('empty');
    expect(sStove.kitchen.passSlots.every((slot) => slot.dishId === null)).toBe(true);
    expect(consumeEvents(sStove).events.some((e) => e.type === 'DISH_READY')).toBe(false);
  });

  it('Dish Bin preserves valid ORDER_TICKET and COOKED_DISH for active WAITING_FOR_FOOD tables, while discarding orphaned ones', () => {
    // Subcase A: Valid ticket + valid dish preserved untouched
    let sValid = makeState('hustle_hash_4');
    sValid.nextWaveIndex = sValid.totalPlannedParties;
    addSeatedParty(sValid, 'table_1', 'poppy', 'WAITING_FOR_FOOD');
    addSeatedParty(sValid, 'table_2', 'tilly', 'WAITING_FOR_FOOD');
    sValid.waitress.pos = { ...sValid.stations.dishBin.servicePos };
    sValid.waitress.hands = [
      { kind: 'ORDER_TICKET', tableId: 'table_1', dishId: 'gs_cheeseburger', tableNumber: 1 },
      { kind: 'COOKED_DISH', tableId: 'table_2', dishId: 'gs_pancakes', tableNumber: 2 },
    ];

    sValid = consumeEvents(sValid).state;
    sValid = dispatchAction(sValid, { type: 'TAP_DISH_BIN' });
    sValid = stepSimulation(sValid, 0.2);
    expect(sValid.waitress.hands).toHaveLength(2);
    expect(consumeEvents(sValid).events.some((e) => e.type === 'DISHES_BINNED')).toBe(false);

    // Subcase B: Orphaned ticket (empty table_1) + orphaned dish (table_2 already EATING) discarded cleanly
    let sOrphan = makeState('hustle_hash_4');
    sOrphan.nextWaveIndex = sOrphan.totalPlannedParties;
    addSeatedParty(sOrphan, 'table_2', 'tilly', 'EATING');
    sOrphan.waitress.pos = { ...sOrphan.stations.dishBin.servicePos };
    sOrphan.waitress.hands = [
      { kind: 'ORDER_TICKET', tableId: 'table_1', dishId: 'gs_cheeseburger', tableNumber: 1 },
      { kind: 'COOKED_DISH', tableId: 'table_2', dishId: 'gs_pancakes', tableNumber: 2 },
    ];

    sOrphan = consumeEvents(sOrphan).state;
    sOrphan = dispatchAction(sOrphan, { type: 'TAP_DISH_BIN' });
    sOrphan = stepSimulation(sOrphan, 0.2);
    expect(sOrphan.waitress.hands).toHaveLength(0);
    const binEv = consumeEvents(sOrphan).events.find((e) => e.type === 'DISHES_BINNED');
    expect(binEv?.type === 'DISHES_BINNED' && binEv.count).toBe(2);
  });
});

