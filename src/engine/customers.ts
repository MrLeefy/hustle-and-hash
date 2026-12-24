// Customer lifecycle, career and Endless arrivals, seating and table service.
import { adjacentCushion, companionCount } from '../data/guestLayout';

import type {
  ActionRejectReason,
  CustomerArchetypeId,
  CustomerParty,
  PartyMember,
  FacingDir,
  GameState,
  MoodTier,
  QueuedAction,
  SeatColor,
  TableState,
  Vec2,
  VenueId,
  LevelConfig,
  EndlessVenueConfig,
} from '../types';
import {
  BOOST_EFFECTS,
  COLOR_MATCH_HEART_RELIEF,
  CUSTOMER_ARCHETYPES,
  seatsRequired,
  ENDLESS_LEVELS,
  FLAMING_EYES_HEART_THRESHOLD,
  FLASH_HEART_THRESHOLD,
  FOOD_DELIVERED_HEART_RELIEF,
  MOPSY_CURED_HEARTS,
  MAIN_DISHES_BY_VENUE,
  MAX_QUEUE_SLOTS,
  ORDER_TAKEN_HEART_RELIEF,
  JINX_ESCAPE_DURATION_SEC,
  TABLE_SIZE_MISMATCH_HEART_PENALTY,
  BARON_CRUMB_WRECK_HEART_THRESHOLD,
  VENUES,
  VENUE_LAYOUTS,
  tablesForShift,
  VENUE_VIP_ARCHETYPE,
  getLevelById,
  guestSchedule,
  guestUnlocked,
  getMaxTableCapacity,
  EARLY_MENU_READ_SHARE,
} from '../data';
import { TIMER_EPS, allocateId, nextFloat, pickOne, weightedPick } from './rng';
import {
  applyWalkoutPenalty,
  awardChainableAction,
  awardCheckCollected,
  awardColorMatch,
  previewColorMatch,
  awardSkipCaught,
  finalizeShift,
  recordCoffeeServedForObjective,
  recordPartyServedForObjective,
  recordSnackServedForObjective,
  recordWalkoutForObjective,
  syncLiveObjectiveState,
} from './scoring';
import { spawnVipBossAttack, triggerBaronCrumbTableWreck } from './hazards';
import { startDeparture, startSeating, updateWalk } from './guestWalk';
import { computeLineDecayRate, computeSeatedDecayRate, EXTREME_SEATING_FLOOR } from './patience';
import { assembleParty, needsCompanionTicket, recordMeals } from './extreme';
import { cleanupOrphanedKitchenOrders } from './kitchen';
import { serveInSpotlight } from './roomFeatures';

export { computeLineDecayRate, computeSeatedDecayRate };
export const PARTY_ARRIVE_SPEED_PX = 380;
export const PARTY_QUEUE_SLIDE_SPEED_PX = 240;
export { PARTY_SEAT_WALK_SPEED_PX } from './guestWalk';
export const PARTY_LEAVE_SPEED_PX = 360;
export const PARTY_WALKOUT_SPEED_PX = 420;
export const WALKOUT_JINX_LINGER_SEC = 0.2;
export const ARRIVAL_SNAP_RADIUS_PX = 4;
export const EXIT_REMOVE_RADIUS_PX = 8;
export const SOOTHE_SPARKLE_DURATION_SEC = 1.2;
export const ENDLESS_FIRST_SPAWN_SEC = 1.5;
export const ENDLESS_SNACK_REQUEST_PROB = 0.3;
export const ENDLESS_MIXED_COLOR_PROB = 0.15;

export interface SeatingPreviewResult {
  readonly canSeat: boolean;
  readonly matchedSeats: number;
  readonly firstMatchedColor?: SeatColor;
  readonly colorBonus?: number;
  readonly rejectReason?: ActionRejectReason;
}

function computeFacing(dx: number, dy: number, fallback: FacingDir): FacingDir {
  if (Math.hypot(dx, dy) < 1e-4) return fallback;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? 'right' : 'left';
  }
  return dy >= 0 ? 'down' : 'up';
}

function moveToward(pos: Vec2, dest: Vec2, maxStep: number): { dist: number; dx: number; dy: number } {
  const dx = dest.x - pos.x;
  const dy = dest.y - pos.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= maxStep || dist < 1e-6) {
    pos.x = dest.x;
    pos.y = dest.y;
    return { dist: 0, dx, dy };
  }
  const ratio = maxStep / dist;
  pos.x += dx * ratio;
  pos.y += dy * ratio;
  return { dist: dist - maxStep, dx, dy };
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

// ============================================================================
// Tables Initialization & Mood Tier Calculation
// ============================================================================

export function createInitialTables(
  venueId: VenueId,
  tableCount: number,
  level?: LevelConfig | EndlessVenueConfig,
): TableState[] {
  const slots = tablesForShift(venueId, tableCount);
  const starters = new Map<string, SeatColor>();
  const booths = [...slots].reverse();
  function prime(size: number, color?: SeatColor) {
    const slot = booths.find(t => t.capacity === size && !starters.has(t.id));
    if (slot && color) starters.set(slot.id, color);
  }
  if (level && 'waves' in level) {
    // Start with one painted booth. On color goals and four-booth floors
    // with a full palette, reserve at most one per party size.
    const primeEachSize = level.objective.type === 'color_matches' ||
      (slots.length === 4 && level.allowedColors.length >= slots.length);
    const sizes = new Set<number>();
    for (const wave of level.waves) {
      if (sizes.has(wave.partySize) || !wave.colors?.length) continue;
      prime(wave.partySize, wave.colors[0]);
      sizes.add(wave.partySize);
      if (!primeEachSize) break;
    }
  } else if (level) {
    const colors = level.allowedColors;
    prime(2, colors[0]);
    prime(4, colors[1]);
    prime(6, colors[2]);
  }
  return slots.map((slot) => ({
    id: slot.id,
    tableNumber: slot.tableNumber,
    capacity: slot.capacity,
    pos: { x: slot.pos.x, y: slot.pos.y },
    size: { width: slot.size.width, height: slot.size.height },
    servicePos: { x: slot.servicePos.x, y: slot.servicePos.y },
    // Pair opposite seats, starting in the middle of a six-top. Store this
    // order once so paths, paint, meals and individual patience stay in sync.
    seatOffsets: slot.seatOffsets.map(o => ({ ...o }))
      .sort((a, b) => Math.abs(a.y) - Math.abs(b.y) || a.y - b.y || a.x - b.x),
    tableColors: Array<SeatColor | null>(slot.capacity).fill(starters.get(slot.id) ?? slot.initialColor),
    colorStreak: slot.initialColor !== null ? 1 : 0,
    cleanState: 'clean',
    occupiedByPartyId: null,
    dirtyDishCount: 0,
    wreckedTimer: 0,
    rocketShielded: false,
    snackRequestedDishId: null,
  }));
}

export function computeMoodTier(
  hearts: number,
  blueHearts: boolean,
  sootheSparkleTimer: number,
): MoodTier {
  if (blueHearts) {
    return hearts <= FLASH_HEART_THRESHOLD ? 'critical' : 'annoyed';
  }
  if (hearts <= FLAMING_EYES_HEART_THRESHOLD) return 'flaming';
  if (hearts <= FLASH_HEART_THRESHOLD) return 'critical';
  if (hearts <= 1.6) return 'annoyed';
  if (hearts <= 2.2) return 'neutral';
  if (hearts >= 2.85 || (sootheSparkleTimer > 0 && hearts >= 2.0)) return 'ecstatic';
  return 'happy';
}

// ============================================================================
// Waiting Queue Management (5 Slots + Gus Jabber Cutting)
// ============================================================================

