import type {
  ChainableActionType,
  ColorblindShape,
  NonBreakingActionType,
  SeatColor,
  VenueId,
} from '../types';

// ============================================================================
// World, Viewport & Ergonomics Constants
// ============================================================================

export const WORLD_WIDTH = 1280;
export const WORLD_HEIGHT = 720;
export const HUD_SAFE_TOP_Y = 68;
export const MIN_AISLE_CLEARANCE = 110;
export const MIN_HITBOX_SIZE = 56;
export const DRAG_THRESHOLD_PX = 12;
export const DOUBLE_TAP_WINDOW_MS = 320;
export const FIXED_STEP_MAX_DT = 0.05;
/** Longest real frame the game catches up on. A longer gap is a stall, not a slow phone. */
export const MAX_FRAME_DT = 0.2;
export const MAX_DPR = 2.5;

// ============================================================================
// 5-Color Outfit & Booth Tokens (High-Contrast + Colorblind Shapes)
// ============================================================================

export interface SeatColorToken {
  readonly color: SeatColor;
  readonly label: string;
  readonly fill: string;
  readonly highlight: string;
  readonly shadow: string;
  readonly shape: ColorblindShape;
  readonly shapeSymbol: string;
}

export const SEAT_COLORS: readonly SeatColor[] = [
  'red',
  'blue',
  'green',
  'yellow',
  'purple',
] as const;

export const SEAT_COLOR_TOKENS: Readonly<Record<SeatColor, SeatColorToken>> = {
  red: {
    color: 'red',
    label: 'Cherry Red',
    fill: '#E63946',
    highlight: '#FF7580',
    shadow: '#A81E2B',
    shape: 'diamond',
    shapeSymbol: '◆',
  },
  blue: {
    color: 'blue',
    label: 'Cobalt Blue',
    fill: '#2577E8',
    highlight: '#6AA8FF',
    shadow: '#164D9E',
    shape: 'circle',
    shapeSymbol: '●',
  },
  green: {
    color: 'green',
    label: 'Clover Green',
    fill: '#2EB85C',
    highlight: '#6FE092',
    shadow: '#1B7D3C',
    shape: 'triangle',
    shapeSymbol: '▲',
  },
  yellow: {
    color: 'yellow',
    label: 'Sunny Gold',
    fill: '#F4B400',
    highlight: '#FFE066',
    shadow: '#B87D00',
    shape: 'star',
    shapeSymbol: '★',
  },
  purple: {
    color: 'purple',
    label: 'Grape Berry',
    fill: '#9B4DCA',
    highlight: '#C98AF0',
    shadow: '#66268F',
    shape: 'square',
    shapeSymbol: '■',
  },
} as const;

export const NEUTRAL_BOOTH_TOKEN = {
  label: 'Neutral Diner Tan',
  fill: '#D8B892',
  highlight: '#EDD5B7',
  shadow: '#AC8A63',
} as const;

export const INK_PRIMARY = '#2B1D17';
export const INK_DEEP = '#1F1410';

// ============================================================================
// Core Gameplay, FSM & Hazard Rule Constants
// ============================================================================

export const MAX_WALKOUTS = 5;
export const MAX_QUEUE_SLOTS = 5;
export const MAX_WAITRESS_ACTION_QUEUE = 8;
export const DEFAULT_WAITRESS_HANDS = 2 as const;
export const CARRY_FOUR_HANDS = 4 as const;
export const BASE_WAITRESS_SPEED = 240;
/** Arrival distance threshold (px) from Dizzy's center to a queued task's targetPos / station or table servicePos. */
export const WAITRESS_INTERACT_RADIUS = 38;
export const FAST_WAITRESS_SPEED_MULT = 1.45;
export const PATIENT_PEOPLE_DECAY_MULT = 0.65;

export const DEFAULT_MAX_HEARTS = 3.0;
export const FLASH_HEART_THRESHOLD = 1.0;
export const FLAMING_EYES_HEART_THRESHOLD = 0.35;
export const MOPSY_CURED_HEARTS = 2.0;
export const DAHLIA_START_HEARTS = 1.5;
// Applies only to time spent waiting, before hats, boosts and booth upgrades.
export const PATIENCE_DURATION_MULT = 2;
export const COOKING_PATIENCE_DECAY_MULT = 0.85;

export const SPILL_STINK_DELAY_SEC = 6.0;
export const SPILL_STINK_DRAIN_PER_SEC = 0.04;
export const SPILL_STINK_RADIUS_PX = 220;
export const SPILL_FLIGHT_SEC = 0.4;
export const SPILL_HITBOX_RADIUS = 28; // 56x56 interactive bounding box
export const WAITRESS_MOP_DURATION_SEC = 3;
export const HELPER_MOVE_SPEED = 190;
export const HELPER_MOP_DURATION_SEC = 1.0;

export const JINX_ESCAPE_DURATION_SEC = 4.0;
export const GUS_CHAT_DURATION_SEC = 1.5;
export const MARLOWE_JUKEBOX_HEART_PENALTY = 0.5;
export const TABLE_SIZE_MISMATCH_HEART_PENALTY = 1.0;
export const TABLE_SIZE_MISMATCH_DECAY_MULT = 1.4;

