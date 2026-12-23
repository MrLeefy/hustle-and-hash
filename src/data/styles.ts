import type { GearId, SaveData, StyleId, StyleSlot, Styles, WornStyles } from '../types';
import { gearItem, prizeVenue } from './wardrobe';

export const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const;
export type Rarity = typeof RARITIES[number];
export const RARITY_NAMES: Readonly<Record<Rarity, string>> = {
  common: 'Common', uncommon: 'Uncommon', rare: 'Rare', epic: 'Epic', legendary: 'Legendary',
};

export interface StyleItem {
  id: StyleId;
  slot: StyleSlot;
  name: string;
  blurb: string;
  rarity: Rarity;
  /** Coins earned by playing. Legendary looks come from chests, or the store. */
  costCoins?: number;
  /** Part of the Headliner set, sold only as a set. Worn, it adds this percent of a shift's coins. */
  tipPct?: number;
  /** On sale during its own month each year, and never in the collection. */
  monthOnly?: boolean;
}

// Looks never change how a shift plays, its score or its stars. They go over the
// outfit a player has earned, so its bonuses keep working. The Headliner set
// adds coins, but only after a shift is scored. See tips.ts.
const coins = { common: 150, uncommon: 400, rare: 900, epic: 2000 } as const;
/** Showpieces cost more than their tier usually does. They are goals for weeks of play. */
function look(rarity: keyof typeof coins, slot: StyleSlot, id: StyleId, name: string, blurb: string, costCoins: number = coins[rarity]): StyleItem {
  return { id, slot, name, blurb, rarity, costCoins };
}
function legend(slot: StyleSlot, id: StyleId, name: string, blurb: string): StyleItem {
  return { id, slot, name, blurb, rarity: 'legendary' };
}
/** Sold only in its own month. See monthly.ts for the calendar. */
const monthly = (...item: Parameters<typeof legend>): StyleItem => ({ ...legend(...item), monthOnly: true });

const headliner = (tipPct: number, ...item: Parameters<typeof legend>): StyleItem => ({ ...legend(...item), tipPct });

