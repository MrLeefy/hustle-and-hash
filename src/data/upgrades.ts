import type {
  BoostConfig,
  BoostId,
  DecorConfig,
  DecorId,
  HatConfig,
  HatId,
  UpgradeConfig,
  UpgradeId,
  UpgradeTierEffect,
  VenueDecorSelection,
  VenueId,
  VenueUpgrades,
} from '../types';
import {
  BASE_COFFEE_BREW_SEC,
  BASE_WAITRESS_SPEED,
  CARRY_FOUR_HANDS,
  FAST_WAITRESS_SPEED_MULT,
  JUKEBOX_SOOTHE_HEART_RELIEF,
  PATIENT_PEOPLE_DECAY_MULT,
} from './constants';

const ALL_VENUES: VenueId[] = ['hustle_hash', 'lagoon_luau', 'moonbase_malt', 'rusty_spur', 'frostbite', 'hollywood'];

// ============================================================================
// 10 Per-Venue Coin Upgrades (Zero Paywalls / Zero Stamina)
// ============================================================================

export const UPGRADES: Readonly<Record<UpgradeId, UpgradeConfig>> = {
  coffee_machine: {
    id: 'coffee_machine',
    name: 'Coffee Brewer',
    description: 'Brews hotter cups faster and holds up to 3 fresh carafes ready at the pass.',
    availableVenues: [...ALL_VENUES],
    maxTier: 3,
    tiers: [
      {
        tier: 0,
        costCoins: 0,
        title: '1-Cup Carafe',
        summary: 'Holds 1 cup; brews in 4.5s',
        statDelta: { maxCups: 1, brewSec: BASE_COFFEE_BREW_SEC },
      },
      {
        tier: 1,
        costCoins: 360,
        title: 'Twin Carafe',
        summary: 'Holds 2 cups; brews in 3.5s',
        statDelta: { maxCups: 2, brewSec: 3.5 },
      },
      {
        tier: 2,
        costCoins: 780,
        title: 'Triple Brewer',
        summary: 'Holds 3 cups; brews in 2.8s',
        statDelta: { maxCups: 3, brewSec: 2.8 },
      },
      {
        tier: 3,
        costCoins: 1350,
        title: 'Turbo Espresso',
        summary: 'Holds 3 cups; brews in 2.2s',
        statDelta: { maxCups: 3, brewSec: 2.2 },
      },
    ],
  },
  stove_grill: {
    id: 'stove_grill',
    name: "Chef Bram's Grill & Stove",
    description: 'Expands active burners and boosts Chef Bram’s cooking speed behind the kitchen pass.',
    availableVenues: [...ALL_VENUES],
    maxTier: 3,
    tiers: [
      {
        tier: 0,
        costCoins: 0,
        title: 'Classic Grill',
        summary: '2 burners · normal speed',
        statDelta: { stoveSlots: 2, cookSpeedMult: 1.0 },
      },
      {
        tier: 1,
        costCoins: 450,
        title: 'Chrome Sizzler',
        summary: '2 burners · 1.5× speed',
        statDelta: { stoveSlots: 2, cookSpeedMult: 1.5 },
      },
      {
        tier: 2,
        costCoins: 960,
        title: '3-Burner Range',
        summary: '3 burners · 2× speed',
        statDelta: { stoveSlots: 3, cookSpeedMult: 2 },
      },
      {
        tier: 3,
        costCoins: 1560,
        title: 'Master Chef Line',
        summary: '4 burners · 3× speed',
        statDelta: { stoveSlots: 4, cookSpeedMult: 3 },
      },
    ],
  },
  pass_heat_lamp: {
    id: 'pass_heat_lamp',
    name: 'Pass Heat Lamp',
    description: 'Room for more plates on the pass, all kept hot. Hot food earns better tips.',
    availableVenues: [...ALL_VENUES],
    maxTier: 2,
    tiers: [
      {
        tier: 0,
        costCoins: 0,
        title: '4-Plate Pass',
        summary: 'Holds 4 hot dishes on the pass',
        statDelta: { passSlots: 4 },
      },
      {
        tier: 1,
        costCoins: 420,
        title: '5-Plate Warmer',
        summary: 'Holds 5 hot dishes; +3% tips',
        statDelta: { passSlots: 5, tipMult: 1.03 },
      },
      {
        tier: 2,
        costCoins: 900,
        title: '6-Plate Deluxe Pass',
        summary: 'Holds 6 hot dishes; +6% tips',
        statDelta: { passSlots: 6, tipMult: 1.06 },
      },
    ],
  },
  waitress_shoes: {
    id: 'waitress_shoes',
    name: "Dizzy's Footwear",
    description: 'Upgrades Dizzy’s classic sneakers all the way to retro diner roller skates.',
    availableVenues: [...ALL_VENUES],
    maxTier: 3,
    tiers: [
      {
        tier: 0,
        costCoins: 0,
        title: 'Red Sneakers',
        summary: 'Normal walking speed',
        statDelta: { waitressSpeed: BASE_WAITRESS_SPEED },
      },
      {
        tier: 1,
        costCoins: 330,
        title: 'Striped Trainers',
        summary: 'Walks 19% faster',
        statDelta: { waitressSpeed: 285 },
      },
      {
        tier: 2,
        costCoins: 750,
        title: 'Turbo Flats',
        summary: 'Walks 38% faster',
        statDelta: { waitressSpeed: 330 },
      },
      {
        tier: 3,
        costCoins: 1320,
        title: 'Retro Roller Skates',
        summary: 'Skates 58% faster, with a trail',
        statDelta: { waitressSpeed: 380 },
      },
    ],
  },
  host_podium: {
    id: 'host_podium',
    name: 'Host Podium & Menus',
    description: 'Stocks extra menus faster, and a proper welcome keeps the line calm.',
    availableVenues: [...ALL_VENUES],
    maxTier: 2,
    tiers: [
      {
        tier: 0,
        costCoins: 0,
        title: 'Wood Stand',
        summary: 'Holds 1 menu; restocks in 4.0s',
        statDelta: { maxMenus: 1, restockSec: 4.0 },
      },
      {
        tier: 1,
        costCoins: 300,
        title: 'Double Stock',
        summary: 'Holds 2 menus; the line waits 8% more calmly',
        statDelta: { maxMenus: 2, restockSec: 2.5, lineDecayMult: .92 },
      },
      {
        tier: 2,
        costCoins: 720,
        title: 'Triple Stock',
        summary: 'Holds 3 menus; the line waits 16% more calmly',
        statDelta: { maxMenus: 3, restockSec: 1.5, lineDecayMult: .84 },
      },
    ],
  },
  jukebox: {
    id: 'jukebox',
    name: 'Wurlitzer Jukebox',
    description: 'Cuts cooldown between classic 1950s tunes that soothe everyone in the waiting line.',
    availableVenues: [...ALL_VENUES],
    maxTier: 3,
    tiers: [
      {
        tier: 0,
        costCoins: 0,
        title: 'Vintage Radio',
        summary: 'Cheers up the line; ready every 26s',
        statDelta: { cooldownSec: 26, sootheHearts: JUKEBOX_SOOTHE_HEART_RELIEF },
      },
      {
        tier: 1,
        costCoins: 420,
        title: 'Classic Wurlitzer',
        summary: 'Cheers up the line; ready every 20s',
        statDelta: { cooldownSec: 20, sootheHearts: JUKEBOX_SOOTHE_HEART_RELIEF },
      },
      {
        tier: 2,
        costCoins: 840,
        title: 'Neon Jukebox',
        summary: 'Cheers up the line; ready every 14s',
        statDelta: { cooldownSec: 14, sootheHearts: JUKEBOX_SOOTHE_HEART_RELIEF },
      },
      {
        tier: 3,
        costCoins: 1380,
        title: 'Super Hi-Fi Stereo',
        summary: 'Cheers up the line; ready every 9s',
        statDelta: { cooldownSec: 9, sootheHearts: JUKEBOX_SOOTHE_HEART_RELIEF },
      },
    ],
  },
  plush_booths: {
    id: 'plush_booths',
    name: 'Plush Vinyl Booths',
    description: 'Comfier seating slows seated patience decay and boosts table tips.',
    availableVenues: [...ALL_VENUES],
    maxTier: 3,
    tiers: [
      {
        tier: 0,
        costCoins: 0,
        title: 'Standard Booths',
        summary: 'Normal patience and tips',
        statDelta: { seatedDecayMult: 1.0, tipMult: 1.0 },
      },
      {
        tier: 1,
        costCoins: 390,
        title: 'Cushioned Vinyl',
        summary: 'Seated guests wait 10% more calmly; +10% tips',
        statDelta: { seatedDecayMult: 0.9, tipMult: 1.1 },
      },
      {
        tier: 2,
        costCoins: 840,
        title: 'Chrome Deluxe',
        summary: 'Seated guests wait 20% more calmly; +20% tips',
        statDelta: { seatedDecayMult: 0.8, tipMult: 1.2 },
      },
      {
        tier: 3,
        costCoins: 1440,
        title: 'VIP Plush Loungers',
        summary: 'Seated guests wait 30% more calmly; +30% tips',
        statDelta: { seatedDecayMult: 0.7, tipMult: 1.3 },
      },
    ],
  },
  dish_bin: {
    id: 'dish_bin',
    name: 'Deluxe Dish Bin',
    description: 'Speeds up dish drops and increases bonus points when clearing dirty tables.',
    availableVenues: [...ALL_VENUES],
    maxTier: 2,
    tiers: [
      {
        tier: 0,
        costCoins: 0,
        title: 'Basic Bus Tub',
        summary: 'Normal points for clearing tables',
        statDelta: { clearPtsMult: 1.0, dumpSec: 0.25 },
      },
      {
        tier: 1,
        costCoins: 300,
        title: 'Stainless Chute',
        summary: '+20% points for clearing; faster drop-off',
        statDelta: { clearPtsMult: 1.2, dumpSec: 0.15 },
      },
      {
        tier: 2,
        costCoins: 660,
        title: 'Turbo Conveyor Bin',
        summary: '+40% points for clearing; quickest drop-off',
        statDelta: { clearPtsMult: 1.4, dumpSec: 0.05 },
      },
    ],
  },
  snack_counter: {
    id: 'snack_counter',
    name: 'Snack & Dessert Counter',
    description: 'Increases ready pastry capacity and restock speed for Venue 2+ side orders.',
    availableVenues: ['lagoon_luau', 'moonbase_malt', 'rusty_spur', 'frostbite', 'hollywood'],
    maxTier: 2,
    tiers: [
      {
        tier: 0,
        costCoins: 0,
        title: '1-Tray Display',
        summary: 'Holds 1 snack; restocks in 8.0s',
        statDelta: { maxSnacks: 1, restockSec: 8.0 },
      },
      {
        tier: 1,
        costCoins: 480,
        title: 'Dual Pastry Case',
        summary: 'Holds 2 snacks; restocks in 6.0s',
        statDelta: { maxSnacks: 2, restockSec: 6.0 },
      },
      {
        tier: 2,
        costCoins: 1020,
        title: 'Deluxe Dessert Bar',
        summary: 'Holds 3 snacks; restocks in 4.0s',
        statDelta: { maxSnacks: 3, restockSec: 4.0 },
      },
    ],
  },
  venue_helper: {
    id: 'venue_helper',
    name: 'Venue Helper',
    venueNames: {
      hustle_hash: 'Moppo',
      lagoon_luau: 'Swabbo',
      moonbase_malt: 'Divert-O',
      rusty_spur: 'Moppo', frostbite: 'Swabbo', hollywood: 'Moppo',
    },
    description: 'One permanent hire for this venue. Cleans spills, food and litter every shift.',
    availableVenues: [...ALL_VENUES],
    maxTier: 3,
    tiers: [
      {
        tier: 0,
        costCoins: 0,
        title: 'Not Hired',
        summary: 'Dizzy cleans up by herself',
        statDelta: { active: 0 },
      },
      {
        tier: 1,
        costCoins: 2000,
        title: 'Rookie',
        summary: '6–10s per mess',
        statDelta: { active: 1, minSec: 6, maxSec: 10 },
      },
      {
        tier: 2,
        costCoins: 8000,
        title: 'Pro',
        summary: '3–5s per mess',
        statDelta: { active: 1, minSec: 3, maxSec: 5 },
      },
      {
        tier: 3,
        costCoins: 16000,
        title: 'Turbo',
        summary: '1–2s per mess',
        statDelta: { active: 1, minSec: 1, maxSec: 2 },
      },
    ],
  },
} as const;

