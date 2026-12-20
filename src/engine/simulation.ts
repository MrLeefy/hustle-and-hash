import { shiftOutfit } from '../data';
import { stepFooting } from './guestWalk';
// Pure Headless Deterministic Simulation Orchestrator (100% Table-Side Hustle & Hash).

import type {
  BoostId,
  CarryItem,
  ConsumeEventsResult,
  CreateInitialStateParams,
  DebugPartySummary,
  DebugSnapshot,
  DebugTableSummary,
  GameAction,
  GameState,
  QueuedAction,
  Vec2,
  VenueId,
  VenueUpgrades,
} from '../types';
import {
  CUSTOMER_ARCHETYPES,
  DEFAULT_VENUE_UPGRADES,
  FIXED_STEP_MAX_DT,
  MAX_WAITRESS_ACTION_QUEUE,
  MAX_PRE_SHIFT_BOOSTS,
  MAX_WALKOUTS,
  UPGRADE_LIST,
  VENUE_LAYOUTS,
  getEndlessById,
  getLevelById,
} from '../data';
import { TIMER_EPS, allocateId, normalizeSeed } from './rng';
import {
  createEmptyScoreBreakdown,
  createInitialActionChain,
  createInitialColorChain,
  createInitialObjective,
  finalizeShift,
  syncLiveObjectiveState,
  syncStarsAndEmitCrossings,
} from './scoring';
import {
  createInitialHazards,
  getInitialHazardTimers,
  handleTapBossAttack,
  handleTapPaparazzi,
  isStationDisabled,
  stepHazards,
} from './hazards';
import {
  cleanupOrphanedKitchenOrders,
  createInitialKitchenState,
  createInitialStationsState,
  stepKitchen,
  stepStations,
} from './kitchen';
import {
  ENDLESS_FIRST_SPAWN_SEC,
  applyPartyHeartDelta,
  catchEscapingSkip,
  createInitialTables,
  deliverDishToTable,
  seatParty,
  stepCustomers,
  stepWaveSpawner,
} from './customers';
import {
  assignCurrentTaskWithPath,
  walkToFloor,
  clearCurrentTaskSafely,
  countUncommittedMenusAtTail,
  createInitialWaitressState,
  enqueueWaitressTask,
  hasFreeHand,
  hasPendingTicketAtTail,
  pruneWaitressQueueTarget,
  pruneInvalidWaitressTasks,
  stepWaitress,
} from './pathfinding';

// ============================================================================
// Fast Typed Structural Clone (Strict Immutability Without JSON/structuredClone)
// ============================================================================

function cloneVec2(v: Vec2): Vec2 {
  return { x: v.x, y: v.y };
}

function cloneCarryItem(item: CarryItem): CarryItem {
  switch (item.kind) {
    case 'ORDER_TICKET':
      return {
        kind: 'ORDER_TICKET',
        tableId: item.tableId,
        dishId: item.dishId,
        ...(item.tableNumber !== undefined ? { tableNumber: item.tableNumber } : {}),
      };
    case 'COOKED_DISH':
      return {
        kind: 'COOKED_DISH',
        ...(item.tray && { tray: [...item.tray] }),
        tableId: item.tableId,
        dishId: item.dishId,
        ...(item.tableNumber !== undefined ? { tableNumber: item.tableNumber } : {}),
      };
    case 'COFFEE_CUP':
      return { kind: 'COFFEE_CUP' };
    case 'MENU':
      return { kind: 'MENU' };
    case 'SNACK_PLATE':
      return { kind: 'SNACK_PLATE', dishId: item.dishId };
    case 'DIRTY_DISHES':
      return {
        kind: 'DIRTY_DISHES',
        tableId: item.tableId,
        ...(item.dishCount !== undefined ? { dishCount: item.dishCount } : {}),
      };
  }
}

function cloneQueuedAction(q: QueuedAction): QueuedAction {
  return {
    id: q.id,
    actionType: q.actionType,
    targetId: q.targetId,
    targetPos: cloneVec2(q.targetPos),
    ...(q.slotIndex !== undefined ? { slotIndex: q.slotIndex } : {}),
    ...(q.doubleTapBus !== undefined ? { doubleTapBus: q.doubleTapBus } : {}),
  };
}