export const STYLES: readonly StyleItem[] = [
  look('common', 'hair', 'hair_cocoa', 'Hot Cocoa', 'Warm brown twin buns'),
  look('common', 'hair', 'hair_ginger', 'Ginger Snap', 'Spicy copper red'),
  look('uncommon', 'hair', 'hair_honey', 'Honey Drizzle', 'Golden blonde twin buns'),
  look('uncommon', 'hair', 'hair_cherry', 'Cherry Pop', 'Bright cherry red'),
  look('uncommon', 'hair', 'hair_blueberry', 'Blueberry Pie', 'Deep berry blue'),
  look('rare', 'hair', 'hair_bubblegum', 'Bubblegum', 'Glossy candy pink'),
  look('rare', 'hair', 'hair_peach', 'Peach Melba', 'Peach with raspberry tips', 4000),
  look('rare', 'hair', 'hair_licorice', 'Licorice Twist', 'Jet black with red tips', 8000),
  look('epic', 'hair', 'hair_mermaid', 'Mermaid Mint', 'Sea green with a silver shine'),
  look('epic', 'hair', 'hair_neapolitan', 'Neapolitan', 'Chocolate, strawberry and vanilla', 24000),
  look('epic', 'hair', 'hair_aurora', 'Northern Lights', 'Green and violet ribbons of light', 42000),
  legend('hair', 'hair_sunset', 'Sunset Sorbet', 'Sunset stripes that shimmer'),
  legend('hair', 'hair_galaxy', 'Stardust', 'A nebula full of twinkling stars'),
  headliner(5, 'hair', 'hair_headliner', 'Platinum Hit', 'Platinum waves with neon coral tips'),

  look('common', 'trail', 'trail_bubbles', 'Soda Bubbles', 'Fizz follows every step'),
  look('common', 'trail', 'trail_sprinkles', 'Sprinkles', 'Every color in the jar'),
  look('uncommon', 'trail', 'trail_petals', 'Petal Parade', 'Scatters cherry blossom'),
  look('uncommon', 'trail', 'trail_notes', 'Jukebox Hero', 'Leaves a tune behind her'),
  look('rare', 'trail', 'trail_hearts', 'Heart Throb', 'Leaves little hearts behind'),
  look('rare', 'trail', 'trail_snow', 'Snow Flurry', 'Big lazy snowflakes', 5000),
  look('epic', 'trail', 'trail_stars', 'Star Struck', 'A shower of gold stars'),
  look('epic', 'trail', 'trail_butterflies', 'Flutter By', 'Butterflies take off behind her', 26000),
  look('epic', 'trail', 'trail_lightning', 'Live Wire', 'Crackles with every step', 40000),
  monthly('trail', 'trail_fireworks', 'Grand Finale', 'Fireworks burst in her wake'),
  legend('trail', 'trail_rainbow', 'Rainbow Rush', 'Skates on a stream of rainbow'),
  legend('trail', 'trail_comet', 'Comet Tail', 'Blazes across the floor'),
  headliner(5, 'trail', 'trail_headliner', 'On the Record', 'Spinning records on ribbons of neon'),

  look('rare', 'wings', 'wings_bee', 'Busy Bee', 'Tiny wings, quick feet'),
  look('rare', 'wings', 'wings_leaf', 'Fresh Mint', 'A pair of garden leaves', 8000),
  look('epic', 'wings', 'wings_angel', 'Cloud Nine', 'Soft feathered wings'),
  look('epic', 'wings', 'wings_butterfly', 'Monarch', 'Stained glass butterfly wings', 34000),
  look('epic', 'wings', 'wings_dragon', 'Jade Dragon', 'Small dragon, big attitude', 50000),
  monthly('wings', 'wings_frost', 'Snow Queen', 'Wings of carved ice'),
  monthly('wings', 'wings_bat', 'Midnight Flight', 'Velvet bat wings with a violet glow'),
  legend('wings', 'wings_fairy', 'Pixie Glow', 'Shimmering fairy wings'),
  legend('wings', 'wings_phoenix', 'Phoenix', 'Wings of living flame'),
  headliner(5, 'wings', 'wings_headliner', 'Neon Encore', 'Jukebox arches that glow in the dark'),

  look('rare', 'gown', 'gown_strawberry', 'Strawberry Patch', 'Ripe red with golden seeds', 5000),
  look('rare', 'gown', 'gown_candy', 'Candy Stripe', 'Sweet shop pink and white', 9000),
  look('epic', 'gown', 'gown_emerald', 'Emerald Sundae', 'Jewel green with gold trim'),
  look('epic', 'gown', 'gown_peacock', 'Peacock', 'A fan of bright feathers', 36000),
  look('epic', 'gown', 'gown_moonlight', 'Moonlight Pearl', 'Silver silk and rows of pearls', 50000),
  monthly('gown', 'gown_sweetheart', 'Sweetheart Ball', 'Hearts, lace and a rose hem'),
  legend('gown', 'gown_galaxy', 'Galaxy Gown', 'A spinning galaxy across the skirt'),
  legend('gown', 'gown_gold', 'Golden Gala', 'Pleated gold with a ruby sash'),
  headliner(10, 'gown', 'gown_headliner', 'Center Stage', 'A black vinyl skirt with a hit record on it'),
];

const byId = new Map<string, StyleItem>(STYLES.map(item => [item.id, item]));
export const styleItem = (id: string) => byId.get(id);
/** The four matching pieces, sold together and nowhere else. */
export const SET_STYLES: readonly StyleItem[] = (['gown', 'wings', 'hair', 'trail'] as const)
  .map(slot => STYLES.find(item => item.slot === slot && item.tipPct)!);
