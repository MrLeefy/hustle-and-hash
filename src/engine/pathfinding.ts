// Pip Obstacle-Avoiding Visibility-Graph + A* Pathfinding, Fast Pip Vaulting, Inventory, 8-Action Queue & Task Execution.

import type {
  BoostId,
  CarryItem,
  FacingDir,
  WaitressState,
  GameState,
  HatId,
  QueuedAction,
  Rect,
  TableState,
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
  HATS,
  MAX_WAITRESS_ACTION_QUEUE,
  STATION_HITBOX_SIZES,
  VENUE_LAYOUTS,
  getUpgradeTierEffect,
} from '../data';
import { TIMER_EPS } from './rng';
import {
  cleanSpill,
  isStationDisabled,
  shieldRocketWarning,
  tryAutoCleanSpillAtWaitress,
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

export interface ObstacleRect {
  readonly id: string;
  readonly kind: 'table' | 'podium';
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/** Verified against all 3 venue layouts & 50px queue-to-podium corridor (never >= 28!). */
export const OBSTACLE_MARGIN_PX = 16;
export const CORNER_EPSILON_PX = 2;
export const VAULT_BOX_PAD_PX = 10;

function clamp(val: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, val));
}

function clampToRect(pt: Vec2, rect: Rect): Vec2 {
  return {
    x: clamp(pt.x, rect.x, rect.x + rect.width),
    y: clamp(pt.y, rect.y, rect.y + rect.height),
  };
}

function pointInsideRectStrict(pt: Vec2, rect: ObstacleRect, eps = 1e-4): boolean {
  return (
    pt.x > rect.x1 + eps &&
    pt.x < rect.x2 - eps &&
    pt.y > rect.y1 + eps &&
    pt.y < rect.y2 - eps
  );
}

function pointInsideWalkable(pt: Vec2, bounds: Rect): boolean {
  return (
    pt.x >= bounds.x - 1e-6 &&
    pt.x <= bounds.x + bounds.width + 1e-6 &&
    pt.y >= bounds.y - 1e-6 &&
    pt.y <= bounds.y + bounds.height + 1e-6
  );
}

/**
 * Liang-Barsky segment vs AABB interior intersection test.
 * Returns true if segment (a -> b) strictly enters the interior of obstacle rect.
 */
function segmentIntersectsRect(a: Vec2, b: Vec2, rect: ObstacleRect): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let tMin = 0;
  let tMax = 1;

  const p = [-dx, dx, -dy, dy];
  const q = [a.x - rect.x1, rect.x2 - a.x, a.y - rect.y1, rect.y2 - a.y];

  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]) < 1e-9) {
      if (q[i] <= 1e-6) {
        return false;
      }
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

  return tMin < tMax - 1e-6 && tMax > 1e-6 && tMin < 1 - 1e-6;
}

export function hasLineOfSight(
  a: Vec2,
  b: Vec2,
  obstacles: readonly ObstacleRect[],
): boolean {
  for (const obs of obstacles) {
    if (segmentIntersectsRect(a, b, obs)) {
      return false;
    }
  }
  return true;
}

