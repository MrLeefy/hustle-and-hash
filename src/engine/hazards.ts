// Dynamic Venue Hazards, VIP Attacks, Station Bombs & Auto-Helpers (Moppo / Swabbo / Divert-O).

import type {
  BombableStationId,
  CustomerArchetypeId,
  CustomerParty,
  GameState,
  HazardState,
  HelperBotState,
  PaparazziHazard,
  QueuedAction,
  RocketWarningHazard,
  SpillHazard,
  TableState,
  VenueId,
  VenueUpgrades,
  VipBossAttackHazard,
  VipBossAttackKind,
} from '../types';
import {
  BOSS_ATTACK_FLIGHT_DURATION_SEC,
  BOSS_BROKEN_HEART_PENALTY,
  BOSS_STATION_BOMB_COOLDOWNS,
  CUSTOMER_ARCHETYPES,
  ENDLESS_LEVELS,
  HAZARD_INTERRUPT_BONUS_POINTS,
  getUpgradeTierEffect,
  HELPER_MOVE_SPEED,
  HUD_SAFE_TOP_Y,
  PAPARAZZI_APPROACH_DURATION_SEC,
  PAPARAZZI_HEART_PENALTY,
  PAPARAZZI_SPAWN_INTERVAL_SEC,
  PAPARAZZI_TAPS_TO_SHOO,
  ROCKET_SHIELD_DURATION_SEC,
  OPENING_HAZARD_EXTRA_SEC,
  OPENING_SHIFTS_EASED,
  ROCKET_WARNING_DURATION_SEC,
  SPILL_HITBOX_RADIUS,
  SPILL_STINK_DELAY_SEC,
  SPILL_STINK_DRAIN_PER_SEC,
  SPILL_STINK_RADIUS_PX,
  BARON_CRUMB_WRECK_DURATION_SEC,
  VENUES,
  VENUE_LAYOUTS,
  WORLD_HEIGHT,
  getLevelById,
} from '../data';
import { extremeSpillRate } from './patience';
import { stepSaloonWind } from './saloon';
import { TIMER_EPS, allocateId, nextFloat, pickOne } from './rng';
import {
  awardHazardBonus,
  recordRocketShieldedForObjective,
  recordSpillCleanedForObjective,
} from './scoring';

export interface HazardStepHooks {
  /** Shared heart adjuster from customers.ts; returns true if the party walked out. */
  applyPartyHeartDelta: (
    state: GameState,
    party: CustomerParty,
    delta: number,
    options?: { suppressBossAttack?: boolean },
  ) => boolean;
  /** Shared kitchen/hand cleanup when a table's active order is cancelled (walkout or unshielded rocket hit). */
  cancelTableFoodInFlight: (state: GameState, tableId: string) => void;
  /** Shared Dizzy queue pruner removing queued tasks matching a predicate. */
  pruneWaitressQueueTarget: (state: GameState, predicate: (task: QueuedAction) => boolean) => void;
}

const MAX_CONCURRENT_SPILLS = 3;
const MAX_PAPARAZZI_PER_VIP = 2;
const MAX_CONCURRENT_BOSS_ATTACKS = 3;
const HELPER_ARRIVE_RADIUS_PX = 8;
const DIVERT_O_DEFLECTOR_RADIUS_PX = 56;
const PAPARAZZI_APPROACH_SPEED_PX = 36;
const PAPARAZZI_KNOCKBACK_PX = 22;
const ROCKET_SHOCK_HEART_PENALTY = 0.5;
const ROCKET_RETRY_DELAY_SEC = 3.0;

const BOMBABLE_STATIONS: readonly BombableStationId[] = [
  'coffee',
  'podium',
  'jukebox',
  'snack',
] as const;

/** FSM-safe transform pool (never coffeeOnly Fizz or blue-hearts Mopsy). */
const TRANSFORM_ARCHETYPE_POOL: readonly CustomerArchetypeId[] = [
  'tilly',
  'dahlia',
  'jinx',
] as const;

function clamp(val: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, val));
}

function isActivelySeated(party: CustomerParty): boolean {
  return (
    party.state === 'READING_MENU' ||
    party.state === 'READY_TO_ORDER' ||
    party.state === 'WAITING_FOR_FOOD' ||
    party.state === 'EATING' ||
    party.state === 'READY_FOR_CHECK'
  );
}

function isBossAttackTargetTrackable(
  attack: VipBossAttackHazard,
  target: CustomerParty | undefined,
): boolean {
  if (!target) {
    return false;
  }
  if (
    target.state === 'PAID_LEAVING' ||
    target.state === 'WALKOUT_ANGRY' ||
    target.state === 'WALKOUT_JINX' ||
    target.state === 'JINX_ESCAPING'
  ) {
    return false;
  }
  if (attack.kind === 'character_transform' && target.isVip) {
    return false;
  }
  return true;
}

// ============================================================================
// Initialization Helpers
// ============================================================================

export function createInitialHazards(params: {
  venueId: VenueId;
  isPowerOutageShift: boolean;
}): HazardState {
  return {
    spills: [],
    rocketWarnings: [],
    paparazzi: [],
    bossAttacks: [],
    powerOutageActive: params.isPowerOutageShift,
    disabledStations: {},
  };
}

/** Pickup time is predictable. Paper and bottles are quickest, wet jobs take longest. */
export function helperCleanSeconds(tier: number, spill: SpillHazard): number {
  const { minSec, maxSec } = getUpgradeTierEffect('venue_helper', Math.max(1, tier)).statDelta;
  if (spill.debris === 'fish' || !spill.kind || spill.kind === 'drink') return maxSec;
  if (spill.debris === 'seaweed' || spill.debris === 'tumbleweed' || spill.kind === 'food') return (minSec + maxSec) / 2;
  return minSec;
}

export function createInitialHelperBot(
  venueId: VenueId,
  upgrades: VenueUpgrades,
): HelperBotState | null {
  if ((upgrades.venue_helper ?? 0) < 1) {
    return null;
  }
  const kind = VENUES[venueId].helperKind;
  const dockPos = VENUE_LAYOUTS[venueId].stations.helperDockPos;
  return {
    kind,
    owned: true,
    dockPos: { x: dockPos.x, y: dockPos.y },
    pos: { x: dockPos.x, y: dockPos.y },
    state: 'docked',
    targetHazardId: null,
    workTimer: 0,
    workDuration: kind === 'divert_o' ? ROCKET_SHIELD_DURATION_SEC :
      getUpgradeTierEffect('venue_helper', upgrades.venue_helper).statDelta.minSec,
    speed: HELPER_MOVE_SPEED,
  };
}