export function syncQueueSlotTargets(state: GameState): void {
  const queueSlots = VENUE_LAYOUTS[state.venueId].stations.queueSlots;
  for (let i = 0; i < state.waitingQueueIds.length; i++) {
    const partyId = state.waitingQueueIds[i];
    const party = state.parties.find((p) => p.id === partyId);
    if (!party) continue;
    const slotIdx = Math.min(i, queueSlots.length - 1);
    party.queueSlot = slotIdx;
    const slotPos = queueSlots[slotIdx];
    party.targetPos = { x: slotPos.x, y: slotPos.y };
    // Parties already waiting in line snap immediately to their reassigned queue slot so
    // rendered sprite, interactive bounds, and tap hitboxes remain instantaneously aligned
    // (zero mid-slide hitbox drift). ARRIVING parties continue walking in from the door.
    if (party.state === 'WAITING_IN_LINE' || party.state === 'WAITING_BLUE_HEARTS') {
      party.pos = { x: slotPos.x, y: slotPos.y };
    }
  }
}

export function insertPartyIntoWaitingQueue(state: GameState, party: CustomerParty): void {
  const arch = CUSTOMER_ARCHETYPES[party.archetype];
  if (arch.letsQueueCut) {
    state.waitingQueueIds.push(party.id);
  } else {
    const firstGusIdx = state.waitingQueueIds.findIndex((id) => {
      const queued = state.parties.find((p) => p.id === id);
      return queued !== undefined && CUSTOMER_ARCHETYPES[queued.archetype].letsQueueCut;
    });
    if (firstGusIdx >= 0) {
      state.waitingQueueIds.splice(firstGusIdx, 0, party.id);
    } else {
      state.waitingQueueIds.push(party.id);
    }
  }
  syncQueueSlotTargets(state);
}

export function removeFromWaitingQueue(state: GameState, partyId: string): void {
  const idx = state.waitingQueueIds.indexOf(partyId);
  if (idx >= 0) {
    state.waitingQueueIds.splice(idx, 1);
    syncQueueSlotTargets(state);
  }
  if (state.selectedPartyId === partyId) {
    state.selectedPartyId = null;
  }
}

// ============================================================================
// Unified Heart Mutation, Patience Decay & Walkouts
// ============================================================================

export function triggerAngryWalkout(
  state: GameState,
  party: CustomerParty,
  pruneWaitressQueueTarget?: (state: GameState, predicate: (task: QueuedAction) => boolean) => void,
): void {
  if (state.status !== 'active' && state.status !== 'last_call') {
    return;
  }
  if (
    party.state === 'WALKOUT_ANGRY' ||
    party.state === 'PAID_LEAVING' ||
    party.state === 'WALKOUT_JINX'
  ) {
    return;
  }

  const arch = CUSTOMER_ARCHETYPES[party.archetype];
  const doorPos = VENUE_LAYOUTS[state.venueId].stations.doorPos;
  const wasInLine =
    party.state === 'WAITING_IN_LINE' ||
    party.state === 'WAITING_BLUE_HEARTS' ||
    party.state === 'ARRIVING';

  const { signedPenalty } = applyWalkoutPenalty(state, wasInLine ? 'line' : 'seated');

  if (wasInLine) {
    removeFromWaitingQueue(state, party.id);
  } else if (party.assignedTableId) {
    const table = state.tables.find((t) => t.id === party.assignedTableId);
    if (table) {
      const hadFoodOnTable =
        party.state === 'READY_FOR_CHECK' ||
        party.state === 'EATING' ||
        party.coursesRemaining < arch.defaultCourses;

      table.occupiedByPartyId = null;
      table.snackRequestedDishId = null;
      table.rocketShielded = false;
      if (hadFoodOnTable) {
        table.cleanState = 'dirty';
        table.dirtyDishCount = party.size;
      } else {
        table.cleanState = 'clean';
        table.dirtyDishCount = 0;
      }

      if (arch.wrecksTableOnCritical) {
        triggerBaronCrumbTableWreck(state, party, table);
      }

      cleanupOrphanedKitchenOrders(state, table.id, pruneWaitressQueueTarget);
      state.hazards.rocketWarnings = state.hazards.rocketWarnings.filter(
        (w) => w.tableId !== table.id,
      );
    }
    state.hazards.paparazzi = state.hazards.paparazzi.filter((p) => p.targetPartyId !== party.id);
  }

  state.walkouts += 1;
  recordWalkoutForObjective(state, party);

  party.hearts = 0;
  party.isFlashing = false;
  party.hasFlamingEyes = !party.blueHearts;
  party.moodTier = 'flaming';
  endGusChat(state, party);
  startDeparture(state, party, PARTY_WALKOUT_SPEED_PX);
  party.state = 'WALKOUT_ANGRY';
  party.assignedTableId = null;
  party.queueSlot = null;
  party.stateTimer = 0;
  party.stateDuration = 0;
  party.targetPos = { x: doorPos.x, y: doorPos.y };

  state.pendingEvents.push({
    type: 'PARTY_WALKOUT',
    partyId: party.id,
    archetype: party.archetype,
    reason: 'angry',
    pos: { x: party.pos.x, y: party.pos.y },
    penalty: signedPenalty,
    walkoutCount: state.walkouts,
  });

  if (state.walkouts >= state.maxWalkouts) {
    finalizeShift(state, 'max_walkouts');
  }
}

/**
 * Unified heart mutation helper: updates hearts, flashing/flaming flags, moodTier,
 * edge-triggered PARTY_CRITICAL events, Baron Von Crumb triggers, and 0-heart angry walkout.
 * Returns true if the party walked out.
 */
export function applyPartyHeartDelta(
  state: GameState,
  party: CustomerParty,
  delta: number,
  options?: {
    suppressBossAttack?: boolean;
    memberDelta?: (member: PartyMember) => number;
    pruneWaitressQueueTarget?: (state: GameState, predicate: (task: QueuedAction) => boolean) => void;
  },
): boolean {
  if (state.status !== 'active' && state.status !== 'last_call') {
    return false;
  }
  if (
    party.state === 'WALKOUT_ANGRY' ||
    party.state === 'PAID_LEAVING' ||
    party.state === 'WALKOUT_JINX'
  ) {
    return false;
  }

  const prevHearts = party.hearts;
  const prevFlashing = party.isFlashing;
  const prevFlaming = party.hasFlamingEyes;

  if (party.members) {
    // The first guest to run out of patience takes the group home. Compute
    // thresholds and walkout events once after updating all the seats.
    let lowest = Infinity;
    for (const guest of party.members) {
      const change = options?.memberDelta?.(guest) ?? delta;
      guest.hearts = Math.max(0, Math.min(guest.maxHearts, guest.hearts + change));
      lowest = Math.min(lowest, guest.hearts);
    }
    party.hearts = lowest;
  } else {
    party.hearts = Math.max(0, Math.min(party.maxHearts, party.hearts + delta));
  }
  party.isFlashing = !party.blueHearts && party.hearts <= FLASH_HEART_THRESHOLD;
  party.hasFlamingEyes = !party.blueHearts && party.hearts <= FLAMING_EYES_HEART_THRESHOLD;
  party.moodTier = computeMoodTier(party.hearts, party.blueHearts, party.sootheSparkleTimer);

  // Edge-triggered critical alerts (never per-tick spam)
  if (!party.blueHearts && party.hearts > 0) {
    if (!prevFlashing && party.isFlashing) {
      state.pendingEvents.push({
        type: 'PARTY_CRITICAL',
        partyId: party.id,
        pos: { x: party.pos.x, y: party.pos.y },
        flamingEyes: false,
      });
    }
    if (!prevFlaming && party.hasFlamingEyes) {
      state.pendingEvents.push({
        type: 'PARTY_CRITICAL',
        partyId: party.id,
        pos: { x: party.pos.x, y: party.pos.y },
        flamingEyes: true,
      });
    }
  }

  // VIP Baron Von Crumb heart-loss triggers (only while seated)
  const arch = CUSTOMER_ARCHETYPES[party.archetype];
  if (party.hearts < prevHearts && party.assignedTableId !== null) {
    if (
      arch.triggersBossAttacks &&
      !options?.suppressBossAttack &&
      party.hearts > 0 &&
      ((prevHearts > 2.0 && party.hearts <= 2.0) || (prevHearts > 1.0 && party.hearts <= 1.0))
    ) {
      spawnVipBossAttack(state, party);
    }

    if (
      arch.wrecksTableOnCritical &&
      prevHearts > BARON_CRUMB_WRECK_HEART_THRESHOLD &&
      party.hearts <= BARON_CRUMB_WRECK_HEART_THRESHOLD
    ) {
      const table = state.tables.find((t) => t.id === party.assignedTableId);
      if (table) {
        triggerBaronCrumbTableWreck(state, party, table);
      }
    }
  }

  // Walkout at 0 hearts
  if (party.hearts <= 0) {
    const canWalkOut =
      party.state === 'WAITING_IN_LINE' ||
      party.state === 'WAITING_BLUE_HEARTS' ||
      party.state === 'WALKING_TO_TABLE' ||
      isActivelySeated(party);
    if (canWalkOut) {
      triggerAngryWalkout(state, party, options?.pruneWaitressQueueTarget);
      return true;
    }
  }

  return false;
}

