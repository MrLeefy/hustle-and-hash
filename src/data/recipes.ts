import type { DishConfig, VenueId } from '../types';
import { BASE_COFFEE_BREW_SEC, COFFEE_SOOTHE_HEART_RELIEF } from './constants';

function specialty(venueId: VenueId, id: string, name: string, cookTimeSec: number): DishConfig {
  return { id, venueId, name, visualKey: id, cookTimeSec,
    category: cookTimeSec ? 'main' : 'snack', baseTipPoints: cookTimeSec ? 50 : 100 };
}

export const DISHES: Readonly<Record<string, DishConfig>> = {
  trail_steak: specialty('rusty_spur', 'trail_steak', "Trail Boss Steak", 20),
  fried_chicken: specialty('rusty_spur', 'fried_chicken', "Gold Rush Chicken", 18),
  camp_chili: specialty('rusty_spur', 'camp_chili', "Campfire Chili", 19),
  canyon_taco: specialty('rusty_spur', 'canyon_taco', "Canyon Taco", 17),
  apple_pie: specialty('rusty_spur', 'apple_pie', "Orchard Pie à la Mode", 0),
  fondue: specialty('frostbite', 'fondue', "Summit Fondue", 20),
  ski_dog: specialty('frostbite', 'ski_dog', "Ski Lodge Dog", 18),
  waffles: specialty('frostbite', 'waffles', "Blueberry Waffles", 19),
  tomato_soup: specialty('frostbite', 'tomato_soup', "Fireside Tomato Soup", 17),
  forest_cake: specialty('frostbite', 'forest_cake', "Black Forest Cake", 0),
  popcorn: specialty('hollywood', 'popcorn', "Showtime Popcorn", 16),
  star_slider: specialty('hollywood', 'star_slider', "Starlet Slider", 19),
  premiere_pizza: specialty('hollywood', 'premiere_pizza', "Premiere Pepperoni", 19),
  spaghetti: specialty('hollywood', 'spaghetti', "Director's Spaghetti", 20),
  pink_sundae: specialty('hollywood', 'pink_sundae', "Strawberry Spotlight", 0),
  cookie: specialty('hollywood', 'cookie', "Studio Cookie", 0),
  // Venue 1 — Dizzys Diner (4 Main Dishes)
  gs_cheeseburger: {
    id: 'gs_cheeseburger',
    venueId: 'hustle_hash',
    name: 'Cheeseburger & Fries',
    category: 'main',
    cookTimeSec: 18,
    baseTipPoints: 50,
    visualKey: 'cheeseburger',
  },
  gs_pancakes: {
    id: 'gs_pancakes',
    venueId: 'hustle_hash',
    name: 'Stack of Pancakes',
    category: 'main',
    cookTimeSec: 15.6,
    baseTipPoints: 50,
    visualKey: 'pancakes',
  },
  gs_club_sandwich: {
    id: 'gs_club_sandwich',
    venueId: 'hustle_hash',
    name: 'Classic Club Sandwich',
    category: 'main',
    cookTimeSec: 16.5,
    baseTipPoints: 50,
    visualKey: 'club_sandwich',
  },
  gs_cherry_pie: {
    id: 'gs_cherry_pie',
    venueId: 'hustle_hash',
    name: 'Slice of Cherry Pie',
    category: 'main',
    cookTimeSec: 14.4,
    baseTipPoints: 50,
    visualKey: 'cherry_pie',
  },

  // Venue 2 — Lagoon Luau Lounge (4 Main Dishes)
  ds_clam_chowder: {
    id: 'ds_clam_chowder',
    venueId: 'lagoon_luau',
    name: 'Clam Chowder Bowl',
    category: 'main',
    cookTimeSec: 16.5,
    baseTipPoints: 50,
    visualKey: 'clam_chowder',
  },
  ds_buttered_lobster: {
    id: 'ds_buttered_lobster',
    venueId: 'lagoon_luau',
    name: 'Buttered Lobster',
    category: 'main',
    cookTimeSec: 19.5,
    baseTipPoints: 50,
    visualKey: 'buttered_lobster',
  },
  ds_fish_and_chips: {
    id: 'ds_fish_and_chips',
    venueId: 'lagoon_luau',
    name: 'Fish & Chips Basket',
    category: 'main',
    cookTimeSec: 17.4,
    baseTipPoints: 50,
    visualKey: 'fish_and_chips',
  },
  ds_grilled_shrimp: {
    id: 'ds_grilled_shrimp',
    venueId: 'lagoon_luau',
    name: 'Grilled Shrimp Platter',
    category: 'main',
    cookTimeSec: 18.6,
    baseTipPoints: 50,
    visualKey: 'grilled_shrimp',
  },

  // Venue 3 — Moonbase Malt Shop (4 Main Dishes)
  rd_astro_burger: {
    id: 'rd_astro_burger',
    venueId: 'moonbase_malt',
    name: 'Astro-Burger',
    category: 'main',
    cookTimeSec: 18.6,
    baseTipPoints: 50,
    visualKey: 'astro_burger',
  },
  rd_cosmic_ribs: {
    id: 'rd_cosmic_ribs',
    venueId: 'moonbase_malt',
    name: 'Cosmic Ribs',
    category: 'main',
    cookTimeSec: 21,
    baseTipPoints: 50,
    visualKey: 'cosmic_ribs',
  },
  rd_saturn_rings: {
    id: 'rd_saturn_rings',
    venueId: 'moonbase_malt',
    name: 'Saturn Onion Rings',
    category: 'main',
    cookTimeSec: 18,
    baseTipPoints: 50,
    visualKey: 'saturn_rings',
  },
  rd_meteorite_sundae: {
    id: 'rd_meteorite_sundae',
    venueId: 'moonbase_malt',
    name: 'Meteorite Sundae',
    category: 'main',
    cookTimeSec: 20.4,
    baseTipPoints: 50,
    visualKey: 'meteorite_sundae',
  },

  // Venue 2+ — Snack & Dessert Counter Items (4 Snacks)
  ds_key_lime_tart: {
    id: 'ds_key_lime_tart',
    venueId: 'lagoon_luau',
    name: 'Key Lime Tart',
    category: 'snack',
    cookTimeSec: 0,
    baseTipPoints: 100,
    visualKey: 'key_lime_tart',
  },
  ds_sea_salt_pretzels: {
    id: 'ds_sea_salt_pretzels',
    venueId: 'lagoon_luau',
    name: 'Sea-Salt Pretzel Bites',
    category: 'snack',
    cookTimeSec: 0,
    baseTipPoints: 100,
    visualKey: 'pretzel_bites',
  },
  rd_starlight_parfait: {
    id: 'rd_starlight_parfait',
    venueId: 'moonbase_malt',
    name: 'Starlight Parfait',
    category: 'snack',
    cookTimeSec: 0,
    baseTipPoints: 100,
    visualKey: 'star_parfait',
  },
  rd_moon_donut: {
    id: 'rd_moon_donut',
    venueId: 'moonbase_malt',
    name: 'Moon-Crater Donut',
    category: 'snack',
    cookTimeSec: 0,
    baseTipPoints: 100,
    visualKey: 'moon_donut',
  },
} as const;