export function getInitialHazardTimers(params: {
  enableSpills: boolean;
  spillIntervalSec: number;
  enableRocketBlasts: boolean;
  rocketIntervalSec: number;
}): { nextSpillAtSec: number; nextRocketAtSec: number } {
  return {
    nextSpillAtSec: params.enableSpills && params.spillIntervalSec > 0 ? params.spillIntervalSec : 0,
    nextRocketAtSec:
      params.enableRocketBlasts && params.rocketIntervalSec > 0 ? params.rocketIntervalSec : 0,
  };
}

// ============================================================================
// Station Bomb Queries & Tick-Down
// ============================================================================

export function getStationCycleDuration(state: GameState, stationId: BombableStationId): number {
  switch (stationId) {
    case 'coffee':
      return state.stations.coffee.brewDuration;
    case 'podium':
      return state.stations.podium.restockDuration;
    case 'jukebox':
      return state.stations.jukebox.cooldownDuration;
    case 'snack':
      return state.stations.snack.restockDuration;
  }
}

export function isStationDisabled(state: GameState, stationId: BombableStationId): boolean {
  return state.stations[stationId].disabledTimer > TIMER_EPS;
}

export function applyStationBomb(state: GameState, stationId: BombableStationId): void {
  const station = state.stations[stationId];
  const cycleSec = Math.max(0.5, getStationCycleDuration(state, stationId));
  const lockSec = cycleSec * BOSS_STATION_BOMB_COOLDOWNS;
  station.disabledCooldowns = BOSS_STATION_BOMB_COOLDOWNS;
  station.disabledTimer = lockSec;
  state.hazards.disabledStations[stationId] = lockSec;
}

export function stepDisabledStations(state: GameState, dt: number): void {
  for (const stationId of BOMBABLE_STATIONS) {
    const station = state.stations[stationId];
    if (station.disabledTimer > 0) {
      const nextDisabled = station.disabledTimer - dt;
      station.disabledTimer = nextDisabled <= TIMER_EPS ? 0 : nextDisabled;
      const cycleSec = Math.max(0.1, getStationCycleDuration(state, stationId));
      station.disabledCooldowns =
        station.disabledTimer > 0 ? Math.ceil(station.disabledTimer / cycleSec) : 0;
      if (station.disabledTimer > 0) {
        state.hazards.disabledStations[stationId] = station.disabledTimer;
      } else {
        delete state.hazards.disabledStations[stationId];
      }
    } else if (state.hazards.disabledStations[stationId] !== undefined) {
      delete state.hazards.disabledStations[stationId];
    }
  }
}

// ============================================================================
// Subsystem A: SlippyDishes Spills + Dizzy Auto-Clean + Moppo / Swabbo
// ============================================================================

// Explicit hazard injection (e.g. a scripted accident). Normal service uses
// spillFromGuest so a timer can never spill a drink in an empty room.
export function spawnSpillAtAnchor(
  state: GameState,
  preferredTableId?: string | null,
): SpillHazard | null {
  const available = state.tables.filter(t => !state.hazards.spills.some(s => s.nearTableId === t.id));
  if (!available.length) return null;
  const pick = pickOne(state.rngState, available);
  state.rngState = pick.nextState;
  return spawnSpillNearTable(state, available.find(t => t.id === preferredTableId) ?? pick.value);
}

function spillFromGuest(state: GameState) {
  const seated = state.parties.filter(p => isActivelySeated(p) && p.assignedTableId &&
    !state.hazards.spills.some(s => s.nearTableId === p.assignedTableId));
  if (!seated.length) return null;
  // Prefer a booth with something to drop. Use one scheduled accident, even
  // in Extreme where several people can be eating different meals.
  const dining = seated.filter(p => p.orderedCoffeeOnTable || p.state === 'EATING');
  const pick = pickOne(state.rngState, dining.length ? dining : seated);
  state.rngState = pick.nextState;
  const table = state.tables.find(t => t.id === pick.value.assignedTableId && t.occupiedByPartyId === pick.value.id);
  return table ? spawnSpillNearTable(state, table) : null;
}

function droppedItem(party?: CustomerParty): Pick<SpillHazard, 'kind' | 'dishId'> {
  // In Extreme the lead can be drinking while the companions wait for food.
  // A ticket, a cup in Dizzy's hands or a courtesy coffee isn't a drink order.
  // The last bite stage shows empty cups and plates.
  const eating = party?.state === 'EATING' && party.eatProgress < .75;
  if (party?.orderedCoffeeOnTable && (eating || party.state === 'WAITING_FOR_FOOD')) {
    return { kind: 'drink', dishId: 'diner_coffee' };
  }
  if (eating) {
    const dishId = party.members
      ? party.members.find(m => m.meal === 'served' && m.dishId && m.dishId !== 'diner_coffee')?.dishId
      : party.orderedDishId;
    if (dishId && dishId !== 'diner_coffee') return { kind: 'food', dishId };
  }
  return { kind: 'trash' };
}

export function spawnSpillNearTable(state: GameState, table: TableState): SpillHazard | null {
  // Land just outside the occupied booth, never on a service point, in
  // the queue, or at an unrelated table across the restaurant.
  const side = table.pos.x < 640 ? 1 : -1;
  const chosenPos = [side, -side].map(dir => ({
    x: table.pos.x + dir * (table.size.width / 2 + 43),
    y: table.pos.y + 23,
  })).find(pos => !state.hazards.spills.some(
    other => Math.hypot(pos.x - other.pos.x, pos.y - other.pos.y) < SPILL_HITBOX_RADIUS * 2));
  if (!chosenPos) return null;
  const party = state.parties.find(p => p.id === table.occupiedByPartyId);
  const spill: SpillHazard = {
    id: allocateId(state, 'spill'),
    ...droppedItem(party),
    pos: chosenPos,
    radius: SPILL_HITBOX_RADIUS,
    ageSec: 0,
    isStinking: false,
    nearTableId: table.id,
    claimedByHelper: false,
  };

  if (party && spill.kind === 'drink') party.orderedCoffeeOnTable = false;
  state.hazards.spills.push(spill);
  state.pendingEvents.push({
    type: 'SPILL_SPAWNED',
    kind: spill.kind,
    spillId: spill.id,
    pos: { x: spill.pos.x, y: spill.pos.y },
  });

  return spill;
}