export function cloneGameState(state: GameState): GameState {
  return {
    levelId: state.levelId,
    venueId: state.venueId,
    mode: state.mode,
    status: state.status,
    seed: state.seed,
    rngState: state.rngState,
    nextEntitySeq: state.nextEntitySeq,
    elapsedSec: state.elapsedSec,
    shiftDurationSec: state.shiftDurationSec,
    speedMultiplier: state.speedMultiplier,
    score: state.score,
    breakdown: { ...state.breakdown },
    starThresholds: [
      state.starThresholds[0],
      state.starThresholds[1],
      state.starThresholds[2],
    ],
    starsEarned: state.starsEarned,
    walkouts: state.walkouts,
    maxWalkouts: state.maxWalkouts,
    partiesServed: state.partiesServed,
    totalPlannedParties: state.totalPlannedParties,
    partiesSpawned: state.partiesSpawned,
    nextWaveIndex: state.nextWaveIndex,
    endlessWave: state.endlessWave,
    endlessNextSpawnSec: state.endlessNextSpawnSec,
    nextSpillAtSec: state.nextSpillAtSec,
    nextRocketAtSec: state.nextRocketAtSec,
    objective: { ...state.objective },
    selectedPartyId: state.selectedPartyId,
    waitress: {
      ...state.waitress,
      outfit: state.waitress.outfit && { ...state.waitress.outfit, perks: { ...state.waitress.outfit.perks } },
      pos: cloneVec2(state.waitress.pos),
      vel: cloneVec2(state.waitress.vel),
      hands: state.waitress.hands.map(cloneCarryItem),
      queue: state.waitress.queue.map(cloneQueuedAction),
      currentTask: state.waitress.currentTask ? cloneQueuedAction(state.waitress.currentTask) : null,
      waypoints: state.waitress.waypoints.map(cloneVec2),
    },
    tables: state.tables.map((t) => ({
      ...t,
      pos: cloneVec2(t.pos),
      size: { width: t.size.width, height: t.size.height },
      servicePos: cloneVec2(t.servicePos),
      seatOffsets: t.seatOffsets.map(cloneVec2),
      tableColors: [...t.tableColors],
    })),
    parties: state.parties.map((p) => ({
      ...p,
      ...(p.members && { members: p.members.map(m => ({ ...m })) }),
      seatColors: [...p.seatColors],
      pos: cloneVec2(p.pos),
      targetPos: cloneVec2(p.targetPos),
    })),
    waitingQueueIds: [...state.waitingQueueIds],
    kitchen: {
      ...state.kitchen,
      orderWheelPos: cloneVec2(state.kitchen.orderWheelPos),
      orderWheel: state.kitchen.orderWheel.map((t) => ({ ...t })),
      stoveSlots: state.kitchen.stoveSlots.map((s) => ({ ...s })),
      passSlots: state.kitchen.passSlots.map((p) => ({ ...p, pos: cloneVec2(p.pos) })),
      chefPos: cloneVec2(state.kitchen.chefPos),
      slingshotProjectiles: state.kitchen.slingshotProjectiles.map((proj) => ({
        ...proj,
        fromPos: cloneVec2(proj.fromPos),
        toPos: cloneVec2(proj.toPos),
      })),
    },
    stations: {
      coffee: {
        ...state.stations.coffee,
        pos: cloneVec2(state.stations.coffee.pos),
        servicePos: cloneVec2(state.stations.coffee.servicePos),
      },
      podium: {
        ...state.stations.podium,
        pos: cloneVec2(state.stations.podium.pos),
        servicePos: cloneVec2(state.stations.podium.servicePos),
      },
      jukebox: {
        ...state.stations.jukebox,
        pos: cloneVec2(state.stations.jukebox.pos),
        servicePos: cloneVec2(state.stations.jukebox.servicePos),
      },
      snack: {
        ...state.stations.snack,
        pos: cloneVec2(state.stations.snack.pos),
        servicePos: cloneVec2(state.stations.snack.servicePos),
      },
      dishBin: {
        ...state.stations.dishBin,
        pos: cloneVec2(state.stations.dishBin.pos),
        servicePos: cloneVec2(state.stations.dishBin.servicePos),
      },
      helper: state.stations.helper
        ? {
            ...state.stations.helper,
            dockPos: cloneVec2(state.stations.helper.dockPos),
            pos: cloneVec2(state.stations.helper.pos),
          }
        : null,
    },
    hazards: {
      spills: state.hazards.spills.map((s) => ({ ...s, pos: cloneVec2(s.pos) })),
      rocketWarnings: state.hazards.rocketWarnings.map((r) => ({ ...r, pos: cloneVec2(r.pos) })),
      paparazzi: state.hazards.paparazzi.map((p) => ({ ...p, pos: cloneVec2(p.pos) })),
      bossAttacks: state.hazards.bossAttacks.map((a) => ({
        ...a,
        pos: cloneVec2(a.pos),
        startPos: cloneVec2(a.startPos),
        targetPos: cloneVec2(a.targetPos),
      })),
      powerOutageActive: state.hazards.powerOutageActive,
      disabledStations: { ...state.hazards.disabledStations },
    },
    actionChain: { ...state.actionChain },
    colorChain: {
      ...state.colorChain,
      colorWheelSegments: [...state.colorChain.colorWheelSegments],
    },
    upgrades: { ...state.upgrades },
    decor: { ...state.decor },
    activeBoosts: [...state.activeBoosts],
    equippedHat: state.equippedHat,
    pairedHat: state.pairedHat,
    isRushHour: state.isRushHour,
    result: state.result
      ? {
          ...state.result,
          breakdown: { ...state.result.breakdown },
        }
      : null,
    pendingEvents: [...state.pendingEvents],
  };
}

// ============================================================================
// Initial State Construction
// ============================================================================

function sanitizeVenueUpgrades(raw: VenueUpgrades, venueId: VenueId): VenueUpgrades {
  const sanitized: VenueUpgrades = { ...DEFAULT_VENUE_UPGRADES };
  for (const cfg of UPGRADE_LIST) {
    if (!cfg.availableVenues.includes(venueId)) {
      sanitized[cfg.id] = 0;
      continue;
    }
    const rawTier = raw[cfg.id];
    const safeInt =
      typeof rawTier === 'number' && !Number.isNaN(rawTier) ? Math.floor(rawTier) : 0;
    sanitized[cfg.id] = Math.max(0, Math.min(cfg.maxTier, safeInt));
  }
  return sanitized;
}

export function createInitialState(params: CreateInitialStateParams): GameState {
  const careerLevel = getLevelById(params.levelId);
  const endlessLevel = careerLevel ? undefined : getEndlessById(params.levelId);

  if (!careerLevel && !endlessLevel) {
    throw new Error(`Unknown levelId: "${params.levelId}"`);
  }

  const mode = careerLevel ? 'career' : 'endless';
  const cfg = (careerLevel ?? endlessLevel)!;
  const venueId = cfg.venueId;
  const layout = VENUE_LAYOUTS[venueId];

  // Keep Pip in the aisle between the three upper booths on bigger floors.
  const startPos = careerLevel && cfg.tableCount >= 5
    ? { ...layout.stations.waitressStartPos, x: 545 }
    : layout.stations.waitressStartPos;
  const seed = normalizeSeed(params.seed);
  const outfit = shiftOutfit(params);
  const upgrades = sanitizeVenueUpgrades(params.upgrades, venueId);
  const decor = { ...params.decor };

  // Deduplicate & cap pre-shift boosts to MAX_PRE_SHIFT_BOOSTS (3)
  const uniqueBoosts: BoostId[] = [];
  for (const b of params.activeBoosts) {
    if (!uniqueBoosts.includes(b) && uniqueBoosts.length < MAX_PRE_SHIFT_BOOSTS) {
      uniqueBoosts.push(b);
    }
  }

  const hazardTimers = getInitialHazardTimers({
    enableSpills: cfg.enableSpills,
    spillIntervalSec: cfg.spillIntervalSec,
    enableRocketBlasts: cfg.enableRocketBlasts,
    rocketIntervalSec: cfg.rocketIntervalSec,
  });

  return {
    levelId: cfg.id,
    venueId,
    mode,
    status: 'active',
    seed,
    rngState: seed,
    nextEntitySeq: 1,
    elapsedSec: 0,
    shiftDurationSec: careerLevel ? careerLevel.shiftDurationSec : 0,
    speedMultiplier: 1,
    score: 0,
    breakdown: createEmptyScoreBreakdown(),
    starThresholds: [cfg.starThresholds[0], cfg.starThresholds[1], cfg.starThresholds[2]],
    starsEarned: 0,
    walkouts: 0,
    maxWalkouts: MAX_WALKOUTS,
    partiesServed: 0,
    totalPlannedParties: careerLevel ? careerLevel.waves.length : 0,
    partiesSpawned: 0,
    nextWaveIndex: 0,
    endlessWave: careerLevel ? 0 : 1,
    endlessNextSpawnSec: careerLevel ? 0 : ENDLESS_FIRST_SPAWN_SEC,
    nextSpillAtSec: hazardTimers.nextSpillAtSec,
    nextRocketAtSec: hazardTimers.nextRocketAtSec,
    objective: createInitialObjective({
      mode,
      level: careerLevel,
      endless: endlessLevel,
    }),
    selectedPartyId: null,
    waitress: createInitialWaitressState(startPos, upgrades, uniqueBoosts, params.equippedHat, params.pairedHat, outfit),
    tables: createInitialTables(venueId, cfg.tableCount),
    parties: [],
    waitingQueueIds: [],
    kitchen: createInitialKitchenState(venueId, upgrades, uniqueBoosts, params.equippedHat, params.pairedHat, outfit),
    stations: createInitialStationsState(venueId, upgrades, mode, cfg),
    hazards: createInitialHazards({
      venueId,
      isPowerOutageShift: careerLevel ? careerLevel.isPowerOutageShift : false,
    }),
    actionChain: createInitialActionChain(),
    colorChain: createInitialColorChain(),
    upgrades,
    decor,
    activeBoosts: uniqueBoosts,
    equippedHat: params.equippedHat,
    pairedHat: params.pairedHat ?? 'none',
    isRushHour: false,
    result: null,
    pendingEvents: [],
  };
}