// ============================================================================
// Wave Spawning (Career & Endless)
// ============================================================================

function spawnPartyEntity(
  state: GameState,
  params: {
    archetype: CustomerArchetypeId;
    partySize: number;
    colors: SeatColor[];
    requestsSnack: boolean;
  },
): CustomerParty {
  const arch = CUSTOMER_ARCHETYPES[params.archetype];
  const venue = VENUES[state.venueId];
  const doorPos = VENUE_LAYOUTS[state.venueId].stations.doorPos;

  const snackEnabled =
    state.mode === 'career'
      ? Boolean(getLevelById(state.levelId)?.enableSnackOrders)
      : ENDLESS_LEVELS[state.venueId].enableSnackOrders;
  const wantsSnack = Boolean(
    params.requestsSnack && params.archetype !== 'kai' &&
      snackEnabled &&
      !arch.coffeeOnly &&
      !arch.isVip &&
      venue.snackDishId !== null,
  );

  const party: CustomerParty = {
    id: allocateId(state, 'party'),
    archetype: params.archetype,
    isVip: arch.isVip,
    size: params.partySize,
    seatColors: [...params.colors],
    hearts: arch.initialHearts,
    maxHearts: arch.baseHearts,
    blueHearts: arch.startsBlueHearts,
    moodTier: computeMoodTier(arch.initialHearts, arch.startsBlueHearts, 0),
    state: 'ARRIVING',
    stateTimer: 0,
    stateDuration: 0,
    assignedTableId: null,
    queueSlot: null,
    pos: { x: doorPos.x, y: doorPos.y },
    targetPos: { x: doorPos.x, y: doorPos.y },
    facing: 'up',
    coursesRemaining: arch.defaultCourses,
    orderedDishId: null,
    snackRequested: wantsSnack,
    snackRequestedDishId: wantsSnack ? venue.snackDishId : null,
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

  if (state.levelId.startsWith('extreme_')) {
    party.members = assembleParty(party, state.nextWaveIndex, state.guestVenueIndex);
    party.hearts = Math.min(...party.members.map(m => m.hearts));
    party.moodTier = computeMoodTier(party.hearts, party.blueHearts, 0);
  } else {
    // Carry the rotation forward by the actual number of companions, even
    // when parties reorder in line. Never consume a gameplay random roll.
    const prior = state.parties.at(-1);
    party.companionOffset = prior?.companionOffset !== undefined
      ? prior.companionOffset + companionCount(prior)
      : (getLevelById(state.levelId)?.globalShiftIndex ?? 1) * 5 + state.partiesSpawned;
  }
  state.parties.push(party);
  insertPartyIntoWaitingQueue(state, party);
  state.partiesSpawned += 1;

  state.pendingEvents.push({
    type: 'PARTY_ARRIVED',
    partyId: party.id,
    archetype: party.archetype,
    pos: { x: doorPos.x, y: doorPos.y },
  });

  return party;
}

export function stepWaveSpawner(state: GameState): void {
  if (state.status !== 'active') {
    return;
  }

  if (state.mode === 'career') {
    const level = getLevelById(state.levelId);
    if (!level) return;

    while (state.nextWaveIndex < level.waves.length) {
      if (state.elapsedSec + TIMER_EPS < level.waves[state.nextWaveIndex].delaySec / (state.arrivalPace ?? 1)) {
        break;
      }
      if (state.waitingQueueIds.length >= MAX_QUEUE_SLOTS) {
        break;
      }

      const entry = guestSchedule(level, state.guestVenueIndex).waves[state.nextWaveIndex];
      let colors: SeatColor[];
      if (entry.colors && entry.colors.length === entry.partySize) {
        colors = [...entry.colors];
      } else {
        const pick = pickOne(state.rngState, level.allowedColors);
        state.rngState = pick.nextState;
        colors = Array<SeatColor>(entry.partySize).fill(pick.value);
      }

      spawnPartyEntity(state, {
        archetype: entry.archetype,
        partySize: entry.partySize,
        colors,
        requestsSnack: Boolean(entry.requestsSnack),
      });
      state.nextWaveIndex += 1;
    }
    return;
  }

  // Endless Shift wave generator
  const cfg = ENDLESS_LEVELS[state.venueId];
  if (
    state.elapsedSec + TIMER_EPS >= state.endlessNextSpawnSec &&
    state.waitingQueueIds.length < MAX_QUEUE_SLOTS
  ) {
    const waveNum = Math.floor(state.partiesSpawned / cfg.partiesPerWave) + 1;
    const posInWave = state.partiesSpawned % cfg.partiesPerWave;
    state.endlessWave = waveNum;

    let archetype: CustomerArchetypeId;
    if (
      waveNum % cfg.vipEveryNWaves === 0 &&
      posInWave === Math.floor(cfg.partiesPerWave / 2)
    ) {
      archetype = VENUE_VIP_ARCHETYPE[state.venueId];
    } else {
      let selectedPool = cfg.archetypePoolByWave[0].archetypes;
      for (const tier of cfg.archetypePoolByWave) {
        if (tier.minWave <= waveNum) {
          selectedPool = tier.archetypes;
        }
      }
      // Use the same single RNG draw. Rotate away from recent arrivals and
      // don't stack two three-course diners in a busy room.
      selectedPool = selectedPool.filter(id => guestUnlocked(id, state.guestVenueIndex));
      const recent = state.parties.slice(-2);
      const fresh = selectedPool.filter(id => !recent.some(p => p.archetype === id) &&
        (id !== 'kai' || !state.parties.some(p => p.archetype === 'kai')));
      const aPick = pickOne(state.rngState, fresh.length ? fresh : selectedPool);
      state.rngState = aPick.nextState;
      archetype = aPick.value;
    }

    const arch = CUSTOMER_ARCHETYPES[archetype];
    const maxCap = getMaxTableCapacity(state.venueId);
    const validSizes = arch.allowedPartySizes.filter((s) => s <= maxCap);
    let partySize: number;
    if (arch.isVip || validSizes.length === 1) {
      partySize = validSizes[0] ?? 2;
    } else {
      const sizeWeights = validSizes.map((s) => ({
        item: s,
        weight: s === 2 ? 55 : s === 4 ? 30 : s === 6 ? 10 : 5,
      }));
      const sPick = weightedPick(state.rngState, sizeWeights);
      state.rngState = sPick.nextState;
      partySize = sPick.value;
    }

    const primaryPick = pickOne(state.rngState, cfg.allowedColors);
    state.rngState = primaryPick.nextState;
    let primary = primaryPick.value;
    // Nudge the first Endless arrival and then every fifth party toward
    // an open, painted booth without consuming another roll.
    if (state.partiesSpawned % 5 === 0) {
      const open = state.tables.filter(t => !t.occupiedByPartyId && t.cleanState === 'clean' &&
        t.wreckedTimer <= 0 && t.capacity >= seatsRequired({ archetype, size: partySize }) && t.tableColors[0] != null);
      if (!open.some(t => t.tableColors[0] === primary)) {
        open.sort((a, b) => a.capacity - b.capacity || b.colorStreak - a.colorStreak);
        primary = open[0]?.tableColors[0] ?? primary;
      }
    }

    let colors: SeatColor[];
    const mixedRoll = nextFloat(state.rngState);
    state.rngState = mixedRoll.nextState;
    if (
      waveNum >= 3 &&
      partySize >= 2 &&
      !arch.isVip &&
      cfg.allowedColors.length > 1 &&
      mixedRoll.value < ENDLESS_MIXED_COLOR_PROB
    ) {
      const otherColors = cfg.allowedColors.filter((c) => c !== primary);
      const secPick = pickOne(state.rngState, otherColors);
      state.rngState = secPick.nextState;
      const split = Math.ceil(partySize / 2);
      colors = Array.from({ length: partySize }, (_, idx) =>
        idx < split ? primary : secPick.value,
      );
    } else {
      colors = Array<SeatColor>(partySize).fill(primary);
    }

    const snackRoll = nextFloat(state.rngState);
    state.rngState = snackRoll.nextState;
    const requestsSnack =
      cfg.enableSnackOrders &&
      !arch.coffeeOnly &&
      !arch.isVip &&
      snackRoll.value < ENDLESS_SNACK_REQUEST_PROB;

    spawnPartyEntity(state, {
      archetype,
      partySize,
      colors,
      requestsSnack,
    });

    const interval = Math.max(
      cfg.minSpawnIntervalSec,
      cfg.initialSpawnIntervalSec - (waveNum - 1) * cfg.spawnRampPerWaveSec,
    );
    state.endlessNextSpawnSec = state.elapsedSec + interval;
  }
}

// ============================================================================
// Seating Validation, Color Matching & Preview Helper (Single Source for M5 UI)
// ============================================================================

export function evaluateSeatingPreview(
  state: GameState,
  partyId: string,
  tableId: string,
): SeatingPreviewResult {
  const party = state.parties.find((p) => p.id === partyId);
  const table = state.tables.find((t) => t.id === tableId);
  if (!party || !table) {
    return { canSeat: false, matchedSeats: 0 };
  }
  if (party.state === 'WAITING_BLUE_HEARTS' || party.blueHearts) {
    return { canSeat: false, matchedSeats: 0, rejectReason: 'mopsy_needs_menu' };
  }
  if (party.state !== 'WAITING_IN_LINE') {
    return { canSeat: false, matchedSeats: 0 };
  }
  if (table.wreckedTimer > 0) {
    return { canSeat: false, matchedSeats: 0, rejectReason: 'table_wrecked' };
  }
  if (table.occupiedByPartyId !== null) {
    return { canSeat: false, matchedSeats: 0, rejectReason: 'table_occupied' };
  }
  if (table.cleanState === 'dirty') {
    return { canSeat: false, matchedSeats: 0, rejectReason: 'table_dirty' };
  }
  if (table.capacity < seatsRequired(party)) {
    return { canSeat: false, matchedSeats: 0, rejectReason: 'table_too_small' };
  }

  let matchedSeats = 0;
  let firstMatchedColor: SeatColor | undefined;
  const extra = party.archetype === 'kai' ? adjacentCushion(table) : -1;
  for (let i = 0; i < table.capacity; i++) {
    if (i >= party.size && i !== extra) continue;
    const color = party.seatColors[i] ?? party.seatColors[0];
    if (table.tableColors[i] === color) {
      matchedSeats += 1;
      firstMatchedColor ??= color;
    }
  }
  if (!matchedSeats) return { canSeat: true, matchedSeats };
  const { colorBonus } = previewColorMatch(state, table, matchedSeats);
  return { canSeat: true, matchedSeats, firstMatchedColor, colorBonus };
}

function getSeatRejectMessage(reason: ActionRejectReason): string {
  switch (reason) {
    case 'mopsy_needs_menu':
      return 'Bring Mopsy a Menu from the Podium first!';
    case 'table_wrecked':
      return 'This booth is wrecked — wait for repairs!';
    case 'table_occupied':
      return 'That booth is already occupied!';
    case 'table_dirty':
      return 'Clear the dirty dishes before seating!';
    case 'table_too_small':
      return 'This booth is too small for the party!';
    default:
      return 'Cannot seat party here!';
  }
}

/**
 * Seats a waiting party at a booth (hand-free, non-chain-breaking!).
 * Handles validation, booth painting, mixed-color partial matches, color streak (1..5x),
 * +1.0 color-match heart relief, and Otto/Nook table size preferences.
 */
export function seatParty(state: GameState, partyId: string, tableId: string): boolean {
  const party = state.parties.find((p) => p.id === partyId);
  const table = state.tables.find((t) => t.id === tableId);
  if (!party || !table) {
    if (state.selectedPartyId === partyId) {
      state.selectedPartyId = null;
    }
    return false;
  }

  const preview = evaluateSeatingPreview(state, partyId, tableId);
  if (!preview.canSeat) {
    if (state.selectedPartyId === partyId) {
      state.selectedPartyId = null;
    }
    if (preview.rejectReason) {
      state.pendingEvents.push({
        type: 'ACTION_REJECTED',
        reason: preview.rejectReason,
        targetId: preview.rejectReason === 'mopsy_needs_menu' ? party.id : table.id,
        pos:
          preview.rejectReason === 'mopsy_needs_menu'
            ? { x: party.pos.x, y: party.pos.y }
            : { x: table.pos.x, y: table.pos.y },
        message: party.archetype === 'kai' && preview.rejectReason === 'table_too_small'
          ? 'Kai needs two seats side by side. Choose a 4- or 6-seat booth.'
          : getSeatRejectMessage(preview.rejectReason),
      });
    }
    return false;
  }

  const { matchedSeats, firstMatchedColor } = preview;

  // 2. Paint booth seats (clearing unseated residual slots ONLY on mismatch repaint)
  const extra = party.archetype === 'kai' ? adjacentCushion(table) : -1;
  for (let i = 0; i < table.capacity; i++) {
    if (i < party.size || i === extra) {
      // Paint the two adjacent cushions. The board cannot earn or paint a match.
      table.tableColors[i] = party.seatColors[i] ?? party.seatColors[0];
    } else if (matchedSeats === 0) {
      table.tableColors[i] = null;
    }
  }

  // 3. Award Color Match bonus & heart relief, OR reset streak to 1
  const eventColor = firstMatchedColor ?? party.seatColors[0];
  let colorBonus = 0;
  if (matchedSeats >= 1) {
    const res = awardColorMatch(state, table, matchedSeats, eventColor);
    colorBonus = res.colorBonus;
    party.colorMatchedOnSeat = true;
    party.sootheSparkleTimer = SOOTHE_SPARKLE_DURATION_SEC;
    applyPartyHeartDelta(state, party, COLOR_MATCH_HEART_RELIEF);
  } else {
    table.colorStreak = 1;
    party.colorMatchedOnSeat = false;
  }

  // 4. Move party from waiting queue into WALKING_TO_TABLE
  removeFromWaitingQueue(state, party.id);
  table.occupiedByPartyId = party.id;
  party.assignedTableId = table.id;
  party.state = 'WALKING_TO_TABLE';
  party.stateTimer = 0;
  startSeating(state, party, table);
  party.queueSlot = null;

  state.pendingEvents.push({
    type: 'PARTY_SEATED',
    partyId: party.id,
    tableId: table.id,
    pos: { x: table.pos.x, y: table.pos.y },
    matchedSeats,
    colorStreak: table.colorStreak,
    colorBonus,
    color: eventColor,
  });

  // 5. Otto (dislikes 2-top) & Nook (dislikes 6-top) preference check (strictly after PARTY_SEATED!)
  const arch = CUSTOMER_ARCHETYPES[party.archetype];
  if (party.members) {
    for (const guest of party.members) {
      guest.dislikesBooth = !!CUSTOMER_ARCHETYPES[guest.archetype].dislikedTableSizes?.includes(table.capacity);
    }
    party.tableSizePenaltyActive = party.members.some(m => m.dislikesBooth);
    applyPartyHeartDelta(state, party, 0, {
      // Reaching the booth should leave time to read and place an order, even
      // after a full-room wait. A disliked booth still costs a heart.
      memberDelta: m => Math.max(0, EXTREME_SEATING_FLOOR - m.hearts) -
        (m.dislikesBooth ? TABLE_SIZE_MISMATCH_HEART_PENALTY : 0),
    });
  } else if (arch.dislikedTableSizes?.includes(table.capacity)) {
    party.tableSizePenaltyActive = true;
    applyPartyHeartDelta(state, party, -TABLE_SIZE_MISMATCH_HEART_PENALTY);
  } else {
    party.tableSizePenaltyActive = false;
  }

  return true;
}

// ============================================================================
// Dizzy Interactions With Customers & Tables
// ============================================================================

// Service uniforms speed up hands-on work, and guests looked after quickly
// choose and finish sooner. Chat, spill, and bin timers stay independent.
function briskly(state: GameState, seconds: number) {
  return seconds / (1 + (state.waitress.outfit?.perks.serviceSpeedPct ?? 0) / 100);
}
const serviceTime = (state: GameState) => briskly(state, .25);

function endGusChat(state: GameState, party: CustomerParty): void {
  if (party.chatTimer <= 0) return;
  party.chatTimer = 0;
  if (state.waitress.animState === 'soothe') {
    state.waitress.taskTimer = 0;
    state.waitress.animState = 'idle';
  }
}

function applyGusChatDelayIfNeeded(state: GameState, party: CustomerParty): void {
  const arch = CUSTOMER_ARCHETYPES[party.archetype];
  if (arch.chatDelaySec <= 0 || !party.assignedTableId) return;
  if (
    state.activeBoosts.includes('patient_people') &&
    BOOST_EFFECTS.patient_people.jinxGusChat
  ) {
    return;
  }
  state.waitress.taskTimer = Math.max(state.waitress.taskTimer, arch.chatDelaySec);
  party.chatTimer = arch.chatDelaySec;
  state.waitress.animState = 'soothe';
  state.waitress.vel = { x: 0, y: 0 };
}

/**
 * Delivers a held Menu from Dizzy to a waiting guest (cures Mopsy's blue hearts, rejected by Fizz).
 * 100% chain-safe (DELIVER_MENU is in NON_BREAKING_ACTIONS).
 */
export function deliverMenuToWaitingParty(state: GameState, partyId: string): boolean {
  const party = state.parties.find((p) => p.id === partyId);
  if (!party || (party.state !== 'WAITING_IN_LINE' && party.state !== 'WAITING_BLUE_HEARTS')) {
    return false;
  }

  const menuIdx = state.waitress.hands.findIndex((item) => item.kind === 'MENU');
  if (menuIdx < 0) {
    return false;
  }

  const arch = CUSTOMER_ARCHETYPES[party.archetype];
  if (arch.rejectsMenus) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'fizz_rejects_menu',
      targetId: party.id,
      pos: { x: party.pos.x, y: party.pos.y },
      message: 'Fizz Malone refuses menus — seat him for coffee!',
    });
    // Explicitly DO NOT consume the menu
    return false;
  }

  state.waitress.hands.splice(menuIdx, 1);
  party.choseEarly = true;
  const prevHearts = party.hearts;
  let curedMopsy = false;

  if (party.blueHearts) {
    curedMopsy = true;
    party.blueHearts = false;
    party.state = 'WAITING_IN_LINE';
    party.sootheSparkleTimer = SOOTHE_SPARKLE_DURATION_SEC;
    const curedTarget = Math.max(
      MOPSY_CURED_HEARTS,
      Math.min(party.maxHearts, party.hearts + arch.menuSootheBonus),
    );
    applyPartyHeartDelta(state, party, curedTarget - prevHearts);
  } else {
    party.sootheSparkleTimer = SOOTHE_SPARKLE_DURATION_SEC;
    applyPartyHeartDelta(state, party, arch.menuSootheBonus, {
      memberDelta: m => CUSTOMER_ARCHETYPES[m.archetype].menuSootheBonus,
    });
  }

  state.waitress.animState = 'soothe';
  state.waitress.taskTimer = Math.max(state.waitress.taskTimer, serviceTime(state));
  state.waitress.vel = { x: 0, y: 0 };

  state.pendingEvents.push({
    type: 'SOOTHE_MENU',
    partyId: party.id,
    pos: { x: party.pos.x, y: party.pos.y },
    curedMopsy,
    heartsRestored: Math.max(0, party.hearts - prevHearts),
  });

  return true;
}

