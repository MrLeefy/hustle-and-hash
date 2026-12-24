import { describe, expect, it } from 'vitest';
import {
  BASE_WAITRESS_SPEED,
  DEFAULT_VENUE_DECOR,
  DEFAULT_VENUE_UPGRADES,
  FAST_WAITRESS_SPEED_MULT,
  MAX_WAITRESS_ACTION_QUEUE,
  STATION_HITBOX_SIZES,
  VENUE_LAYOUTS,
  waitressStart,
  WALKABLE_FLOOR_BOUNDS,
  WAITRESS_INTERACT_RADIUS,
} from '../../src/data';
import type { GameState, Vec2, VenueId } from '../../src/types';
import {
  applyStationBomb,
  buildVenueObstacles,
  computeWaitressSpeed,
  computePath,
  consumeEvents,
  createInitialState,
  dispatchAction,
  hasLineOfSight,
  pruneWaitressQueueTarget,
  pruneInvalidWaitressTasks,
  spawnSpillAtAnchor,
  spawnVipBossAttack,
  stepSimulation,
  triggerAngryWalkout,
} from '../../src/engine';

function makeState(
  levelId: string,
  overrides?: {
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
  const venueId = (Object.keys(VENUE_LAYOUTS) as VenueId[]).find(id => levelId.includes(id)) ?? 'hustle_hash';
  return createInitialState({
    levelId,
    seed: overrides?.seed ?? 101,
    upgrades: { ...DEFAULT_VENUE_UPGRADES, ...overrides?.upgrades },
    decor: { ...DEFAULT_VENUE_DECOR[venueId] },
    activeBoosts: overrides?.activeBoosts ?? [],
    equippedHat: overrides?.equippedHat ?? 'none',
  });
}

function segmentCrossesRawAabb(
  a: Vec2,
  b: Vec2,
  rect: { x1: number; y1: number; x2: number; y2: number },
): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let tMin = 0;
  let tMax = 1;
  const p = [-dx, dx, -dy, dy];
  const q = [a.x - rect.x1, rect.x2 - a.x, a.y - rect.y1, rect.y2 - a.y];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]) < 1e-9) {
      if (q[i] <= 0) return false;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > tMax) return false;
        if (t > tMin) tMin = t;
      } else {
        if (t < tMin) return false;
        if (t < tMax) tMax = t;
      }
    }
  }
  return tMin < tMax - 1e-5 && tMax > 1e-5 && tMin < 1 - 1e-5;
}

