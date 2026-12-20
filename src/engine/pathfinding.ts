// Pip movement, inventory, action queue and task execution.

import type {
  BoostId,
  CarryItem,
  FacingDir,
  WaitressState,
  GameState,
  HatId,
  ShiftOutfit,
  QueuedAction,
  Vec2,
  VenueUpgrades,
} from '../types';
import {
  BASE_WAITRESS_SPEED,
  BOOST_EFFECTS,
  CARRY_FOUR_HANDS,
  CUSTOMER_ARCHETYPES,
  DEFAULT_WAITRESS_HANDS,
  FAST_WAITRESS_SPEED_MULT,
  WAITRESS_INTERACT_RADIUS,
  WAITRESS_MOP_DURATION_SEC,
  hatBonus,
  MAX_WAITRESS_ACTION_QUEUE,
  VENUE_LAYOUTS,
  getUpgradeTierEffect,
} from '../data';
import { TIMER_EPS } from './rng';
import {
  cleanSpill,
  isStationDisabled,
  shieldRocketWarning,
} from './hazards';
import {
  activateJukebox,
  dropTicketsOnOrderWheel,
  dumpAtDishBin,
  pickUpCoffee,
  pickUpCookedDish,
  pickUpMenu,
  pickUpSnack,
} from './kitchen';
import {
  applyPartyHeartDelta,
  deliverMenuToWaitingParty,
  interactWithTable,
} from './customers';

import { buildVenueObstacles, clamp, computePath, escapeFromObstacles } from './navigation';
import { stepEscort } from './guestWalk';

// ============================================================================
// Pip Speed, Initialization & Inventory Helpers
// ============================================================================

export function computeWaitressSpeed(
  upgrades: VenueUpgrades,
  activeBoosts: readonly BoostId[],
  equippedHat: HatId,
  pairedHat?: HatId,
  outfit?: ShiftOutfit,
): number {
  const shoeEffect = getUpgradeTierEffect('waitress_shoes', upgrades.waitress_shoes);
  const baseSpeed = shoeEffect.statDelta.waitressSpeed ?? BASE_WAITRESS_SPEED;
  const hatPct = outfit?.perks.speedBonusPct ?? hatBonus(equippedHat, pairedHat, 'speedBonusPct');
  const hatMult = 1 + hatPct / 100;
  const boostMult = activeBoosts.includes('fast_waitress')
    ? (BOOST_EFFECTS.fast_waitress.waitressSpeedMult ?? FAST_WAITRESS_SPEED_MULT)
    : 1;
  return Math.round(baseSpeed * hatMult * boostMult);
}

export function createInitialWaitressState(
  startPos: Vec2,
  upgrades: VenueUpgrades,
  activeBoosts: readonly BoostId[],
  equippedHat: HatId,
  pairedHat?: HatId,
  outfit?: ShiftOutfit,
): WaitressState {
  const maxHands: 2 | 4 = activeBoosts.includes('carry_four')
    ? CARRY_FOUR_HANDS
    : DEFAULT_WAITRESS_HANDS;
  return {
    pos: { x: startPos.x, y: startPos.y },
    vel: { x: 0, y: 0 },
    facing: 'down',
    outfit,
    speed: computeWaitressSpeed(upgrades, activeBoosts, equippedHat, pairedHat, outfit),
    maxHands,
    hands: [],
    queue: [],
    currentTask: null,
    waypoints: [],
    taskTimer: 0,
    isVaulting: false,
    vaultProgress: 0,
    animState: 'idle',
    animTimer: 0,
    shoeTier: upgrades.waitress_shoes,
    equippedHat,
  };
}

export function hasFreeHand(waitress: WaitressState): boolean {
  return waitress.hands.length < waitress.maxHands;
}

export function countCarryKind(waitress: WaitressState, kind: CarryItem['kind']): number {
  let count = 0;
  for (const item of waitress.hands) {
    if (item.kind === kind) count += 1;
  }
  return count;
}

export function findCarryIndex(
  waitress: WaitressState,
  predicate: (item: CarryItem) => boolean,
): number {
  return waitress.hands.findIndex(predicate);
}

export function removeCarryAt(waitress: WaitressState, index: number): CarryItem | undefined {
  if (index < 0 || index >= waitress.hands.length) return undefined;
  return waitress.hands.splice(index, 1)[0];
}

