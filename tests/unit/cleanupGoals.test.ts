import { expect, it } from 'vitest';
import { play, SKILLS } from '../../scripts/balance/bot';
import { kitFor } from '../../scripts/balance/kit';
import { EXTREME_LEVELS, LEVELS, VENUE_LIST } from '../../src/data';

// Upgrades and Hard make a shift shorter. It once ended before the last mess
// its goal asked for, so a player with everything could never win.
const cleanups = [...LEVELS, ...EXTREME_LEVELS].filter(level => level.objective.type === 'clean_spills');

it.each(cleanups.map(level => [level.id, level] as const))('%s brings every mess it asks for, even fully upgraded', (id, level) => {
  // The best tips and speed there are, which also bring the guests in soonest.
  const { upgrades } = kitFor('full', level.venueId, 0, 1);
  const wardrobe = { ranks: { midnight: 3, comets: 3, aurora: 3 }, look: { uniform: 'midnight', shoes: 'comets', cape: 'aurora' } };
  for (const seed of [1, 2, 3]) {
    const { state } = play(id, SKILLS.strong, { seed, upgrades, hat: 'golden_crown', wardrobe, unlockedVenues: VENUE_LIST.map(venue => venue.id) });
    expect(state.objective.current, 'seed ' + seed).toBeGreaterThanOrEqual(level.objective.target);
  }
});
