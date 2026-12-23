import { extraShifts } from './chapters';
import { masteryShift } from './mastery';
import { weeklyShift } from './weekly';
import type {
  CustomerArchetypeId,
  EndlessVenueConfig,
  LevelConfig,
  SeatColor,
  VenueConfig,
  VenueId,
  WaveSpawnEntry,
} from '../types';
import { VENUE_BASE_COOK_TIME_SEC, VENUE_EXTRA_GUESTS, VENUE_MESS_STEP, VENUE_UNLOCK_MIN_STARS } from './constants';
import { MAIN_DISHES_BY_VENUE } from './recipes';
import { hardGoals, levelGoals } from './difficulty';
import { CUSTOMER_ARCHETYPES, locals, REGULAR_CUSTOMER_IDS } from './customers';

function wave(
  delaySec: number,
  archetype: CustomerArchetypeId,
  colors: SeatColor[],
  requestsSnack?: boolean,
): WaveSpawnEntry {
  return requestsSnack
    ? { delaySec, archetype, partySize: colors.length, colors, requestsSnack: true }
    : { delaySec, archetype, partySize: colors.length, colors };
}

// ============================================================================
// 3 original Venues
// ============================================================================

export const VENUES: Readonly<Record<VenueId, VenueConfig>> = {
  hustle_hash: {
    id: 'hustle_hash',
    name: 'Dizzys Diner',
    subtitle: '1950s Classic Retro Diner',
    orderIndex: 0,
    baseCookTimeSec: VENUE_BASE_COOK_TIME_SEC.hustle_hash,
    hasSnackStation: false,
    hasSpills: true,
    hasRocketBlasts: false,
    helperKind: 'moppo',
    helperName: 'Moppo',
    unlockRequirement: {
      previousVenueId: null,
      minStarsInPreviousVenue: 0,
      requireFinalShiftCompleted: false,
    },
    themeTag: 'americana_1950s',
    dishIds: MAIN_DISHES_BY_VENUE.hustle_hash.map((d) => d.id),
    snackDishId: null,
    shiftIds: Array.from({ length: 30 }, (_, i) => 'hustle_hash_' + (i + 1)),
  },
  lagoon_luau: {
    id: 'lagoon_luau',
    name: 'Lagoon Luau Lounge',
    subtitle: 'Nautical Pier Seafood Diner',
    orderIndex: 1,
    baseCookTimeSec: VENUE_BASE_COOK_TIME_SEC.lagoon_luau,
    hasSnackStation: true,
    hasSpills: true,
    hasRocketBlasts: false,
    helperKind: 'swabbo',
    helperName: 'Swabbo',
    unlockRequirement: {
      previousVenueId: 'hustle_hash',
      minStarsInPreviousVenue: VENUE_UNLOCK_MIN_STARS,
      requireFinalShiftCompleted: true,
    },
    themeTag: 'nautical_pier',
    dishIds: MAIN_DISHES_BY_VENUE.lagoon_luau.map((d) => d.id),
    snackDishId: 'ds_key_lime_tart',
    shiftIds: Array.from({ length: 30 }, (_, i) => 'lagoon_luau_' + (i + 1)),
  },
  rusty_spur: {
    id: 'rusty_spur', name: 'Rusty Spur Saloon', subtitle: 'Sunset at Copper Canyon', orderIndex: 3,
    baseCookTimeSec: VENUE_BASE_COOK_TIME_SEC.rusty_spur,
    hasSnackStation: true, hasSpills: true, hasRocketBlasts: false,
    helperKind: 'moppo', helperName: 'Moppo',
    unlockRequirement: {
      previousVenueId: 'moonbase_malt', minStarsInPreviousVenue: VENUE_UNLOCK_MIN_STARS,
      requireFinalShiftCompleted: true,
    },
    themeTag: 'frontier', dishIds: MAIN_DISHES_BY_VENUE.rusty_spur.map(d => d.id),
    snackDishId: 'apple_pie', shiftIds: Array.from({ length: 30 }, (_, i) => 'rusty_spur_' + (i + 1)),
  },
  frostbite: {
    id: 'frostbite', name: 'Frostbite Café', subtitle: 'Mount Frost Alpine Lodge', orderIndex: 4,
    baseCookTimeSec: VENUE_BASE_COOK_TIME_SEC.frostbite,
    hasSnackStation: true, hasSpills: true, hasRocketBlasts: false,
    helperKind: 'swabbo', helperName: 'Swabbo',
    unlockRequirement: {
      previousVenueId: 'rusty_spur', minStarsInPreviousVenue: VENUE_UNLOCK_MIN_STARS,
      requireFinalShiftCompleted: true,
    },
    themeTag: 'alpine', dishIds: MAIN_DISHES_BY_VENUE.frostbite.map(d => d.id),
    snackDishId: 'forest_cake', shiftIds: Array.from({ length: 30 }, (_, i) => 'frostbite_' + (i + 1)),
  },
  hollywood: {
    id: 'hollywood', name: 'Hollywood Hideaway', subtitle: 'A Silver Screen Supper Club', orderIndex: 5,
    baseCookTimeSec: VENUE_BASE_COOK_TIME_SEC.hollywood,
    hasSnackStation: true, hasSpills: true, hasRocketBlasts: false,
    helperKind: 'moppo', helperName: 'Moppo',
    unlockRequirement: {
      previousVenueId: 'frostbite', minStarsInPreviousVenue: VENUE_UNLOCK_MIN_STARS,
      requireFinalShiftCompleted: true,
    },
    themeTag: 'art_deco', dishIds: MAIN_DISHES_BY_VENUE.hollywood.map(d => d.id),
    snackDishId: 'pink_sundae', shiftIds: Array.from({ length: 30 }, (_, i) => 'hollywood_' + (i + 1)),
  },
  moonbase_malt: {
    id: 'moonbase_malt',
    name: 'Moonbase Malt Shop',
    subtitle: 'Googie Space-Age Diner',
    orderIndex: 2,
    baseCookTimeSec: VENUE_BASE_COOK_TIME_SEC.moonbase_malt,
    hasSnackStation: true,
    hasSpills: true,
    hasRocketBlasts: true,
    helperKind: 'divert_o',
    helperName: 'Divert-O',
    unlockRequirement: {
      previousVenueId: 'lagoon_luau',
      minStarsInPreviousVenue: VENUE_UNLOCK_MIN_STARS,
      requireFinalShiftCompleted: true,
    },
    themeTag: 'googie_space',
    dishIds: MAIN_DISHES_BY_VENUE.moonbase_malt.map((d) => d.id),
    snackDishId: 'rd_starlight_parfait',
    shiftIds: Array.from({ length: 30 }, (_, i) => 'moonbase_malt_' + (i + 1)),
  },
} as const;

export const VENUE_LIST: readonly VenueConfig[] = [
  VENUES.hustle_hash,
  VENUES.lagoon_luau,
  VENUES.moonbase_malt,
  VENUES.rusty_spur, VENUES.frostbite, VENUES.hollywood,
] as const;

export const VENUE_VIP_ARCHETYPE: Readonly<Record<VenueId, CustomerArchetypeId>> = {
  hustle_hash: 'vip_marguerite',
  lagoon_luau: 'vip_lola',
  moonbase_malt: 'vip_baron_crumb',
  rusty_spur: 'vip_marguerite',
  frostbite: 'vip_baron_crumb',
  hollywood: 'vip_lola',
} as const;

// ============================================================================
// 15 Handcrafted Campaign Shifts (5 Per Venue)
// ============================================================================

