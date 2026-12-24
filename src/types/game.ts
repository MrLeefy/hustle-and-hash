// Wave-0 Frozen Contract — Layer 2 (imports from ./entities and ./levels only, 100% pure types).

import type {
  ActionChainState,
  BombableStationId,
  BoostId,
  CarryItem,
  ChainableActionType,
  ColorChainState,
  CustomerArchetypeId,
  CustomerParty,
  Wardrobe,
  Styles,
  ShiftOutfit,
  FacingDir,
  WaitressAnimState,
  WaitressState,
  HatId,
  HazardState,
  HelperBotState,
  HelperKind,
  KitchenState,
  MoodTier,
  PaparazziHazard,
  PartyState,
  PassSlotState,
  QueuedAction,
  RocketWarningHazard,
  RoomFeatureKind,
  RoomFeatureState,
  SeatColor,
  SpillHazard,
  StationStates,
  StoveSlotState,
  TableCapacity,
  TableCleanState,
  TableState,
  Vec2,
  VenueId,
  VipBossAttackHazard,
  VipBossAttackKind,
} from './entities';
import type {
  ObjectiveType,
  VenueDecorSelection,
  VenueUpgrades,
} from './levels';

export type { ObjectiveType } from './levels';

export type GameMode = 'career' | 'endless';

export type GameStatus = 'intro' | 'active' | 'paused' | 'last_call' | 'won' | 'lost';

export type ShiftFailReason =
  | 'too_many_walkouts'
  | 'score_too_low'
  | 'objective_failed'
  | 'endless_lives_depleted';

export interface ObjectiveState {
  type: ObjectiveType;
  label: string;
  target: number;
  current: number;
  completed: boolean;
  failed: boolean;
  vipArchetype?: CustomerArchetypeId;
}

/**
 * Itemized end-of-shift score breakdown for the printed Paper Guest Check receipt.
 * Convention: walkoutPenalties is a NON-NEGATIVE deduction magnitude
 * (totalScore = Math.max(0, sumPositive - walkoutPenalties); rendered as "-$N").
 */
export interface ScoreBreakdown {
  orderPoints: number;
  deliveryPoints: number;
  snackAndDrinkPoints: number;
  checkAndTipPoints: number;
  busPoints: number;
  colorBonusPoints: number;
  actionChainBonusPoints: number;
  hazardBonusPoints: number;
  walkoutPenalties: number;
  totalScore: number;
}

export interface ShiftResult {
  levelId: string;
  venueId: VenueId;
  mode: GameMode;
  won: boolean;
  failReason: ShiftFailReason | null;
  starsEarned: 0 | 1 | 2 | 3;
  score: number;
  breakdown: ScoreBreakdown;
  coinsFromTips: number;
  coinsFromStarBonus: number;
  totalCoinsEarned: number;
  partiesServed: number;
  walkouts: number;
  colorMatches: number;
  maxActionChain: number;
  wavesCleared: number;
  elapsedSec: number;
  objectiveCompleted: boolean;
  objectiveLabel: string;
}

/** Complete player input command union (PROJECT.md § Interface Contracts #3). */
export type GameAction =
  | { type: 'START_SHIFT' }
  | { type: 'TAP_FLOOR'; pos: Vec2; tableId?: string }
  | { type: 'SELECT_WAITING_PARTY'; partyId: string | null }
  | { type: 'SEAT_PARTY'; partyId: string; tableId: string }
  | { type: 'TAP_TABLE'; tableId: string; doubleTap?: boolean }
  | { type: 'TAP_ORDER_WHEEL' }
  | { type: 'TAP_PASS_SLOT'; slotIndex: number }
  | { type: 'TAP_COFFEE_STATION' }
  | { type: 'TAP_PODIUM' }
  | { type: 'TAP_JUKEBOX' }
  | { type: 'TAP_SNACK_STATION' }
  | { type: 'TAP_DISH_BIN' }
  | { type: 'TAP_WAITING_PARTY'; partyId: string }
  | { type: 'TAP_SPILL'; spillId: string }
  | { type: 'TAP_JINX_ESCAPING'; partyId: string }
  | { type: 'TAP_PAPARAZZI'; paparazziId: string }
  | { type: 'TAP_BOSS_ATTACK'; attackId: string }
  | { type: 'TAP_ROCKET_WARNING'; rocketId: string }
  | { type: 'TAP_ROOM_FEATURE' }
  | { type: 'CANCEL_QUEUE_INDEX'; index: number }
  | { type: 'CLEAR_QUEUE' }
  | { type: 'SET_PAUSED'; paused: boolean }
  | { type: 'SET_SPEED'; speed: 1 | 1.5 };

