import { expect, it } from 'vitest';
import { DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES, getLevelById } from '../../src/data';
import { createInitialState, stepSimulation } from '../../src/engine';
import { createDefaultSaveData, persistence } from '../../src/storage';
import type { SaveData, ShiftResult } from '../../src/types';
import { isNewPlayer, nextShiftToPlay, receiptNote, shiftGains, shortVenueName, suggestUpgrade } from '../../src/ui/helpers/shiftFlow';
import { extractTutorialToastsFromEvents, tipSeconds } from '../../src/ui/helpers/tutorials';

const start = (levelId: string) => createInitialState({
  levelId, seed: 7, upgrades: { ...DEFAULT_VENUE_UPGRADES }, decor: { ...DEFAULT_VENUE_DECOR.hustle_hash },
  activeBoosts: [], equippedHat: 'none',
});

function play(save: SaveData, shift: number, stars: 0 | 1 | 2 | 3, score: number) {
  const levelId = 'hustle_hash_' + shift;
  const result = {
    levelId, venueId: 'hustle_hash', mode: 'career', won: stars > 0, starsEarned: stars, score,
    failReason: stars ? null : 'score_too_low', totalCoinsEarned: 200, partiesServed: 6, wavesCleared: 0, objectiveLabel: '',
  } as unknown as ShiftResult;
  const after = persistence.recordShiftResult(save, result);
  const gains = shiftGains(save, after, levelId);
  return { after, gains, note: receiptNote(result, getLevelById(levelId)!.starThresholds, gains) };
}

it('tells a player when a new place opens, once', () => {
  let save = createDefaultSaveData();
  const opened: string[][] = [];
  for (const shift of [1, 2, 3, 4, 5, 4]) {
    const { after, gains } = play(save, shift, 3, 9000);
    opened.push([...gains.opened]);
    save = after;
  }
  expect(opened).toEqual([[], [], [], ['lagoon_luau'], [], []]);
  expect(shortVenueName('lagoon_luau')).toBe('Lagoon Luau');
});

it('puts useful news on the receipt', () => {
  let save = createDefaultSaveData();
  expect(play(save, 1, 2, 4500).note).toBe('$400 more would earn star 3.');
  expect(play(save, 1, 0, 1500).note).toMatch(/^Just \$100 short/);
  save = play(save, 1, 3, 5000).after;
  expect(play(save, 1, 3, 5400).note).toBe('A new best! You beat $5,000.');
  expect(play(save, 1, 3, 4950).note).not.toMatch(/best|more/);
  for (const shift of [2, 3, 4]) save = play(save, shift, 2, 6000).after;
  const boss = play(save, 5, 1, 4000);
  expect(boss.note).toMatch(/Hard Mode and the weekly special/);
  expect(play(boss.after, 5, 1, 4000).note).not.toMatch(/Hard Mode/);
});

it('says what to try after a missed goal', () => {
  const lost = (levelId: string) => receiptNote({ levelId, mode: 'career', won: false, failReason: 'objective_failed', score: 9000, objectiveLabel: 'x' } as ShiftResult, [1, 2, 3]);
  expect(lost('hustle_hash_5')).toMatch(/coffee/);
  expect(lost('hustle_hash_8')).toMatch(/wait in line/);
  expect(lost('hustle_hash_4')).toMatch(/not finished: x/);
});

it('names one upgrade to save for, and a useful one once it is in reach', () => {
  const save = { ...createDefaultSaveData(), coins: 100 };
  expect(suggestUpgrade(save, 'hustle_hash')).toMatchObject({ affordable: false, cost: 300 });
  expect(suggestUpgrade({ ...save, coins: 500 }, 'hustle_hash')).toEqual({ text: "upgrade Chef Bram's Grill & Stove", cost: 450, affordable: true });
  expect(suggestUpgrade(save, 'lagoon_luau')).toBeNull();
});

it('points the map at the next shift to beat', () => {
  let save = createDefaultSaveData();
  expect(isNewPlayer(save)).toBe(true);
  expect(nextShiftToPlay(save, 'Story', 'hustle_hash')?.id).toBe('hustle_hash_1');
  save = play(save, 1, 0, 500).after;
  // A lost first shift still counts as having played.
  expect(isNewPlayer(save)).toBe(false);
  save = play(save, 1, 2, 4000).after;
  expect(nextShiftToPlay(save, 'Story', 'hollywood')?.id).toBe('hustle_hash_2');
  expect(nextShiftToPlay(save, 'Mastery', 'hustle_hash')).toBeNull();
});

it('explains the jukebox when a waiting guest needs it, and not before', () => {
  const state = stepSimulation(start('hustle_hash_2'), 4);
  const keys = () => extractTutorialToastsFromEvents([], state, new Set()).map(t => t.key);
  state.parties[0].state = 'WAITING_IN_LINE';
  expect(keys()).not.toContain('mech_jukebox');
  state.parties[0].hearts = 1.9;
  expect(keys()).toContain('mech_jukebox');
  state.stations.jukebox.cooldownTimer = 5;
  expect(keys()).not.toContain('mech_jukebox');
});

it('keeps longer tips up for longer', () => {
  const tip = (body: string) => tipSeconds({ key: '', title: '', body });
  expect(tip('x'.repeat(100))).toBeGreaterThan(tip('x'.repeat(20)) + 3);
});