export function removeAllCarryKind<K extends CarryItem['kind']>(
  waitress: WaitressState,
  kind: K,
): Extract<CarryItem, { kind: K }>[] {
  const removed: Extract<CarryItem, { kind: K }>[] = [];
  const kept: CarryItem[] = [];
  for (const item of waitress.hands) {
    if (item.kind === kind) {
      removed.push(item as Extract<CarryItem, { kind: K }>);
    } else {
      kept.push(item);
    }
  }
  waitress.hands = kept;
  return removed;
}

// ============================================================================
// Pip Queue Management, Pruning & Enqueueing
// ============================================================================

export function clearCurrentTaskSafely(state: GameState): void {
  const pip = state.waitress;
  pip.currentTask = null;
  pip.waypoints = [];
  pip.escortId = undefined;
  pip.vel = { x: 0, y: 0 };
}

export function pruneWaitressQueueTarget(
  state: GameState,
  predicate: (task: QueuedAction) => boolean,
): void {
  state.waitress.queue = state.waitress.queue.filter((t) => !predicate(t));
  if (state.waitress.currentTask && predicate(state.waitress.currentTask)) {
    clearCurrentTaskSafely(state);
  }
  pruneInvalidWaitressTasks(state);
}

interface CausalInventoryTracker {
  menus: number;
  dirty: number;
  hasTicket: boolean;
  pendingDirtyTables: Set<string>;
}

function createCausalInventoryTracker(state: GameState): CausalInventoryTracker {
  let menus = 0;
  let dirty = 0;
  let hasTicket = false;
  for (const item of state.waitress.hands) {
    if (item.kind === 'MENU') {
      menus += 1;
    } else if (item.kind === 'DIRTY_DISHES') {
      dirty += 1;
    } else if (item.kind === 'ORDER_TICKET') {
      hasTicket = true;
    }
  }
  return {
    menus,
    dirty,
    hasTicket,
    pendingDirtyTables: new Set<string>(),
  };
}

function advanceCausalTask(
  state: GameState,
  task: QueuedAction,
  tracker: CausalInventoryTracker,
): void {
  switch (task.actionType) {
    case 'PICK_UP_MENU':
      tracker.menus += 1;
      break;
    case 'DELIVER_MENU':
      tracker.menus = Math.max(0, tracker.menus - 1);
      break;
    case 'TAKE_ORDER':
      tracker.hasTicket = true;
      break;
    case 'CLEAR_DISHES':
      tracker.dirty += 1;
      break;
    case 'PICK_UP_CHECK': {
      const table = state.tables.find((t) => t.id === task.targetId);
      if (!table) break;
      if (task.doubleTapBus) {
        if (table.wreckedTimer <= 0) {
          tracker.dirty += 1;
        }
      } else {
        tracker.pendingDirtyTables.add(table.id);
      }
      break;
    }
    case 'INTERACT_TABLE': {
      const table = state.tables.find((t) => t.id === task.targetId);
      if (!table) break;
      if (table.occupiedByPartyId === null) {
        if (table.cleanState === 'dirty' && table.wreckedTimer <= 0) {
          tracker.dirty += 1;
        }
        break;
      }
      const party = state.parties.find((p) => p.id === table.occupiedByPartyId);
      if (!party) break;
      if (party.state === 'READY_FOR_CHECK') {
        if (task.doubleTapBus) {
          if (table.wreckedTimer <= 0) {
            tracker.dirty += 1;
          }
        } else if (tracker.pendingDirtyTables.has(table.id)) {
          tracker.pendingDirtyTables.delete(table.id);
          if (table.wreckedTimer <= 0) {
            tracker.dirty += 1;
          }
        } else {
          tracker.pendingDirtyTables.add(table.id);
        }
      } else if (
        table.cleanState === 'clean' &&
        !CUSTOMER_ARCHETYPES[party.archetype].coffeeOnly &&
        (party.state === 'WALKING_TO_TABLE' ||
          party.state === 'READING_MENU' ||
          party.state === 'READY_TO_ORDER')
      ) {
        tracker.hasTicket = true;
      }
      break;
    }
    case 'DROP_ORDER_WHEEL':
    case 'PICK_UP_COOKED_DISH':
      tracker.hasTicket = false;
      break;
    case 'DROP_DISH_BIN':
      if (tracker.dirty > 0) {
        // Dish Bin dumps ONLY DIRTY_DISHES when holding any dirty dishes, preserving MENU.
        tracker.dirty = 0;
      } else {
        // With 0 dirty dishes, Dish Bin discards utility items including all held MENUs.
        tracker.menus = 0;
      }
      break;
    default:
      break;
  }
}

