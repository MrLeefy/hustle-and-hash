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
  /** Coins earned by playing. Legendary looks are sold in the store instead. */
  costCoins?: number;
}

// Looks never change how a shift plays. They go over the outfit a player has
// earned, so its bonuses keep working and nobody can buy an advantage.
const coins = { common: 150, uncommon: 400, rare: 900, epic: 2000 } as const;
function look(rarity: keyof typeof coins, slot: StyleSlot, id: StyleId, name: string, blurb: string): StyleItem {
  return { id, slot, name, blurb, rarity, costCoins: coins[rarity] };
}
function legend(slot: StyleSlot, id: StyleId, name: string, blurb: string): StyleItem {
  return { id, slot, name, blurb, rarity: 'legendary' };
}

export const STYLES: readonly StyleItem[] = [
  look('common', 'hair', 'hair_cocoa', 'Hot Cocoa', 'Warm brown twin buns'),
  look('uncommon', 'hair', 'hair_honey', 'Honey Drizzle', 'Golden blonde twin buns'),
  look('uncommon', 'hair', 'hair_cherry', 'Cherry Pop', 'Bright cherry red'),
  look('rare', 'hair', 'hair_bubblegum', 'Bubblegum', 'Glossy candy pink'),
  look('epic', 'hair', 'hair_mermaid', 'Mermaid Mint', 'Sea green with a silver shine'),
  legend('hair', 'hair_sunset', 'Sunset Sorbet', 'Pink melts into gold'),
  legend('hair', 'hair_galaxy', 'Stardust', 'Midnight hair full of twinkling stars'),

  look('common', 'trail', 'trail_bubbles', 'Soda Bubbles', 'Fizz follows every step'),
  look('uncommon', 'trail', 'trail_petals', 'Petal Parade', 'Scatters cherry blossom'),
  look('rare', 'trail', 'trail_hearts', 'Heart Throb', 'Leaves little hearts behind'),
  look('epic', 'trail', 'trail_stars', 'Star Struck', 'A shower of gold stars'),
  legend('trail', 'trail_rainbow', 'Rainbow Ribbon', 'Skates on a ribbon of rainbow'),
  legend('trail', 'trail_comet', 'Comet Tail', 'Blazes across the floor'),

  look('rare', 'wings', 'wings_bee', 'Busy Bee', 'Tiny wings, quick feet'),
  look('epic', 'wings', 'wings_angel', 'Cloud Nine', 'Soft feathered wings'),
  legend('wings', 'wings_fairy', 'Pixie Glow', 'Shimmering fairy wings'),
  legend('wings', 'wings_phoenix', 'Phoenix', 'Wings of living flame'),

  look('epic', 'gown', 'gown_emerald', 'Emerald Sundae', 'Jewel green with gold trim'),
  legend('gown', 'gown_galaxy', 'Galaxy Gown', 'A night sky from collar to hem'),
  legend('gown', 'gown_gold', 'Golden Gala', 'Solid gold glamour'),
];

const byId = new Map<string, StyleItem>(STYLES.map(item => [item.id, item]));
export const styleItem = (id: string) => byId.get(id);
export const LEGENDARY_STYLES: readonly StyleItem[] = STYLES.filter(item => item.rarity === 'legendary');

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

/** Buys with coins and wears it. Legendary looks only arrive through grantStyles. */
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

/** Adds looks the store says are paid for. Safe to repeat on every launch. */
export function grantStyles(save: SaveData, ids: readonly StyleId[], now: () => string): SaveData {
  const styles = cleanStyles(save.styles);
  const next = cleanStyles({ owned: [...styles.owned, ...ids], worn: styles.worn });
  return next.owned.length === styles.owned.length ? save : { ...save, styles: next, updatedAtIso: now() };
}
