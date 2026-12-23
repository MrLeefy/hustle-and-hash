import { afterEach, describe, expect, it, vi } from 'vitest';
import { PUT } from '../../api/save';
import { areSavesEquivalent, mergeSaveData } from '../../src/cloud/mergeSave';
import {
  addVideoChest, CHEST_COINS, CHEST_GUARANTEE, CHEST_LOOKS, CHEST_NEXT_GUARANTEE, CHEST_ODDS, CHEST_WINS, chestOdds, chestStatus, cleanChests, COLLECTION_STYLES,
  COIN_PACKS, countWin, deliverPurchases, grantStyles, keepPurchases, noteCoins, openChest, ownsStyle, PRODUCT_IDS, RARITIES, readPrize,
  STYLES, styleItem, videoCoins, readVideoReward, VIDEO_MAX_COINS, type ChestTier,
} from '../../src/data';
import { createDefaultSaveData, persistence, sanitizeSaveData } from '../../src/storage/persistence';
import type { SaveData, StyleId } from '../../src/types';

const at = (n: number) => () => `2026-12-${String(n).padStart(2, '0')}T00:00:00.000Z`;
const win = { won: true, mode: 'career', objectiveCompleted: true } as const;
const blank = createDefaultSaveData(at(1)());
const player = (wins: number, extra: Partial<SaveData> = {}, seed = 'ctest'): SaveData => ({
  ...blank, chests: { seed, wins: { dphone: wins }, days: [], prizes: [] }, ...extra,
});
const tierOf = (save: SaveData): ChestTier => readPrize(chestStatus(save).last)?.look?.rarity ?? 'coins';
const open = (save: SaveData, day = 2) => noteCoins(save, openChest(save, at(day)), 'dphone');

describe('Earning chests', () => {
  it('fills with won shifts only, and an Endless run that reaches its goal', () => {
    let save = createDefaultSaveData();
    for (let i = 0; i < CHEST_WINS - 1; i++) save = countWin(save, win, 'dphone');
    expect(countWin(save, { ...win, won: false }, 'dphone')).toBe(save);
    expect(countWin(save, { won: false, mode: 'endless', objectiveCompleted: false }, 'dphone')).toBe(save);
    expect(chestStatus(save)).toMatchObject({ ready: 0, winsLeft: 1 });
    expect(openChest(save, at(2))).toBe(save);
    save = countWin(save, { won: false, mode: 'endless', objectiveCompleted: true }, 'dphone');
    expect(chestStatus(save)).toMatchObject({ ready: 1, winsLeft: CHEST_WINS });
  });

  it('brings one more for a video, once a day', () => {
    const save = addVideoChest(player(0), '2026-12-09', at(2));
    expect(chestStatus(save).ready).toBe(1);
    expect(addVideoChest(save, '2026-12-09', at(3))).toBe(save);
    expect(chestStatus(addVideoChest(save, '2026-12-10', at(3))).ready).toBe(2);
  });

  it('can never be bought, with money or with coins', () => {
    const rich = { ...player(0), coins: 1e6 };
    const bought = deliverPurchases(rich, PRODUCT_IDS.map(id => ({ id, token: id })), at(2));
    expect(bought.coins).toBeGreaterThan(rich.coins + COIN_PACKS[0].coins);
    expect([chestStatus(bought).ready, chestStatus(bought).won]).toEqual([0, 0]);
    expect(bought.chests).toEqual(rich.chests);
    for (const id of PRODUCT_IDS) expect(id).not.toMatch(/chest|key|roll|luck/);
  });
});