function takeTableOrder(state: GameState, table: TableState, party: CustomerParty) {
  const venueDishes = MAIN_DISHES_BY_VENUE[state.venueId];
  const remaining = party.archetype === 'kai'
    ? venueDishes.filter(dish => !party.previousCourses?.includes(dish.id)) : venueDishes;
  const pick = pickOne(state.rngState, remaining.length ? remaining : venueDishes);
  state.rngState = pick.nextState;
  const dish = pick.value;

  party.orderedDishId = dish.id;
  if (party.members) recordMeals(party.members, venueDishes, dish.id);
  party.state = 'WAITING_FOR_FOOD';
  party.stateTimer = 0;
  party.stateDuration = 0;
  party.sootheSparkleTimer = SOOTHE_SPARKLE_DURATION_SEC;

  state.waitress.hands.push({
    kind: 'ORDER_TICKET',
    tableId: table.id,
    dishId: dish.id,
    tableNumber: table.tableNumber,
  });

  applyPartyHeartDelta(state, party, ORDER_TAKEN_HEART_RELIEF);
  const award = awardChainableAction(state, 'TAKE_ORDER');
  serveInSpotlight(state, table);

  state.waitress.animState = 'scribble';
  state.waitress.taskTimer = Math.max(state.waitress.taskTimer, serviceTime(state));
  state.waitress.vel = { x: 0, y: 0 };

  state.pendingEvents.push({
    type: 'ORDER_TAKEN',
    partyId: party.id,
    tableId: table.id,
    dishId: dish.id,
    pos: { x: table.pos.x, y: table.pos.y },
    points: award.totalPoints,
    chainStreak: award.streak,
  });

  applyGusChatDelayIfNeeded(state, party);
}