function retargetSpillHelper(state: GameState, helper: HelperBotState): void {
  // Each venue has one helper. When it needs a job, no existing claim is
  // live. Rebuild the flags from the oldest remaining spill so an orphaned
  // claim can never leave the cleaner sitting at the dock.
  const available = state.hazards.spills.filter(s => s.id !== state.waitress.moppingSpillId);
  const unassigned = available.filter(s => state.waitress.currentTask?.targetId !== s.id &&
    !state.waitress.queue.some(t => t.targetId === s.id));
  const nextSpill = unassigned.find(s => !s.debris) ?? unassigned[0] ?? available[0];
  for (const spill of state.hazards.spills) spill.claimedByHelper = spill === nextSpill;
  if (nextSpill) {
    helper.targetHazardId = nextSpill.id;
    helper.workTimer = 0;
    helper.state = 'moving_to_target';
  } else {
    helper.targetHazardId = null;
    helper.workTimer = 0;
    helper.state =
      Math.hypot(helper.pos.x - helper.dockPos.x, helper.pos.y - helper.dockPos.y) <=
      HELPER_ARRIVE_RADIUS_PX
        ? 'docked'
        : 'returning';
  }
}

/**
 * Atomically removes a spill, awards points, increments clean_spills objective,
 * emits SPILL_CLEANED, prunes queued CLEAN_SPILL tasks, and reconciles Moppo/Swabbo races.
 */
export function cleanSpill(
  state: GameState,
  spillId: string,
  byHelper: boolean,
  pruneWaitressQueueTarget?: HazardStepHooks['pruneWaitressQueueTarget'],
): boolean {
  const idx = state.hazards.spills.findIndex((s) => s.id === spillId);
  if (idx < 0) {
    return false;
  }
  const [spill] = state.hazards.spills.splice(idx, 1);

  // One wave or gust is worth less than cleaning a guest spill.
  const points = awardHazardBonus(state, spill.debris ? 5 : HAZARD_INTERRUPT_BONUS_POINTS);
  recordSpillCleanedForObjective(state);

  state.pendingEvents.push({
    type: 'SPILL_CLEANED',
    spillId: spill.id,
    pos: { x: spill.pos.x, y: spill.pos.y },
    byHelper,
    points,
  });

  if (pruneWaitressQueueTarget) {
    pruneWaitressQueueTarget(
      state,
      (task) => task.actionType === 'CLEAN_SPILL' && task.targetId === spill.id,
    );
  }

  // Immediate helper race reconciliation if Dizzy beat Moppo/Swabbo to the spill
  for (const party of state.parties) {
    if (party.complaintId === spillId) updateComplaint(state, party);
  }
  const helper = state.stations.helper;
  if (
    !byHelper &&
    helper &&
    helper.owned &&
    helper.targetHazardId === spill.id
  ) {
    retargetSpillHelper(state, helper);
  }

  return true;
}

// ============================================================================
// Subsystem B: Moonbase Malt Shop Exhaust Blasts + Divert-O
// ============================================================================

function findRocketEligibleTables(state: GameState): {
  priority: TableState[];
  fallback: TableState[];
} {
  const priority: TableState[] = [];
  const fallback: TableState[] = [];
  const warnedTableIds = new Set(state.hazards.rocketWarnings.map((w) => w.tableId));

  for (const table of state.tables) {
    if (table.occupiedByPartyId === null || table.wreckedTimer > 0 || warnedTableIds.has(table.id)) {
      continue;
    }
    const party = state.parties.find((p) => p.id === table.occupiedByPartyId);
    if (!party || !isActivelySeated(party)) {
      continue;
    }
    if (
      party.state === 'EATING' ||
      party.state === 'READY_FOR_CHECK' ||
      party.state === 'WAITING_FOR_FOOD'
    ) {
      priority.push(table);
    } else {
      fallback.push(table);
    }
  }

  return { priority, fallback };
}

/** A location's first ten shifts teach its hazards, so they come slower and one at a time. */
function isOpening(state: GameState): boolean {
  return (getLevelById(state.levelId)?.shiftNumber ?? Infinity) <= OPENING_SHIFTS_EASED;
}

function openingExtraSec(state: GameState): number {
  return isOpening(state) ? OPENING_HAZARD_EXTRA_SEC : 0;
}

export function spawnRocketWarning(
  state: GameState,
  tableId?: string,
): RocketWarningHazard | null {
  let table: TableState | undefined;
  if (tableId) {
    table = state.tables.find((t) => t.id === tableId);
    if (!table) return null;
    if (state.hazards.rocketWarnings.some((w) => w.tableId === table!.id)) {
      return null;
    }
  } else {
    const { priority, fallback } = findRocketEligibleTables(state);
    const pool = priority.length > 0 ? priority : fallback;
    if (pool.length === 0) {
      return null;
    }
    const pick = pickOne(state.rngState, pool);
    state.rngState = pick.nextState;
    table = pick.value;
  }

  const pos = {
    x: table.pos.x,
    y: Math.max(HUD_SAFE_TOP_Y + 32, table.pos.y - 36),
  };

  const duration = ROCKET_WARNING_DURATION_SEC + openingExtraSec(state);
  const warning: RocketWarningHazard = {
    id: allocateId(state, 'rocket'),
    tableId: table.id,
    pos,
    timeRemaining: duration,
    totalDuration: duration,
    shieldedBy: 'none',
  };

  state.hazards.rocketWarnings.push(warning);
  state.pendingEvents.push({
    type: 'ROCKET_WARNING',
    rocketId: warning.id,
    tableId: table.id,
    pos: { x: warning.pos.x, y: warning.pos.y },
  });

  return warning;
}

function getWaitressTargetedRocketIds(state: GameState): Set<string> {
  const waitressTargeted = new Set<string>();
  if (state.waitress.currentTask?.actionType === 'SHIELD_ROCKET') {
    waitressTargeted.add(state.waitress.currentTask.targetId);
  }
  for (const q of state.waitress.queue) {
    if (q.actionType === 'SHIELD_ROCKET') {
      waitressTargeted.add(q.targetId);
    }
  }
  return waitressTargeted;
}

function selectNextWarningForDivertO(state: GameState): RocketWarningHazard | null {
  const unshielded = state.hazards.rocketWarnings.filter((w) => w.shieldedBy === 'none');
  if (unshielded.length === 0) {
    return null;
  }

  const waitressTargeted = getWaitressTargetedRocketIds(state);
  const nonWaitress = unshielded.filter((w) => !waitressTargeted.has(w.id));
  const pool = nonWaitress.length > 0 ? nonWaitress : unshielded;
  pool.sort((a, b) => a.timeRemaining - b.timeRemaining);
  return pool[0] ?? null;
}