const OPENING_SHIFTS: readonly LevelConfig[] = [
  // ── Venue 1: Dizzys Diner (Shifts 1–5) ────────────────────────────────
  {
    id: 'hustle_hash_1',
    venueId: 'hustle_hash',
    shiftNumber: 1,
    globalShiftIndex: 1,
    title: 'Grand Re-Opening!',
    isVipBossShift: false,
    tableCount: 4,
    shiftDurationSec: 74,
    starThresholds: [1600, 3400, 4900],
    objective: {
      type: 'serve_parties',
      target: 6,
      label: 'Serve 6 dining parties at booths',
    },
    allowedColors: ['red', 'blue'],
    featuredArchetypes: ['poppy'],
    waves: [
      wave(2, 'poppy', ['red', 'red']),
      wave(11, 'poppy', ['blue', 'blue']),
      wave(21, 'poppy', ['red', 'red']),
      wave(31, 'poppy', ['blue', 'blue', 'blue', 'blue']),
      wave(42, 'poppy', ['red', 'red', 'red', 'red']),
      wave(52, 'poppy', ['blue', 'blue']),
      wave(62, 'poppy', ['red', 'red']),
    ],
    enableSpills: false,
    spillIntervalSec: 0,
    enableRocketBlasts: false,
    rocketIntervalSec: 0,
    enableSnackOrders: false,
    isPowerOutageShift: false,
    jukeboxUnlockedByDefault: true,
    comicIntro: {
      speaker: 'chef',
      headline: 'Welcome Back to Dizzys Diner!',
      line: 'Lord Blackout opened Grub-Mart next door — seat guests at booths, drop tickets on my wheel, and carry hot plates straight out to tables!',
      highlightArchetype: 'poppy',
    },
    // Shown once the step-by-step guide is done.
    tutorialTips: [
      'Hearts running low in line? Tap the jukebox to cheer everyone up.',
    ],
  },
  {
    id: 'hustle_hash_2',
    venueId: 'hustle_hash',
    shiftNumber: 2,
    globalShiftIndex: 2,
    title: 'Lunch Rush & Color Chains',
    isVipBossShift: false,
    tableCount: 4,
    shiftDurationSec: 88,
    starThresholds: [2400, 4800, 6700],
    objective: {
      type: 'color_matches',
      target: 3,
      label: 'Score 3 Color-Match booth seatings',
    },
    allowedColors: ['red', 'blue', 'yellow'],
    featuredArchetypes: ['poppy', 'tilly'],
    waves: [
      wave(2, 'poppy', ['red', 'red']),
      wave(10, 'tilly', ['yellow', 'yellow']),
      wave(19, 'poppy', ['blue', 'blue', 'blue', 'blue']),
      wave(28, 'tilly', ['red', 'red']),
      wave(38, 'poppy', ['yellow', 'yellow', 'yellow', 'yellow']),
      wave(48, 'tilly', ['blue', 'blue']),
      wave(58, 'poppy', ['blue', 'blue', 'blue', 'blue']),
      wave(67, 'tilly', ['yellow', 'yellow']),
      wave(76, 'poppy', ['blue', 'blue']),
    ],
    enableSpills: false,
    spillIntervalSec: 0,
    enableRocketBlasts: false,
    rocketIntervalSec: 0,
    enableSnackOrders: false,
    isPowerOutageShift: false,
    jukeboxUnlockedByDefault: true,
    comicIntro: {
      speaker: 'waitress',
      headline: 'Business Lunch & Color Combos!',
      line: 'Tilly eats fast and tips big, but has a short fuse — use podium menus or coffee and match booth colors for huge bonuses!',
      highlightArchetype: 'tilly',
    },
    tutorialTips: [
      'Seating guests on matching booth colors awards a Color Bonus and restores +1 heart!',
      'No match free? Guests can wait in line. Watch their hearts and seat them when their color opens.',
    ],
  },
  {
    id: 'hustle_hash_3',
    venueId: 'hustle_hash',
    shiftNumber: 3,
    globalShiftIndex: 3,
    title: 'Double Espresso & Bookworms',
    isVipBossShift: false,
    tableCount: 4,
    shiftDurationSec: 96,
    starThresholds: [2600, 5200, 7200],
    objective: {
      type: 'serve_coffees',
      target: 4,
      label: 'Serve 4 hot coffees to seated guests',
    },
    allowedColors: ['red', 'blue', 'green', 'yellow'],
    featuredArchetypes: ['poppy', 'tilly', 'bruno', 'fizz'],
    waves: [
      wave(2, 'poppy', ['red', 'red']),
      wave(9, 'fizz', ['green', 'green']),
      wave(18, 'bruno', ['blue', 'blue', 'blue', 'blue']),
      wave(27, 'tilly', ['red', 'red']),
      wave(36, 'fizz', ['yellow', 'yellow']),
      wave(46, 'poppy', ['green', 'green', 'green', 'green']),
      wave(56, 'bruno', ['blue', 'blue']),
      wave(65, 'tilly', ['yellow', 'yellow']),
      wave(74, 'fizz', ['red', 'red']),
      wave(84, 'poppy', ['green', 'green']),
    ],
    enableSpills: true,
    spillIntervalSec: 26,
    enableRocketBlasts: false,
    rocketIntervalSec: 0,
    enableSnackOrders: false,
    isPowerOutageShift: false,
    jukeboxUnlockedByDefault: true,
    comicIntro: {
      speaker: 'chef',
      headline: 'Fizz Malone & SlippyDishes!',
      line: 'Fizz Malone skips menus and ONLY wants 2 hot coffees straight from the carafe — and watch out for spills!',
      highlightArchetype: 'fizz',
    },
    tutorialTips: [
      'Fizz Malone rejects menus and orders 2 straight coffees — tap the Coffee Brewer to pour!',
      'Tap spills, dropped food and litter to clean the floor.',
    ],
  },
  {
    id: 'hustle_hash_4',
    venueId: 'hustle_hash',
    shiftNumber: 4,
    globalShiftIndex: 4,
    title: 'Catch That Dine-and-Dasher!',
    isVipBossShift: false,
    tableCount: 4,
    shiftDurationSec: 104,
    starThresholds: [2900, 5700, 7800],
    objective: {
      type: 'clean_spills',
      target: 2,
      label: 'Clean up 2 floor messes',
    },
    allowedColors: ['red', 'blue', 'green', 'yellow', 'purple'],
    featuredArchetypes: ['poppy', 'tilly', 'bruno', 'fizz', 'jinx'],
    waves: [
      wave(2, 'poppy', ['purple', 'purple']),
      wave(9, 'jinx', ['red', 'red']),
      wave(17, 'tilly', ['blue', 'blue', 'blue', 'blue']),
      wave(26, 'fizz', ['green', 'green']),
      wave(35, 'jinx', ['purple', 'red']),
      wave(44, 'bruno', ['yellow', 'yellow', 'yellow', 'yellow']),
      wave(54, 'poppy', ['red', 'red']),
      wave(63, 'tilly', ['blue', 'blue']),
      wave(72, 'jinx', ['green', 'green']),
      wave(82, 'fizz', ['yellow', 'yellow']),
      wave(92, 'poppy', ['purple', 'purple']),
    ],
    enableSpills: true,
    spillIntervalSec: 20,
    enableRocketBlasts: false,
    rocketIntervalSec: 0,
    enableSnackOrders: false,
    isPowerOutageShift: false,
    jukeboxUnlockedByDefault: true,
    comicIntro: {
      speaker: 'waitress',
      headline: 'Watch Out for Jinx!',
      line: 'Tap sunglasses-wearing Jinx the instant he bolts after eating, and clean up any messes!',
      highlightArchetype: 'jinx',
    },
    tutorialTips: [
      'When Jinx finishes eating, tap him as he runs for the door. Your chain is safe!',
    ],
  },
  {
    id: 'hustle_hash_5',
    venueId: 'hustle_hash',
    shiftNumber: 5,
    globalShiftIndex: 5,
    title: 'VIP Boss: Critic Marguerite Visits!',
    isVipBossShift: true,
    tableCount: 4,
    shiftDurationSec: 112,
    starThresholds: [3100, 4500, 5700],
    objective: {
      type: 'satisfy_vip',
      target: 2,
      label: 'Satisfy VIP Marguerite with 2+ hearts',
      vipArchetype: 'vip_marguerite',
    },
    allowedColors: ['red', 'blue', 'green', 'yellow', 'purple'],
    featuredArchetypes: ['poppy', 'tilly', 'bruno', 'fizz', 'jinx', 'vip_marguerite'],
    // Three opening pairs leave one of the four booths free for turnover.
    // Give the critic's first course room before seating another four-top.
    waves: [
      wave(2, 'poppy', ['red', 'red']),
      wave(15, 'tilly', ['blue', 'blue']),
      wave(27, 'vip_marguerite', ['red', 'red']),
      wave(58, 'bruno', ['green', 'green', 'green', 'green']),
      wave(75, 'fizz', ['yellow', 'yellow']),
      wave(90, 'jinx', ['blue', 'blue']),
      wave(103, 'tilly', ['purple', 'purple', 'red', 'red']),
    ],
    enableSpills: true,
    spillIntervalSec: 20,
    enableRocketBlasts: false,
    rocketIntervalSec: 0,
    enableSnackOrders: false,
    isPowerOutageShift: false,
    jukeboxUnlockedByDefault: true,
    comicIntro: {
      speaker: 'chef',
      headline: 'VIP Boss Shift: Critic Marguerite!',
      line: 'Marguerite wants two courses. Take the second order right after the first meal and finish with at least 2 hearts.',
      highlightArchetype: 'vip_marguerite',
    },
  },

  // ── Venue 2: Lagoon Luau Lounge (Shifts 6–10) ─────────────────────────────────
  {
    id: 'lagoon_luau_1',
    venueId: 'lagoon_luau',
    shiftNumber: 1,
    globalShiftIndex: 6,
    title: 'Welcome to the Pier!',
    isVipBossShift: false,
    tableCount: 4,
    shiftDurationSec: 100,
    starThresholds: [3400, 6800, 10600],
    objective: {
      type: 'serve_snacks',
      target: 3,
      label: 'Serve 3 Key Lime Tarts from Snack Counter',
    },
    allowedColors: ['red', 'blue', 'green', 'yellow'],
    featuredArchetypes: ['poppy', 'tilly', 'odo', 'marlowe'],
    waves: [
      wave(2, 'poppy', ['blue', 'blue'], true),
      wave(9, 'odo', ['green', 'green', 'green', 'green']),
      wave(17, 'marlowe', ['red', 'red'], true),
      wave(25, 'tilly', ['yellow', 'yellow']),
      wave(34, 'poppy', ['blue', 'blue', 'blue', 'blue', 'blue', 'blue']),
      wave(43, 'marlowe', ['green', 'green'], true),
      wave(52, 'odo', ['red', 'red', 'red', 'red']),
      wave(61, 'tilly', ['yellow', 'yellow'], true),
      wave(70, 'poppy', ['blue', 'blue']),
      wave(79, 'marlowe', ['green', 'green', 'green', 'green'], true),
      wave(88, 'odo', ['red', 'red']),
    ],
    enableSpills: true,
    spillIntervalSec: 24,
    enableRocketBlasts: false,
    rocketIntervalSec: 0,
    enableSnackOrders: true,
    isPowerOutageShift: false,
    jukeboxUnlockedByDefault: true,
    comicIntro: {
      speaker: 'waitress',
      headline: 'Ahoy, Lagoon Luau Lounge!',
      line: 'Serve Key Lime Tarts from the Snack Counter for extra chain points — and don’t play the Jukebox while Marlowe is in line!',
      highlightArchetype: 'marlowe',
    },
    tutorialTips: [
      'Lagoon Luau Lounge adds a 6-top booth and a Snack Counter for Key Lime Tart side orders!',
      'Warning: playing the Jukebox calms the line, but annoys Marlowe (-0.5 heart).',
    ],
  },
  {
    id: 'lagoon_luau_2',
    venueId: 'lagoon_luau',
    shiftNumber: 2,
    globalShiftIndex: 7,
    title: 'Cheering Up Mopsy',
    isVipBossShift: false,
    tableCount: 4,
    shiftDurationSec: 108,
    starThresholds: [3700, 7400, 11400],
    objective: {
      type: 'color_matches',
      target: 4,
      label: 'Score 4 Color-Match booth seatings',
    },
    allowedColors: ['blue', 'green', 'purple'],
    featuredArchetypes: ['poppy', 'odo', 'marlowe', 'fizz', 'mopsy'],
    waves: [
      wave(2, 'poppy', ['blue', 'blue']),
      wave(9, 'mopsy', ['purple', 'purple']),
      wave(17, 'odo', ['blue', 'blue', 'blue', 'blue']),
      wave(25, 'fizz', ['green', 'green']),
      wave(34, 'marlowe', ['purple', 'purple', 'purple', 'purple', 'purple', 'purple'], true),
      wave(43, 'mopsy', ['blue', 'purple']),
      wave(52, 'poppy', ['green', 'green', 'green', 'green']),
      wave(61, 'marlowe', ['purple', 'purple'], true),
      wave(70, 'mopsy', ['green', 'green']),
      wave(79, 'odo', ['blue', 'blue', 'blue', 'blue']),
      wave(88, 'fizz', ['purple', 'purple']),
      wave(96, 'poppy', ['green', 'green']),
    ],
    enableSpills: true,
    spillIntervalSec: 22,
    enableRocketBlasts: false,
    rocketIntervalSec: 0,
    enableSnackOrders: true,
    isPowerOutageShift: false,
    jukeboxUnlockedByDefault: true,
    comicIntro: {
      speaker: 'chef',
      headline: 'Blue Hearts Need a Menu!',
      line: 'Mopsy arrives with blue hearts — grab a Menu from the Host Podium and deliver it to him in line before seating him!',
      highlightArchetype: 'mopsy',
    },
    tutorialTips: [
      'Tap the podium for a menu, then tap Mopsy in line to cure his blue hearts.',
    ],
  },
  {
    id: 'lagoon_luau_3',
    venueId: 'lagoon_luau',
    shiftNumber: 3,
    globalShiftIndex: 8,
    title: 'Diva on Deck: Dahlia Arrives',
    isVipBossShift: false,
    tableCount: 4,
    shiftDurationSec: 114,
    starThresholds: [4100, 8200, 12400],
    objective: {
      type: 'no_walkouts',
      target: 0,
      label: 'Finish the shift with 0 walkouts',
    },
    allowedColors: ['red', 'blue', 'green', 'yellow'],
    featuredArchetypes: ['poppy', 'tilly', 'odo', 'mopsy', 'dahlia', 'jinx'],
    waves: [
      wave(2, 'poppy', ['red', 'red'], true),
      wave(9, 'dahlia', ['yellow', 'yellow']),
      wave(17, 'mopsy', ['blue', 'blue', 'blue', 'blue']),
      wave(25, 'tilly', ['red', 'red']),
      wave(33, 'odo', ['green', 'green', 'green', 'green', 'green', 'green']),
      wave(42, 'jinx', ['yellow', 'yellow'], true),
      wave(51, 'dahlia', ['blue', 'blue']),
      wave(60, 'poppy', ['red', 'red', 'red', 'red'], true),
      wave(69, 'mopsy', ['green', 'green']),
      wave(77, 'tilly', ['yellow', 'yellow', 'yellow', 'yellow']),
      wave(86, 'dahlia', ['blue', 'blue'], true),
      wave(94, 'jinx', ['red', 'red']),
      wave(102, 'odo', ['green', 'green']),
    ],
    enableSpills: true,
    spillIntervalSec: 20,
    enableRocketBlasts: false,
    rocketIntervalSec: 0,
    enableSnackOrders: true,
    isPowerOutageShift: false,
    jukeboxUnlockedByDefault: true,
    comicIntro: {
      speaker: 'waitress',
      headline: 'Keep Dahlia Smiling!',
      line: 'Dahlia enters already grumpy at 1.5 hearts, but menus and coffee boost her +1.5 hearts for a massive diva tip — zero walkouts today!',
      highlightArchetype: 'dahlia',
    },
  },
  {
    id: 'lagoon_luau_4',
    venueId: 'lagoon_luau',
    shiftNumber: 4,
    globalShiftIndex: 9,
    title: 'High Tide Dinner Rush',
    isVipBossShift: false,
    tableCount: 4,
    shiftDurationSec: 120,
    starThresholds: [4600, 9200, 14000],
    objective: {
      type: 'action_chain',
      target: 3,
      label: 'Reach a x3 Action Chain streak',
    },
    allowedColors: ['red', 'blue', 'green', 'yellow', 'purple'],
    featuredArchetypes: [
      'poppy',
      'tilly',
      'bruno',
      'fizz',
      'jinx',
      'odo',
      'marlowe',
      'mopsy',
      'dahlia',
    ],
    waves: [
      wave(2, 'poppy', ['blue', 'blue'], true),
      wave(8, 'tilly', ['red', 'red']),
      wave(15, 'marlowe', ['green', 'green', 'green', 'green']),
      wave(23, 'fizz', ['yellow', 'yellow']),
      wave(31, 'dahlia', ['purple', 'purple'], true),
      wave(39, 'odo', ['blue', 'blue', 'blue', 'blue', 'blue', 'blue']),
      wave(48, 'mopsy', ['red', 'red', 'blue', 'blue']),
      wave(56, 'jinx', ['green', 'green'], true),
      wave(65, 'tilly', ['yellow', 'yellow']),
      wave(73, 'bruno', ['purple', 'purple', 'purple', 'purple']),
      wave(82, 'dahlia', ['blue', 'blue'], true),
      wave(90, 'marlowe', ['red', 'red', 'red', 'red', 'red', 'red']),
      wave(99, 'fizz', ['green', 'green']),
      wave(108, 'poppy', ['yellow', 'yellow']),
    ],
    enableSpills: true,
    spillIntervalSec: 18,
    enableRocketBlasts: false,
    rocketIntervalSec: 0,
    enableSnackOrders: true,
    isPowerOutageShift: false,
    jukeboxUnlockedByDefault: true,
    comicIntro: {
      speaker: 'chef',
      headline: 'Chain Those Actions!',
      line: 'Hit a x3 Action Chain! Dropping tickets on my wheel or dishes in the bin NEVER breaks your streak!',
      highlightArchetype: 'tilly',
    },
  },
  {
    id: 'lagoon_luau_5',
    venueId: 'lagoon_luau',
    shiftNumber: 5,
    globalShiftIndex: 10,
    title: 'VIP Boss: Lights, Camera, Lola!',
    isVipBossShift: true,
    tableCount: 4,
    shiftDurationSec: 124,
    starThresholds: [4600, 9200, 14000],
    objective: {
      type: 'satisfy_vip',
      target: 1,
      label: 'Satisfy VIP Lola Starling with 1+ heart',
      vipArchetype: 'vip_lola',
    },
    allowedColors: ['red', 'blue', 'green', 'yellow', 'purple'],
    featuredArchetypes: [
      'poppy',
      'tilly',
      'odo',
      'marlowe',
      'mopsy',
      'dahlia',
      'jinx',
      'fizz',
      'vip_lola',
    ],
    waves: [
      wave(2, 'poppy', ['blue', 'blue'], true),
      wave(9, 'tilly', ['purple', 'purple']),
      wave(16, 'odo', ['green', 'green', 'green', 'green']),
      wave(24, 'vip_lola', ['purple', 'purple']),
      wave(33, 'marlowe', ['red', 'red'], true),
      wave(41, 'mopsy', ['blue', 'blue', 'blue', 'blue', 'blue', 'blue']),
      wave(50, 'dahlia', ['yellow', 'yellow']),
      wave(59, 'jinx', ['green', 'green'], true),
      wave(68, 'tilly', ['purple', 'purple', 'purple', 'purple']),
      wave(77, 'fizz', ['red', 'red']),
      wave(86, 'dahlia', ['blue', 'blue'], true),
      wave(95, 'marlowe', ['yellow', 'yellow', 'yellow', 'yellow']),
      wave(103, 'odo', ['green', 'green']),
      wave(112, 'poppy', ['purple', 'purple']),
    ],
    enableSpills: true,
    spillIntervalSec: 19,
    enableRocketBlasts: false,
    rocketIntervalSec: 0,
    enableSnackOrders: true,
    isPowerOutageShift: false,
    jukeboxUnlockedByDefault: true,
    comicIntro: {
      speaker: 'waitress',
      headline: 'VIP Boss Shift: Lola Starling!',
      line: 'Movie star Lola Starling is dining incognito — tap swarming Paparazzi right away to shoo them off and unlock Moonbase Malt Shop!',
      highlightArchetype: 'vip_lola',
    },
  },

  // ── Venue 3: Moonbase Malt Shop (Shifts 11–15) ──────────────────────────────────
  {
    id: 'moonbase_malt_1',
    venueId: 'moonbase_malt',
    shiftNumber: 1,
    globalShiftIndex: 11,
    title: 'Blast Off & Polite Guests',
    isVipBossShift: false,
    tableCount: 4,
    shiftDurationSec: 112,
    starThresholds: [4400, 8800, 13400],
    objective: {
      type: 'shield_rockets',
      target: 2,
      label: 'Shield 2 booths from Rocket Blasts',
    },
    allowedColors: ['red', 'blue', 'green', 'yellow', 'purple'],
    featuredArchetypes: ['poppy', 'tilly', 'fizz', 'odo', 'gus'],
    waves: [
      wave(2, 'poppy', ['purple', 'purple'], true),
      wave(9, 'gus', ['blue', 'blue']),
      wave(17, 'tilly', ['red', 'red', 'red', 'red']),
      wave(25, 'fizz', ['green', 'green']),
      wave(33, 'odo', ['yellow', 'yellow', 'yellow', 'yellow', 'yellow', 'yellow']),
      wave(42, 'gus', ['purple', 'purple'], true),
      wave(50, 'poppy', ['blue', 'blue', 'blue', 'blue']),
      wave(59, 'tilly', ['red', 'red'], true),
      wave(67, 'fizz', ['green', 'green']),
      wave(75, 'gus', ['yellow', 'yellow', 'yellow', 'yellow']),
      wave(84, 'poppy', ['purple', 'purple', 'purple', 'purple', 'purple', 'purple']),
      wave(92, 'tilly', ['blue', 'blue'], true),
      wave(100, 'odo', ['red', 'red']),
    ],
    enableSpills: true,
    spillIntervalSec: 24,
    enableRocketBlasts: true,
    rocketIntervalSec: 22,
    enableSnackOrders: true,
    isPowerOutageShift: false,
    jukeboxUnlockedByDefault: true,
    comicIntro: {
      speaker: 'chef',
      headline: 'Welcome to Moonbase Malt Shop!',
      line: 'Tap Rocket Blast warnings over booths so Dizzy shields the plates — and watch out for polite Gus Gobble chatting at tables!',
      highlightArchetype: 'gus',
    },
    tutorialTips: [
      'Tap Rocket Blast warnings above booths so Dizzy shields the plates in time!',
      'Gus Gobble lets others cut ahead in line and chats with Dizzy for 1.5s per table visit.',
    ],
  },
  {
    id: 'moonbase_malt_2',
    venueId: 'moonbase_malt',
    shiftNumber: 2,
    globalShiftIndex: 12,
    title: 'Booths Just Right: Otto & Nook',
    isVipBossShift: false,
    tableCount: 4,
    shiftDurationSec: 120,
    starThresholds: [4800, 9600, 14600],
    objective: {
      type: 'color_matches',
      target: 4,
      label: 'Score 4 Color-Match booth seatings',
    },
    allowedColors: ['red', 'blue', 'green'],
    featuredArchetypes: ['poppy', 'gus', 'otto', 'nook', 'dahlia', 'marlowe'],
    waves: [
      wave(2, 'nook', ['red', 'red']),
      wave(9, 'otto', ['blue', 'blue']),
      wave(17, 'poppy', ['green', 'green']),
      wave(25, 'gus', ['red', 'red', 'red', 'red']),
      wave(33, 'otto', ['blue', 'blue', 'blue', 'blue', 'blue', 'blue'], true),
      wave(41, 'nook', ['green', 'green', 'green', 'green']),
      wave(50, 'dahlia', ['red', 'red'], true),
      wave(58, 'marlowe', ['blue', 'blue', 'blue', 'blue']),
      wave(67, 'nook', ['green', 'green']),
      wave(75, 'otto', ['red', 'red', 'red', 'red'], true),
      wave(83, 'gus', ['blue', 'blue', 'blue', 'blue', 'blue', 'blue']),
      wave(91, 'dahlia', ['green', 'green'], true),
      wave(99, 'poppy', ['red', 'red', 'green', 'green']),
      wave(108, 'marlowe', ['blue', 'blue']),
    ],
    enableSpills: true,
    spillIntervalSec: 22,
    enableRocketBlasts: true,
    rocketIntervalSec: 24,
    enableSnackOrders: true,
    isPowerOutageShift: false,
    jukeboxUnlockedByDefault: true,
    comicIntro: {
      speaker: 'waitress',
      headline: 'Seating Puzzle: Otto & Nook!',
      line: 'Claustrophobic Otto needs a roomy 4-top or 6-top booth, while shy Nook prefers a cozy 2-top or 4-top!',
      highlightArchetype: 'otto',
    },
    tutorialTips: [
      'Even in a party of 2, Otto hates cramped 2-top booths — give him a 4-top or 6-top!',
    ],
  },
  {
    id: 'moonbase_malt_3',
    venueId: 'moonbase_malt',
    shiftNumber: 3,
    globalShiftIndex: 13,
    title: 'Orbital Snack Frenzy',
    isVipBossShift: false,
    tableCount: 4,
    shiftDurationSec: 124,
    starThresholds: [5400, 10800, 16200],
    objective: {
      type: 'serve_snacks',
      target: 4,
      label: 'Serve 4 Starlight Parfaits to tables',
    },
    allowedColors: ['red', 'blue', 'green', 'yellow', 'purple'],
    featuredArchetypes: ['tilly', 'otto', 'fizz', 'nook', 'mopsy', 'dahlia', 'jinx', 'gus'],
    waves: [
      wave(2, 'tilly', ['yellow', 'yellow'], true),
      wave(9, 'otto', ['purple', 'purple']),
      wave(16, 'fizz', ['red', 'red']),
      wave(23, 'nook', ['blue', 'blue'], true),
      wave(31, 'mopsy', ['green', 'green', 'green', 'green', 'green', 'green']),
      wave(39, 'dahlia', ['yellow', 'yellow'], true),
      wave(47, 'jinx', ['purple', 'purple']),
      wave(55, 'gus', ['red', 'red', 'red', 'red'], true),
      wave(63, 'otto', ['blue', 'blue', 'blue', 'blue']),
      wave(71, 'nook', ['green', 'green'], true),
      wave(79, 'tilly', ['yellow', 'yellow', 'yellow', 'yellow', 'yellow', 'yellow']),
      wave(87, 'fizz', ['purple', 'purple']),
      wave(95, 'dahlia', ['red', 'red'], true),
      wave(103, 'jinx', ['blue', 'blue', 'blue', 'blue']),
      wave(112, 'gus', ['green', 'green']),
    ],
    enableSpills: true,
    spillIntervalSec: 20,
    enableRocketBlasts: true,
    rocketIntervalSec: 22,
    enableSnackOrders: true,
    isPowerOutageShift: false,
    jukeboxUnlockedByDefault: true,
    comicIntro: {
      speaker: 'chef',
      headline: 'Heavy Rocket Traffic!',
      line: 'Serve 4 Starlight Parfaits through the launch rush — and consider hiring Divert-O in the Upgrade Shop!',
      highlightArchetype: 'nook',
    },
  },
  {
    id: 'moonbase_malt_4',
    venueId: 'moonbase_malt',
    shiftNumber: 4,
    globalShiftIndex: 14,
    title: 'Blackout! Lord Blackout Cuts the Power',
    isVipBossShift: false,
    tableCount: 4,
    shiftDurationSec: 124,
    starThresholds: [5000, 10200, 15400],
    objective: {
      type: 'color_matches',
      target: 4,
      label: 'Score 4 Color-Match booth seatings in the dark',
    },
    allowedColors: ['red', 'blue', 'yellow'],
    featuredArchetypes: [
      'poppy',
      'otto',
      'nook',
      'tilly',
      'odo',
      'mopsy',
      'marlowe',
      'gus',
      'bruno',
    ],
    waves: [
      wave(2, 'poppy', ['red', 'red']),
      wave(9, 'otto', ['blue', 'blue', 'blue', 'blue']),
      wave(17, 'nook', ['yellow', 'yellow']),
      wave(24, 'tilly', ['red', 'red'], true),
      wave(32, 'odo', ['blue', 'blue', 'blue', 'blue', 'blue', 'blue']),
      wave(40, 'mopsy', ['yellow', 'yellow', 'yellow', 'yellow']),
      wave(48, 'marlowe', ['red', 'red'], true),
      wave(56, 'gus', ['blue', 'blue', 'blue', 'blue']),
      wave(64, 'bruno', ['yellow', 'yellow']),
      wave(72, 'otto', ['red', 'red', 'red', 'red', 'red', 'red'], true),
      wave(80, 'nook', ['blue', 'yellow']),
      wave(88, 'tilly', ['yellow', 'yellow', 'yellow', 'yellow']),
      wave(96, 'poppy', ['red', 'red'], true),
      wave(104, 'marlowe', ['blue', 'blue', 'blue', 'blue']),
      wave(112, 'gus', ['yellow', 'yellow']),
    ],
    enableSpills: true,
    spillIntervalSec: 22,
    enableRocketBlasts: true,
    rocketIntervalSec: 26,
    enableSnackOrders: true,
    isPowerOutageShift: true,
    jukeboxUnlockedByDefault: true,
    comicIntro: {
      speaker: 'waitress',
      headline: 'Power Outage Monochrome Challenge!',
      line: 'Lord Blackout cut the lights — everything is grayscale! Match the geometric color badges (◆ ● ▲ ★ ■) to keep chaining booth colors!',
      highlightArchetype: 'poppy',
    },
    tutorialTips: [
      'In the blackout, match the ◆ ● ★ shapes on outfits and booths!',
    ],
  },
  {
    id: 'moonbase_malt_5',
    venueId: 'moonbase_malt',
    shiftNumber: 5,
    globalShiftIndex: 15,
    title: 'VIP Visit: Baron Von Crumb!',
    isVipBossShift: true,
    tableCount: 4,
    shiftDurationSec: 132,
    starThresholds: [5800, 11600, 17400],
    objective: {
      type: 'satisfy_vip',
      target: 1,
      label: 'Satisfy VIP Baron Von Crumb with 1+ heart',
      vipArchetype: 'vip_baron_crumb',
    },
    allowedColors: ['red', 'blue', 'green', 'yellow', 'purple'],
    featuredArchetypes: [
      'poppy',
      'tilly',
      'otto',
      'nook',
      'mopsy',
      'fizz',
      'dahlia',
      'jinx',
      'gus',
      'marlowe',
      'vip_baron_crumb',
    ],
    waves: [
      wave(2, 'poppy', ['purple', 'purple'], true),
      wave(9, 'tilly', ['red', 'red']),
      wave(15, 'otto', ['blue', 'blue']),
      wave(22, 'vip_baron_crumb', ['purple', 'purple']),
      wave(30, 'nook', ['green', 'green'], true),
      wave(38, 'mopsy', ['yellow', 'yellow', 'yellow', 'yellow', 'yellow', 'yellow']),
      wave(46, 'fizz', ['red', 'red']),
      wave(54, 'dahlia', ['purple', 'purple'], true),
      wave(62, 'jinx', ['blue', 'blue', 'blue', 'blue']),
      wave(70, 'gus', ['green', 'green']),
      wave(78, 'otto', ['yellow', 'yellow', 'yellow', 'yellow', 'yellow', 'yellow'], true),
      wave(86, 'marlowe', ['red', 'red', 'red', 'red']),
      wave(94, 'nook', ['purple', 'red'], true),
      wave(102, 'dahlia', ['blue', 'blue']),
      wave(111, 'tilly', ['green', 'green', 'green', 'green']),
      wave(120, 'poppy', ['yellow', 'yellow']),
    ],
    enableSpills: true,
    spillIntervalSec: 19,
    enableRocketBlasts: true,
    rocketIntervalSec: 23,
    enableSnackOrders: true,
    isPowerOutageShift: false,
    jukeboxUnlockedByDefault: true,
    comicIntro: {
      speaker: 'chef',
      headline: 'VIP Visit: Baron Von Crumb!',
      line: 'Rock star Baron Von Crumb is here! Tap his floating Boss Attack icons out of the air before they hit — let’s save Hashville!',
      highlightArchetype: 'vip_baron_crumb',
    },
  },
] as const;

