import { describe, expect, it } from 'vitest';
import { areSavesEquivalent, mergeSaveData } from '../../src/cloud/mergeSave';
import {
  CLOTHING, DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES, gearRank, HAT_LIST,
  itemPerks, nextRank, shiftOutfit,
} from '../../src/data';
import {
  awardChainableAction, awardColorMatch, cloneGameState, computeHeartTip, computeLineDecayRate, createInitialState,
  dispatchAction, interactWithTable, stepSimulation,
} from '../../src/engine';
import { SLIP_SECONDS, stepFooting } from '../../src/engine/guestWalk';
import { createDefaultSaveData, persistence, sanitizeSaveData } from '../../src/storage/persistence';
import { loadShift } from '../../src/storage/shiftCheckpoint';
import type { HatId, Wardrobe } from '../../src/types';

function career() {
  const save = createDefaultSaveData();
  for (const level of Object.values(save.levels)) {
    Object.assign(level, { completed: true, unlocked: true, bestStars: 3, timesPlayed: 1, bestScore: 3000 });
  }
  return sanitizeSaveData({ ...save, coins: 100000 });
}
const update = persistence.updateWardrobe;

describe('Wardrobe purchases', () => {
  it('gates every rank by stars and coins, keeps stars and stops at double the base perk', () => {
    const all = [...CLOTHING, ...HAT_LIST.filter(h => h.id !== 'none')];
    expect(new Set(all.map(item => item.id)).size).toBe(24);
    expect(career().totalStars).toBe(540);
    for (const item of all) {
      if (item.id === 'none') throw Error('Free style has no ranks');
      const id = item.id;
      let save = career();
      for (let rank = 0; rank < 5; rank++) {
        const price = nextRank(id, rank)!;
        expect(price.stars).toBe(item.requiredStars + [0, 6, 20, 50, 100][rank]);
        expect(price.coins).toBe(Math.round(item.costCoins * [1, 1.25, 1.75, 2.5, 3.5][rank]));
        expect(gearRank(save, id)).toBe(rank);
        const pay = (s: typeof save) => rank === 0 && !('slot' in item)
          ? persistence.purchaseHat(s, item.id)
          : update(s, id, rank ? 'upgrade' : 'buy', rank);
        const poor = { ...save, coins: price.coins - 1 };
        expect(pay(poor)).toBe(poor);
        if (price.stars) {
          const locked = { ...save, totalStars: price.stars - 1 };
          expect(pay(locked)).toBe(locked);
        }
        const prior = save;
        save = pay(save);
        expect(save.coins).toBe(prior.coins - price.coins);
        expect(save.totalStars).toBe(540);
        expect(gearRank(prior, id)).toBe(rank);
        expect(pay(save)).toBe(save);
      }
      expect(update(save, id, 'upgrade', 5)).toBe(save);
      expect(nextRank(id, 5)).toBeNull();
      for (const [key, n] of Object.entries(item.perk)) {
        expect(itemPerks(id, 5)).toHaveProperty(key, n * 2);
      }
    }
  });

  it('preserves legacy hats, scales the paired bonus once and keeps ownership when removing clothes', () => {
    let save = career();
    save.wardrobe = undefined;
    save = persistence.purchaseHat(persistence.purchaseHat(save, 'red_bandanna'), 'diner_visor');
    save = persistence.pairHat(persistence.equipHat(save, 'red_bandanna'), 'diner_visor');
    expect(shiftOutfit(save).perks).toEqual({ speedBonusPct: 8, tipBonusPct: 4 });
    save = update(save, 'diner_visor', 'upgrade', 1);
    save = update(save, 'mint', 'buy', 0);
    save = update(save, 'cherry', 'buy', 0);
    const removed = update(save, 'cherry', 'remove', 1);
    expect(shiftOutfit(removed).perks).toEqual({ speedBonusPct: 8, tipBonusPct: 5 });
    const worn = update(removed, 'mint', 'equip', 1);
    expect(worn.coins).toBe(save.coins);
    expect(worn.wardrobe?.ranks).toEqual({ cherry: 1, mint: 1, diner_visor: 2 });
    expect(shiftOutfit(worn).perks.patienceDecayReductionPct).toBe(6);
    expect(update(worn, 'midnight', 'equip', 0)).toBe(worn);
  });

  it('drops invalid ranks, unknown or unowned hats and misplaced clothing in restored profiles', () => {
    const save = sanitizeSaveData({ ...career(), wardrobe: {
      look: { uniform: 'gumdrops', cape: 'picnic', shoes: 'rainboots' },
      ranks: { gumdrops: 2, picnic: 8, unknown: 1, sprinters: 2.5, golden_crown: 4 },
    } });
    expect(save.wardrobe).toEqual({ look: {}, ranks: { gumdrops: 2 } });
  });

  it('combines devices by best rank and newest outfit, including a save from an older app', () => {
    const base = update(career(), 'sprinters', 'buy', 0);
    const first = update(update(base, 'sprinters', 'upgrade', 1), 'mint', 'buy', 0);
    const second = update(base, 'rainbow', 'buy', 0);
    first.updatedAtIso = '2026-05-01T01:00:00.000Z';
    second.updatedAtIso = '2026-05-02T01:00:00.000Z';
    const merged = mergeSaveData(first, second);
    expect(merged.wardrobe).toEqual({
      look: { shoes: 'sprinters', cape: 'rainbow' },
      ranks: { mint: 1, sprinters: 2, rainbow: 1 },
    });
    expect(areSavesEquivalent(merged, sanitizeSaveData(merged))).toBe(true);
    const old = { ...career(), updatedAtIso: '2026-05-03T01:00:00.000Z', wardrobe: undefined };
    expect(mergeSaveData(merged, old).wardrobe).toEqual(merged.wardrobe);
  });
});