// ============================================================================
// Last Call & Rush Hour Helpers
// ============================================================================

function shouldCareerEnterLastCall(state: GameState): boolean {
  if (state.mode !== 'career') return false;
  if (state.elapsedSec + TIMER_EPS >= state.shiftDurationSec) return true;
  if (state.nextWaveIndex >= state.totalPlannedParties && state.parties.length === 0) {
    return true;
  }
  return false;
}

function updateRushHourFlag(state: GameState): void {
  const nearWalkoutCap = state.walkouts >= state.maxWalkouts - 1;
  const anyFlashing = state.parties.some((p) => p.isFlashing);
  if (state.mode === 'career') {
    state.isRushHour =
      state.status === 'last_call' ||
      (state.shiftDurationSec > 0 && state.elapsedSec >= state.shiftDurationSec * 0.75) ||
      nearWalkoutCap ||
      anyFlashing;
  } else {
    state.isRushHour = state.endlessWave >= 3 || nearWalkoutCap || anyFlashing;
  }
}

// ============================================================================
// Player Action Dispatcher (All 21 GameAction Variants)
// ============================================================================

function isWaitressIdle(state: GameState): boolean {
  return (
    state.waitress.currentTask === null &&
    state.waitress.queue.length === 0 &&
    state.waitress.taskTimer <= TIMER_EPS
  );
}

function getTailQueuedTask(state: GameState): QueuedAction | null {
  if (state.waitress.queue.length > 0) {
    return state.waitress.queue[state.waitress.queue.length - 1];
  }
  return state.waitress.currentTask;
}

function hasPendingTicketProducerBeforeDrop(state: GameState): boolean {
  return hasPendingTicketAtTail(state);
}

function enqueuePlatePickup(state: GameState, slotIndex: number): void {
  const slot = state.kitchen.passSlots[slotIndex];
  enqueueWaitressTask(state, {
    id: allocateId(state, 'act'),
    actionType: 'PICK_UP_COOKED_DISH',
    targetId: 'pass_' + slotIndex,
    targetPos: { x: slot.pos.x, y: VENUE_LAYOUTS[state.venueId].stations.passServiceY },
    slotIndex,
  });
}

// Once Pip is actually walking, a new destination replaces the route.
// A pickup followed by its delivery is one intention, as are table double
// taps and posting the order Pip is approaching. Instant interrupts and
// selecting/seating guests stay independent of her hands.
function redirectsWalk(state: GameState, action: GameAction): boolean {
  const pip = state.waitress;
  const task = pip.currentTask;
  if (!task || pip.taskTimer > 0 || (!pip.vel.x && !pip.vel.y && !pip.slipRemaining)) return false;
  switch (action.type) {
    case 'TAP_TABLE':
      if (state.selectedPartyId || task.targetId === action.tableId) return false;
      if ((task.actionType === 'PICK_UP_COFFEE' || task.actionType === 'PICK_UP_SNACK') &&
          state.tables.some(t => t.id === action.tableId && t.occupiedByPartyId)) return false;
      if (task.actionType === 'PICK_UP_COOKED_DISH' &&
          state.kitchen.passSlots[task.slotIndex ?? -1]?.tableId === action.tableId) return false;
      return true;
    case 'TAP_PASS_SLOT':
      return task.actionType !== 'DROP_ORDER_WHEEL' && task.slotIndex !== action.slotIndex;
    case 'TAP_WAITING_PARTY':
      return task.actionType !== 'PICK_UP_MENU' && pip.hands.some(h => h.kind === 'MENU');
    case 'TAP_ORDER_WHEEL':
      return pip.hands.some(h => h.kind === 'ORDER_TICKET');
    case 'TAP_DISH_BIN':
      return pip.hands.length > 0;
    case 'TAP_FLOOR':
    case 'TAP_SPILL':
    case 'TAP_COFFEE_STATION':
    case 'TAP_SNACK_STATION':
    case 'TAP_JUKEBOX':
    case 'TAP_PODIUM':
      return true;
    default:
      return false;
  }
}

export function dispatchAction(state: GameState, action: GameAction): GameState {
  if ((state.status === 'active' || state.status === 'last_call') && redirectsWalk(state, action)) {
    const redirected = { ...state, waitress: { ...state.waitress, queue: [] } };
    clearCurrentTaskSafely(redirected);
    const next = applyAction(redirected, action);
    // A full hand, stale target or unavailable station must not strand Pip.
    if (next.waitress.currentTask) return next;
    return { ...state, pendingEvents: next.pendingEvents };
  }
  return applyAction(state, action);
}