/** Award service once the final tray reaches the booth. */
export function deliverDishToTable(
  state: GameState,
  table: TableState,
  party: CustomerParty,
  dishId: string,
  viaSlingshot: boolean,
): boolean {
  if (party.state !== 'WAITING_FOR_FOOD') {
    return false;
  }

  if (!viaSlingshot) {
    const idx = state.waitress.hands.findIndex(
      (item) => item.kind === 'COOKED_DISH' && item.tableId === table.id,
    );
    if (idx < 0) return false;
    state.waitress.hands = state.waitress.hands.filter(h =>
      h.kind !== 'COOKED_DISH' || h.tableId !== table.id);
  }

  if (party.members) {
    // Give each diner the food bonus on arrival, once. The table only
    // enters EATING and scores the chain after its last tray.
    applyPartyHeartDelta(state, party, 0, {
      memberDelta: m => m.meal === 'carried' || (viaSlingshot && m.meal === 'ordered')
        ? FOOD_DELIVERED_HEART_RELIEF : 0,
    });
    for (const guest of party.members) {
      if (guest.meal === 'carried' || viaSlingshot) guest.meal = 'served';
    }
    if (party.members.some(m => m.meal !== 'served')) {
      party.sootheSparkleTimer = SOOTHE_SPARKLE_DURATION_SEC;
      state.waitress.animState = 'serve';
      state.waitress.taskTimer = serviceTime(state);
      state.waitress.vel = { x: 0, y: 0 };
      return true;
    }
  }

  const arch = CUSTOMER_ARCHETYPES[party.archetype];
  party.coursesRemaining = Math.max(0, party.coursesRemaining - 1);
  if (party.archetype === 'kai') party.previousCourses = [...(party.previousCourses ?? []), dishId];
  party.orderedDishId = party.orderedDishId ?? dishId;
  party.state = 'EATING';
  party.stateTimer = 0;
  party.stateDuration = briskly(state, arch.eatDurationSec);
  party.eatProgress = 0;
  party.sootheSparkleTimer = SOOTHE_SPARKLE_DURATION_SEC;

  if (!party.members) applyPartyHeartDelta(state, party, FOOD_DELIVERED_HEART_RELIEF);
  const award = awardChainableAction(state, 'DELIVER_FOOD');
  serveInSpotlight(state, table);

  state.pendingEvents.push({
    type: 'DISH_SERVED',
    partyId: party.id,
    tableId: table.id,
    dishId,
    pos: { x: table.pos.x, y: table.pos.y },
    points: award.totalPoints,
    chainStreak: award.streak,
  });

  if (arch.triggersBossAttacks) {
    spawnVipBossAttack(state, party);
  }

  if (!viaSlingshot) {
    state.waitress.animState = 'serve';
    state.waitress.taskTimer = Math.max(state.waitress.taskTimer, serviceTime(state));
    state.waitress.vel = { x: 0, y: 0 };
    applyGusChatDelayIfNeeded(state, party);
  }

  return true;
}

