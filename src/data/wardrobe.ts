import type {
  ClothingId, GearId, HatId, OutfitPerks, OutfitSlots, SaveData, ShiftOutfit, Styles, VenueId, Wardrobe,
} from '../types';
import { HATS } from './upgrades';

type Clothing = {
  [K in keyof OutfitSlots]-?: {
    slot: K;
    id: NonNullable<OutfitSlots[K]>;
    name: string;
    costCoins: number;
    requiredStars: number;
    perk: OutfitPerks;
  }
}[keyof OutfitSlots];

export const CLOTHING: readonly Clothing[] = [
  { slot: 'uniform', id: 'cherry', name: 'Cherry Soda', costCoins: 240, requiredStars: 1, perk: { serviceSpeedPct: 12 } },
  { slot: 'uniform', id: 'mint', name: 'Mint Julep', costCoins: 390, requiredStars: 8, perk: { patienceDecayReductionPct: 6 } },
  { slot: 'uniform', id: 'lemon', name: 'Lemon Chiffon', costCoins: 550, requiredStars: 21, perk: { serviceSpeedPct: 18 } },
  { slot: 'uniform', id: 'bluebell', name: 'Blue Plate Special', costCoins: 800, requiredStars: 42, perk: { patienceDecayReductionPct: 5, serviceSpeedPct: 10 } },
  { slot: 'uniform', id: 'luau', name: 'Hibiscus Honey', costCoins: 1100, requiredStars: 80, perk: { patienceDecayReductionPct: 9 } },
  { slot: 'uniform', id: 'midnight', name: 'Midnight Malt', costCoins: 1600, requiredStars: 135, perk: { patienceDecayReductionPct: 7, serviceSpeedPct: 16 } },

  { slot: 'shoes', id: 'sprinters', name: 'Bubblegum Kicks', costCoins: 210, requiredStars: 2, perk: { speedBonusPct: 4 } },
  { slot: 'shoes', id: 'rainboots', name: 'Puddle Jumpers', costCoins: 330, requiredStars: 6, perk: { slipRecoveryPct: 25 } },
  { slot: 'shoes', id: 'gumdrops', name: 'Gumdrop Grips', costCoins: 510, requiredStars: 16, perk: { speedBonusPct: 3, slipRecoveryPct: 16 } },
  { slot: 'shoes', id: 'sundaes', name: 'Sundae Striders', costCoins: 720, requiredStars: 36, perk: { speedBonusPct: 6 } },
  { slot: 'shoes', id: 'lagoon', name: 'Reef Runners', costCoins: 1200, requiredStars: 75, perk: { speedBonusPct: 4, slipRecoveryPct: 35 } },
  { slot: 'shoes', id: 'comets', name: 'Comet Boots', costCoins: 1550, requiredStars: 120, perk: { speedBonusPct: 7, slipRecoveryPct: 20 } },

  { slot: 'cape', id: 'picnic', name: 'Picnic Pennant', costCoins: 300, requiredStars: 3, perk: { comboBonusPct: 9 } },
  { slot: 'cape', id: 'rainbow', name: 'Rainbow Ribbon', costCoins: 460, requiredStars: 12, perk: { colorBonusPct: 8 } },
  { slot: 'cape', id: 'satin', name: 'Scarlet Showstopper', costCoins: 650, requiredStars: 27, perk: { comboBonusPct: 16 } },
  { slot: 'cape', id: 'surf', name: 'Seafoam Swirl', costCoins: 900, requiredStars: 55, perk: { colorBonusPct: 14 } },
  { slot: 'cape', id: 'eclipse', name: 'Velvet Eclipse', costCoins: 1350, requiredStars: 96, perk: { comboBonusPct: 20 } },
  { slot: 'cape', id: 'aurora', name: 'Aurora Royale', costCoins: 1850, requiredStars: 160, perk: { comboBonusPct: 15, colorBonusPct: 12 } },
];

// Mastery awards the first rank. The coin price only applies to later tailoring.
function prize(id: NonNullable<OutfitSlots['uniform']>, name: string, perk: OutfitPerks) {
  return {slot:'uniform' as const, id, name, perk, requiredStars:0, costCoins:1300};
}
export const MASTERY_PRIZES: Record<VenueId, ReturnType<typeof prize>> = {
  hustle_hash: prize('checkers', 'Soda Shop Swing', {serviceSpeedPct:16, comboBonusPct:8}),
  lagoon_luau: prize('plumeria', 'Plumeria Punch', {patienceDecayReductionPct:8, colorBonusPct:10}),
  moonbase_malt: prize('stardust', 'Stardust Float', {cookSpeedBonusPct:6, serviceSpeedPct:12}),
  rusty_spur: prize('rodeo', 'Rodeo Rose', {speedBonusPct:5, comboBonusPct:12}),
  frostbite: prize('snowdrop', 'Snowdrop Swirl', {slipRecoveryPct:30, patienceDecayReductionPct:7}),
  hollywood: prize('marquee', 'Marquee Gold', {tipBonusPct:8, colorBonusPct:10}),
};
export const ALL_CLOTHING: readonly Clothing[] = [...CLOTHING, ...Object.values(MASTERY_PRIZES)];
const byId = new Map<ClothingId, Clothing>(ALL_CLOTHING.map(item => [item.id, item]));
export function prizeVenue(id: GearId | 'none') {
  return (Object.keys(MASTERY_PRIZES) as VenueId[]).find(v => MASTERY_PRIZES[v].id === id);
}
export function gearItem(id: GearId) {
  if (Object.hasOwn(HATS, id)) return HATS[id as HatId];
  return byId.get(id as ClothingId);
}

