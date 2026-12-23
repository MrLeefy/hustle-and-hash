import type { BoostId, CustomerArchetypeId, LevelConfig, SaveData, SeatColor, VenueUpgrades, WaveSpawnEntry, WeeklyRecord } from '../types';
import { CUSTOMER_ARCHETYPES } from './customers';
import { VENUE_LIST, VENUES } from './levels';
import { DEFAULT_VENUE_UPGRADES, UPGRADE_LIST } from './upgrades';

export const WEEKLY_COINS = 150;
export const WEEKLY_AFTER = 'hustle_hash_5';

const DAY = 86400000;
/** Monday, 5 January 1970, in days. */
const FIRST_MONDAY = 4;

/** The player's own ISO week, such as 2026-W52. It turns over at midnight before Monday. */
export function isoWeek(date = new Date()): string {
  const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY;
  // A week belongs to the year that holds its Thursday.
  const thursday = day - ((day - FIRST_MONDAY) % 7) + 3;
  const year = new Date(thursday * DAY).getUTCFullYear();
  const week = Math.floor((thursday - Date.UTC(year, 0, 1) / DAY) / 7) + 1;
  return year + '-W' + String(week).padStart(2, '0');
}

/** Weeks since 1970, or null for a week that doesn't exist. */
function weekNumber(week: string): number | null {
  const parts = /^(20\d\d)-W(\d\d)$/.exec(week);
  if (!parts) return null;
  const jan4 = Date.UTC(+parts[1], 0, 4) / DAY;
  const monday = jan4 - ((jan4 - FIRST_MONDAY) % 7) + (+parts[2] - 1) * 7;
  const at = new Date(monday * DAY);
  return isoWeek(new Date(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate())) === week
    ? (monday - FIRST_MONDAY) / 7 : null;
}

interface Twist {
  title: string;
  rules: string;
  goal: LevelConfig['objective'];
  guests: number;
  gapSec: number;
  /** The score for three stars. */
  stars: number;
  /** Everyone is this guest, or else a mix from the whole town. */
  only?: CustomerArchetypeId;
  mix?: readonly CustomerArchetypeId[];
  size?: (i: number) => number;
  colors?: number;
  dessert?: 'all';
  lightsOut?: boolean;
  pairs?: boolean;
  speed?: number;
  boosts?: readonly BoostId[];
}

const EVERYONE: readonly CustomerArchetypeId[] = ['poppy', 'tilly', 'bruno', 'odo', 'gus', 'nook', 'marlowe', 'otto'];
const serve = (target: number) => ({ type: 'serve_parties', target, label: 'Serve ' + target + ' dining parties' }) as const;

const TWISTS: readonly Twist[] = [
  { title: 'Coffee Craze', rules: 'Everyone wants coffee, and nothing else.', only: 'fizz', guests: 12, gapSec: 11, stars: 10800,
    goal: { type: 'serve_coffees', target: 14, label: 'Serve 14 coffees' } },
  { title: 'Big Table Night', rules: 'Every guest brings the whole gang.', mix: ['poppy', 'bruno', 'tilly', 'odo'], guests: 9, gapSec: 17, stars: 9600,
    size: i => (i % 3 === 2 ? 6 : 4), goal: serve(7) },
  { title: 'Zoom Zoom', rules: 'Dizzy runs twice as fast, and so do the arrivals.', guests: 14, gapSec: 9.5, stars: 11200, speed: 2, goal: serve(11) },
  { title: 'Dessert Party', rules: 'Every table wants dessert too.', guests: 10, gapSec: 14, stars: 9100, dessert: 'all',
    goal: { type: 'serve_snacks', target: 7, label: 'Serve 7 desserts' } },
  { title: 'Red and Blue', rules: 'Only two outfit colors in town. Match them all night.', guests: 11, gapSec: 12, stars: 9600, colors: 2,
    goal: { type: 'color_matches', target: 4, label: 'Get 4 Color-Match booth seatings' } },
  { title: 'Full Trays', rules: 'Dizzy carries four things at once. Guests arrive two by two.', guests: 12, gapSec: 12, stars: 8800, pairs: true,
    boosts: ['carry_four'], goal: serve(9) },
  { title: 'Sneaky Supper', rules: 'The room is full of Jinx. Tap him when he bolts!', only: 'jinx', guests: 11, gapSec: 12, stars: 10400, goal: serve(8) },
  { title: 'Lantern Night', rules: 'The power is out. Match the shapes instead of the colors.', guests: 10, gapSec: 12.5, stars: 7800, lightsOut: true, goal: serve(8) },
];
export const WEEKLY_TWISTS = TWISTS.map(t => t.title);

const COLORS: readonly SeatColor[] = ['red', 'blue', 'green', 'yellow', 'purple'];
const built = new Map<string, LevelConfig>();

