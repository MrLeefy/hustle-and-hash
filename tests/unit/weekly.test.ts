import { describe, expect, it } from 'vitest';
import {
  CUSTOMER_ARCHETYPES, DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES, getLevelById, isoWeek, mergeWeekly,
  STARTING_COINS, tablesForShift, VENUE_LIST, WEEKLY_COINS, WEEKLY_TWISTS, weeklyId, weeklySeed, weeklyUpgrades,
} from '../../src/data';
import { areSavesEquivalent, hasPlayerProgress, mergeSaveData } from '../../src/cloud/mergeSave';
import { consumeEvents, createInitialState, dispatchAction, stepSimulation } from '../../src/engine';
import { createDefaultSaveData, persistence, sanitizeSaveData } from '../../src/storage';
import { beginShift, loadShift } from '../../src/storage/shiftCheckpoint';
import type { ShiftResult } from '../../src/types';

const ALL = VENUE_LIST.map(v => v.id);
const at = '2026-12-22T12:00:00.000Z';
const weeks = Array.from({ length: 120 }, (_, i) => weeklyId(ALL, new Date(2026, 11, 21 + i * 7)));
const game = (levelId: string, unlockedVenues?: ['hustle_hash']) => consumeEvents(createInitialState({
  levelId, seed: weeklySeed(levelId), unlockedVenues, upgrades: weeklyUpgrades({ ...DEFAULT_VENUE_UPGRADES }),
  decor: { ...DEFAULT_VENUE_DECOR.hustle_hash }, activeBoosts: [], equippedHat: 'none',
})).state;
const played = (levelId: string, score: number, won = true) =>
  ({ levelId, score, won, mode: 'career', venueId: 'hustle_hash', totalCoinsEarned: 40 }) as ShiftResult;

describe('The weekly special', () => {
  it('turns over on Monday and follows ISO weeks around New Year', () => {
    expect(isoWeek(new Date(2026, 11, 20, 23, 59))).toBe('2026-W51');
    expect(isoWeek(new Date(2026, 11, 21))).toBe('2026-W52');
    expect(isoWeek(new Date(2027, 0, 3, 23, 59))).toBe('2026-W53');
    expect(isoWeek(new Date(2027, 0, 4))).toBe('2027-W01');
    expect(isoWeek(new Date(2024, 11, 30))).toBe('2025-W01');
    for (const id of ['weekly_', 'weekly_2027-W53_1', 'weekly_2027-W00_1', 'weekly_2027-W10', 'weekly_2027-W10_6', 'weekly_x']) expect(getLevelById(id)).toBeUndefined();
  });

  it('has a proper shift for every week, with each twist in turn', () => {
    const titles = weeks.map(id => getLevelById(id)!.title);
    for (let i = 0; i + WEEKLY_TWISTS.length < titles.length; i++) {
      expect(new Set(titles.slice(i, i + WEEKLY_TWISTS.length)).size).toBe(WEEKLY_TWISTS.length);
    }
    expect(new Set(weeks.map(id => getLevelById(id)!.venueId)).size).toBe(6);
    for (const id of weeks) {
      const level = getLevelById(id)!;
      const biggest = Math.max(...tablesForShift(level.venueId, level.tableCount).map(t => t.capacity));
      for (const w of level.waves) {
        const guest = CUSTOMER_ARCHETYPES[w.archetype];
        expect(guest.allowedPartySizes).toContain(w.partySize);
        expect(w.partySize).toBeLessThanOrEqual(biggest);
        expect(w.colors).toHaveLength(w.partySize);
      }
    }
  });

  it('stays the same when another location opens during the shift', () => {
    const id = weeks[2];
    expect(game(id, ['hustle_hash'])).toEqual(game(id));
  });

  it.each(weeks.slice(0, 8))('carries on %s after closing the game', id => {
    const data = new Map<string, string>();
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } };
    const start = game(id);
    const run = beginShift({ state: start }, store);
    const later = consumeEvents(stepSimulation(start, 25)).state;
    run.write(dispatchAction(later, { type: 'SET_PAUSED', paused: true }), { landscape: { x: 640, y: 360, zoom: 1 } });
    const saved = loadShift(store, ['hustle_hash'])!.state;
    expect(saved).toEqual(later);
    expect(stepSimulation(saved, 3)).toEqual(stepSimulation(later, 3));
  });

  it('keeps the best score and pays its coins once a week', () => {
    const fresh = createDefaultSaveData(at);
    const lost = persistence.recordShiftResult(fresh, played(weeks[0], 900, false));
    expect(lost.weekly).toEqual({ week: '2026-W52', best: 900, prize: false });
    expect(lost.coins).toBe(STARTING_COINS + 40);
    const won = persistence.recordShiftResult(lost, played(weeks[0], 5000));
    expect(won.weekly).toEqual({ week: '2026-W52', best: 5000, prize: true });
    expect(won.coins).toBe(lost.coins + 40 + WEEKLY_COINS);
    const again = persistence.recordShiftResult(won, played(weeks[0], 4000));
    expect(again.weekly).toEqual(won.weekly);
    expect(again.coins).toBe(won.coins + 40);
    const next = persistence.recordShiftResult(again, played(weeks[1], 3000));
    expect(next.weekly).toEqual({ week: '2026-W53', best: 3000, prize: true });
    // A shift resumed from last week pays its tips and leaves this week alone.
    const late = persistence.recordShiftResult(next, played(weeks[0], 9000));
    expect(late.weekly).toEqual(next.weekly);
    expect(late.coins).toBe(next.coins + 40);
    expect(late.levels).toEqual(fresh.levels);
  });

  it('saves, compares and merges between devices', () => {
    const fresh = createDefaultSaveData(at);
    const save = { ...fresh, weekly: { week: '2026-W52', best: 5000, prize: true } };
    expect(sanitizeSaveData(JSON.parse(JSON.stringify(save))).weekly).toEqual(save.weekly);
    for (const weekly of [{ week: '2026-W60', best: 1, prize: true }, { week: '2026-W52', best: -1 }, 'x', null]) {
      expect(sanitizeSaveData({ ...fresh, weekly } as never).weekly).toBeUndefined();
    }
    expect(hasPlayerProgress(save)).toBe(true);
    expect(areSavesEquivalent(fresh, save)).toBe(false);
    const other = { ...fresh, weekly: { week: '2026-W52', best: 7000, prize: false } };
    expect(mergeSaveData(save, other, () => at).weekly).toEqual({ week: '2026-W52', best: 7000, prize: true });
    expect(mergeWeekly(save.weekly, { week: '2027-W01', best: 10, prize: false })).toEqual({ week: '2027-W01', best: 10, prize: false });
    expect(mergeWeekly(undefined, save.weekly)).toEqual(save.weekly);
  });
});