describe('What is inside', () => {
  it('shares out exactly 100 percent, whatever the player owns', () => {
    const total = (save: SaveData) => Object.values(chestOdds(save)).reduce((a, b) => a + b);
    expect(chestOdds(player(5))).toEqual(CHEST_ODDS);
    let save = player(0);
    for (const item of CHEST_LOOKS) {
      expect(total(save)).toBe(100);
      save = grantStyles(save, [item.id], at(2));
    }
    expect(chestOdds(save)).toEqual({ common: 0, uncommon: 0, rare: 0, epic: 0, legendary: 0, coins: 100 });
  });

  it('gives each tier as often as the screen says', () => {
    const rolls = 40000, seen = { common: 0, uncommon: 0, rare: 0, epic: 0, legendary: 0, coins: 0 };
    const looks = new Map<string, number>();
    for (let i = 0; i < rolls; i++) {
      const save = openChest(player(5, {}, 'c' + i.toString(36)), at(2));
      seen[tierOf(save)]++;
      const id = save.styles?.owned[0];
      if (id) looks.set(id, (looks.get(id) ?? 0) + 1);
    }
    for (const [tier, percent] of Object.entries(CHEST_ODDS) as [ChestTier, number][]) {
      const p = percent / 100;
      // Four standard deviations. A true coin toss lands outside once in 16,000.
      expect(Math.abs(seen[tier] / rolls - p)).toBeLessThan(4 * Math.sqrt(p * (1 - p) / rolls));
      const items = CHEST_LOOKS.filter(item => item.rarity === tier);
      for (const item of items) {
        const each = p / items.length;
        expect(Math.abs((looks.get(item.id) ?? 0) / rolls - each)).toBeLessThan(4.5 * Math.sqrt(each / rolls));
      }
    }
  });

  it('gives each later chest its own fair chances too', () => {
    let coins = 0, chests = 0;
    for (let i = 0; i < 1500; i++) {
      let save = player(50, {}, 'cz' + i.toString(36));
      for (let n = 0; n < 10; n++) {
        const odds = chestOdds(save).coins;
        if (odds !== CHEST_ODDS.coins) break;
        save = openChest(save, at(2));
        chests++;
        if (tierOf(save) === 'coins') coins++;
      }
    }
    expect(Math.abs(coins / chests - .4)).toBeLessThan(4 * Math.sqrt(.24 / chests));
  });

  it('never repeats a look, never holds a monthly look or a showpiece, and pays coins at the end', () => {
    let save = player(5 * 400);
    while (chestStatus(save).ready) {
      const before = save;
      save = open(save);
      const prize = readPrize(chestStatus(save).last)!;
      if (prize.look) {
        expect(ownsStyle(before, prize.look.id)).toBe(false);
        expect(prize.look.monthOnly).toBeFalsy();
        expect(prize.look.costCoins ?? 0).toBeLessThan(24000);
        expect(save.coins).toBe(before.coins);
        expect(chestOdds(before)[prize.look.rarity]).toBeGreaterThan(0);
      } else expect(save.coins).toBe(before.coins + CHEST_COINS);
    }
    expect(new Set(save.styles?.owned)).toEqual(new Set(CHEST_LOOKS.map(item => item.id)));
    expect(COLLECTION_STYLES.every(item => ownsStyle(save, item.id))).toBe(true);
    // Only the event looks, the Headliner set and the big coin goals stay outside.
    for (const item of STYLES) if (!CHEST_LOOKS.includes(item)) expect(!!item.tipPct || item.monthOnly || item.costCoins! >= 24000).toBe(true);
  });

  it('keeps the promise: a legendary look by the 40th chest, every time', () => {
    let latest = 0, sum = 0;
    for (let i = 0; i < 500; i++) {
      let save = player(5 * CHEST_GUARANTEE, {}, 'cg' + i.toString(36)), n = 0;
      do {
        const left = chestStatus(save).guaranteeIn!;
        expect(left).toBe(CHEST_GUARANTEE - n);
        save = openChest(save, at(2));
        n++;
        if (left === 1) expect(tierOf(save)).toBe('legendary');
      } while (tierOf(save) !== 'legendary');
      // The next promise is shorter, and buying looks can't shorten either one.
      expect(chestStatus(save).guaranteeIn).toBe(CHEST_NEXT_GUARANTEE);
      latest = Math.max(latest, n);
      sum += n;
    }
    expect(latest).toBe(CHEST_GUARANTEE);
    // (1 − 0.99^40) / 0.01 = 33.1 chests on average.
    expect(sum / 500).toBeGreaterThan(31);
    expect(sum / 500).toBeLessThan(35);
  }, 20_000);

  it('lets nothing bought raise the chance of a better look', () => {
    for (const start of [player(5), player(5 * 30)]) {
      let save = start;
      const before = chestOdds(save), promise = chestStatus(save).guaranteeIn;
      for (const item of CHEST_LOOKS.filter(l => l.id !== 'wings_fairy')) {
        save = grantStyles(save, [item.id], at(2));
        for (const tier of RARITIES) expect(chestOdds(save)[tier]).toBeLessThanOrEqual(before[tier]);
        expect(chestStatus(save).guaranteeIn).toBe(promise);
      }
    }
  });

  it('changes nothing about a shift, and holds nothing but looks and coins', () => {
    for (const item of CHEST_LOOKS) expect(RARITIES).toContain(item.rarity);
    let save = player(100);
    const { styles: _s, chests: _c, coins: _n, updatedAtIso: _u, ...rest } = save;
    while (chestStatus(save).ready) save = openChest(save, at(2));
    const { styles: _s2, chests: _c2, coins: _n2, updatedAtIso: _u2, ...after } = save;
    expect(after).toEqual(rest);
  });
});

