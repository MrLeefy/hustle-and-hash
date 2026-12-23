import { describe, expect, it } from 'vitest';
import { mergeSaveData, areSavesEquivalent } from '../../src/cloud/mergeSave';
import { buyStyle, COLLECTION_STYLES, grantStyles, LEGENDARY_STYLES, RARITIES, STYLES, wearStyle } from '../../src/data/styles';
import {
  cleanReceipts, COIN_PACKS, collectionSaving, deliverPurchases, hasStarterPack, keepPurchases, LEGENDARY_BUNDLE, offersStarterPack,
  PRODUCT_IDS, RECEIPT_COINS, receiptKey, STARTER_PACK,
} from '../../src/data/products';
import { TIP_PRODUCTS } from '../../src/data/tips';
import { MONTHLY_LOOKS, monthlyLook, onlyInMonth, onSaleNow } from '../../src/data/monthly';
import { ENDLESS_FULL_COINS, ENDLESS_MAX_COINS, endlessCoins, VIDEO_MAX_COINS, videoCoins } from '../../src/data/payouts';
import { collectDaily, DAILY_GIFTS, dailyGift, localDay } from '../../src/data/daily';
import { shiftOutfit } from '../../src/data/wardrobe';
import { createDefaultSaveData, sanitizeSaveData } from '../../src/storage/persistence';
import { computeBoostsCost, pruneAffordableBoosts, toggleBoostSelection } from '../../src/ui/helpers/shiftFlow';
import type { SaveData } from '../../src/types';

const at = (n: number) => () => `2026-12-${String(n).padStart(2, '0')}T00:00:00.000Z`;
const save = (coins: number, day = 1): SaveData => ({ ...createDefaultSaveData(), coins, receipts: {}, updatedAtIso: at(day)() });

describe('Looks and their tiers', () => {
  it('has every tier, sells only legendary for money and gives each look one clear price', () => {
    expect(new Set(STYLES.map(item => item.rarity))).toEqual(new Set(RARITIES));
    for (const item of STYLES) expect(!!item.costCoins).toBe(item.rarity !== 'legendary');
    expect(new Set(STYLES.map(item => item.id)).size).toBe(STYLES.length);
    expect(PRODUCT_IDS).toHaveLength(LEGENDARY_STYLES.length + COIN_PACKS.length + 2 + TIP_PRODUCTS.length);
    // Play product IDs: lowercase letters, digits, underscores and full stops.
    for (const id of PRODUCT_IDS) expect(id).toMatch(/^[a-z0-9][a-z0-9_.]*$/);
  });

  it('buys once with enough coins, and never sells a legendary for coins', () => {
    const common = STYLES.find(item => item.rarity === 'common')!;
    const bought = buyStyle(save(common.costCoins!), common.id, at(2));
    expect(bought.coins).toBe(0);
    expect(bought.styles?.worn[common.slot]).toBe(common.id);
    expect(buyStyle(bought, common.id, at(3))).toBe(bought);
    const poor = save(common.costCoins! - 1);
    expect(buyStyle(poor, common.id, at(2))).toBe(poor);
    const rich = save(1e6);
    for (const item of LEGENDARY_STYLES) expect(buyStyle(rich, item.id, at(2))).toBe(rich);
  });

  it('wears only what is owned, in its own slot, and survives being stored', () => {
    const start = save(0);
    expect(wearStyle(start, 'wings', 'wings_fairy', at(2))).toBe(start);
    const owned = grantStyles(start, ['wings_fairy'], at(2));
    expect(wearStyle(owned, 'hair', 'wings_fairy', at(3))).toBe(owned);
    const worn = wearStyle(owned, 'wings', 'wings_fairy', at(3));
    const stored = sanitizeSaveData(JSON.parse(JSON.stringify(worn)));
    expect(stored.styles).toEqual(worn.styles);
    expect(wearStyle(worn, 'wings', undefined, at(4)).styles?.worn.wings).toBeUndefined();
    const forged = sanitizeSaveData({ ...start, styles: { owned: ['nope', 'hair_cocoa'], worn: { hair: 'hair_galaxy' } } });
    expect(forged.styles).toEqual({ owned: ['hair_cocoa'], worn: {} });
  });

  it('changes how Dizzy looks and nothing about how a shift plays', () => {
    const plain = save(0);
    const dressed = wearStyle(grantStyles(plain, ['wings_phoenix'], at(2)), 'wings', 'wings_phoenix', at(3));
    const { style, ...rest } = shiftOutfit(dressed);
    expect(style).toEqual({ wings: 'wings_phoenix' });
    expect(rest).toEqual(shiftOutfit(plain));
  });
});