export function shieldRocketWarning(
  state: GameState,
  rocketId: string,
  byHelper: boolean,
  pruneWaitressQueueTarget?: HazardStepHooks['pruneWaitressQueueTarget'],
): boolean {
  const warning = state.hazards.rocketWarnings.find((w) => w.id === rocketId);
  if (!warning || warning.shieldedBy !== 'none') {
    return false;
  }

  const table = state.tables.find((t) => t.id === warning.tableId);
  warning.shieldedBy = byHelper ? 'divert_o' : 'waitress';
  if (table) {
    table.rocketShielded = true;
  }

  if (!byHelper) {
    state.waitress.animState = 'soothe';
    state.waitress.taskTimer = ROCKET_SHIELD_DURATION_SEC;
    state.waitress.vel = { x: 0, y: 0 };
  }

  const points = awardHazardBonus(state, HAZARD_INTERRUPT_BONUS_POINTS);
  recordRocketShieldedForObjective(state);

  state.pendingEvents.push({
    type: 'ROCKET_SHIELDED',
    rocketId: warning.id,
    tableId: warning.tableId,
    pos: { x: warning.pos.x, y: warning.pos.y },
    byHelper,
    points,
  });

  if (pruneWaitressQueueTarget) {
    pruneWaitressQueueTarget(
      state,
      (task) => task.actionType === 'SHIELD_ROCKET' && task.targetId === warning.id,
    );
  }

  // If Dizzy beat Divert-O to this warning, immediately retarget Divert-O
  const helper = state.stations.helper;
  if (
    !byHelper &&
    helper &&
    helper.owned &&
    helper.kind === 'divert_o' &&
    helper.targetHazardId === warning.id
  ) {
    const nextWarn = selectNextWarningForDivertO(state);
    if (nextWarn) {
      helper.targetHazardId = nextWarn.id;
      helper.workTimer = 0;
      helper.state = 'moving_to_target';
    } else {
      helper.targetHazardId = null;
      helper.workTimer = 0;
      helper.state =
        Math.hypot(helper.pos.x - helper.dockPos.x, helper.pos.y - helper.dockPos.y) <=
        HELPER_ARRIVE_RADIUS_PX
          ? 'docked'
          : 'returning';
    }
  }

  return true;
}

// ============================================================================
// Subsystem C: VIP Lola Starling Paparazzi Swarm
// ============================================================================

export function spawnPaparazziForVip(
  state: GameState,
  vipParty: CustomerParty,
): PaparazziHazard | null {
  if (!vipParty.assignedTableId) {
    return null;
  }
  const table = state.tables.find((t) => t.id === vipParty.assignedTableId);
  if (!table) {
    return null;
  }

  const roll = nextFloat(state.rngState);
  state.rngState = roll.nextState;
  const side = roll.value < 0.5 ? -1 : 1;

  const pos = {
    x: clamp(table.pos.x + side * 165, 160, 1180),
    y: clamp(table.pos.y - 18, HUD_SAFE_TOP_Y + 36, WORLD_HEIGHT - 60),
  };

  const papa: PaparazziHazard = {
    id: allocateId(state, 'papa'),
    targetTableId: table.id,
    targetPartyId: vipParty.id,
    pos,
    tapsRemaining: PAPARAZZI_TAPS_TO_SHOO,
    flashTimer: PAPARAZZI_APPROACH_DURATION_SEC + openingExtraSec(state),
  };

  state.hazards.paparazzi.push(papa);
  state.pendingEvents.push({
    type: 'PAPARAZZI_SPAWNED',
    paparazziId: papa.id,
    tableId: table.id,
    partyId: vipParty.id,
    pos: { x: papa.pos.x, y: papa.pos.y },
  });

  return papa;
}

/**
 * Non-disruptive instant interrupt: shoos Paparazzi without touching Dizzy's queue or actionChain.
 */
export function handleTapPaparazzi(state: GameState, paparazziId: string): boolean {
  const idx = state.hazards.paparazzi.findIndex((p) => p.id === paparazziId);
  if (idx < 0) {
    return false;
  }
  const papa = state.hazards.paparazzi[idx];
  papa.tapsRemaining -= 1;

  if (papa.tapsRemaining > 0) {
    const table = state.tables.find((t) => t.id === papa.targetTableId);
    if (table) {
      const dir = papa.pos.x < table.pos.x ? -1 : 1;
      papa.pos.x = clamp(papa.pos.x + dir * PAPARAZZI_KNOCKBACK_PX, 140, 1200);
    }
    return true;
  }

  state.hazards.paparazzi.splice(idx, 1);
  const points = awardHazardBonus(state, HAZARD_INTERRUPT_BONUS_POINTS);
  state.pendingEvents.push({
    type: 'PAPARAZZI_SHOOED',
    paparazziId: papa.id,
    pos: { x: papa.pos.x, y: papa.pos.y },
    points,
  });

  return true;
}

// ============================================================================
// Subsystem D: VIP Baron Von Crumb Boss Attacks & Table Wrecking
// ============================================================================