describe('Keeping a prize safe', () => {
  it('gives the same prize again if the save never landed, so nothing can be re-rolled', () => {
    const save = player(5);
    expect(openChest(save, at(2))).toEqual(openChest(sanitizeSaveData(JSON.parse(JSON.stringify(save))), at(2)));
  });

  it('is stored and read back whole, loads older saves, and throws out nonsense', () => {
    const save = open(open(player(12)));
    expect(sanitizeSaveData(JSON.parse(JSON.stringify(save)))).toEqual(sanitizeSaveData(save));
    expect(sanitizeSaveData(JSON.parse(JSON.stringify(save))).chests).toEqual(save.chests);
    const { chests: _, ...old } = player(3);
    expect(sanitizeSaveData(old).chests).toEqual({ seed: '', wins: {}, days: [], prizes: [] });
    expect(cleanChests({ seed: 'nope!', wins: { dphone: -4, x: 2, dok: 3 }, days: ['soon', '2026-01-02'], prizes: ['1:hair_cocoa', '1:hair_cocoa', '0:300', '2:gem', 7] }))
      .toEqual({ seed: '', wins: { dok: 3 }, days: ['2026-01-02'], prizes: ['1:hair_cocoa'] });
    // A look from a newer game still counts as an opened chest.
    expect(chestStatus(player(5, { chests: { seed: 'ca', wins: { dphone: 5 }, days: [], prizes: ['1:hair_unheardof'] } })).ready).toBe(0);
    for (const prize of ['1:constructor', '1:__proto__', '1:9999']) expect(cleanChests({ prizes: [prize] }).prizes).toEqual([]);
  });

  it('keeps a legendary look through a fresh start and begins the meter again', () => {
    let save = player(5 * 40);
    while (chestStatus(save).ready) save = openChest(save, at(2));
    const legends = save.styles!.owned.filter(id => styleItem(id)!.rarity === 'legendary');
    expect(legends.length).toBeGreaterThan(0);
    const fresh = keepPurchases(createDefaultSaveData(), save, at(5));
    expect(fresh.styles?.owned).toEqual(legends);
    expect(chestStatus(fresh)).toMatchObject({ ready: 0, opened: 0 });
  });

  it('keeps a real shift, its coins and its win together', () => {
    const before = createDefaultSaveData(at(1)());
    const after = countWin(persistence.recordShiftResult(before, {
      levelId: 'hustle_hash_1', mode: 'career', won: true, starsEarned: 1, score: 900, totalCoinsEarned: 45, objectiveCompleted: true,
    } as never), win, 'dphone');
    expect([after.coins, after.chests?.wins]).toEqual([45, { dphone: 1 }]);
  });
});

const db = vi.hoisted(() => ({ profile: null as SaveData | null }));
vi.mock('@clerk/backend', () => ({ verifyToken: async () => ({ sub: 'test-player' }) }));
vi.mock('@neondatabase/serverless', () => ({
  neon: () => async (query: TemplateStringsArray, ...values: string[]) => {
    if (query[0].includes('SELECT')) return db.profile ? [{ save_json: db.profile }] : [];
    if (query[0].includes('INSERT')) db.profile = JSON.parse(values[1]);
    return [];
  },
}));
afterEach(() => { vi.unstubAllEnvs(); db.profile = null; });
async function upload(save: SaveData) {
  vi.stubEnv('CLERK_SECRET_KEY', 'test');
  vi.stubEnv('DATABASE_URL', 'test');
  const response = await PUT(new Request('https://example.invalid/api/save', {
    method: 'PUT', headers: { Authorization: 'Bearer test' }, body: JSON.stringify({ save }),
  }));
  expect(response.status).toBe(200);
  return sanitizeSaveData((await response.json()).save);
}

