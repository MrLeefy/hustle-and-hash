import type { Chests, SaveData, ShiftResult, StyleId } from '../types';
import { grantStyles, ownsStyle, RARITIES, STYLES, styleItem, type Rarity, type StyleItem } from './styles';

// Chests are earned by winning shifts, plus one a day for a video. They are
// never sold, for money or for coins, because coins can be bought. Inside is
// a look nobody needs to win a shift, or a few coins.
export const CHEST_WINS = 5;
export const CHEST_COINS = 300;
/** The first legendary look comes by this many chests at the latest, while there is one left to win. */
export const CHEST_GUARANTEE = 40;
/** Each one after that comes sooner, because the other looks are mostly found by then. */
export const CHEST_NEXT_GUARANTEE = 25;
/** Grander looks than this stay goals to save up for. */
const CHEST_MAX_COST = 9000;

export type ChestTier = Rarity | 'coins';
/** Percent. A tier with nothing left to win gives its share to coins. */
export const CHEST_ODDS: Readonly<Record<ChestTier, number>> = {
  common: 20, uncommon: 18, rare: 15, epic: 6, legendary: 1, coins: 40,
};
export const CHEST_LOOKS: readonly StyleItem[] = STYLES.filter(item => !item.monthOnly && !item.tipPct && (item.costCoins ?? 0) <= CHEST_MAX_COST);

// Looks from a newer version of the game still count, so nothing here checks the catalog.
const PRIZE = /^([1-9]\d{0,3}):((?:hair|trail|wings|gown)_[a-z]{1,24}|[1-9]\d{0,2})$/;
// Years of play, and still a small save.
const MAX_PRIZES = 5000;
const MAX_DAYS = 3000;
const chestNumber = (prize: string) => parseInt(prize, 10);

const list = (raw: unknown, ok: RegExp) => Array.isArray(raw)
  ? [...new Set(raw.filter((s): s is string => typeof s === 'string' && ok.test(s)))] : [];

export function cleanChests(raw: unknown): Chests {
  const { seed, wins, days, prizes } = (raw && typeof raw === 'object' ? raw : {}) as Partial<Chests>;
  return {
    seed: typeof seed === 'string' && /^c[a-z0-9]{1,12}$/.test(seed) ? seed : '',
    wins: Object.fromEntries(Object.entries(wins && typeof wins === 'object' ? wins : {})
      .filter(([id, n]) => /^d[a-z0-9]{1,12}$/.test(id) && Number.isSafeInteger(n) && n > 0 && n < 1e6)
      .sort(([a], [b]) => a < b ? -1 : 1).slice(0, 50)),
    days: list(days, /^\d{4}-\d\d-\d\d$/).sort().slice(0, MAX_DAYS),
    prizes: list(prizes, PRIZE).sort((a, b) => chestNumber(a) - chestNumber(b) || (a < b ? -1 : 1)).slice(0, MAX_PRIZES),
  };
}

const coinsIn = (prize: string) => Number(prize.split(':')[1]) || 0;
/** Coins from chests one save has and the other doesn't. */
export function newChestCoins(before: SaveData['chests'], after: SaveData['chests']): number {
  const had = new Set(cleanChests(before).prizes);
  return cleanChests(after).prizes.reduce((sum, prize) => had.has(prize) ? sum : sum + coinsIn(prize), 0);
}

/**
 * Adds up two devices. The same chest opened on both holds the same prize, so it
 * counts once. If the prizes differ, because the wardrobes did, both stay and
 * the extra one uses up the next chest. Nothing a player saw is taken away.
 */
export function mergeChests(primary: SaveData['chests'], secondary: SaveData['chests']) {
  const mine = cleanChests(primary), theirs = cleanChests(secondary);
  const wins = { ...theirs.wins };
  for (const [id, n] of Object.entries(mine.wins)) wins[id] = Math.max(n, wins[id] ?? 0);
  return {
    chests: cleanChests({
      seed: [mine.seed, theirs.seed].filter(Boolean).sort()[0],
      wins, days: [...mine.days, ...theirs.days], prizes: [...mine.prizes, ...theirs.prizes],
    }),
    // The newest balance wins a merge. Chest coins it never saw are added, once.
    coins: primary ? newChestCoins(mine, theirs) : 0,
  };
}

const withSeed = (chests: Chests): Chests =>
  chests.seed ? chests : { ...chests, seed: 'c' + Math.random().toString(36).slice(2, 12).padEnd(8, '0') };