export function spawnVipBossAttack(
  state: GameState,
  sourceParty: CustomerParty,
  kindOverride?: VipBossAttackKind,
): VipBossAttackHazard | null {
  if (!kindOverride && state.hazards.bossAttacks.length >= MAX_CONCURRENT_BOSS_ATTACKS) {
    return null;
  }

  const sourceTable = sourceParty.assignedTableId
    ? state.tables.find((t) => t.id === sourceParty.assignedTableId)
    : undefined;
  const startPos = sourceTable
    ? { x: sourceTable.pos.x, y: Math.max(HUD_SAFE_TOP_Y + 32, sourceTable.pos.y - 34) }
    : { x: sourceParty.pos.x, y: Math.max(HUD_SAFE_TOP_Y + 32, sourceParty.pos.y - 24) };

  // Candidate targets per kind (prefer non-READY_FOR_CHECK seated guests before falling back)
  const brokenHeartSeatedActive = state.parties.filter(
    (p) => p.id !== sourceParty.id && isActivelySeated(p) && p.state !== 'READY_FOR_CHECK',
  );
  const brokenHeartSeatedCheck = state.parties.filter(
    (p) => p.id !== sourceParty.id && p.state === 'READY_FOR_CHECK',
  );
  const brokenHeartLine = state.parties.filter(
    (p) => p.id !== sourceParty.id && p.state === 'WAITING_IN_LINE',
  );
  const brokenHeartCandidates =
    brokenHeartSeatedActive.length > 0
      ? brokenHeartSeatedActive
      : brokenHeartSeatedCheck.length > 0
        ? brokenHeartSeatedCheck
        : brokenHeartLine;

  const stationCandidates: BombableStationId[] = ['coffee', 'podium'];
  if (state.stations.jukebox.unlocked) stationCandidates.push('jukebox');
  if (state.stations.snack.unlocked) stationCandidates.push('snack');
  const activeStationCandidates = stationCandidates.filter((id) => !isStationDisabled(state, id));

  const transformCandidates = state.parties.filter(
    (p) =>
      p.id !== sourceParty.id &&
      !p.isVip &&
      !CUSTOMER_ARCHETYPES[p.archetype].coffeeOnly &&
      p.transformedFrom === null &&
      (p.state === 'WAITING_IN_LINE' ||
        p.state === 'READING_MENU' ||
        p.state === 'READY_TO_ORDER' ||
        p.state === 'WAITING_FOR_FOOD'),
  );

  let chosenKind: VipBossAttackKind;
  if (kindOverride) {
    chosenKind = kindOverride;
  } else {
    const validKinds: VipBossAttackKind[] = [];
    if (brokenHeartCandidates.length > 0) validKinds.push('broken_heart');
    if (activeStationCandidates.length > 0) validKinds.push('station_bomb');
    if (transformCandidates.length > 0) validKinds.push('character_transform');

    if (validKinds.length === 0) {
      chosenKind = 'station_bomb';
    } else {
      const kPick = pickOne(state.rngState, validKinds);
      state.rngState = kPick.nextState;
      chosenKind = kPick.value;
    }
  }

  let targetId: string;
  let targetPos: { x: number; y: number };

  if (chosenKind === 'broken_heart') {
    if (brokenHeartCandidates.length === 0) return null;
    const pPick = pickOne(state.rngState, brokenHeartCandidates);
    state.rngState = pPick.nextState;
    targetId = pPick.value.id;
    targetPos = { x: pPick.value.pos.x, y: pPick.value.pos.y };
  } else if (chosenKind === 'character_transform') {
    if (transformCandidates.length === 0) return null;
    const pPick = pickOne(state.rngState, transformCandidates);
    state.rngState = pPick.nextState;
    targetId = pPick.value.id;
    targetPos = { x: pPick.value.pos.x, y: pPick.value.pos.y };
  } else {
    const pool = activeStationCandidates.length > 0 ? activeStationCandidates : (['coffee'] as const);
    const sPick = pickOne(state.rngState, pool);
    state.rngState = sPick.nextState;
    targetId = sPick.value;
    const station = state.stations[sPick.value];
    targetPos = { x: station.pos.x, y: station.pos.y };
  }

  const attack: VipBossAttackHazard = {
    id: allocateId(state, 'boss_atk'),
    kind: chosenKind,
    sourcePartyId: sourceParty.id,
    pos: { x: startPos.x, y: startPos.y },
    startPos: { x: startPos.x, y: startPos.y },
    targetPos,
    targetId,
    progress: 0,
    duration: BOSS_ATTACK_FLIGHT_DURATION_SEC,
  };

  state.hazards.bossAttacks.push(attack);
  state.pendingEvents.push({
    type: 'BOSS_ATTACK_SPAWNED',
    attackId: attack.id,
    kind: attack.kind,
    pos: { x: attack.pos.x, y: attack.pos.y },
  });

  return attack;
}

/**
 * Non-disruptive instant interrupt: cancels airborne Boss Attack without touching Dizzy's queue or actionChain.
 */
export function handleTapBossAttack(state: GameState, attackId: string): boolean {
  const idx = state.hazards.bossAttacks.findIndex((a) => a.id === attackId);
  if (idx < 0) {
    return false;
  }
  const [attack] = state.hazards.bossAttacks.splice(idx, 1);
  const points = awardHazardBonus(state, HAZARD_INTERRUPT_BONUS_POINTS);
  state.pendingEvents.push({
    type: 'BOSS_ATTACK_CANCELLED',
    attackId: attack.id,
    kind: attack.kind,
    pos: { x: attack.pos.x, y: attack.pos.y },
    points,
  });
  return true;
}

export function triggerBaronCrumbTableWreck(
  state: GameState,
  party: CustomerParty,
  table: TableState,
): boolean {
  const wasWrecked = table.wreckedTimer > 0;
  table.wreckedTimer = BARON_CRUMB_WRECK_DURATION_SEC;
  if (!wasWrecked) {
    state.pendingEvents.push({
      type: 'TABLE_WRECKED',
      tableId: table.id,
      partyId: party.id,
      pos: { x: table.pos.x, y: table.pos.y },
      durationSec: BARON_CRUMB_WRECK_DURATION_SEC,
    });
    return true;
  }
  return false;
}

function resolveBossAttackImpact(
  state: GameState,
  attack: VipBossAttackHazard,
  hooks: HazardStepHooks,
): void {
  state.pendingEvents.push({
    type: 'BOSS_ATTACK_HIT',
    attackId: attack.id,
    kind: attack.kind,
    targetId: attack.targetId,
    pos: { x: attack.targetPos.x, y: attack.targetPos.y },
  });

  if (attack.kind === 'broken_heart') {
    const target = state.parties.find((p) => p.id === attack.targetId);
    if (
      target &&
      target.state !== 'PAID_LEAVING' &&
      target.state !== 'WALKOUT_ANGRY' &&
      target.state !== 'WALKOUT_JINX'
    ) {
      hooks.applyPartyHeartDelta(state, target, -BOSS_BROKEN_HEART_PENALTY);
    }
  } else if (attack.kind === 'station_bomb') {
    const stationId = attack.targetId as BombableStationId;
    if (BOMBABLE_STATIONS.includes(stationId)) {
      applyStationBomb(state, stationId);
    }
  } else if (attack.kind === 'character_transform') {
    const target = state.parties.find((p) => p.id === attack.targetId);
    if (
      target &&
      !target.isVip &&
      target.state !== 'PAID_LEAVING' &&
      target.state !== 'WALKOUT_ANGRY' &&
      target.state !== 'WALKOUT_JINX' &&
      target.state !== 'JINX_ESCAPING'
    ) {
      const choices = TRANSFORM_ARCHETYPE_POOL.filter((id) => id !== target.archetype);
      const pick = pickOne(state.rngState, choices.length > 0 ? choices : TRANSFORM_ARCHETYPE_POOL);
      state.rngState = pick.nextState;
      const nextArchetype = pick.value;
      const nextArchCfg = CUSTOMER_ARCHETYPES[nextArchetype];

      if (target.transformedFrom === null) {
        target.transformedFrom = target.archetype;
      }
      target.archetype = nextArchetype;
      if (target.members) {
        target.members[0].archetype = nextArchetype;
        target.members[0].maxHearts = nextArchCfg.baseHearts;
      }
      target.maxHearts = nextArchCfg.baseHearts;
      target.hearts = Math.min(target.hearts, target.maxHearts);
      target.coursesRemaining = Math.min(target.coursesRemaining, nextArchCfg.defaultCourses);

      const seatedTable = target.assignedTableId
        ? state.tables.find((t) => t.id === target.assignedTableId)
        : undefined;
      target.tableSizePenaltyActive = Boolean(
        seatedTable && nextArchCfg.dislikedTableSizes?.includes(seatedTable.capacity),
      );

      if (target.members) {
        target.members[0].dislikesBooth = target.tableSizePenaltyActive;
        target.tableSizePenaltyActive = target.members.some(m => m.dislikesBooth);
      }
      // Sync moodTier / flashing / flaming flags cleanly
      hooks.applyPartyHeartDelta(state, target, 0, { suppressBossAttack: true });
    }
  }
}