function applyAction(state: GameState, action: GameAction): GameState {
  // Control actions handled outside active gameplay gate
  if (action.type === 'SET_SPEED') {
    if (state.speedMultiplier === action.speed) return state;
    const next = cloneGameState(state);
    next.speedMultiplier = action.speed;
    return next;
  }

  if (action.type === 'START_SHIFT') {
    if (state.status !== 'intro') return state;
    const next = cloneGameState(state);
    next.status = 'active';
    return next;
  }

  if (action.type === 'SET_PAUSED') {
    if (action.paused) {
      if (state.status !== 'active' && state.status !== 'last_call') return state;
      const next = cloneGameState(state);
      next.status = 'paused';
      return next;
    }
    if (state.status !== 'paused') return state;
    const next = cloneGameState(state);
    next.status = shouldCareerEnterLastCall(next) ? 'last_call' : 'active';
    return next;
  }

  // Gameplay actions only execute during 'active' or 'last_call'
  if (state.status !== 'active' && state.status !== 'last_call') {
    return state;
  }

  const next = cloneGameState(state);
  const layout = VENUE_LAYOUTS[next.venueId];

  switch (action.type) {
    case 'TAP_FLOOR': {
      if (!Number.isFinite(action.pos.x) || !Number.isFinite(action.pos.y)) return state;
      next.selectedPartyId = null;
      walkToFloor(next, action.pos);
      return next;
    }

    case 'SELECT_WAITING_PARTY': {
      if (action.partyId !== null && next.waitingQueueIds.includes(action.partyId)) {
        const party = next.parties.find((p) => p.id === action.partyId);
        if (
          party &&
          (party.state === 'WAITING_IN_LINE' || party.state === 'WAITING_BLUE_HEARTS')
        ) {
          next.selectedPartyId = action.partyId;
        } else {
          next.selectedPartyId = null;
        }
      } else {
        next.selectedPartyId = null;
      }
      return next;
    }

    case 'SEAT_PARTY': {
      if (seatParty(next, action.partyId, action.tableId)) {
        pruneInvalidWaitressTasks(next);
      }
      return next;
    }

    case 'TAP_TABLE': {
      if (next.selectedPartyId !== null) {
        if (seatParty(next, next.selectedPartyId, action.tableId)) {
          pruneInvalidWaitressTasks(next);
        }
        return next;
      }

      const table = next.tables.find((t) => t.id === action.tableId);
      if (!table) return next;

      // Reject unoccupied wrecked booth; allow interacting with occupied booth (Baron Von Crumb rescue!)
      if (table.wreckedTimer > 0 && table.occupiedByPartyId === null) {
        next.pendingEvents.push({
          type: 'ACTION_REJECTED',
          reason: 'table_wrecked',
          targetId: table.id,
          pos: cloneVec2(table.pos),
          message: 'This booth is wrecked — wait for repairs!',
        });
        return next;
      }

      // Empty clean booth with no selected waiting party is always a silent no-op (even while Pip is busy or queue is full)
      if (table.occupiedByPartyId === null && table.cleanState === 'clean') {
        return next;
      }

      // Double-tap upgrade on an already active/queued table task (avoids duplicate walk)
      if (action.doubleTap) {
        if (
          next.waitress.currentTask &&
          next.waitress.currentTask.targetId === table.id &&
          (next.waitress.currentTask.actionType === 'INTERACT_TABLE' ||
            next.waitress.currentTask.actionType === 'PICK_UP_CHECK') &&
          !next.waitress.currentTask.doubleTapBus
        ) {
          next.waitress.currentTask.doubleTapBus = true;
          return next;
        }
        const existingQueued = next.waitress.queue.find(
          (q) =>
            q.targetId === table.id &&
            (q.actionType === 'INTERACT_TABLE' || q.actionType === 'PICK_UP_CHECK') &&
            !q.doubleTapBus,
        );
        if (existingQueued) {
          existingQueued.doubleTapBus = true;
          return next;
        }
      }

      // Idle fast-reject checks (never fast-reject READY_FOR_CHECK — check pickup is hand-free!)
      if (isWaitressIdle(next)) {
        if (table.occupiedByPartyId === null) {
          if (!hasFreeHand(next.waitress)) {
            next.pendingEvents.push({
              type: 'ACTION_REJECTED',
              reason: 'hands_full',
              targetId: table.id,
              pos: cloneVec2(table.pos),
              message: 'Pip’s hands are full!',
            });
            return next;
          }
        } else {
          const party = next.parties.find((p) => p.id === table.occupiedByPartyId);
          if (party && party.state === 'READY_TO_ORDER') {
            const arch = CUSTOMER_ARCHETYPES[party.archetype];
            const holdsCoffee = next.waitress.hands.some((h) => h.kind === 'COFFEE_CUP');
            const canServeSnack =
              party.snackRequested &&
              !party.snackServed &&
              next.waitress.hands.some((h) => h.kind === 'SNACK_PLATE');
            if (!arch.coffeeOnly && !hasFreeHand(next.waitress) && !holdsCoffee && !canServeSnack) {
              next.pendingEvents.push({
                type: 'ACTION_REJECTED',
                reason: 'hands_full',
                targetId: table.id,
                pos: cloneVec2(table.pos),
                message: 'Pip’s hands are full!',
              });
              return next;
            }
          }
        }
      }

      // A single booth tap can request its ready meal. Keep explicit pickups,
      // hand contents and already planned stops under the player's control.
      const pip = next.waitress;
      if (table.occupiedByPartyId && !pip.hands.length && !pip.queue.length &&
          (!pip.currentTask || pip.currentTask.actionType === 'WALK_TO')) {
        const ready = next.kitchen.passSlots.find(p => p.dishId && p.tableId === table.id &&
          p.partyId === table.occupiedByPartyId);
        if (ready) enqueuePlatePickup(next, ready.slotIndex);
      }

      enqueueWaitressTask(next, {
        id: allocateId(next, 'act'),
        actionType: 'INTERACT_TABLE',
        targetId: table.id,
        targetPos: cloneVec2(table.servicePos),
        ...(action.doubleTap ? { doubleTapBus: true } : {}),
      });
      return next;
    }

    case 'TAP_ORDER_WHEEL': {
      if (!hasPendingTicketProducerBeforeDrop(next)) {
        return next;
      }
      const tail = getTailQueuedTask(next);
      if (tail?.actionType === 'DROP_ORDER_WHEEL') {
        return next;
      }
      enqueueWaitressTask(next, {
        id: allocateId(next, 'act'),
        actionType: 'DROP_ORDER_WHEEL',
        targetId: 'order_wheel',
        targetPos: cloneVec2(layout.stations.orderWheelServicePos),
      });
      return next;
    }

    case 'TAP_PASS_SLOT': {
      const slot = next.kitchen.passSlots[action.slotIndex];
      if (!slot || slot.dishId === null) {
        next.pendingEvents.push({
          type: 'ACTION_REJECTED',
          reason: 'station_not_ready',
          targetId: `pass_${action.slotIndex}`,
          pos: slot ? cloneVec2(slot.pos) : cloneVec2(layout.stations.orderWheelPos),
          message: 'No hot dish ready in that pass slot!',
        });
        return next;
      }

      // Deduplicate identical pass slot task
      const alreadyQueued =
        (next.waitress.currentTask?.actionType === 'PICK_UP_COOKED_DISH' &&
          next.waitress.currentTask.slotIndex === action.slotIndex) ||
        next.waitress.queue.some(
          (q) => q.actionType === 'PICK_UP_COOKED_DISH' && q.slotIndex === action.slotIndex,
        );
      if (alreadyQueued) return next;

      // Idle hands_full check counts ONLY non-ticket items (because tickets auto-drop on wheel!)
      if (isWaitressIdle(next)) {
        const nonTicketHands = next.waitress.hands.filter((h) => h.kind !== 'ORDER_TICKET').length;
        if (nonTicketHands >= next.waitress.maxHands) {
          next.pendingEvents.push({
            type: 'ACTION_REJECTED',
            reason: 'hands_full',
            targetId: `pass_${action.slotIndex}`,
            pos: cloneVec2(slot.pos),
            message: 'Pip’s hands are full!',
          });
          return next;
        }
      }

      // Smart auto-ticket drop before picking up cooked plate when queue has room
      const tail = getTailQueuedTask(next);
      const canInsertBoth =
        (next.waitress.currentTask === null &&
          next.waitress.queue.length === 0 &&
          next.waitress.taskTimer <= 0) ||
        next.waitress.queue.length <= MAX_WAITRESS_ACTION_QUEUE - 2;
      if (
        hasPendingTicketProducerBeforeDrop(next) &&
        tail?.actionType !== 'DROP_ORDER_WHEEL' &&
        canInsertBoth
      ) {
        enqueueWaitressTask(next, {
          id: allocateId(next, 'act'),
          actionType: 'DROP_ORDER_WHEEL',
          targetId: 'order_wheel',
          targetPos: cloneVec2(layout.stations.orderWheelServicePos),
        });
      }

      enqueuePlatePickup(next, action.slotIndex);
      return next;
    }

    case 'TAP_COFFEE_STATION': {
      const coffee = next.stations.coffee;
      if (isStationDisabled(next, 'coffee')) {
        next.pendingEvents.push({
          type: 'ACTION_REJECTED',
          reason: 'station_disabled',
          targetId: 'coffee',
          pos: cloneVec2(coffee.pos),
          message: 'Coffee Brewer is temporarily bombed!',
        });
        return next;
      }
      if (isWaitressIdle(next)) {
        if (coffee.readyCups <= 0) {
          next.pendingEvents.push({
            type: 'ACTION_REJECTED',
            reason: 'station_not_ready',
            targetId: 'coffee',
            pos: cloneVec2(coffee.pos),
            message: 'Coffee is still brewing!',
          });
          return next;
        }
        if (!hasFreeHand(next.waitress)) {
          next.pendingEvents.push({
            type: 'ACTION_REJECTED',
            reason: 'hands_full',
            targetId: 'coffee',
            pos: cloneVec2(coffee.pos),
            message: 'Pip’s hands are full!',
          });
          return next;
        }
      }
      enqueueWaitressTask(next, {
        id: allocateId(next, 'act'),
        actionType: 'PICK_UP_COFFEE',
        targetId: 'coffee',
        targetPos: cloneVec2(coffee.servicePos),
      });
      return next;
    }

    case 'TAP_PODIUM': {
      const podium = next.stations.podium;
      if (isStationDisabled(next, 'podium')) {
        next.pendingEvents.push({
          type: 'ACTION_REJECTED',
          reason: 'station_disabled',
          targetId: 'podium',
          pos: cloneVec2(podium.pos),
          message: 'Host Podium is temporarily bombed!',
        });
        return next;
      }
      if (isWaitressIdle(next)) {
        if (podium.readyMenus <= 0) {
          next.pendingEvents.push({
            type: 'ACTION_REJECTED',
            reason: 'station_not_ready',
            targetId: 'podium',
            pos: cloneVec2(podium.pos),
            message: 'Menus are restocking!',
          });
          return next;
        }
        if (!hasFreeHand(next.waitress)) {
          next.pendingEvents.push({
            type: 'ACTION_REJECTED',
            reason: 'hands_full',
            targetId: 'podium',
            pos: cloneVec2(podium.pos),
            message: 'Pip’s hands are full!',
          });
          return next;
        }
      }
      enqueueWaitressTask(next, {
        id: allocateId(next, 'act'),
        actionType: 'PICK_UP_MENU',
        targetId: 'podium',
        targetPos: cloneVec2(podium.servicePos),
      });
      return next;
    }

    case 'TAP_JUKEBOX': {
      const jukebox = next.stations.jukebox;
      if (!jukebox.unlocked) {
        next.pendingEvents.push({
          type: 'ACTION_REJECTED',
          reason: 'station_not_ready',
          targetId: 'jukebox',
          pos: cloneVec2(jukebox.pos),
          message: 'Jukebox is locked!',
        });
        return next;
      }
      if (isStationDisabled(next, 'jukebox')) {
        next.pendingEvents.push({
          type: 'ACTION_REJECTED',
          reason: 'station_disabled',
          targetId: 'jukebox',
          pos: cloneVec2(jukebox.pos),
          message: 'Jukebox is temporarily bombed!',
        });
        return next;
      }
      if (jukebox.cooldownTimer > TIMER_EPS) {
        next.pendingEvents.push({
          type: 'ACTION_REJECTED',
          reason: 'station_not_ready',
          targetId: 'jukebox',
          pos: cloneVec2(jukebox.pos),
          message: 'Jukebox is cooling down!',
        });
        return next;
      }
      const hasWaiting = next.parties.some(
        (p) => p.state === 'WAITING_IN_LINE' && !p.blueHearts,
      );
      if (!hasWaiting) {
        next.pendingEvents.push({
          type: 'ACTION_REJECTED',
          reason: 'jukebox_empty_line',
          targetId: 'jukebox',
          pos: cloneVec2(jukebox.pos),
          message: 'No guests waiting in line for the Jukebox!',
        });
        return next;
      }
      const alreadyQueued =
        next.waitress.currentTask?.actionType === 'ACTIVATE_JUKEBOX' ||
        next.waitress.queue.some((q) => q.actionType === 'ACTIVATE_JUKEBOX');
      if (alreadyQueued) return next;

      enqueueWaitressTask(next, {
        id: allocateId(next, 'act'),
        actionType: 'ACTIVATE_JUKEBOX',
        targetId: 'jukebox',
        targetPos: cloneVec2(jukebox.servicePos),
      });
      return next;
    }

    case 'TAP_SNACK_STATION': {
      const snack = next.stations.snack;
      if (!snack.unlocked) {
        next.pendingEvents.push({
          type: 'ACTION_REJECTED',
          reason: 'station_not_ready',
          targetId: 'snack',
          pos: cloneVec2(snack.pos),
          message: 'Snack Counter is not available here!',
        });
        return next;
      }
      if (isStationDisabled(next, 'snack')) {
        next.pendingEvents.push({
          type: 'ACTION_REJECTED',
          reason: 'station_disabled',
          targetId: 'snack',
          pos: cloneVec2(snack.pos),
          message: 'Snack Counter is temporarily bombed!',
        });
        return next;
      }
      if (isWaitressIdle(next)) {
        if (snack.readySnacks <= 0) {
          next.pendingEvents.push({
            type: 'ACTION_REJECTED',
            reason: 'station_not_ready',
            targetId: 'snack',
            pos: cloneVec2(snack.pos),
            message: 'Snacks are restocking!',
          });
          return next;
        }
        if (!hasFreeHand(next.waitress)) {
          next.pendingEvents.push({
            type: 'ACTION_REJECTED',
            reason: 'hands_full',
            targetId: 'snack',
            pos: cloneVec2(snack.pos),
            message: 'Pip’s hands are full!',
          });
          return next;
        }
      }
      enqueueWaitressTask(next, {
        id: allocateId(next, 'act'),
        actionType: 'PICK_UP_SNACK',
        targetId: 'snack',
        targetPos: cloneVec2(snack.servicePos),
      });
      return next;
    }

    case 'TAP_DISH_BIN': {
      if (isWaitressIdle(next) && next.waitress.hands.length === 0) {
        return next;
      }
      enqueueWaitressTask(next, {
        id: allocateId(next, 'act'),
        actionType: 'DROP_DISH_BIN',
        targetId: 'dish_bin',
        targetPos: cloneVec2(next.stations.dishBin.servicePos),
      });
      return next;
    }

    case 'TAP_WAITING_PARTY': {
      const party = next.parties.find(
        (p) =>
          p.id === action.partyId &&
          (p.state === 'WAITING_IN_LINE' || p.state === 'WAITING_BLUE_HEARTS'),
      );
      if (!party) return next;

      const hasUncommittedMenu = countUncommittedMenusAtTail(next) > 0;

      if (hasUncommittedMenu) {
        if (CUSTOMER_ARCHETYPES[party.archetype].rejectsMenus) {
          next.pendingEvents.push({
            type: 'ACTION_REJECTED',
            reason: 'fizz_rejects_menu',
            targetId: party.id,
            pos: cloneVec2(party.pos),
            message: 'Fizz Malone refuses menus — seat him for coffee!',
          });
          return next;
        }
        const wb = layout.walkableBounds;
        const targetY = Math.max(wb.y, Math.min(wb.y + wb.height, party.pos.y));
        enqueueWaitressTask(next, {
          id: allocateId(next, 'act'),
          actionType: 'DELIVER_MENU',
          targetId: party.id,
          targetPos: { x: layout.stations.queueServiceX, y: targetY },
        });
        return next;
      }

      next.selectedPartyId = next.selectedPartyId === party.id ? null : party.id;
      return next;
    }

    case 'TAP_SPILL': {
      const spill = next.hazards.spills.find((s) => s.id === action.spillId);
      if (!spill || next.waitress.moppingSpillId === spill.id) return next;
      const helper = next.stations.helper;
      if (helper?.state === 'working' && helper.targetHazardId === spill.id) return next;
      const alreadyQueued =
        (next.waitress.currentTask?.actionType === 'CLEAN_SPILL' &&
          next.waitress.currentTask.targetId === spill.id) ||
        next.waitress.queue.some(
          (q) => q.actionType === 'CLEAN_SPILL' && q.targetId === spill.id,
        );
      if (alreadyQueued) return next;

      enqueueWaitressTask(next, {
        id: allocateId(next, 'act'),
        actionType: 'CLEAN_SPILL',
        targetId: spill.id,
        targetPos: cloneVec2(spill.pos),
      });
      return next;
    }

    case 'TAP_JINX_ESCAPING': {
      catchEscapingSkip(next, action.partyId);
      return next;
    }

    case 'TAP_PAPARAZZI': {
      handleTapPaparazzi(next, action.paparazziId);
      return next;
    }

    case 'TAP_BOSS_ATTACK': {
      handleTapBossAttack(next, action.attackId);
      return next;
    }

    case 'TAP_ROCKET_WARNING': {
      const warning = next.hazards.rocketWarnings.find(
        (w) => w.id === action.rocketId && w.shieldedBy === 'none',
      );
      if (!warning) return next;
      const alreadyQueued =
        (next.waitress.currentTask?.actionType === 'SHIELD_ROCKET' &&
          next.waitress.currentTask.targetId === warning.id) ||
        next.waitress.queue.some(
          (q) => q.actionType === 'SHIELD_ROCKET' && q.targetId === warning.id,
        );
      if (alreadyQueued) return next;

      const table = next.tables.find((t) => t.id === warning.tableId);
      const targetPos = table ? cloneVec2(table.servicePos) : cloneVec2(warning.pos);
      const shieldTask: QueuedAction = {
        id: allocateId(next, 'act'),
        actionType: 'SHIELD_ROCKET',
        targetId: warning.id,
        targetPos,
      };

      const waitress = next.waitress;
      if (
        waitress.currentTask !== null &&
        waitress.currentTask.actionType !== 'SHIELD_ROCKET' &&
        !waitress.isVaulting &&
        waitress.taskTimer <= 0
      ) {
        if (waitress.queue.length >= MAX_WAITRESS_ACTION_QUEUE) {
          next.pendingEvents.push({
            type: 'ACTION_REJECTED',
            reason: 'queue_full',
            targetId: shieldTask.targetId,
            pos: cloneVec2(shieldTask.targetPos),
            message: 'Action queue is full (max 8)!',
          });
          return next;
        }
        waitress.queue.unshift(waitress.currentTask);
        assignCurrentTaskWithPath(next, shieldTask);
        return next;
      }

      if (
        waitress.currentTask === null &&
        !waitress.isVaulting &&
        waitress.taskTimer <= 0 &&
        waitress.queue[0]?.actionType !== 'SHIELD_ROCKET'
      ) {
        assignCurrentTaskWithPath(next, shieldTask);
        return next;
      }

      if (waitress.queue.length >= MAX_WAITRESS_ACTION_QUEUE) {
        next.pendingEvents.push({
          type: 'ACTION_REJECTED',
          reason: 'queue_full',
          targetId: shieldTask.targetId,
          pos: cloneVec2(shieldTask.targetPos),
          message: 'Action queue is full (max 8)!',
        });
        return next;
      }

      let insertIdx = 0;
      while (
        insertIdx < waitress.queue.length &&
        waitress.queue[insertIdx].actionType === 'SHIELD_ROCKET'
      ) {
        insertIdx += 1;
      }
      waitress.queue.splice(insertIdx, 0, shieldTask);
      return next;
    }

    case 'CANCEL_QUEUE_INDEX': {
      if (
        Number.isInteger(action.index) &&
        action.index >= 0 &&
        action.index < next.waitress.queue.length
      ) {
        next.waitress.queue.splice(action.index, 1);
        pruneInvalidWaitressTasks(next);
      }
      return next;
    }

    case 'CLEAR_QUEUE': {
      next.waitress.queue = [];
      clearCurrentTaskSafely(next);
      if (
        next.waitress.taskTimer <= 0 &&
        !next.waitress.isVaulting &&
        next.waitress.waypoints.length === 0
      ) {
        next.waitress.vel = { x: 0, y: 0 };
        next.waitress.animState = 'idle';
      }
      return next;
    }

    default: {
      const _exhaustive: never = action;
      void _exhaustive;
      return next;
    }
  }
}

