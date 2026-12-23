import { describe, expect, it } from 'vitest';
import {
  CAMPAIGNS, CUSTOMER_ARCHETYPES, DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES, ENDLESS_LEVELS, VENUES, VENUE_LIST,
} from '../../src/data';
import { createInitialState } from '../../src/engine/simulation';
import { stepWaveSpawner } from '../../src/engine/customers';
import type { CustomerArchetypeId, VenueId } from '../../src/types';

const home = (id: CustomerArchetypeId) => CUSTOMER_ARCHETYPES[id].debutVenue;

/** Let every party in, clearing the line each time, and list who came. */
function arrivals(levelId: string, venueId: VenueId, unlockedVenues: VenueId[], seed: number, parties: number) {
  const state = createInitialState({
    levelId, seed, unlockedVenues, upgrades: { ...DEFAULT_VENUE_UPGRADES },
    decor: { ...DEFAULT_VENUE_DECOR[venueId] }, activeBoosts: [], equippedHat: 'none',
  });
  const guests = new Set<CustomerArchetypeId>();
  for (let i = 0; i < parties * 3 && state.partiesSpawned < parties; i++) {
    state.elapsedSec += 60;
    stepWaveSpawner(state);
    for (const p of state.parties) for (const id of [p.archetype, ...(p.members ?? []).map(m => m.archetype)]) guests.add(id);
    state.waitingQueueIds = [];
  }
  expect(state.partiesSpawned, levelId).toBeGreaterThan(0);
  return guests;
}

describe('guests only visit once their home restaurant is open', () => {
  for (const { id: last, orderIndex } of VENUE_LIST) {
    const open = VENUE_LIST.filter(v => v.orderIndex <= orderIndex).map(v => v.id);
    it(`with everything open up to ${last}`, () => {
      const seen = new Set<CustomerArchetypeId>();
      const check = (guests: Set<CustomerArchetypeId>, where: string) => {
        for (const id of guests) {
          expect(open, `${id} in ${where}`).toContain(home(id));
          seen.add(id);
        }
      };
      for (const levels of Object.values(CAMPAIGNS)) for (const level of levels) {
        if (VENUES[level.venueId].orderIndex > orderIndex) continue;
        check(arrivals(level.id, level.venueId, open, 7, level.waves.length), level.id);
      }
      for (const venue of open) for (const seed of [1, 2, 3]) {
        check(arrivals(ENDLESS_LEVELS[venue].id, venue, open, seed, 120), `endless ${venue}`);
      }
      // Every open restaurant's own guests do turn up somewhere.
      for (const venue of open) expect([...seen].some(id => home(id) === venue), venue).toBe(true);
    });
  }
});
