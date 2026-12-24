// Dizzy movement, inventory, action queue and task execution.

import { floorSpeed, stokeFire } from './roomFeatures';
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
  LITTER,
  hatBonus,
  MAX_WAITRESS_ACTION_QUEUE,
  VENUE_LAYOUTS,
  getUpgradeTierEffect,
} from '../data';
import { allocateId, TIMER_EPS } from './rng';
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

import { buildVenueObstacles, clamp, computePath } from './navigation';
import { stepEscort } from './guestWalk';
import { needsCompanionTicket } from './extreme';

// ============================================================================
// Dizzy Speed, Initialization & Inventory Helpers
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
// Dizzy Queue Management, Pruning & Enqueueing
// ============================================================================

export function clearCurrentTaskSafely(state: GameState): void {
  const dizzy = state.waitress;
  dizzy.currentTask = null;
  dizzy.waypoints = [];
  dizzy.escortId = undefined;
  dizzy.vel = { x: 0, y: 0 };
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
        // In Hard Mode, serving Fizz's coffee also takes the food order
        // for his companions. Keep the wheel stop behind that delivery.
        (!CUSTOMER_ARCHETYPES[party.archetype].coffeeOnly || needsCompanionTicket(party)) &&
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
      // If active currentTask and Dizzy holds 0 tickets, prune; queued DROP_ORDER_WHEEL is checked causally.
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
      if (!table || (task.readyMealPartyId && table.occupiedByPartyId !== task.readyMealPartyId)) return false;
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

function taskTableId(state: GameState, task: QueuedAction) {
  return task.actionType === 'SHIELD_ROCKET'
    ? state.hazards.rocketWarnings.find(w => w.id === task.targetId)?.tableId
    : task.targetId;
}

export function assignCurrentTaskWithPath(state: GameState, task: QueuedAction): void {
  const layout = VENUE_LAYOUTS[state.venueId];
  const obstacles = buildVenueObstacles(state);
  const dizzy = state.waitress;
  dizzy.escortId = undefined;
  // Choose an open end from Dizzy's position after all earlier stops.
  const tableId = taskTableId(state, task);
  const booth = obstacles.find(o => o.kind === 'table' && o.id === tableId);
  dizzy.waypoints = computePath(dizzy.pos, task.targetPos, layout.walkableBounds, obstacles, booth);
  // Already lined up in the open aisle? Keep the existing vertical reach
  // without making Dizzy take a tiny step between consecutive table actions.
  const direct = dizzy.waypoints.length === 1 && dizzy.waypoints[0];
  if (booth && direct && dizzy.pos.x === direct.x && Math.abs(dizzy.pos.y - direct.y) <= 15) {
    dizzy.waypoints = [{ ...dizzy.pos }];
  }
  const end = dizzy.waypoints.at(-1);
  dizzy.currentTask = end ? { ...task, targetPos: { ...end } } : null;
}

/** Free walking owns only the path. A new waypoint replaces the route, and
 * assigning a service task overwrites it without consuming a queue slot. */
export function walkToFloor(state: GameState, point: Vec2, tableId?: string): void {
  const dizzy = state.waitress;
  // Keep the destination through a stationary action. A floor tap never
  // cancels service or takes a queue slot, even during the last mop stroke.
  if (dizzy.currentTask || dizzy.queue.length || dizzy.escortId) return;
  const bounds = VENUE_LAYOUTS[state.venueId].walkableBounds;
  const obstacles = buildVenueObstacles(state);
  const booth = tableId ? obstacles.find(o => o.kind === 'table' && o.id === tableId) : undefined;
  dizzy.waypoints = computePath(dizzy.pos, point, bounds, obstacles, booth);
}

export function makePlatePickup(state: GameState, slotIndex: number): QueuedAction {
  const slot = state.kitchen.passSlots[slotIndex];
  return {
    id: allocateId(state, 'act'),
    actionType: 'PICK_UP_COOKED_DISH',
    targetId: 'pass_' + slotIndex,
    targetPos: { x: slot.pos.x, y: VENUE_LAYOUTS[state.venueId].stations.passServiceY },
    slotIndex,
  };
}

// Do the final capacity check only when a stop becomes current. Earlier
// jobs may free hands, get canceled or fail. Checks themselves are hand-free.
function rejectFullPickup(state: GameState, task: QueuedAction): boolean {
  const dizzy = state.waitress;
  if (hasFreeHand(dizzy)) return false;
  switch (task.actionType) {
    case 'PICK_UP_COOKED_DISH':
      if (dizzy.hands.some(h => h.kind === 'ORDER_TICKET')) return false;
      break;
    case 'PICK_UP_COFFEE':
    case 'PICK_UP_MENU':
    case 'PICK_UP_SNACK':
      break;
    case 'INTERACT_TABLE': {
      const goal = collectionGoal(state, task);
      if (!goal) return false;
      // Always collect a check, even when the optional bus has to wait.
      if (task.doubleTapBus && state.tables.some(t => t.id === task.targetId && t.occupiedByPartyId)) return false;
      if (goal === 'DROP_ORDER_WHEEL' && dizzy.hands.some(h => h.kind === 'COFFEE_CUP')) return false;
      break;
    }
    default:
      return false;
  }
  state.pendingEvents.push({
    type: 'ACTION_REJECTED', reason: 'hands_full', targetId: task.targetId,
    pos: { ...task.targetPos }, message: 'Dizzy’s hands are full!',
  });
  return true;
}

// Only combine work with an explicitly requested destination. A coffee
// delivery, snack, or check can't be treated as another order ticket.
type PlannedItem = { kind: CarryItem['kind']; tableId?: string };

function collectionGoal(state: GameState, task: QueuedAction, hands: PlannedItem[] = state.waitress.hands) {
  if (task.actionType !== 'INTERACT_TABLE') return null;
  const table = state.tables.find(t => t.id === task.targetId);
  if (!table || table.wreckedTimer > 0) return null;
  if (!table.occupiedByPartyId) return table.cleanState === 'dirty' ? 'DROP_DISH_BIN' : null;
  const party = state.parties.find(p => p.id === table.occupiedByPartyId);
  if (task.doubleTapBus && party?.state === 'READY_FOR_CHECK') return 'DROP_DISH_BIN';
  if (party?.state !== 'READY_TO_ORDER' || CUSTOMER_ARCHETYPES[party.archetype].coffeeOnly) return null;
  if (party.snackRequested && !party.snackServed && hands.some(h => h.kind === 'SNACK_PLATE')) return null;
  return 'DROP_ORDER_WHEEL';
}

// Forecast only on a tap. These reservations decide where an extra pickup
// fits, never whether to discard it. Live hands are checked at job start.
function reserveStop(state: GameState, stop: QueuedAction, hands: PlannedItem[]): void {
  const take = (kind: PlannedItem['kind'], tableId?: string) => {
    if (hands.length < state.waitress.maxHands) hands.push({ kind, tableId });
  };
  const release = (kind: PlannedItem['kind'], all = false, tableId?: string) => {
    for (let i = hands.length - 1; i >= 0; i--) {
      if (hands[i].kind !== kind || (tableId && hands[i].tableId !== tableId)) continue;
      hands.splice(i, 1);
      if (!all) return;
    }
  };

  switch (stop.actionType) {
    case 'DROP_ORDER_WHEEL': return release('ORDER_TICKET', true);
    case 'DROP_DISH_BIN':
      if (hands.some(h => h.kind === 'DIRTY_DISHES')) return release('DIRTY_DISHES', true);
      release('COFFEE_CUP', true);
      release('SNACK_PLATE', true);
      return release('MENU', true);
    case 'PICK_UP_COFFEE': return take('COFFEE_CUP');
    case 'PICK_UP_MENU': return take('MENU');
    case 'PICK_UP_SNACK': return take('SNACK_PLATE');
    case 'DELIVER_MENU': return release('MENU');
    case 'PICK_UP_COOKED_DISH': {
      const slot = state.kitchen.passSlots[stop.slotIndex ?? -1];
      if (!slot?.tableId) return;
      release('ORDER_TICKET', true);
      const guests = state.parties.find(p => p.id === slot.partyId)?.members;
      const ready = guests?.filter(m => m.meal === 'ordered' && m.cookUntilSec === undefined).length ?? 1;
      for (let n = 0; n < ready; n += 3) take('COOKED_DISH', slot.tableId);
      return;
    }
    case 'INTERACT_TABLE': {
      const table = state.tables.find(t => t.id === stop.targetId);
      if (!table) return;
      const goal = collectionGoal(state, stop, hands);
      if (goal === 'DROP_DISH_BIN') return take('DIRTY_DISHES', table.id);
      const party = state.parties.find(p => p.id === table.occupiedByPartyId);
      if (!party || party.state === 'READY_FOR_CHECK') return;
      if (party.state === 'WAITING_FOR_FOOD' &&
          hands.some(h => h.kind === 'COOKED_DISH' && h.tableId === table.id)) {
        return release('COOKED_DISH', true, table.id);
      }
      if (goal === 'DROP_ORDER_WHEEL' && hands.length < state.waitress.maxHands) {
        return take('ORDER_TICKET', table.id);
      }
      if (party.snackRequested && !party.snackServed && hands.some(h => h.kind === 'SNACK_PLATE')) {
        return release('SNACK_PLATE');
      }
      release('COFFEE_CUP');
      if (party.state === 'READY_TO_ORDER' && needsCompanionTicket(party)) {
        take('ORDER_TICKET', table.id);
      }
    }
  }
}

function addToCollectionTrip(state: GameState, task: QueuedAction): boolean {
  if (task.actionType !== 'INTERACT_TABLE') return false;
  const dizzy = state.waitress;
  const stops = dizzy.currentTask ? [dizzy.currentTask, ...dizzy.queue] : dizzy.queue;
  const hands: PlannedItem[] = [...dizzy.hands];
  const drop = stops.findIndex(stop => {
    if (stop.actionType === 'DROP_DISH_BIN' || stop.actionType === 'DROP_ORDER_WHEEL') {
      const cargo = stop.actionType === 'DROP_DISH_BIN' ? 'DIRTY_DISHES' : 'ORDER_TICKET';
      if (collectionGoal(state, task, hands) === stop.actionType &&
          hands.some(h => h.kind === cargo) && hands.length < dizzy.maxHands) return true;
    }
    reserveStop(state, stop, hands);
    return false;
  });
  if (drop < 0) return false;
  if (hands.some(h => h.tableId === task.targetId)) return true;

  if (drop === 0 && dizzy.currentTask) {
    // Already en route. Keep the station and every later stop, and replan
    // the path to the station from the new booth when that leg begins.
    const destination = dizzy.currentTask;
    assignCurrentTaskWithPath(state, task);
    if (!dizzy.currentTask) {
      assignCurrentTaskWithPath(state, destination);
      return false;
    }
    dizzy.queue.unshift(destination);
  } else {
    dizzy.queue.splice(drop - (dizzy.currentTask ? 1 : 0), 0, task);
  }
  return true;
}

/**
 * Enqueues a task onto Dizzy's FIFO queue (or assigns immediately as currentTask if idle).
 * Enforces MAX_WAITRESS_ACTION_QUEUE (8) and emits ACTION_REJECTED('queue_full') on overflow.
 */
export function enqueueWaitressTask(state: GameState, task: QueuedAction): boolean {
  const waitress = state.waitress;
  if (waitress.escortId && !state.parties.some(p => p.id === waitress.escortId && p.state === 'WALKING_TO_TABLE')) {
    waitress.escortId = undefined;
  }
  if (!waitress.escortId && waitress.currentTask === null && waitress.queue.length === 0 && waitress.taskTimer <= 0) {
    if (rejectFullPickup(state, task)) return false;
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
  if (!waitress.currentTask) waitress.waypoints = [];
  if (!addToCollectionTrip(state, task)) waitress.queue.push(task);
  return true;
}

// ============================================================================
// Dizzy Task Execution Upon Arrival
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
    case 'INTERACT_TABLE':
    case 'TAKE_ORDER':
    case 'DELIVER_FOOD':
    case 'DELIVER_DRINK_OR_DESSERT':
    case 'PICK_UP_CHECK':
    case 'CLEAR_DISHES':
    case 'DELIVER_SOOTHING_COFFEE': {
      const table = state.tables.find(t => t.id === task.targetId);
      const dizzy = state.waitress;
      if (table) {
        dizzy.pos = { ...task.targetPos };
        dizzy.facing = dizzy.pos.y < table.pos.y ? 'down' : 'up';
      }
      interactWithTable(state, task.targetId, Boolean(task.doubleTapBus));
      break;
    }

    case 'DROP_ORDER_WHEEL':
      dropTicketsOnOrderWheel(state);
      break;

    case 'PICK_UP_COOKED_DISH':
      // The player can tap as soon as the bell rings, even if Dizzy beats Bram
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
      const mess = state.hazards.spills.find(spill => spill.id === task.targetId);
      if (!mess) break;
      state.waitress.moppingSpillId = task.targetId;
      state.waitress.animState = 'mop_spill';
      state.waitress.facing = 'down';
      state.waitress.taskTimer = mess.debris ? LITTER.scoopSec : WAITRESS_MOP_DURATION_SEC;
      state.waitress.vel = { x: 0, y: 0 };
      break;
    }

    case 'SHIELD_ROCKET':
      shieldRocketWarning(state, task.targetId, false, pruneWaitressQueueTarget);
      break;

    case 'STOKE_FIRE':
      stokeFire(state);
      state.waitress.facing = 'right';
      state.waitress.animState = 'serve';
      state.waitress.taskTimer = Math.max(state.waitress.taskTimer, .4);
      break;
  }
}