// ============================================================================
// The opening service uses four booths in every venue. Keep the original
// introductions, then allow time for the first set of guests to finish.
function openingShift(level: LevelConfig, venue: VenueConfig): LevelConfig {
  const n = level.shiftNumber;
  const globalShiftIndex = venue.orderIndex * 30 + n;
  if (venue.id === 'hustle_hash') return { ...level, globalShiftIndex };
  const match = level.objective.type === 'color_matches';
  const boss = level.isVipBossShift;
  const count = match ? 12 : boss ? 9 : n === 1 ? 10 : 11;
  // Reuse the opening party sizes but vary which colors come back together.
  // In the blackout, several pairs compete for the same booth color.
  const returnColors = n === 4 ? [0, 0, 1, 0, 0, 2, 0, 0] :
    venue.id === 'lagoon_luau' ? [0, 1, 0, 2, 1, 0, 0, 2] : [0, 1, 2, 0, 1, 0, 0, 2];
  const waves = level.waves.slice(0, count).map((wave, i) => {
    const delaySec = i <= 3 ? wave.delaySec :
      level.waves[3].delaySec + (i - 3) * (boss || n === 3 ? 16 : 13) + (boss ? 14 : 4);
    if (!match || i < 4) return { ...wave, delaySec };
    const { partySize } = level.waves[i % 4];
    const color = level.allowedColors[returnColors[i - 4]];
    return { ...wave, delaySec, partySize, colors: Array<SeatColor>(partySize).fill(color) };
  });
  return {
    ...level, globalShiftIndex, waves, featuredArchetypes: [...new Set(waves.map(w => w.archetype))],
    shiftDurationSec: waves[waves.length - 1].delaySec + 13,
    starThresholds: [count * 350, count * 580, count * 830],
  };
}