// ============================================================================
// Helper Bot FSM Tick (Moppo / Swabbo / Divert-O)
// ============================================================================

function movePointToward(
  pos: { x: number; y: number },
  dest: { x: number; y: number },
  maxStep: number,
): number {
  const dx = dest.x - pos.x;
  const dy = dest.y - pos.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= maxStep || dist < 1e-6) {
    pos.x = dest.x;
    pos.y = dest.y;
    return 0;
  }
  const ratio = maxStep / dist;
  pos.x += dx * ratio;
  pos.y += dy * ratio;
  return dist - maxStep;
}

function stepHelperBot(state: GameState, dt: number, hooks: HazardStepHooks): void {
  const helper = state.stations.helper;
  if (!helper || !helper.owned) {
    return;
  }

  // All permanent hires clean spills. Divert-O drops its mop whenever an
  // unshielded rocket needs attention and resumes cleanup after shielding.
  const spills = state.hazards.spills;
  const targetSpill = spills.find(s => s.id === helper.targetHazardId);
  const free = helper.state === 'docked' || helper.state === 'returning';
  const canClean = spills.some(s => s.id !== state.waitress.moppingSpillId);
  const moonbase = helper.kind === 'divert_o';
  const rocket = moonbase && (targetSpill || free) ? selectNextWarningForDivertO(state) : null;
  if (targetSpill && rocket) {
    targetSpill.claimedByHelper = false;
    helper.targetHazardId = rocket.id;
    helper.workTimer = 0;
    helper.state = 'moving_to_target';
  }
  if (!moonbase || (!rocket && (targetSpill || (free && canClean)))) {
    if (free && canClean) {
      retargetSpillHelper(state, helper);
      return;
    }

    if (helper.state === 'moving_to_target') {
      const target = targetSpill;
      if (!target || target.id === state.waitress.moppingSpillId) {
        retargetSpillHelper(state, helper);
        return;
      }
      const rem = movePointToward(helper.pos, target.pos, helper.speed * dt);
      if (rem <= HELPER_ARRIVE_RADIUS_PX) {
        helper.pos.x = target.pos.x;
        helper.pos.y = target.pos.y;
        helper.state = 'working';
        helper.workDuration = helperCleanSeconds(state.upgrades.venue_helper, target);
        helper.workTimer = helper.workDuration;
        // A queued manual clean is redundant once the robot starts.
        hooks.pruneWaitressQueueTarget(state, task =>
          task.actionType === 'CLEAN_SPILL' && task.targetId === target.id);
      }
      return;
    }

    if (helper.state === 'working') {
      const target = targetSpill;
      if (!target || target.id === state.waitress.moppingSpillId) {
        retargetSpillHelper(state, helper);
        return;
      }
      const nextWork = helper.workTimer - dt;
      helper.workTimer = nextWork <= TIMER_EPS ? 0 : nextWork;
      if (helper.workTimer <= 0) {
        cleanSpill(state, target.id, true, hooks.pruneWaitressQueueTarget);
        retargetSpillHelper(state, helper);
      }
      return;
    }

    if (helper.state === 'returning') {
      const rem = movePointToward(helper.pos, helper.dockPos, helper.speed * dt);
      if (rem <= HELPER_ARRIVE_RADIUS_PX) {
        helper.pos.x = helper.dockPos.x;
        helper.pos.y = helper.dockPos.y;
        helper.state = 'docked';
      }
    }
    return;
  }

  // Divert-O (Moonbase Malt Shop shield bot)
  helper.workDuration = ROCKET_SHIELD_DURATION_SEC;
  if (helper.state === 'docked') {
    const nextWarn = selectNextWarningForDivertO(state);
    if (nextWarn) {
      helper.targetHazardId = nextWarn.id;
      helper.state = 'moving_to_target';
    }
    return;
  }

  if (helper.state === 'moving_to_target') {
    let warning = state.hazards.rocketWarnings.find(
      (w) => w.id === helper.targetHazardId && w.shieldedBy === 'none',
    );
    if (!warning) {
      const nextWarn = selectNextWarningForDivertO(state);
      if (nextWarn) {
        helper.targetHazardId = nextWarn.id;
      } else {
        helper.targetHazardId = null;
        helper.state = 'returning';
      }
      return;
    }

    // Dynamic peel-off: if Dizzy now targets Divert-O's current blast and another unshielded
    // non-Dizzy blast exists, immediately redirect Divert-O to the 2nd blast!
    const waitressTargeted = getWaitressTargetedRocketIds(state);
    if (waitressTargeted.has(warning.id)) {
      const alternate = selectNextWarningForDivertO(state);
      if (alternate && alternate.id !== warning.id && !waitressTargeted.has(alternate.id)) {
        helper.targetHazardId = alternate.id;
        warning = alternate;
      }
    }

    const table = state.tables.find((t) => t.id === warning.tableId);
    const dest = table ? table.servicePos : warning.pos;
    const rem = movePointToward(helper.pos, dest, helper.speed * dt);
    if (rem <= DIVERT_O_DEFLECTOR_RADIUS_PX) {
      // Immediately activate deflector shield upon entering 56px beam radius
      shieldRocketWarning(state, warning.id, true, hooks.pruneWaitressQueueTarget);
      helper.state = 'working';
      helper.workTimer = helper.workDuration;
    }
    return;
  }

  if (helper.state === 'working') {
    const nextWork = helper.workTimer - dt;
    helper.workTimer = nextWork <= TIMER_EPS ? 0 : nextWork;
    if (helper.workTimer <= 0) {
      const nextWarn = selectNextWarningForDivertO(state);
      if (nextWarn) {
        helper.targetHazardId = nextWarn.id;
        helper.state = 'moving_to_target';
      } else {
        helper.targetHazardId = null;
        helper.state = 'returning';
      }
    }
    return;
  }

  if (helper.state === 'returning') {
    const nextWarn = selectNextWarningForDivertO(state);
    if (nextWarn) {
      helper.targetHazardId = nextWarn.id;
      helper.state = 'moving_to_target';
      return;
    }
    const rem = movePointToward(helper.pos, helper.dockPos, helper.speed * dt);
    if (rem <= HELPER_ARRIVE_RADIUS_PX) {
      helper.pos.x = helper.dockPos.x;
      helper.pos.y = helper.dockPos.y;
      helper.state = 'docked';
    }
  }
}

// ============================================================================
// Master Hazard Per-Substep Pipeline
// ============================================================================

/** Seconds between messes a cleanup goal still needs once the last guests are in. */
const LAST_CALL_SPILL_SEC = 4;

/** One complaint per booth, including Hard parties with individual meters.
 * Keep the picture stable until its mess is gone, then show the next offender. */