export type ActionRejectReason =
  | 'table_too_small'
  | 'table_occupied'
  | 'table_dirty'
  | 'table_wrecked'
  | 'mopsy_needs_menu'
  | 'fizz_rejects_menu'
  | 'hands_full'
  | 'station_not_ready'
  | 'station_disabled'
  | 'queue_full'
  | 'wrong_table'
  | 'no_snack_requested'
  | 'jukebox_empty_line';

/**
 * Discriminated union of all simulation events emitted during dispatch/step.
 * Consumed by BOTH AudioController.handleGameEvents (all 18 SFX) and
 * GameCanvasRenderer.pushEvents (popups, flying coins, particles, fizz).
 */
export type GameEvent =
  | { type: 'PARTY_ARRIVED'; partyId: string; archetype: CustomerArchetypeId; pos: Vec2 }
  | {
      type: 'PARTY_SEATED';
      partyId: string;
      tableId: string;
      pos: Vec2;
      matchedSeats: number;
      colorStreak: number;
      colorBonus: number;
      color: SeatColor;
    }
  | {
      type: 'ORDER_TAKEN';
      partyId: string;
      tableId: string;
      dishId: string;
      pos: Vec2;
      points: number;
      chainStreak: number;
    }
  | { type: 'TICKETS_DROPPED'; count: number; pos: Vec2 }
  | { type: 'COOK_STARTED'; slotIndex: number; dishId: string; tableId: string; pos: Vec2 }
  | {
      type: 'DISH_READY';
      slotIndex: number;
      dishId: string;
      tableId: string;
      tableNumber: number;
      pos: Vec2;
    }
  | { type: 'SLINGSHOT_LAUNCH'; dishId: string; tableId: string; fromPos: Vec2; toPos: Vec2 }
  | {
      type: 'DISH_SERVED';
      partyId: string;
      tableId: string;
      dishId: string;
      pos: Vec2;
      points: number;
      chainStreak: number;
    }
  | {
      type: 'SNACK_OR_COFFEE_ORDER_SERVED';
      partyId: string;
      tableId: string;
      kind: 'coffee' | 'snack';
      pos: Vec2;
      points: number;
      chainStreak: number;
    }
  | {
      type: 'PARTY_FINISHED_EATING';
      partyId: string;
      tableId: string;
      pos: Vec2;
      nextState: 'READY_FOR_CHECK' | 'READY_TO_ORDER' | 'JINX_ESCAPING';
    }
  | {
      type: 'CHECK_COLLECTED';
      extraTip?: number;
      partyId: string;
      tableId: string;
      pos: Vec2;
      points: number;
      tipCoins: number;
      chainStreak: number;
    }
  | { type: 'DISHES_CLEARED'; tableId: string; pos: Vec2; points: number; chainStreak: number }
  | { type: 'DISHES_BINNED'; count: number; pos: Vec2 }
  | { type: 'SOOTHE_COFFEE'; partyId: string; tableId: string; pos: Vec2; heartsRestored: number }
  | {
      type: 'SOOTHE_MENU';
      partyId: string;
      pos: Vec2;
      curedMopsy: boolean;
      heartsRestored: number;
    }
  | {
      type: 'JUKEBOX_PLAYED';
      singalong?: boolean;
      pos: Vec2;
      calmedPartyIds: string[];
      annoyedPartyIds: string[];
    }
  | { type: 'PARTY_CRITICAL'; partyId: string; pos: Vec2; flamingEyes: boolean }
  | {
      type: 'PARTY_WALKOUT';
      partyId: string;
      archetype: CustomerArchetypeId;
      reason: 'angry' | 'jinx_escaped';
      pos: Vec2;
      penalty: number;
      walkoutCount: number;
    }
  | { type: 'JINX_CAUGHT'; partyId: string; pos: Vec2; points: number; tipCoins: number }
  | { type: 'SPILL_SPAWNED'; spillId: string; kind?: SpillHazard['kind']; debris?: SpillHazard['debris']; pos: Vec2 }
  | { type: 'SPILL_CLEANED'; spillId: string; pos: Vec2; byHelper: boolean; points: number }
  | {
      type: 'ROOM_FEATURE';
      feature: RoomFeatureKind;
      phase: 'ready' | 'start' | 'bonus';
      pos: Vec2;
      tableId?: string;
      points?: number;
    }
  | { type: 'ROCKET_WARNING'; rocketId: string; tableId: string; pos: Vec2 }
  | {
      type: 'ROCKET_SHIELDED';
      rocketId: string;
      tableId: string;
      pos: Vec2;
      byHelper: boolean;
      points: number;
    }
  | { type: 'ROCKET_HIT'; rocketId: string; tableId: string; pos: Vec2 }
  | {
      type: 'PAPARAZZI_SPAWNED';
      paparazziId: string;
      tableId: string;
      partyId: string;
      pos: Vec2;
    }
  | { type: 'PAPARAZZI_SHOOED'; paparazziId: string; pos: Vec2; points: number }
  | { type: 'BOSS_ATTACK_SPAWNED'; attackId: string; kind: VipBossAttackKind; pos: Vec2 }
  | {
      type: 'BOSS_ATTACK_CANCELLED';
      attackId: string;
      kind: VipBossAttackKind;
      pos: Vec2;
      points: number;
    }
  | {
      type: 'BOSS_ATTACK_HIT';
      attackId: string;
      kind: VipBossAttackKind;
      targetId: string;
      pos: Vec2;
    }
  | {
      type: 'TABLE_WRECKED';
      tableId: string;
      partyId: string;
      pos: Vec2;
      durationSec: number;
    }
  | { type: 'STAR_THRESHOLD_REACHED'; star: 1 | 2 | 3; score: number }
  | {
      type: 'ACTION_REJECTED';
      reason: ActionRejectReason;
      targetId?: string;
      pos: Vec2;
      message: string;
    }
  | { type: 'LAST_CALL_STARTED' }
  | {
      type: 'SHIFT_ENDED';
      won: boolean;
      starsEarned: 0 | 1 | 2 | 3;
      failReason: ShiftFailReason | null;
    };

