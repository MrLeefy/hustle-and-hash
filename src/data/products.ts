import type { SaveData, StyleId } from '../types';
import { COLLECTION_STYLES, grantStyles, LEGENDARY_STYLES, ownsStyle, SET_STYLES } from './styles';
import { grantTips, TIP_PRODUCTS } from './tips';

// Google Play product IDs. Prices live in Play Console, never in the game.
// Every item says exactly what it is before anyone pays. Nothing is random.
export const COIN_PACKS = [
  { id: 'coins_1000', coins: 1000, name: 'Tip Jar' },
  { id: 'coins_3500', coins: 3500, name: 'Full Till' },
  { id: 'coins_10000', coins: 10000, name: 'Diner Safe' },
] as const;
/** Bought once per player. Both parts can also be earned by playing. */
export const STARTER_PACK = { id: 'starter_pack', coins: 1200, look: 'wings_angel', name: 'Starter Pack' } as const;
export const LEGENDARY_BUNDLE = 'legendary_collection';

/** A legendary look's product shares its own ID. */
export const PRODUCT_IDS: readonly string[] = [
  STARTER_PACK.id, ...TIP_PRODUCTS, LEGENDARY_BUNDLE, ...LEGENDARY_STYLES.map(item => item.id), ...COIN_PACKS.map(pack => pack.id),
];

/** A Google Play price as a number, in millionths of the currency. */
export interface Amount { micros: number; currency: string }
export interface Purchase { id: string; token: string }
/** Every amount a receipt may hold. An amount stays here after its pack is gone. api/save.ts has the same list. */
export const RECEIPT_COINS: readonly number[] = [1000, STARTER_PACK.coins, 3500, 8000, 10000];
export const isConsumable = (id: string) => COIN_PACKS.some(pack => pack.id === id);

/** Short stable key, so a save never carries a real purchase token. */
export function receiptKey(token: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < token.length; i++) {
    const c = token.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 'r' + (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

export function cleanReceipts(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw)
    .filter(([key, coins]) => /^r[a-z0-9]{1,12}$/.test(key) && RECEIPT_COINS.includes(coins))
    .sort(([a], [b]) => a < b ? -1 : 1).slice(0, 500)) as Record<string, number>;
}

/**
 * The newest save's balance wins a merge. Coins paid for on the other device
 * are added to it, once, so an older phone can never swallow a purchase.
 * A save from before receipts existed cannot say what it already counted.
 */
export function mergeReceipts(primary: SaveData['receipts'], secondary: SaveData['receipts']) {
  const mine = cleanReceipts(primary), theirs = cleanReceipts(secondary);
  const missing = primary ? Object.entries(theirs).filter(([key]) => !Object.hasOwn(mine, key)) : [];
  return {
    receipts: cleanReceipts({ ...theirs, ...mine }),
    coins: missing.reduce((sum, [, coins]) => sum + coins, 0),
  };
}

/** Only the starter pack pays this amount, so its receipt says the whole pack was bought. */
export const hasStarterPack = (save: Pick<SaveData, 'receipts'>) =>
  Object.values(save.receipts ?? {}).includes(STARTER_PACK.coins);

/** Offered while both parts would be new. Someone who owns the look would pay for half of it. */
export const offersStarterPack = (save: SaveData) => !hasStarterPack(save) && !ownsStyle(save, STARTER_PACK.look);

/**
 * How much less the collection costs than the looks still missing, one at a time.
 * Worked out from Google's own prices. Zero when it saves nothing or a price is missing.
 */
export function collectionSaving(save: SaveData, amounts: Readonly<Record<string, Amount>>): number {
  const whole = amounts[LEGENDARY_BUNDLE];
  const missing = COLLECTION_STYLES.filter(item => !ownsStyle(save, item.id)).map(item => amounts[item.id]);
  if (!whole || !missing.length || missing.some(price => !price || price.currency !== whole.currency)) return 0;
  const apart = missing.reduce((sum, price) => sum + price.micros, 0);
  return whole.micros > 0 && apart > whole.micros ? Math.floor(100 * (1 - whole.micros / apart)) : 0;
}

/** Applies whatever the store says is paid for. Repeating it changes nothing. */
export function deliverPurchases(save: SaveData, purchases: readonly Purchase[], now: () => string): SaveData {
  let next = save;
  for (const { id, token } of purchases) {
    const pack = id === STARTER_PACK.id ? STARTER_PACK : COIN_PACKS.find(item => item.id === id);
    if (pack) {
      if ('look' in pack) next = grantStyles(next, [pack.look], now);
      const key = receiptKey(token);
      const receipts = cleanReceipts(next.receipts);
      if (Object.hasOwn(receipts, key)) continue;
      next = { ...next, coins: next.coins + pack.coins, receipts: { ...receipts, [key]: pack.coins }, updatedAtIso: now() };
    } else if (TIP_PRODUCTS.includes(id)) {
      next = grantTips(next, id, now);
    } else {
      const looks = (id === LEGENDARY_BUNDLE ? COLLECTION_STYLES : LEGENDARY_STYLES.filter(item => id === item.id)).map(item => item.id as StyleId);
      if (looks.length) next = grantStyles(next, looks, now);
    }
  }
  return next;
}

/** Starting over clears progress. It never takes back something paid for. */
export function keepPurchases(fresh: SaveData, old: SaveData, now: () => string): SaveData {
  const receipts = cleanReceipts(old.receipts);
  const paid: StyleId[] = [...LEGENDARY_STYLES, ...SET_STYLES].filter(item => ownsStyle(old, item.id)).map(item => item.id);
  if (hasStarterPack({ receipts })) paid.push(STARTER_PACK.look);
  const bought = Object.values(receipts).reduce((sum, coins) => sum + coins, 0);
  // Coins are spent from one balance, so what is left of it counts as bought first.
  return grantStyles({ ...fresh, coins: fresh.coins + Math.min(old.coins, bought), receipts,
    ...(old.tips2x && { tips2x: true }) }, paid, now);
}
