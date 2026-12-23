import { afterEach, describe, expect, it, vi } from 'vitest';
import { PUT } from '../../api/save';
import { areSavesEquivalent, hasPlayerProgress, mergeSaveData } from '../../src/cloud/mergeSave';
import {
  buyStyle, CHEST_LOOKS, COLLECTION_STYLES, DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES, deliverPurchases, grantStyles, isConsumable, keepPurchases,
  LEGENDARY_BUNDLE, LEGENDARY_STYLES, ownsSet, PRODUCT_IDS, SET_STYLES, shiftOutfit, shiftPayout, tipLooks, tipOffers, tipPct, TIPS_2X, VIP_OUTFIT, VIP_PACK, wearStyle,
} from '../../src/data';
import { createInitialState, dispatchAction, stepSimulation } from '../../src/engine';
import { createDefaultSaveData, persistence, sanitizeSaveData } from '../../src/storage/persistence';
import { beginShift, loadShift } from '../../src/storage/shiftCheckpoint';
import type { SaveData, StyleId } from '../../src/types';

const at = (n: number) => () => `2026-12-${String(n).padStart(2, '0')}T00:00:00.000Z`;
const start = (extra: Partial<SaveData> = {}): SaveData => ({ ...createDefaultSaveData(at(1)()), ...extra });
const buy = (save: SaveData, id: string, day = 2) => deliverPurchases(save, [{ id, token: 't-' + id }], at(day));
const SET = SET_STYLES.map(item => item.id);
const reload = (save: SaveData) => sanitizeSaveData(JSON.parse(JSON.stringify(save)));

describe('What a shift pays', () => {
  it('adds each bonus to the normal coins, and never one bonus to another', () => {
    const pay = shiftPayout(180, true, SET);
    expect(pay.lines.map(line => line.coins)).toEqual([180, 18, 9, 9, 9]);
    expect(pay.total).toBe(405);
    expect(shiftPayout(180, false, SET).total).toBe(225);
    expect(shiftPayout(180, true, []).total).toBe(360);
    expect(shiftPayout(180, false, [])).toEqual({ base: 180, lines: [], total: 180, double: false });
  });

  it('always adds up exactly, rounds each line up, and pays nothing on nothing', () => {
    for (let base = 0; base <= 2200; base++) {
      const { lines, total } = shiftPayout(base, base % 2 === 0, SET);
      expect(lines.reduce((sum, line) => sum + line.coins, base)).toBe(total);
      for (const { look, coins } of lines) {
        expect(Number.isInteger(coins)).toBe(true);
        if (look) expect(coins - base * look.tipPct! / 100).toBeLessThan(1);
        if (look) expect(coins * 100).toBeGreaterThanOrEqual(base * look.tipPct!);
      }
    }
    expect(shiftPayout(0, true, SET)).toMatchObject({ lines: [], total: 0 });
  });

  it('counts only pieces that are worn, owned and real', () => {
    const set = buy(start(), VIP_PACK);
    expect(tipLooks(set)).toEqual(SET);
    expect(tipPct(tipLooks(set))).toBe(25);
    expect(tipLooks(wearStyle(set, 'gown', undefined, at(3)))).toEqual(SET.slice(1));
    const forged = start({ styles: { owned: [], worn: { gown: 'gown_headliner' } } });
    expect(tipLooks(forged)).toEqual([]);
    expect(shiftPayout(100, false, ['gown_gold', 'gown_headliner', 'gown_headliner', 'nope'] as StyleId[]).total).toBe(110);
  });
});