describe('Two devices', () => {
  /** Merges in the game and on the server, in both orders, and expects one answer. */
  async function meet(a: SaveData, b: SaveData) {
    const merged = mergeSaveData(a, b);
    expect(areSavesEquivalent(merged, mergeSaveData(b, a))).toBe(true);
    for (const [first, second] of [[a, b], [b, a]]) {
      db.profile = null;
      await upload(first);
      expect(areSavesEquivalent(await upload(second), merged)).toBe(true);
      // Sending the same thing again must change nothing.
      expect(areSavesEquivalent(await upload(first), merged)).toBe(true);
    }
    expect(areSavesEquivalent(mergeSaveData(merged, a), merged)).toBe(true);
    return merged;
  }
  const seedFor = (tier: ChestTier) => {
    for (let i = 0; ; i++) if (tierOf(openChest(player(5, {}, 'cs' + i), at(2))) === tier) return 'cs' + i;
  };

  it('pays one chest once when both opened it, for a look and for coins', async () => {
    for (const tier of ['rare', 'coins'] as const) {
      const start = player(5, { coins: 50 }, seedFor(tier));
      const phone = open(start, 2);
      const tablet = noteCoins(start, openChest(start, at(3)), 'dtablet');
      const merged = await meet(phone, tablet);
      expect(merged.coins).toBe(tier === 'coins' ? 50 + CHEST_COINS : 50);
      expect(merged.chests?.prizes).toHaveLength(1);
      expect(merged.styles?.owned).toHaveLength(tier === 'coins' ? 0 : 1);
      expect(chestStatus(merged)).toMatchObject({ ready: 0, winsLeft: CHEST_WINS });
    }
  });

  it('counts an extra prize against the next chest when the wardrobes were different', async () => {
    const start = player(5, {}, seedFor('uncommon'));
    const look = openChest(start, at(2)).styles!.owned[0];
    const phone = open(start, 2);
    const tablet = openChest(grantStyles(start, [look as StyleId], at(2)), at(3));
    const merged = await meet(phone, tablet);
    expect(merged.chests?.prizes).toHaveLength(2);
    expect(merged.styles?.owned).toHaveLength(2);
    expect(chestStatus(merged)).toMatchObject({ ready: 0, winsLeft: 2 * CHEST_WINS });
  });

  it('adds up wins from both, one video chest a day between them, and coins only the other one won', async () => {
    const start = player(3, { coins: 10 }, seedFor('coins'));
    const phone = open(countWin(countWin(start, win, 'dphone'), win, 'dphone'), 2);
    const tablet = addVideoChest(countWin({ ...start, updatedAtIso: at(4)() }, win, 'dtablet'), '2026-12-04', at(4));
    const merged = await meet(phone, addVideoChest(tablet, '2026-12-04', at(5)));
    expect(merged.coins).toBe(10 + CHEST_COINS);
    expect(chestStatus(merged)).toMatchObject({ won: 6, opened: 1, ready: 1 });
    const same = await meet(addVideoChest(phone, '2026-12-04', at(6)), tablet);
    expect(chestStatus(same).ready).toBe(1);
  });

  it('keeps chests through an older game that never heard of them, and through a new phone', async () => {
    const opened = open(player(7, { coins: 20 }, seedFor('coins')), 2);
    const { chests: _, ...old } = { ...opened, coins: 5, updatedAtIso: at(9)() };
    db.profile = null;
    await upload(opened);
    const after = await upload(old as SaveData);
    expect(after.chests).toEqual(opened.chests);
    // The older game's balance already held those coins.
    expect(after.coins).toBe(5);
    expect(mergeSaveData(createDefaultSaveData(), opened).chests).toEqual(opened.chests);
  });

  it('adds video coins earned on one phone to the other, once', async () => {
    const start = player(0, { coins: 100 });
    const phone = noteCoins(start, { ...start, coins: 100 + videoCoins(5000), updatedAtIso: at(2)() }, 'dphone');
    const tablet = noteCoins(start, { ...start, coins: 130, updatedAtIso: at(3)() }, 'dtablet');
    expect((await meet(phone, tablet)).coins).toBe(100 + VIDEO_MAX_COINS + 30);
  });

  it('fits years of play in one upload', async () => {
    const days = Array.from({ length: 3000 }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10));
    const prizes = Array.from({ length: 5000 }, (_, i) => i + 1 + ':' + (i < 40 ? CHEST_LOOKS[i % CHEST_LOOKS.length].id : 300));
    const save = player(20000, { chests: { seed: 'cbig', wins: { dphone: 20000 }, days, prizes } });
    expect((await upload(save)).chests).toEqual(save.chests);
  });
});

it('reads back only rewards a video button can offer', () => {
  expect([readVideoReward('coins:50'), readVideoReward('boost'), readVideoReward('chest:2026-12-09')])
    .toEqual([{ coins: 50 }, { boost: true }, { chestDay: '2026-12-09' }]);
  for (const bad of ['coins:301', 'coins:-5', 'coins:1.5', 'coins:', 'chest:today', 'gems:4', '']) expect(readVideoReward(bad)).toBeUndefined();
});