export const UPGRADE_LIST: readonly UpgradeConfig[] = Object.values(UPGRADES);

export const DEFAULT_VENUE_UPGRADES: Readonly<VenueUpgrades> = {
  coffee_machine: 0,
  stove_grill: 0,
  pass_heat_lamp: 0,
  waitress_shoes: 0,
  host_podium: 0,
  jukebox: 0,
  plush_booths: 0,
  dish_bin: 0,
  snack_counter: 0,
  venue_helper: 0,
} as const;

export function getUpgradeDisplayName(upgradeId: UpgradeId, venueId: VenueId): string {
  const cfg = UPGRADES[upgradeId];
  return cfg.venueNames?.[venueId] ?? cfg.name;
}

export function getUpgradeTierEffect(upgradeId: UpgradeId, tier: number): UpgradeTierEffect {
  const cfg = UPGRADES[upgradeId];
  const safeTier = typeof tier === 'number' && !Number.isNaN(tier) ? Math.floor(tier) : 0;
  const clamped = Math.max(0, Math.min(cfg.maxTier, safeTier));
  return cfg.tiers[clamped];
}

// ============================================================================
// 9 Cosmetic Decor Items (3 Slots x 3 Options — 1 Free Default + 2 Paid)
// ============================================================================

export const DECORS: Readonly<Record<DecorId, DecorConfig>> = {
  floor_classic_mint: {
    id: 'floor_classic_mint',
    slot: 'floor',
    name: 'Classic 1950s Mint Check',
    description: 'Warm cream and mint checkerboard linoleum tiles.',
    costCoins: 0,
    previewColors: ['#F6EAD5', '#CBE5DF'],
  },
  floor_cherry_check: {
    id: 'floor_cherry_check',
    slot: 'floor',
    name: 'Cherry Soda Checkers',
    description: 'Soda-fountain cherry blush and vanilla cream tiles.',
    costCoins: 160,
    previewColors: ['#FFF3E0', '#F7D2D6'],
  },
  floor_starlight: {
    id: 'floor_starlight',
    slot: 'floor',
    name: 'Starlight Galaxy Tiles',
    description: 'Retro lavender and sky terrazzo sparkle tiles.',
    costCoins: 280,
    previewColors: ['#EAE6F5', '#C2CEE8'],
  },
  sign_classic_neon: {
    id: 'sign_classic_neon',
    slot: 'signage',
    name: 'Classic Teal & Cherry Neon',
    description: 'Signature Hashville turquoise and cherry neon marquee.',
    costCoins: 0,
    previewColors: ['#1FA2A8', '#E63946'],
  },
  sign_gold_marquee: {
    id: 'sign_gold_marquee',
    slot: 'signage',
    name: 'Route 66 Golden Marquee',
    description: 'Sunlit amber bulbs and highway diner gold trim.',
    costCoins: 180,
    previewColors: ['#FFB703', '#E85D04'],
  },
  sign_atomic_glow: {
    id: 'sign_atomic_glow',
    slot: 'signage',
    name: 'Atomic Retro Starburst',
    description: 'Mid-century seafoam and grape neon starburst sign.',
    costCoins: 300,
    previewColors: ['#2EC4B6', '#9B4DCA'],
  },
  counter_chrome: {
    id: 'counter_chrome',
    slot: 'counter',
    name: 'Brushed 50s Chrome',
    description: 'Polished stainless steel kitchen pass and chrome trim.',
    costCoins: 0,
    previewColors: ['#D9E2E6', '#8E9DA6'],
  },
  counter_woodgrain: {
    id: 'counter_woodgrain',
    slot: 'counter',
    name: 'Honey Oak Diner Trim',
    description: 'Warm lacquered oak pass ledge with brass corner rails.',
    costCoins: 150,
    previewColors: ['#A66838', '#D8B892'],
  },
  counter_cosmic: {
    id: 'counter_cosmic',
    slot: 'counter',
    name: 'Cosmic Indigo Steel',
    description: 'Deep space-age indigo enamel pass with golden rivets.',
    costCoins: 260,
    previewColors: ['#3B3466', '#FFD166'],
  },
} as const;

