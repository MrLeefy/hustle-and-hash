// Wave-0 Frozen Contract — Layer 1 (imports from ./entities only, 100% pure types).

import type {
  BoostId,
  CustomerArchetypeId,
  HatId,
  HelperKind,
  Rect,
  SeatColor,
  Size,
  TableCapacity,
  Vec2,
  VenueId,
} from './entities';

export type ObjectiveType =
  | 'serve_parties'
  | 'color_matches'
  | 'serve_coffees'
  | 'no_walkouts'
  | 'action_chain'
  | 'satisfy_vip'
  | 'serve_snacks'
  | 'clean_spills'
  | 'shield_rockets'
  | 'survive_waves';

export interface CustomerArchetypeConfig {
  id: CustomerArchetypeId;
  name: string;
  subtitle: string;
  debutVenue: VenueId;
  isVip: boolean;
  baseHearts: number;
  /** Starting hearts on arrival (3.0 default; 1.5 for Dahlia). */
  initialHearts: number;
  /** True for Mopsy (requires Menu from Podium before seating). */
  startsBlueHearts: boolean;
  lineDecayPerSec: number;
  seatedDecayPerSec: number;
  /** 0 for Fizz Malone (skips menu reading). */
  readDurationSec: number;
  eatDurationSec: number;
  tipMultiplier: number;
  /** 1 normal, 2 VIP Marguerite, 2–3 coffee rounds for Fizz. */
  defaultCourses: number;
  coffeeOnly: boolean;
  rejectsMenus: boolean;
  dislikesJukebox: boolean;
  escapesAfterEating: boolean;
  letsQueueCut: boolean;
  /** Seconds Dizzy is held chatting per visit (1.5 for Gus; 0 others). */
  chatDelaySec: number;
  preferredTableSizes?: TableCapacity[];
  dislikedTableSizes?: TableCapacity[];
  menuSootheBonus: number;
  coffeeSootheBonus: number;
  /** Extra tip points when leaving with full hearts (e.g., Dahlia). */
  fullHeartTipBonus: number;
  spawnsPaparazzi: boolean;
  triggersBossAttacks: boolean;
  wrecksTableOnCritical: boolean;
  description: string;
  allowedPartySizes: number[];
}

export interface DishConfig {
  id: string;
  venueId: VenueId;
  name: string;
  category: 'main' | 'snack';
  cookTimeSec: number;
  baseTipPoints: number;
  visualKey: string;
}

export interface TableLayoutSlot {
  id: string;
  tableNumber: number;
  capacity: TableCapacity;
  pos: Vec2;
  size: Size;
  servicePos: Vec2;
  seatOffsets: Vec2[];
  initialColor: SeatColor | null;
  /** Optional minimum venue shift number (1..5) before this table slot activates. */
  minShiftNumber?: number;
}

export interface StationLayoutConfig {
  orderWheelPos: Vec2;
  orderWheelServicePos: Vec2;
  /** Canonical 6 pass slot centers across x: 430..850, y: 174. */
  passSlotPositions: Vec2[];
  passServiceY: number;
  chefHomePos: Vec2;
  coffeePos: Vec2;
  coffeeServicePos: Vec2;
  snackPos: Vec2;
  snackServicePos: Vec2;
  jukeboxPos: Vec2;
  jukeboxServicePos: Vec2;
  podiumPos: Vec2;
  podiumServicePos: Vec2;
  dishBinPos: Vec2;
  dishBinServicePos: Vec2;
  helperDockPos: Vec2;
  doorPos: Vec2;
  /** Canonical 5 waiting-line slot coordinates along red entrance runner. */
  queueSlots: Vec2[];
  /** Dizzy's unobstructed walkable X coordinate for delivering Menus to waiting guests in queueSlots[0..4]. */
  queueServiceX: number;
  waitressStartPos: Vec2;
}

export interface VenueLayoutConfig {
  venueId: VenueId;
  worldWidth: number;
  worldHeight: number;
  hudSafeTopY: number;
  walkableBounds: Rect;
  stations: StationLayoutConfig;
  tables: TableLayoutSlot[];
}

export interface VenueConfig {
  id: VenueId;
  name: string;
  subtitle: string;
  orderIndex: number;
  baseCookTimeSec: number;
  hasSnackStation: boolean;
  hasSpills: boolean;
  hasRocketBlasts: boolean;
  helperKind: HelperKind;
  helperName: string;
  unlockRequirement: {
    previousVenueId: VenueId | null;
    minStarsInPreviousVenue: number;
    requireFinalShiftCompleted: boolean;
  };
  themeTag: 'americana_1950s' | 'nautical_pier' | 'googie_space' | 'frontier' | 'alpine' | 'art_deco';
  dishIds: string[];
  /**
   * Primary signature snack dish ID displayed on the Snack Counter (null for Dizzys Diner).
   * Venues 2+ may also serve additional venue snack varieties listed in SNACK_DISHES_BY_VENUE[venueId].
   */
  snackDishId: string | null;
  shiftIds: string[];
}