/** A won shift fills the meter. So does an Endless run that reaches its goal. */
export function countWin(save: SaveData, result: Pick<ShiftResult, 'won' | 'mode' | 'objectiveCompleted'>, device: string): SaveData {
  if (!result.won && !(result.mode === 'endless' && result.objectiveCompleted)) return save;
  const chests = withSeed(cleanChests(save.chests));
  return { ...save, chests: { ...chests, wins: { ...chests.wins, [device]: (chests.wins[device] ?? 0) + 1 } } };
}

/** The chest a video brings. One a day, on every device together. */
export function addVideoChest(save: SaveData, day: string, now: () => string): SaveData {
  const chests = withSeed(cleanChests(save.chests));
  if (chests.days.includes(day) || chests.days.length >= MAX_DAYS) return save;
  return { ...save, chests: cleanChests({ ...chests, days: [...chests.days, day] }), updatedAtIso: now() };
}

/** Looks of one tier that a chest can still hold. Never one the player owns. */
export const chestLooks = (save: Pick<SaveData, 'styles'>, tier: ChestTier) =>
  CHEST_LOOKS.filter(item => item.rarity === tier && !ownsStyle(save, item.id));

export function chestStatus(save: Pick<SaveData, 'chests' | 'styles'>) {
  const { wins, days, prizes } = cleanChests(save.chests);
  const won = Object.values(wins).reduce((sum, n) => sum + n, 0);
  const ready = Math.floor(won / CHEST_WINS) + days.length - prizes.length;
  const sinceLegendary = [...prizes].reverse().findIndex(prize => styleItem(prize.split(':')[1])?.rarity === 'legendary');
  // Counted from chests alone. Buying a look, with coins or money, never moves it.
  const guarantee = sinceLegendary < 0 ? CHEST_GUARANTEE : CHEST_NEXT_GUARANTEE;
  return {
    ready: Math.max(0, ready),
    /** Wins still to go for the next one. */
    winsLeft: CHEST_WINS * (1 - Math.min(0, ready)) - won % CHEST_WINS,
    won, days,
    opened: prizes.length,
    last: prizes.at(-1),
    guarantee,
    /** Chests to go until a legendary look is certain. Nothing when all are owned. */
    guaranteeIn: chestLooks(save, 'legendary').length
      ? Math.max(1, guarantee - (sinceLegendary < 0 ? prizes.length : sinceLegendary)) : undefined,
  };
}

/** The real chances for this player's next chest. The roll and the screen both read this. */
export function chestOdds(save: Pick<SaveData, 'chests' | 'styles'>): Record<ChestTier, number> {
  const odds: Record<ChestTier, number> = { ...CHEST_ODDS };
  const certain = chestStatus(save).guaranteeIn === 1;
  for (const tier of RARITIES) {
    if (certain) odds[tier] = tier === 'legendary' ? 100 : 0;
    else if (!chestLooks(save, tier).length) {
      odds.coins += odds[tier];
      odds[tier] = 0;
    }
  }
  if (certain) odds.coins = 0;
  return odds;
}

/** A number from 0 up to 1 that is always the same for the same words. */
function fixedRandom(words: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < words.length; i++) h = Math.imul(h ^ words.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 16), 0x27d4eb2f);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

export type ChestPrize = { look: StyleItem; coins?: undefined } | { look?: undefined; coins: number };

/** What a stored prize is. Nothing for a look this version doesn't know. */
export function readPrize(prize: string | undefined): ChestPrize | undefined {
  if (!prize) return;
  const look = styleItem(prize.split(':')[1]);
  return look ? { look } : coinsIn(prize) ? { coins: coinsIn(prize) } : undefined;
}

/**
 * Picks the prize and hands it over in one new save. The screen stores it
 * before anything moves, and the same chest always gives the same prize, so
 * closing the game can neither lose it nor try again.
 */
export function openChest(save: SaveData, now: () => string): SaveData {
  const { ready, opened } = chestStatus(save);
  if (!ready || opened >= MAX_PRIZES) return save;
  const chests = withSeed(cleanChests(save.chests));
  const id = chests.seed + ':' + (opened + 1);
  const odds = chestOdds(save);
  let roll = fixedRandom(id + ':tier') * 100;
  const tier = (Object.keys(CHEST_ODDS) as ChestTier[]).find(key => (roll -= odds[key]) < 0) ?? 'coins';
  const looks = tier === 'coins' ? [] : chestLooks(save, tier);
  const look: StyleId | undefined = looks[Math.floor(fixedRandom(id + ':look') * looks.length)]?.id;
  const next: SaveData = {
    ...save, coins: save.coins + (look ? 0 : CHEST_COINS), updatedAtIso: now(),
    chests: cleanChests({ ...chests, prizes: [...chests.prizes, (opened + 1) + ':' + (look ?? CHEST_COINS)] }),
  };
  return look ? grantStyles(next, [look], now) : next;
}