/** Legendary looks sold one at a time. */
export const LEGENDARY_STYLES: readonly StyleItem[] = STYLES.filter(item => item.rarity === 'legendary' && !item.tipPct);
/** Sold all year, alone or together. */
export const COLLECTION_STYLES: readonly StyleItem[] = LEGENDARY_STYLES.filter(item => !item.monthOnly);

// Earned gear keeps its price. The tier says how hard it is to get.
export function gearRarity(id: GearId): Rarity {
  if (prizeVenue(id)) return 'epic';
  const item = gearItem(id);
  const stars = item?.requiredStars ?? 0, cost = item?.costCoins ?? 0;
  if (cost >= 1200 || stars >= 96 || id === 'golden_crown') return 'epic';
  if (cost >= 700 || stars >= 36 || id === 'astro_helmet') return 'rare';
  if (cost >= 380 || stars >= 8) return 'uncommon';
  return 'common';
}

export function cleanStyles(raw: unknown): Styles {
  const result: Styles = { owned: [], worn: {} };
  if (!raw || typeof raw !== 'object') return result;
  const { owned, worn } = raw as Partial<Styles>;
  // Keep the catalog order so two devices with the same looks compare equal.
  if (Array.isArray(owned)) result.owned = STYLES.filter(item => owned.includes(item.id)).map(item => item.id);
  if (worn && typeof worn === 'object') {
    for (const item of STYLES) {
      if (worn[item.slot] === item.id && result.owned.includes(item.id)) Object.assign(result.worn, { [item.slot]: item.id });
    }
  }
  return result;
}

export function mergeStyles(primary: Styles | undefined, secondary: Styles | undefined): Styles {
  return cleanStyles({
    owned: [...(primary?.owned ?? []), ...(secondary?.owned ?? [])],
    worn: (primary ?? secondary)?.worn,
  });
}

export const ownsStyle = (save: Pick<SaveData, 'styles'>, id: StyleId) => !!save.styles?.owned.includes(id);

/** Buys with coins and wears it. Legendary looks, from a chest or the store, arrive through grantStyles. */
export function buyStyle(save: SaveData, id: StyleId, now: () => string): SaveData {
  const item = styleItem(id);
  if (!item?.costCoins || ownsStyle(save, id) || !Number.isSafeInteger(save.coins) || save.coins < item.costCoins) return save;
  const styles = cleanStyles(save.styles);
  return {
    ...save, coins: save.coins - item.costCoins, updatedAtIso: now(),
    styles: cleanStyles({ owned: [...styles.owned, id], worn: { ...styles.worn, [item.slot]: id } }),
  };
}

export function wearStyle(save: SaveData, slot: StyleSlot, id: StyleId | undefined, now: () => string): SaveData {
  const styles = cleanStyles(save.styles);
  if (styles.worn[slot] === id || (id && (styleItem(id)?.slot !== slot || !styles.owned.includes(id)))) return save;
  const worn: WornStyles = { ...styles.worn };
  if (id) Object.assign(worn, { [slot]: id });
  else delete worn[slot];
  return { ...save, styles: { owned: styles.owned, worn }, updatedAtIso: now() };
}

/** Adds the whole Headliner set and puts it on. */
export function wearSet(save: SaveData, now: () => string): SaveData {
  const next = grantStyles(save, SET_STYLES.map(item => item.id), now);
  const styles = cleanStyles(next.styles);
  return { ...next, styles: { ...styles, worn: { ...styles.worn, ...Object.fromEntries(SET_STYLES.map(item => [item.slot, item.id])) } } };
}

/** Adds looks the store says are paid for. Safe to repeat on every launch. */
export function grantStyles(save: SaveData, ids: readonly StyleId[], now: () => string): SaveData {
  const styles = cleanStyles(save.styles);
  const next = cleanStyles({ owned: [...styles.owned, ...ids], worn: styles.worn });
  return next.owned.length === styles.owned.length ? save : { ...save, styles: next, updatedAtIso: now() };
}