export function clearDirtyTable(state: GameState, table: TableState): boolean {
  if (table.cleanState !== 'dirty' || table.occupiedByPartyId !== null) {
    return false;
  }
  if (state.waitress.hands.length >= state.waitress.maxHands) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'hands_full',
      targetId: table.id,
      pos: { x: table.pos.x, y: table.pos.y },
      message: 'Hands full — clear dishes next!',
    });
    return false;
  }

  state.waitress.hands.push({
    kind: 'DIRTY_DISHES',
    tableId: table.id,
    dishCount: Math.max(1, table.dirtyDishCount),
  });
  table.cleanState = 'clean';
  table.dirtyDishCount = 0;

  const award = awardChainableAction(state, 'CLEAR_DISHES');
  state.waitress.animState = 'serve';
  state.waitress.taskTimer = Math.max(state.waitress.taskTimer, serviceTime(state));
  state.waitress.vel = { x: 0, y: 0 };

  state.pendingEvents.push({
    type: 'DISHES_CLEARED',
    tableId: table.id,
    pos: { x: table.pos.x, y: table.pos.y },
    points: award.totalPoints,
    chainStreak: award.streak,
  });

  return true;
}

/**
 * Executes Dizzy's interaction upon arriving at a booth.
 * Follows the exact harmonized priority order and supports double-tap Check+Bus gracefully.
 */