// ============================================================================
// Fixed-Timestep Simulation Sub-Stepper
// ============================================================================

export function stepSimulation(state: GameState, dtSec: number): GameState {
  if (!Number.isFinite(dtSec) || dtSec <= 0) {
    return state;
  }
  if (state.status !== 'active' && state.status !== 'last_call') {
    return state;
  }

  const next = cloneGameState(state);
  let remaining = dtSec * next.speedMultiplier;

  const hazardHooks = {
    applyPartyHeartDelta: (
      s: GameState,
      party: GameState['parties'][number],
      delta: number,
      options?: { suppressBossAttack?: boolean },
    ) =>
      applyPartyHeartDelta(s, party, delta, {
        suppressBossAttack: options?.suppressBossAttack,
        pruneWaitressQueueTarget,
      }),
    cancelTableFoodInFlight: (s: GameState, tableId: string) =>
      cleanupOrphanedKitchenOrders(s, tableId, pruneWaitressQueueTarget),
    pruneWaitressQueueTarget,
  };

  const kitchenHooks = {
    onSlingshotDeliver: (
      s: GameState,
      table: GameState['tables'][number],
      party: GameState['parties'][number],
      dishId: string,
    ) => {
      deliverDishToTable(s, table, party, dishId, true);
    },
  };

  while (remaining > 1e-9 && (next.status === 'active' || next.status === 'last_call')) {
    const dt = Math.min(remaining, FIXED_STEP_MAX_DT);
    remaining -= dt;

    const prevElapsedSec = next.elapsedSec;

    // Phase 1: Clock & Rush Hour flag
    next.elapsedSec += dt;
    updateRushHourFlag(next);

    // Phase 2: Wave Spawning (Career scheduled OR Endless escalating)
    stepWaveSpawner(next);

    // Phase 3: Support Stations & Chef Bram Kitchen (zero-burn stoves, pass backpressure, slingshot)
    stepStations(next, dt);
    stepKitchen(next, dt, kitchenHooks);

    // Phase 4: Wet floor contact, movement and queued interactions
    stepFooting(next, dt);
    stepWaitress(next, dt);
    if (next.status !== 'active' && next.status !== 'last_call') {
      break;
    }

    // Phase 5: Hazards, VIP Paparazzi/Boss Attacks, Station Bombs & Helper Bots
    stepHazards(next, dt, prevElapsedSec, hazardHooks);
    if (next.status !== 'active' && next.status !== 'last_call') {
      break;
    }

    // Phase 6: Customer 13-State FSM, Patience Decay & Walkouts
    stepCustomers(next, dt, pruneWaitressQueueTarget);
    if (next.status !== 'active' && next.status !== 'last_call') {
      break;
    }
    // Re-prune causally so same-tick station bombs / walkouts clear orphaned queue badges immediately
    pruneInvalidWaitressTasks(next);

    // Phase 7: Stars, Rush Hour, Last Call & Career Shift Completion
    syncStarsAndEmitCrossings(next);
    syncLiveObjectiveState(next);
    updateRushHourFlag(next);

    if (next.walkouts >= next.maxWalkouts) {
      finalizeShift(next, 'max_walkouts');
      break;
    }

    if (next.mode === 'career') {
      if (next.status === 'active' && shouldCareerEnterLastCall(next)) {
        next.status = 'last_call';
        next.isRushHour = true;
        next.pendingEvents.push({ type: 'LAST_CALL_STARTED' });
      }

      if (next.status === 'last_call' && next.parties.length === 0 &&
          next.hazards.spills.length === 0 &&
          next.tables.every(table => table.cleanState === 'clean') &&
          next.waitress.taskTimer <= TIMER_EPS &&
          !next.waitress.hands.some(item => item.kind === 'DIRTY_DISHES')) {
        finalizeShift(next, 'completed_all_parties');
        break;
      }
    }
  }

  return next;
}

