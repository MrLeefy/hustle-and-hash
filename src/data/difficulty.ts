import type { LevelConfig, OutfitPerks, VenueId, VenueUpgrades } from '../types';
import { BASE_ACTION_POINTS as POINTS, COLOR_MATCH_BASE_POINTS, HEART_TIP_POINTS_PER_HEART } from './constants';
import { CUSTOMER_ARCHETYPES } from './customers';

type Shift = Pick<LevelConfig, 'id' | 'venueId' | 'shiftNumber'>;
type Goals = [number, number, number];

const isHard = (level: Pick<LevelConfig, 'id'>) => level.id.startsWith('extreme_');
/** Mastery and the weekly special set their own terms, whatever the player owns. */
const isFixed = (level: Pick<LevelConfig, 'id'>) => /^(mastery|weekly)_/.test(level.id);

/** What a shift is worth to an attentive player: the work, about 2.6 hearts of tips a head, and
 * some color matches. New shifts get fair star goals from their guest list alone. */
export function parScore(waves: LevelConfig['waves']): number {
  return waves.reduce((sum, { archetype, partySize, requestsSnack }) => {
    const guest = CUSTOMER_ARCHETYPES[archetype];
    const courses = guest.isVip ? 2 : guest.defaultCourses;
    const work = courses * (guest.coffeeOnly ? POINTS.DELIVER_DRINK_OR_DESSERT : POINTS.TAKE_ORDER + POINTS.DELIVER_FOOD) +
      POINTS.PICK_UP_CHECK + POINTS.CLEAR_DISHES + (requestsSnack ? POINTS.DELIVER_DRINK_OR_DESSERT : 0);
    return sum + .9 * work + 2.6 * HEART_TIP_POINTS_PER_HEART * guest.tipMultiplier * partySize + 1.25 * COLOR_MATCH_BASE_POINTS * partySize;
  }, 0);
}

export const SHIFTS_PER_LOCATION = 30;

/** The share of par each star asks for, by location order (from 0) and shift. */
export function goalShares(order: number, shift: number): Goals {
  // By the end of the first location most players wear something that helps, and it keeps helping.
  const dressed = Math.min(1, (order * SHIFTS_PER_LOCATION + shift) / 40);
  const three = .85 + .07 * dressed + .01 * order;
  return [.42, .76 * three, three];
}

export function levelGoals(waves: LevelConfig['waves'], order: number, shift: number): Goals {
  const par = parScore(waves);
  return goalShares(order, shift).map(share => Math.round(par * share / 50) * 50) as Goals;
}

/** Hard wants a better evening for a win, and a little more for each star after it. */
export function hardGoals([one, two, three]: Goals): Goals {
  return [one + HARD_WIN * (three - one), two + .1 * (three - two), three * 1.01].map(goal => Math.ceil(goal / 50) * 50) as Goals;
}

// A faster grill helps little until Dizzy can keep up, and the other way round.
const serviceTier = (owned: VenueUpgrades) => Math.min(owned.stove_grill, owned.waitress_shoes);

// Percent added to the two and three star goals, by tier. Booths raise tips on their own;
// shoes only score much more once the booths pay well too. Set so no single buy costs stars.
const BOOTH_GOAL = [0, 3, 6, 10];
const SHOES_GOAL = [0, 2, 4, 5];

/** The score for each star. The first never moves, so an upgrade can't make a shift harder to win. */
export function starGoals(level: Shift & Pick<LevelConfig, 'starThresholds'>, owned: VenueUpgrades): Goals {
  const [one, two, three] = level.starThresholds;
  const booths = owned.plush_booths;
  if (isFixed(level) || !booths) return [one, two, three];
  const pct = BOOTH_GOAL[booths] + SHOES_GOAL[Math.min(booths, owned.waitress_shoes)];
  const raise = (goal: number) => Math.round(goal * (1 + pct / 100) / 50) * 50;
  return [one, raise(two), raise(three)];
}

// Clothes that speed Dizzy up bring guests a little sooner too, by far less than they save her.
const quickOutfit = ({ speedBonusPct = 0, serviceSpeedPct = 0 }: OutfitPerks) =>
  Math.min(.08, (speedBonusPct + serviceSpeedPct / 3) * .0025);

/** Hard brings the same guests in a shorter evening, whatever the player owns. */
export const HARD_PACE = 1.15;

/** Guests come a little sooner once the kitchen and Dizzy can both keep up. */
export function arrivalPace(level: Shift, owned: VenueUpgrades, perks: OutfitPerks = {}): number {
  if (isFixed(level)) return 1;
  return (isHard(level) ? HARD_PACE : 1) * (1 + .06 * serviceTier(owned) + quickOutfit(perks));
}

/** Hard asks for this share of the way from a win to three stars before it counts as a win. */
export const HARD_WIN = .32;
/** How much faster hearts drain on Hard, on top of losing the group with its first empty meter. */
export const HARD_PATIENCE_LOSS = 1.6;

// Patience lost after 0, 1, 2... losses in a row.
const COMEBACK = [1, 1, .8, .65, .5];

/** Guests on a Story shift wait longer once it has been lost twice, until it is won. */
export function comebackEase(level: Shift, losses = 0): number {
  if (isHard(level) || isFixed(level)) return 1;
  return COMEBACK[Math.max(0, Math.min(COMEBACK.length - 1, Math.floor(losses) || 0))];
}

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