function isTaskValid(state: GameState, task: QueuedAction, isCurrent: boolean): boolean {
  switch (task.actionType) {
    case 'CLEAN_SPILL':
      return state.hazards.spills.some((s) => s.id === task.targetId);
    case 'SHIELD_ROCKET':
      return state.hazards.rocketWarnings.some(
        (w) => w.id === task.targetId && w.shieldedBy === 'none',
      );
    case 'PICK_UP_COOKED_DISH': {
      const idx = task.slotIndex ?? -1;
      const slot = state.kitchen.passSlots[idx];
      return slot !== undefined && slot.dishId !== null;
    }
    case 'DROP_ORDER_WHEEL':
      // If active currentTask and Pip holds 0 tickets, prune; queued DROP_ORDER_WHEEL is checked causally.
      return !isCurrent || state.waitress.hands.some((h) => h.kind === 'ORDER_TICKET');
    case 'DELIVER_MENU': {
      const party = state.parties.find((p) => p.id === task.targetId);
      if (!party || (party.state !== 'WAITING_IN_LINE' && party.state !== 'WAITING_BLUE_HEARTS')) {
        return false;
      }
      if (isCurrent && !state.waitress.hands.some((h) => h.kind === 'MENU')) {
        return false;
      }
      return true;
    }
    case 'PICK_UP_COFFEE':
      return !isStationDisabled(state, 'coffee');
    case 'PICK_UP_MENU':
      return !isStationDisabled(state, 'podium');
    case 'PICK_UP_SNACK':
      return state.stations.snack.unlocked && !isStationDisabled(state, 'snack');
    case 'ACTIVATE_JUKEBOX':
      return state.stations.jukebox.unlocked && !isStationDisabled(state, 'jukebox');
    case 'INTERACT_TABLE': {
      const table = state.tables.find((t) => t.id === task.targetId);
      if (!table) return false;
      // Only prune wrecked tables if unoccupied (still allow rescuing Baron Von Crumb while seated!)
      if (table.wreckedTimer > 0 && table.occupiedByPartyId === null) return false;
      if (table.occupiedByPartyId === null && table.cleanState === 'clean') return false;
      return true;
    }
    case 'DROP_DISH_BIN':
      return !isCurrent || state.waitress.hands.length > 0;
    default:
      return true;
  }
}

function isQueuedTaskCausallyValid(
  state: GameState,
  task: QueuedAction,
  tracker: CausalInventoryTracker,
): boolean {
  if (!isTaskValid(state, task, false)) {
    return false;
  }
  if (task.actionType === 'DELIVER_MENU' && tracker.menus <= 0) {
    return false;
  }
  if (task.actionType === 'DROP_ORDER_WHEEL' && !tracker.hasTicket) {
    return false;
  }
  return true;
}

export function pruneInvalidWaitressTasks(state: GameState): void {
  if (state.waitress.currentTask && !isTaskValid(state, state.waitress.currentTask, true)) {
    clearCurrentTaskSafely(state);
  }

  const tracker = createCausalInventoryTracker(state);
  if (state.waitress.currentTask) {
    advanceCausalTask(state, state.waitress.currentTask, tracker);
  }

  const keptQueue: QueuedAction[] = [];
  for (const task of state.waitress.queue) {
    if (!isQueuedTaskCausallyValid(state, task, tracker)) {
      continue;
    }
    keptQueue.push(task);
    advanceCausalTask(state, task, tracker);
  }
  state.waitress.queue = keptQueue;
}