export interface CreateInitialStateParams {
  levelId: string;
  unlockedVenues?: readonly VenueId[];
  seed: number;
  /** Times this shift has been lost without a win yet. */
  losses?: number;
  upgrades: VenueUpgrades;
  decor: VenueDecorSelection;
  activeBoosts: BoostId[];
  equippedHat: HatId;
  pairedHat?: HatId;
  wardrobe?: Wardrobe;
  styles?: Styles;
}

export interface ConsumeEventsResult {
  state: GameState;
  events: GameEvent[];
}

/** Complete pure-TypeScript deterministic simulation state. */
export interface GameState {
  levelId: string;
  venueId: VenueId;
  /** Last restaurant whose guests were available at the briefing. */
  guestVenueIndex: number;
  mode: GameMode;
  status: GameStatus;
  seed: number;
  /** Current Mulberry32 PRNG uint32 state (zero hidden global RNG state). */
  rngState: number;
  /** Monotonic counter for deterministic entity/ticket/hazard IDs. */
  nextEntitySeq: number;
  elapsedSec: number;
  shiftDurationSec: number;
  /** How fast guests arrive. Older saved shifts have none and use the planned times. */
  arrivalPace?: number;
  /** Below 1, guests wait longer: help for a player who keeps losing this shift. */
  comeback?: number;
  speedMultiplier: 1 | 1.5;
  score: number;
  breakdown: ScoreBreakdown;
  starThresholds: [number, number, number];
  starsEarned: 0 | 1 | 2 | 3;
  walkouts: number;
  maxWalkouts: number;
  partiesServed: number;
  totalPlannedParties: number;
  partiesSpawned: number;
  nextWaveIndex: number;
  /** 0 in career mode; 1+ in endless mode. */
  endlessWave: number;
  endlessNextSpawnSec: number;
  /** Accumulator timers for periodic venue hazards. */
  nextSpillAtSec: number;
  nextRocketAtSec: number;
  objective: ObjectiveState;
  selectedPartyId: string | null;
  waitress: WaitressState;
  tables: TableState[];
  parties: CustomerParty[];
  /** Ordered party IDs currently waiting in the 5-slot entrance queue. */
  waitingQueueIds: string[];
  kitchen: KitchenState;
  stations: StationStates;
  hazards: HazardState;
  /** Missing where the location has none, and in checkpoints from before there were any. */
  roomFeature?: RoomFeatureState;
  actionChain: ActionChainState;
  colorChain: ColorChainState;
  upgrades: VenueUpgrades;
  decor: VenueDecorSelection;
  activeBoosts: BoostId[];
  equippedHat: HatId;
  pairedHat?: HatId;
  /** True during final 25% of shift or high-urgency rush (lifts BGM 118 -> 132 BPM). */
  isRushHour: boolean;
  result: ShiftResult | null;
  pendingEvents: GameEvent[];
}

