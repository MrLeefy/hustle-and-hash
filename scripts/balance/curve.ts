import { ROOM_FEATURES, TOP_STEP, UPGRADE_LIST } from '../../src/data';
import type { LevelConfig, VenueConfig } from '../../src/types';
import { kitFor } from './kit';
import { pressure } from './pressure';

// The curve every shift is held to, for a player with the upgrades and clothes normal play has
// paid for by then (kitFor 'typical'). It needs no change for a new location.
const LATER = { start: .63, step: .03, from: .92, to: 1.08 };
const OPENING = { start: .47, step: .03 };
const OPENING_SHIFTS = 10;

/** The pressure a shift should have. `order` is the location's place on the map, from 0. */
export function targetPressure(order: number, shift: number): number {
  const step = Math.min(order, TOP_STEP);
  // Upgrades start again at each location, so its first shifts are gentler than the last ones before it.
  if (shift <= OPENING_SHIFTS) return OPENING.start + OPENING.step * step;
  const along = Math.min(1, (shift - OPENING_SHIFTS - 1) / 19);
  return LATER.start * (1 + LATER.step * step) * (LATER.from + (LATER.to - LATER.from) * along);
}

export const ALLOWED = {
  /** Average of a location's first ten or later shifts, against the curve. */
  average: .06,
  /** One shift, against the curve. Breathers and boss nights need some room. */
  shift: .42,
  /** How much harder a location may be than the one before, at the same point. */
  step: 1.12,
  /** Share of the guest list two shifts with the same goal may have in common. */
  sameGuests: .85,
  /** Shifts out of 30 where two locations may ask for the same kind of goal. */
  sameGoals: 20,
};

export interface Place { venue: VenueConfig; levels: readonly LevelConfig[]; feature?: string }
export const featureOf = (venue: VenueConfig) => ROOM_FEATURES[venue.id]?.kind ?? (venue.hasRocketBlasts ? 'rockets' : undefined);

const mean = (list: readonly number[]) => list.reduce((a, b) => a + b, 0) / list.length;
const pressureNow = ({ venue }: Place, level: LevelConfig) =>
  pressure(level, venue, kitFor('typical', venue.id, venue.orderIndex, level.shiftNumber));
const guestList = (level: LevelConfig) => level.waves.map(w => w.archetype + w.partySize);
const percent = (n: number) => Math.round(Math.abs(n) * 100) + '%';

/** Everything wrong with the difficulty of these locations, in words that say what to change. */
export function checkCurve(places: readonly Place[]): string[] {
  const problems: string[] = [];
  const ordered = [...places].sort((a, b) => a.venue.orderIndex - b.venue.orderIndex);
  const averages = ordered.map(place => [false, true].map(later => {
    const shifts = place.levels.filter(l => l.shiftNumber > OPENING_SHIFTS === later);
    return { now: mean(shifts.map(l => pressureNow(place, l))), target: mean(shifts.map(l => targetPressure(place.venue.orderIndex, l.shiftNumber))) };
  }));

  ordered.forEach((place, i) => {
    const { venue, levels } = place;
    if (!UPGRADE_LIST.some(u => u.availableVenues.includes(venue.id))) {
      problems.push(`${venue.name}: nothing can be bought here. Add '${venue.id}' to availableVenues in upgrades.ts.`);
    }
    averages[i].forEach(({ now, target }, half) => {
      const part = half ? 'shifts 11 and up' : 'the first ten shifts', off = now / target - 1;
      const change = `Multiply its ${half ? 'second' : 'first'} number in LOCATION_PATIENCE (difficulty.ts, 1 if missing) by ${(target / now).toFixed(2)}, or change its guests.`;
      // The very first shifts of the game are paced by hand for somebody new, so they only have a limit.
      if (off > ALLOWED.average && (venue.orderIndex || half)) problems.push(`${venue.name}: ${part} are ${percent(off)} too hard. ${change}`);
      else if (off < -ALLOWED.average && (venue.orderIndex || half)) problems.push(`${venue.name}: ${part} are ${percent(off)} too easy. ${change}`);
      const before = i > 0 && (half || ordered[i - 1].venue.orderIndex > 0) ? averages[i - 1][half].now : 0;
      if (!before) return;
      const least = venue.orderIndex > TOP_STEP ? .95 : 1;
      if (now < before * least) problems.push(`${venue.name}: ${part} are easier than at ${ordered[i - 1].venue.name}. ${change}`);
      if (now > before * ALLOWED.step) problems.push(`${venue.name}: ${part} are ${percent(now / before - 1)} harder than at ${ordered[i - 1].venue.name}, and the most allowed is ${percent(ALLOWED.step - 1)}. ${change}`);
    });
    for (const level of levels) {
      if (!venue.orderIndex && level.shiftNumber <= 5) continue;
      const off = pressureNow(place, level) / targetPressure(venue.orderIndex, level.shiftNumber) - 1;
      if (Math.abs(off) <= ALLOWED.shift) continue;
      problems.push(`${level.id} "${level.title}" is ${percent(off)} ${off > 0 ? 'harder' : 'easier'} than its place on the curve. ` +
        (off > 0 ? 'Take out a guest, a large group or a hazard, or leave more time between arrivals.' : 'Add a guest or a hazard, or bring arrivals closer together.'));
    }
  });
  return problems;
}

/** Shifts and locations that repeat another one. */
export function checkUnique(places: readonly Place[]): string[] {
  const problems: string[] = [];
  const owners = new Map<string, string>();
  places.forEach((place, i) => {
    const { venue, levels } = place, feature = place.feature ?? featureOf(venue);
    if (venue.orderIndex) {
      if (!feature) problems.push(`${venue.name}: has nothing of its own. Give it a feature in roomFeatures.ts.`);
      else if (owners.has(feature)) problems.push(`${venue.name}: shares its feature (${feature}) with ${owners.get(feature)}. Give it one of its own in roomFeatures.ts.`);
      if (feature) owners.set(feature, venue.name);
    }
    for (const other of places.slice(0, i)) {
      const same = levels.filter(l => other.levels.find(o => o.shiftNumber === l.shiftNumber)?.objective.type === l.objective.type).length;
      if (same > ALLOWED.sameGoals) problems.push(`${venue.name}: ${same} shifts have the same kind of goal as the same shift at ${other.venue.name}. Put the goals in a different order.`);
    }
  });
  const all = places.flatMap(p => p.levels.map(level => ({ level, guests: guestList(level) })));
  all.forEach(({ level, guests }, i) => {
    for (const other of all.slice(0, i)) {
      if (other.level.title === level.title) problems.push(`${level.id} has the same name as ${other.level.id}: "${level.title}". Rename one.`);
      if (other.level.objective.type !== level.objective.type) continue;
      const same = guests.filter((g, n) => g === other.guests[n]).length / Math.max(guests.length, other.guests.length);
      if (same > ALLOWED.sameGuests) problems.push(`${level.id} is a copy of ${other.level.id}: same goal, and ${percent(same)} of the guests in the same order. Change its lineup or its goal.`);
    }
  });
  return problems;
}
