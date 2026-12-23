import type { SaveData, StyleId } from '../types';
import { grantStyles, LEGENDARY_STYLES } from './styles';

// Google Play product IDs. Prices live in Play Console, never in the game.
// Every item says exactly what it is before anyone pays. Nothing is random.
export const COIN_PACKS = [
  { id: 'coins_1000', coins: 1000, name: 'Tip Jar' },
  { id: 'coins_3500', coins: 3500, name: 'Full Till' },
  { id: 'coins_8000', coins: 8000, name: 'Diner Safe' },
] as const;
export const LEGENDARY_BUNDLE = 'legendary_collection';

/** A legendary look's product shares its own ID. */
export const PRODUCT_IDS: readonly string[] = [
  LEGENDARY_BUNDLE, ...LEGENDARY_STYLES.map(item => item.id), ...COIN_PACKS.map(pack => pack.id),
];

export interface Purchase { id: string; token: string }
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
    .filter(([key, coins]) => /^r[a-z0-9]{1,12}$/.test(key) && COIN_PACKS.some(pack => pack.coins === coins))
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

/** Applies whatever the store says is paid for. Repeating it changes nothing. */
export function deliverPurchases(save: SaveData, purchases: readonly Purchase[], now: () => string): SaveData {
  let next = save;
  for (const { id, token } of purchases) {
    const pack = COIN_PACKS.find(item => item.id === id);
    if (pack) {
      const key = receiptKey(token);
      const receipts = cleanReceipts(next.receipts);
      if (Object.hasOwn(receipts, key)) continue;
      next = { ...next, coins: next.coins + pack.coins, receipts: { ...receipts, [key]: pack.coins }, updatedAtIso: now() };
    } else {
      const looks = LEGENDARY_STYLES.filter(item => id === LEGENDARY_BUNDLE || id === item.id).map(item => item.id as StyleId);
      if (looks.length) next = grantStyles(next, looks, now);
    }
  }
  return next;
}

/** Starting over clears progress. It never takes back something paid for. */
export function keepPurchases(fresh: SaveData, old: SaveData, now: () => string): SaveData {
  const paid = LEGENDARY_STYLES.filter(item => old.styles?.owned.includes(item.id)).map(item => item.id);
  const receipts = cleanReceipts(old.receipts);
  const bought = Object.values(receipts).reduce((sum, coins) => sum + coins, 0);
  // Coins are spent from one balance, so what is left of it counts as bought first.
  return grantStyles({ ...fresh, coins: fresh.coins + Math.min(old.coins, bought), receipts }, paid, now);
}
