// Wave-0 Frozen Contract — Layer 0 (zero internal imports, 100% pure types).

export interface Vec2 {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type FacingDir = 'left' | 'right' | 'up' | 'down';

export type SeatColor = 'red' | 'blue' | 'green' | 'yellow' | 'purple';

export type ColorblindShape = 'diamond' | 'circle' | 'triangle' | 'star' | 'square';

export type VenueId = 'hustle_hash' | 'lagoon_luau' | 'moonbase_malt' | 'rusty_spur' | 'frostbite' | 'hollywood';

/**
 * original Dizzys Diner table-service roster:
 * 12 Tier-1 customers + 3 Venue Boss VIPs.
 * Strictly 100% booth/table-side dining (zero pickup-counter service archetypes).
 */
export type CustomerArchetypeId =
  | 'poppy'
  | 'tilly'
  | 'bruno'
  | 'fizz'
  | 'jinx'
  | 'odo'
  | 'marlowe'
  | 'mopsy'
  | 'dahlia'
  | 'gus'
  | 'otto'
  | 'nook'
  | 'frankie'
  | 'leilani'
  | 'kai'
  | 'nova'
  | 'wyatt'
  | 'freya'
  | 'roxie'
  | 'hugo'
  | 'vip_marguerite'
  | 'vip_lola'
  | 'vip_baron_crumb';

/** Exact 13 customer party lifecycle states (PROJECT.md § Interface Contracts #2). */
export type PartyState =
  | 'ARRIVING'
  | 'WAITING_IN_LINE'
  | 'WAITING_BLUE_HEARTS'
  | 'WALKING_TO_TABLE'
  | 'READING_MENU'
  | 'READY_TO_ORDER'
  | 'WAITING_FOR_FOOD'
  | 'EATING'
  | 'READY_FOR_CHECK'
  | 'JINX_ESCAPING'
  | 'PAID_LEAVING'
  | 'WALKOUT_ANGRY'
  | 'WALKOUT_JINX';

/** 6 expressive facial/patience tiers synchronized with heart meter. */
export type MoodTier =
  | 'ecstatic'
  | 'happy'
  | 'neutral'
  | 'annoyed'
  | 'critical'
  | 'flaming';

/** Immutable timed paths, built once per trip and shared by simulation snapshots. */
export type Footpath = readonly (Readonly<Vec2> & { readonly at: number })[];
export interface GuestWalk {
  readonly tracks: readonly Footpath[];
  readonly guide?: Footpath;
  readonly duration: number;
  readonly boarding: boolean;
  readonly departingFrom?: string;
}

/** Only Extreme needs per-seat state. Story and Endless use CustomerParty directly. */
export interface PartyMember {
  archetype: CustomerArchetypeId;
  hearts: number;
  maxHearts: number;
  dislikesBooth: boolean;
  dishId: string | null;
  /** Elapsed burner time required before this seat can be plated. */
  cookUntilSec?: number;
  meal: 'choosing' | 'ordered' | 'carried' | 'served';
}

export interface CustomerParty {
  members?: PartyMember[];
  /** Stable, visual-only place in the companion rotation for Story and Endless. */
  companionOffset?: number;
  slipRemaining?: number;
  slippingMember?: number;
  /** One fall per puddle for the group on this walk. */
  trippedOn?: readonly string[];
  walk?: GuestWalk;
  id: string;
  archetype: CustomerArchetypeId;
  isVip: boolean;
  /** Number of guests in party (1, 2, 4, or 6). */
  size: number;
  /** Per-member outfit colors (length === size; supports mixed-color parties). */
  seatColors: SeatColor[];
  /** Continuous patience hearts in [0.0, maxHearts]. */
  hearts: number;
  maxHearts: number;
  /** True for Mopsy while awaiting a Menu from the Podium before seating. */
  blueHearts: boolean;
  moodTier: MoodTier;
  state: PartyState;
  /** Seconds elapsed in current state. */
  stateTimer: number;
  /** Target duration in seconds for timed states (0 for open-ended wait states). */
  stateDuration: number;
  assignedTableId: string | null;
  /** 0..4 while waiting in line, null once seated or leaving. */
  queueSlot: number | null;
  pos: Vec2;
  targetPos: Vec2;
  facing: FacingDir;
  /** Courses left to order/receive (1 normal, 2 VIP Marguerite, 3 coffee rounds for Fizz). */
  coursesRemaining: number;
  /** Optional service rewards and course memory survive a mid-shift reload. */
  servedHotCoffee?: boolean;
  previousCourses?: string[];
  /** Chef Bram dish ID currently ordered (null for Fizz coffee-only or before ordering). */
  orderedDishId: string | null;
  /** Venue 2+ side snack/dessert request state. */
  snackRequested: boolean;
  snackRequestedDishId: string | null;
  snackServed: boolean;
  /** An ordered cup that has actually reached the booth this round. */
  orderedCoffeeOnTable?: boolean;
  /** Gus Gobble table-chat hold timer in seconds (0 when not chatting). */
  chatTimer: number;
  /** True when hearts <= 1.0 (and not blueHearts) -> 3Hz warning flash. */
  isFlashing: boolean;
  /** True when hearts <= 0.35 (and not blueHearts) -> flaming eyes + steam puffs. */
  hasFlamingEyes: boolean;
  /** Normalized 0..1 progress for Jinx's escape sprint toward the exit door. */
  escapeProgress: number;
  /** Normalized 0..1 progress while EATING. */
  eatProgress: number;
  /** They read a podium menu in line, so they choose faster once seated. */
  choseEarly?: boolean;
  /** Normalized 0..1 progress while READING_MENU. */
  readProgress: number;
  /** True when Otto is at a 2-top or Nook is at a 6-top (accelerated decay). */
  tableSizePenaltyActive: boolean;
  /** Remaining seconds for Marlowe's annoyed ear-covering animation after Jukebox. */
  jukeboxAnnoyedTimer: number;
  /** Remaining seconds for ecstatic sparkle burst right after soothing/color-match. */
  sootheSparkleTimer: number;
  /** Specific nearby mess the party is complaining about. */
  complaintId?: string;
  relievedSec?: number;
  /** Original archetype if morphed by Baron Von Crumb's uncancelled character_transform attack. */
  transformedFrom: CustomerArchetypeId | null;
  /** True if at least 1 seat color matched when seated. */
  colorMatchedOnSeat: boolean;
  /** Simulation timestamp (elapsedSec) when party spawned. */
  spawnedAtSec: number;
}

export type TableCleanState = 'clean' | 'dirty';

export type TableCapacity = 2 | 4 | 6;

export interface TableState {
  id: string;
  /** 1-based table number displayed on booth badge & Kitchen Pass plates. */
  tableNumber: number;
  capacity: TableCapacity;
  /** Center position in canonical 1280x720 virtual world. */
  pos: Vec2;
  /** Full booth + seating bounding dimensions for nav-mesh & hit-test. */
  size: Size;
  /** Walkable floor spot adjacent to the table where Dizzy stands to serve. */
  servicePos: Vec2;
  /** Per-seat relative offsets from pos (length === capacity). */
  seatOffsets: Vec2[];
  /** Per-seat painted booth color (length === capacity; null = unclaimed tan vinyl). */
  tableColors: (SeatColor | null)[];
  /** Consecutive color-match streak on this booth (0 before the first seating, 1..5 active). */
  colorStreak: number;
  cleanState: TableCleanState;
  occupiedByPartyId: string | null;
  /** Visual stack size of dirty dishes (0 when clean). */
  dirtyDishCount: number;
  /** Remaining seconds while wrecked by VIP Baron Von Crumb (0 = usable). */
  wreckedTimer: number;
  /** True while actively shielded from a Moonbase Malt Shop exhaust blast. */
  rocketShielded: boolean;
  /** Mirrors seated party's active snack/dessert request dish ID, if any. */
  snackRequestedDishId: string | null;
}

/** Exact 5 original chainable actions (game design spec). */
export type ChainableActionType =
  | 'TAKE_ORDER'
  | 'DELIVER_FOOD'
  | 'DELIVER_DRINK_OR_DESSERT'
  | 'PICK_UP_CHECK'
  | 'CLEAR_DISHES';

/**
 * original non-chain-breaking actions (7 utility/service actions + station pickups + instant interrupts).
 * None of these reset ActionChainState.streak.
 */
export type NonBreakingActionType =
  | 'DROP_ORDER_WHEEL'
  | 'DROP_DISH_BIN'
  | 'CLEAN_SPILL'
  | 'DELIVER_MENU'
  | 'DELIVER_SOOTHING_COFFEE'
  | 'SEAT_CUSTOMER'
  | 'ACTIVATE_JUKEBOX'
  | 'PICK_UP_COOKED_DISH'
  | 'PICK_UP_COFFEE'
  | 'PICK_UP_MENU'
  | 'PICK_UP_SNACK'
  | 'SHIELD_ROCKET'
  | 'CATCH_JINX'
  | 'SHOO_PAPARAZZI'
  | 'CANCEL_BOSS_ATTACK';

/** Action tags that can be placed into Dizzy's FIFO movement queue. */
export type WaitressQueuedActionType =
  | ChainableActionType
  | 'DROP_ORDER_WHEEL'
  | 'DROP_DISH_BIN'
  | 'CLEAN_SPILL'
  | 'DELIVER_MENU'
  | 'DELIVER_SOOTHING_COFFEE'
  | 'ACTIVATE_JUKEBOX'
  | 'PICK_UP_COOKED_DISH'
  | 'PICK_UP_COFFEE'
  | 'PICK_UP_MENU'
  | 'PICK_UP_SNACK'
  | 'SHIELD_ROCKET'
  | 'STOKE_FIRE'
  | 'INTERACT_TABLE';

/** Exact 6 carryable hand item variants (PROJECT.md § Interface Contracts #2). */
export type CarryItem =
  | { kind: 'ORDER_TICKET'; tableId: string; dishId: string; tableNumber?: number }
  | { kind: 'COOKED_DISH'; tableId: string; dishId: string; tray?: string[]; tableNumber?: number }
  | { kind: 'COFFEE_CUP' }
  | { kind: 'MENU' }
  | { kind: 'SNACK_PLATE'; dishId: string }
  | { kind: 'DIRTY_DISHES'; tableId: string; dishCount?: number };

export interface QueuedAction {
  id: string;
  actionType: WaitressQueuedActionType;
  targetId: string;
  targetPos: Vec2;
  /** Pass slot index when actionType === 'PICK_UP_COOKED_DISH'. */
  slotIndex?: number;
  /** True when queued via the  double-tap Check+Bus shortcut. */
  doubleTapBus?: boolean;
  /** A one-tap meal delivery waiting on earlier stops to free Dizzy's hands. */
  readyMealPartyId?: string;
}

export type WaitressAnimState =
  | 'idle'
  | 'walk'
  | 'skate_dash'
  | 'vault'
  | 'scribble'
  | 'serve'
  | 'mop_spill'
  | 'soothe'
  | 'celebrate';

export interface WaitressState {
  /** An optional escort yields immediately to explicit service or movement taps. */
  escortId?: string;
  pos: Vec2;
  vel: Vec2;
  facing: FacingDir;
  /** Current effective movement speed in logical px/s (shoes + hat + Fast Dizzy boost). */
  speed: number;
  /** 2 by default; 4 when 'carry_four' boost is active. */
  maxHands: 2 | 4;
  hands: CarryItem[];
  /** FIFO queued tasks (max 8). */
  queue: QueuedAction[];
  currentTask: QueuedAction | null;
  /** Route to the current job, or an interruptible free walk when idle. */
  waypoints: Vec2[];
  /** Remaining duration for active in-place interaction (scribble, mop, chat). */
  taskTimer: number;
  /** Set only while actually scrubbing, so waiting tasks can be cleared independently. */
  moppingSpillId?: string;
  slippedOn?: string;
  slipRemaining?: number;
  /** True while Fast Dizzy is jumping directly across a table. */
  isVaulting: boolean;
  /** 0..1 parabolic jump arc progress while isVaulting is true. */
  vaultProgress: number;
  animState: WaitressAnimState;
  animTimer: number;
  /** 0 = base sneakers, 1 = striped, 2 = turbo flats, 3 = retro roller skates. */
  shoeTier: number;
  equippedHat: HatId;
  outfit?: ShiftOutfit;
}

export interface OrderWheelTicket {
  id: string;
  tableId: string;
  tableNumber: number;
  partyId: string;
  dishId: string;
  placedAtSec: number;
}

export interface StoveSlotState {
  slotIndex: number;
  ticketId: string | null;
  tableId: string | null;
  tableNumber: number | null;
  partyId: string | null;
  dishId: string | null;
  nextPlateAtSec?: number;
  cookElapsed: number;
  cookDuration: number;
  /** 0..1 radial cooking progress. */
  progress: number;
  /** 'holding_ready' implements original zero-burn pass backpressure. */
  status: 'empty' | 'cooking' | 'holding_ready';
}

export interface PassSlotState {
  slotIndex: number;
  pos: Vec2;
  ticketId: string | null;
  tableId: string | null;
  tableNumber: number | null;
  partyId: string | null;
  dishId: string | null;
  readyAtSec: number | null;
  /** Visual transfer from the cooktop. Cleared on landing, pickup or cancellation. */
  fromBurner?: number;
  /** 0 = awaiting Bram, 0..0.5 = lift, 0.5 = carry, 0.5..1 = set down. */
  handoff?: number;
}

export interface SlingshotProjectile {
  id: string;
  tableId: string;
  partyId: string;
  dishId: string;
  fromPos: Vec2;
  toPos: Vec2;
  /** 0..1 airborne arc progress. */
  progress: number;
}

export type ChefAnimState = 'idle' | 'cooking' | 'plating' | 'slingshot' | 'celebrate';

export interface KitchenState {
  orderWheelPos: Vec2;
  orderWheel: OrderWheelTicket[];
  /** Seconds remaining for chrome wheel spin animation after ticket drop. */
  orderWheelSpinTimer: number;
  stoveSlots: StoveSlotState[];
  passSlots: PassSlotState[];
  /** 2..4 based on stove_grill upgrade. */
  maxStoveSlots: number;
  /** 4..6 based on pass_heat_lamp upgrade. */
  maxPassSlots: number;
  cookSpeedMultiplier: number;
  chefPos: Vec2;
  chefTargetX: number;
  chefAnimState: ChefAnimState;
  chefAnimTimer: number;
  slingshotActive: boolean;
  slingshotProjectiles: SlingshotProjectile[];
}

export type BombableStationId = 'coffee' | 'podium' | 'jukebox' | 'snack';

export interface CoffeeStationState {
  pos: Vec2;
  servicePos: Vec2;
  tier: number;
  readyCups: number;
  maxCups: number;
  brewTimer: number;
  brewDuration: number;
  disabledCooldowns: number;
  disabledTimer: number;
}

export interface PodiumStationState {
  pos: Vec2;
  servicePos: Vec2;
  tier: number;
  readyMenus: number;
  maxMenus: number;
  restockTimer: number;
  restockDuration: number;
  disabledCooldowns: number;
  disabledTimer: number;
}

export interface JukeboxStationState {
  pos: Vec2;
  servicePos: Vec2;
  unlocked: boolean;
  tier: number;
  cooldownTimer: number;
  cooldownDuration: number;
  playingTimer: number;
  disabledCooldowns: number;
  disabledTimer: number;
}

export interface SnackStationState {
  pos: Vec2;
  servicePos: Vec2;
  unlocked: boolean;
  tier: number;
  snackDishId: string | null;
  readySnacks: number;
  maxSnacks: number;
  restockTimer: number;
  restockDuration: number;
  disabledCooldowns: number;
  disabledTimer: number;
}

export interface DishBinState {
  pos: Vec2;
  servicePos: Vec2;
  tier: number;
  stackedCount: number;
  clearBonusMultiplier: number;
}

export type HelperKind = 'moppo' | 'swabbo' | 'divert_o';

export interface HelperBotState {
  kind: HelperKind;
  owned: boolean;
  dockPos: Vec2;
  pos: Vec2;
  state: 'docked' | 'moving_to_target' | 'working' | 'returning';
  targetHazardId: string | null;
  workTimer: number;
  workDuration: number;
  speed: number;
}

export interface StationStates {
  coffee: CoffeeStationState;
  podium: PodiumStationState;
  jukebox: JukeboxStationState;
  snack: SnackStationState;
  dishBin: DishBinState;
  helper: HelperBotState | null;
}

export type BeachDebris = 'fish' | 'seaweed' | 'bottle';

export interface SaloonWind {
  nextSec: number;
  rng: number;
  rolling: { path: Footpath; startSec: number; duration: number }[];
}

export interface SpillHazard {
  /** Checkpoints from before litter and food were added only contain puddles. */
  kind?: 'drink' | 'food' | 'trash';
  /** Dry litter carried in by the weather, safe to walk over. */
  debris?: BeachDebris | 'tumbleweed';
  rollAngle?: number;
  dishId?: string;
  id: string;
  pos: Vec2;
  radius: number;
  ageSec: number;
  /** Becomes true after 6.0s; drains adjacent seated tables' hearts. */
  isStinking: boolean;
  nearTableId: string | null;
  claimedByHelper: boolean;
}

export interface RocketWarningHazard {
  id: string;
  tableId: string;
  pos: Vec2;
  timeRemaining: number;
  totalDuration: number;
  shieldedBy: 'none' | 'waitress' | 'divert_o';
}

export interface PaparazziHazard {
  id: string;
  targetTableId: string;
  targetPartyId: string;
  pos: Vec2;
  tapsRemaining: number;
  flashTimer: number;
}

export type VipBossAttackKind = 'broken_heart' | 'station_bomb' | 'character_transform';

export interface VipBossAttackHazard {
  id: string;
  kind: VipBossAttackKind;
  sourcePartyId: string;
  pos: Vec2;
  startPos: Vec2;
  targetPos: Vec2;
  /** Party ID for broken_heart/character_transform, or BombableStationId for station_bomb. */
  targetId: string;
  /** 0..1 flight progress toward target; impacts at 1.0 unless tapped. */
  progress: number;
  duration: number;
}

export interface HazardState {
  wind?: SaloonWind;
  spills: SpillHazard[];
  rocketWarnings: RocketWarningHazard[];
  paparazzi: PaparazziHazard[];
  bossAttacks: VipBossAttackHazard[];
  /** True during Shift 14 Monochrome Power-Outage Challenge. */
  powerOutageActive: boolean;
  /** Active station-bomb disable durations in seconds, keyed by station ID. */
  disabledStations: Partial<Record<BombableStationId, number>>;
}

export type RoomFeatureKind = 'tide' | 'piano' | 'fire' | 'spotlight';

/** The location's own special feature. Times are on the shift's clock. */
export interface RoomFeatureState {
  kind: RoomFeatureKind;
  /** Its own random stream. */
  rng: number;
  /** When the next one begins, or when it's ready to be used again. */
  atSec: number;
  /** When the one happening now ends. */
  untilSec: number;
  /** Landing spots of the incoming tide. Removed once the wave settles. */
  drift?: { debris: BeachDebris; pos: Vec2 }[];
  /** The booth in the spotlight. */
  tableId?: string;
}

export interface ActionChainState {
  lastAction: ChainableActionType | null;
  /** 0 initially; 1..5 active multiplier (2+ displays combo banner). */
  streak: number;
  maxStreakAchieved: number;
  totalChainBonusPoints: number;
}

export interface ColorChainState {
  /**
   * Count of color-matched booth seatings across the shift: increments by +1
   * whenever a seated party achieves matchedSeats >= 1 (canonical unit for
   * LevelObjectiveConfig with type === 'color_matches').
   */
  totalColorMatches: number;
  totalColorBonusPoints: number;
  highestTableStreak: number;
  lastMatchedColor: SeatColor | null;
  /** Recent matched colors displayed in upper-left Color Wheel HUD. */
  colorWheelSegments: SeatColor[];
}

export type BoostId = 'fast_waitress' | 'carry_four' | 'order_slingshot' | 'patient_people';

export type HatId =
  | 'none'
  | 'diner_visor'
  | 'red_bandanna'
  | 'sailor_cap'
  | 'astro_helmet'
  | 'coffee_beanie'
  | 'golden_crown';

export interface OutfitSlots {
  uniform?: 'cherry' | 'mint' | 'lemon' | 'bluebell' | 'luau' | 'midnight' |
    'checkers' | 'plumeria' | 'stardust' | 'rodeo' | 'snowdrop' | 'marquee';
  shoes?: 'sprinters' | 'rainboots' | 'gumdrops' | 'sundaes' | 'lagoon' | 'comets';
  cape?: 'picnic' | 'rainbow' | 'satin' | 'surf' | 'eclipse' | 'aurora';
}

export type ClothingId = NonNullable<OutfitSlots[keyof OutfitSlots]>;
export type GearId = ClothingId | Exclude<HatId, 'none'>;

export interface Wardrobe {
  look: OutfitSlots;
  ranks: Partial<Record<GearId, number>>;
}

export interface OutfitPerks {
  tipBonusPct?: number;
  speedBonusPct?: number;
  cookSpeedBonusPct?: number;
  patienceDecayReductionPct?: number;
  colorBonusPct?: number;
  comboBonusPct?: number;
  serviceSpeedPct?: number;
  slipRecoveryPct?: number;
}

/** Locked at shift start so a wardrobe change cannot re-price a suspended shift. */
/** Looks drawn over the outfit. They never carry a bonus. */
export type StyleSlot = 'hair' | 'trail' | 'wings' | 'gown';
export type HairId = 'hair_cocoa' | 'hair_honey' | 'hair_cherry' | 'hair_bubblegum' | 'hair_mermaid' | 'hair_sunset' | 'hair_galaxy'
  | 'hair_ginger' | 'hair_blueberry' | 'hair_peach' | 'hair_licorice' | 'hair_neapolitan' | 'hair_aurora' | 'hair_headliner';
export type TrailId = 'trail_bubbles' | 'trail_petals' | 'trail_hearts' | 'trail_stars' | 'trail_rainbow' | 'trail_comet'
  | 'trail_sprinkles' | 'trail_notes' | 'trail_snow' | 'trail_butterflies' | 'trail_lightning' | 'trail_fireworks' | 'trail_headliner';
export type WingsId = 'wings_bee' | 'wings_angel' | 'wings_fairy' | 'wings_phoenix'
  | 'wings_leaf' | 'wings_butterfly' | 'wings_dragon' | 'wings_frost' | 'wings_bat' | 'wings_headliner';
export type GownId = 'gown_emerald' | 'gown_galaxy' | 'gown_gold'
  | 'gown_strawberry' | 'gown_candy' | 'gown_peacock' | 'gown_moonlight' | 'gown_sweetheart' | 'gown_headliner';
export type StyleId = HairId | TrailId | WingsId | GownId;
export interface WornStyles {
  hair?: HairId;
  trail?: TrailId;
  wings?: WingsId;
  gown?: GownId;
}
export interface Styles {
  owned: StyleId[];
  worn: WornStyles;
}

/** Chests earned and opened. Every part only grows, so two devices add up. */
export interface Chests {
  /** Fixes each prize ahead of time. The same chest gives the same prize on every device. */
  seed: string;
  /** Shifts won on each device. */
  wins: Record<string, number>;
  /** Days a video brought a chest, YYYY-MM-DD. */
  days: string[];
  /** The chest's number and what was inside, such as 7:wings_bee or 8:300 for coins. */
  prizes: string[];
}

export interface DailyGift {
  /** The player's own calendar day, YYYY-MM-DD. */
  day: string;
  count: number;
}

/** This week's special. Only the latest week is kept. */
export interface WeeklyRecord {
  /** The player's own ISO week, YYYY-Www. */
  week: string;
  best: number;
  /** Its coins have been paid. */
  prize: boolean;
}

export interface ShiftOutfit extends OutfitSlots {
  perks: OutfitPerks;
  style?: WornStyles;
}
