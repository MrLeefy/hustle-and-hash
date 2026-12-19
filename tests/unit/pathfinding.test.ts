import { describe, expect, it } from 'vitest';
import {
  BASE_FLO_SPEED,
  DEFAULT_VENUE_DECOR,
  DEFAULT_VENUE_UPGRADES,
  FAST_FLO_SPEED_MULT,
  MAX_FLO_ACTION_QUEUE,
  STATION_HITBOX_SIZES,
  VENUE_LAYOUTS,
  WALKABLE_FLOOR_BOUNDS,
} from '../../src/data';
import type { GameState, Vec2, VenueId } from '../../src/types';
import {
  applyStationBomb,
  buildVenueObstacles,
  computeFloSpeed,
  computePath,
  consumeEvents,
  createInitialState,
  dispatchAction,
  hasLineOfSight,
  pruneFloQueueTarget,
  pruneInvalidFloTasks,
  spawnSpillAtAnchor,
  spawnVipBossAttack,
  stepSimulation,
  triggerAngryWalkout,
} from '../../src/engine';

function makeState(
  levelId: string,
  overrides?: {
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

describe('src/engine/pathfinding — Navigation, Vaulting, Inventory, Queue & Shortcuts', () => {
  it('routes cleanly inside WALKABLE_FLOOR_BOUNDS around tables and podium across all 3 venues', () => {
    const venueLevels: Array<{ venueId: VenueId; levelId: string }> = [
      { venueId: 'greasy_spoon', levelId: 'greasy_spoon_1' },
      { venueId: 'deep_sea', levelId: 'deep_sea_1' },
      { venueId: 'rocket_diner', levelId: 'rocket_diner_1' },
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
        {
          id: 'podium',
          x1: layout.stations.podiumPos.x - STATION_HITBOX_SIZES.podium.width / 2,
          y1: layout.stations.podiumPos.y - STATION_HITBOX_SIZES.podium.height / 2,
          x2: layout.stations.podiumPos.x + STATION_HITBOX_SIZES.podium.width / 2,
          y2: layout.stations.podiumPos.y + STATION_HITBOX_SIZES.podium.height / 2,
        },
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
        layout.stations.floStartPos,
        layout.stations.orderWheelServicePos,
        layout.stations.dishBinServicePos,
        { x: layout.stations.queueServiceX, y: layout.stations.queueSlots[1].y },
      ];

      for (const origin of origins) {
        for (const target of targets) {
          const path = computePath(origin, target, wb, obstacles, false);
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

  it('supports Fast Flo straight-line table vaulting with isVaulting and vaultProgress mid-jump', () => {
    const state = makeState('greasy_spoon_1', { activeBoosts: ['fast_flo'] });
    expect(state.flo.speed).toBe(Math.round(BASE_FLO_SPEED * FAST_FLO_SPEED_MULT));

    // Place Flo directly below table_1 and target Order Wheel above table_1 so straight line vaults table_1
    const table1 = state.tables[0]; // center (485, 360)
    state.flo.pos = { x: table1.pos.x, y: 460 };
    const obstacles = buildVenueObstacles(state);
    const goal = { x: table1.pos.x, y: 232 };

    // Without vaulting, LOS is blocked by table_1
    expect(hasLineOfSight(state.flo.pos, goal, obstacles)).toBe(false);
    // With vaulting, path is a direct 1-segment straight line!
    const vaultPath = computePath(state.flo.pos, goal, WALKABLE_FLOOR_BOUNDS, obstacles, true);
    expect(vaultPath).toHaveLength(1);
    expect(vaultPath[0]).toEqual(goal);

    // Target pass slot 1 directly above table_1 (x=514, y=232) so Flo vaults across table_1
    state.kitchen.passSlots[1].dishId = 'gs_cheeseburger';
    state.kitchen.passSlots[1].tableId = 'table_1';
    state.kitchen.passSlots[1].tableNumber = 1;
    let s = dispatchAction(state, { type: 'TAP_PASS_SLOT', slotIndex: 1 });

    let sawVaulting = false;
    let sawMidProgress = false;
    for (let i = 0; i < 40; i++) {
      s = stepSimulation(s, 0.05);
      if (s.flo.isVaulting) {
        sawVaulting = true;
        expect(s.flo.animState).toBe('vault');
        if (s.flo.vaultProgress > 0.05 && s.flo.vaultProgress < 0.95) {
          sawMidProgress = true;
        }
      }
    }
    expect(sawVaulting).toBe(true);
    expect(sawMidProgress).toBe(true);
  });

  it('computes exact Flo movement speeds across all shoe tiers, hats, and Fast Flo boost', () => {
    expect(computeFloSpeed({ ...DEFAULT_VENUE_UPGRADES, flo_shoes: 0 }, [], 'none')).toBe(240);
    expect(computeFloSpeed({ ...DEFAULT_VENUE_UPGRADES, flo_shoes: 1 }, [], 'none')).toBe(285);
    expect(computeFloSpeed({ ...DEFAULT_VENUE_UPGRADES, flo_shoes: 2 }, [], 'none')).toBe(330);
    expect(computeFloSpeed({ ...DEFAULT_VENUE_UPGRADES, flo_shoes: 3 }, [], 'none')).toBe(380);
    expect(computeFloSpeed({ ...DEFAULT_VENUE_UPGRADES, flo_shoes: 0 }, [], 'red_bandanna')).toBe(
      Math.round(240 * 1.08),
    );
    expect(computeFloSpeed({ ...DEFAULT_VENUE_UPGRADES, flo_shoes: 0 }, [], 'golden_crown')).toBe(
      Math.round(240 * 1.06),
    );
    expect(
      computeFloSpeed({ ...DEFAULT_VENUE_UPGRADES, flo_shoes: 3 }, ['fast_flo'], 'red_bandanna'),
    ).toBe(Math.round(380 * 1.08 * 1.45));
  });

  it('enforces 2-hand default capacity vs 4-hand Carry Four Flo boost and rejects when full', () => {
    // 2 hands default
    let s2 = makeState('greasy_spoon_1', {
      upgrades: { coffee_machine: 2 }, // 3 cups ready
    });
    expect(s2.flo.maxHands).toBe(2);
    s2 = dispatchAction(s2, { type: 'TAP_COFFEE_STATION' });
    s2 = dispatchAction(s2, { type: 'TAP_COFFEE_STATION' });
    s2 = stepSimulation(s2, 5.0);
    expect(s2.flo.hands).toHaveLength(2);

    // 3rd pickup while idle rejects with hands_full
    s2 = consumeEvents(s2).state;
    s2 = dispatchAction(s2, { type: 'TAP_COFFEE_STATION' });
    const { events } = consumeEvents(s2);
    expect(events.some((e) => e.type === 'ACTION_REJECTED' && e.reason === 'hands_full')).toBe(
      true,
    );

    // 4 hands with carry_four boost
    let s4 = makeState('greasy_spoon_1', {
      upgrades: { coffee_machine: 2, host_podium: 2 }, // 3 cups + 3 menus ready
      activeBoosts: ['carry_four'],
    });
    expect(s4.flo.maxHands).toBe(4);
    s4 = dispatchAction(s4, { type: 'TAP_COFFEE_STATION' });
    s4 = dispatchAction(s4, { type: 'TAP_COFFEE_STATION' });
    s4 = dispatchAction(s4, { type: 'TAP_COFFEE_STATION' });
    s4 = dispatchAction(s4, { type: 'TAP_PODIUM' });
    s4 = stepSimulation(s4, 8.0);
    expect(s4.flo.hands).toHaveLength(4);
  });

  it('enforces MAX_FLO_ACTION_QUEUE (8), supports CANCEL_QUEUE_INDEX & CLEAR_QUEUE, and prunes invalid targets', () => {
    let s = makeState('greasy_spoon_1', { upgrades: { coffee_machine: 2, host_podium: 2 } });
    // Put Flo far from coffee station so currentTask stays active while queue fills
    s.flo.pos = { x: 200, y: 650 };

    // 1 currentTask + 8 queued tasks = 9 dispatches accepted
    for (let i = 0; i < MAX_FLO_ACTION_QUEUE + 1; i++) {
      s = dispatchAction(s, { type: i % 2 === 0 ? 'TAP_COFFEE_STATION' : 'TAP_PODIUM' });
    }
    expect(s.flo.currentTask).not.toBeNull();
    expect(s.flo.queue).toHaveLength(MAX_FLO_ACTION_QUEUE);

    // Next dispatch exceeds queue -> rejected with queue_full
    s = consumeEvents(s).state;
    s = dispatchAction(s, { type: 'TAP_COFFEE_STATION' });
    expect(
      consumeEvents(s).events.some(
        (e) => e.type === 'ACTION_REJECTED' && e.reason === 'queue_full',
      ),
    ).toBe(true);

    // CANCEL_QUEUE_INDEX removes exact slot preserving remaining order
    const idAt2 = s.flo.queue[2].id;
    const idAt3 = s.flo.queue[3].id;
    s = dispatchAction(s, { type: 'CANCEL_QUEUE_INDEX', index: 2 });
    expect(s.flo.queue).toHaveLength(MAX_FLO_ACTION_QUEUE - 1);
    expect(s.flo.queue.some((q) => q.id === idAt2)).toBe(false);
    expect(s.flo.queue[2].id).toBe(idAt3);

    // CLEAR_QUEUE empties queue and stops current walk cleanly
    s = dispatchAction(s, { type: 'CLEAR_QUEUE' });
    expect(s.flo.queue).toHaveLength(0);
    expect(s.flo.currentTask).toBeNull();
    expect(s.flo.animState).toBe('idle');
  });

  it('executes double-tap Check+Bus in 1 stop when hand free and degrades gracefully when hands full', () => {
    // Advance shift so party 1 spawns and gets seated, ordered, fed, and reaches READY_FOR_CHECK
    let s = makeState('greasy_spoon_1');
    s = stepSimulation(s, 3.5);
    const p1Id = s.waitingQueueIds[0];
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: p1Id, tableId: 'table_1' });
    s = stepSimulation(s, 6.0); // reaches READY_TO_ORDER
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = dispatchAction(s, { type: 'TAP_ORDER_WHEEL' });
    s = stepSimulation(s, 10.0); // cooked & plated on pass 0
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
    expect(sFree.flo.hands.some((h) => h.kind === 'DIRTY_DISHES')).toBe(true);

    // Case B: hands full (2 coffees) -> double-tap STILL collects check & emits hands_full gracefully
    let sFull = consumeEvents(s).state;
    sFull.flo.hands = [{ kind: 'COFFEE_CUP' }, { kind: 'COFFEE_CUP' }];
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
    expect(sFull.flo.currentTask).toBeNull();
  });

  it('auto-drops held ORDER_TICKETs on Order Wheel when tapping a ready Kitchen Pass slot (chain-safe)', () => {
    let s = makeState('greasy_spoon_1');
    s = stepSimulation(s, 13.0); // 2 parties arrive
    const [p1, p2] = s.waitingQueueIds;
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: p1, tableId: 'table_1' });
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: p2, tableId: 'table_2' });
    s = stepSimulation(s, 6.0); // both READY_TO_ORDER

    // Take table_1 order and drop it to cook
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = dispatchAction(s, { type: 'TAP_ORDER_WHEEL' });
    s = stepSimulation(s, 9.0); // table_1 dish is ready on pass slot 0
    expect(s.kitchen.passSlots[0].dishId).not.toBeNull();

    // Now take table_2 order (chain streak -> TAKE_ORDER x2) so Flo holds ORDER_TICKET
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_2' });
    s = stepSimulation(s, 3.0);
    expect(s.flo.hands.some((h) => h.kind === 'ORDER_TICKET')).toBe(true);
    const prevChain = { ...s.actionChain };

    // Directly tap pass slot 0 WITHOUT tapping Order Wheel first!
    s = consumeEvents(s).state;
    s = dispatchAction(s, { type: 'TAP_PASS_SLOT', slotIndex: 0 });
    s = stepSimulation(s, 4.0);
    const evs = consumeEvents(s).events;

    expect(evs.some((e) => e.type === 'TICKETS_DROPPED' && e.count === 1)).toBe(true);
    expect(s.flo.hands.some((h) => h.kind === 'ORDER_TICKET')).toBe(false);
    expect(s.flo.hands.some((h) => h.kind === 'COOKED_DISH' && h.tableId === 'table_1')).toBe(true);
    // Chain preserved!
    expect(s.actionChain.lastAction).toBe(prevChain.lastAction);
    expect(s.actionChain.streak).toBe(prevChain.streak);
  });

  it('dumps ALL DIRTY_DISHES in 1 Dish Bin visit (preserving coffee) and discards unwanted utility items when no dirty dishes held', () => {
    let s = makeState('greasy_spoon_1');
    s.actionChain = {
      lastAction: 'CLEAR_DISHES',
      streak: 3,
      maxStreakAchieved: 3,
      totalChainBonusPoints: 180,
    };
    // Holding 1 dirty dish + 1 coffee cup: Dish Bin dumps dirty dishes ONLY, keeping coffee!
    s.flo.hands = [
      { kind: 'DIRTY_DISHES', tableId: 'table_1', dishCount: 2 },
      { kind: 'COFFEE_CUP' },
    ];
    s = dispatchAction(s, { type: 'TAP_DISH_BIN' });
    s = stepSimulation(s, 3.0);
    const ev1 = consumeEvents(s).events;
    expect(ev1.some((e) => e.type === 'DISHES_BINNED' && e.count === 1)).toBe(true);
    expect(s.flo.hands).toEqual([{ kind: 'COFFEE_CUP' }]);
    expect(s.stations.dishBin.stackedCount).toBe(1);
    expect(s.actionChain.streak).toBe(3);

    // Holding 2 unwanted utility items (coffee + menu): Dish Bin discards ALL unwanted utility items!
    s = consumeEvents(s).state;
    s.flo.hands = [{ kind: 'COFFEE_CUP' }, { kind: 'MENU' }];
    s = dispatchAction(s, { type: 'TAP_DISH_BIN' });
    s = stepSimulation(s, 2.0);
    const ev2 = consumeEvents(s).events;
    expect(ev2.some((e) => e.type === 'DISHES_BINNED' && e.count === 2)).toBe(true);
    expect(s.flo.hands).toHaveLength(0);
    expect(s.actionChain.streak).toBe(3);
  });

  it('prunes invalidated tasks cleanly across CLEAN_SPILL, PICK_UP_COOKED_DISH, INTERACT_TABLE, DROP_ORDER_WHEEL, and bombed stations', () => {
    let s = makeState('deep_sea_5', { upgrades: { coffee_machine: 2, host_podium: 2, snack_counter: 2 } });
    s.flo.pos = { x: 200, y: 650 };

    // Set up valid targets so actions enqueue cleanly
    const spill = spawnSpillAtAnchor(s)!;
    s.kitchen.passSlots[0].dishId = 'ds_lobster_roll';
    s.kitchen.passSlots[0].tableId = 'table_1';
    s.kitchen.passSlots[0].tableNumber = 1;
    s.tables[0].cleanState = 'dirty';
    s.tables[0].dirtyDishCount = 2;
    s.flo.hands = [{ kind: 'ORDER_TICKET', tableId: 'table_2', dishId: 'ds_lobster_roll' }];

    // Enqueue: currentTask = DROP_ORDER_WHEEL, queue = [CLEAN_SPILL, PICK_UP_COOKED_DISH, INTERACT_TABLE, PICK_UP_COFFEE, PICK_UP_SNACK]
    s = dispatchAction(s, { type: 'TAP_ORDER_WHEEL' });
    s = dispatchAction(s, { type: 'TAP_SPILL', spillId: spill.id });
    s = dispatchAction(s, { type: 'TAP_PASS_SLOT', slotIndex: 0 });
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = dispatchAction(s, { type: 'TAP_COFFEE_STATION' });
    s = dispatchAction(s, { type: 'TAP_SNACK_STATION' });

    expect(s.flo.currentTask?.actionType).toBe('DROP_ORDER_WHEEL');
    expect(s.flo.queue.map((q) => q.actionType)).toEqual([
      'CLEAN_SPILL',
      'PICK_UP_COOKED_DISH',
      'INTERACT_TABLE',
      'PICK_UP_COFFEE',
      'PICK_UP_SNACK',
    ]);

    // Invalidate all targets simultaneously:
    // 1) Remove held ticket (invalidates current DROP_ORDER_WHEEL)
    s.flo.hands = [];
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

    pruneInvalidFloTasks(s);
    expect(s.flo.currentTask).toBeNull();
    expect(s.flo.queue.map((q) => q.actionType)).toEqual(['PICK_UP_SNACK']);
  });

  it('never strands Fast Flo idle on top of a booth when currentTask is pruned mid-vault', () => {
    const isInsideAnyRawTable = (state: GameState): boolean =>
      state.tables.some((t) => {
        const halfW = t.size.width / 2;
        const halfH = t.size.height / 2;
        return (
          state.flo.pos.x >= t.pos.x - halfW &&
          state.flo.pos.x <= t.pos.x + halfW &&
          state.flo.pos.y >= t.pos.y - halfH &&
          state.flo.pos.y <= t.pos.y + halfH
        );
      });

    // Scenario A: Target table's party walks out while Fast Flo is mid-vault over table_1
    let s = makeState('greasy_spoon_1', { activeBoosts: ['fast_flo'] });
    s = stepSimulation(s, 3.5);
    const partyId = s.waitingQueueIds[0];
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId, tableId: 'table_3' });
    s = stepSimulation(s, 6.0); // party READY_TO_ORDER at table_3 (485, 566)

    // Place Flo directly above table_1 (485, 360) so straight line to table_3 (485, 484) vaults table_1
    s.flo.pos = { x: 485, y: 232 };
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_3' });

    let reachedMidVault = false;
    for (let i = 0; i < 60; i++) {
      s = stepSimulation(s, 0.02);
      if (s.flo.isVaulting && isInsideAnyRawTable(s)) {
        reachedMidVault = true;
        break;
      }
    }
    expect(reachedMidVault).toBe(true);

    // Trigger angry walkout on table_3's party mid-vault -> table_3 becomes clean & empty, invalidating currentTask!
    const targetParty = s.parties.find((p) => p.id === partyId)!;
    triggerAngryWalkout(s, targetParty, pruneFloQueueTarget);
    s = stepSimulation(s, 1.0);

    // Flo MUST have finished landing strictly outside every table AABB and settled to idle!
    expect(isInsideAnyRawTable(s)).toBe(false);
    expect(s.flo.isVaulting).toBe(false);
    expect(s.flo.vaultProgress).toBe(0);
    expect(s.flo.animState).toBe('idle');
    expect(s.flo.currentTask).toBeNull();
    expect(s.flo.pos.x).toBeGreaterThanOrEqual(WALKABLE_FLOOR_BOUNDS.x);
    expect(s.flo.pos.x).toBeLessThanOrEqual(WALKABLE_FLOOR_BOUNDS.x + WALKABLE_FLOOR_BOUNDS.width);
    expect(s.flo.pos.y).toBeGreaterThanOrEqual(WALKABLE_FLOOR_BOUNDS.y);
    expect(s.flo.pos.y).toBeLessThanOrEqual(WALKABLE_FLOOR_BOUNDS.y + WALKABLE_FLOOR_BOUNDS.height);

    // Scenario B: Direct pruneFloQueueTarget mid-vault (e.g., Moppo cleans target spill while Flo vaults)
    let sSpill = makeState('greasy_spoon_4', { activeBoosts: ['fast_flo'] });
    sSpill.flo.pos = { x: 485, y: 232 };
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

    let reachedSpillVault = false;
    for (let i = 0; i < 60; i++) {
      sSpill = stepSimulation(sSpill, 0.02);
      if (sSpill.flo.isVaulting && isInsideAnyRawTable(sSpill)) {
        reachedSpillVault = true;
        break;
      }
    }
    expect(reachedSpillVault).toBe(true);

    sSpill.hazards.spills = [];
    pruneFloQueueTarget(sSpill, (t) => t.actionType === 'CLEAN_SPILL' && t.targetId === 'spill_vault_test');
    sSpill = stepSimulation(sSpill, 1.0);

    expect(isInsideAnyRawTable(sSpill)).toBe(false);
    expect(sSpill.flo.isVaulting).toBe(false);
    expect(sSpill.flo.animState).toBe('idle');
  });

  it('preserves strict FIFO order on 0-taskTimer PICK_UP_MENU arrival so TAP_DISH_BIN does not jump ahead of DELIVER_MENU for Hennui (BUG-CHAL1-01 P1E1)', () => {
    let s = makeState('deep_sea_2', { seed: 91005 });

    // Advance until Hennui arrives in WAITING_BLUE_HEARTS (Wave 2 on deep_sea_2)
    for (let i = 0; i < 400; i++) {
      s = stepSimulation(s, 0.05);
      const hennui = s.parties.find(
        (p) => p.archetype === 'hennui' && p.state === 'WAITING_BLUE_HEARTS',
      );
      if (hennui) break;
    }
    const hennui = s.parties.find(
      (p) => p.archetype === 'hennui' && p.state === 'WAITING_BLUE_HEARTS',
    )!;
    expect(hennui).toBeDefined();
    expect(hennui.blueHearts).toBe(true);

    // Queue PICK_UP_MENU -> DELIVER_MENU(hennui) -> PICK_UP_COFFEE
    s = dispatchAction(s, { type: 'TAP_PODIUM' });
    s = dispatchAction(s, { type: 'TAP_WAITING_PARTY', partyId: hennui.id });
    s = dispatchAction(s, { type: 'TAP_COFFEE_STATION' });
    expect(s.flo.currentTask?.actionType).toBe('PICK_UP_MENU');
    expect(s.flo.queue.map((q) => q.actionType)).toEqual(['DELIVER_MENU', 'PICK_UP_COFFEE']);

    // Step 1/60s frames until the exact 0-taskTimer PICK_UP_MENU completion frame
    let hitArrivalFrame = false;
    for (let i = 0; i < 600; i++) {
      s = stepSimulation(s, 1 / 60);
      if (
        s.flo.currentTask === null &&
        s.flo.taskTimer === 0 &&
        s.flo.hands.some((h) => h.kind === 'MENU')
      ) {
        hitArrivalFrame = true;
        break;
      }
    }
    expect(hitArrivalFrame).toBe(true);
    expect(s.flo.queue.map((q) => q.actionType)).toEqual(['DELIVER_MENU', 'PICK_UP_COFFEE']);
    s = consumeEvents(s).state;

    // Dispatch TAP_DISH_BIN on the exact 0-taskTimer completion frame -> MUST append to tail (strict FIFO)
    s = dispatchAction(s, { type: 'TAP_DISH_BIN' });
    expect(s.flo.currentTask).toBeNull();
    expect(s.flo.queue.map((q) => q.actionType)).toEqual([
      'DELIVER_MENU',
      'PICK_UP_COFFEE',
      'DROP_DISH_BIN',
    ]);

    // Next tick pops DELIVER_MENU first (not DROP_DISH_BIN)
    s = stepSimulation(s, 1 / 60);
    expect(s.flo.currentTask?.actionType).toBe('DELIVER_MENU');
    expect(s.flo.queue.map((q) => q.actionType)).toEqual(['PICK_UP_COFFEE', 'DROP_DISH_BIN']);

    // Run until all 3 tasks complete; verify Hennui was cured before Dish Bin ran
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
      if (s.flo.currentTask === null && s.flo.queue.length === 0 && s.flo.taskTimer === 0) {
        break;
      }
    }

    const hennuiAfter = s.parties.find((p) => p.id === hennui.id)!;
    expect(hennuiAfter.blueHearts).toBe(false);
    expect(hennuiAfter.state).toBe('WAITING_IN_LINE');
    expect(eventOrder).toEqual(['SOOTHE_MENU', 'DISHES_BINNED']);
    expect(s.flo.hands).toHaveLength(0);
  });

  it('atomically rejects TAP_PASS_SLOT with queue_full at 8/8 queue on 0-taskTimer completion frame without inserting DROP_ORDER_WHEEL (BUG-CHAL1-01 P1E2)', () => {
    let s = makeState('greasy_spoon_1', {
      seed: 91006,
      upgrades: { coffee_machine: 2, host_podium: 2 },
    });
    s.flo.pos = { x: 200, y: 650 }; // far from coffee station so queue fills while walking
    s.flo.hands = [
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

    // 1 active PICK_UP_COFFEE + 8 queued tasks = exact MAX_FLO_ACTION_QUEUE (8)
    s = dispatchAction(s, { type: 'TAP_COFFEE_STATION' });
    for (let i = 0; i < MAX_FLO_ACTION_QUEUE; i++) {
      s = dispatchAction(s, { type: i % 2 === 0 ? 'TAP_PODIUM' : 'TAP_COFFEE_STATION' });
    }
    expect(s.flo.currentTask?.actionType).toBe('PICK_UP_COFFEE');
    expect(s.flo.queue).toHaveLength(MAX_FLO_ACTION_QUEUE);

    // Step 1/60s frames until PICK_UP_COFFEE completes (0-taskTimer arrival frame, queue still 8/8)
    let hitArrivalFrame = false;
    for (let i = 0; i < 600; i++) {
      s = stepSimulation(s, 1 / 60);
      if (
        s.flo.currentTask === null &&
        s.flo.taskTimer === 0 &&
        s.flo.hands.some((h) => h.kind === 'COFFEE_CUP')
      ) {
        hitArrivalFrame = true;
        break;
      }
    }
    expect(hitArrivalFrame).toBe(true);
    expect(s.flo.queue).toHaveLength(MAX_FLO_ACTION_QUEUE);
    expect(s.flo.hands.some((h) => h.kind === 'ORDER_TICKET')).toBe(true);

    const queueIdsBefore = s.flo.queue.map((q) => q.id);
    s = consumeEvents(s).state;

    // Tap ready Pass Slot 0 while holding ORDER_TICKET at 8/8 full queue on 0-timer completion frame
    s = dispatchAction(s, { type: 'TAP_PASS_SLOT', slotIndex: 0 });
    const rejected = consumeEvents(s).events.filter((e) => e.type === 'ACTION_REJECTED');

    expect(rejected).toHaveLength(1);
    expect(rejected[0].type === 'ACTION_REJECTED' && rejected[0].reason).toBe('queue_full');
    expect(s.flo.currentTask).toBeNull();
    expect(s.flo.queue).toHaveLength(MAX_FLO_ACTION_QUEUE);
    expect(s.flo.queue.map((q) => q.id)).toEqual(queueIdsBefore);
    expect(s.flo.queue.some((q) => q.actionType === 'DROP_ORDER_WHEEL')).toBe(false);
    expect(s.flo.queue.some((q) => q.actionType === 'PICK_UP_COOKED_DISH')).toBe(false);

    // Subcase: at 7/8 queue on the same 0-timer completion frame, TAP_PASS_SLOT cleanly appends ONLY PICK_UP_COOKED_DISH (8/8, 0 rejections)
    let s7 = dispatchAction(s, { type: 'CANCEL_QUEUE_INDEX', index: MAX_FLO_ACTION_QUEUE - 1 });
    expect(s7.flo.currentTask).toBeNull();
    expect(s7.flo.queue).toHaveLength(MAX_FLO_ACTION_QUEUE - 1);
    s7 = consumeEvents(s7).state;

    s7 = dispatchAction(s7, { type: 'TAP_PASS_SLOT', slotIndex: 0 });
    expect(consumeEvents(s7).events.some((e) => e.type === 'ACTION_REJECTED')).toBe(false);
    expect(s7.flo.currentTask).toBeNull();
    expect(s7.flo.queue).toHaveLength(MAX_FLO_ACTION_QUEUE);
    expect(s7.flo.queue[MAX_FLO_ACTION_QUEUE - 1].actionType).toBe('PICK_UP_COOKED_DISH');
    expect(s7.flo.queue.some((q) => q.actionType === 'DROP_ORDER_WHEEL')).toBe(false);
  });

  it('preserves FIFO order on DROP_ORDER_WHEEL auto-drop completion frame so TAP_TABLE(table_3) queues behind PICK_UP_COOKED_DISH (BUG-CHAL1-01 P1E3)', () => {
    let s = makeState('greasy_spoon_1', { seed: 91007 });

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

    // Take table_2 order so Flo holds ORDER_TICKET(table_2) and stands at table_2 (idle)
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_2' });
    for (let i = 0; i < 200; i++) {
      s = stepSimulation(s, 0.05);
      if (
        s.flo.currentTask === null &&
        s.flo.queue.length === 0 &&
        s.flo.taskTimer === 0 &&
        s.flo.hands.some((h) => h.kind === 'ORDER_TICKET' && h.tableId === 'table_2')
      ) {
        break;
      }
    }
    expect(s.flo.hands.some((h) => h.kind === 'ORDER_TICKET' && h.tableId === 'table_2')).toBe(
      true,
    );

    // Tap Pass Slot 0 -> T3-02 auto-drop sets currentTask = DROP_ORDER_WHEEL, queue = [PICK_UP_COOKED_DISH]
    s = dispatchAction(s, { type: 'TAP_PASS_SLOT', slotIndex: 0 });
    expect(s.flo.currentTask?.actionType).toBe('DROP_ORDER_WHEEL');
    expect(s.flo.queue.map((q) => q.actionType)).toEqual(['PICK_UP_COOKED_DISH']);

    // Step 1/60s frames until the exact DROP_ORDER_WHEEL 0-taskTimer completion frame
    let hitWheelArrival = false;
    for (let i = 0; i < 600; i++) {
      s = stepSimulation(s, 1 / 60);
      if (
        s.flo.currentTask === null &&
        s.flo.taskTimer === 0 &&
        !s.flo.hands.some((h) => h.kind === 'ORDER_TICKET')
      ) {
        hitWheelArrival = true;
        break;
      }
    }
    expect(hitWheelArrival).toBe(true);
    expect(s.flo.queue.map((q) => q.actionType)).toEqual(['PICK_UP_COOKED_DISH']);

    // Dispatch TAP_TABLE(table_3) on the exact DROP_ORDER_WHEEL completion frame -> MUST append behind PICK_UP_COOKED_DISH
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_3' });
    expect(s.flo.currentTask).toBeNull();
    expect(s.flo.queue.map((q) => q.actionType)).toEqual([
      'PICK_UP_COOKED_DISH',
      'INTERACT_TABLE',
    ]);
    expect(s.flo.queue[1].targetId).toBe('table_3');

    // Next tick pops PICK_UP_COOKED_DISH FIRST
    s = stepSimulation(s, 1 / 60);
    expect(s.flo.currentTask?.actionType).toBe('PICK_UP_COOKED_DISH');
    expect(s.flo.queue.map((q) => q.actionType)).toEqual(['INTERACT_TABLE']);

    // Verify Flo picks up Plate 1 BEFORE taking table_3's order
    let pickedPlateBeforeTable3Order = false;
    for (let i = 0; i < 400; i++) {
      s = stepSimulation(s, 0.05);
      const t3Party = s.parties.find((p) => p.id === s.tables[2].occupiedByPartyId);
      const holdsPlate1 = s.flo.hands.some(
        (h) => h.kind === 'COOKED_DISH' && h.tableId === 'table_1',
      );
      if (holdsPlate1 && t3Party?.state === 'READY_TO_ORDER') {
        pickedPlateBeforeTable3Order = true;
      }
      if (s.flo.currentTask === null && s.flo.queue.length === 0 && s.flo.taskTimer === 0) {
        break;
      }
    }
    expect(pickedPlateBeforeTable3Order).toBe(true);
    expect(s.flo.hands.some((h) => h.kind === 'COOKED_DISH' && h.tableId === 'table_1')).toBe(
      true,
    );
    expect(s.flo.hands.some((h) => h.kind === 'ORDER_TICKET' && h.tableId === 'table_3')).toBe(
      true,
    );
  });

  it('preserves strict FIFO order when Phase 5 (Moppo spill clean) or Phase 6 (guest walkout) prunes currentTask with a non-empty queue', () => {
    // Subcase A: Phase 5 (stepHazards) — Moppo cleans Flo's targeted spill mid-step
    let sHazard = makeState('greasy_spoon_4', {
      seed: 91008,
      upgrades: { venue_helper: 1, coffee_machine: 2, host_podium: 2 },
    });
    sHazard.nextSpillAtSec = 0;
    const spill = spawnSpillAtAnchor(sHazard)!;
    expect(spill).not.toBeNull();

    // Place Flo far from spill and place Moppo on spill about to finish cleaning on the next 1/60s tick
    sHazard.flo.pos = { x: 200, y: 650 };
    sHazard.stations.helper!.pos = { ...spill.pos };
    sHazard.stations.helper!.state = 'working';
    sHazard.stations.helper!.targetHazardId = spill.id;
    sHazard.stations.helper!.workTimer = 0.01;
    spill.claimedByHelper = true;

    sHazard = dispatchAction(sHazard, { type: 'TAP_SPILL', spillId: spill.id });
    sHazard = dispatchAction(sHazard, { type: 'TAP_PODIUM' });
    sHazard = dispatchAction(sHazard, { type: 'TAP_COFFEE_STATION' });
    expect(sHazard.flo.currentTask?.actionType).toBe('CLEAN_SPILL');
    expect(sHazard.flo.queue.map((q) => q.actionType)).toEqual([
      'PICK_UP_MENU',
      'PICK_UP_COFFEE',
    ]);

    // Step 1/60s -> Phase 5 Moppo finishes spill and prunes Flo's currentTask
    sHazard = stepSimulation(sHazard, 1 / 60);
    expect(sHazard.status).toBe('active');
    expect(sHazard.hazards.spills).toHaveLength(0);
    expect(sHazard.flo.currentTask).toBeNull();
    expect(sHazard.flo.taskTimer).toBe(0);
    expect(sHazard.flo.queue.map((q) => q.actionType)).toEqual([
      'PICK_UP_MENU',
      'PICK_UP_COFFEE',
    ]);

    // Dispatching TAP_DISH_BIN on this exact pruned frame MUST append to tail, NOT jump ahead!
    sHazard = dispatchAction(sHazard, { type: 'TAP_DISH_BIN' });
    expect(sHazard.flo.currentTask).toBeNull();
    expect(sHazard.flo.queue.map((q) => q.actionType)).toEqual([
      'PICK_UP_MENU',
      'PICK_UP_COFFEE',
      'DROP_DISH_BIN',
    ]);

    sHazard = stepSimulation(sHazard, 1 / 60);
    expect(sHazard.flo.currentTask?.actionType).toBe('PICK_UP_MENU');
    expect(sHazard.flo.queue.map((q) => q.actionType)).toEqual([
      'PICK_UP_COFFEE',
      'DROP_DISH_BIN',
    ]);

    // Subcase B: Phase 6 (stepCustomers) — seated WAITING_FOR_FOOD guest walkout clears pass slot 0 & prunes Flo's PICK_UP_COOKED_DISH
    let sWalk = makeState('greasy_spoon_1', {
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
    sWalk.flo.pos = { x: 1000, y: 650 };

    sWalk = dispatchAction(sWalk, { type: 'TAP_PASS_SLOT', slotIndex: 0 });
    sWalk = dispatchAction(sWalk, { type: 'TAP_PODIUM' });
    sWalk = dispatchAction(sWalk, { type: 'TAP_COFFEE_STATION' });
    expect(sWalk.flo.currentTask?.actionType).toBe('PICK_UP_COOKED_DISH');
    expect(sWalk.flo.queue.map((q) => q.actionType)).toEqual(['PICK_UP_MENU', 'PICK_UP_COFFEE']);

    // Step 1/60s -> Phase 6 walkout triggers cleanupOrphanedKitchenOrders and prunes Flo's currentTask immediately
    sWalk = stepSimulation(sWalk, 1 / 60);
    expect(sWalk.status).toBe('active');
    expect(sWalk.walkouts).toBe(1);
    expect(sWalk.kitchen.passSlots[0].dishId).toBeNull();
    expect(sWalk.flo.currentTask).toBeNull();
    expect(sWalk.flo.taskTimer).toBe(0);
    expect(sWalk.flo.queue.map((q) => q.actionType)).toEqual(['PICK_UP_MENU', 'PICK_UP_COFFEE']);

    // Dispatching TAP_DISH_BIN on this pruned frame MUST append to tail (strict FIFO)
    sWalk = dispatchAction(sWalk, { type: 'TAP_DISH_BIN' });
    expect(sWalk.flo.currentTask).toBeNull();
    expect(sWalk.flo.queue.map((q) => q.actionType)).toEqual([
      'PICK_UP_MENU',
      'PICK_UP_COFFEE',
      'DROP_DISH_BIN',
    ]);

    sWalk = stepSimulation(sWalk, 1 / 60);
    expect(sWalk.flo.currentTask?.actionType).toBe('PICK_UP_MENU');
    expect(sWalk.flo.queue.map((q) => q.actionType)).toEqual(['PICK_UP_COFFEE', 'DROP_DISH_BIN']);
  });

  it('CLEAR_QUEUE cancels currentTask safely during Fast Flo mid-vault and during mid-walk auto-spill mop', () => {
    // Subcase A: Mid-vault Fast Flo walking to bus dirty table_3
    let sVault = makeState('greasy_spoon_1', {
      seed: 95001,
      activeBoosts: ['fast_flo'],
    });
    const t1 = sVault.tables.find((t) => t.id === 'table_1')!;
    const t3 = sVault.tables.find((t) => t.id === 'table_3')!;
    t3.cleanState = 'dirty';
    t3.dirtyDishCount = 2;

    // Position Flo directly on opposite side of table_1 along ray from table_3.servicePos through table_1.pos
    const rdx = t1.pos.x - t3.servicePos.x;
    const rdy = t1.pos.y - t3.servicePos.y;
    const rlen = Math.hypot(rdx, rdy) || 1;
    sVault.flo.pos = {
      x: t1.pos.x + (rdx / rlen) * 140,
      y: t1.pos.y + (rdy / rlen) * 140,
    };
    sVault = dispatchAction(sVault, { type: 'TAP_TABLE', tableId: 'table_3' });

    let caughtMidVault = false;
    for (let i = 0; i < 80; i++) {
      sVault = stepSimulation(sVault, 0.02);
      if (sVault.flo.isVaulting) {
        caughtMidVault = true;
        break;
      }
    }
    expect(caughtMidVault).toBe(true);
    expect(sVault.flo.currentTask?.actionType).toBe('INTERACT_TABLE');

    // Dispatch CLEAR_QUEUE mid-vault -> currentTask cleared immediately, Flo safely lands outside raw table AABBs
    sVault = dispatchAction(sVault, { type: 'CLEAR_QUEUE' });
    expect(sVault.flo.currentTask).toBeNull();
    expect(sVault.flo.queue).toHaveLength(0);

    sVault = stepSimulation(sVault, 2.0);
    expect(sVault.flo.isVaulting).toBe(false);
    expect(sVault.flo.animState).toBe('idle');
    expect(sVault.flo.currentTask).toBeNull();
    // Must land strictly outside every raw table AABB
    for (const tbl of sVault.tables) {
      const insideRaw =
        sVault.flo.pos.x >= tbl.pos.x - tbl.size.width / 2 &&
        sVault.flo.pos.x <= tbl.pos.x + tbl.size.width / 2 &&
        sVault.flo.pos.y >= tbl.pos.y - tbl.size.height / 2 &&
        sVault.flo.pos.y <= tbl.pos.y + tbl.size.height / 2;
      expect(insideRaw, `Flo stranded inside ${tbl.id}`).toBe(false);
    }
    // Cancelled bus task MUST NEVER execute
    expect(sVault.tables.find((t) => t.id === 'table_3')!.cleanState).toBe('dirty');

    // Subcase B: Mid-walk auto-spill mop (animState === 'mop_spill', taskTimer > 0, currentTask = DROP_DISH_BIN)
    let sMop = makeState('greasy_spoon_4', { seed: 95002 });
    sMop.nextSpillAtSec = 0;
    sMop.flo.hands = [{ kind: 'COFFEE_CUP' }];
    sMop.flo.pos = { x: 640, y: 450 };
    sMop.hazards.spills.push({
      id: 'spill_midwalk',
      pos: { x: 760, y: 450 },
      radius: 28,
      ageSec: 0,
      isStinking: false,
      nearTableId: null,
      claimedByHelper: false,
    });

    sMop = dispatchAction(sMop, { type: 'TAP_DISH_BIN' });
    expect(sMop.flo.currentTask?.actionType).toBe('DROP_DISH_BIN');

    let caughtMop = false;
    for (let i = 0; i < 60; i++) {
      sMop = stepSimulation(sMop, 0.05);
      if (sMop.flo.animState === 'mop_spill' && sMop.flo.taskTimer > 0) {
        caughtMop = true;
        break;
      }
    }
    expect(caughtMop).toBe(true);
    expect(sMop.flo.currentTask?.actionType).toBe('DROP_DISH_BIN');

    // CLEAR_QUEUE during mop_spill cancels DROP_DISH_BIN immediately without interrupting the mop finish
    sMop = dispatchAction(sMop, { type: 'CLEAR_QUEUE' });
    expect(sMop.flo.currentTask).toBeNull();
    expect(sMop.flo.queue).toHaveLength(0);

    sMop = stepSimulation(sMop, 5.0);
    expect(sMop.flo.animState).toBe('idle');
    expect(sMop.flo.taskTimer).toBe(0);
    // Held coffee cup MUST be preserved (cancelled Dish Bin dump never ran)
    expect(sMop.flo.hands).toEqual([{ kind: 'COFFEE_CUP' }]);
  });

  it('CANCEL_QUEUE_INDEX ignores fractional, negative, out-of-bounds, and NaN indices without mutating queue', () => {
    let s = makeState('greasy_spoon_1', {
      seed: 95003,
      upgrades: { coffee_machine: 2, host_podium: 2 },
    });
    s.flo.pos = { x: 1000, y: 650 };
    s = dispatchAction(s, { type: 'TAP_PODIUM' });
    s = dispatchAction(s, { type: 'TAP_COFFEE_STATION' });
    s = dispatchAction(s, { type: 'TAP_DISH_BIN' });
    expect(s.flo.queue.map((q) => q.actionType)).toEqual(['PICK_UP_COFFEE', 'DROP_DISH_BIN']);

    for (const badIdx of [0.5, 1.2, -1, 2, 99, Number.NaN, Number.POSITIVE_INFINITY]) {
      s = dispatchAction(s, { type: 'CANCEL_QUEUE_INDEX', index: badIdx });
      expect(s.flo.queue.map((q) => q.actionType), `index=${badIdx}`).toEqual([
        'PICK_UP_COFFEE',
        'DROP_DISH_BIN',
      ]);
    }
  });

  it('CANCEL_QUEUE_INDEX(0) removing queued PICK_UP_MENU immediately prunes orphaned DELIVER_MENU(hennui) so re-queue cures Hennui cleanly', () => {
    // Wait on deep_sea_2 until Wave 1 (Rosie) and Wave 2 (gloomy Hennui) are both waiting in line
    let base = makeState('deep_sea_2', { seed: 2022 });
    base.nextSpillAtSec = 0;
    for (let i = 0; i < 300; i++) {
      base = stepSimulation(base, 0.05);
      const rosie = base.parties.find((p) => p.archetype === 'rosie' && p.state === 'WAITING_IN_LINE');
      const hennui = base.parties.find(
        (p) => p.archetype === 'hennui' && p.state === 'WAITING_BLUE_HEARTS',
      );
      if (rosie && hennui) break;
    }
    const rosie = base.parties.find((p) => p.archetype === 'rosie' && p.state === 'WAITING_IN_LINE')!;
    const hennui = base.parties.find(
      (p) => p.archetype === 'hennui' && p.state === 'WAITING_BLUE_HEARTS',
    )!;
    expect(rosie).toBeDefined();
    expect(hennui).toBeDefined();

    // Case A: Busy Flo on hand-free INTERACT_TABLE (check collection on table_1) -> hands finish completely empty!
    let sTable = dispatchAction(base, { type: 'SEAT_PARTY', partyId: rosie.id, tableId: 'table_1' });
    const rosieSeated = sTable.parties.find((p) => p.id === rosie.id)!;
    rosieSeated.state = 'READY_FOR_CHECK';
    rosieSeated.pos = { ...sTable.tables[0].pos };
    sTable.flo.pos = { x: 1050, y: 650 }; // far from table_1 so INTERACT_TABLE stays currentTask

    sTable = dispatchAction(sTable, { type: 'TAP_TABLE', tableId: 'table_1' });
    sTable = dispatchAction(sTable, { type: 'TAP_PODIUM' });
    sTable = dispatchAction(sTable, { type: 'TAP_WAITING_PARTY', partyId: hennui.id });
    expect(sTable.flo.currentTask?.actionType).toBe('INTERACT_TABLE');
    expect(sTable.flo.queue.map((q) => `${q.actionType}:${q.targetId}`)).toEqual([
      'PICK_UP_MENU:podium',
      `DELIVER_MENU:${hennui.id}`,
    ]);

    // Cancel badge #1 (PICK_UP_MENU at index 0) -> orphaned DELIVER_MENU(hennui) MUST prune immediately!
    sTable = dispatchAction(sTable, { type: 'CANCEL_QUEUE_INDEX', index: 0 });
    expect(sTable.flo.currentTask?.actionType).toBe('INTERACT_TABLE');
    expect(sTable.flo.queue).toEqual([]);

    // Re-queue TAP_PODIUM -> TAP_WAITING_PARTY(hennui.id) cleanly queues both and cures Hennui
    sTable = dispatchAction(sTable, { type: 'TAP_PODIUM' });
    sTable = dispatchAction(sTable, { type: 'TAP_WAITING_PARTY', partyId: hennui.id });
    expect(sTable.selectedPartyId).toBeNull();
    expect(sTable.flo.queue.map((q) => `${q.actionType}:${q.targetId}`)).toEqual([
      'PICK_UP_MENU:podium',
      `DELIVER_MENU:${hennui.id}`,
    ]);

    sTable = stepSimulation(sTable, 12.0);
    const curedA = sTable.parties.find((p) => p.id === hennui.id)!;
    expect(curedA.blueHearts).toBe(false);
    expect(curedA.state).toBe('WAITING_IN_LINE');
    expect(sTable.flo.hands).toEqual([]);
    expect(sTable.flo.queue).toEqual([]);

    // Case B: Busy Flo on PICK_UP_COFFEE -> cancel index 0 -> re-queue Podium + Hennui cures Hennui with no leftover MENU
    let sCoffee = base;
    sCoffee.flo.pos = { x: 250, y: 650 };
    sCoffee = dispatchAction(sCoffee, { type: 'TAP_COFFEE_STATION' });
    sCoffee = dispatchAction(sCoffee, { type: 'TAP_PODIUM' });
    sCoffee = dispatchAction(sCoffee, { type: 'TAP_WAITING_PARTY', partyId: hennui.id });
    expect(sCoffee.flo.currentTask?.actionType).toBe('PICK_UP_COFFEE');
    expect(sCoffee.flo.queue.map((q) => q.actionType)).toEqual(['PICK_UP_MENU', 'DELIVER_MENU']);

    sCoffee = dispatchAction(sCoffee, { type: 'CANCEL_QUEUE_INDEX', index: 0 });
    expect(sCoffee.flo.queue).toEqual([]);

    sCoffee = dispatchAction(sCoffee, { type: 'TAP_PODIUM' });
    sCoffee = dispatchAction(sCoffee, { type: 'TAP_WAITING_PARTY', partyId: hennui.id });
    expect(sCoffee.selectedPartyId).toBeNull();
    expect(sCoffee.flo.queue.map((q) => `${q.actionType}:${q.targetId}`)).toEqual([
      'PICK_UP_MENU:podium',
      `DELIVER_MENU:${hennui.id}`,
    ]);

    sCoffee = stepSimulation(sCoffee, 12.0);
    const curedB = sCoffee.parties.find((p) => p.id === hennui.id)!;
    expect(curedB.blueHearts).toBe(false);
    expect(curedB.state).toBe('WAITING_IN_LINE');
    expect(sCoffee.flo.hands).toEqual([{ kind: 'COFFEE_CUP' }]);
  });

  it('Van Ryder station_bomb hitting podium prunes BOTH PICK_UP_MENU and orphaned DELIVER_MENU(hennui)', () => {
    // Subcase A: Direct applyStationBomb + 1 tick
    let sDirect = makeState('deep_sea_2', { seed: 2024 });
    sDirect.nextSpillAtSec = 0;
    for (let i = 0; i < 300; i++) {
      sDirect = stepSimulation(sDirect, 0.05);
      if (sDirect.parties.some((p) => p.archetype === 'hennui' && p.state === 'WAITING_BLUE_HEARTS')) {
        break;
      }
    }
    const hennui = sDirect.parties.find(
      (p) => p.archetype === 'hennui' && p.state === 'WAITING_BLUE_HEARTS',
    )!;
    sDirect.flo.pos = { x: 250, y: 650 };
    sDirect = dispatchAction(sDirect, { type: 'TAP_COFFEE_STATION' });
    sDirect = dispatchAction(sDirect, { type: 'TAP_PODIUM' });
    sDirect = dispatchAction(sDirect, { type: 'TAP_WAITING_PARTY', partyId: hennui.id });
    expect(sDirect.flo.currentTask?.actionType).toBe('PICK_UP_COFFEE');
    expect(sDirect.flo.queue.map((q) => q.actionType)).toEqual(['PICK_UP_MENU', 'DELIVER_MENU']);

    applyStationBomb(sDirect, 'podium');
    sDirect = stepSimulation(sDirect, 0.05);
    expect(sDirect.flo.currentTask?.actionType).toBe('PICK_UP_COFFEE');
    expect(sDirect.flo.queue).toEqual([]);

    // Subcase B: Live airborne Van Ryder station_bomb impacting podium during stepSimulation prunes on the exact impact tick
    let sBoss = makeState('rocket_diner_5', { seed: 95010 });
    sBoss.nextWaveIndex = sBoss.totalPlannedParties;
    sBoss.nextSpillAtSec = 0;
    sBoss.nextRocketAtSec = 0;
    sBoss.flo.pos = { x: 250, y: 650 };
    // Inject seated Van Ryder and waiting Hennui
    const slot0 = VENUE_LAYOUTS.rocket_diner.stations.queueSlots[0];
    const hennuiBoss = {
      id: 'party_hennui_bomb',
      archetype: 'hennui' as const,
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
      ...hennuiBoss,
      id: 'party_van_bomb',
      archetype: 'vip_van_ryder' as const,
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
    sBoss.parties.push(hennuiBoss, vanBoss);
    sBoss.waitingQueueIds.push(hennuiBoss.id);

    sBoss = dispatchAction(sBoss, { type: 'TAP_COFFEE_STATION' });
    sBoss = dispatchAction(sBoss, { type: 'TAP_PODIUM' });
    sBoss = dispatchAction(sBoss, { type: 'TAP_WAITING_PARTY', partyId: hennuiBoss.id });
    expect(sBoss.flo.queue.map((q) => q.actionType)).toEqual(['PICK_UP_MENU', 'DELIVER_MENU']);

    const atk = spawnVipBossAttack(sBoss, vanBoss, 'station_bomb')!;
    expect(atk).not.toBeNull();
    atk.targetId = 'podium';
    atk.targetPos = { ...sBoss.stations.podium.pos };
    atk.progress = 0.99;

    // 1 single tick -> airborne bomb impacts podium in Phase 5 -> BOTH PICK_UP_MENU & DELIVER_MENU pruned on same tick!
    sBoss = stepSimulation(sBoss, 0.05);
    expect(sBoss.hazards.disabledStations.podium).toBeGreaterThan(0);
    expect(sBoss.flo.queue).toEqual([]);
  });

  it('cancelling queued INTERACT_TABLE (order-taking) ahead of DROP_ORDER_WHEEL with 0 tickets immediately prunes orphaned DROP_ORDER_WHEEL', () => {
    let s = makeState('greasy_spoon_1', { seed: 95011 });
    s = stepSimulation(s, 3.5);
    const p1Id = s.waitingQueueIds[0];
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: p1Id, tableId: 'table_1' });
    s = stepSimulation(s, 6.0);
    expect(s.parties.find((p) => p.id === p1Id)?.state).toBe('READY_TO_ORDER');
    expect(s.flo.hands).toEqual([]);

    // Busy Flo walking to Coffee Station, then queue INTERACT_TABLE(table_1) + DROP_ORDER_WHEEL
    s.flo.pos = { x: 250, y: 650 };
    s = dispatchAction(s, { type: 'TAP_COFFEE_STATION' });
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = dispatchAction(s, { type: 'TAP_ORDER_WHEEL' });
    expect(s.flo.currentTask?.actionType).toBe('PICK_UP_COFFEE');
    expect(s.flo.queue.map((q) => q.actionType)).toEqual(['INTERACT_TABLE', 'DROP_ORDER_WHEEL']);

    // Branch A: Cancel index 0 (INTERACT_TABLE) -> orphaned DROP_ORDER_WHEEL pruned immediately!
    const sCancel = dispatchAction(s, { type: 'CANCEL_QUEUE_INDEX', index: 0 });
    expect(sCancel.flo.currentTask?.actionType).toBe('PICK_UP_COFFEE');
    expect(sCancel.flo.queue).toEqual([]);

    // Branch B: Seated guest walks out angrily -> both INTERACT_TABLE and orphaned DROP_ORDER_WHEEL pruned!
    let sWalkout = s;
    const p1 = sWalkout.parties.find((p) => p.id === p1Id)!;
    triggerAngryWalkout(sWalkout, p1, pruneFloQueueTarget);
    sWalkout = stepSimulation(sWalkout, 0.05);
    expect(sWalkout.flo.queue).toEqual([]);
  });
});

