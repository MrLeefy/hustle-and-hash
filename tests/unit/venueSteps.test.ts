import { describe, expect, it } from 'vitest';
import { DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES, getLevelsForVenue, VENUE_LIST } from '../../src/data';
import { createInitialState, stepSimulation } from '../../src/engine';
import { computeLineDecayRate } from '../../src/engine/patience';
import type { VenueId } from '../../src/types';

const venues = [...VENUE_LIST].sort((a, b) => a.orderIndex - b.orderIndex);

function lineLoss(levelId: string, venueId: VenueId): number {
  const s = stepSimulation(createInitialState({
    levelId, seed: 7, decor: DEFAULT_VENUE_DECOR[venueId], upgrades: { ...DEFAULT_VENUE_UPGRADES },
    activeBoosts: [], equippedHat: 'none',
  }), 3);
  // The same guest everywhere, so only the location differs.
  const guest = { ...s.parties[0], archetype: 'poppy' as const, size: 2 };
  return computeLineDecayRate(s, guest);
}

describe('each location is a small step up', () => {
  // Guests, menus and hazards count too, so the full comparison is in balance.test.ts.
  it('never makes hearts drain slower than at the first location, or much faster than at the last one', () => {
    const loss = venues.map(v => lineLoss(v.id + '_20', v.id));
    for (let i = 1; i < loss.length; i++) {
      expect(loss[i]).toBeGreaterThan(loss[0]);
      expect(loss[i] / loss[i - 1]).toBeLessThan(1.12);
    }
  });

  it('lets guests wait longer while Lagoon and Moonbase are new', () => {
    for (const id of ['lagoon_luau', 'moonbase_malt'] as VenueId[]) {
      expect(lineLoss(id + '_10', id)).toBeLessThan(lineLoss('hustle_hash_10', 'hustle_hash'));
      expect(lineLoss(id + '_11', id)).toBeGreaterThanOrEqual(lineLoss('hustle_hash_11', 'hustle_hash'));
    }
  });

  it('leaves Endless without a step', () => {
    expect(lineLoss('endless_hollywood', 'hollywood')).toBeCloseTo(lineLoss('endless_hustle_hash', 'hustle_hash'));
  });

  it('keeps extra guests in order, before closing and never a second VIP', () => {
    for (const v of venues) for (const l of getLevelsForVenue(v.id)) {
      const times = l.waves.map(w => w.delaySec);
      expect(times).toEqual([...times].sort((a, b) => a - b));
      expect(times[times.length - 1]).toBeLessThan(l.shiftDurationSec);
      expect(l.waves.filter(w => w.archetype.startsWith('vip_')).length).toBeLessThanOrEqual(1);
    }
  });
});