describe('Purchases', () => {
  const coins = { id: 'coins_3500', token: 'play-token-a' };

  it('delivers each payment exactly once, even if Google keeps listing it', () => {
    const once = deliverPurchases(save(10), [coins, coins], at(2));
    expect(once.coins).toBe(3510);
    expect(deliverPurchases(once, [coins], at(3))).toBe(once);
    expect(deliverPurchases(once, [{ ...coins, token: 'play-token-b' }], at(3)).coins).toBe(7010);
    const reopened = sanitizeSaveData(JSON.parse(JSON.stringify(once)));
    expect(deliverPurchases(reopened, [coins], at(3))).toBe(reopened);
    expect(JSON.stringify(once)).not.toContain('play-token');
  });

  it('gives the whole collection or one look, and ignores products it does not know', () => {
    const all = deliverPurchases(save(0), [{ id: LEGENDARY_BUNDLE, token: 'x' }], at(2));
    expect(all.styles?.owned).toEqual(COLLECTION_STYLES.map(item => item.id));
    expect(COLLECTION_STYLES).toHaveLength(8);
    expect(deliverPurchases(save(0), [{ id: 'gown_gold', token: 'x' }], at(2)).styles?.owned).toEqual(['gown_gold']);
    const start = save(0);
    expect(deliverPurchases(start, [{ id: 'hair_cocoa', token: 'x' }, { id: 'unknown', token: 'y' }], at(2))).toBe(start);
  });

  it('keeps coins bought on either phone when their careers meet, whichever is newer', () => {
    const base = save(100);
    const phone = deliverPurchases(base, [coins], at(2));
    const tablet = deliverPurchases({ ...base, coins: 60 }, [{ id: 'coins_1000', token: 'tablet' }], at(5));
    for (const merged of [mergeSaveData(phone, tablet), mergeSaveData(tablet, phone)]) {
      expect(merged.coins).toBe(60 + 1000 + 3500);
      expect(Object.keys(merged.receipts!)).toHaveLength(2);
      // Merging again on the next sync must not pay out a second time.
      expect(mergeSaveData(merged, phone).coins).toBe(merged.coins);
      expect(mergeSaveData(tablet, merged).coins).toBe(merged.coins);
    }
    const older = mergeSaveData(phone, { ...base, coins: 40, updatedAtIso: at(9)() });
    expect(older.coins).toBe(3540);
  });

  it('treats a new receipt or look as a change worth uploading', () => {
    const start = save(5);
    expect(areSavesEquivalent(start, { ...start, receipts: { [receiptKey('z')]: 1000 } })).toBe(false);
    expect(areSavesEquivalent(start, grantStyles(start, ['gown_gold'], at(1)))).toBe(false);
  });

  it('keeps what was paid for when a player starts over', () => {
    const played = deliverPurchases(buyStyle(save(500), 'hair_cocoa', at(2)), [coins, { id: 'wings_fairy', token: 'w' }], at(3));
    const fresh = keepPurchases(createDefaultSaveData(), played, at(4));
    expect(fresh.styles).toEqual({ owned: ['wings_fairy'], worn: {} });
    expect(deliverPurchases(fresh, [coins], at(5)).coins).toBe(fresh.coins);
  });

  it('delivers the starter pack once, keeps it through a restart and a merge, and offers it only while it is new', () => {
    const start = save(10);
    const pack = { id: STARTER_PACK.id, token: 'starter' };
    expect(offersStarterPack(start)).toBe(true);
    const bought = deliverPurchases(start, [pack], at(2));
    expect(bought.coins).toBe(10 + STARTER_PACK.coins);
    expect(bought.styles?.owned).toEqual([STARTER_PACK.look]);
    // Google lists a kept product forever, so every launch delivers it again.
    expect(deliverPurchases(bought, [pack], at(3))).toBe(bought);
    expect(offersStarterPack(bought)).toBe(false);
    expect(offersStarterPack(grantStyles(start, [STARTER_PACK.look], at(2)))).toBe(false);
    const spent = { ...bought, coins: 300, updatedAtIso: at(4)() };
    const fresh = keepPurchases(createDefaultSaveData(), spent, at(5));
    expect([fresh.coins, fresh.styles?.owned, hasStarterPack(fresh)]).toEqual([300, [STARTER_PACK.look], true]);
    expect(deliverPurchases(fresh, [pack], at(6))).toBe(fresh);
    const other = { ...save(50, 7), receipts: { [receiptKey('z')]: 1000 } };
    for (const merged of [mergeSaveData(bought, other), mergeSaveData(other, bought)]) {
      expect(merged.coins).toBe(50 + STARTER_PACK.coins);
      expect(merged.styles?.owned).toEqual([STARTER_PACK.look]);
      expect(deliverPurchases(merged, [pack], at(8))).toBe(merged);
    }
  });

  it('accepts every amount ever sold, including the old large pack, and nothing else', () => {
    for (const pack of [...COIN_PACKS, STARTER_PACK]) expect(RECEIPT_COINS).toContain(pack.coins);
    expect(cleanReceipts({ ra: 8000, rb: 10000, rc: 1200, rd: 9999 })).toEqual({ ra: 8000, rb: 10000, rc: 1200 });
    const old = { ...save(5), receipts: { ra: 8000 } };
    expect(mergeSaveData(old, { ...save(7, 9), receipts: { rb: 1000 } }).coins).toBe(7 + 8000);
  });

  it('claims a saving only when the prices prove one for this player', () => {
    const usd = (dollars: number) => ({ micros: dollars * 1e6, currency: 'USD' });
    const amounts = { ...Object.fromEntries(COLLECTION_STYLES.map(item => [item.id, usd(3)])), [LEGENDARY_BUNDLE]: usd(15) };
    expect(collectionSaving(save(0), amounts)).toBe(37);
    const most = grantStyles(save(0), COLLECTION_STYLES.slice(0, 4).map(item => item.id), at(2));
    expect(collectionSaving(most, amounts)).toBe(0);
    expect(collectionSaving(save(0), { ...amounts, gown_gold: { micros: 3e6, currency: 'EUR' } })).toBe(0);
    const { gown_gold: _, ...gap } = amounts as Record<string, ReturnType<typeof usd>>;
    expect(collectionSaving(save(0), gap)).toBe(0);
    expect(collectionSaving(save(0), {})).toBe(0);
  });

  it('gives different tokens different short keys', () => {
    const keys = new Set(Array.from({ length: 20000 }, (_, i) => receiptKey('token.' + i)));
    expect(keys.size).toBe(20000);
    for (const key of keys) expect(key).toMatch(/^r[a-z0-9]{1,12}$/);
  });
});