describe('The score never hears about it', () => {
  function playOut(save: SaveData) {
    let state = createInitialState({
      levelId: 'hustle_hash_2', seed: 77, upgrades: { ...DEFAULT_VENUE_UPGRADES }, decor: { ...DEFAULT_VENUE_DECOR.hustle_hash }, activeBoosts: [],
      equippedHat: save.equippedHat, pairedHat: save.pairedHat, wardrobe: save.wardrobe, styles: save.styles, unlockedVenues: save.unlockedVenues,
    });
    state = dispatchAction(state, { type: 'START_SHIFT' });
    for (let i = 0; i < 40000 && !state.result; i++) {
      const line = state.waitingQueueIds[0], table = state.tables.find(t => !t.occupiedByPartyId);
      if (i % 20 === 0 && line && table) state = dispatchAction(state, { type: 'SEAT_PARTY', partyId: line, tableId: table.id });
      if (i % 25 === 0) state = dispatchAction(state, { type: 'TAP_TABLE', tableId: state.tables[i / 25 % state.tables.length].id });
      if (i % 45 === 0) state = dispatchAction(state, { type: 'TAP_ORDER_WHEEL' });
      if (i % 60 === 0) state = dispatchAction(state, { type: 'TAP_PASS_SLOT', slotIndex: i / 60 % state.kitchen.passSlots.length });
      state = stepSimulation(state, 1 / 30);
    }
    return state;
  }

  it('gives the same score, stars, goals and difficulty with every purchase and with none', () => {
    const plain = start();
    const all = PRODUCT_IDS.filter(id => !isConsumable(id)).reduce((save, id) => buy(save, id), plain);
    expect([all.tips2x, ownsSet(all)]).toEqual([true, true]);
    const [a, b] = [playOut(plain), playOut(all)];
    expect(a.result).toBeTruthy();
    expect(a.result!.score).toBeGreaterThan(0);
    expect(b.result).toEqual(a.result);
    for (const key of ['starThresholds', 'objective', 'totalPlannedParties', 'elapsedSec', 'rngState', 'walkouts', 'breakdown'] as const) {
      expect(b[key]).toEqual(a[key]);
    }
    const { style: _, ...perks } = shiftOutfit(all);
    expect(perks).toEqual(shiftOutfit(plain));
    // Stars and progress saved from the bigger payout are the same too.
    const won = { ...a.result!, won: true, starsEarned: 2 as const };
    const small = persistence.recordShiftResult(plain, won);
    const big = persistence.recordShiftResult(plain, { ...won, totalCoinsEarned: shiftPayout(won.totalCoinsEarned, true, SET).total });
    expect({ ...big, coins: 0, updatedAtIso: '' }).toEqual({ ...small, coins: 0, updatedAtIso: '' });
  });
});

describe('Buying it', () => {
  it('never offers 2x or the outfit twice', () => {
    expect(tipOffers(start())).toEqual([VIP_PACK, TIPS_2X]);
    expect(tipOffers(buy(start(), TIPS_2X))).toEqual([VIP_OUTFIT]);
    expect(tipOffers(buy(start(), VIP_PACK))).toEqual([]);
    expect(tipOffers(buy(buy(start(), TIPS_2X), VIP_OUTFIT))).toEqual([]);
    expect(tipOffers(grantStyles(start(), SET, at(2)))).toEqual([TIPS_2X]);
  });

  it('is kept, gives no coins, goes straight on, and is the same after Google lists it again', () => {
    for (const id of [TIPS_2X, VIP_PACK, VIP_OUTFIT]) {
      expect(PRODUCT_IDS).toContain(id);
      expect(isConsumable(id)).toBe(false);
      const save = buy(start({ coins: 7 }), id);
      expect(save.coins).toBe(7);
      expect(!!save.tips2x).toBe(id !== VIP_OUTFIT);
      expect(Object.values(save.styles!.worn)).toHaveLength(id === TIPS_2X ? 0 : 4);
      expect(buy(save, id, 3)).toBe(save);
      expect(reload(save)).toEqual(sanitizeSaveData(save));
      expect(reload(save).tips2x).toBe(save.tips2x);
      expect(hasPlayerProgress(save)).toBe(true);
    }
    // Taking a piece off stays that way on the next launch.
    const bare = wearStyle(buy(start(), VIP_PACK), 'wings', undefined, at(3));
    expect(buy(bare, VIP_PACK, 4)).toBe(bare);
  });

  it('is sold no other way', () => {
    for (const id of SET) {
      expect(COLLECTION_STYLES.map(item => item.id)).not.toContain(id);
      expect(CHEST_LOOKS.map(item => item.id)).not.toContain(id);
      expect(LEGENDARY_STYLES.map(item => item.id)).not.toContain(id);
      expect(PRODUCT_IDS).not.toContain(id);
      const rich = start({ coins: 1e6 });
      expect(buyStyle(rich, id, at(2))).toBe(rich);
    }
    expect(ownsSet(buy(start(), LEGENDARY_BUNDLE))).toBe(false);
  });

  it('survives starting over and loads older saves without it', () => {
    const fresh = keepPurchases(createDefaultSaveData(), buy(start({ coins: 900 }), VIP_PACK), at(5));
    expect([fresh.tips2x, ownsSet(fresh), fresh.coins]).toEqual([true, true, 0]);
    expect(keepPurchases(createDefaultSaveData(), start(), at(5)).tips2x).toBeUndefined();
    expect(reload(start()).tips2x).toBeUndefined();
    for (const fake of [1, 'true', {}, null]) expect(sanitizeSaveData({ ...start(), tips2x: fake }).tips2x).toBeUndefined();
  });
});

