import { describe, expect, it } from 'vitest';
import {
  arrivalPace, DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES, EXTREME_LEVELS, getLevelById, LEVELS, MASTERY_LEVELS,
  starGoals, UPGRADE_LIST,
} from '../../src/data';
import { cloneGameState, createInitialState, goalOutOfReach, groupsLeft, stepSimulation } from '../../src/engine';
import { computeLineDecayRate } from '../../src/engine/patience';
import { loadShift } from '../../src/storage/shiftCheckpoint';
import { extractTutorialToastsFromEvents, waitForColorTip } from '../../src/ui/helpers/tutorials';
import type { VenueId, VenueUpgrades } from '../../src/types';

const full = Object.fromEntries(UPGRADE_LIST.map(u => [u.id, u.maxTier])) as unknown as VenueUpgrades;
const none: VenueUpgrades = { ...DEFAULT_VENUE_UPGRADES };

function start(levelId: string, upgrades = none) {
  const venue = getLevelById(levelId)!.venueId as VenueId;
  return createInitialState({
    levelId, seed: 7, upgrades: { ...upgrades }, decor: DEFAULT_VENUE_DECOR[venue],
    activeBoosts: [], equippedHat: 'none',
  });
}

describe('star goals grow with upgrades', () => {
  it('never moves the score needed to win, and never lowers a goal', () => {
    for (const level of [...LEVELS, ...EXTREME_LEVELS]) {
      let last = starGoals(level, none);
      expect(last).toEqual(level.starThresholds);
      for (const tier of [1, 2, 3]) {
        const goals = starGoals(level, { ...none, stove_grill: tier, waitress_shoes: tier, plush_booths: tier });
        expect(goals[0]).toBe(level.starThresholds[0]);
        expect(goals[1]).toBeGreaterThan(last[1]);
        expect(goals[2]).toBeGreaterThan(last[2]);
        last = goals;
      }
      expect(last[2] / level.starThresholds[2]).toBeLessThan(1.25);
    }
  });

  it('asks more for extra stars on Hard, but the same to win', () => {
    for (const level of LEVELS) {
      const hard = getLevelById('extreme_' + level.id)!;
      expect(hard.starThresholds[0]).toBe(level.starThresholds[0]);
      expect(hard.starThresholds[2]).toBeGreaterThan(level.starThresholds[2]);
      expect(arrivalPace(hard, full)).toBeGreaterThan(arrivalPace(level, full));
    }
  });

  it('moves only for the upgrades that raise a score', () => {
    const level = getLevelById('hustle_hash_12')!;
    for (const id of UPGRADE_LIST.map(u => u.id).filter(id => id !== 'plush_booths')) {
      const owned = { ...none, [id]: full[id] };
      expect(starGoals(level, owned)).toEqual(level.starThresholds);
      expect(arrivalPace(level, owned)).toBe(1);
    }
    const booths = starGoals(level, { ...none, plush_booths: 3 });
    expect(booths[2]).toBeGreaterThan(level.starThresholds[2]);
    expect(booths[2]).toBeLessThan(starGoals(level, full)[2]);
  });

  it('starts the shift with the goals the player was shown', () => {
    const level = getLevelById('lagoon_luau_7')!;
    expect(start(level.id, full).starThresholds).toEqual(starGoals(level, full));
    expect(start(level.id).starThresholds).toEqual(level.starThresholds);
  });

  it('leaves Mastery and Endless alone', () => {
    for (const level of MASTERY_LEVELS) {
      expect(starGoals(level, full)).toEqual(level.starThresholds);
      expect(arrivalPace(level, full)).toBe(1);
    }
  });
});