function updateComplaint(state: GameState, party: CustomerParty) {
  const table = party.assignedTableId && state.tables.find(t => t.id === party.assignedTableId);
  if (!table || !isActivelySeated(party)) {
    delete party.complaintId;
    return;
  }
  const messes = state.hazards.spills;
  const crowded = messes.length >= 4;
  let offender: SpillHazard | undefined;
  for (const item of messes) {
    if (Math.hypot(table.pos.x - item.pos.x, table.pos.y - item.pos.y) > SPILL_STINK_RADIUS_PX) continue;
    if (!item.isStinking && !(crowded && item.ageSec >= 2) && !party.complaintId) continue;
    if (!offender || item.id === party.complaintId) offender = item;
    if (item.id === party.complaintId) break;
  }
  if (offender) {
    party.complaintId = offender.id;
    delete party.relievedSec;
  } else if (party.complaintId) {
    delete party.complaintId;
    party.relievedSec = 1.25;
  }
  return offender;
}

function getHazardScheduleConfig(state: GameState): {
  enableSpills: boolean;
  spillIntervalSec: number;
  enableRocketBlasts: boolean;
  rocketIntervalSec: number;
  shiftNumber: number;
} {
  if (state.mode === 'career') {
    const level = getLevelById(state.levelId);
    if (level) {
      return {
        enableSpills: level.enableSpills,
        spillIntervalSec: level.spillIntervalSec,
        enableRocketBlasts: level.enableRocketBlasts,
        rocketIntervalSec: level.rocketIntervalSec,
        shiftNumber: level.shiftNumber,
      };
    }
  }
  const endless = ENDLESS_LEVELS[state.venueId];
  return {
    enableSpills: endless.enableSpills,
    spillIntervalSec: endless.spillIntervalSec,
    enableRocketBlasts: endless.enableRocketBlasts,
    rocketIntervalSec: endless.rocketIntervalSec,
    shiftNumber: 0,
  };
}

