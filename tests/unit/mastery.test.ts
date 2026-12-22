import { describe, expect, it } from 'vitest';
import {
  CAREER_LEVELS, DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES, LEVELS, MASTERY_LEVELS,
  MASTERY_PRIZES, VENUE_LIST, guestSchedule, guestUnlocked, shiftOutfit,
} from '../../src/data';
import {
  computeLineDecayRate, computeSeatedDecayRate, createInitialState, finalizeShift, stepSimulation,
} from '../../src/engine';
import { createDefaultSaveData, persistence, sanitizeSaveData } from '../../src/storage/persistence';
import { mergeSaveData } from '../../src/cloud/mergeSave';
import { modeLabel, resolveNextCareerLevel } from '../../src/ui/helpers/shiftFlow';

function start(levelId: string) {
  return createInitialState({
    levelId, seed:1005, activeBoosts:[], equippedHat:'none',
    upgrades:{...DEFAULT_VENUE_UPGRADES, stove_grill:2, pass_heat_lamp:1, plush_booths:1},
    decor:{...DEFAULT_VENUE_DECOR.hustle_hash},
  });
}

function finishedStory() {
  const save = createDefaultSaveData();
  for (const level of LEVELS) {
    Object.assign(save.levels[level.id], {completed:true, bestStars:2, bestScore:4000, timesPlayed:1});
  }
  return sanitizeSaveData(save);
}

describe('Mastery', () => {
  it('adds 30 distinct challenges per floor without replacing Story or introducing locked visitors', () => {
    expect(new Set(CAREER_LEVELS.map(l => l.id)).size).toBe(540);
    for (const venue of VENUE_LIST) {
      const challenges = MASTERY_LEVELS.filter(l => l.venueId === venue.id);
      expect(new Set(challenges.map(c => c.title)).size).toBe(30);
      expect(challenges.map(c => c.id)).toEqual(venue.shiftIds.map(id => 'mastery_' + id));
      for (const c of challenges) {
        expect(modeLabel(c.id)).toBe('Mastery');
        const local = guestSchedule(c, venue.orderIndex);
        expect(local.waves.map(w => w.delaySec)).toEqual(c.waves.map(w => w.delaySec));
        expect(local.waves.every(w => guestUnlocked(w.archetype, venue.orderIndex))).toBe(true);
        expect(c.waves.every((w,i) => w.delaySec < c.shiftDurationSec &&
          (!i || c.waves[i - 1].delaySec <= w.delaySec))).toBe(true);
      }
    }
  });

  it('applies the actual challenge rules only to the selected shift', () => {
    const first = stepSimulation(start('mastery_hustle_hash_1'), 1.1);
    expect(first.partiesSpawned).toBe(2);
    const story = start('hustle_hash_3'), quick = start('mastery_hustle_hash_3');
    const guest = first.parties[0];
    expect(computeLineDecayRate(quick, guest)).toBeCloseTo(2 * computeLineDecayRate(story, guest));
    expect(computeSeatedDecayRate(quick, guest)).toBeCloseTo(2 * computeSeatedDecayRate(story, guest));
    const basic = start('mastery_hustle_hash_4');
    expect(basic.upgrades).toEqual({...story.upgrades, stove_grill:0, pass_heat_lamp:0});
    expect(story.upgrades.stove_grill).toBe(2);
    const vip = stepSimulation(start('mastery_hustle_hash_30'), 1.1);
    expect(vip.hazards.powerOutageActive).toBe(true);
    expect(vip.parties).toHaveLength(2);
    expect(vip.parties.every(p => p.isVip && p.size === 2)).toBe(true);
  });

  it('requires Story at this venue and the previous challenge, never a Hard win', () => {
    const save = finishedStory();
    const id = 'mastery_hustle_hash_1';
    const old = structuredClone(save);
    old.levels.hustle_hash_17.completed = false;
    const locked = sanitizeSaveData(old);
    expect(locked.levels[id]?.unlocked).toBeFalsy();
    expect(locked.levels.mastery_lagoon_luau_1.unlocked).toBe(true);
    const state = start(id);
    state.partiesServed = state.totalPlannedParties;
    state.breakdown.orderPoints = 9999;
    const result = finalizeShift(state, 'completed_all_parties');
    expect(result.won).toBe(true);
    expect(persistence.recordShiftResult(locked, result)).toBe(locked);
    expect(save.levels.mastery_hustle_hash_2?.unlocked).toBeFalsy();
    const next = persistence.recordShiftResult(save, result);
    expect(next.totalStars).toBe(save.totalStars);
    expect(next.levels.hustle_hash_1).toEqual(save.levels.hustle_hash_1);
    expect(next.levels.extreme_hustle_hash_1).toEqual(save.levels.extreme_hustle_hash_1);
    expect(resolveNextCareerLevel(result,next).nextLevel?.id).toBe('mastery_hustle_hash_2');
    expect(next.levels.mastery_hustle_hash_2.unlocked).toBe(true);
    expect(next.levels.mastery_hustle_hash_3?.unlocked).toBeFalsy();
  });

  it.each(VENUE_LIST)('grants the $id prize only for a complete record and restores it across devices', venue => {
    const save = finishedStory();
    save.coins = 10000;
    const id = MASTERY_PRIZES[venue.id].id;
    expect(persistence.updateWardrobe(save, id, 'buy', 0)).toBe(save);
    const left = structuredClone(save), right = structuredClone(save);
    venue.shiftIds.forEach((base, i) => {
      const levelId = 'mastery_' + base;
      (i % 2 ? left : right).levels[levelId] = {
        levelId, completed:true, unlocked:true, bestStars:2, bestScore:9500, timesPlayed:3,
      };
    });
    expect(sanitizeSaveData(left).wardrobe?.ranks[id]).toBeUndefined();
    const earned = mergeSaveData(left,right);
    expect(earned.wardrobe?.ranks).toEqual({[id]:1});
    expect(earned.wardrobe?.look.uniform).toBeUndefined();
    expect(earned.totalStars).toBe(360);
    const worn = persistence.updateWardrobe(earned, id, 'equip', 1);
    expect(worn.coins).toBe(save.coins);
    const loaded = sanitizeSaveData(JSON.parse(JSON.stringify(worn)));
    expect(shiftOutfit(loaded).uniform).toBe(id);
    expect(shiftOutfit(loaded).perks).toEqual(MASTERY_PRIZES[venue.id].perk);
    expect(persistence.updateWardrobe(loaded, id, 'upgrade', 1).wardrobe?.ranks[id]).toBe(2);
  });
});