function evaluateCausalInventoryAtTail(state: GameState): CausalInventoryTracker {
  const tracker = createCausalInventoryTracker(state);
  if (state.waitress.currentTask && isTaskValid(state, state.waitress.currentTask, true)) {
    advanceCausalTask(state, state.waitress.currentTask, tracker);
  }
  for (const task of state.waitress.queue) {
    if (!isQueuedTaskCausallyValid(state, task, tracker)) {
      continue;
    }
    advanceCausalTask(state, task, tracker);
  }
  return tracker;
}

export function countUncommittedMenusAtTail(state: GameState): number {
  return evaluateCausalInventoryAtTail(state).menus;
}

export function hasPendingTicketAtTail(state: GameState): boolean {
  return evaluateCausalInventoryAtTail(state).hasTicket;
}

export function assignCurrentTaskWithPath(state: GameState, task: QueuedAction): void {
  const layout = VENUE_LAYOUTS[state.venueId];
  const obstacles = buildVenueObstacles(state);
  const pip = state.waitress;
  pip.escortId = undefined;
  pip.waypoints = computePath(pip.pos, task.targetPos, layout.walkableBounds, obstacles);
  const end = pip.waypoints.at(-1);
  // A tap on solid scenery stops on the nearest accessible edge.
  pip.currentTask = end ? { ...task, targetPos: { ...end } } : null;
}

/** A floor destination is replaceable. A tap never discards outstanding
 * orders, never spends an action ID, and never leaves Pip inside a booth. */
export function walkToFloor(state: GameState, point: Vec2): void {
  const pip = state.waitress;
  const bounds = VENUE_LAYOUTS[state.venueId].walkableBounds;
  const destination = escapeFromObstacles(point, bounds, buildVenueObstacles(state));
  const task: QueuedAction = {
    id: 'walk', actionType: 'WALK_TO', targetId: 'floor', targetPos: destination,
  };
  pip.queue = pip.queue.filter(item => item.actionType !== 'WALK_TO');
  if (pip.currentTask?.actionType === 'WALK_TO' || (!pip.currentTask && !pip.queue.length && !pip.taskTimer)) {
    assignCurrentTaskWithPath(state, task);
  } else if (pip.queue.length < MAX_WAITRESS_ACTION_QUEUE) {
    pip.queue.push(task);
  }
}

/**
 * Enqueues a task onto Pip's FIFO queue (or assigns immediately as currentTask if idle).
 * Enforces MAX_WAITRESS_ACTION_QUEUE (8) and emits ACTION_REJECTED('queue_full') on overflow.
 */
export function enqueueWaitressTask(state: GameState, task: QueuedAction): boolean {
  const waitress = state.waitress;
  // Service taps take priority over walking to an unused patch of floor.
  if (waitress.currentTask?.actionType === 'WALK_TO') clearCurrentTaskSafely(state);
  if (waitress.queue.some(q => q.actionType === 'WALK_TO')) {
    waitress.queue = waitress.queue.filter(q => q.actionType !== 'WALK_TO');
  }
  if (waitress.currentTask === null && waitress.queue.length === 0 && waitress.taskTimer <= 0) {
    assignCurrentTaskWithPath(state, task);
    return true;
  }
  if (waitress.queue.length >= MAX_WAITRESS_ACTION_QUEUE) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'queue_full',
      targetId: task.targetId,
      pos: { x: task.targetPos.x, y: task.targetPos.y },
      message: 'Action queue is full (max 8)!',
    });
    return false;
  }
  waitress.queue.push(task);
  return true;
}

// ============================================================================
// Pip Task Execution Upon Arrival
// ============================================================================

function computeFacingDir(dx: number, dy: number, fallback: FacingDir): FacingDir {
  if (Math.hypot(dx, dy) < 1e-4) return fallback;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? 'right' : 'left';
  }
  return dy >= 0 ? 'down' : 'up';
}