export type UpgradeId =
  | 'coffee_machine'
  | 'stove_grill'
  | 'pass_heat_lamp'
  | 'waitress_shoes'
  | 'host_podium'
  | 'jukebox'
  | 'plush_booths'
  | 'dish_bin'
  | 'snack_counter'
  | 'venue_helper';

/** Per-venue upgrade tiers keyed by UpgradeId (0 = base/unowned). */
export type VenueUpgrades = Record<UpgradeId, number>;

export interface UpgradeTierEffect {
  tier: number;
  costCoins: number;
  title: string;
  summary: string;
  statDelta: Record<string, number>;
}

export interface UpgradeConfig {
  id: UpgradeId;
  name: string;
  /** Optional venue-specific display names (e.g., Moppo / Swabbo / Divert-O). */
  venueNames?: Partial<Record<VenueId, string>>;
  description: string;
  availableVenues: VenueId[];
  maxTier: number;
  tiers: UpgradeTierEffect[];
}

export type DecorSlot = 'floor' | 'signage' | 'counter';

export type DecorId =
  | 'floor_classic_mint'
  | 'floor_cherry_check'
  | 'floor_starlight'
  | 'sign_classic_neon'
  | 'sign_gold_marquee'
  | 'sign_atomic_glow'
  | 'counter_chrome'
  | 'counter_woodgrain'
  | 'counter_cosmic';

export interface DecorConfig {
  id: DecorId;
  slot: DecorSlot;
  name: string;
  description: string;
  costCoins: number;
  previewColors: [string, string];
}

export type VenueDecorSelection = Record<DecorSlot, DecorId>;

export interface BoostConfig {
  id: BoostId;
  name: string;
  shortLabel: string;
  description: string;
  costCoins: number;
  iconKey: string;
}

export interface HatPerk {
  tipBonusPct?: number;
  speedBonusPct?: number;
  cookSpeedBonusPct?: number;
  patienceDecayReductionPct?: number;
  colorBonusPct?: number;
}

export interface HatConfig {
  id: HatId;
  name: string;
  description: string;
  perkLabel: string;
  costCoins: number;
  requiredStars: number;
  perk: HatPerk;
  visualKey: string;
}

export interface ComicIntroTip {
  speaker: 'waitress' | 'chef';
  headline: string;
  line: string;
  highlightArchetype?: CustomerArchetypeId;
}

export interface WaveSpawnEntry {
  /** Timestamp in seconds from shift start when party arrives at the door. */
  delaySec: number;
  archetype: CustomerArchetypeId;
  partySize: number;
  /** Optional deterministic outfit colors; seeded RNG picks from allowedColors if omitted. */
  colors?: SeatColor[];
  requestsSnack?: boolean;
}

export interface LevelObjectiveConfig {
  type: ObjectiveType;
  /**
   * Target threshold for the objective:
   * - 'color_matches': number of color-matched booth seatings (+1 whenever a seated party has matchedSeats >= 1, tracking ColorChainState.totalColorMatches).
   * - 'satisfy_vip': minimum exit hearts for vipArchetype.
   * - 'no_walkouts': 0 (maximum allowed walkouts).
   */
  target: number;
  label: string;
  /** Required when type === 'satisfy_vip' (target = minimum exit hearts). */
  vipArchetype?: CustomerArchetypeId;
}

export interface LevelConfig {
  /** A weekly special: one twist, with guests from locations up to `through`. */
  weekly?: { through: number; rules: string; speed: number; boosts: readonly BoostId[] };
  /** Optional challenge rules. They never modify the underlying Story shift. */
  mastery?: {
    halfPatience: boolean;
    starterKitchen: boolean;
    rules: string;
  };
  id: string;
  venueId: VenueId;
  shiftNumber: number;
  globalShiftIndex: number;
  title: string;
  isVipBossShift: boolean;
  /** Number of booths in the floor plan for this shift (4 through 7). */
  tableCount: number;
  shiftDurationSec: number;
  starThresholds: [number, number, number];
  objective: LevelObjectiveConfig;
  allowedColors: SeatColor[];
  featuredArchetypes: CustomerArchetypeId[];
  waves: WaveSpawnEntry[];
  enableSpills: boolean;
  spillIntervalSec: number;
  enableRocketBlasts: boolean;
  rocketIntervalSec: number;
  enableSnackOrders: boolean;
  isPowerOutageShift: boolean;
  jukeboxUnlockedByDefault: boolean;
  comicIntro: ComicIntroTip;
  tutorialTips?: string[];
}

export interface EndlessVenueConfig {
  id: string;
  venueId: VenueId;
  title: string;
  tableCount: number;
  initialSpawnIntervalSec: number;
  minSpawnIntervalSec: number;
  spawnRampPerWaveSec: number;
  partiesPerWave: number;
  allowedColors: SeatColor[];
  archetypePoolByWave: Array<{
    minWave: number;
    archetypes: CustomerArchetypeId[];
  }>;
  vipEveryNWaves: number;
  enableSpills: boolean;
  spillIntervalSec: number;
  enableRocketBlasts: boolean;
  rocketIntervalSec: number;
  enableSnackOrders: boolean;
  starThresholds: [number, number, number];
}
