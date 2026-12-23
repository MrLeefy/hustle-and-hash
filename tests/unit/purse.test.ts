import { describe, expect, it } from 'vitest';
import { mergeSaveData } from '../../src/cloud/mergeSave';
import { cleanPurse, deliverPurchases, keepPurchases, noteCoins } from '../../src/data';
import { createDefaultSaveData, createPersistenceApi, sanitizeSaveData } from '../../src/storage';
import type { SaveData } from '../../src/types';
import { createTapGuard } from '../../src/ui/helpers/calmTaps';

const at = (hour: number) => `2026-01-01T${String(hour).padStart(2, '0')}:00:00.000Z`;
const start: SaveData = { ...createDefaultSaveData(at(1)), coins: 500, totalStars: 0 };
const play = (save: SaveData, change: number, device: string, hour: number) =>
  noteCoins(save, { ...save, coins: save.coins + change, updatedAtIso: at(hour) }, device);

describe('coins on two devices', () => {
  it('adds up what both earned and spent offline, whichever saved last', () => {
    const phone = play(play(start, 300, 'dphone', 2), -200, 'dphone', 5);
    const tablet = play(start, 400, 'dtablet', 3);
    for (const [a, b] of [[phone, tablet], [tablet, phone]]) {
      const merged = mergeSaveData(a, b);
      expect(merged.coins).toBe(500 + 100 + 400);
      // Repeating the merge from either side must never pay twice.
      expect(mergeSaveData(merged, a).coins).toBe(1000);
      expect(mergeSaveData(b, merged).coins).toBe(1000);
    }
  });

  it('does not let a stale balance undo spending', () => {
    const spent = play(start, -450, 'dphone', 2);
    const stale = play(start, 10, 'dtablet', 9);
    expect(mergeSaveData(stale, spent).coins).toBe(60);
  });

  it('counts a coin pack once, by its receipt', () => {
    const bought = deliverPurchases(start, [{ id: 'coins_1000', token: 't1' }], () => at(2));
    const phone = noteCoins(start, bought, 'dphone');
    expect(phone.purse).toEqual({});
    expect(mergeSaveData(phone, play(start, 50, 'dtablet', 4)).coins).toBe(1550);
  });

  it('keeps the old rule for a save that never counted', () => {
    const { purse: _purse, ...old } = { ...start, coins: 90, updatedAtIso: at(8) };
    expect(mergeSaveData(old as SaveData, play(start, 300, 'dphone', 2)).coins).toBe(90);
  });

  it('ignores damaged totals', () => {
    expect(cleanPurse({ dok: [1, 2], bad: [1, 2], dneg: [-1, 0], dshort: [1], dtext: ['1', 0] })).toEqual({ dok: [1, 2] });
    expect(sanitizeSaveData({ ...start, purse: 'x' }).purse).toEqual({});
  });
});

describe('nothing is lost by accident', () => {
  it('keeps unspent bought coins through a reset', () => {
    const rich = deliverPurchases(start, [{ id: 'coins_1000', token: 't1' }], () => at(2));
    expect(keepPurchases(createDefaultSaveData(at(3)), rich, () => at(3)).coins).toBe(1000);
    expect(keepPurchases(createDefaultSaveData(at(3)), { ...rich, coins: 120 }, () => at(3)).coins).toBe(120);
    expect(keepPurchases(createDefaultSaveData(at(3)), start, () => at(3)).coins).toBe(0);
  });

  it('sets an unreadable save aside', () => {
    const disk = new Map([['k', '{"coins": 9']]);
    const storage = { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => { disk.set(k, v); }, removeItem: (k: string) => { disk.delete(k); } };
    createPersistenceApi({ storage, storageKey: 'k' }).loadSaveData();
    expect(disk.get('k_damaged')).toBe('{"coins": 9');
  });

  it('ignores a double tap on what was just bought, and nothing else', () => {
    let now = 0;
    const taps = createTapGuard(() => now);
    taps.bought('grill');
    now = 200;
    expect(taps.tooSoon('grill')).toBe(true);
    expect(taps.tooSoon('shoes')).toBe(false);
    now = 500;
    expect(taps.tooSoon('grill')).toBe(false);
  });
});