export const ROCKET_WARNING_DURATION_SEC = 4.5;
/** Extra time to deal with rockets and photographers on a location's first ten shifts. */
export const OPENING_HAZARD_EXTRA_SEC = 2.5;
export const ROCKET_SHIELD_DURATION_SEC = 0.5;
export const PAPARAZZI_SPAWN_INTERVAL_SEC = 7.0;
export const PAPARAZZI_APPROACH_DURATION_SEC = 5.0;
export const PAPARAZZI_TAPS_TO_SHOO = 2;
export const PAPARAZZI_HEART_PENALTY = 0.5;
export const BOSS_ATTACK_FLIGHT_DURATION_SEC = 4.5;
export const BOSS_BROKEN_HEART_PENALTY = 1.0;
export const BOSS_STATION_BOMB_COOLDOWNS = 2;
export const BARON_CRUMB_WRECK_HEART_THRESHOLD = 0.5;
export const BARON_CRUMB_WRECK_DURATION_SEC = 8.0;

// ============================================================================
// Scoring, Chains, Heart Relief, Penalties & Coin Conversion
// ============================================================================

export const BASE_ACTION_POINTS: Readonly<Record<ChainableActionType, number>> = {
  TAKE_ORDER: 20,
  DELIVER_FOOD: 50,
  DELIVER_DRINK_OR_DESSERT: 100,
  PICK_UP_CHECK: 50,
  CLEAR_DISHES: 30,
} as const;

export const CHAINABLE_ACTIONS: readonly ChainableActionType[] = [
  'TAKE_ORDER',
  'DELIVER_FOOD',
  'DELIVER_DRINK_OR_DESSERT',
  'PICK_UP_CHECK',
  'CLEAR_DISHES',
] as const;

export const NON_BREAKING_ACTIONS: readonly NonBreakingActionType[] = [
  'DROP_ORDER_WHEEL',
  'DROP_DISH_BIN',
  'CLEAN_SPILL',
  'DELIVER_MENU',
  'DELIVER_SOOTHING_COFFEE',
  'SEAT_CUSTOMER',
  'ACTIVATE_JUKEBOX',
  'PICK_UP_COOKED_DISH',
  'PICK_UP_COFFEE',
  'PICK_UP_MENU',
  'PICK_UP_SNACK',
  'SHIELD_ROCKET',
  'CATCH_JINX',
  'SHOO_PAPARAZZI',
  'CANCEL_BOSS_ATTACK',
] as const;

export const MAX_ACTION_CHAIN = 5;
export const COLOR_MATCH_BASE_POINTS = 100; // 100 * matchedSeats * colorStreak
export const MAX_COLOR_STREAK = 5;
export const HEART_TIP_POINTS_PER_HEART = 50; // hearts * 50 * tipMultiplier * partySize
export const HAZARD_INTERRUPT_BONUS_POINTS = 50;

// Each location is a small step up from the one before. The first is unchanged.
/** Extra guests added to the end of Story and Hard shifts, by location order. */
export const VENUE_EXTRA_GUESTS = [0, 1, 1, 2, 2, 2] as const;
/** How much faster hearts drain with each location. */
export const VENUE_PATIENCE_STEP = 0.03;
/** How much sooner the next mess lands with each location. */
export const VENUE_MESS_STEP = 0.03;

// Heart relief amounts
export const COLOR_MATCH_HEART_RELIEF = 1.0;
export const ORDER_TAKEN_HEART_RELIEF = 0.5;
export const FOOD_DELIVERED_HEART_RELIEF = 0.5;
export const COFFEE_SOOTHE_HEART_RELIEF = 1.0;
export const MENU_SOOTHE_HEART_RELIEF = 1.0;
/** Share of the usual choosing time left for a group that got a menu in line. */
export const EARLY_MENU_READ_SHARE = 0.35;
export const JUKEBOX_SOOTHE_HEART_RELIEF = 1.0;

// Penalties (signed constants; ScoreBreakdown.walkoutPenalties stores Math.abs(penalty))
export const WALKOUT_LINE_PENALTY = -200;
export const WALKOUT_SEATED_PENALTY = -300;
export const JINX_ESCAPE_PENALTY = -150;

// Coins & Progression
export const SCORE_PER_COIN = 20;
export const STAR_2_BONUS_COINS = 50;
export const STAR_3_BONUS_COINS = 125;
export const STARTING_COINS = 0;
export const MAX_PRE_SHIFT_BOOSTS = 3;
export const VENUE_UNLOCK_MIN_STARS = 10;

export const BASE_COFFEE_BREW_SEC = 4.5;

export const VENUE_BASE_COOK_TIME_SEC: Readonly<Record<VenueId, number>> = {
  hustle_hash: 16.5,
  lagoon_luau: 18,
  moonbase_malt: 19.5,
  rusty_spur: 18.5,
  frostbite: 18.5,
  hollywood: 18.5,
} as const;