/** The same shift for everybody, worked out from its week alone. */
export function weeklyShift(id: string): LevelConfig | undefined {
  if (!id.startsWith('weekly_')) return undefined;
  const known = built.get(id);
  if (known) return known;
  const week = weekNumber(id.slice(7));
  if (week === null) return undefined;
  const twist = TWISTS[week % TWISTS.length];
  // Move on a location each week, and one more each time round the list.
  let venue = VENUE_LIST[(week + Math.floor(week / TWISTS.length)) % VENUE_LIST.length];
  if (twist.dessert && !venue.hasSnackStation) venue = VENUES.lagoon_luau;
  const cast = twist.only ? [twist.only] : twist.mix ?? EVERYONE;
  let time = 2;
  const waves = Array.from({ length: twist.guests }, (_, i): WaveSpawnEntry => {
    if (i) time += twist.pairs ? (i % 2 ? 1 : twist.gapSec * 2 - 1) : twist.gapSec + (i % 2 ? -1.5 : 1.5);
    const archetype = cast[(i * 3 + week) % cast.length];
    const { allowedPartySizes } = CUSTOMER_ARCHETYPES[archetype];
    const wanted = twist.size?.(i) ?? (i % 4 === 2 ? 4 : 2);
    const partySize = allowedPartySizes.includes(wanted as never) ? wanted : allowedPartySizes.includes(4) && wanted > 4 ? 4 : 2;
    const color = COLORS[(i + Math.floor(i / 5) + (twist.colors ? 0 : week)) % (twist.colors ?? COLORS.length)];
    return {
      delaySec: time, archetype, partySize, colors: Array<SeatColor>(partySize).fill(color),
      requestsSnack: venue.hasSnackStation && !CUSTOMER_ARCHETYPES[archetype].coffeeOnly && (!!twist.dessert || i % 3 === 1),
    } as WaveSpawnEntry;
  });
  const level: LevelConfig = {
    id, venueId: venue.id, shiftNumber: 10, globalShiftIndex: 0, title: twist.title, tableCount: 6,
    isVipBossShift: false, shiftDurationSec: time + 13,
    starThresholds: [twist.stars * .4, twist.stars * .75, twist.stars],
    objective: twist.goal, allowedColors: COLORS.slice(0, twist.colors ?? COLORS.length),
    featuredArchetypes: [...new Set(waves.map(w => w.archetype))], waves,
    enableSpills: true, spillIntervalSec: 28,
    enableRocketBlasts: venue.hasRocketBlasts, rocketIntervalSec: venue.hasRocketBlasts ? 30 : 0,
    enableSnackOrders: venue.hasSnackStation, isPowerOutageShift: !!twist.lightsOut, jukeboxUnlockedByDefault: true,
    comicIntro: { speaker: 'waitress', headline: twist.title, line: twist.rules },
    weekly: { rules: twist.rules, speed: twist.speed ?? 1, boosts: twist.boosts ?? [] },
  };
  built.set(id, level);
  return level;
}

export const weeklyId = (date = new Date()) => 'weekly_' + isoWeek(date);
export const weeklySeed = (id: string) => 4099 + (weekNumber(id.slice(7)) ?? 0) * 31;

/** Everyone gets at least a tuned-up kitchen, also where they haven't been yet. */
export function weeklyUpgrades(own: VenueUpgrades): VenueUpgrades {
  return Object.fromEntries(UPGRADE_LIST.map(({ id }) =>
    [id, Math.max(own[id] ?? DEFAULT_VENUE_UPGRADES[id] ?? 0, id === 'venue_helper' ? 0 : 1)])) as unknown as VenueUpgrades;
}

export function cleanWeekly(raw: unknown): WeeklyRecord | undefined {
  const { week, best, prize } = (raw ?? {}) as Partial<WeeklyRecord>;
  if (typeof week !== 'string' || weekNumber(week) === null || !Number.isSafeInteger(best) || best! < 0) return;
  return { week, best: best!, prize: prize === true };
}

export function mergeWeekly(a: WeeklyRecord | undefined, b: WeeklyRecord | undefined): WeeklyRecord | undefined {
  if (!a || !b) return a ?? b;
  if (a.week !== b.week) return a.week > b.week ? a : b;
  return { week: a.week, best: Math.max(a.best, b.best), prize: a.prize || b.prize };
}

/** The record after a finished weekly shift, and the coins its first win of the week brings. */
export function finishWeekly(save: Pick<SaveData, 'weekly'>, levelId: string, score: number, won: boolean) {
  const week = levelId.slice(7);
  const old = save.weekly;
  // A shift held over from an earlier week doesn't disturb this week's record.
  if (old && old.week > week) return { weekly: old, coins: 0 };
  const had = old?.week === week ? old : undefined;
  return {
    weekly: { week, best: Math.max(had?.best ?? 0, score), prize: !!had?.prize || won },
    coins: won && !had?.prize ? WEEKLY_COINS : 0,
  };
}
