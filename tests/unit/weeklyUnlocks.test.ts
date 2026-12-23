import { describe, expect, it } from 'vitest';
import {
  CAREER_LEVELS, CUSTOMER_ARCHETYPES, DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES, getLevelById, guestSchedule, tablesForShift, VENUE_LIST, VENUES,
  WEEKLY_TWISTS, weeklyId, weeklySeed, weeklyUpgrades,
} from '../../src/data';
import { consumeEvents, createInitialState, dispatchAction, evaluateSeatingPreview, stepSimulation } from '../../src/engine';
import { createDefaultSaveData, persistence } from '../../src/storage';
import type { CustomerArchetypeId, GameState, ShiftResult } from '../../src/types';

const monday = (i: number) => new Date(2026, 11, 21 + i * 7);
const open = (stage: number) => VENUE_LIST.slice(0, stage + 1).map(v => v.id);
const home = (id: CustomerArchetypeId) => VENUES[CUSTOMER_ARCHETYPES[id].debutVenue].orderIndex;

/** Seats everyone it can and notes every guest who comes through the door. */
function guestsIn(levelId: string, stage: number) {
  let s: GameState = createInitialState({
    levelId, seed: weeklySeed(levelId), unlockedVenues: open(stage), upgrades: weeklyUpgrades({ ...DEFAULT_VENUE_UPGRADES }),
    decor: { ...DEFAULT_VENUE_DECOR.hustle_hash }, activeBoosts: [], equippedHat: 'none',
  });
  s.maxWalkouts = 999;
  const met = new Set<CustomerArchetypeId>();
  for (let t = 0; t < 1600 && (s.status === 'active' || s.status === 'last_call'); t++) {
    for (const p of s.parties) {
      met.add(p.archetype);
      for (const m of p.members ?? []) met.add(m.archetype);
    }
    for (const id of s.waitingQueueIds) {
      const table = s.tables.find(b => evaluateSeatingPreview(s, id, b.id).canSeat);
      if (table) s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: id, tableId: table.id });
    }
    s = consumeEvents(stepSimulation(s, 0.25)).state;
  }
  return { met, arrived: s.nextWaveIndex, stage: s.guestVenueIndex, venue: s.venueId };
}

describe.each([0, 1, 2, 3, 4, 5])('The weekly special with %i more locations open', stage => {
  it('stays in open locations with guests from open locations, for every twist', () => {
    const titles = new Set<string>();
    // Two rounds of the list, so most twists are seen in two rooms.
    for (let i = 0; i < WEEKLY_TWISTS.length * 2; i++) {
      const id = weeklyId(open(stage), monday(i));
      const level = getLevelById(id)!;
      titles.add(level.title);
      const biggest = Math.max(...tablesForShift(level.venueId, level.tableCount).map(t => t.capacity));
      for (const wave of level.waves) expect(wave.partySize, id).toBeLessThanOrEqual(biggest);
      const played = guestsIn(id, stage);
      expect(played.arrived, id).toBe(level.waves.length);
      expect(played.stage).toBe(stage);
      expect(VENUES[played.venue].orderIndex).toBeLessThanOrEqual(stage);
      for (const guest of [...played.met, ...level.featuredArchetypes]) expect(home(guest), id + ' ' + guest).toBeLessThanOrEqual(stage);
    }
    // Dizzys Diner has no dessert counter, so Dessert Party waits for the second location.
    expect(titles.size).toBe(stage ? WEEKLY_TWISTS.length : WEEKLY_TWISTS.length - 1);
  }, 60_000);

  it('mixes at least three kinds of guest unless the twist is about one', () => {
    for (let i = 0; i < 24; i++) {
      const level = getLevelById(weeklyId(open(stage), monday(i)))!;
      if (!['Coffee Craze', 'Sneaky Supper'].includes(level.title)) expect(level.featuredArchetypes.length, level.id).toBeGreaterThanOrEqual(3);
    }
  });
});

it('pays once a week and keeps the best score when a location opens midweek', () => {
  const play = (levelId: string, score: number) => ({ levelId, score, won: true, mode: 'career', totalCoinsEarned: 0 }) as ShiftResult;
  const before = persistence.recordShiftResult(createDefaultSaveData(), play(weeklyId(open(0), monday(0)), 5000));
  const after = persistence.recordShiftResult(before, play(weeklyId(open(1), monday(0)), 4000));
  expect(after.weekly).toEqual({ week: '2026-W52', best: 5000, prize: true });
  expect(after.coins).toBe(before.coins);
});

it.each(CAREER_LEVELS)('plans only guests from open locations on $id', level => {
  for (let stage = VENUES[level.venueId].orderIndex; stage < VENUE_LIST.length; stage++) {
    const { waves, featuredArchetypes } = guestSchedule(level, stage);
    for (const guest of [...waves.map(w => w.archetype), ...featuredArchetypes]) expect(home(guest)).toBeLessThanOrEqual(stage);
  }
});