describe('src/engine/pathfinding — Navigation, Fast Dizzy, Inventory, Queue & Shortcuts', () => {
  it('routes cleanly inside WALKABLE_FLOOR_BOUNDS around tables and podium across all 3 venues', () => {
    const venueLevels: Array<{ venueId: VenueId; levelId: string }> = [
      { venueId: 'hustle_hash', levelId: 'hustle_hash_1' },
      { venueId: 'lagoon_luau', levelId: 'lagoon_luau_1' },
      { venueId: 'moonbase_malt', levelId: 'moonbase_malt_1' },
      ...(['lagoon_luau', 'moonbase_malt', 'rusty_spur', 'frostbite', 'hollywood'] as const).flatMap(venueId =>
        [6, 11, 21].map(n => ({ venueId, levelId: venueId + '_' + n }))),
    ];

    for (const { venueId, levelId } of venueLevels) {
      const state = makeState(levelId);
      const layout = VENUE_LAYOUTS[venueId];
      const obstacles = buildVenueObstacles(state);
      const wb = WALKABLE_FLOOR_BOUNDS;

      const rawObstacleBoxes = [
        ...state.tables.map((t) => ({
          id: t.id,
          x1: t.pos.x - t.size.width / 2,
          y1: t.pos.y - t.size.height / 2,
          x2: t.pos.x + t.size.width / 2,
          y2: t.pos.y + t.size.height / 2,
        })),
        // Tall fixtures: she can pass close behind or in front, but never through the foot.
        ...([['podium', layout.stations.podiumPos], ['jukebox', layout.stations.jukeboxPos]] as const).map(([id, pos]) => ({
          id,
          x1: pos.x - STATION_HITBOX_SIZES[id].width / 2,
          y1: pos.y - 20,
          x2: pos.x + STATION_HITBOX_SIZES[id].width / 2,
          y2: pos.y + 20,
        })),
      ];

      const targets: Vec2[] = [
        layout.stations.orderWheelServicePos,
        ...layout.stations.passSlotPositions.map((p) => ({
          x: p.x,
          y: layout.stations.passServiceY,
        })),
        layout.stations.coffeeServicePos,
        layout.stations.snackServicePos,
        layout.stations.jukeboxServicePos,
        layout.stations.podiumServicePos,
        layout.stations.dishBinServicePos,
        ...layout.stations.queueSlots.map((q) => ({ x: layout.stations.queueServiceX, y: q.y })),
        ...state.tables.map((t) => t.servicePos),
      ];

      const origins: Vec2[] = [
        waitressStart(venueId, state.tables.length),
        layout.stations.orderWheelServicePos,
        layout.stations.dishBinServicePos,
        { x: layout.stations.queueServiceX, y: layout.stations.queueSlots[1].y },
      ];

      for (const origin of origins) {
        for (const target of targets) {
          const path = computePath(origin, target, wb, obstacles);
          expect(path.length).toBeGreaterThanOrEqual(1);
          const last = path[path.length - 1];
          expect(Math.hypot(last.x - target.x, last.y - target.y)).toBeLessThan(2);

          let prev = origin;
          for (const wp of path) {
            expect(wp.x).toBeGreaterThanOrEqual(wb.x - 0.1);
            expect(wp.x).toBeLessThanOrEqual(wb.x + wb.width + 0.1);
            expect(wp.y).toBeGreaterThanOrEqual(wb.y - 0.1);
            expect(wp.y).toBeLessThanOrEqual(wb.y + wb.height + 0.1);

            for (const box of rawObstacleBoxes) {
              expect(
                segmentCrossesRawAabb(prev, wp, box),
                `${venueId}: segment (${prev.x},${prev.y})->(${wp.x},${wp.y}) crossed ${box.id}`,
              ).toBe(false);
            }
            prev = wp;
          }
        }
      }
    }
  });

  it('keeps Fast Dizzy at boosted speed but routes every leg of her trip around solid booths', () => {
    const state = makeState('hustle_hash_1', { activeBoosts: ['fast_waitress'] });
    expect(state.waitress.speed).toBe(Math.round(BASE_WAITRESS_SPEED * FAST_WAITRESS_SPEED_MULT));
    state.waitress.pos = { x: state.tables[0].pos.x, y: 460 };
    const obstacles = buildVenueObstacles(state);
    const goal = { x: 514, y: 232 };
    expect(hasLineOfSight(state.waitress.pos, goal, obstacles)).toBe(false);
    state.kitchen.passSlots[1].dishId = 'gs_cheeseburger';
    state.kitchen.passSlots[1].tableId = 'table_1';
    state.kitchen.passSlots[1].tableNumber = 1;
    let s = dispatchAction(state, { type: 'TAP_PASS_SLOT', slotIndex: 1 });
    let prev = state.waitress.pos;
    expect(s.waitress.waypoints.length).toBeGreaterThan(1);
    for (const wp of s.waitress.waypoints) {
      expect(hasLineOfSight(prev, wp, obstacles)).toBe(true);
      prev = wp;
    }
    expect(prev).toEqual(goal);
    for (let i = 0; i < 120; i++) {
      s = stepSimulation(s, 1 / 60);
      expect(s.waitress.isVaulting).toBe(false);
      expect(s.waitress.vaultProgress).toBe(0);
      const { x, y } = s.waitress.pos;
      for (const o of obstacles) {
        expect(x <= o.x1 || x >= o.x2 || y <= o.y1 || y >= o.y2).toBe(true);
      }
    }
    expect(s.waitress.hands[0].kind).toBe('COOKED_DISH');
  });

  it('computes exact Dizzy movement speeds across all shoe tiers, hats, and Fast Dizzy boost', () => {
    expect(computeWaitressSpeed({ ...DEFAULT_VENUE_UPGRADES, waitress_shoes: 0 }, [], 'none')).toBe(240);
    expect(computeWaitressSpeed({ ...DEFAULT_VENUE_UPGRADES, waitress_shoes: 1 }, [], 'none')).toBe(285);
    expect(computeWaitressSpeed({ ...DEFAULT_VENUE_UPGRADES, waitress_shoes: 2 }, [], 'none')).toBe(330);
    expect(computeWaitressSpeed({ ...DEFAULT_VENUE_UPGRADES, waitress_shoes: 3 }, [], 'none')).toBe(380);
    expect(computeWaitressSpeed({ ...DEFAULT_VENUE_UPGRADES, waitress_shoes: 0 }, [], 'red_bandanna')).toBe(
      Math.round(240 * 1.08),
    );
    expect(computeWaitressSpeed({ ...DEFAULT_VENUE_UPGRADES, waitress_shoes: 0 }, [], 'golden_crown')).toBe(
      Math.round(240 * 1.06),
    );
    expect(
      computeWaitressSpeed({ ...DEFAULT_VENUE_UPGRADES, waitress_shoes: 3 }, ['fast_waitress'], 'red_bandanna'),
    ).toBe(Math.round(380 * 1.08 * 1.45));
  });

  it('enforces 2-hand default capacity vs 4-hand Carry Four Dizzy boost and rejects when full', () => {
    // 2 hands default
    let s2 = makeState('hustle_hash_1', {
      upgrades: { coffee_machine: 2 }, // 3 cups ready
    });
    expect(s2.waitress.maxHands).toBe(2);
    s2 = dispatchAction(s2, { type: 'TAP_COFFEE_STATION' });
    s2 = dispatchAction(s2, { type: 'TAP_COFFEE_STATION' });
    s2 = stepSimulation(s2, 5.0);
    expect(s2.waitress.hands).toHaveLength(2);

    // 3rd pickup while idle rejects with hands_full
    s2 = consumeEvents(s2).state;
    s2 = dispatchAction(s2, { type: 'TAP_COFFEE_STATION' });
    const { events } = consumeEvents(s2);
    expect(events.some((e) => e.type === 'ACTION_REJECTED' && e.reason === 'hands_full')).toBe(
      true,
    );

    // 4 hands with carry_four boost
    let s4 = makeState('hustle_hash_1', {
      upgrades: { coffee_machine: 2, host_podium: 2 }, // 3 cups + 3 menus ready
      activeBoosts: ['carry_four'],
    });
    expect(s4.waitress.maxHands).toBe(4);
    s4 = dispatchAction(s4, { type: 'TAP_COFFEE_STATION' });
    s4 = dispatchAction(s4, { type: 'TAP_COFFEE_STATION' });
    s4 = dispatchAction(s4, { type: 'TAP_COFFEE_STATION' });
    s4 = dispatchAction(s4, { type: 'TAP_PODIUM' });
    s4 = stepSimulation(s4, 8.0);
    expect(s4.waitress.hands).toHaveLength(4);
  });

  it('enforces MAX_WAITRESS_ACTION_QUEUE (8), supports CANCEL_QUEUE_INDEX & CLEAR_QUEUE, and prunes invalid targets', () => {
    let s = makeState('hustle_hash_1', { upgrades: { coffee_machine: 2, host_podium: 2 } });
    // Put Dizzy far from coffee station so currentTask stays active while queue fills
    s.waitress.pos = { x: 200, y: 650 };

    // 1 currentTask + 8 queued tasks = 9 dispatches accepted
    for (let i = 0; i < MAX_WAITRESS_ACTION_QUEUE + 1; i++) {
      s = dispatchAction(s, { type: i % 2 === 0 ? 'TAP_COFFEE_STATION' : 'TAP_PODIUM' });
    }
    expect(s.waitress.currentTask).not.toBeNull();
    expect(s.waitress.queue).toHaveLength(MAX_WAITRESS_ACTION_QUEUE);

    // Next dispatch exceeds queue -> rejected with queue_full
    s = consumeEvents(s).state;
    s = dispatchAction(s, { type: 'TAP_COFFEE_STATION' });
    expect(
      consumeEvents(s).events.some(
        (e) => e.type === 'ACTION_REJECTED' && e.reason === 'queue_full',
      ),
    ).toBe(true);

    // CANCEL_QUEUE_INDEX removes exact slot preserving remaining order
    const idAt2 = s.waitress.queue[2].id;
    const idAt3 = s.waitress.queue[3].id;
    s = dispatchAction(s, { type: 'CANCEL_QUEUE_INDEX', index: 2 });
    expect(s.waitress.queue).toHaveLength(MAX_WAITRESS_ACTION_QUEUE - 1);
    expect(s.waitress.queue.some((q) => q.id === idAt2)).toBe(false);
    expect(s.waitress.queue[2].id).toBe(idAt3);

    // CLEAR_QUEUE empties queue and stops current walk cleanly
    s = dispatchAction(s, { type: 'CLEAR_QUEUE' });
    expect(s.waitress.queue).toHaveLength(0);
    expect(s.waitress.currentTask).toBeNull();
    expect(s.waitress.animState).toBe('idle');
  });

  it('executes double-tap Check+Bus in 1 stop when hand free and degrades gracefully when hands full', () => {
    // Advance shift so party 1 spawns and gets seated, ordered, fed, and reaches READY_FOR_CHECK
    let s = makeState('hustle_hash_1');
    s = stepSimulation(s, 3.5);
    const p1Id = s.waitingQueueIds[0];
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: p1Id, tableId: 'table_1' });
    s = stepSimulation(s, 6.0); // reaches READY_TO_ORDER
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = dispatchAction(s, { type: 'TAP_ORDER_WHEEL' });
    s = stepSimulation(s, 22.0); // cooked & plated on pass 0
    s = dispatchAction(s, { type: 'TAP_PASS_SLOT', slotIndex: 0 });
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = stepSimulation(s, 10.0); // served & finished eating -> READY_FOR_CHECK
    expect(s.parties.find((p) => p.id === p1Id)?.state).toBe('READY_FOR_CHECK');

    // Case A: free hand -> double-tap collects check AND buses dishes in 1 visit
    let sFree = consumeEvents(s).state;
    sFree = dispatchAction(sFree, { type: 'TAP_TABLE', tableId: 'table_1', doubleTap: true });
    sFree = stepSimulation(sFree, 3.0);
    const freeEvents = consumeEvents(sFree).events;
    expect(freeEvents.some((e) => e.type === 'CHECK_COLLECTED')).toBe(true);
    expect(freeEvents.some((e) => e.type === 'DISHES_CLEARED')).toBe(true);
    expect(sFree.tables[0].cleanState).toBe('clean');
    expect(sFree.waitress.hands.some((h) => h.kind === 'DIRTY_DISHES')).toBe(true);

    // Case B: hands full (2 coffees) -> double-tap STILL collects check & emits hands_full gracefully
    let sFull = consumeEvents(s).state;
    sFull.waitress.hands = [{ kind: 'COFFEE_CUP' }, { kind: 'COFFEE_CUP' }];
    sFull = dispatchAction(sFull, { type: 'TAP_TABLE', tableId: 'table_1', doubleTap: true });
    sFull = stepSimulation(sFull, 3.0);
    const fullEvents = consumeEvents(sFull).events;
    expect(fullEvents.some((e) => e.type === 'CHECK_COLLECTED')).toBe(true);
    expect(fullEvents.some((e) => e.type === 'DISHES_CLEARED')).toBe(false);
    expect(
      fullEvents.some((e) => e.type === 'ACTION_REJECTED' && e.reason === 'hands_full'),
    ).toBe(true);
    expect(sFull.tables[0].cleanState).toBe('dirty');
    expect(sFull.partiesServed).toBe(1);
    expect(sFull.waitress.currentTask).toBeNull();
  });

  it('auto-drops held ORDER_TICKETs on Order Wheel when tapping a ready Kitchen Pass slot (chain-safe)', () => {
    let s = makeState('hustle_hash_1');
    s = stepSimulation(s, 13.0); // 2 parties arrive
    const [p1, p2] = s.waitingQueueIds;
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: p1, tableId: 'table_1' });
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: p2, tableId: 'table_2' });
    s = stepSimulation(s, 6.0); // both READY_TO_ORDER

    // Take table_1 order and drop it to cook
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = dispatchAction(s, { type: 'TAP_ORDER_WHEEL' });
    s = stepSimulation(s, 21.0); // table_1 dish is ready on pass slot 0
    expect(s.kitchen.passSlots[0].dishId).not.toBeNull();

    // Now take table_2 order (chain streak -> TAKE_ORDER x2) so Dizzy holds ORDER_TICKET
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_2' });
    s = stepSimulation(s, 3.0);
    expect(s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET')).toBe(true);
    const prevChain = { ...s.actionChain };

    // Directly tap pass slot 0 WITHOUT tapping Order Wheel first!
    s = consumeEvents(s).state;
    s = dispatchAction(s, { type: 'TAP_PASS_SLOT', slotIndex: 0 });
    s = stepSimulation(s, 4.0);
    const evs = consumeEvents(s).events;

    expect(evs.some((e) => e.type === 'TICKETS_DROPPED' && e.count === 1)).toBe(true);
    expect(s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET')).toBe(false);
    expect(s.waitress.hands.some((h) => h.kind === 'COOKED_DISH' && h.tableId === 'table_1')).toBe(true);
    // Chain preserved!
    expect(s.actionChain.lastAction).toBe(prevChain.lastAction);
    expect(s.actionChain.streak).toBe(prevChain.streak);
  });

  it('dumps ALL DIRTY_DISHES in 1 Dish Bin visit (preserving coffee) and discards unwanted utility items when no dirty dishes held', () => {
    let s = makeState('hustle_hash_1');
    s.actionChain = {
      lastAction: 'CLEAR_DISHES',
      streak: 3,
      maxStreakAchieved: 3,
      totalChainBonusPoints: 180,
    };
    // Holding 1 dirty dish + 1 coffee cup: Dish Bin dumps dirty dishes ONLY, keeping coffee!
    s.waitress.hands = [
      { kind: 'DIRTY_DISHES', tableId: 'table_1', dishCount: 2 },
      { kind: 'COFFEE_CUP' },
    ];
    s = dispatchAction(s, { type: 'TAP_DISH_BIN' });
    s = stepSimulation(s, 3.0);
    const ev1 = consumeEvents(s).events;
    expect(ev1.some((e) => e.type === 'DISHES_BINNED' && e.count === 1)).toBe(true);
    expect(s.waitress.hands).toEqual([{ kind: 'COFFEE_CUP' }]);
    expect(s.stations.dishBin.stackedCount).toBe(1);
    expect(s.actionChain.streak).toBe(3);

    // Holding 2 unwanted utility items (coffee + menu): Dish Bin discards ALL unwanted utility items!
    s = consumeEvents(s).state;
    s.waitress.hands = [{ kind: 'COFFEE_CUP' }, { kind: 'MENU' }];
    s = dispatchAction(s, { type: 'TAP_DISH_BIN' });
    s = stepSimulation(s, 2.0);
    const ev2 = consumeEvents(s).events;
    expect(ev2.some((e) => e.type === 'DISHES_BINNED' && e.count === 2)).toBe(true);
    expect(s.waitress.hands).toHaveLength(0);
    expect(s.actionChain.streak).toBe(3);
  });

  it('prunes invalidated tasks cleanly across CLEAN_SPILL, PICK_UP_COOKED_DISH, INTERACT_TABLE, DROP_ORDER_WHEEL, and bombed stations', () => {
    let s = makeState('lagoon_luau_5', { upgrades: { coffee_machine: 2, host_podium: 2, snack_counter: 2 } });
    s.waitress.pos = { x: 200, y: 650 };

    // Set up valid targets so actions enqueue cleanly
    const spill = spawnSpillAtAnchor(s)!;
    s.kitchen.passSlots[0].dishId = 'ds_lobster_roll';
    s.kitchen.passSlots[0].tableId = 'table_1';
    s.kitchen.passSlots[0].tableNumber = 1;
    s.tables[0].cleanState = 'dirty';
    s.tables[0].dirtyDishCount = 2;
    s.waitress.hands = [{ kind: 'ORDER_TICKET', tableId: 'table_2', dishId: 'ds_lobster_roll' }];

    // Enqueue: currentTask = DROP_ORDER_WHEEL, queue = [CLEAN_SPILL, PICK_UP_COOKED_DISH, INTERACT_TABLE, PICK_UP_COFFEE, PICK_UP_SNACK]
    s = dispatchAction(s, { type: 'TAP_ORDER_WHEEL' });
    s = dispatchAction(s, { type: 'TAP_SPILL', spillId: spill.id });
    s = dispatchAction(s, { type: 'TAP_PASS_SLOT', slotIndex: 0 });
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = dispatchAction(s, { type: 'TAP_COFFEE_STATION' });
    s = dispatchAction(s, { type: 'TAP_SNACK_STATION' });

    expect(s.waitress.currentTask?.actionType).toBe('DROP_ORDER_WHEEL');
    expect(s.waitress.queue.map((q) => q.actionType)).toEqual([
      'CLEAN_SPILL',
      'PICK_UP_COOKED_DISH',
      'INTERACT_TABLE',
      'PICK_UP_COFFEE',
      'PICK_UP_SNACK',
    ]);

    // Invalidate all targets simultaneously:
    // 1) Remove held ticket (invalidates current DROP_ORDER_WHEEL)
    s.waitress.hands = [];
    // 2) Remove spill (invalidates CLEAN_SPILL)
    s.hazards.spills = [];
    // 3) Clear pass slot 0 (invalidates PICK_UP_COOKED_DISH)
    s.kitchen.passSlots[0].dishId = null;
    s.kitchen.passSlots[0].tableId = null;
    // 4) Clean empty table_1 (invalidates INTERACT_TABLE)
    s.tables[0].cleanState = 'clean';
    s.tables[0].dirtyDishCount = 0;
    // 5) Bomb coffee station (invalidates PICK_UP_COFFEE; PICK_UP_SNACK stays valid!)
    applyStationBomb(s, 'coffee');

    pruneInvalidWaitressTasks(s);
    expect(s.waitress.currentTask).toBeNull();
    expect(s.waitress.queue.map((q) => q.actionType)).toEqual(['PICK_UP_SNACK']);
  });

  it('keeps Fast Dizzy clear of booths when currentTask is pruned in the aisle', () => {
    const isInsideAnyRawTable = (state: GameState): boolean =>
      state.tables.some((t) => {
        const halfW = t.size.width / 2;
        const halfH = t.size.height / 2;
        return (
          state.waitress.pos.x >= t.pos.x - halfW &&
          state.waitress.pos.x <= t.pos.x + halfW &&
          state.waitress.pos.y >= t.pos.y - halfH &&
          state.waitress.pos.y <= t.pos.y + halfH
        );
      });

    // Scenario A: Target table's party walks out while Fast Dizzy is mid-detour around table_1
    let s = makeState('hustle_hash_1', { activeBoosts: ['fast_waitress'] });
    s = stepSimulation(s, 3.5);
    const partyId = s.waitingQueueIds[0];
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId, tableId: 'table_3' });
    s = stepSimulation(s, 6.0); // party READY_TO_ORDER at table_3 (485, 566)

    // Place Dizzy directly above table_1 (485, 360) so straight line to table_3 (485, 484) passes table_1
    s.waitress.pos = { x: 485, y: 232 };
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_3' });

    let reachedDetour = false;
    for (let i = 0; i < 60; i++) {
      s = stepSimulation(s, 0.02);
      expect(s.waitress.isVaulting).toBe(false);
      if (Math.abs(s.waitress.pos.y - 360) < 15) {
        expect(Math.abs(s.waitress.pos.x - 485)).toBeGreaterThan(54);
        reachedDetour = true;
        break;
      }
    }
    expect(reachedDetour).toBe(true);

    // Trigger angry walkout on table_3's party mid-detour -> table_3 becomes clean & empty, invalidating currentTask!
    const targetParty = s.parties.find((p) => p.id === partyId)!;
    triggerAngryWalkout(s, targetParty, pruneWaitressQueueTarget);
    s = stepSimulation(s, 1.0);

    // Dizzy MUST remain strictly outside every table AABB and settled to idle!
    expect(isInsideAnyRawTable(s)).toBe(false);
    expect(s.waitress.isVaulting).toBe(false);
    expect(s.waitress.vaultProgress).toBe(0);
    expect(s.waitress.animState).toBe('idle');
    expect(s.waitress.currentTask).toBeNull();
    expect(s.waitress.pos.x).toBeGreaterThanOrEqual(WALKABLE_FLOOR_BOUNDS.x);
    expect(s.waitress.pos.x).toBeLessThanOrEqual(WALKABLE_FLOOR_BOUNDS.x + WALKABLE_FLOOR_BOUNDS.width);
    expect(s.waitress.pos.y).toBeGreaterThanOrEqual(WALKABLE_FLOOR_BOUNDS.y);
    expect(s.waitress.pos.y).toBeLessThanOrEqual(WALKABLE_FLOOR_BOUNDS.y + WALKABLE_FLOOR_BOUNDS.height);

    // Scenario B: Direct pruneWaitressQueueTarget mid-detour (e.g., Moppo cleans target spill while Dizzy moves)
    let sSpill = makeState('hustle_hash_4', { activeBoosts: ['fast_waitress'] });
    sSpill.waitress.pos = { x: 485, y: 232 };
    sSpill.hazards.spills.push({
      id: 'spill_vault_test',
      pos: { x: 485, y: 470 },
      radius: 28,
      ageSec: 0,
      isStinking: false,
      nearTableId: 'table_1',
      claimedByHelper: false,
    });
    sSpill = dispatchAction(sSpill, { type: 'TAP_SPILL', spillId: 'spill_vault_test' });

    let reachedSpillDetour = false;
    for (let i = 0; i < 60; i++) {
      sSpill = stepSimulation(sSpill, 0.02);
      expect(sSpill.waitress.isVaulting).toBe(false);
      if (Math.abs(sSpill.waitress.pos.y - 360) < 15) {
        expect(Math.abs(sSpill.waitress.pos.x - 485)).toBeGreaterThan(54);
        reachedSpillDetour = true;
        break;
      }
    }
    expect(reachedSpillDetour).toBe(true);

    sSpill.hazards.spills = [];
    pruneWaitressQueueTarget(sSpill, (t) => t.actionType === 'CLEAN_SPILL' && t.targetId === 'spill_vault_test');
    sSpill = stepSimulation(sSpill, 1.0);

    expect(isInsideAnyRawTable(sSpill)).toBe(false);
    expect(sSpill.waitress.isVaulting).toBe(false);
    expect(sSpill.waitress.animState).toBe('idle');
  });

  it('preserves strict FIFO order on 0-taskTimer PICK_UP_MENU arrival so TAP_DISH_BIN does not jump ahead of DELIVER_MENU for Mopsy (BUG-CHAL1-01 P1E1)', () => {
    let s = makeState('lagoon_luau_2', { seed: 91005 });

    // Advance until Mopsy arrives in WAITING_BLUE_HEARTS (Wave 2 on lagoon_luau_2)
    for (let i = 0; i < 400; i++) {
      s = stepSimulation(s, 0.05);
      const mopsy = s.parties.find(
        (p) => p.archetype === 'mopsy' && p.state === 'WAITING_BLUE_HEARTS',
      );
      if (mopsy) break;
    }
    const mopsy = s.parties.find(
      (p) => p.archetype === 'mopsy' && p.state === 'WAITING_BLUE_HEARTS',
    )!;
    expect(mopsy).toBeDefined();
    expect(mopsy.blueHearts).toBe(true);

    // Queue PICK_UP_MENU -> DELIVER_MENU(mopsy) -> PICK_UP_COFFEE
    s = dispatchAction(s, { type: 'TAP_PODIUM' });
    s = dispatchAction(s, { type: 'TAP_WAITING_PARTY', partyId: mopsy.id });
    s = dispatchAction(s, { type: 'TAP_COFFEE_STATION' });
    expect(s.waitress.currentTask?.actionType).toBe('PICK_UP_MENU');
    expect(s.waitress.queue.map((q) => q.actionType)).toEqual(['DELIVER_MENU', 'PICK_UP_COFFEE']);

    // Step 1/60s frames until the exact 0-taskTimer PICK_UP_MENU completion frame
    let hitArrivalFrame = false;
    for (let i = 0; i < 600; i++) {
      s = stepSimulation(s, 1 / 60);
      if (
        s.waitress.currentTask === null &&
        s.waitress.taskTimer === 0 &&
        s.waitress.hands.some((h) => h.kind === 'MENU')
      ) {
        hitArrivalFrame = true;
        break;
      }
    }
    expect(hitArrivalFrame).toBe(true);
    expect(s.waitress.queue.map((q) => q.actionType)).toEqual(['DELIVER_MENU', 'PICK_UP_COFFEE']);
    s = consumeEvents(s).state;

    // Dispatch TAP_DISH_BIN on the exact 0-taskTimer completion frame -> MUST append to tail (strict FIFO)
    s = dispatchAction(s, { type: 'TAP_DISH_BIN' });
    expect(s.waitress.currentTask).toBeNull();
    expect(s.waitress.queue.map((q) => q.actionType)).toEqual([
      'DELIVER_MENU',
      'PICK_UP_COFFEE',
      'DROP_DISH_BIN',
    ]);

    // Next tick pops DELIVER_MENU first (not DROP_DISH_BIN)
    s = stepSimulation(s, 1 / 60);
    expect(s.waitress.currentTask?.actionType).toBe('DELIVER_MENU');
    expect(s.waitress.queue.map((q) => q.actionType)).toEqual(['PICK_UP_COFFEE', 'DROP_DISH_BIN']);

    // Run until all 3 tasks complete; verify Mopsy was cured before Dish Bin ran
    const eventOrder: string[] = [];
    for (let i = 0; i < 600; i++) {
      s = stepSimulation(s, 0.05);
      const consumed = consumeEvents(s);
      s = consumed.state;
      for (const ev of consumed.events) {
        if (ev.type === 'SOOTHE_MENU' || ev.type === 'DISHES_BINNED') {
          eventOrder.push(ev.type);
        }
      }
      if (s.waitress.currentTask === null && s.waitress.queue.length === 0 && s.waitress.taskTimer === 0) {
        break;
      }
    }

    const mopsyAfter = s.parties.find((p) => p.id === mopsy.id)!;
    expect(mopsyAfter.blueHearts).toBe(false);
    expect(mopsyAfter.state).toBe('WAITING_IN_LINE');
    expect(eventOrder).toEqual(['SOOTHE_MENU', 'DISHES_BINNED']);
    expect(s.waitress.hands).toHaveLength(0);
  });

  it('atomically rejects TAP_PASS_SLOT with queue_full at 8/8 queue on 0-taskTimer completion frame without inserting DROP_ORDER_WHEEL (BUG-CHAL1-01 P1E2)', () => {
    let s = makeState('hustle_hash_1', {
      seed: 91006,
      upgrades: { coffee_machine: 2, host_podium: 2 },
    });
    s.waitress.pos = { x: 200, y: 650 }; // far from coffee station so queue fills while walking
    s.waitress.hands = [
      {
        kind: 'ORDER_TICKET',
        tableId: 'table_2',
        dishId: 'gs_cheeseburger',
        tableNumber: 2,
      },
    ];
    s.kitchen.passSlots[0].dishId = 'gs_cheeseburger';
    s.kitchen.passSlots[0].tableId = 'table_1';
    s.kitchen.passSlots[0].tableNumber = 1;

    // 1 active PICK_UP_COFFEE + 8 queued tasks = exact MAX_WAITRESS_ACTION_QUEUE (8)
    s = dispatchAction(s, { type: 'TAP_COFFEE_STATION' });
    for (let i = 0; i < MAX_WAITRESS_ACTION_QUEUE; i++) {
      s = dispatchAction(s, { type: i % 2 === 0 ? 'TAP_PODIUM' : 'TAP_COFFEE_STATION' });
    }
    expect(s.waitress.currentTask?.actionType).toBe('PICK_UP_COFFEE');
    expect(s.waitress.queue).toHaveLength(MAX_WAITRESS_ACTION_QUEUE);

    // Step 1/60s frames until PICK_UP_COFFEE completes (0-taskTimer arrival frame, queue still 8/8)
    let hitArrivalFrame = false;
    for (let i = 0; i < 600; i++) {
      s = stepSimulation(s, 1 / 60);
      if (
        s.waitress.currentTask === null &&
        s.waitress.taskTimer === 0 &&
        s.waitress.hands.some((h) => h.kind === 'COFFEE_CUP')
      ) {
        hitArrivalFrame = true;
        break;
      }
    }
    expect(hitArrivalFrame).toBe(true);
    expect(s.waitress.queue).toHaveLength(MAX_WAITRESS_ACTION_QUEUE);
    expect(s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET')).toBe(true);

    const queueIdsBefore = s.waitress.queue.map((q) => q.id);
    s = consumeEvents(s).state;

    // Tap ready Pass Slot 0 while holding ORDER_TICKET at 8/8 full queue on 0-timer completion frame
    s = dispatchAction(s, { type: 'TAP_PASS_SLOT', slotIndex: 0 });
    const rejected = consumeEvents(s).events.filter((e) => e.type === 'ACTION_REJECTED');

    expect(rejected).toHaveLength(1);
    expect(rejected[0].type === 'ACTION_REJECTED' && rejected[0].reason).toBe('queue_full');
    expect(s.waitress.currentTask).toBeNull();
    expect(s.waitress.queue).toHaveLength(MAX_WAITRESS_ACTION_QUEUE);
    expect(s.waitress.queue.map((q) => q.id)).toEqual(queueIdsBefore);
    expect(s.waitress.queue.some((q) => q.actionType === 'DROP_ORDER_WHEEL')).toBe(false);
    expect(s.waitress.queue.some((q) => q.actionType === 'PICK_UP_COOKED_DISH')).toBe(false);

    // Subcase: at 7/8 queue on the same 0-timer completion frame, TAP_PASS_SLOT cleanly appends ONLY PICK_UP_COOKED_DISH (8/8, 0 rejections)
    let s7 = dispatchAction(s, { type: 'CANCEL_QUEUE_INDEX', index: MAX_WAITRESS_ACTION_QUEUE - 1 });
    expect(s7.waitress.currentTask).toBeNull();
    expect(s7.waitress.queue).toHaveLength(MAX_WAITRESS_ACTION_QUEUE - 1);
    s7 = consumeEvents(s7).state;

    s7 = dispatchAction(s7, { type: 'TAP_PASS_SLOT', slotIndex: 0 });
    expect(consumeEvents(s7).events.some((e) => e.type === 'ACTION_REJECTED')).toBe(false);
    expect(s7.waitress.currentTask).toBeNull();
    expect(s7.waitress.queue).toHaveLength(MAX_WAITRESS_ACTION_QUEUE);
    expect(s7.waitress.queue[MAX_WAITRESS_ACTION_QUEUE - 1].actionType).toBe('PICK_UP_COOKED_DISH');
    expect(s7.waitress.queue.some((q) => q.actionType === 'DROP_ORDER_WHEEL')).toBe(false);
  });

  it('preserves FIFO order on DROP_ORDER_WHEEL auto-drop completion frame so TAP_TABLE(table_3) queues behind PICK_UP_COOKED_DISH (BUG-CHAL1-01 P1E3)', () => {
    let s = makeState('hustle_hash_1', { seed: 91007 });

    // Seat Wave 1 at table_1, take order, and drop on wheel so Plate 1 cooks to pass slot 0
    s = stepSimulation(s, 3.5);
    const p1Id = s.waitingQueueIds[0];
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: p1Id, tableId: 'table_1' });
    s = stepSimulation(s, 6.0);
    expect(s.parties.find((p) => p.id === p1Id)?.state).toBe('READY_TO_ORDER');
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = dispatchAction(s, { type: 'TAP_ORDER_WHEEL' });

    // Wait for Wave 2, seat at table_2; wait for Wave 3, seat at table_3
    for (let i = 0; i < 400; i++) {
      s = stepSimulation(s, 0.05);
      if (s.tables[1].occupiedByPartyId === null && s.waitingQueueIds.length > 0) {
        const w2 = s.parties.find(
          (p) => p.id === s.waitingQueueIds[0] && p.state === 'WAITING_IN_LINE',
        );
        if (w2) {
          s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: w2.id, tableId: 'table_2' });
        }
      }
      if (
        s.tables[1].occupiedByPartyId !== null &&
        s.tables[2].occupiedByPartyId === null &&
        s.waitingQueueIds.length > 0
      ) {
        const w3 = s.parties.find(
          (p) => p.id === s.waitingQueueIds[0] && p.state === 'WAITING_IN_LINE',
        );
        if (w3) {
          s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: w3.id, tableId: 'table_3' });
        }
      }
      const t2Party = s.parties.find((p) => p.id === s.tables[1].occupiedByPartyId);
      const t3Party = s.parties.find((p) => p.id === s.tables[2].occupiedByPartyId);
      if (
        s.kitchen.passSlots[0].dishId !== null &&
        s.kitchen.passSlots[0].tableId === 'table_1' &&
        t2Party?.state === 'READY_TO_ORDER' &&
        t3Party?.state === 'READY_TO_ORDER'
      ) {
        break;
      }
    }

    expect(s.kitchen.passSlots[0].tableId).toBe('table_1');
    expect(s.parties.find((p) => p.id === s.tables[1].occupiedByPartyId)?.state).toBe(
      'READY_TO_ORDER',
    );
    expect(s.parties.find((p) => p.id === s.tables[2].occupiedByPartyId)?.state).toBe(
      'READY_TO_ORDER',
    );

    // Take table_2 order so Dizzy holds ORDER_TICKET(table_2) and stands at table_2 (idle)
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_2' });
    for (let i = 0; i < 200; i++) {
      s = stepSimulation(s, 0.05);
      if (
        s.waitress.currentTask === null &&
        s.waitress.queue.length === 0 &&
        s.waitress.taskTimer === 0 &&
        s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET' && h.tableId === 'table_2')
      ) {
        break;
      }
    }
    expect(s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET' && h.tableId === 'table_2')).toBe(
      true,
    );

    // Tap Pass Slot 0 -> T3-02 auto-drop sets currentTask = DROP_ORDER_WHEEL, queue = [PICK_UP_COOKED_DISH]
    s = dispatchAction(s, { type: 'TAP_PASS_SLOT', slotIndex: 0 });
    expect(s.waitress.currentTask?.actionType).toBe('DROP_ORDER_WHEEL');
    expect(s.waitress.queue.map((q) => q.actionType)).toEqual(['PICK_UP_COOKED_DISH']);

    // Step 1/60s frames until the exact DROP_ORDER_WHEEL 0-taskTimer completion frame
    let hitWheelArrival = false;
    for (let i = 0; i < 600; i++) {
      s = stepSimulation(s, 1 / 60);
      if (
        s.waitress.currentTask === null &&
        s.waitress.taskTimer === 0 &&
        !s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET')
      ) {
        hitWheelArrival = true;
        break;
      }
    }
    expect(hitWheelArrival).toBe(true);
    expect(s.waitress.queue.map((q) => q.actionType)).toEqual(['PICK_UP_COOKED_DISH']);

    // Dispatch TAP_TABLE(table_3) on the exact DROP_ORDER_WHEEL completion frame -> MUST append behind PICK_UP_COOKED_DISH
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_3' });
    expect(s.waitress.currentTask).toBeNull();
    expect(s.waitress.queue.map((q) => q.actionType)).toEqual([
      'PICK_UP_COOKED_DISH',
      'INTERACT_TABLE',
    ]);
    expect(s.waitress.queue[1].targetId).toBe('table_3');

    // Next tick pops PICK_UP_COOKED_DISH FIRST
    s = stepSimulation(s, 1 / 60);
    expect(s.waitress.currentTask?.actionType).toBe('PICK_UP_COOKED_DISH');
    expect(s.waitress.queue.map((q) => q.actionType)).toEqual(['INTERACT_TABLE']);

    // Verify Dizzy picks up Plate 1 BEFORE taking table_3's order
    let pickedPlateBeforeTable3Order = false;
    for (let i = 0; i < 400; i++) {
      s = stepSimulation(s, 0.05);
      const t3Party = s.parties.find((p) => p.id === s.tables[2].occupiedByPartyId);
      const holdsPlate1 = s.waitress.hands.some(
        (h) => h.kind === 'COOKED_DISH' && h.tableId === 'table_1',
      );
      if (holdsPlate1 && t3Party?.state === 'READY_TO_ORDER') {
        pickedPlateBeforeTable3Order = true;
      }
      if (s.waitress.currentTask === null && s.waitress.queue.length === 0 && s.waitress.taskTimer === 0) {
        break;
      }
    }
    expect(pickedPlateBeforeTable3Order).toBe(true);
    expect(s.waitress.hands.some((h) => h.kind === 'COOKED_DISH' && h.tableId === 'table_1')).toBe(
      true,
    );
    expect(s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET' && h.tableId === 'table_3')).toBe(
      true,
    );
  });

  it('preserves strict FIFO order when Phase 5 (Moppo spill clean) or Phase 6 (guest walkout) prunes currentTask with a non-empty queue', () => {
    // Subcase A: Phase 5 (stepHazards) — Moppo cleans Dizzy's targeted spill mid-step
    let sHazard = makeState('hustle_hash_4', {
      seed: 91008,
      upgrades: { venue_helper: 1, coffee_machine: 2, host_podium: 2 },
    });
    sHazard.nextSpillAtSec = 0;
    const spill = spawnSpillAtAnchor(sHazard)!;
    expect(spill).not.toBeNull();

    // Place Dizzy far from spill and place Moppo on spill about to finish cleaning on the next 1/60s tick
    sHazard.waitress.pos = { x: 200, y: 650 };
    sHazard.stations.helper!.pos = { ...spill.pos };
    sHazard.stations.helper!.state = 'moving_to_target';
    sHazard.stations.helper!.targetHazardId = spill.id;
    sHazard.stations.helper!.workTimer = 0.01;
    spill.claimedByHelper = true;

    sHazard = dispatchAction(sHazard, { type: 'TAP_SPILL', spillId: spill.id });
    sHazard = dispatchAction(sHazard, { type: 'TAP_PODIUM' });
    sHazard = dispatchAction(sHazard, { type: 'TAP_COFFEE_STATION' });
    expect(sHazard.waitress.currentTask?.actionType).toBe('CLEAN_SPILL');
    expect(sHazard.waitress.queue.map((q) => q.actionType)).toEqual([
      'PICK_UP_MENU',
      'PICK_UP_COFFEE',
    ]);

    sHazard.stations.helper!.state = 'working';
    // Step 1/60s -> Phase 5 Moppo finishes spill and prunes Dizzy's currentTask
    sHazard = stepSimulation(sHazard, 1 / 60);
    expect(sHazard.status).toBe('active');
    expect(sHazard.hazards.spills).toHaveLength(0);
    expect(sHazard.waitress.currentTask).toBeNull();
    expect(sHazard.waitress.taskTimer).toBe(0);
    expect(sHazard.waitress.queue.map((q) => q.actionType)).toEqual([
      'PICK_UP_MENU',
      'PICK_UP_COFFEE',
    ]);

    // Dispatching TAP_DISH_BIN on this exact pruned frame MUST append to tail, NOT jump ahead!
    sHazard = dispatchAction(sHazard, { type: 'TAP_DISH_BIN' });
    expect(sHazard.waitress.currentTask).toBeNull();
    expect(sHazard.waitress.queue.map((q) => q.actionType)).toEqual([
      'PICK_UP_MENU',
      'PICK_UP_COFFEE',
      'DROP_DISH_BIN',
    ]);

    sHazard = stepSimulation(sHazard, 1 / 60);
    expect(sHazard.waitress.currentTask?.actionType).toBe('PICK_UP_MENU');
    expect(sHazard.waitress.queue.map((q) => q.actionType)).toEqual([
      'PICK_UP_COFFEE',
      'DROP_DISH_BIN',
    ]);

    // Subcase B: Phase 6 (stepCustomers) — seated WAITING_FOR_FOOD guest walkout clears pass slot 0 & prunes Dizzy's PICK_UP_COOKED_DISH
    let sWalk = makeState('hustle_hash_1', {
      seed: 91009,
      upgrades: { coffee_machine: 2, host_podium: 2 },
    });
    sWalk = stepSimulation(sWalk, 3.5);
    const p1Id = sWalk.waitingQueueIds[0];
    sWalk = dispatchAction(sWalk, { type: 'SEAT_PARTY', partyId: p1Id, tableId: 'table_1' });
    sWalk = stepSimulation(sWalk, 6.0);
    const seated = sWalk.parties.find((p) => p.id === p1Id)!;
    expect(seated.state).toBe('READY_TO_ORDER');

    // Transition guest to WAITING_FOR_FOOD with dish plated on pass slot 0, on the brink of angry walkout
    seated.state = 'WAITING_FOR_FOOD';
    seated.orderedDishId = 'gs_cheeseburger';
    seated.hearts = 0.0001;
    sWalk.kitchen.passSlots[0].dishId = 'gs_cheeseburger';
    sWalk.kitchen.passSlots[0].tableId = 'table_1';
    sWalk.kitchen.passSlots[0].tableNumber = 1;
    sWalk.waitress.pos = { x: 1000, y: 650 };

    sWalk = dispatchAction(sWalk, { type: 'TAP_PASS_SLOT', slotIndex: 0 });
    sWalk = dispatchAction(sWalk, { type: 'TAP_PODIUM' });
    sWalk = dispatchAction(sWalk, { type: 'TAP_COFFEE_STATION' });
    expect(sWalk.waitress.currentTask?.actionType).toBe('PICK_UP_COOKED_DISH');
    expect(sWalk.waitress.queue.map((q) => q.actionType)).toEqual(['PICK_UP_MENU', 'PICK_UP_COFFEE']);

    // Step 1/60s -> Phase 6 walkout triggers cleanupOrphanedKitchenOrders and prunes Dizzy's currentTask immediately
    sWalk = stepSimulation(sWalk, 1 / 60);
    expect(sWalk.status).toBe('active');
    expect(sWalk.walkouts).toBe(1);
    expect(sWalk.kitchen.passSlots[0].dishId).toBeNull();
    expect(sWalk.waitress.currentTask).toBeNull();
    expect(sWalk.waitress.taskTimer).toBe(0);
    expect(sWalk.waitress.queue.map((q) => q.actionType)).toEqual(['PICK_UP_MENU', 'PICK_UP_COFFEE']);

    // Dispatching TAP_DISH_BIN on this pruned frame MUST append to tail (strict FIFO)
    sWalk = dispatchAction(sWalk, { type: 'TAP_DISH_BIN' });
    expect(sWalk.waitress.currentTask).toBeNull();
    expect(sWalk.waitress.queue.map((q) => q.actionType)).toEqual([
      'PICK_UP_MENU',
      'PICK_UP_COFFEE',
      'DROP_DISH_BIN',
    ]);

    sWalk = stepSimulation(sWalk, 1 / 60);
    expect(sWalk.waitress.currentTask?.actionType).toBe('PICK_UP_MENU');
    expect(sWalk.waitress.queue.map((q) => q.actionType)).toEqual(['PICK_UP_COFFEE', 'DROP_DISH_BIN']);
  });

  it('CLEAR_QUEUE stops a detour or a mop without losing cargo or awarding unearned cleanup', () => {
    // Subcase A: Mid-detour Fast Dizzy walking to bus dirty table_3
    let sVault = makeState('hustle_hash_1', {
      seed: 95001,
      activeBoosts: ['fast_waitress'],
    });
    const t1 = sVault.tables.find((t) => t.id === 'table_1')!;
    const t3 = sVault.tables.find((t) => t.id === 'table_3')!;
    t3.cleanState = 'dirty';
    t3.dirtyDishCount = 2;

    // Position Dizzy directly on opposite side of table_1 along ray from table_3.servicePos through table_1.pos
    const rdx = t1.pos.x - t3.servicePos.x;
    const rdy = t1.pos.y - t3.servicePos.y;
    const rlen = Math.hypot(rdx, rdy) || 1;
    sVault.waitress.pos = {
      x: t1.pos.x + (rdx / rlen) * 140,
      y: t1.pos.y + (rdy / rlen) * 140,
    };
    sVault = dispatchAction(sVault, { type: 'TAP_TABLE', tableId: 'table_3' });

    let caughtDetour = false;
    for (let i = 0; i < 80; i++) {
      sVault = stepSimulation(sVault, 0.02);
      expect(sVault.waitress.isVaulting).toBe(false);
      if (Math.abs(sVault.waitress.pos.y - 360) < 15) {
        expect(Math.abs(sVault.waitress.pos.x - 485)).toBeGreaterThan(54);
        caughtDetour = true;
        break;
      }
    }
    expect(caughtDetour).toBe(true);
    expect(sVault.waitress.currentTask?.actionType).toBe('INTERACT_TABLE');

    // Dispatch CLEAR_QUEUE mid-detour -> currentTask cleared immediately, Dizzy stays outside raw table AABBs
    sVault = dispatchAction(sVault, { type: 'CLEAR_QUEUE' });
    expect(sVault.waitress.currentTask).toBeNull();
    expect(sVault.waitress.queue).toHaveLength(0);

    sVault = stepSimulation(sVault, 2.0);
    expect(sVault.waitress.isVaulting).toBe(false);
    expect(sVault.waitress.animState).toBe('idle');
    expect(sVault.waitress.currentTask).toBeNull();
    // Must land strictly outside every raw table AABB
    for (const tbl of sVault.tables) {
      const insideRaw =
        sVault.waitress.pos.x >= tbl.pos.x - tbl.size.width / 2 &&
        sVault.waitress.pos.x <= tbl.pos.x + tbl.size.width / 2 &&
        sVault.waitress.pos.y >= tbl.pos.y - tbl.size.height / 2 &&
        sVault.waitress.pos.y <= tbl.pos.y + tbl.size.height / 2;
      expect(insideRaw, `Dizzy stranded inside ${tbl.id}`).toBe(false);
    }
    // Cancelled bus task MUST NEVER execute
    expect(sVault.tables.find((t) => t.id === 'table_3')!.cleanState).toBe('dirty');

    // Subcase B: Clearing queued work while scrubbing a tapped spill.
    let sMop = makeState('hustle_hash_4', { seed: 95002 });
    sMop.nextSpillAtSec = 0;
    sMop.waitress.hands = [{ kind: 'COFFEE_CUP' }];
    sMop.waitress.pos = { x: 640, y: 450 };
    sMop.hazards.spills.push({
      id: 'spill_midwalk',
      pos: { x: 760, y: 450 },
      radius: 28,
      ageSec: 0,
      isStinking: false,
      nearTableId: null,
      claimedByHelper: false,
    });

    sMop = dispatchAction(sMop, { type: 'TAP_SPILL', spillId: 'spill_midwalk' });
    sMop = dispatchAction(sMop, { type: 'TAP_DISH_BIN' });
    expect(sMop.waitress.currentTask?.actionType).toBe('CLEAN_SPILL');

    let caughtMop = false;
    for (let i = 0; i < 60; i++) {
      sMop = stepSimulation(sMop, 0.05);
      if (sMop.waitress.animState === 'mop_spill' && sMop.waitress.taskTimer > 0) {
        caughtMop = true;
        break;
      }
    }
    expect(caughtMop).toBe(true);
    expect(sMop.waitress.queue[0]?.actionType).toBe('DROP_DISH_BIN');

    // Stop releases the unfinished spill for another tap or a helper.
    sMop = dispatchAction(sMop, { type: 'CLEAR_QUEUE' });
    expect(sMop.waitress.currentTask).toBeNull();
    expect(sMop.waitress.queue).toHaveLength(0);
    expect(sMop.waitress.moppingSpillId).toBeUndefined();
    expect(sMop.waitress.taskTimer).toBe(0);

    sMop = stepSimulation(sMop, 5.0);
    expect(sMop.waitress.animState).toBe('idle');
    expect(sMop.waitress.taskTimer).toBe(0);
    expect(sMop.hazards.spills.map(s => s.id)).toEqual(['spill_midwalk']);
    const retry = dispatchAction(sMop, { type: 'TAP_SPILL', spillId: 'spill_midwalk' });
    expect(stepSimulation(retry, 4).hazards.spills).toHaveLength(0);
    // Held coffee cup MUST be preserved (cancelled Dish Bin dump never ran)
    expect(sMop.waitress.hands).toEqual([{ kind: 'COFFEE_CUP' }]);
  });

  it('CANCEL_QUEUE_INDEX ignores fractional, negative, out-of-bounds, and NaN indices without mutating queue', () => {
    let s = makeState('hustle_hash_1', {
      seed: 95003,
      upgrades: { coffee_machine: 2, host_podium: 2 },
    });
    s.waitress.pos = { x: 1000, y: 650 };
    s = dispatchAction(s, { type: 'TAP_PODIUM' });
    s = dispatchAction(s, { type: 'TAP_COFFEE_STATION' });
    s = dispatchAction(s, { type: 'TAP_DISH_BIN' });
    expect(s.waitress.queue.map((q) => q.actionType)).toEqual(['PICK_UP_COFFEE', 'DROP_DISH_BIN']);

    for (const badIdx of [0.5, 1.2, -1, 2, 99, Number.NaN, Number.POSITIVE_INFINITY]) {
      s = dispatchAction(s, { type: 'CANCEL_QUEUE_INDEX', index: badIdx });
      expect(s.waitress.queue.map((q) => q.actionType), `index=${badIdx}`).toEqual([
        'PICK_UP_COFFEE',
        'DROP_DISH_BIN',
      ]);
    }
  });

  it('CANCEL_QUEUE_INDEX(0) removing queued PICK_UP_MENU immediately prunes orphaned DELIVER_MENU(mopsy) so re-queue cures Mopsy cleanly', () => {
    // Wait on lagoon_luau_2 until Wave 1 (Poppy) and Wave 2 (gloomy Mopsy) are both waiting in line
    let base = makeState('lagoon_luau_2', { seed: 2022 });
    base.nextSpillAtSec = 0;
    for (let i = 0; i < 300; i++) {
      base = stepSimulation(base, 0.05);
      const poppy = base.parties.find((p) => p.archetype === 'poppy' && p.state === 'WAITING_IN_LINE');
      const mopsy = base.parties.find(
        (p) => p.archetype === 'mopsy' && p.state === 'WAITING_BLUE_HEARTS',
      );
      if (poppy && mopsy) break;
    }
    const poppy = base.parties.find((p) => p.archetype === 'poppy' && p.state === 'WAITING_IN_LINE')!;
    const mopsy = base.parties.find(
      (p) => p.archetype === 'mopsy' && p.state === 'WAITING_BLUE_HEARTS',
    )!;
    expect(poppy).toBeDefined();
    expect(mopsy).toBeDefined();

    // Case A: Busy Dizzy on hand-free INTERACT_TABLE (check collection on table_1) -> hands finish completely empty!
    let sTable = dispatchAction(base, { type: 'SEAT_PARTY', partyId: poppy.id, tableId: 'table_1' });
    const poppySeated = sTable.parties.find((p) => p.id === poppy.id)!;
    poppySeated.state = 'READY_FOR_CHECK';
    poppySeated.pos = { ...sTable.tables[0].pos };
    sTable.waitress.pos = { x: 1050, y: 650 }; // far from table_1 so INTERACT_TABLE stays currentTask

    sTable = dispatchAction(sTable, { type: 'TAP_TABLE', tableId: 'table_1' });
    sTable = dispatchAction(sTable, { type: 'TAP_PODIUM' });
    sTable = dispatchAction(sTable, { type: 'TAP_WAITING_PARTY', partyId: mopsy.id });
    expect(sTable.waitress.currentTask?.actionType).toBe('INTERACT_TABLE');
    expect(sTable.waitress.queue.map((q) => `${q.actionType}:${q.targetId}`)).toEqual([
      'PICK_UP_MENU:podium',
      `DELIVER_MENU:${mopsy.id}`,
    ]);

    // Cancel badge #1 (PICK_UP_MENU at index 0) -> orphaned DELIVER_MENU(mopsy) MUST prune immediately!
    sTable = dispatchAction(sTable, { type: 'CANCEL_QUEUE_INDEX', index: 0 });
    expect(sTable.waitress.currentTask?.actionType).toBe('INTERACT_TABLE');
    expect(sTable.waitress.queue).toEqual([]);

    // Re-queue TAP_PODIUM -> TAP_WAITING_PARTY(mopsy.id) cleanly queues both and cures Mopsy
    sTable = dispatchAction(sTable, { type: 'TAP_PODIUM' });
    sTable = dispatchAction(sTable, { type: 'TAP_WAITING_PARTY', partyId: mopsy.id });
    expect(sTable.selectedPartyId).toBeNull();
    expect(sTable.waitress.queue.map((q) => `${q.actionType}:${q.targetId}`)).toEqual([
      'PICK_UP_MENU:podium',
      `DELIVER_MENU:${mopsy.id}`,
    ]);

    sTable = stepSimulation(sTable, 12.0);
    const curedA = sTable.parties.find((p) => p.id === mopsy.id)!;
    expect(curedA.blueHearts).toBe(false);
    expect(curedA.state).toBe('WAITING_IN_LINE');
    expect(sTable.waitress.hands).toEqual([]);
    expect(sTable.waitress.queue).toEqual([]);

    // Case B: Busy Dizzy on PICK_UP_COFFEE -> cancel index 0 -> re-queue Podium + Mopsy cures Mopsy with no leftover MENU
    let sCoffee = base;
    sCoffee.waitress.pos = { x: 250, y: 650 };
    sCoffee = dispatchAction(sCoffee, { type: 'TAP_COFFEE_STATION' });
    sCoffee = dispatchAction(sCoffee, { type: 'TAP_PODIUM' });
    sCoffee = dispatchAction(sCoffee, { type: 'TAP_WAITING_PARTY', partyId: mopsy.id });
    expect(sCoffee.waitress.currentTask?.actionType).toBe('PICK_UP_COFFEE');
    expect(sCoffee.waitress.queue.map((q) => q.actionType)).toEqual(['PICK_UP_MENU', 'DELIVER_MENU']);

    sCoffee = dispatchAction(sCoffee, { type: 'CANCEL_QUEUE_INDEX', index: 0 });
    expect(sCoffee.waitress.queue).toEqual([]);

    sCoffee = dispatchAction(sCoffee, { type: 'TAP_PODIUM' });
    sCoffee = dispatchAction(sCoffee, { type: 'TAP_WAITING_PARTY', partyId: mopsy.id });
    expect(sCoffee.selectedPartyId).toBeNull();
    expect(sCoffee.waitress.queue.map((q) => `${q.actionType}:${q.targetId}`)).toEqual([
      'PICK_UP_MENU:podium',
      `DELIVER_MENU:${mopsy.id}`,
    ]);

    sCoffee = stepSimulation(sCoffee, 12.0);
    const curedB = sCoffee.parties.find((p) => p.id === mopsy.id)!;
    expect(curedB.blueHearts).toBe(false);
    expect(curedB.state).toBe('WAITING_IN_LINE');
    expect(sCoffee.waitress.hands).toEqual([{ kind: 'COFFEE_CUP' }]);
  });

  it('Baron Von Crumb station_bomb hitting podium prunes BOTH PICK_UP_MENU and orphaned DELIVER_MENU(mopsy)', () => {
    // Subcase A: Direct applyStationBomb + 1 tick
    let sDirect = makeState('lagoon_luau_2', { seed: 2024 });
    sDirect.nextSpillAtSec = 0;
    for (let i = 0; i < 300; i++) {
      sDirect = stepSimulation(sDirect, 0.05);
      if (sDirect.parties.some((p) => p.archetype === 'mopsy' && p.state === 'WAITING_BLUE_HEARTS')) {
        break;
      }
    }
    const mopsy = sDirect.parties.find(
      (p) => p.archetype === 'mopsy' && p.state === 'WAITING_BLUE_HEARTS',
    )!;
    sDirect.waitress.pos = { x: 250, y: 650 };
    sDirect = dispatchAction(sDirect, { type: 'TAP_COFFEE_STATION' });
    sDirect = dispatchAction(sDirect, { type: 'TAP_PODIUM' });
    sDirect = dispatchAction(sDirect, { type: 'TAP_WAITING_PARTY', partyId: mopsy.id });
    expect(sDirect.waitress.currentTask?.actionType).toBe('PICK_UP_COFFEE');
    expect(sDirect.waitress.queue.map((q) => q.actionType)).toEqual(['PICK_UP_MENU', 'DELIVER_MENU']);

    applyStationBomb(sDirect, 'podium');
    sDirect = stepSimulation(sDirect, 0.05);
    expect(sDirect.waitress.currentTask?.actionType).toBe('PICK_UP_COFFEE');
    expect(sDirect.waitress.queue).toEqual([]);

    // Subcase B: Live airborne Baron Von Crumb station_bomb impacting podium during stepSimulation prunes on the exact impact tick
    let sBoss = makeState('moonbase_malt_5', { seed: 95010 });
    sBoss.nextWaveIndex = sBoss.totalPlannedParties;
    sBoss.nextSpillAtSec = 0;
    sBoss.nextRocketAtSec = 0;
    sBoss.waitress.pos = { x: 250, y: 650 };
    // Inject seated Baron Von Crumb and waiting Mopsy
    const slot0 = VENUE_LAYOUTS.moonbase_malt.stations.queueSlots[0];
    const mopsyBoss = {
      id: 'party_mopsy_bomb',
      archetype: 'mopsy' as const,
      isVip: false,
      size: 2,
      seatColors: ['purple' as const, 'purple' as const],
      hearts: 3.0,
      maxHearts: 3.0,
      blueHearts: true,
      moodTier: 'neutral' as const,
      state: 'WAITING_BLUE_HEARTS' as const,
      stateTimer: 0,
      stateDuration: 0,
      assignedTableId: null,
      queueSlot: 0,
      pos: { ...slot0 },
      targetPos: { ...slot0 },
      facing: 'right' as const,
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
    const vanBoss = {
      ...mopsyBoss,
      id: 'party_van_bomb',
      archetype: 'vip_baron_crumb' as const,
      isVip: true,
      blueHearts: false,
      moodTier: 'ecstatic' as const,
      state: 'EATING' as const,
      stateDuration: 100,
      assignedTableId: 'table_1',
      queueSlot: null,
      pos: { ...sBoss.tables[0].pos },
      targetPos: { ...sBoss.tables[0].pos },
    };
    sBoss.tables[0].occupiedByPartyId = vanBoss.id;
    sBoss.parties.push(mopsyBoss, vanBoss);
    sBoss.waitingQueueIds.push(mopsyBoss.id);

    sBoss = dispatchAction(sBoss, { type: 'TAP_COFFEE_STATION' });
    sBoss = dispatchAction(sBoss, { type: 'TAP_PODIUM' });
    sBoss = dispatchAction(sBoss, { type: 'TAP_WAITING_PARTY', partyId: mopsyBoss.id });
    expect(sBoss.waitress.queue.map((q) => q.actionType)).toEqual(['PICK_UP_MENU', 'DELIVER_MENU']);

    const atk = spawnVipBossAttack(sBoss, vanBoss, 'station_bomb')!;
    expect(atk).not.toBeNull();
    atk.targetId = 'podium';
    atk.targetPos = { ...sBoss.stations.podium.pos };
    atk.progress = 0.99;

    // 1 single tick -> airborne bomb impacts podium in Phase 5 -> BOTH PICK_UP_MENU & DELIVER_MENU pruned on same tick!
    sBoss = stepSimulation(sBoss, 0.05);
    expect(sBoss.hazards.disabledStations.podium).toBeGreaterThan(0);
    expect(sBoss.waitress.queue).toEqual([]);
  });

  it('cancelling queued INTERACT_TABLE (order-taking) ahead of DROP_ORDER_WHEEL with 0 tickets immediately prunes orphaned DROP_ORDER_WHEEL', () => {
    let s = makeState('hustle_hash_1', { seed: 95011 });
    s = stepSimulation(s, 3.5);
    const p1Id = s.waitingQueueIds[0];
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: p1Id, tableId: 'table_1' });
    s = stepSimulation(s, 6.0);
    expect(s.parties.find((p) => p.id === p1Id)?.state).toBe('READY_TO_ORDER');
    expect(s.waitress.hands).toEqual([]);

    // Busy Dizzy walking to Coffee Station, then queue INTERACT_TABLE(table_1) + DROP_ORDER_WHEEL
    s.waitress.pos = { x: 250, y: 650 };
    s = dispatchAction(s, { type: 'TAP_COFFEE_STATION' });
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = dispatchAction(s, { type: 'TAP_ORDER_WHEEL' });
    expect(s.waitress.currentTask?.actionType).toBe('PICK_UP_COFFEE');
    expect(s.waitress.queue.map((q) => q.actionType)).toEqual(['INTERACT_TABLE', 'DROP_ORDER_WHEEL']);

    // Branch A: Cancel index 0 (INTERACT_TABLE) -> orphaned DROP_ORDER_WHEEL pruned immediately!
    const sCancel = dispatchAction(s, { type: 'CANCEL_QUEUE_INDEX', index: 0 });
    expect(sCancel.waitress.currentTask?.actionType).toBe('PICK_UP_COFFEE');
    expect(sCancel.waitress.queue).toEqual([]);

    // Branch B: Seated guest walks out angrily -> both INTERACT_TABLE and orphaned DROP_ORDER_WHEEL pruned!
    let sWalkout = s;
    const p1 = sWalkout.parties.find((p) => p.id === p1Id)!;
    triggerAngryWalkout(sWalkout, p1, pruneWaitressQueueTarget);
    sWalkout = stepSimulation(sWalkout, 0.05);
    expect(sWalkout.waitress.queue).toEqual([]);
  });
});