type Local = keyof typeof locals;
const touringCast = Object.keys(locals) as Local[];
const returningGuests: CustomerArchetypeId[] = ['odo', 'nook', 'marlowe', 'otto', 'dahlia', 'gus', 'mopsy'];

// Restaurants unlock in order. Freeze that progress for the duration of
// a shift so a profile sync cannot change an arrival halfway through service.
export function guestVenueIndex(venue: VenueId, unlocked: readonly VenueId[] = []): number {
  return unlocked.reduce((last, id) => Math.max(last, VENUES[id].orderIndex), VENUES[venue].orderIndex);
}

/** A weekly special keeps the locations that were open when it began. */
export function guestsThrough(level: Pick<LevelConfig, 'weekly'>, venue: VenueId, unlocked?: readonly VenueId[]): number {
  return level.weekly?.through ?? guestVenueIndex(venue, unlocked);
}

export function guestUnlocked(id: CustomerArchetypeId, through: number): boolean {
  return VENUES[CUSTOMER_ARCHETYPES[id].debutVenue].orderIndex <= through;
}

// Replace ordinary pairs in place, without changing the shift clock, special
// orders, color sequence, large groups or any of the critic's arrivals.
function welcomeRegulars(level: LevelConfig, lastVisit: Map<CustomerArchetypeId, number>): LevelConfig {
  const n = level.shiftNumber;
  if ((level.isVipBossShift && n <= 5) || (level.venueId === 'hustle_hash' && n < 3)) return level;
  const home = touringCast.filter(id => locals[id].debutVenue === level.venueId);
  const away = touringCast.filter(id => locals[id].debutVenue !== level.venueId);
  const byAbsence = (a: CustomerArchetypeId, b: CustomerArchetypeId) =>
    (lastVisit.get(a) ?? 0) - (lastVisit.get(b) ?? 0);
  const waves = [...level.waves];
  const featured: Local[] = [];
  const match = level.objective.type === 'color_matches';
  const canHostKai = !match && !['action_chain', 'no_walkouts'].includes(level.objective.type);
  const invite = (id: Local, start: number) => {
    const index = waves.findIndex((w, i) => i >= start && w.partySize === 2 &&
      (w.archetype === 'poppy' || w.archetype === 'tilly') &&
      (id !== 'kai' || (!w.requestsSnack && i < waves.length / 2)));
    if (index < 0) return false;
    const slot = waves[index];
    waves[index] = id === 'kai'
      ? { ...slot, archetype: id, partySize: 1, colors: slot.colors?.slice(0, 1) }
      : { ...slot, archetype: id };
    featured.push(id);
    return true;
  };
  const first = n <= 5 && OPENING_SHIFTS.some(s => s.id === level.id) ? 2 : (n - 1) % 4;
  const local = home[(n - 1) % home.length];
  if (!level.isVipBossShift && local && (n <= 7 || n % 3 !== 0 || home.length === 2)) {
    if (local === 'kai') {
      if (!canHostKai || !invite('kai', n <= 5 ? first : 0)) invite('leilani', first);
    } else invite(local, first);
  }
  // Start the tour at different stops. Prefer the guest who has waited
  // longest for a return visit, even if a previous shift had no suitable pair.
  if (!level.isVipBossShift && !match && n >= 7 && (n % 3 !== 2 || n === 11)) {
    const start = (VENUES[level.venueId].orderIndex + 2) % away.length;
    const visitors = [...away.slice(start), ...away.slice(0, start)].sort(byAbsence);
    for (const visitor of visitors) {
      if (visitor === 'kai' && (!canHostKai || level.objective.type === 'serve_coffees')) continue;
      if (invite(visitor, visitor === 'kai' ? 0 : 3)) break;
    }
  }
  // Keep scripted first appearances. In later shifts trade up to two
  // repeated parties for guests missing from this restaurant's recent services.
  if (n >= 6 && !match && level.objective.type !== 'no_walkouts' && !featured.includes('kai')) {
    const candidates = returningGuests.filter(id =>
      !waves.some(w => w.archetype === id) && n - (lastVisit.get(id) ?? 0) >= 3).sort(byAbsence);
    let swapped = 0;
    // At a critic dinner wait until the last half of service, well after the VIP.
    const start = level.isVipBossShift ? Math.ceil(waves.length / 2) : 2;
    for (let i = start; i < waves.length && swapped < 2 && candidates.length; i++) {
      const w = waves[i];
      if (!['poppy', 'tilly', 'bruno'].includes(w.archetype) ||
          !waves.slice(0, i).some(other => other.archetype === w.archetype)) continue;
      const pick = candidates.findIndex(id => CUSTOMER_ARCHETYPES[id].allowedPartySizes.includes(w.partySize));
      if (pick < 0) continue;
      waves[i] = { ...w, archetype: candidates.splice(pick, 1)[0] };
      swapped++;
    }
  }
  return { ...level, waves, featuredArchetypes: [...new Set([...featured, ...waves.map(w => w.archetype)])] };
}