export const DECOR_LIST: readonly DecorConfig[] = Object.values(DECORS);

export const DEFAULT_OWNED_DECOR: readonly DecorId[] = [
  'floor_classic_mint',
  'sign_classic_neon',
  'counter_chrome',
] as const;

export const DEFAULT_VENUE_DECOR: Readonly<Record<VenueId, VenueDecorSelection>> = {
  hustle_hash: {
    floor: 'floor_classic_mint',
    signage: 'sign_classic_neon',
    counter: 'counter_chrome',
  },
  lagoon_luau: {
    floor: 'floor_classic_mint',
    signage: 'sign_classic_neon',
    counter: 'counter_chrome',
  },
  rusty_spur: { floor: 'floor_classic_mint', signage: 'sign_classic_neon', counter: 'counter_chrome' },
  frostbite: { floor: 'floor_classic_mint', signage: 'sign_classic_neon', counter: 'counter_chrome' },
  hollywood: { floor: 'floor_classic_mint', signage: 'sign_classic_neon', counter: 'counter_chrome' },
  moonbase_malt: {
    floor: 'floor_classic_mint',
    signage: 'sign_classic_neon',
    counter: 'counter_chrome',
  },
} as const;

// ============================================================================
// 4 Pre-Level Coin Boosts (Up to 3 Active Per Shift)
// ============================================================================