export const MAX_RANK = 5;
const extraStars = [0, 6, 20, 50, 100];
const priceFactor = [1, 1.25, 1.75, 2.5, 3.5];

export function gearRank(save: SaveData, id: GearId) {
  const ownedHat = save.unlockedHats.includes(id as HatId);
  return save.wardrobe?.ranks[id] ?? (ownedHat ? 1 : 0);
}

export function nextRank(id: GearId, rank: number) {
  if (rank === 0 && prizeVenue(id)) return null;
  const item = gearItem(id);
  if (!item || rank < 0 || rank >= MAX_RANK || !Number.isInteger(rank)) return null;
  return {
    rank: rank + 1,
    stars: item.requiredStars + extraStars[rank],
    coins: Math.round(item.costCoins * priceFactor[rank]),
  };
}

export function cleanWardrobe(raw: unknown, hats: readonly HatId[]): Wardrobe {
  const result: Wardrobe = { look: {}, ranks: {} };
  if (!raw || typeof raw !== 'object') return result;
  const { ranks, look } = raw as Partial<Wardrobe>;
  if (!ranks || typeof ranks !== 'object') return result;
  const rank = (id: GearId) => {
    const n = ranks[id];
    return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= MAX_RANK ? n : 0;
  };
  for (const id of hats) {
    if (id !== 'none' && rank(id) > 1) result.ranks[id] = rank(id);
  }
  for (const item of ALL_CLOTHING) {
    const n = rank(item.id);
    if (!n) continue;
    result.ranks[item.id] = n;
    if (look?.[item.slot] === item.id) Object.assign(result.look, { [item.slot]: item.id });
  }
  return result;
}

export function mergeWardrobes(primary: Wardrobe | undefined, secondary: Wardrobe | undefined): Wardrobe {
  const ranks = { ...secondary?.ranks };
  for (const id of Object.keys(primary?.ranks ?? {}) as GearId[]) {
    ranks[id] = Math.max(ranks[id] ?? 0, primary!.ranks[id]!);
  }
  return { look: { ...(primary ?? secondary)?.look }, ranks };
}

export function itemPerks(id: GearId, rank: number, paired = false): OutfitPerks {
  const perk = gearItem(id)?.perk ?? {};
  const scale = (1 + (Math.max(1, rank) - 1) / 4) * (paired ? .5 : 1);
  return Object.fromEntries(Object.entries(perk).map(([key, value]) => [key, value * scale]));
}

export function shiftOutfit({equippedHat, pairedHat, wardrobe, styles}: {
  equippedHat: HatId; pairedHat?: HatId; wardrobe?: Wardrobe; styles?: Pick<Styles, 'worn'>;
}): ShiftOutfit {
  const look = wardrobe?.look;
  const perks: OutfitPerks = {};
  function add(id?: GearId | 'none', paired = false) {
    if (!id || id === 'none') return;
    const contribution = itemPerks(id, wardrobe?.ranks[id] ?? 1, paired);
    for (const key of Object.keys(contribution) as (keyof OutfitPerks)[]) {
      perks[key] = (perks[key] ?? 0) + contribution[key]!;
    }
  }
  add(equippedHat);
  if (pairedHat !== equippedHat) add(pairedHat, true);
  add(look?.uniform);
  add(look?.shoes);
  add(look?.cape);
  const worn = styles?.worn;
  return { ...look, perks, ...(worn && Object.keys(worn).length ? { style: { ...worn } } : {}) };
}

const labels: [keyof OutfitPerks, string][] = [
  ['tipBonusPct', 'tips'], ['speedBonusPct', 'speed'], ['cookSpeedBonusPct', 'cooking'],
  ['patienceDecayReductionPct', 'patience loss'], ['serviceSpeedPct', 'service'],
  ['slipRecoveryPct', 'slip time'], ['comboBonusPct', 'combo points'], ['colorBonusPct', 'color bonus'],
];

export function perkText(perks: OutfitPerks) {
  return labels.flatMap(([stat, label]) => {
    const negative = stat === 'patienceDecayReductionPct' || stat === 'slipRecoveryPct';
    return perks[stat] ? [(negative ? '−' : '+') + perks[stat] + '% ' + label] : [];
  }).join(' · ') || 'No bonus';
}