// ============================================================================
// Renderer, Viewport & Hit-Test Contracts (Shared by M3, M5, and E2E)
// ============================================================================

export type InteractiveBoundKind =
  | 'waiting_party'
  | 'table'
  | 'order_wheel'
  | 'pass_slot'
  | 'coffee_station'
  | 'podium'
  | 'jukebox'
  | 'snack_station'
  | 'dish_bin'
  | 'spill'
  | 'jinx_escaping'
  | 'paparazzi'
  | 'boss_attack'
  | 'rocket_warning'
  | 'room_feature';

export interface InteractiveBound {
  id: string;
  kind: InteractiveBoundKind;
  x: number;
  y: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
  meta?: Record<string, string | number | boolean>;
}

export interface ViewportTransform {
  cssWidth: number;
  cssHeight: number;
  dpr: number;
  scale: number;
  offsetX: number;
  offsetY: number;
}

/** Structural subset of browser DOMRect so headless Vitest tests need no DOM globals. */
export interface CanvasRectLike {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface HitTarget {
  kind: InteractiveBoundKind;
  id: string;
  slotIndex?: number;
  worldPos: Vec2;
}

export interface DragPreviewState {
  partyId: string;
  pointerWorldPos: Vec2;
  hoveredTableId: string | null;
  canSeatAtHovered: boolean;
  matchedSeatsAtHovered: number;
  rejectReason?: ActionRejectReason;
}

export interface RendererOverlayState {
  selectedPartyId: string | null;
  hoveredTarget: HitTarget | null;
  dragPreview: DragPreviewState | null;
  colorblindPatterns: boolean;
  tutorialHighlightTargetId?: string | null;
}

export interface GameCanvasRenderer {
  pushEvents(events: readonly GameEvent[]): void;
  resetEffects(): void;
  render(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    vp: ViewportTransform,
    uiOverlayState: RendererOverlayState,
    timeMs: number,
  ): void;
}

// ============================================================================
// Strictly Read-Only E2E Debug Handle (ZERO Mutators / ZERO Cheat Hooks)
// ============================================================================

export interface DebugPartySummary {
  members?: CustomerParty['members'];
  id: string;
  archetype: CustomerArchetypeId;
  isVip: boolean;
  size: number;
  seatColors: readonly SeatColor[];
  hearts: number;
  maxHearts: number;
  blueHearts: boolean;
  moodTier: MoodTier;
  state: PartyState;
  queueSlot: number | null;
  assignedTableId: string | null;
  isFlashing: boolean;
  hasFlamingEyes: boolean;
  coursesRemaining: number;
  orderedDishId: string | null;
  snackRequested: boolean;
  snackServed: boolean;
}

export interface DebugTableSummary {
  members?: CustomerParty['members'];
  id: string;
  tableNumber: number;
  capacity: TableCapacity;
  tableColors: readonly (SeatColor | null)[];
  colorStreak: number;
  cleanState: TableCleanState;
  occupiedByPartyId: string | null;
  dirtyDishCount: number;
  wreckedTimer: number;
  rocketShielded: boolean;
  snackRequestedDishId: string | null;
  partyState: PartyState | null;
  partyArchetype: CustomerArchetypeId | null;
  partyHearts: number | null;
  partyOrderedDishId: string | null;
  partyIsFlashing: boolean;
  partyHasFlamingEyes: boolean;
}

export interface DebugSnapshot {
  levelId: string;
  venueId: VenueId;
  mode: GameMode;
  status: GameStatus;
  seed: number;
  elapsedSec: number;
  speedMultiplier: 1 | 1.5;
  score: number;
  starThresholds: readonly [number, number, number];
  stars: 0 | 1 | 2 | 3;
  walkouts: number;
  maxWalkouts: number;
  partiesServed: number;
  endlessWave: number;
  combo: number;
  comboAction: ChainableActionType | null;
  colorMatches: number;
  objectiveProgress: Readonly<ObjectiveState>;
  isRushHour: boolean;
  powerOutageActive: boolean;
  selectedPartyId: string | null;
  waitress: Readonly<{
    pos: Readonly<Vec2>;
    facing: FacingDir;
    speed: number;
    maxHands: 2 | 4;
    hands: readonly Readonly<CarryItem>[];
    queueLength: number;
    queue: readonly Readonly<QueuedAction>[];
    currentTask: Readonly<QueuedAction> | null;
    animState: WaitressAnimState;
    isVaulting: boolean;
    shoeTier: number;
    equippedHat: HatId;
    pairedHat?: HatId;
    slipRemaining?: number;
    outfit?: ShiftOutfit;
  }>;
  waitingParties: readonly Readonly<DebugPartySummary>[];
  escapingParties: readonly Readonly<DebugPartySummary>[];
  tables: readonly Readonly<DebugTableSummary>[];
  kitchen: Readonly<{
    orderWheelCount: number;
    stoveSlots: readonly Readonly<StoveSlotState>[];
    passSlots: readonly Readonly<PassSlotState>[];
    slingshotActive: boolean;
  }>;
  stations: Readonly<{
    coffeeReadyCups: number;
    coffeeMaxCups: number;
    podiumReadyMenus: number;
    podiumMaxMenus: number;
    jukeboxUnlocked: boolean;
    jukeboxCooldown: number;
    snackUnlocked: boolean;
    snackReady: number;
    dishBinStacked: number;
    helperKind: HelperKind | null;
    helperState: HelperBotState['state'] | null;
  }>;
  hazards: Readonly<{
    spillCount: number;
    rocketWarningCount: number;
    paparazziCount: number;
    bossAttackCount: number;
    spills: readonly Readonly<SpillHazard>[];
    rocketWarnings: readonly Readonly<RocketWarningHazard>[];
    paparazzi: readonly Readonly<PaparazziHazard>[];
    bossAttacks: readonly Readonly<VipBossAttackHazard>[];
    disabledStations: Readonly<Partial<Record<BombableStationId, number>>>;
  }>;
  result: Readonly<ShiftResult> | null;
}

/**
 * Mounted on window.__HUSTLE_DEBUG__ only while gameplay is active.
 * STRICTLY READ-ONLY: exposes snapshot inspection and hit bounds only.
 */
export interface GameDebugHandle {
  getSnapshot(): Readonly<DebugSnapshot>;
  getInteractiveBounds(): readonly InteractiveBound[];
}

declare global {
  interface Window {
    __HUSTLE_DEBUG__?: GameDebugHandle;
  }
}