function escapeFromObstacles(
  pt: Vec2,
  bounds: Rect,
  obstacles: readonly ObstacleRect[],
): Vec2 {
  let curr = clampToRect(pt, bounds);
  for (let iter = 0; iter < 4; iter++) {
    const inside = obstacles.find((obs) => pointInsideRectStrict(curr, obs));
    if (!inside) break;

    const candidates: Vec2[] = [
      clampToRect({ x: inside.x1 - CORNER_EPSILON_PX, y: curr.y }, bounds),
      clampToRect({ x: inside.x2 + CORNER_EPSILON_PX, y: curr.y }, bounds),
      clampToRect({ x: curr.x, y: inside.y1 - CORNER_EPSILON_PX }, bounds),
      clampToRect({ x: curr.x, y: inside.y2 + CORNER_EPSILON_PX }, bounds),
    ];

    let best = candidates[0];
    let bestDist = Infinity;
    for (const c of candidates) {
      const blocked = obstacles.some((obs) => pointInsideRectStrict(c, obs));
      const d = Math.hypot(c.x - curr.x, c.y - curr.y) + (blocked ? 10000 : 0);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    curr = best;
  }
  return curr;
}

/**
 * Builds inflated AABB interior obstacles (all active tables + Host Podium) for Pip pathfinding.
 */
export function buildVenueObstacles(state: GameState): ObstacleRect[] {
  const obstacles: ObstacleRect[] = [];
  for (const table of state.tables) {
    const halfW = table.size.width / 2 + OBSTACLE_MARGIN_PX;
    const halfH = table.size.height / 2 + OBSTACLE_MARGIN_PX;
    obstacles.push({
      id: table.id,
      kind: 'table',
      x1: table.pos.x - halfW,
      y1: table.pos.y - halfH,
      x2: table.pos.x + halfW,
      y2: table.pos.y + halfH,
    });
  }

  const podiumPos = state.stations.podium.pos;
  const podiumHalfW = STATION_HITBOX_SIZES.podium.width / 2 + OBSTACLE_MARGIN_PX;
  const podiumHalfH = STATION_HITBOX_SIZES.podium.height / 2 + OBSTACLE_MARGIN_PX;
  obstacles.push({
    id: 'podium',
    kind: 'podium',
    x1: podiumPos.x - podiumHalfW,
    y1: podiumPos.y - podiumHalfH,
    x2: podiumPos.x + podiumHalfW,
    y2: podiumPos.y + podiumHalfH,
  });

  return obstacles;
}

/**
 * Exact Visibility-Graph + Deterministic A* pathfinder inside walkableBounds.
 * When canVaultTables === true (Fast Pip boost), ignores table obstacles for straight-line table vaulting.
 */
export function computePath(
  from: Vec2,
  to: Vec2,
  walkableBounds: Rect,
  obstacles: readonly ObstacleRect[],
  canVaultTables: boolean,
): Vec2[] {
  const activeObstacles = canVaultTables
    ? obstacles.filter((o) => o.kind !== 'table')
    : obstacles;

  const start = clampToRect(from, walkableBounds);
  const goal = clampToRect(to, walkableBounds);
  const safeStart = escapeFromObstacles(start, walkableBounds, activeObstacles);
  const safeGoal = escapeFromObstacles(goal, walkableBounds, activeObstacles);

  const prefix: Vec2[] =
    Math.hypot(safeStart.x - start.x, safeStart.y - start.y) > 0.5 ? [safeStart] : [];

  if (Math.hypot(safeGoal.x - safeStart.x, safeGoal.y - safeStart.y) < 0.5) {
    return prefix.length > 0 ? prefix : [{ x: safeGoal.x, y: safeGoal.y }];
  }

  if (hasLineOfSight(safeStart, safeGoal, activeObstacles)) {
    return [...prefix, safeGoal];
  }

  // Construct visibility nodes: [0 = safeStart, 1 = safeGoal, ...obstacle corners]
  const nodes: Vec2[] = [safeStart, safeGoal];
  for (const obs of activeObstacles) {
    const corners: Vec2[] = [
      { x: obs.x1 - CORNER_EPSILON_PX, y: obs.y1 - CORNER_EPSILON_PX },
      { x: obs.x2 + CORNER_EPSILON_PX, y: obs.y1 - CORNER_EPSILON_PX },
      { x: obs.x1 - CORNER_EPSILON_PX, y: obs.y2 + CORNER_EPSILON_PX },
      { x: obs.x2 + CORNER_EPSILON_PX, y: obs.y2 + CORNER_EPSILON_PX },
    ];
    for (const c of corners) {
      if (!pointInsideWalkable(c, walkableBounds)) continue;
      if (activeObstacles.some((other) => pointInsideRectStrict(c, other))) continue;
      nodes.push(c);
    }
  }

  const n = nodes.length;
  const gScore = new Float64Array(n).fill(Infinity);
  const fScore = new Float64Array(n).fill(Infinity);
  const cameFrom = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const inOpen = new Uint8Array(n);

  gScore[0] = 0;
  fScore[0] = Math.hypot(safeGoal.x - safeStart.x, safeGoal.y - safeStart.y);
  inOpen[0] = 1;

  for (let step = 0; step < n; step++) {
    // Pick lowest fScore in open set (deterministic tie-break by smallest index)
    let current = -1;
    let bestF = Infinity;
    for (let i = 0; i < n; i++) {
      if (inOpen[i] === 1 && !closed[i] && fScore[i] < bestF - 1e-9) {
        bestF = fScore[i];
        current = i;
      }
    }
    if (current < 0) break;

    if (current === 1) {
      // Reconstruct path excluding start (index 0)
      const reversed: Vec2[] = [];
      let cursor = 1;
      while (cursor !== 0 && cursor >= 0) {
        reversed.push({ x: nodes[cursor].x, y: nodes[cursor].y });
        cursor = cameFrom[cursor];
      }
      reversed.reverse();
      return [...prefix, ...reversed];
    }

    inOpen[current] = 0;
    closed[current] = 1;

    for (let neighbor = 0; neighbor < n; neighbor++) {
      if (closed[neighbor] || neighbor === current) continue;
      if (!hasLineOfSight(nodes[current], nodes[neighbor], activeObstacles)) continue;

      const edgeDist = Math.hypot(
        nodes[neighbor].x - nodes[current].x,
        nodes[neighbor].y - nodes[current].y,
      );
      const tentativeG = gScore[current] + edgeDist;
      if (tentativeG < gScore[neighbor] - 1e-9) {
        cameFrom[neighbor] = current;
        gScore[neighbor] = tentativeG;
        fScore[neighbor] =
          tentativeG +
          Math.hypot(safeGoal.x - nodes[neighbor].x, safeGoal.y - nodes[neighbor].y);
        inOpen[neighbor] = 1;
      }
    }
  }

  // Fallback for synthetic unreachable test coordinates
  return [...prefix, safeGoal];
}

// ============================================================================
// Pip Speed, Initialization & Inventory Helpers
// ============================================================================

export function computeWaitressSpeed(
  upgrades: VenueUpgrades,
  activeBoosts: readonly BoostId[],
  equippedHat: HatId,
): number {
  const shoeEffect = getUpgradeTierEffect('waitress_shoes', upgrades.waitress_shoes);
  const baseSpeed = shoeEffect.statDelta.waitressSpeed ?? BASE_WAITRESS_SPEED;
  const hatPct = HATS[equippedHat]?.perk.speedBonusPct ?? 0;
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
): WaitressState {
  const maxHands: 2 | 4 = activeBoosts.includes('carry_four')
    ? CARRY_FOUR_HANDS
    : DEFAULT_WAITRESS_HANDS;
  return {
    pos: { x: startPos.x, y: startPos.y },
    vel: { x: 0, y: 0 },
    facing: 'down',
    speed: computeWaitressSpeed(upgrades, activeBoosts, equippedHat),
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

function findTableContainingPoint(
  pos: Vec2,
  tables: readonly TableState[],
  padPx: number = VAULT_BOX_PAD_PX,
): TableState | undefined {
  return tables.find((t) => {
    const halfW = t.size.width / 2 + padPx;
    const halfH = t.size.height / 2 + padPx;
    return (
      pos.x >= t.pos.x - halfW &&
      pos.x <= t.pos.x + halfW &&
      pos.y >= t.pos.y - halfH &&
      pos.y <= t.pos.y + halfH
    );
  });
}

/**
 * Computes a guaranteed walkable landing point outside every table & podium obstacle.
 * If Pip is moving across a booth, projects forward past the booth's exit edge; otherwise
 * escapes to the nearest clear floor edge inside WALKABLE_FLOOR_BOUNDS.
 */
function computeVaultLandingPoint(state: GameState): Vec2 {
  const layout = VENUE_LAYOUTS[state.venueId];
  const bounds = layout.walkableBounds;
  const obstacles = buildVenueObstacles(state);
  const waitress = state.waitress;

  const velMag = Math.hypot(waitress.vel.x, waitress.vel.y);
  const table = findTableContainingPoint(waitress.pos, state.tables, OBSTACLE_MARGIN_PX);
  if (velMag > 1e-3 && table) {
    const dirX = waitress.vel.x / velMag;
    const dirY = waitress.vel.y / velMag;
    const pad = OBSTACLE_MARGIN_PX + CORNER_EPSILON_PX;
    const minX = table.pos.x - table.size.width / 2 - pad;
    const maxX = table.pos.x + table.size.width / 2 + pad;
    const minY = table.pos.y - table.size.height / 2 - pad;
    const maxY = table.pos.y + table.size.height / 2 + pad;

    let tExit = Infinity;
    if (Math.abs(dirX) > 1e-6) {
      const tx = dirX > 0 ? (maxX - waitress.pos.x) / dirX : (minX - waitress.pos.x) / dirX;
      if (tx > 0) tExit = Math.min(tExit, tx);
    }
    if (Math.abs(dirY) > 1e-6) {
      const ty = dirY > 0 ? (maxY - waitress.pos.y) / dirY : (minY - waitress.pos.y) / dirY;
      if (ty > 0) tExit = Math.min(tExit, ty);
    }

    if (Number.isFinite(tExit) && tExit > 0) {
      const candidate = clampToRect(
        { x: waitress.pos.x + dirX * tExit, y: waitress.pos.y + dirY * tExit },
        bounds,
      );
      const blocked =
        obstacles.some((obs) => pointInsideRectStrict(candidate, obs)) ||
        findTableContainingPoint(candidate, state.tables, VAULT_BOX_PAD_PX) !== undefined;
      if (!blocked) {
        return candidate;
      }
    }
  }

  return escapeFromObstacles(waitress.pos, bounds, obstacles);
}

export function clearCurrentTaskSafely(state: GameState): void {
  const waitress = state.waitress;
  waitress.currentTask = null;
  if (waitress.isVaulting || findTableContainingPoint(waitress.pos, state.tables, VAULT_BOX_PAD_PX)) {
    waitress.waypoints = [computeVaultLandingPoint(state)];
  } else {
    waitress.waypoints = [];
  }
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
  const canVault = state.activeBoosts.includes('fast_waitress');
  state.waitress.currentTask = task;
  state.waitress.waypoints = computePath(
    state.waitress.pos,
    task.targetPos,
    layout.walkableBounds,
    obstacles,
    canVault,
  );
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
// Fast Pip Straight-Line Table Vault Progress Computation
// ============================================================================

function computeVaultProgressAlongRay(
  pos: Vec2,
  dir: Vec2,
  table: TableState,
): number {
  const minX = table.pos.x - table.size.width / 2 - VAULT_BOX_PAD_PX;
  const maxX = table.pos.x + table.size.width / 2 + VAULT_BOX_PAD_PX;
  const minY = table.pos.y - table.size.height / 2 - VAULT_BOX_PAD_PX;
  const maxY = table.pos.y + table.size.height / 2 + VAULT_BOX_PAD_PX;

  let tEnter = -Infinity;
  let tExit = Infinity;

  if (Math.abs(dir.x) > 1e-6) {
    const tx1 = (minX - pos.x) / dir.x;
    const tx2 = (maxX - pos.x) / dir.x;
    tEnter = Math.max(tEnter, Math.min(tx1, tx2));
    tExit = Math.min(tExit, Math.max(tx1, tx2));
  }
  if (Math.abs(dir.y) > 1e-6) {
    const ty1 = (minY - pos.y) / dir.y;
    const ty2 = (maxY - pos.y) / dir.y;
    tEnter = Math.max(tEnter, Math.min(ty1, ty2));
    tExit = Math.min(tExit, Math.max(ty1, ty2));
  }

  const dIn = Math.max(0, -tEnter);
  const dOut = Math.max(0, tExit);
  const total = dIn + dOut;
  if (!Number.isFinite(total) || total < 1) {
    return 0.5;
  }
  return clamp(dIn / total, 0, 1);
}

function updateFastWaitressVaultState(state: GameState, dir: Vec2): void {
  const waitress = state.waitress;
  const canVault = state.activeBoosts.includes('fast_waitress');
  if (!canVault) {
    waitress.isVaulting = false;
    waitress.vaultProgress = 0;
    waitress.animState = waitress.shoeTier >= 3 ? 'skate_dash' : 'walk';
    return;
  }

  const vaultedTable = findTableContainingPoint(waitress.pos, state.tables, VAULT_BOX_PAD_PX);

  if (vaultedTable) {
    waitress.isVaulting = true;
    waitress.vaultProgress = computeVaultProgressAlongRay(waitress.pos, dir, vaultedTable);
    waitress.animState = 'vault';
  } else {
    waitress.isVaulting = false;
    waitress.vaultProgress = 0;
    waitress.animState = 'skate_dash';
  }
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
      activateJukebox(state, (s, party, delta) =>
        applyPartyHeartDelta(s, party, delta, { pruneWaitressQueueTarget }),
      );
      break;

    case 'DROP_DISH_BIN':
      dumpAtDishBin(state);
      break;

    case 'DELIVER_MENU':
      deliverMenuToWaitingParty(state, task.targetId);
      break;

    case 'CLEAN_SPILL': {
      const cleaned = cleanSpill(state, task.targetId, false, pruneWaitressQueueTarget);
      if (cleaned) {
        state.waitress.animState = 'mop_spill';
        state.waitress.taskTimer = WAITRESS_MOP_DURATION_SEC;
        state.waitress.vel = { x: 0, y: 0 };
      }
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

  // 2. Active in-place interaction timer (scribble, mop_spill, Gus chat, shield, dump)
  if (waitress.taskTimer > 0) {
    const nextTimer = waitress.taskTimer - dt;
    waitress.taskTimer = nextTimer <= TIMER_EPS ? 0 : nextTimer;
    waitress.vel = { x: 0, y: 0 };
    if (waitress.taskTimer > 0) {
      return;
    }
    // Just finished in-place task — transition cleanly
    if (
      waitress.currentTask === null &&
      waitress.queue.length === 0 &&
      !waitress.isVaulting &&
      !findTableContainingPoint(waitress.pos, state.tables, VAULT_BOX_PAD_PX)
    ) {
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
    const onTable = findTableContainingPoint(waitress.pos, state.tables, VAULT_BOX_PAD_PX);
    if (waitress.isVaulting || onTable !== undefined) {
      if (waitress.waypoints.length === 0) {
        waitress.waypoints = [computeVaultLandingPoint(state)];
      }
      let budget = waitress.speed * dt;
      while (budget > 1e-6 && waitress.waypoints.length > 0) {
        const wp = waitress.waypoints[0];
        const dx = wp.x - waitress.pos.x;
        const dy = wp.y - waitress.pos.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 1e-6) {
          waitress.waypoints.shift();
          continue;
        }
        const dir: Vec2 = { x: dx / dist, y: dy / dist };
        waitress.facing = computeFacingDir(dx, dy, waitress.facing);
        if (dist <= budget) {
          waitress.pos.x = wp.x;
          waitress.pos.y = wp.y;
          budget -= dist;
          waitress.waypoints.shift();
        } else {
          waitress.pos.x += dir.x * budget;
          waitress.pos.y += dir.y * budget;
          budget = 0;
        }
        waitress.vel = { x: dir.x * waitress.speed, y: dir.y * waitress.speed };
        updateFastWaitressVaultState(state, dir);
      }
      if (
        (waitress.waypoints.length === 0 || !waitress.isVaulting) &&
        !findTableContainingPoint(waitress.pos, state.tables, VAULT_BOX_PAD_PX)
      ) {
        waitress.waypoints = [];
        waitress.vel = { x: 0, y: 0 };
        waitress.isVaulting = false;
        waitress.vaultProgress = 0;
        waitress.animState = 'idle';
      }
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
      }
    }
  }

  // 5. Check immediate arrival before stepping
  const arrivalRadius = waitress.currentTask.actionType === 'WALK_TO' ? .15 : WAITRESS_INTERACT_RADIUS;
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

  let budget = waitress.speed * dt;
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

    waitress.vel = { x: lastDir.x * waitress.speed, y: lastDir.y * waitress.speed };
    updateFastWaitressVaultState(state, lastDir);

    // 7. Auto-Spill Clean on Contact during walk movement (Harmonized Decision #1!)
    // Preserves Pip's currentTask (unless CLEAN_SPILL for this exact spill), waypoints, queue, and actionChain!
    if (!waitress.isVaulting && waitress.taskTimer <= 0) {
      const cleanedSpill = tryAutoCleanSpillAtWaitress(state, pruneWaitressQueueTarget);
      if (cleanedSpill) {
        return;
      }
    }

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