/** How many steps harder than the first location a shift is. Moonbase opens with
 * rockets, picky seating and the slowest grill, so its first ten add nothing. */
export function venueStep(level: Pick<LevelConfig, 'venueId' | 'shiftNumber'>, order = VENUES[level.venueId].orderIndex): number {
  return level.venueId === 'moonbase_malt' && level.shiftNumber <= 10 ? 0 : order;
}

/** Later locations bring a few more guests, so their shifts run a little longer. */
function stepUp(level: LevelConfig): LevelConfig {
  const step = venueStep(level);
  const extra = VENUE_EXTRA_GUESTS[step] ?? 0;
  if (!extra) return level;
  const { waves } = level;
  const last = waves[waves.length - 1].delaySec;
  const gap = Math.round((last - waves[0].delaySec) / (waves.length - 1));
  // Bring back ordinary diners from earlier in the shift. A VIP visits once.
  const diners = waves.filter(w => !CUSTOMER_ARCHETYPES[w.archetype].isVip && !CUSTOMER_ARCHETYPES[w.archetype].coffeeOnly);
  const more = Array.from({ length: extra }, (_, i): WaveSpawnEntry =>
    ({ ...diners[(i * 2 + 1) % diners.length], delaySec: last + gap * (i + 1), requestsSnack: false }));
  const share = (waves.length + extra) / waves.length;
  const [one, two, three] = level.starThresholds.map(goal => Math.round(goal * share / 50) * 50);
  return {
    ...level, waves: [...waves, ...more], starThresholds: [one, two, three],
    shiftDurationSec: level.shiftDurationSec + gap * extra,
    spillIntervalSec: Math.round(level.spillIntervalSec * (1 - step * VENUE_MESS_STEP)),
  };
}