describe('arrivals', () => {
  it('come sooner with upgrades but the planned guests stay the same', () => {
    const slow = stepSimulation(start('rusty_spur_12'), 40), quick = stepSimulation(start('rusty_spur_12', full), 40);
    expect(quick.nextWaveIndex).toBeGreaterThanOrEqual(slow.nextWaveIndex);
    expect(quick.totalPlannedParties).toBe(slow.totalPlannedParties);
    expect(quick.shiftDurationSec).toBeLessThan(slow.shiftDurationSec);
  });

  it('keep the old times and goals in a shift saved before this change', () => {
    const state = stepSimulation(start('hustle_hash_12', full), 5);
    delete state.arrivalPace;
    state.starThresholds = [4000, 6000, 8000];
    const store = { getItem: () => JSON.stringify({ state }), setItem() {}, removeItem() {} };
    const restored = loadShift(store)!.state;
    expect(restored.starThresholds).toEqual([4000, 6000, 8000]);
    expect(restored.nextWaveIndex).toBe(state.nextWaveIndex);
    expect(stepSimulation(restored, 10).arrivalPace).toBeUndefined();
  });
});

it('makes guests less patient on Hard than on Story', () => {
  for (const id of ['hustle_hash_12', 'lagoon_luau_3', 'hollywood_30']) {
    const guest = { ...stepSimulation(start(id), 3).parties[0], archetype: 'poppy' as const };
    expect(computeLineDecayRate(start('extreme_' + id), guest)).toBeGreaterThan(computeLineDecayRate(start(id), guest));
  }
});

it('cooks faster only on the first three Story shifts', () => {
  const speed = (id: string) => start(id).kitchen.cookSpeedMultiplier;
  expect(speed('hustle_hash_1')).toBeGreaterThan(1);
  expect(speed('hustle_hash_3')).toBeGreaterThan(1);
  for (const id of ['hustle_hash_4', 'extreme_hustle_hash_1', 'mastery_hustle_hash_1', 'lagoon_luau_1']) expect(speed(id)).toBe(1);
});

describe('goalOutOfReach', () => {
  it('spots a lost no-walkout goal at once, and stays quiet otherwise', () => {
    const state = start('hustle_hash_15');
    expect(state.objective.type).toBe('no_walkouts');
    expect(goalOutOfReach(state)).toBe(false);
    state.objective.failed = true;
    expect(goalOutOfReach(state)).toBe(true);
  });

  it('counts the groups still to come before giving up on a serving goal', () => {
    const state = start('hustle_hash_1');
    expect(groupsLeft(state)).toBe(7);
    state.nextWaveIndex = 7;
    state.partiesServed = 6;
    state.objective.completed = true;
    expect(goalOutOfReach(state)).toBe(false);
    state.partiesServed = 5;
    state.objective.completed = false;
    expect(goalOutOfReach(state)).toBe(true);
    state.nextWaveIndex = 6;
    expect(goalOutOfReach(state)).toBe(false);
  });

  it('knows when too few groups are left to match', () => {
    const state = start('hustle_hash_14');
    state.nextWaveIndex = state.totalPlannedParties - state.objective.target;
    expect(goalOutOfReach(state)).toBe(false);
    state.nextWaveIndex += 1;
    expect(goalOutOfReach(state)).toBe(true);
  });
});

describe('tips', () => {
  function taken() {
    const state = cloneGameState(stepSimulation(start('hustle_hash_2'), 4));
    const [group] = state.parties;
    const booth = state.tables[0];
    group.state = 'WAITING_IN_LINE';
    state.tables.forEach(t => { t.tableColors = t.tableColors.map(() => null); });
    booth.tableColors = booth.tableColors.map(() => group.seatColors[0]);
    booth.occupiedByPartyId = 'someone';
    return { state, booth };
  }

  it('teaches holding a group only while its color is taken', () => {
    const { state, booth } = taken();
    expect(waitForColorTip(state)?.highlightTargetId).toBe(booth.id);
    booth.occupiedByPartyId = null;
    expect(waitForColorTip(state)).toBeNull();
  });

  it('teaches the double tap at the first check, once the opening guide is done', () => {
    const { state } = taken();
    Object.assign(state.parties[0], { state: 'READY_FOR_CHECK', assignedTableId: state.tables[0].id });
    const keys = (seen: string[], guiding = false) =>
      extractTutorialToastsFromEvents([], state, new Set(seen), guiding).map(t => t.key);
    expect(keys([])).toContain('mech_double_tap');
    expect(keys(['mech_double_tap'])).not.toContain('mech_double_tap');
    expect(keys([], true)).toEqual([]);
  });
});
