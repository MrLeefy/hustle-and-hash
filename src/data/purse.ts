import type { SaveData } from '../types';
import { newChestCoins } from './chest';
import { cleanReceipts } from './products';

// Two phones can play offline on one account. Each keeps its own running
// totals of coins earned and spent, so a merge can add up both, once.
type Purse = NonNullable<SaveData['purse']>;

const whole = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;

export function cleanPurse(raw: unknown): Purse {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw)
    .filter(([id, total]) => /^d[a-z0-9]{1,12}$/.test(id) && Array.isArray(total) && total.length === 2 && total.every(whole))
    .sort(([a], [b]) => a < b ? -1 : 1).slice(0, 50)) as Purse;
}

/** Writes down what this device just earned or spent. Coin packs and chests keep their own lists. */
export function noteCoins(before: SaveData, after: SaveData, device: string): SaveData {
  const old = cleanReceipts(before.receipts);
  const bought = Object.entries(cleanReceipts(after.receipts))
    .reduce((sum, [key, coins]) => Object.hasOwn(old, key) ? sum : sum + coins, 0);
  const change = after.coins - before.coins - bought - newChestCoins(before.chests, after.chests);
  if (!change) return after;
  const purse = cleanPurse(after.purse);
  const [earned, spent] = purse[device] ?? [0, 0];
  return { ...after, purse: cleanPurse({ ...purse,
    [device]: change > 0 ? [earned + change, spent] : [earned, spent - change] }) };
}

/** Coins the other save knows about and the newest does not. A save from before this cannot say. */
export function mergePurses(primary: SaveData['purse'], secondary: SaveData['purse']) {
  const mine = cleanPurse(primary), theirs = cleanPurse(secondary);
  const purse = { ...theirs, ...mine };
  let coins = 0;
  for (const [id, [earned, spent]] of Object.entries(theirs)) {
    const [e, s] = mine[id] ?? [0, 0];
    purse[id] = [Math.max(e, earned), Math.max(s, spent)];
    if (primary) coins += purse[id][0] - e - (purse[id][1] - s);
  }
  return { purse: cleanPurse(purse), coins };
}

const DEVICE_KEY = 'diner_device_v1';
let thisDevice: string | undefined;

export function deviceId(): string {
  if (thisDevice) return thisDevice;
  const fresh = 'd' + Math.random().toString(36).slice(2, 12).padEnd(10, '0');
  try {
    const stored = localStorage.getItem(DEVICE_KEY);
    if (stored && /^d[a-z0-9]{1,12}$/.test(stored)) return thisDevice = stored;
    localStorage.setItem(DEVICE_KEY, fresh);
  } catch { /* Private browsing. A new name each visit still adds up. */ }
  return thisDevice = fresh;
}