const authoredWaves = new Map<string, WaveSpawnEntry[]>();
export const LEVELS: readonly LevelConfig[] = VENUE_LIST.flatMap(venue => {
  const lastVisit = new Map<CustomerArchetypeId, number>();
  return [
    ...OPENING_SHIFTS.filter(s => s.venueId === venue.id).map(level => openingShift(level, venue)),
    ...extraShifts(venue, VENUE_VIP_ARCHETYPE[venue.id]),
  ].map(base => {
    const level = stepUp(base);
    authoredWaves.set(level.id, level.waves);
    const shift = welcomeRegulars(level, lastVisit);
    for (const id of shift.featuredArchetypes) lastVisit.set(id, shift.shiftNumber);
    // The first five shifts of the game set their own goals. The rest follow from who comes to dinner.
    if (!venue.orderIndex && shift.shiftNumber <= 5) return shift;
    const { waves } = guestSchedule(shift, venue.orderIndex);
    return { ...shift, starThresholds: levelGoals(waves, venue.orderIndex, shift.shiftNumber) };
  });
});

// Keep each visitor's planned slot. Until their venue opens, serve the
// original party, including both seat colors in place of a solo surfer.
export function guestSchedule(level: LevelConfig, through: number): Pick<LevelConfig, 'waves' | 'featuredArchetypes'> {
  if (level.featuredArchetypes.every(id => guestUnlocked(id, through))) return level;
  const original = authoredWaves.get(level.id.replace(/^(extreme|mastery)_/, ''))!;
  const waves = level.waves.map((wave, i) => guestUnlocked(wave.archetype, through) ? wave :
    {...original[i], delaySec:wave.delaySec,
      colors:original[i].partySize === wave.partySize ? wave.colors : original[i].colors});
  const featured = level.featuredArchetypes.filter(id => guestUnlocked(id, through));
  return { waves, featuredArchetypes: [...new Set([...featured, ...waves.map(w => w.archetype)])] };
}

