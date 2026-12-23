import type { LevelConfig, VenueId, VenueUpgrades } from '../types';

type Shift = Pick<LevelConfig, 'id' | 'venueId' | 'shiftNumber'>;
type Goals = [number, number, number];

const isHard = (level: Pick<LevelConfig, 'id'>) => level.id.startsWith('extreme_');
/** Mastery and the weekly special set their own terms, whatever the player owns. */
const isFixed = (level: Pick<LevelConfig, 'id'>) => /^(mastery|weekly)_/.test(level.id);

// A faster grill helps little until Dizzy can keep up, and the other way round.
const serviceTier = (owned: VenueUpgrades) => Math.min(owned.stove_grill, owned.waitress_shoes);

// Percent added to the two and three star goals, by tier. Booths raise tips on their own;
// shoes only score much more once the booths pay well too. Set so no single buy costs stars.
const BOOTH_GOAL = [0, 3, 7, 12];
const SHOES_GOAL = [0, 2, 4, 6];

/** The score for each star. The first never moves, so an upgrade can't make a shift harder to win. */
export function starGoals(level: Shift & Pick<LevelConfig, 'starThresholds'>, owned: VenueUpgrades): Goals {
  const [one, two, three] = level.starThresholds;
  const booths = owned.plush_booths;
  if (isFixed(level) || !booths) return [one, two, three];
  const pct = BOOTH_GOAL[booths] + SHOES_GOAL[Math.min(booths, owned.waitress_shoes)];
  const raise = (goal: number) => Math.round(goal * (1 + pct / 100) / 50) * 50;
  return [one, raise(two), raise(three)];
}

/** Guests come a little sooner once the kitchen and Dizzy can both keep up. */
export function arrivalPace(level: Shift, owned: VenueUpgrades): number {
  if (isFixed(level)) return 1;
  return 1 + .04 * serviceTier(owned);
}

/** How much faster hearts drain on Hard, on top of losing the group with its first empty meter. */
export const HARD_PATIENCE_LOSS = 1.3;

/** Bram is quicker on the first three shifts, so a new player isn't left waiting. */
export function openingCookSpeed(level: Shift): number {
  return !isHard(level) && !isFixed(level) && level.venueId === 'hustle_hash' && level.shiftNumber <= 3 ? 1.35 : 1;
}

export const OPENING_SHIFTS_EASED = 10;
/** Lagoon and Moonbase bring in tarts, menus and rockets all at once, so guests wait longer at first.
 * Rusty Spur keeps an even slope to the last three. */
const OPENING_PATIENCE: Partial<Record<VenueId, number>> = { lagoon_luau: .55, moonbase_malt: .65, rusty_spur: 1.2 };

export function openingPatience(level: Shift): number {
  return level.shiftNumber <= OPENING_SHIFTS_EASED && !isFixed(level) ? OPENING_PATIENCE[level.venueId] ?? 1 : 1;
}
