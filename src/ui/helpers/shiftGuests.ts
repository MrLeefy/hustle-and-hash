import { getEndlessById, getLevelById, guestSchedule, guestUnlocked } from '../../data';
import { partyRoles } from '../../engine/extreme';
import type { CustomerArchetypeId } from '../../types';

/** Share the briefing roster with Pause, including mixed Hard parties. */
export function expectedGuests(levelId: string, through: number): CustomerArchetypeId[] {
  const level = getLevelById(levelId);
  if (level) {
    const schedule = guestSchedule(level, through);
    if (!level.id.startsWith('extreme_')) return schedule.featuredArchetypes;
    return [...new Set([...schedule.featuredArchetypes, ...schedule.waves.flatMap((w, i) =>
      partyRoles({ archetype: w.archetype, size: w.partySize }, i, through))])];
  }
  const endless = getEndlessById(levelId);
  if (!endless) return ['poppy', 'tilly', 'bruno'];
  const pool = endless.archetypePoolByWave.flatMap(tier => tier.archetypes);
  return [...new Set(pool)].filter(id => guestUnlocked(id, through));
}