function shift(wardrobe?: Wardrobe, equippedHat: HatId = 'none', pairedHat: HatId = 'none') {
  return createInitialState({
    levelId: 'hustle_hash_1', seed: 2014, upgrades: { ...DEFAULT_VENUE_UPGRADES },
    decor: { ...DEFAULT_VENUE_DECOR.hustle_hash }, activeBoosts: [], equippedHat, pairedHat, wardrobe,
  });
}

describe('Shift outfit', () => {
  it('applies all four slots plus the paired hat and restores an independent shift snapshot', () => {
    const s = shift({
      look: { uniform: 'bluebell', shoes: 'sprinters', cape: 'aurora' },
      ranks: { bluebell: 5, sprinters: 5, aurora: 5, astro_helmet: 5, red_bandanna: 5 },
    }, 'astro_helmet', 'red_bandanna');
    const plain = shift();
    expect(s.waitress.speed).toBe(Math.round(plain.waitress.speed * 1.16));
    expect(s.kitchen.cookSpeedMultiplier).toBeCloseTo(plain.kitchen.cookSpeedMultiplier * 1.24);
    const party = stepSimulation(s, 4).parties[0];
    expect(computeLineDecayRate(s, party)).toBeCloseTo(computeLineDecayRate(plain, party) * .9, 6);
    expect(awardChainableAction(s, 'CLEAR_DISHES').chainBonusPoints).toBe(0);
    const combo = awardChainableAction(s, 'CLEAR_DISHES');
    expect(combo.chainBonusPoints).toBe(Math.round(combo.basePoints * 1.3));
    const color = awardColorMatch(plain, plain.tables[0], 3, 'red');
    expect(awardColorMatch(s, s.tables[0], 3, 'red').colorBonus).toBe(Math.round(color.colorBonus * 1.24));
    Object.assign(s.tables[0], { cleanState: 'dirty', dirtyDishCount: 2 });
    expect(interactWithTable(s, s.tables[0].id)).toBe(true);
    expect(s.waitress.taskTimer).toBeCloseTo(.25 / 1.2);
    const copy = cloneGameState(s);
    expect(copy.waitress.outfit?.perks).not.toBe(s.waitress.outfit?.perks);
    const restored = loadShift({ getItem: () => JSON.stringify({ state: s }), setItem() {}, removeItem() {} });
    expect(restored?.state.waitress.outfit).toEqual(s.waitress.outfit);
  });

  it('service gear helps seated guests choose sooner and tip a little more', () => {
    const reading = (wardrobe?: Wardrobe) => {
      let s = stepSimulation(wardrobe ? shift(wardrobe) : shift(), 4);
      const { id } = s.parties[0];
      const table = s.tables.find(item => item.capacity >= s.parties[0].size)!;
      s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: id, tableId: table.id });
      for (let i = 0; i < 200 && s.parties[0].state !== 'READING_MENU'; i++) s = stepSimulation(s, .05);
      expect(s.parties[0]).toMatchObject({ id, state: 'READING_MENU' });
      return s.parties[0].stateDuration;
    };
    expect(reading({ look: { uniform: 'bluebell' }, ranks: { bluebell: 5 } })).toBeCloseTo(reading() / 1.2);
    const s = stepSimulation(shift({ look: { uniform: 'lemon' }, ranks: { lemon: 5 } }), 4);
    const tip = (outfit?: typeof s.waitress.outfit) => computeHeartTip({ ...s.parties[0], hearts: 5, size: 4 }, s.upgrades, 'none', undefined, outfit);
    expect(tip(s.waitress.outfit) / tip()).toBeCloseTo(1.06, 2);
    expect(tip(s.waitress.outfit)).toBeGreaterThan(tip());
  });

  it('recovers faster in wet shoes and slips again only after leaving and re-entering', () => {
    const s = dispatchAction(shift({ look: { shoes: 'lagoon' }, ranks: { lagoon: 5 } }),
      { type: 'TAP_FLOOR', pos: { x: 730, y: 290 } });
    const origin = { ...s.waitress.pos };
    s.hazards.spills.push({ id: 's', pos: origin, radius: 27, ageSec: 0,
      isStinking: false, nearTableId: null, claimedByHelper: false });
    stepFooting(s, .01);
    expect(s.waitress.slipRemaining).toBeCloseTo(SLIP_SECONDS * .3);
    expect(SLIP_SECONDS).toBe(3);
    stepFooting(s, .89);
    expect(s.waitress.slipRemaining).toBeCloseTo(.01);
    stepFooting(s, .02);
    expect(s.waitress.slipRemaining).toBe(0);
    s.waitress.pos.x += 32;
    stepFooting(s, .01);
    s.waitress.pos.x -= 32;
    stepFooting(s, .01);
    expect(s.waitress.slipRemaining).toBeCloseTo(SLIP_SECONDS * .3);
  });
});