export function interactWithTable(
  state: GameState,
  tableId: string,
  doubleTapBus: boolean = false,
): boolean {
  const table = state.tables.find((t) => t.id === tableId);
  if (!table) return false;

  // 1. Unoccupied wrecked table rejects with table_wrecked (occupied wrecked table still allows serving Baron Von Crumb!)
  if (table.wreckedTimer > 0 && table.occupiedByPartyId === null) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'table_wrecked',
      targetId: table.id,
      pos: { x: table.pos.x, y: table.pos.y },
      message: 'This booth is wrecked — wait for repairs!',
    });
    return false;
  }

  // 2. Unoccupied dirty table -> CLEAR_DISHES
  if (table.occupiedByPartyId === null) {
    if (table.cleanState === 'dirty') {
      return clearDirtyTable(state, table);
    }
    return false;
  }

  const party = state.parties.find((p) => p.id === table.occupiedByPartyId);
  if (!party) return false;

  const arch = CUSTOMER_ARCHETYPES[party.archetype];
  const doorPos = VENUE_LAYOUTS[state.venueId].stations.doorPos;

  // 3. Check Ready -> PICK_UP_CHECK (hand-free!), plus optional double-tap CLEAR_DISHES
  if (party.state === 'READY_FOR_CHECK') {
    const award = awardCheckCollected(state, party);
    serveInSpotlight(state, table);
    state.partiesServed += 1;
    recordPartyServedForObjective(state, party);

    // Clear any lingering Paparazzi for this guest
    state.hazards.paparazzi = state.hazards.paparazzi.filter((p) => p.targetPartyId !== party.id);

    table.occupiedByPartyId = null;
    table.cleanState = 'dirty';
    table.dirtyDishCount = party.size;
    table.snackRequestedDishId = null;

    endGusChat(state, party);
    startDeparture(state, party, PARTY_LEAVE_SPEED_PX);
    party.state = 'PAID_LEAVING';
    party.assignedTableId = null;
    party.stateTimer = 0;
    party.stateDuration = 0;
    party.targetPos = { x: doorPos.x, y: doorPos.y };

    state.waitress.animState = 'serve';
    state.waitress.taskTimer = Math.max(state.waitress.taskTimer, serviceTime(state));
    state.waitress.vel = { x: 0, y: 0 };

    state.pendingEvents.push({
      type: 'CHECK_COLLECTED',
      partyId: party.id,
      tableId: table.id,
      pos: { x: table.pos.x, y: table.pos.y },
      points: award.totalPoints,
      tipCoins: award.tipCoins,
      ...(award.extraTip ? { extraTip: award.extraTip } : {}),
      chainStreak: award.chainStreak,
    });

    if (doubleTapBus) {
      if (table.wreckedTimer > 0) {
        state.pendingEvents.push({
          type: 'ACTION_REJECTED',
          reason: 'table_wrecked',
          targetId: table.id,
          pos: { x: table.pos.x, y: table.pos.y },
          message: 'Booth is wrecked — clear dishes once repaired!',
        });
      } else {
        // Attempt immediate busing; emits 'hands_full' gracefully if full WITHOUT rolling back check!
        clearDirtyTable(state, table);
      }
    }
    return true;
  }

  // 4. Food Delivery (WAITING_FOR_FOOD + matching COOKED_DISH)
  if (party.state === 'WAITING_FOR_FOOD' && (!arch.coffeeOnly || party.members)) {
    const matchingDish = state.waitress.hands.find(
      (item): item is Extract<typeof item, { kind: 'COOKED_DISH' }> =>
        item.kind === 'COOKED_DISH' && item.tableId === table.id,
    );
    if (matchingDish) {
      return deliverDishToTable(state, table, party, matchingDish.dishId, false);
    }
  }

  // 5. Fizz Malone Coffee Order (READY_TO_ORDER + coffeeOnly)
  if (party.state === 'READY_TO_ORDER' && arch.coffeeOnly) {
    const coffeeIdx = state.waitress.hands.findIndex((item) => item.kind === 'COFFEE_CUP');
    if (coffeeIdx < 0) {
      state.pendingEvents.push({
        type: 'ACTION_REJECTED',
        reason: 'station_not_ready',
        targetId: table.id,
        pos: { x: table.pos.x, y: table.pos.y },
        message: 'Fizz wants hot Coffee from the brewer!',
      });
      return false;
    }

    state.waitress.hands.splice(coffeeIdx, 1);
    party.orderedCoffeeOnTable = true;
    // A mixed table completes its first round when the food arrives.
    const takeCompanionOrder = needsCompanionTicket(party);
    if (!takeCompanionOrder) {
      party.coursesRemaining = Math.max(0, party.coursesRemaining - 1);
      if (party.members?.[0]) {
        party.members[0].meal = 'served';
        party.members[0].dishId = 'diner_coffee';
      }
    }
    party.state = 'EATING';
    party.stateTimer = 0;
    party.stateDuration = briskly(state, arch.eatDurationSec);
    party.eatProgress = 0;
    party.sootheSparkleTimer = SOOTHE_SPARKLE_DURATION_SEC;

    applyPartyHeartDelta(state, party, arch.coffeeSootheBonus);
    const award = awardChainableAction(state, 'DELIVER_DRINK_OR_DESSERT');
    serveInSpotlight(state, table);
    recordCoffeeServedForObjective(state);

    state.waitress.animState = 'serve';
    state.waitress.taskTimer = Math.max(state.waitress.taskTimer, serviceTime(state));
    state.waitress.vel = { x: 0, y: 0 };

    state.pendingEvents.push({
      type: 'SNACK_OR_COFFEE_ORDER_SERVED',
      partyId: party.id,
      tableId: table.id,
      kind: 'coffee',
      pos: { x: table.pos.x, y: table.pos.y },
      points: award.totalPoints,
      chainStreak: award.streak,
    });
    if (takeCompanionOrder) takeTableOrder(state, table, party);
    return true;
  }

  // 6. Snack / Dessert Delivery (snackRequested + SNACK_PLATE)
  if (party.snackRequested && !party.snackServed && isActivelySeated(party)) {
    const snackIdx = state.waitress.hands.findIndex((item) => item.kind === 'SNACK_PLATE');
    if (snackIdx >= 0) {
      state.waitress.hands.splice(snackIdx, 1);
      party.snackServed = true;
      party.snackRequested = false;
      table.snackRequestedDishId = null;
      party.sootheSparkleTimer = SOOTHE_SPARKLE_DURATION_SEC;

      applyPartyHeartDelta(state, party, FOOD_DELIVERED_HEART_RELIEF);
      const award = awardChainableAction(state, 'DELIVER_DRINK_OR_DESSERT');
      serveInSpotlight(state, table);
      recordSnackServedForObjective(state);

      state.waitress.animState = 'serve';
      state.waitress.taskTimer = Math.max(state.waitress.taskTimer, serviceTime(state));
      state.waitress.vel = { x: 0, y: 0 };

      state.pendingEvents.push({
        type: 'SNACK_OR_COFFEE_ORDER_SERVED',
        partyId: party.id,
        tableId: table.id,
        kind: 'snack',
        pos: { x: table.pos.x, y: table.pos.y },
        points: award.totalPoints,
        chainStreak: award.streak,
      });

      if (arch.triggersBossAttacks) {
        spawnVipBossAttack(state, party);
      }
      applyGusChatDelayIfNeeded(state, party);
      return true;
    }
  }

  // 7. Take Order (READY_TO_ORDER + non-Fizz)
  if (party.state === 'READY_TO_ORDER' && !arch.coffeeOnly) {
    if (state.waitress.hands.length < state.waitress.maxHands) {
      takeTableOrder(state, table, party);
      return true;
    }

    // If hands are full AND not holding coffee to soothe/free a hand, reject hands_full
    if (!state.waitress.hands.some((item) => item.kind === 'COFFEE_CUP')) {
      state.pendingEvents.push({
        type: 'ACTION_REJECTED',
        reason: 'hands_full',
        targetId: table.id,
        pos: { x: table.pos.x, y: table.pos.y },
        message: 'Dizzy’s hands are full!',
      });
      return false;
    }
    // Otherwise fall through to step 8 to deliver soothing coffee and free a hand!
  }

  // 8. Soothing Coffee (non-Fizz seated party + COFFEE_CUP, chain-safe!)
  if (!arch.coffeeOnly && isActivelySeated(party)) {
    const coffeeIdx = state.waitress.hands.findIndex((item) => item.kind === 'COFFEE_CUP');
    if (coffeeIdx >= 0) {
      state.waitress.hands.splice(coffeeIdx, 1);
      const prevHearts = party.hearts;
      if (party.archetype === 'freya') party.servedHotCoffee = true;
      party.sootheSparkleTimer = SOOTHE_SPARKLE_DURATION_SEC;
      applyPartyHeartDelta(state, party, arch.coffeeSootheBonus, {
        memberDelta: m => CUSTOMER_ARCHETYPES[m.archetype].coffeeSootheBonus,
      });
      recordCoffeeServedForObjective(state);

      state.waitress.animState = 'soothe';
      state.waitress.taskTimer = Math.max(state.waitress.taskTimer, serviceTime(state));
      state.waitress.vel = { x: 0, y: 0 };

      state.pendingEvents.push({
        type: 'SOOTHE_COFFEE',
        partyId: party.id,
        tableId: table.id,
        pos: { x: table.pos.x, y: table.pos.y },
        heartsRestored: Math.max(0, party.hearts - prevHearts),
      });

      if (arch.triggersBossAttacks) {
        spawnVipBossAttack(state, party);
      }
      applyGusChatDelayIfNeeded(state, party);
      return true;
    }
  }

  // 9. Explicit mismatch rejection feedback
  if (state.waitress.hands.some((item) => item.kind === 'COOKED_DISH' && item.tableId !== table.id)) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'wrong_table',
      targetId: table.id,
      pos: { x: table.pos.x, y: table.pos.y },
      message: 'That dish belongs to another table!',
    });
    return false;
  }

  if (state.waitress.hands.some((item) => item.kind === 'SNACK_PLATE') && !party.snackRequested) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'no_snack_requested',
      targetId: table.id,
      pos: { x: table.pos.x, y: table.pos.y },
      message: 'This booth did not request a snack!',
    });
    return false;
  }

  return false;
}

/**
 * Instant non-disruptive interrupt catching Jinx mid-escape.
 * NEVER modifies Dizzy's queue/position or actionChain!
 */
export function catchEscapingSkip(state: GameState, partyId: string): boolean {
  const party = state.parties.find((p) => p.id === partyId && p.state === 'JINX_ESCAPING');
  if (!party) {
    return false;
  }

  const doorPos = VENUE_LAYOUTS[state.venueId].stations.doorPos;
  const award = awardSkipCaught(state, party);
  state.partiesServed += 1;
  recordPartyServedForObjective(state, party);

  startDeparture(state, party, PARTY_LEAVE_SPEED_PX);
  party.state = 'PAID_LEAVING';
  party.stateTimer = 0;
  party.stateDuration = 0;
  party.targetPos = { x: doorPos.x, y: doorPos.y };

  state.pendingEvents.push({
    type: 'JINX_CAUGHT',
    partyId: party.id,
    pos: { x: party.pos.x, y: party.pos.y },
    points: award.totalPoints,
    tipCoins: award.tipCoins,
  });

  return true;
}

// ============================================================================
// Per-Substep Customer FSM Tick (All 13 PartyStates)
// ============================================================================