function executeArrivedTask(state: GameState, task: QueuedAction): void {
  switch (task.actionType) {
    case 'WALK_TO':
      state.waitress.pos = { ...task.targetPos };
      state.waitress.animState = 'idle';
      break;
    case 'INTERACT_TABLE':
    case 'TAKE_ORDER':
    case 'DELIVER_FOOD':
    case 'DELIVER_DRINK_OR_DESSERT':
    case 'PICK_UP_CHECK':
    case 'CLEAR_DISHES':
    case 'DELIVER_SOOTHING_COFFEE':
      interactWithTable(state, task.targetId, Boolean(task.doubleTapBus));
      break;

    case 'DROP_ORDER_WHEEL':
      dropTicketsOnOrderWheel(state);
      break;

    case 'PICK_UP_COOKED_DISH':
      // The player can tap as soon as the bell rings, even if Pip beats Bram
      // to the pad. Keep this stop active until he has set the dish down.
      if (state.kitchen.passSlots[task.slotIndex ?? 0]?.fromBurner !== undefined) {
        state.waitress.currentTask = task;
        state.waitress.animState = 'idle';
        state.waitress.facing = 'up';
        return;
      }
      pickUpCookedDish(state, task.slotIndex ?? 0);
      break;

    case 'PICK_UP_COFFEE':
      pickUpCoffee(state);
      break;

    case 'PICK_UP_MENU':
      pickUpMenu(state);
      break;

    case 'PICK_UP_SNACK':
      pickUpSnack(state);
      break;

    case 'ACTIVATE_JUKEBOX':
      activateJukebox(state, (s, party, delta, memberDelta) =>
        applyPartyHeartDelta(s, party, delta, { pruneWaitressQueueTarget, memberDelta }),
      );
      break;

    case 'DROP_DISH_BIN':
      dumpAtDishBin(state);
      break;

    case 'DELIVER_MENU':
      deliverMenuToWaitingParty(state, task.targetId);
      break;

    case 'CLEAN_SPILL': {
      const helper = state.stations.helper;
      if (helper?.state === 'working' && helper.targetHazardId === task.targetId) break;
      if (!state.hazards.spills.some(spill => spill.id === task.targetId)) break;
      state.waitress.moppingSpillId = task.targetId;
      state.waitress.animState = 'mop_spill';
      state.waitress.facing = 'down';
      state.waitress.taskTimer = WAITRESS_MOP_DURATION_SEC;
      state.waitress.vel = { x: 0, y: 0 };
      break;
    }

    case 'SHIELD_ROCKET':
      shieldRocketWarning(state, task.targetId, false, pruneWaitressQueueTarget);
      break;
  }
}

// ============================================================================
// Pip Per-Substep Movement & Execution Loop
// ============================================================================