// ============================================================================
// Event Queue Consumer
// ============================================================================

export function consumeEvents(state: GameState): ConsumeEventsResult {
  if (state.pendingEvents.length === 0) {
    return { state, events: [] };
  }
  const events = [...state.pendingEvents];
  const nextState: GameState = { ...state, pendingEvents: [] };
  return { state: nextState, events };
}

// ============================================================================
// Strictly Read-Only Deep-Frozen Debug Snapshot Builder (ZERO Mutators)
// ============================================================================

function deepFreeze<T>(obj: T): Readonly<T> {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  const propNames = Object.getOwnPropertyNames(obj);
  for (const name of propNames) {
    const value = (obj as Record<string, unknown>)[name];
    if (value !== null && typeof value === 'object') {
      deepFreeze(value);
    }
  }
  return Object.freeze(obj);
}

function summarizeParty(party: GameState['parties'][number]): DebugPartySummary {
  return {
    id: party.id,
    ...(party.members && { members: party.members.map(m => ({ ...m })) }),
    archetype: party.archetype,
    isVip: party.isVip,
    size: party.size,
    seatColors: [...party.seatColors],
    hearts: party.hearts,
    maxHearts: party.maxHearts,
    blueHearts: party.blueHearts,
    moodTier: party.moodTier,
    state: party.state,
    queueSlot: party.queueSlot,
    assignedTableId: party.assignedTableId,
    isFlashing: party.isFlashing,
    hasFlamingEyes: party.hasFlamingEyes,
    coursesRemaining: party.coursesRemaining,
    orderedDishId: party.orderedDishId,
    snackRequested: party.snackRequested,
    snackServed: party.snackServed,
  };
}