export const MAIN_DISHES_BY_VENUE: Readonly<Record<VenueId, readonly DishConfig[]>> = {
  hustle_hash: [
    DISHES.gs_cheeseburger,
    DISHES.gs_pancakes,
    DISHES.gs_club_sandwich,
    DISHES.gs_cherry_pie,
  ],
  lagoon_luau: [
    DISHES.ds_clam_chowder,
    DISHES.ds_buttered_lobster,
    DISHES.ds_fish_and_chips,
    DISHES.ds_grilled_shrimp,
  ],
  rusty_spur: [DISHES.trail_steak, DISHES.fried_chicken, DISHES.camp_chili, DISHES.canyon_taco],
  frostbite: [DISHES.fondue, DISHES.ski_dog, DISHES.waffles, DISHES.tomato_soup],
  hollywood: [DISHES.popcorn, DISHES.star_slider, DISHES.premiere_pizza, DISHES.spaghetti],
  moonbase_malt: [
    DISHES.rd_astro_burger,
    DISHES.rd_cosmic_ribs,
    DISHES.rd_saturn_rings,
    DISHES.rd_meteorite_sundae,
  ],
} as const;

export const SNACK_DISHES_BY_VENUE: Readonly<Record<VenueId, readonly DishConfig[]>> = {
  hustle_hash: [],
  rusty_spur: [DISHES.apple_pie],
  frostbite: [DISHES.forest_cake],
  hollywood: [DISHES.pink_sundae, DISHES.cookie],
  lagoon_luau: [DISHES.ds_key_lime_tart, DISHES.ds_sea_salt_pretzels],
  moonbase_malt: [DISHES.rd_starlight_parfait, DISHES.rd_moon_donut],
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