describe('The shift remembers what was worn', () => {
  function shelf() {
    const data = new Map<string, string>();
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } };
  }
  const state = () => dispatchAction(createInitialState({ levelId: 'hustle_hash_1', seed: 5, upgrades: { ...DEFAULT_VENUE_UPGRADES },
    decor: { ...DEFAULT_VENUE_DECOR.hustle_hash }, activeBoosts: [], equippedHat: 'none' }), { type: 'START_SHIFT' });

  it('through a closed game, and twice over', () => {
    const store = shelf();
    beginShift({ state: state(), tipLooks: ['gown_headliner', 'hair_headliner'] }, store);
    const back = loadShift(store)!;
    expect(back.tipLooks).toEqual(['gown_headliner', 'hair_headliner']);
    beginShift(back, store).write(back.state);
    expect(loadShift(store)!.tipLooks).toEqual(['gown_headliner', 'hair_headliner']);
  });

  it('and loads shifts saved before this, or tampered with', () => {
    const store = shelf();
    for (const [raw, expected] of [[undefined, []], ['all', []], [['gown_headliner', 'gown_headliner', 'crown'], ['gown_headliner']]] as const) {
      beginShift({ state: state(), tipLooks: raw as never }, store);
      expect(loadShift(store)!.tipLooks).toEqual(expected);
      store.removeItem('hustle_hash_shift_v1');
    }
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
async function upload(save: unknown) {
  vi.stubEnv('CLERK_SECRET_KEY', 'test');
  vi.stubEnv('DATABASE_URL', 'test');
  const response = await PUT(new Request('https://example.invalid/api/save', {
    method: 'PUT', headers: { Authorization: 'Bearer test' }, body: JSON.stringify({ save }),
  }));
  expect(response.status).toBe(200);
  return sanitizeSaveData((await response.json()).save);
}

describe('Two devices', () => {
  it('keeps a purchase from either one, in the game and on the server, whichever is newer', async () => {
    const plain = start({ coins: 30, updatedAtIso: at(9)() });
    for (const id of [TIPS_2X, VIP_PACK, VIP_OUTFIT]) {
      const owner = buy(start({ coins: 5 }), id);
      const merged = mergeSaveData(owner, plain);
      expect([!!merged.tips2x, ownsSet(merged)]).toEqual([id !== VIP_OUTFIT, id !== TIPS_2X]);
      expect(areSavesEquivalent(merged, mergeSaveData(plain, owner))).toBe(true);
      expect(areSavesEquivalent(owner, { ...owner, tips2x: !owner.tips2x || undefined })).toBe(false);
      for (const pair of [[owner, plain], [plain, owner]]) {
        db.profile = null;
        await upload(pair[0]);
        expect(areSavesEquivalent(await upload(pair[1]), merged)).toBe(true);
      }
    }
    db.profile = null;
    expect((await upload({ ...plain, tips2x: 'yes' })).tips2x).toBeUndefined();
  });
});