export interface BoostEffectModifiers {
  readonly waitressSpeedMult?: number;
  readonly canVaultTables?: boolean;
  readonly maxHands?: 4;
  readonly slingshotActive?: boolean;
  readonly patienceDecayMult?: number;
  readonly jinxGusChat?: boolean;
}

export const BOOSTS: Readonly<Record<BoostId, BoostConfig>> = {
  fast_waitress: {
    id: 'fast_waitress',
    name: 'Fast Dizzy',
    shortLabel: 'Fast Dizzy',
    description: 'Dizzy moves 45% faster through the aisles between booths.',
    costCoins: 75,
    iconKey: 'boost_fast_waitress',
  },
  carry_four: {
    id: 'carry_four',
    name: 'Carry Four Dizzy',
    shortLabel: '4 Hands',
    description: 'Doubles Dizzy’s tray capacity from 2 hands to 4 hands for massive multi-table chains.',
    costCoins: 90,
    iconKey: 'boost_carry_four',
  },
  order_slingshot: {
    id: 'order_slingshot',
    name: 'Order Slingshot',
    shortLabel: 'Slingshot',
    description: 'Chef Bram launches finished hot plates straight from the kitchen pass onto the table!',
    costCoins: 110,
    iconKey: 'boost_slingshot',
  },
  patient_people: {
    id: 'patient_people',
    name: 'Patient People',
    shortLabel: 'Patient+',
    description: 'Slows customer patience decay by 35% and skips Gus Gobble’s table-chat delay.',
    costCoins: 80,
    iconKey: 'boost_patient',
  },
} as const;