// ============================================================================
// Dizzy Per-Substep Movement & Execution Loop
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
      const item = state.hazards.spills.find(s => s.id === id);
      if (item?.debris) {
        const bot = state.stations.helper;
        const nearby = state.hazards.spills.filter(s => s.debris && s.id !== id &&
          !(bot?.state === 'working' && bot.targetHazardId === s.id) &&
          Math.hypot(s.pos.x - item.pos.x, s.pos.y - item.pos.y) <= LITTER.scoopRadius);
        for (const other of nearby) cleanSpill(state, other.id, false, pruneWaitressQueueTarget);
      }
      cleanSpill(state, id, false, pruneWaitressQueueTarget);
      waitress.animState = 'idle';
    }
    // Just finished in-place task — transition cleanly
    if (!waitress.currentTask && !waitress.queue.length) {
      waitress.animState = 'idle';
    }
  }

  // Finish guiding the group before starting a later tap.
  if (!waitress.currentTask && waitress.escortId && stepEscort(state, dt)) return;

  // 3. Pop next queued task when idle
  if (waitress.currentTask === null) {
    while (waitress.queue.length > 0) {
      const nextTask = waitress.queue.shift()!;
      if (!isTaskValid(state, nextTask, true) || rejectFullPickup(state, nextTask)) {
        continue;
      }
      if (nextTask.readyMealPartyId && !waitress.hands.length) {
        const ready = state.kitchen.passSlots.find(slot => slot.dishId &&
          slot.partyId === nextTask.readyMealPartyId && slot.tableId === nextTask.targetId);
        if (!ready) continue;
        // Reuse the queue space just freed. Never fetch a second portion
        // for the same tap if a pickup fails or is canceled.
        delete nextTask.readyMealPartyId;
        waitress.queue.unshift(nextTask);
        assignCurrentTaskWithPath(state, makePlatePickup(state, ready.slotIndex));
        break;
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
    if (waitress.waypoints.length) {
      advanceAlongPath(state, dt, 0);
      if (waitress.waypoints.length) return;
    }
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

  // 5. A shift saved by an older build may still point at a seat or corner.
  // Re-route before checking arrival, even if Dizzy is already standing there.
  const targetId = taskTableId(state, waitress.currentTask);
  const table = state.tables.find(t => t.id === targetId);
  if (table && waitress.currentTask.targetPos.x !== table.pos.x) {
    assignCurrentTaskWithPath(state, waitress.currentTask);
    if (!waitress.currentTask) return;
  }
  const arrivalRadius = table ? .15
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
  advanceAlongPath(state, dt, arrivalRadius);
}

function advanceAlongPath(state: GameState, dt: number, arrivalRadius: number): void {
  const waitress = state.waitress;
  const speed = waitress.speed * floorSpeed(state);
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