// Endless Shift Configs (1 Per Venue — Objective: 'survive_waves')
// ============================================================================

const endlessSchedules: Record<VenueId, EndlessVenueConfig> = {
  hustle_hash: {
    id: 'endless_hustle_hash',
    venueId: 'hustle_hash',
    title: 'Dizzys Diner Endless Shift',
    tableCount: 4,
    initialSpawnIntervalSec: 10.5,
    minSpawnIntervalSec: 4.2,
    spawnRampPerWaveSec: 0.6,
    partiesPerWave: 6,
    allowedColors: ['red', 'blue', 'green', 'yellow', 'purple'],
    archetypePoolByWave: [
      { minWave: 1, archetypes: ['poppy', 'tilly'] },
      { minWave: 2, archetypes: ['poppy', 'tilly', 'bruno', 'fizz'] },
      { minWave: 3, archetypes: ['poppy', 'tilly', 'bruno', 'fizz', 'jinx'] },
    ],
    vipEveryNWaves: 4,
    enableSpills: true,
    spillIntervalSec: 24,
    enableRocketBlasts: false,
    rocketIntervalSec: 0,
    enableSnackOrders: false,
    starThresholds: [4000, 9000, 16000],
  },
  lagoon_luau: {
    id: 'endless_lagoon_luau',
    venueId: 'lagoon_luau',
    title: 'Lagoon Luau Endless Shift',
    tableCount: 5,
    initialSpawnIntervalSec: 9.5,
    minSpawnIntervalSec: 3.8,
    spawnRampPerWaveSec: 0.6,
    partiesPerWave: 7,
    allowedColors: ['red', 'blue', 'green', 'yellow', 'purple'],
    archetypePoolByWave: [
      { minWave: 1, archetypes: ['poppy', 'tilly', 'odo'] },
      { minWave: 2, archetypes: ['poppy', 'tilly', 'odo', 'marlowe', 'fizz'] },
      {
        minWave: 3,
        archetypes: [
          'poppy',
          'tilly',
          'odo',
          'marlowe',
          'fizz',
          'mopsy',
          'dahlia',
          'jinx',
        ],
      },
    ],
    vipEveryNWaves: 4,
    enableSpills: true,
    spillIntervalSec: 21,
    enableRocketBlasts: false,
    rocketIntervalSec: 0,
    enableSnackOrders: true,
    starThresholds: [5500, 12000, 21000],
  },
  rusty_spur: {
    id: 'endless_rusty_spur', venueId: 'rusty_spur', title: 'Rusty Spur Saloon Endless Shift',
    tableCount: 6, initialSpawnIntervalSec: 9.5, minSpawnIntervalSec: 3.8,
    spawnRampPerWaveSec: 0.55, partiesPerWave: 8,
    allowedColors: ['red', 'blue', 'green', 'yellow', 'purple'],
    archetypePoolByWave: [
      { minWave: 1, archetypes: ['poppy', 'tilly', 'gus'] },
      { minWave: 2, archetypes: ['poppy', 'tilly', 'bruno', 'fizz', 'gus', 'odo'] },
      { minWave: 3, archetypes: ['poppy', 'tilly', 'bruno', 'fizz', 'jinx', 'odo', 'marlowe', 'mopsy', 'dahlia', 'gus', 'otto', 'nook'] },
    ],
    vipEveryNWaves: 4, enableSpills: true, spillIntervalSec: 21, enableRocketBlasts: false,
    rocketIntervalSec: 0, enableSnackOrders: true, starThresholds: [7000, 15000, 26000],
  },
  frostbite: {
    id: 'endless_frostbite', venueId: 'frostbite', title: 'Frostbite Café Endless Shift',
    tableCount: 6, initialSpawnIntervalSec: 9.5, minSpawnIntervalSec: 3.8,
    spawnRampPerWaveSec: 0.55, partiesPerWave: 8,
    allowedColors: ['red', 'blue', 'green', 'yellow', 'purple'],
    archetypePoolByWave: [
      { minWave: 1, archetypes: ['poppy', 'tilly', 'mopsy'] },
      { minWave: 2, archetypes: ['poppy', 'tilly', 'bruno', 'fizz', 'mopsy', 'nook'] },
      { minWave: 3, archetypes: ['poppy', 'tilly', 'bruno', 'fizz', 'jinx', 'odo', 'marlowe', 'mopsy', 'dahlia', 'gus', 'otto', 'nook'] },
    ],
    vipEveryNWaves: 4, enableSpills: true, spillIntervalSec: 20, enableRocketBlasts: false,
    rocketIntervalSec: 0, enableSnackOrders: true, starThresholds: [7000, 15000, 26000],
  },
  hollywood: {
    id: 'endless_hollywood', venueId: 'hollywood', title: 'Hollywood Hideaway Endless Shift',
    tableCount: 6, initialSpawnIntervalSec: 9.5, minSpawnIntervalSec: 3.8,
    spawnRampPerWaveSec: 0.55, partiesPerWave: 8,
    allowedColors: ['red', 'blue', 'green', 'yellow', 'purple'],
    archetypePoolByWave: [
      { minWave: 1, archetypes: ['poppy', 'tilly', 'dahlia'] },
      { minWave: 2, archetypes: ['poppy', 'tilly', 'bruno', 'fizz', 'dahlia', 'marlowe'] },
      { minWave: 3, archetypes: ['poppy', 'tilly', 'bruno', 'fizz', 'jinx', 'odo', 'marlowe', 'mopsy', 'dahlia', 'gus', 'otto', 'nook'] },
    ],
    vipEveryNWaves: 4, enableSpills: true, spillIntervalSec: 19, enableRocketBlasts: false,
    rocketIntervalSec: 0, enableSnackOrders: true, starThresholds: [7000, 15000, 26000],
  },
  moonbase_malt: {
    id: 'endless_moonbase_malt',
    venueId: 'moonbase_malt',
    title: 'Moonbase Malt Shop Endless Shift',
    tableCount: 6,
    initialSpawnIntervalSec: 9.0,
    minSpawnIntervalSec: 3.5,
    spawnRampPerWaveSec: 0.6,
    partiesPerWave: 8,
    allowedColors: ['red', 'blue', 'green', 'yellow', 'purple'],
    archetypePoolByWave: [
      { minWave: 1, archetypes: ['poppy', 'tilly', 'gus'] },
      {
        minWave: 2,
        archetypes: ['poppy', 'tilly', 'gus', 'otto', 'nook', 'fizz', 'marlowe'],
      },
      {
        minWave: 3,
        archetypes: [
          'poppy',
          'tilly',
          'gus',
          'otto',
          'nook',
          'fizz',
          'marlowe',
          'mopsy',
          'dahlia',
          'jinx',
          'bruno',
          'odo',
        ],
      },
    ],
    vipEveryNWaves: 4,
    enableSpills: true,
    spillIntervalSec: 19,
    enableRocketBlasts: true,
    rocketIntervalSec: 24,
    enableSnackOrders: true,
    starThresholds: [7000, 15000, 26000],
  },
} as const;