export function stepWaitress(state: GameState, dt: number): void {
  const waitress = state.waitress;
  waitress.animTimer += dt;

  // 1. Prune invalidated targets cleanly
  pruneInvalidWaitressTasks(state);
  if (waitress.slipRemaining) {
    waitress.vel = { x: 0, y: 0 };
    waitress.animState = 'idle';
    return;
  }

  // 2. Active in-place interaction timer (scribble, mop_spill, Gus chat, shield, dump)
  if (waitress.taskTimer > 0) {
    const nextTimer = waitress.taskTimer - dt;
    waitress.taskTimer = nextTimer <= TIMER_EPS ? 0 : nextTimer;
    waitress.vel = { x: 0, y: 0 };
    if (waitress.taskTimer > 0) {
      return;
    }
    // The puddle, points and objective all change together on the last stroke.
    if (waitress.moppingSpillId) {
      const id = waitress.moppingSpillId;
      waitress.moppingSpillId = undefined;
      cleanSpill(state, id, false, pruneWaitressQueueTarget);
      waitress.animState = 'idle';
    }
    // Just finished in-place task — transition cleanly
    if (!waitress.currentTask && !waitress.queue.length) {
      waitress.animState = 'idle';
    }
  }

  // 3. Pop next queued task when idle
  if (waitress.currentTask === null) {
    while (waitress.queue.length > 0) {
      const nextTask = waitress.queue.shift()!;
      if (!isTaskValid(state, nextTask, true)) {
        continue;
      }
      // Refresh live waiting-line Y for DELIVER_MENU in case queue compacted
      if (nextTask.actionType === 'DELIVER_MENU') {
        const party = state.parties.find((p) => p.id === nextTask.targetId);
        if (party) {
          const layout = VENUE_LAYOUTS[state.venueId];
          nextTask.targetPos = {
            x: layout.stations.queueServiceX,
            y: clamp(
              party.pos.y,
              layout.walkableBounds.y,
              layout.walkableBounds.y + layout.walkableBounds.height,
            ),
          };
        }
      }
      assignCurrentTaskWithPath(state, nextTask);
      break;
    }
  }

  if (waitress.currentTask === null) {
    if (waitress.escortId && stepEscort(state, dt)) {
      return;
    }
    waitress.waypoints = [];
    waitress.vel = { x: 0, y: 0 };
    waitress.isVaulting = false;
    waitress.vaultProgress = 0;
    waitress.animState = 'idle';
    return;
  }

  // 4. Refresh live target Y if currentTask is DELIVER_MENU and waiting guest shifted
  if (waitress.currentTask.actionType === 'DELIVER_MENU') {
    const party = state.parties.find((p) => p.id === waitress.currentTask!.targetId);
    if (party) {
      const layout = VENUE_LAYOUTS[state.venueId];
      const nextY = clamp(
        party.pos.y,
        layout.walkableBounds.y,
        layout.walkableBounds.y + layout.walkableBounds.height,
      );
      if (Math.abs(nextY - waitress.currentTask.targetPos.y) > 4) {
        waitress.currentTask.targetPos = { x: layout.stations.queueServiceX, y: nextY };
        assignCurrentTaskWithPath(state, waitress.currentTask);
    if (!waitress.currentTask) return;
      }
    }
  }

  // 5. Check immediate arrival before stepping
  const arrivalRadius = waitress.currentTask.actionType === 'WALK_TO' ? .15
    : waitress.currentTask.actionType === 'CLEAN_SPILL' ? 6 : WAITRESS_INTERACT_RADIUS;
  const distToGoal = Math.hypot(
    waitress.currentTask.targetPos.x - waitress.pos.x,
    waitress.currentTask.targetPos.y - waitress.pos.y,
  );
  if (distToGoal <= arrivalRadius && !waitress.isVaulting) {
    const arrivedTask = waitress.currentTask;
    waitress.currentTask = null;
    waitress.waypoints = [];
    waitress.vel = { x: 0, y: 0 };
    waitress.isVaulting = false;
    waitress.vaultProgress = 0;
    executeArrivedTask(state, arrivedTask);
    if (state.status === 'active' || state.status === 'last_call') {
      pruneInvalidWaitressTasks(state);
    }
    return;
  }

  // 6. Advance along waypoints
  if (waitress.waypoints.length === 0) {
    assignCurrentTaskWithPath(state, waitress.currentTask);
  }

  const speed = waitress.speed;
  let budget = speed * dt;
  let lastDir: Vec2 = { x: 0, y: 0 };

  while (budget > 1e-6 && waitress.waypoints.length > 0) {
    const wp = waitress.waypoints[0];
    const dx = wp.x - waitress.pos.x;
    const dy = wp.y - waitress.pos.y;
    const dist = Math.hypot(dx, dy);

    if (dist < 1e-6) {
      waitress.waypoints.shift();
      continue;
    }

    lastDir = { x: dx / dist, y: dy / dist };
    waitress.facing = computeFacingDir(dx, dy, waitress.facing);

    if (dist <= budget) {
      waitress.pos.x = wp.x;
      waitress.pos.y = wp.y;
      budget -= dist;
      waitress.waypoints.shift();
    } else {
      waitress.pos.x += lastDir.x * budget;
      waitress.pos.y += lastDir.y * budget;
      budget = 0;
    }

    waitress.vel = { x: lastDir.x * speed, y: lastDir.y * speed };
    waitress.animState = waitress.shoeTier >= 3 || state.activeBoosts.includes('fast_waitress')
      ? 'skate_dash' : 'walk';

    // Check arrival at final goal after step
    if (waitress.currentTask) {
      const remainingToGoal = Math.hypot(
        waitress.currentTask.targetPos.x - waitress.pos.x,
        waitress.currentTask.targetPos.y - waitress.pos.y,
      );
      if (remainingToGoal <= arrivalRadius && !waitress.isVaulting) {
        const arrivedTask = waitress.currentTask;
        waitress.currentTask = null;
        waitress.waypoints = [];
        waitress.vel = { x: 0, y: 0 };
        waitress.isVaulting = false;
        waitress.vaultProgress = 0;
        executeArrivedTask(state, arrivedTask);
        if (state.status === 'active' || state.status === 'last_call') {
          pruneInvalidWaitressTasks(state);
        }
        return;
      }
    }
  }
}
