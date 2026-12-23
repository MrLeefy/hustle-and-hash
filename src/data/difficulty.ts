import type { LevelConfig, LevelProgress, OutfitPerks, VenueId, VenueUpgrades } from '../types';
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

/** Locations stop getting harder after this many steps, since the best upgrades run out too. */
export const TOP_STEP = 8;

/** The share of par each star asks for, by location order (from 0) and shift. */
export function goalShares(order: number, shift: number): Goals {
  // By the second location most players have found their feet, so three stars ask a little more.
  // The sixth booth brings more guests before most players can keep up, so goals ease around shift 14.
  const settling = .06 * Math.max(0, 1 - Math.abs(shift - 14) / 9);
  const three = (order ? .885 : .86) + .005 * Math.min(order, TOP_STEP) - settling;
  return [.42, .76 * three, three];
}

export function levelGoals(waves: LevelConfig['waves'], order: number, shift: number): Goals {
  const par = parScore(waves);
  return goalShares(order, shift).map(share => Math.round(par * share / 50) * 50) as Goals;
}

/** Hard wants a better evening for a win, and a little more for each star after it. The first
 * location asks for more, since hearts drain slowest there. */
export function hardGoals([one, two, three]: Goals, order: number): Goals {
  return [one + HARD_WIN * (three - one), two + .35 * (three - two), three * (order ? 1.01 : 1.06)].map(goal => Math.ceil(goal / 50) * 50) as Goals;
}

// A faster grill helps little until Dizzy can keep up, and the other way round.
const serviceTier = (owned: VenueUpgrades) => Math.min(owned.stove_grill, owned.waitress_shoes);

// Percent added to the two and three star goals, by tier. Booths raise tips on their own, and the
// helper saves Dizzy the mopping;
// shoes only score much more once the booths pay well too. Set so no single buy costs stars.
const BOOTH_GOAL = [0, 3, 7, 11];
const SHOES_GOAL = [0, 2, 4, 5];
const HELPER_GOAL = 3;

// Clothes that earn points raise the same two goals, by well under what they add to the score.
const outfitGoal = ({ tipBonusPct = 0, comboBonusPct = 0, colorBonusPct = 0, patienceDecayReductionPct = 0 }: OutfitPerks) =>
  .4 * tipBonusPct + .04 * (comboBonusPct + colorBonusPct) + .15 * patienceDecayReductionPct;

/** The score for each star. The first never moves, so an upgrade can't make a shift harder to win. */
export function starGoals(level: Shift & Pick<LevelConfig, 'starThresholds'>, owned: VenueUpgrades, perks: OutfitPerks = {}): Goals {
  const [one, two, three] = level.starThresholds;
  if (isFixed(level)) return [one, two, three];
  const booths = owned.plush_booths;
  const pct = BOOTH_GOAL[booths] + SHOES_GOAL[Math.min(booths, owned.waitress_shoes)] +
    (owned.venue_helper ? HELPER_GOAL : 0) + outfitGoal(perks);
  if (!pct) return [one, two, three];
  const raise = (goal: number) => Math.round(goal * (1 + pct / 100) / 50) * 50;
  return [one, raise(two), raise(three)];
}

// Clothes that speed Dizzy up bring guests a little sooner too, by far less than they save her.
const quickOutfit = ({ speedBonusPct = 0, serviceSpeedPct = 0 }: OutfitPerks) =>
  Math.min(.08, (speedBonusPct + serviceSpeedPct / 3) * .0025);

/** Hard brings the same guests in a shorter evening, whatever the player owns. */
export const HARD_PACE = 1.3;

/** Guests come a little sooner once the kitchen and Dizzy can both keep up, and more so on Hard. */
export function arrivalPace(level: Shift, owned: VenueUpgrades, perks: OutfitPerks = {}): number {
  if (isFixed(level)) return 1;
  return (isHard(level) ? HARD_PACE : 1) * (1 + (isHard(level) ? .09 : .06) * serviceTier(owned) + quickOutfit(perks));
}

/** Hard asks for this share of the way from a win to three stars before it counts as a win. */
export const HARD_WIN = .45;
/** How much faster hearts drain on Hard, on top of losing the group with its first empty meter. */
export const HARD_PATIENCE_LOSS = 1.6;

// Patience lost after 0, 1, 2... losses in a row.
const COMEBACK = [1, 1, .8, .65, .5, .4];

/** Guests on a Story shift wait longer once it has been lost twice, until it is won. */
export function comebackEase(level: Shift, losses = 0): number {
  if (isHard(level) || isFixed(level)) return 1;
  return COMEBACK[Math.max(0, Math.min(COMEBACK.length - 1, Math.floor(losses) || 0))];
}

/** Losses since the shift was unlocked. A win ends the help for good. */
export const lossesOn = (record?: Pick<LevelProgress, 'completed' | 'timesPlayed'>) =>
  record && !record.completed ? record.timesPlayed : 0;

/** From the fourth try a Story goal asks for one less, so a critic or a color can't stop anybody. */
export function comebackGoal(level: Shift & Pick<LevelConfig, 'objective'>, losses = 0): LevelConfig['objective'] {
  const goal = level.objective;
  if (losses < 3 || goal.target < (goal.type === 'satisfy_vip' ? 2 : 3) || comebackEase(level, losses) === 1) return goal;
  const label = goal.label.replace(String(goal.target), String(goal.target - 1));
  return { ...goal, target: goal.target - 1, label: goal.target === 2 ? label.replace(/hearts$/, 'heart') : label };
}

/** Bram is quicker on the first three shifts, so a new player isn't left waiting. */
export function openingCookSpeed(level: Shift): number {
  return !isHard(level) && !isFixed(level) && level.venueId === 'hustle_hash' && level.shiftNumber <= 3 ? 1.35 : 1;
}

export const OPENING_SHIFTS_EASED = 10;
/** How fast hearts drain in the first ten shifts of a location and in the rest, on top of the
 * step each location adds. It evens out what the guests, menu and hazards make harder or easier.
 * The balance check says which way to move a number when a location is off the curve. */
const LOCATION_PATIENCE: Partial<Record<VenueId, readonly [firstTen: number, later: number]>> = {
  lagoon_luau: [.7, 1.07], moonbase_malt: [.67, 1], rusty_spur: [.95, 1.07], frostbite: [1, 1.1], hollywood: [.87, 1],
};

export function locationPatience(level: Shift): number {
  if (isFixed(level)) return 1;
  return LOCATION_PATIENCE[level.venueId]?.[level.shiftNumber <= OPENING_SHIFTS_EASED ? 0 : 1] ?? 1;
}