export function stepCustomers(
  state: GameState,
  dt: number,
  pruneWaitressQueueTarget?: (state: GameState, predicate: (task: QueuedAction) => boolean) => void,
): void {
  const doorPos = VENUE_LAYOUTS[state.venueId].stations.doorPos;
  const toRemove = new Set<string>();

  for (const party of state.parties) {
    if (state.status !== 'active' && state.status !== 'last_call') {
      break;
    }

    // Auxiliary timers
    const nextAnnoyed = party.jukeboxAnnoyedTimer - dt;
    party.jukeboxAnnoyedTimer = nextAnnoyed <= TIMER_EPS ? 0 : nextAnnoyed;
    const prevSparkle = party.sootheSparkleTimer;
    const nextSparkle = party.sootheSparkleTimer - dt;
    party.sootheSparkleTimer = nextSparkle <= TIMER_EPS ? 0 : nextSparkle;
    const nextChat = party.chatTimer - dt;
    party.chatTimer = nextChat <= TIMER_EPS ? 0 : nextChat;
    if (prevSparkle > 0 && party.sootheSparkleTimer === 0) {
      party.moodTier = computeMoodTier(party.hearts, party.blueHearts, 0);
    }

    const arch = CUSTOMER_ARCHETYPES[party.archetype];

    if (party.slipRemaining) continue;
    switch (party.state) {
      case 'ARRIVING': {
        const res = moveToward(party.pos, party.targetPos, PARTY_ARRIVE_SPEED_PX * dt);
        party.facing = computeFacing(res.dx, res.dy, 'up');
        party.stateTimer += dt;
        if (res.dist <= ARRIVAL_SNAP_RADIUS_PX) {
          party.pos.x = party.targetPos.x;
          party.pos.y = party.targetPos.y;
          party.facing = 'right';
          party.stateTimer = 0;
          party.stateDuration = 0;
          party.state = party.blueHearts ? 'WAITING_BLUE_HEARTS' : 'WAITING_IN_LINE';
        }
        break;
      }

      case 'WAITING_BLUE_HEARTS':
      case 'WAITING_IN_LINE': {
        if (Math.hypot(party.pos.x - party.targetPos.x, party.pos.y - party.targetPos.y) > 0.5) {
          moveToward(party.pos, party.targetPos, PARTY_QUEUE_SLIDE_SPEED_PX * dt);
        }
        party.facing = 'right';
        party.stateTimer += dt;
        const rate = party.members ? 0 : computeLineDecayRate(state, party);
        applyPartyHeartDelta(state, party, -rate * dt, {
          pruneWaitressQueueTarget,
          memberDelta: party.members ? m => -computeLineDecayRate(state, party, m) * dt : undefined,
        });
        break;
      }

      case 'WALKING_TO_TABLE': {
        party.stateTimer += dt;
        if (updateWalk(party)) {
          party.walk = undefined;
          party.facing = 'down';
          party.stateTimer = 0;
          const table = state.tables.find(t => t.id === party.assignedTableId);
          if (table) {
            party.pos = { ...table.pos };
            party.targetPos = { ...table.pos };
          }
          if (table && party.snackRequested && !party.snackServed) {
            table.snackRequestedDishId = party.snackRequestedDishId;
          }

          if (arch.readDurationSec <= 0 || arch.coffeeOnly) {
            party.state = 'READY_TO_ORDER';
            party.stateDuration = 0;
            party.readProgress = 1;
          } else {
            party.state = 'READING_MENU';
            party.stateDuration = briskly(state, arch.readDurationSec * (party.choseEarly ? EARLY_MENU_READ_SHARE : 1));
            party.choseEarly = undefined;
            party.readProgress = 0;
          }
        }
        break;
      }

      case 'READING_MENU': {
        party.stateTimer += dt;
        party.readProgress = Math.min(1, party.stateTimer / Math.max(0.1, party.stateDuration));
        if (party.stateTimer + TIMER_EPS >= party.stateDuration) {
          party.state = 'READY_TO_ORDER';
          party.stateTimer = 0;
          party.stateDuration = 0;
          party.readProgress = 1;
          const table = party.assignedTableId
            ? state.tables.find((t) => t.id === party.assignedTableId)
            : undefined;
          if (table && party.snackRequested && !party.snackServed) {
            table.snackRequestedDishId = party.snackRequestedDishId;
          }
        }
        break;
      }

      case 'READY_TO_ORDER':
      case 'WAITING_FOR_FOOD':
      case 'READY_FOR_CHECK': {
        party.stateTimer += dt;
        const rate = party.members ? 0 : computeSeatedDecayRate(state, party);
        applyPartyHeartDelta(state, party, -rate * dt, {
          pruneWaitressQueueTarget,
          memberDelta: party.members ? m => -computeSeatedDecayRate(state, party, m) * dt : undefined,
        });
        break;
      }

      case 'EATING': {
        party.stateTimer += dt;
        party.eatProgress = Math.min(1, party.stateTimer / Math.max(0.1, party.stateDuration));
        if (party.stateTimer + TIMER_EPS >= party.stateDuration) {
          party.eatProgress = 1;
          party.orderedCoffeeOnTable = false;
          party.orderedDishId = null;
          for (const m of party.members ?? []) {
            m.meal = 'choosing';
            m.dishId = null;
          }
          party.stateTimer = 0;
          party.stateDuration = 0;

          const table = party.assignedTableId
            ? state.tables.find((t) => t.id === party.assignedTableId)
            : undefined;
          const tableId = table?.id ?? party.assignedTableId ?? '';
          const eventPos = table
            ? { x: table.pos.x, y: table.pos.y }
            : { x: party.pos.x, y: party.pos.y };

          if (party.coursesRemaining > 0) {
            party.state = 'READY_TO_ORDER';
            state.pendingEvents.push({
              type: 'PARTY_FINISHED_EATING',
              partyId: party.id,
              tableId,
              pos: eventPos,
              nextState: 'READY_TO_ORDER',
            });
          } else if (arch.escapesAfterEating) {
            // Jinx bolts toward the door!
            party.snackRequested = false;
            if (table) {
              table.occupiedByPartyId = null;
              table.cleanState = 'dirty';
              table.dirtyDishCount = party.size;
              table.snackRequestedDishId = null;
            }
            startDeparture(state, party, PARTY_WALKOUT_SPEED_PX, JINX_ESCAPE_DURATION_SEC);
            party.assignedTableId = null;
            party.state = 'JINX_ESCAPING';
            party.stateDuration = JINX_ESCAPE_DURATION_SEC;
            party.escapeProgress = 0;
            party.targetPos = { x: doorPos.x, y: doorPos.y };

            state.pendingEvents.push({
              type: 'PARTY_FINISHED_EATING',
              partyId: party.id,
              tableId,
              pos: eventPos,
              nextState: 'JINX_ESCAPING',
            });
          } else {
            party.snackRequested = false;
            if (table) {
              table.snackRequestedDishId = null;
            }
            party.state = 'READY_FOR_CHECK';
            state.pendingEvents.push({
              type: 'PARTY_FINISHED_EATING',
              partyId: party.id,
              tableId,
              pos: eventPos,
              nextState: 'READY_FOR_CHECK',
            });
          }
        }
        break;
      }

      case 'JINX_ESCAPING': {
        const duration = party.stateDuration > 0 ? party.stateDuration : JINX_ESCAPE_DURATION_SEC;
        if (!party.walk) startDeparture(state, party, PARTY_WALKOUT_SPEED_PX, duration);
        party.stateTimer += dt;
        updateWalk(party);
        party.escapeProgress = Math.min(1, party.stateTimer / duration);

        if (party.stateTimer + TIMER_EPS >= duration) {
          party.pos.x = doorPos.x;
          party.pos.y = doorPos.y;
          party.escapeProgress = 1;
          party.state = 'WALKOUT_JINX';
          party.stateTimer = 0;
          party.stateDuration = WALKOUT_JINX_LINGER_SEC;

          const { signedPenalty } = applyWalkoutPenalty(state, 'jinx_escaped');
          state.walkouts += 1;
          recordWalkoutForObjective(state, party);

          state.pendingEvents.push({
            type: 'PARTY_WALKOUT',
            partyId: party.id,
            archetype: party.archetype,
            reason: 'jinx_escaped',
            pos: { x: party.pos.x, y: party.pos.y },
            penalty: signedPenalty,
            walkoutCount: state.walkouts,
          });

          if (state.walkouts >= state.maxWalkouts) {
            finalizeShift(state, 'max_walkouts');
          }
        }
        break;
      }

      case 'PAID_LEAVING':
      case 'WALKOUT_ANGRY': {
        if (!party.walk) startDeparture(state, party,
          party.state === 'PAID_LEAVING' ? PARTY_LEAVE_SPEED_PX : PARTY_WALKOUT_SPEED_PX);
        party.stateTimer += dt;
        if (updateWalk(party)) toRemove.add(party.id);
        break;
      }

      case 'WALKOUT_JINX': {
        party.stateTimer += dt;
        if (party.stateTimer + TIMER_EPS >= WALKOUT_JINX_LINGER_SEC) {
          toRemove.add(party.id);
        }
        break;
      }
    }
  }

  if (toRemove.size > 0) {
    state.parties = state.parties.filter((p) => !toRemove.has(p.id));
  }

  if (state.status === 'active' || state.status === 'last_call') {
    syncLiveObjectiveState(state);
  }
}