describe('Flexible booth service and collection trips', () => {
  function dirty(state: GameState, ...ids: number[]) {
    for (const index of ids) Object.assign(state.tables[index], {cleanState:'dirty', dirtyDishCount:2});
    return state;
  }
  const tap = (state: GameState, n: number) =>
    dispatchAction(state, {type:'TAP_TABLE',tableId:state.tables[n].id});

  it('walks past seats and corners to serve from the center of the nearer open end', () => {
    const s = dirty(makeState('hustle_hash_1'), 0);
    const [{x1, x2, y1, y2}] = buildVenueObstacles(s);
    const {x,y} = s.tables[0].pos;
    for (const [a,b,v] of [
      [x+14,245,y1], [x-9,460,y2], [320,y+10,y2], [610,y-17,y1],
      [324,242,y1], [625,455,y2], [x1,y1,y1], [x2,y1,y1], [x1,y2,y2], [x2,y2,y2],
    ]) {
      s.waitress.pos = {x:a,y:b};
      const planned = tap(s, 0);
      expect(planned.waitress.waypoints.at(-1)).toEqual({x,y:v});
      expect(stepSimulation(planned, 1/60).tables[0].cleanState).toBe('dirty');
      const finished = stepSimulation(planned, 2);
      expect(finished.waitress.pos).toEqual({x,y:v});
      expect(finished.waitress.facing).toBe(v === y1 ? 'down' : 'up');
      expect(finished.tables[0].cleanState).toBe('clean');
      expect(finished.waitress.hands[0]).toMatchObject({kind:'DIRTY_DISHES',tableId:'table_1'});
    }
  });

  it('replans a saved corner stop before serving and keeps the next command', () => {
    const s = dirty(makeState('hustle_hash_7'), 1);
    const {x2,y1} = buildVenueObstacles(s)[1];
    const saved = dispatchAction(tap(s, 1), {type: 'TAP_DISH_BIN'});
    saved.waitress.pos = {x:x2,y:y1};
    saved.waitress.currentTask!.targetPos = {x:x2,y:y1};
    saved.waitress.waypoints = [{x:x2,y:y1}];
    const next = stepSimulation(saved, 1/60);
    expect(next.tables[1].cleanState).toBe('dirty');
    expect(next.waitress.currentTask?.targetPos).toEqual({x:s.tables[1].pos.x,y:y1});
    expect(next.waitress.queue[0].targetId).toBe('dish_bin');
    expect(stepSimulation(next, 5).pendingEvents.some(e => e.type === 'DISHES_BINNED')).toBe(true);
  });

  it('chooses the end from the previous stop, even when tapped from the other end', () => {
    const s = dirty(makeState('hustle_hash_7'), 1);
    const {x} = s.tables[1].pos;
    const {y1,y2} = buildVenueObstacles(s)[1];
    s.waitress.pos = {x,y:y1};
    // The menu stand now sits in the upper aisle. Start with a stop below the booth.
    s.waitress.hands = [{ kind: 'DIRTY_DISHES', tableId: 'table_4' }, { kind: 'DIRTY_DISHES', tableId: 'table_3' }];
    const queued = tap(dispatchAction(s, { type:'TAP_DISH_BIN' }), 1);
    expect(queued.waitress.queue[0].targetId).toBe(s.tables[1].id);
    const done = stepSimulation(queued, 7);
    expect(done.waitress.pos).toEqual({x,y:y2});
    expect(done.waitress.facing).toBe('up');
    expect(done.tables[1].cleanState).toBe('clean');
  });

  it('finds the shortest clear route to either open end on every floor plan', () => {
    for (const venue of Object.keys(VENUE_LAYOUTS)) {
      for (const level of [1,6,11,21]) {
        const s = makeState(venue + '_' + level);
        const obstacles = buildVenueObstacles(s);
        for (const [i, table] of s.tables.entries()) {
          dirty(s, i);
          for (const start of [s.stations.dishBin.servicePos, s.stations.coffee.servicePos, {x: 156,y: 652}]) {
            s.waitress.pos = {...start};
            const plan = tap(s, i).waitress;
            const rect = obstacles[i];
            let a = start;
            expect(plan.waypoints.length).toBeGreaterThan(0);
            for (const b of plan.waypoints) {
              expect(hasLineOfSight(a,b,obstacles)).toBe(true);
              a = b;
            }
            expect(a.x).toBe(table.pos.x);
            expect([rect.y1,rect.y2]).toContain(a.y);
            const length = (points: Vec2[]) => points.length ? points.reduce((d,p,k) => {
              const prev = points[k-1] ?? start;
              return d + Math.hypot(p.x-prev.x,p.y-prev.y);
            }, 0) : Infinity;
            const distances = [rect.y1,rect.y2].map(y => length(computePath(
              start, {x:table.pos.x,y}, WALKABLE_FLOOR_BOUNDS, obstacles,
            )));
            expect(length(plan.waypoints)).toBeCloseTo(Math.min(...distances), 6);
          }
        }
      }
    }
  });

  it.each([false,true])('adds a second bottom booth before the same bin, already walking to bin = %s', moving => {
    const s = dirty(makeState('hustle_hash_1'),2,3);
    s.waitress.pos = {x:285,y:551};
    let route = dispatchAction(tap(s,2),{type:'TAP_DISH_BIN'});
    if (moving) {
      // The first trip now includes the walk around the bench to its open end.
      route = stepSimulation(route,1.3);
      expect(route.waitress.currentTask?.actionType).toBe('DROP_DISH_BIN');
    }
    route = dispatchAction(route,{type:'TAP_PODIUM'});
    const original = [route.waitress.currentTask, ...route.waitress.queue].map(t => t!.id);
    route = tap(route,3);
    const stops = [route.waitress.currentTask!, ...route.waitress.queue];
    expect(stops.map(t=>t.targetId)).toEqual([...(moving ? [] : ['table_3']), 'table_4', 'dish_bin', 'podium']);
    expect(stops.filter(t=>t.targetId!=='table_4').map(t=>t.id)).toEqual(original);
    const done = stepSimulation(route,12);
    expect(done.pendingEvents.filter(e=>e.type==='DISHES_BINNED')).toMatchObject([{count:2}]);
    expect(done.waitress.hands).toEqual([{kind:'MENU'}]);
    expect(done.waitress.queue).toHaveLength(0);
  });

  it('reserves space for the first two pickups and keeps overflow behind the bin', () => {
    const s = dirty(makeState('hustle_hash_1'),0,1,2);
    let route = dispatchAction(tap(s,0),{type:'TAP_DISH_BIN'});
    route = tap(tap(route,1),2);
    expect(route.waitress.queue.map(t=>t.targetId)).toEqual(['table_2','dish_bin','table_3']);
    const large = dirty(makeState('hustle_hash_1',{activeBoosts:['carry_four']}),0,1,2,3);
    const batch = tap(tap(tap(dispatchAction(tap(large,0),{type:'TAP_DISH_BIN'}),1),2),3);
    expect(batch.waitress.queue.map(t=>t.targetId)).toEqual(['table_2','table_3','table_4','dish_bin']);
    expect(stepSimulation(batch,11).pendingEvents.filter(e=>e.type==='DISHES_BINNED')).toMatchObject([{count:4}]);
  });

  it('reserves the hands freed by an earlier drop, then collects two stacks on one trip', () => {
    const s = dirty(makeState('hustle_hash_1'), 2, 3);
    s.waitress.hands = [{ kind: 'MENU' }, { kind: 'COFFEE_CUP' }];
    let route = dispatchAction(s, { type: 'TAP_DISH_BIN' });
    route = dispatchAction(tap(route, 2), { type: 'TAP_DISH_BIN' });
    route = tap(route, 3);
    expect(route.waitress.queue.map(t => t.targetId)).toEqual(['table_3', 'table_4', 'dish_bin']);
    const after = stepSimulation(route, 15);
    expect(after.pendingEvents.filter(e => e.type === 'DISHES_BINNED')).toMatchObject([{ count: 2 }, { count: 2 }]);
    expect(after.pendingEvents.some(e => e.type === 'ACTION_REJECTED' && e.reason === 'hands_full')).toBe(false);
    expect(after.waitress.hands).toEqual([]);
  });

  it.each([false, true])('rechecks capacity when a queued pickup starts, canceled drop = %s', canceled => {
    const s = makeState('hustle_hash_1');
    s.waitress.hands = [{ kind: 'DIRTY_DISHES', tableId: 'table_1' }, { kind: 'MENU' }];
    s.waitress.taskTimer = .25;
    let route = dispatchAction(s, { type: 'TAP_DISH_BIN' });
    route = dispatchAction(route, { type: 'TAP_COFFEE_STATION' });
    route = dispatchAction(route, { type: 'TAP_FLOOR', pos: { x: 214, y: 421 } });
    if (canceled) route = dispatchAction(route, { type: 'CANCEL_QUEUE_INDEX', index: 0 });
    expect(route.pendingEvents.some(e => e.type === 'ACTION_REJECTED')).toBe(false);
    const after = stepSimulation(route, 16);
    const full = after.pendingEvents.filter(e => e.type === 'ACTION_REJECTED' && e.reason === 'hands_full');
    expect(full).toHaveLength(canceled ? 1 : 0);
    expect(after.waitress.hands.map(h => h.kind)).toEqual(canceled ? ['DIRTY_DISHES', 'MENU'] : ['MENU', 'COFFEE_CUP']);
    if (canceled) expect(after.waitress.pos).toEqual(s.waitress.pos);
    else {
      const { x, y } = s.stations.coffee.servicePos;
      expect(Math.hypot(after.waitress.pos.x - x, after.waitress.pos.y - y)).toBeLessThanOrEqual(WAITRESS_INTERACT_RADIUS);
    }
    expect(after.waitress.queue).toHaveLength(0);
  });

  it('finishes the bin trip before fetching a queued booth’s ready meal', () => {
    let s = stepSimulation(makeState('hustle_hash_1'), 5);
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: s.waitingQueueIds[0], tableId: 'table_1' });
    s = stepSimulation(s, 7);
    s = stepSimulation(dispatchAction(tap(s, 0), { type: 'TAP_ORDER_WHEEL' }), 22);
    expect(s.kitchen.passSlots[0].dishId).not.toBeNull();
    s = dirty(consumeEvents(s).state, 2, 3);
    s = dispatchAction(tap(s, 2), { type: 'TAP_DISH_BIN' });
    s = tap(tap(s, 0), 3);
    expect(s.waitress.queue.map(t => t.targetId)).toEqual(['table_4', 'dish_bin', 'table_1']);
    const after = stepSimulation(s, 15);
    const events = after.pendingEvents.filter(e => e.type === 'DISHES_BINNED' || e.type === 'DISH_SERVED');
    expect(events).toMatchObject([{ type: 'DISHES_BINNED', count: 2 }, { type: 'DISH_SERVED' }]);
    expect(after.waitress.hands).toHaveLength(0);
  });

  it('collects another order before posting both tickets, keeping later errands', () => {
    const s = stepSimulation(makeState('hustle_hash_1'), 5);
    const first = s.parties[0];
    s.waitingQueueIds = [];
    s.parties = s.tables.slice(0,2).map((t,i) => {
      t.occupiedByPartyId = 'test' + i;
      return {...first,id:t.occupiedByPartyId,assignedTableId:t.id,state:'READY_TO_ORDER',queueSlot:null};
    });
    s.waitress.pos = {...s.tables[0].servicePos};
    let route = dispatchAction(tap(s,0),{type:'TAP_ORDER_WHEEL'});
    route = stepSimulation(route,.6);
    expect(route.waitress.currentTask?.actionType).toBe('DROP_ORDER_WHEEL');
    route = tap(dispatchAction(route,{type:'TAP_COFFEE_STATION'}),1);
    expect(route.waitress.currentTask?.targetId).toBe('table_2');
    expect(route.waitress.queue.map(t=>t.targetId)).toEqual(['order_wheel','coffee']);
    const after = stepSimulation(route, 10);
    expect(after.pendingEvents.filter(e=>e.type==='TICKETS_DROPPED')).toMatchObject([{count:2}]);
    expect(after.waitress.hands).toMatchObject([{kind:'COFFEE_CUP'}]);
  });
});