export function buildDebugSnapshot(state: GameState): Readonly<DebugSnapshot> {
  const partyById = new Map(state.parties.map((p) => [p.id, p]));

  const waitingParties: DebugPartySummary[] = [];
  for (const id of state.waitingQueueIds) {
    const p = partyById.get(id);
    if (p) waitingParties.push(summarizeParty(p));
  }

  const escapingParties: DebugPartySummary[] = state.parties
    .filter((p) => p.state === 'JINX_ESCAPING')
    .map(summarizeParty);

  const tables: DebugTableSummary[] = state.tables.map((t) => {
    const seated = t.occupiedByPartyId ? partyById.get(t.occupiedByPartyId) : undefined;
    return {
      id: t.id,
      tableNumber: t.tableNumber,
      capacity: t.capacity,
      tableColors: [...t.tableColors],
      colorStreak: t.colorStreak,
      cleanState: t.cleanState,
      occupiedByPartyId: t.occupiedByPartyId,
      dirtyDishCount: t.dirtyDishCount,
      wreckedTimer: t.wreckedTimer,
      rocketShielded: t.rocketShielded,
      snackRequestedDishId: t.snackRequestedDishId,
      ...(seated?.members && { members: seated.members.map(m => ({ ...m })) }),
      partyState: seated?.state ?? null,
      partyArchetype: seated?.archetype ?? null,
      partyHearts: seated?.hearts ?? null,
      partyOrderedDishId: seated?.orderedDishId ?? null,
      partyIsFlashing: seated?.isFlashing ?? false,
      partyHasFlamingEyes: seated?.hasFlamingEyes ?? false,
    };
  });

  const snapshot: DebugSnapshot = {
    levelId: state.levelId,
    venueId: state.venueId,
    mode: state.mode,
    status: state.status,
    seed: state.seed,
    elapsedSec: state.elapsedSec,
    speedMultiplier: state.speedMultiplier,
    score: state.score,
    starThresholds: [
      state.starThresholds[0],
      state.starThresholds[1],
      state.starThresholds[2],
    ],
    stars: state.starsEarned,
    walkouts: state.walkouts,
    maxWalkouts: state.maxWalkouts,
    partiesServed: state.partiesServed,
    endlessWave: state.endlessWave,
    combo: state.actionChain.streak,
    comboAction: state.actionChain.lastAction,
    colorMatches: state.colorChain.totalColorMatches,
    objectiveProgress: { ...state.objective },
    isRushHour: state.isRushHour,
    powerOutageActive: state.hazards.powerOutageActive,
    selectedPartyId: state.selectedPartyId,
    waitress: {
      pos: cloneVec2(state.waitress.pos),
      facing: state.waitress.facing,
      speed: state.waitress.speed,
      maxHands: state.waitress.maxHands,
      hands: state.waitress.hands.map(cloneCarryItem),
      queueLength: state.waitress.queue.length,
      queue: state.waitress.queue.map(cloneQueuedAction),
      currentTask: state.waitress.currentTask ? cloneQueuedAction(state.waitress.currentTask) : null,
      animState: state.waitress.animState,
      isVaulting: state.waitress.isVaulting,
      shoeTier: state.waitress.shoeTier,
      equippedHat: state.waitress.equippedHat,
      pairedHat: state.pairedHat,
      slipRemaining: state.waitress.slipRemaining,
      outfit: state.waitress.outfit && { ...state.waitress.outfit, perks: { ...state.waitress.outfit.perks } },
    },
    waitingParties,
    escapingParties,
    tables,
    kitchen: {
      orderWheelCount: state.kitchen.orderWheel.length,
      stoveSlots: state.kitchen.stoveSlots.map((s) => ({ ...s })),
      passSlots: state.kitchen.passSlots.map((p) => ({ ...p, pos: cloneVec2(p.pos) })),
      slingshotActive: state.kitchen.slingshotActive,
    },
    stations: {
      coffeeReadyCups: state.stations.coffee.readyCups,
      coffeeMaxCups: state.stations.coffee.maxCups,
      podiumReadyMenus: state.stations.podium.readyMenus,
      podiumMaxMenus: state.stations.podium.maxMenus,
      jukeboxUnlocked: state.stations.jukebox.unlocked,
      jukeboxCooldown: state.stations.jukebox.cooldownTimer,
      snackUnlocked: state.stations.snack.unlocked,
      snackReady: state.stations.snack.readySnacks,
      dishBinStacked: state.stations.dishBin.stackedCount,
      helperKind: state.stations.helper?.kind ?? null,
      helperState: state.stations.helper?.state ?? null,
    },
    hazards: {
      spillCount: state.hazards.spills.length,
      rocketWarningCount: state.hazards.rocketWarnings.length,
      paparazziCount: state.hazards.paparazzi.length,
      bossAttackCount: state.hazards.bossAttacks.length,
      spills: state.hazards.spills.map((s) => ({ ...s, pos: cloneVec2(s.pos) })),
      rocketWarnings: state.hazards.rocketWarnings.map((r) => ({ ...r, pos: cloneVec2(r.pos) })),
      paparazzi: state.hazards.paparazzi.map((p) => ({ ...p, pos: cloneVec2(p.pos) })),
      bossAttacks: state.hazards.bossAttacks.map((a) => ({
        ...a,
        pos: cloneVec2(a.pos),
        startPos: cloneVec2(a.startPos),
        targetPos: cloneVec2(a.targetPos),
      })),
      disabledStations: { ...state.hazards.disabledStations },
    },
    result: state.result
      ? {
          ...state.result,
          breakdown: { ...state.result.breakdown },
        }
      : null,
  };

  return deepFreeze(snapshot);
}