describe('Monthly looks', () => {
  it('features one legendary look every month and repeats the same year', () => {
    expect(MONTHLY_LOOKS).toHaveLength(12);
    expect(new Set(MONTHLY_LOOKS).size).toBe(12);
    for (let month = 0; month < 12; month++) {
      const { item } = monthlyLook(new Date(2027, month, 15));
      expect(item.rarity).toBe('legendary');
      expect(monthlyLook(new Date(2031, month, 1)).item).toBe(item);
      expect(PRODUCT_IDS).toContain(item.id);
    }
    const seasonal = LEGENDARY_STYLES.filter(item => item.monthOnly);
    expect(seasonal.length).toBeGreaterThanOrEqual(3);
    for (const { id } of seasonal) expect(MONTHLY_LOOKS).toContain(id);
  });

  it('sells a monthly look only in its month, and the others all year', () => {
    expect(onlyInMonth('wings_frost')).toBe('December');
    expect(onSaleNow('wings_frost', new Date(2026, 11, 31))).toBe(true);
    expect(onSaleNow('wings_frost', new Date(2027, 0, 1))).toBe(false);
    expect(onlyInMonth('gown_gold')).toBeUndefined();
    expect(onSaleNow('gown_gold', new Date(2027, 0, 1))).toBe(true);
    // A payment that clears after the month ends still arrives.
    expect(deliverPurchases(save(0), [{ id: 'wings_frost', token: 'late' }], at(2)).styles?.owned).toEqual(['wings_frost']);
  });
});

describe('Payouts', () => {
  it('pays Endless in full, then half, then stops, and caps what a video adds', () => {
    expect(endlessCoins(ENDLESS_FULL_COINS)).toBe(ENDLESS_FULL_COINS);
    expect(endlessCoins(ENDLESS_FULL_COINS + 101)).toBe(ENDLESS_FULL_COINS + 50);
    expect(endlessCoins(1e6)).toBe(ENDLESS_MAX_COINS);
    expect([videoCoins(80), videoCoins(5000)]).toEqual([80, VIDEO_MAX_COINS]);
  });
});

describe('Daily gift and free boost', () => {
  it('gives one gift a day, carries on after a missed day and starts over after seven', () => {
    let now = save(0);
    const days = ['2026-12-01', '2026-12-02', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14'];
    for (const [i, day] of days.entries()) {
      const before = now.coins;
      expect(dailyGift(now, day)).toEqual({ ready: true, step: i % 7, coins: DAILY_GIFTS[i % 7] });
      now = collectDaily(now, day, at(1));
      expect(now.coins - before).toBe(DAILY_GIFTS[i % 7]);
      expect(collectDaily(now, day, at(1))).toBe(now);
      expect(dailyGift(now, day)).toMatchObject({ ready: false, step: i % 7 });
    }
    expect(sanitizeSaveData(JSON.parse(JSON.stringify(now))).daily).toEqual({ day: '2026-12-14', count: 8 });
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });

  it('covers the priciest boost only, and drops extras the player cannot pay for', () => {
    const boosts = ['order_slingshot', 'fast_waitress'] as const;
    const full = computeBoostsCost(boosts), free = computeBoostsCost(boosts, true);
    expect(full - free).toBe(computeBoostsCost(['order_slingshot']));
    expect(computeBoostsCost(['fast_waitress'], true)).toBe(0);
    expect(computeBoostsCost([], true)).toBe(0);
    expect(toggleBoostSelection([], 'order_slingshot', 0, true).next).toEqual(['order_slingshot']);
    expect(toggleBoostSelection([], 'order_slingshot', 0, false).next).toEqual([]);
    expect(pruneAffordableBoosts(['order_slingshot'], 0, false)).toEqual([]);
    expect(pruneAffordableBoosts(['order_slingshot'], 0, true)).toEqual(['order_slingshot']);
  });
});