// ============================================================================
// Introduce the home cast first. From wave three each shift also has
// visitors. Keep the initial Endless arrivals and seeded tutorial intact.
export const ENDLESS_LEVELS = Object.fromEntries(VENUE_LIST.map(({ id }) => {
  const schedule = endlessSchedules[id];
  return [id, {
    ...schedule,
    archetypePoolByWave: schedule.archetypePoolByWave.map(tier => ({
      ...tier,
      archetypes: tier.minWave >= 3 ? [...REGULAR_CUSTOMER_IDS] :
        [...tier.archetypes, ...touringCast.filter(name => tier.minWave === 2 && locals[name].debutVenue === id)],
    })),
  }];
})) as Readonly<Record<VenueId, EndlessVenueConfig>>;

// Lookup Maps & Helper Functions
// ============================================================================

// The floor and waves belong to the original shift. Each mode owns its medals and records.
export const EXTREME_LEVELS: readonly LevelConfig[] = LEVELS.map(level => ({
  ...level,
  id: 'extreme_' + level.id,
  starThresholds: hardGoals(level.starThresholds),
  comicIntro: {
    speaker: 'waitress',
    headline: 'Watch every guest!',
    line: 'One empty meter loses the party. Tap the booth to serve ready plates early, or wait for the green check. Each tray holds up to three meals.',
  },
}));
export const MASTERY_LEVELS: readonly LevelConfig[] = LEVELS.map(level =>
  masteryShift(level, VENUE_VIP_ARCHETYPE[level.venueId]));
export const CAMPAIGNS = {Story: LEVELS, Hard: EXTREME_LEVELS, Mastery: MASTERY_LEVELS};
export type Campaign = keyof typeof CAMPAIGNS;
export const CAREER_LEVELS = [...LEVELS, ...EXTREME_LEVELS, ...MASTERY_LEVELS];

export const LEVEL_BY_ID: Readonly<Record<string, LevelConfig>> = Object.fromEntries(
  CAREER_LEVELS.map((level) => [level.id, level]),
);

export const ENDLESS_BY_ID: Readonly<Record<string, EndlessVenueConfig>> = Object.fromEntries(
  Object.values(ENDLESS_LEVELS).map((cfg) => [cfg.id, cfg]),
);

export function getLevelById(id: string): LevelConfig | undefined {
  return Object.hasOwn(LEVEL_BY_ID, id) ? LEVEL_BY_ID[id] : weeklyShift(id);
}

export function getEndlessById(id: string): EndlessVenueConfig | undefined {
  return Object.hasOwn(ENDLESS_BY_ID, id) ? ENDLESS_BY_ID[id] : undefined;
}

export function getLevelsForVenue(venueId: VenueId): readonly LevelConfig[] {
  return LEVELS.filter((level) => level.venueId === venueId);
}