export function stepHazards(
  state: GameState,
  dt: number,
  prevElapsedSec: number,
  hooks: HazardStepHooks,
): void {
  if (state.status !== 'active' && state.status !== 'last_call') {
    return;
  }

  const cfg = getHazardScheduleConfig(state);

  // 1. Tick station bomb disables & wrecked table timers (single owner!)
  stepDisabledStations(state, dt);
  for (const table of state.tables) {
    if (table.wreckedTimer > 0) {
      const nextWreck = table.wreckedTimer - dt;
      table.wreckedTimer = nextWreck <= TIMER_EPS ? 0 : nextWreck;
    }
  }

  // 2. Periodic Spills spawning (active shifts only)
  // A cleanup goal always gets the messes it asks for: a faster shift brings them
  // sooner, and any still missing at last call come while guests are finishing.
  const goal = state.objective;
  const cleanup = state.mode === 'career' && goal.type === 'clean_spills';
  const short = cleanup && goal.current + state.hazards.spills.length < goal.target;
  const spillGap = state.status === 'last_call' ? LAST_CALL_SPILL_SEC
    : cfg.spillIntervalSec / (cleanup ? state.arrivalPace ?? 1 : 1);
  if (short && state.status === 'last_call') state.nextSpillAtSec = Math.min(state.nextSpillAtSec, state.elapsedSec + LAST_CALL_SPILL_SEC);
  if (
    (state.status === 'active' || short) &&
    cfg.enableSpills &&
    cfg.spillIntervalSec > 0 &&
    state.nextSpillAtSec > 0 &&
    state.elapsedSec + TIMER_EPS >= state.nextSpillAtSec
  ) {
    // If the dining room is between seatings, wait without building up
    // overdue spills. Keep cleanup goals possible even on a slow start.
    const spawned = state.hazards.spills.filter(s => !s.debris).length < MAX_CONCURRENT_SPILLS && spillFromGuest(state);
    state.nextSpillAtSec = state.elapsedSec + (spawned ? spillGap : 2);
  }

  if (state.venueId === 'rusty_spur') stepSaloonWind(state);

  // 3. Aging and cleanliness complaints
  for (const spill of state.hazards.spills) {
    if (state.status !== 'active' && state.status !== 'last_call') {
      return;
    }
    spill.ageSec += dt;
    if (!spill.isStinking && spill.ageSec + TIMER_EPS >= SPILL_STINK_DELAY_SEC) {
      spill.isStinking = true;
    }
  }
  for (const party of state.parties) {
    if (party.relievedSec) {
      party.relievedSec -= dt;
      if (party.relievedSec <= 0) delete party.relievedSec;
    }
    if (!state.hazards.spills.length && !party.complaintId) continue;
    const mess = updateComplaint(state, party);
    if (!mess) continue;
    const rate = party.members ? extremeSpillRate(state) : SPILL_STINK_DRAIN_PER_SEC;
    const severity = !mess.isStinking ? .2 : mess.debris ? .4 : 1;
    hooks.applyPartyHeartDelta(state, party, -rate * severity * dt);
    if (state.status !== 'active' && state.status !== 'last_call') return;
  }

  // 4. Periodic Moonbase Malt Shop exhaust blast spawning (active shifts only)
  if (
    state.status === 'active' &&
    cfg.enableRocketBlasts &&
    cfg.rocketIntervalSec > 0 &&
    state.nextRocketAtSec > 0 &&
    state.elapsedSec + TIMER_EPS >= state.nextRocketAtSec
  ) {
    const { priority, fallback } = findRocketEligibleTables(state);
    if (priority.length === 0 && fallback.length === 0) {
      state.nextRocketAtSec = state.elapsedSec + ROCKET_RETRY_DELAY_SEC;
    } else {
      spawnRocketWarning(state);

      // Simultaneous 2nd blast opportunity for late shifts, Endless wave 2+, or Divert-O owners
      const divertOwned =
        state.stations.helper !== null &&
        state.stations.helper.kind === 'divert_o' &&
        state.stations.helper.owned;
      const allowDoubleBlast =
        cfg.shiftNumber > OPENING_SHIFTS_EASED ||
        (state.mode === 'endless' && state.endlessWave >= 2) ||
        divertOwned;
      if (allowDoubleBlast) {
        const roll = nextFloat(state.rngState);
        state.rngState = roll.nextState;
        if (roll.value < (divertOwned ? 0.5 : 0.35)) {
          spawnRocketWarning(state);
        }
      }

      state.nextRocketAtSec = state.elapsedSec + cfg.rocketIntervalSec;
    }
  }

  // 5. Rocket warning countdown & impact resolution (defensive snapshot against mid-loop walkout removal)
  for (const warning of [...state.hazards.rocketWarnings]) {
    if (state.status !== 'active' && state.status !== 'last_call') {
      return;
    }
    const idx = state.hazards.rocketWarnings.indexOf(warning);
    if (idx === -1) {
      continue;
    }
    warning.timeRemaining -= dt;
    if (warning.timeRemaining > TIMER_EPS) {
      continue;
    }
    warning.timeRemaining = 0;

    state.hazards.rocketWarnings.splice(idx, 1);
    const table = state.tables.find((t) => t.id === warning.tableId);
    if (table) {
      table.rocketShielded = false;
    }
    hooks.pruneWaitressQueueTarget(
      state,
      (task) => task.actionType === 'SHIELD_ROCKET' && task.targetId === warning.id,
    );

    if (warning.shieldedBy !== 'none') {
      continue;
    }

    // Unshielded Rocket Blast Impact!
    state.pendingEvents.push({
      type: 'ROCKET_HIT',
      rocketId: warning.id,
      tableId: warning.tableId,
      pos: { x: warning.pos.x, y: warning.pos.y },
    });

    if (!table) continue;

    if (!table.occupiedByPartyId) continue;
    const party = state.parties.find((p) => p.id === table.occupiedByPartyId);
    if (!party || !isActivelySeated(party)) continue;

    spawnSpillNearTable(state, table);
    party.orderedCoffeeOnTable = false;
    const walkedOut = hooks.applyPartyHeartDelta(state, party, -ROCKET_SHOCK_HEART_PENALTY);
    if (state.status !== 'active' && state.status !== 'last_call') {
      return;
    }
    if (walkedOut) {
      continue;
    }

    // Food drops -> reorder & purge any in-flight order/plate
    if (party.state === 'WAITING_FOR_FOOD') {
      hooks.cancelTableFoodInFlight(state, table.id);
      party.state = 'READY_TO_ORDER';
      party.stateTimer = 0;
      party.stateDuration = 0;
      party.orderedDishId = null;
    } else if (party.state === 'EATING' || party.state === 'READY_FOR_CHECK') {
      const wasEating = party.state === 'EATING';
      party.state = 'READY_TO_ORDER';
      party.stateTimer = 0;
      party.stateDuration = 0;
      party.eatProgress = 0;
      party.orderedDishId = null;
      if (wasEating) {
        const maxCourses = CUSTOMER_ARCHETYPES[party.archetype].defaultCourses;
        party.coursesRemaining = Math.min(maxCourses, party.coursesRemaining + 1);
      } else {
        party.coursesRemaining = Math.max(1, party.coursesRemaining);
      }
    }
  }

  // 6. VIP Lola Paparazzi spawning & ticking (defensive snapshot against mid-loop walkout wipe)
  for (const party of state.parties) {
    if (
      !CUSTOMER_ARCHETYPES[party.archetype].spawnsPaparazzi ||
      party.assignedTableId === null ||
      !isActivelySeated(party)
    ) {
      continue;
    }
    const interval = PAPARAZZI_SPAWN_INTERVAL_SEC * (isOpening(state) ? 2 : 1);
    const prevBucket = Math.floor(
      (Math.max(0, prevElapsedSec - party.spawnedAtSec) + TIMER_EPS) / interval,
    );
    const currBucket = Math.floor(
      (Math.max(0, state.elapsedSec - party.spawnedAtSec) + TIMER_EPS) / interval,
    );
    if (currBucket > prevBucket) {
      const existingCount = state.hazards.paparazzi.filter(
        (p) => p.targetPartyId === party.id,
      ).length;
      if (existingCount < (isOpening(state) ? 1 : MAX_PAPARAZZI_PER_VIP)) {
        spawnPaparazziForVip(state, party);
      }
    }
  }

  for (const papa of [...state.hazards.paparazzi]) {
    if (state.status !== 'active' && state.status !== 'last_call') {
      return;
    }
    const idx = state.hazards.paparazzi.indexOf(papa);
    if (idx === -1) {
      continue;
    }
    const lola = state.parties.find((p) => p.id === papa.targetPartyId);
    const table = state.tables.find((t) => t.id === papa.targetTableId);
    if (!lola || !table || lola.assignedTableId !== table.id || !isActivelySeated(lola)) {
      state.hazards.paparazzi.splice(idx, 1);
      continue;
    }

    const side = papa.pos.x < table.pos.x ? -1 : 1;
    const dest = {
      x: table.pos.x + side * (table.size.width / 2 + 24),
      y: table.pos.y - 10,
    };
    movePointToward(papa.pos, dest, PAPARAZZI_APPROACH_SPEED_PX * dt);

    papa.flashTimer -= dt;
    if (papa.flashTimer <= TIMER_EPS) {
      hooks.applyPartyHeartDelta(state, lola, -PAPARAZZI_HEART_PENALTY);
      papa.flashTimer = PAPARAZZI_APPROACH_DURATION_SEC + openingExtraSec(state);
      if (state.status !== 'active' && state.status !== 'last_call') {
        return;
      }
    }
  }

  // 7. VIP Baron Von Crumb Boss Attacks flight & impact (defensive snapshot against mid-loop mutation)
  for (const attack of [...state.hazards.bossAttacks]) {
    if (state.status !== 'active' && state.status !== 'last_call') {
      return;
    }
    const idx = state.hazards.bossAttacks.indexOf(attack);
    if (idx === -1) {
      continue;
    }
    if (attack.kind !== 'station_bomb') {
      const target = state.parties.find((p) => p.id === attack.targetId);
      if (isBossAttackTargetTrackable(attack, target)) {
        attack.targetPos.x = target!.pos.x;
        attack.targetPos.y = target!.pos.y;
      }
    }

    attack.progress = Math.min(1, attack.progress + dt / Math.max(0.1, attack.duration));
    attack.pos.x = attack.startPos.x + (attack.targetPos.x - attack.startPos.x) * attack.progress;
    const linearY = attack.startPos.y + (attack.targetPos.y - attack.startPos.y) * attack.progress;
    attack.pos.y = Math.max(HUD_SAFE_TOP_Y + 28, linearY - Math.sin(attack.progress * Math.PI) * 48);

    if (attack.progress >= 1 - TIMER_EPS) {
      attack.progress = 1;
      state.hazards.bossAttacks.splice(idx, 1);
      const canImpact =
        attack.kind === 'station_bomb' ||
        isBossAttackTargetTrackable(
          attack,
          state.parties.find((p) => p.id === attack.targetId),
        );
      if (canImpact) {
        resolveBossAttackImpact(state, attack, hooks);
        if (state.status !== 'active' && state.status !== 'last_call') {
          return;
        }
      }
    }
  }

  if (state.status !== 'active' && state.status !== 'last_call') {
    return;
  }

  // 8. Helper bot FSM (Moppo / Swabbo / Divert-O)
  stepHelperBot(state, dt, hooks);
}
