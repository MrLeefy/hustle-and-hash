import type { DishConfig, VenueId } from '../types';
import { BASE_COFFEE_BREW_SEC, COFFEE_SOOTHE_HEART_RELIEF } from './constants';

export const DISHES: Readonly<Record<string, DishConfig>> = {
  // Venue 1 — The Greasy Spoon (4 Main Dishes)
  gs_cheeseburger: {
    id: 'gs_cheeseburger',
    venueId: 'greasy_spoon',
    name: 'Cheeseburger & Fries',
    category: 'main',
    cookTimeSec: 6.0,
    baseTipPoints: 50,
    visualKey: 'cheeseburger',
  },
  gs_pancakes: {
    id: 'gs_pancakes',
    venueId: 'greasy_spoon',
    name: 'Stack of Pancakes',
    category: 'main',
    cookTimeSec: 5.2,
    baseTipPoints: 50,
    visualKey: 'pancakes',
  },
  gs_club_sandwich: {
    id: 'gs_club_sandwich',
    venueId: 'greasy_spoon',
    name: 'Classic Club Sandwich',
    category: 'main',
    cookTimeSec: 5.5,
    baseTipPoints: 50,
    visualKey: 'club_sandwich',
  },
  gs_cherry_pie: {
    id: 'gs_cherry_pie',
    venueId: 'greasy_spoon',
    name: 'Slice of Cherry Pie',
    category: 'main',
    cookTimeSec: 4.8,
    baseTipPoints: 50,
    visualKey: 'cherry_pie',
  },

  // Venue 2 — Deep Sea Diner (4 Main Dishes)
  ds_clam_chowder: {
    id: 'ds_clam_chowder',
    venueId: 'deep_sea',
    name: 'Clam Chowder Bowl',
    category: 'main',
    cookTimeSec: 5.5,
    baseTipPoints: 50,
    visualKey: 'clam_chowder',
  },
  ds_buttered_lobster: {
    id: 'ds_buttered_lobster',
    venueId: 'deep_sea',
    name: 'Buttered Lobster',
    category: 'main',
    cookTimeSec: 6.5,
    baseTipPoints: 50,
    visualKey: 'buttered_lobster',
  },
  ds_fish_and_chips: {
    id: 'ds_fish_and_chips',
    venueId: 'deep_sea',
    name: 'Fish & Chips Basket',
    category: 'main',
    cookTimeSec: 5.8,
    baseTipPoints: 50,
    visualKey: 'fish_and_chips',
  },
  ds_grilled_shrimp: {
    id: 'ds_grilled_shrimp',
    venueId: 'deep_sea',
    name: 'Grilled Shrimp Platter',
    category: 'main',
    cookTimeSec: 6.2,
    baseTipPoints: 50,
    visualKey: 'grilled_shrimp',
  },

  // Venue 3 — Rocket Diner (4 Main Dishes)
  rd_astro_burger: {
    id: 'rd_astro_burger',
    venueId: 'rocket_diner',
    name: 'Astro-Burger',
    category: 'main',
    cookTimeSec: 6.2,
    baseTipPoints: 50,
    visualKey: 'astro_burger',
  },
  rd_cosmic_ribs: {
    id: 'rd_cosmic_ribs',
    venueId: 'rocket_diner',
    name: 'Cosmic Ribs',
    category: 'main',
    cookTimeSec: 7.0,
    baseTipPoints: 50,
    visualKey: 'cosmic_ribs',
  },
  rd_saturn_rings: {
    id: 'rd_saturn_rings',
    venueId: 'rocket_diner',
    name: 'Saturn Onion Rings',
    category: 'main',
    cookTimeSec: 6.0,
    baseTipPoints: 50,
    visualKey: 'saturn_rings',
  },
  rd_meteorite_sundae: {
    id: 'rd_meteorite_sundae',
    venueId: 'rocket_diner',
    name: 'Meteorite Sundae',
    category: 'main',
    cookTimeSec: 6.8,
    baseTipPoints: 50,
    visualKey: 'meteorite_sundae',
  },

  // Venue 2+ — Snack & Dessert Counter Items (4 Snacks)
  ds_key_lime_tart: {
    id: 'ds_key_lime_tart',
    venueId: 'deep_sea',
    name: 'Key Lime Tart',
    category: 'snack',
    cookTimeSec: 0,
    baseTipPoints: 100,
    visualKey: 'key_lime_tart',
  },
  ds_sea_salt_pretzels: {
    id: 'ds_sea_salt_pretzels',
    venueId: 'deep_sea',
    name: 'Sea-Salt Pretzel Bites',
    category: 'snack',
    cookTimeSec: 0,
    baseTipPoints: 100,
    visualKey: 'pretzel_bites',
  },
  rd_starlight_parfait: {
    id: 'rd_starlight_parfait',
    venueId: 'rocket_diner',
    name: 'Starlight Parfait',
    category: 'snack',
    cookTimeSec: 0,
    baseTipPoints: 100,
    visualKey: 'star_parfait',
  },
  rd_moon_donut: {
    id: 'rd_moon_donut',
    venueId: 'rocket_diner',
    name: 'Moon-Crater Donut',
    category: 'snack',
    cookTimeSec: 0,
    baseTipPoints: 100,
    visualKey: 'moon_donut',
  },
} as const;

export const MAIN_DISHES_BY_VENUE: Readonly<Record<VenueId, readonly DishConfig[]>> = {
  greasy_spoon: [
    DISHES.gs_cheeseburger,
    DISHES.gs_pancakes,
    DISHES.gs_club_sandwich,
    DISHES.gs_cherry_pie,
  ],
  deep_sea: [
    DISHES.ds_clam_chowder,
    DISHES.ds_buttered_lobster,
    DISHES.ds_fish_and_chips,
    DISHES.ds_grilled_shrimp,
  ],
  rocket_diner: [
    DISHES.rd_astro_burger,
    DISHES.rd_cosmic_ribs,
    DISHES.rd_saturn_rings,
    DISHES.rd_meteorite_sundae,
  ],
} as const;

export const SNACK_DISHES_BY_VENUE: Readonly<Record<VenueId, readonly DishConfig[]>> = {
  greasy_spoon: [],
  deep_sea: [DISHES.ds_key_lime_tart, DISHES.ds_sea_salt_pretzels],
  rocket_diner: [DISHES.rd_starlight_parfait, DISHES.rd_moon_donut],
} as const;

export interface CoffeeItemMeta {
  readonly id: 'diner_coffee';
  readonly name: string;
  readonly visualKey: string;
  readonly orderPoints: number;
  readonly sootheHearts: number;
  readonly baseBrewSec: number;
}

export const COFFEE_ITEM_META: CoffeeItemMeta = {
  id: 'diner_coffee',
  name: 'Fresh Diner Coffee',
  visualKey: 'coffee_cup',
  orderPoints: 100,
  sootheHearts: COFFEE_SOOTHE_HEART_RELIEF,
  baseBrewSec: BASE_COFFEE_BREW_SEC,
} as const;

export function getDishById(id: string): DishConfig | undefined {
  return Object.hasOwn(DISHES, id) ? DISHES[id] : undefined;
}
