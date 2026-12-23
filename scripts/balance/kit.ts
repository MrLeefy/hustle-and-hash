import { CLOTHING, HAT_LIST, UPGRADE_LIST } from '../../src/data';
import type { HatId, OutfitSlots, VenueId, VenueUpgrades, Wardrobe } from '../../src/types';

export type KitName = 'none' | 'typical' | 'full';
export interface Kit { upgrades: VenueUpgrades; hat: HatId; pairedHat?: HatId; wardrobe: Wardrobe }

/** What a player earns from one shift, and how it is split. See docs/adding-levels.md. */
export const INCOME = { weak: 280, average: 520, strong: 620, expert: 750 };
const UPGRADE_SHARE = .65, GEAR_SHARE = .25;

/** Cheapest next tier first, out of what this location has earned so far. */
export function upgradesFor(venue: VenueId, coins: number): VenueUpgrades {
  const owned = Object.fromEntries(UPGRADE_LIST.map(u => [u.id, 0])) as unknown as VenueUpgrades;
  for (;;) {
    const next = UPGRADE_LIST.filter(u => u.availableVenues.includes(venue) && owned[u.id] < u.maxTier)
      .map(u => ({ id: u.id, cost: u.tiers[owned[u.id] + 1].costCoins })).sort((a, b) => a.cost - b.cost)[0];
    if (!next || next.cost > coins) return owned;
    coins -= next.cost;
    owned[next.id]++;
  }
}

export const tierOf = (venue: VenueId, tier: number) => Object.fromEntries(UPGRADE_LIST.map(u =>
  [u.id, u.availableVenues.includes(venue) ? Math.min(tier, u.maxTier) : 0])) as unknown as VenueUpgrades;

/** The dearest piece the player can afford in every slot, from all the shifts so far. */
function gearFor(shifts: number, income: number): Pick<Kit, 'hat' | 'wardrobe'> {
  const coins = shifts * income * GEAR_SHARE / 4, stars = shifts * 1.6;
  const best = <T extends { costCoins: number; requiredStars: number }>(items: readonly T[]) =>
    items.filter(i => i.costCoins <= coins && i.requiredStars <= stars).sort((a, b) => b.costCoins - a.costCoins)[0];
  const wardrobe: Wardrobe = { look: {}, ranks: {} };
  for (const slot of ['uniform', 'shoes', 'cape'] as (keyof OutfitSlots)[]) {
    const item = best(CLOTHING.filter(c => c.slot === slot));
    if (item) { Object.assign(wardrobe.look, { [slot]: item.id }); wardrobe.ranks[item.id] = 1; }
  }
  return { hat: best(HAT_LIST)?.id ?? 'none', wardrobe };
}

/** `order` is the location's place on the map, from 0. */
export function kitFor(name: KitName, venue: VenueId, order: number, shift: number, skill: keyof typeof INCOME = 'average'): Kit {
  if (name === 'none') return { upgrades: tierOf(venue, 0), hat: 'none', wardrobe: { look: {}, ranks: {} } };
  if (name === 'full') return {
    upgrades: tierOf(venue, 3), hat: 'golden_crown', pairedHat: 'sailor_cap',
    wardrobe: { look: { uniform: 'midnight', shoes: 'comets', cape: 'aurora' } as Wardrobe['look'],
      ranks: { midnight: 5, comets: 5, aurora: 5, golden_crown: 5, sailor_cap: 5 } },
  };
  const income = INCOME[skill];
  return { upgrades: upgradesFor(venue, (shift - 1) * income * UPGRADE_SHARE), ...gearFor(order * 30 + shift - 1, income) };
}