export const BOOST_LIST: readonly BoostConfig[] = Object.values(BOOSTS);

export const BOOST_EFFECTS: Readonly<Record<BoostId, BoostEffectModifiers>> = {
  fast_waitress: { waitressSpeedMult: FAST_WAITRESS_SPEED_MULT, canVaultTables: false },
  carry_four: { maxHands: CARRY_FOUR_HANDS },
  order_slingshot: { slingshotActive: true },
  patient_people: { patienceDecayMult: PATIENT_PEOPLE_DECAY_MULT, jinxGusChat: true },
} as const;

// ============================================================================
// 7 Cross-Venue Collectible Dizzy Hats
// ============================================================================

export const HATS: Readonly<Record<HatId, HatConfig>> = {
  none: {
    id: 'none',
    name: 'Twin Buns',
    description: 'Dizzy’s signature Hashville look with no extra headgear.',
    perkLabel: 'Signature Dizzy look',
    costCoins: 0,
    requiredStars: 0,
    perk: {},
    visualKey: 'hat_none',
  },
  diner_visor: {
    id: 'diner_visor',
    name: 'Classic Diner Visor',
    description: 'Teal-and-cream striped soda jerk visor worn across Hashville.',
    perkLabel: '+8% Tips on all checks',
    costCoins: 180,
    requiredStars: 0,
    perk: { tipBonusPct: 8 },
    visualKey: 'hat_diner_visor',
  },
  red_bandanna: {
    id: 'red_bandanna',
    name: 'Retro Red Bandanna',
    description: 'Polka-dot 1950s headscarf tied for brisk lunch-rush sprints.',
    perkLabel: '+8% Dizzy walking speed',
    costCoins: 240,
    requiredStars: 3,
    perk: { speedBonusPct: 8 },
    visualKey: 'hat_red_bandanna',
  },
  coffee_beanie: {
    id: 'coffee_beanie',
    name: 'Barista Coffee Beanie',
    description: 'Cozy knit cap celebrating Hashville’s finest morning brews.',
    perkLabel: '+12% Color Match bonus',
    costCoins: 300,
    requiredStars: 6,
    perk: { colorBonusPct: 12 },
    visualKey: 'hat_coffee_beanie',
  },
  sailor_cap: {
    id: 'sailor_cap',
    name: 'Lagoon Luau Sailor Cap',
    description: 'Crisp white pier cap that keeps the whole dining floor relaxed.',
    perkLabel: '-10% Customer patience decay',
    costCoins: 390,
    requiredStars: 10,
    perk: { patienceDecayReductionPct: 10 },
    visualKey: 'hat_sailor_cap',
  },
  astro_helmet: {
    id: 'astro_helmet',
    name: 'Rocket Astro Helmet',
    description: 'Bubble-visor space dome that inspires Chef Bram to cook at warp speed.',
    perkLabel: '+12% Chef Bram cooking speed',
    costCoins: 510,
    requiredStars: 18,
    perk: { cookSpeedBonusPct: 12 },
    visualKey: 'hat_astro_helmet',
  },
  golden_crown: {
    id: 'golden_crown',
    name: 'Hashville Golden Crown',
    description: 'Awarded to legendary restaurateurs who outshined Lord Blackout himself.',
    perkLabel: '+12% Tips, +6% Speed, -8% Decay',
    costCoins: 825,
    requiredStars: 25,
    perk: {
      tipBonusPct: 12,
      speedBonusPct: 6,
      patienceDecayReductionPct: 8,
    },
    visualKey: 'hat_golden_crown',
  },
} as const;

export const HAT_LIST: readonly HatConfig[] = Object.values(HATS);


/** The worn hat gives its full perk, a different paired hat gives half. */
export function hatBonus(hat: HatId, paired: HatId | undefined, stat: keyof HatConfig['perk']) {
  const base = HATS[hat]?.perk[stat] ?? 0;
  return base + (paired && paired !== hat ? (HATS[paired]?.perk[stat] ?? 0) / 2 : 0);
}
