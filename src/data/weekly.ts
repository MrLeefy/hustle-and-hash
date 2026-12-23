import type { BoostId, CustomerArchetypeId, LevelConfig, SaveData, SeatColor, VenueId, VenueUpgrades, WaveSpawnEntry, WeeklyRecord } from '../types';
import { CUSTOMER_ARCHETYPES } from './customers';
import { tablesForShift } from './layout';
import { guestUnlocked, VENUE_LIST } from './levels';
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
  /** Everyone is this guest, or else a mix of the guests the player has met. */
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

const EVERYONE: readonly CustomerArchetypeId[] = [
  'poppy', 'tilly', 'bruno', 'frankie', 'odo', 'gus', 'nook', 'marlowe', 'otto', 'leilani', 'wyatt', 'freya', 'roxie',
];
const serve = (target: number) => ({ type: 'serve_parties', target, label: 'Serve ' + target + ' dining parties' }) as const;

const TWISTS: readonly Twist[] = [
  { title: 'Coffee Craze', rules: 'Everyone wants coffee, and nothing else.', only: 'fizz', guests: 12, gapSec: 11, stars: 10800,
    goal: { type: 'serve_coffees', target: 14, label: 'Serve 14 coffees' } },
  { title: 'Big Table Night', rules: 'Every guest brings the whole gang.', mix: ['poppy', 'bruno', 'tilly', 'odo'], guests: 9, gapSec: 17, stars: 9600,
    size: i => (i % 3 === 2 ? 6 : 4), goal: serve(7) },
  { title: 'Zoom Zoom', rules: 'Dizzy runs twice as fast, and so do the arrivals.', guests: 14, gapSec: 9.5, stars: 11200, speed: 2, goal: serve(11) },
  { title: 'Dessert Party', rules: 'Every table wants dessert too.', guests: 10, gapSec: 14, stars: 8400, dessert: 'all',
    goal: { type: 'serve_snacks', target: 7, label: 'Serve 7 desserts' } },
  { title: 'Red and Blue', rules: 'Only two outfit colors in town. Match them all night.', guests: 11, gapSec: 12, stars: 9600, colors: 2,
    goal: { type: 'color_matches', target: 4, label: 'Get 4 Color-Match booth seatings' } },
  { title: 'Full Trays', rules: 'Dizzy carries four things at once. Guests arrive two by two.', guests: 12, gapSec: 12, stars: 8100, pairs: true,
    boosts: ['carry_four'], goal: serve(9) },
  { title: 'Sneaky Supper', rules: 'The room is full of Jinx. Tap him when he bolts!', only: 'jinx', guests: 11, gapSec: 12, stars: 10400, goal: serve(8) },
  { title: 'Lantern Night', rules: 'The power is out. Match the shapes instead of the colors.', guests: 10, gapSec: 12.5, stars: 7200, lightsOut: true, goal: serve(8) },
];
export const WEEKLY_TWISTS = TWISTS.map(t => t.title);

const TABLES = 6;
const COLORS: readonly SeatColor[] = ['red', 'blue', 'green', 'yellow', 'purple'];
const built = new Map<string, LevelConfig>();

/** How many locations past the first are open. Guests and rooms stay within them. */
export function weeklyStage(unlocked: readonly VenueId[]): number {
  const locked = VENUE_LIST.findIndex(v => !unlocked.includes(v.id));
  return locked < 0 ? VENUE_LIST.length - 1 : Math.max(0, locked - 1);
}

/** The same shift for everybody with the same locations open. Its id holds the
 * week and those locations, so opening another one can't change it halfway. */
export function weeklyShift(id: string): LevelConfig | undefined {
  const known = built.get(id);
  if (known) return known;
  const parts = /^weekly_(.{8})_(\d+)$/.exec(id);
  const week = parts && weekNumber(parts[1]);
  if (!parts || week === null) return undefined;
  const through = +parts[2];
  if (through >= VENUE_LIST.length || String(through) !== parts[2]) return undefined;
  const open = VENUE_LIST.slice(0, through + 1);
  const works = (t: Twist) => (!t.dessert || open.some(v => v.hasSnackStation)) && (!t.only || guestUnlocked(t.only, through));
  // A twist that can't run yet makes way for one from another month.
  const twist = [0, 4, 1, 2, 3, 5, 6, 7].map(n => TWISTS[(week + n) % TWISTS.length]).find(works)!;
  const rooms = twist.dessert ? open.filter(v => v.hasSnackStation) : open;
  // Move on a location each week, and one more each time round the list.
  const venue = rooms[(week + Math.floor(week / TWISTS.length)) % rooms.length];
  const cast = twist.only ? [twist.only] : (twist.mix ?? EVERYONE).filter(guest => guestUnlocked(guest, through));
  const step = cast.length % 3 ? 3 : 1;
  const biggest = Math.max(...tablesForShift(venue.id, TABLES).map(t => t.capacity));
  let time = 2;
  const waves = Array.from({ length: twist.guests }, (_, i): WaveSpawnEntry => {
    if (i) time += twist.pairs ? (i % 2 ? 1 : twist.gapSec * 2 - 1) : twist.gapSec + (i % 2 ? -1.5 : 1.5);
    const archetype = cast[(i * step + week) % cast.length];
    const { allowedPartySizes } = CUSTOMER_ARCHETYPES[archetype];
    const wanted = Math.min(biggest, twist.size?.(i) ?? (i % 4 === 2 ? 4 : 2));
    const partySize = Math.max(...allowedPartySizes.filter(size => size <= wanted));
    const color = COLORS[(i + Math.floor(i / 5) + (twist.colors ? 0 : week)) % (twist.colors ?? COLORS.length)];
    return {
      delaySec: time, archetype, partySize, colors: Array<SeatColor>(partySize).fill(color),
      requestsSnack: venue.hasSnackStation && !CUSTOMER_ARCHETYPES[archetype].coffeeOnly && (!!twist.dessert || i % 3 === 1),
    } as WaveSpawnEntry;
  });
  const level: LevelConfig = {
    id, venueId: venue.id, shiftNumber: 10, globalShiftIndex: 0, title: twist.title, tableCount: TABLES,
    isVipBossShift: false, shiftDurationSec: time + 13,
    starThresholds: [twist.stars * .4, twist.stars * .75, twist.stars],
    objective: twist.goal, allowedColors: COLORS.slice(0, twist.colors ?? COLORS.length),
    featuredArchetypes: [...new Set(waves.map(w => w.archetype))], waves,
    enableSpills: true, spillIntervalSec: 28,
    enableRocketBlasts: venue.hasRocketBlasts, rocketIntervalSec: venue.hasRocketBlasts ? 30 : 0,
    enableSnackOrders: venue.hasSnackStation, isPowerOutageShift: !!twist.lightsOut, jukeboxUnlockedByDefault: true,
    comicIntro: { speaker: 'waitress', headline: twist.title, line: twist.rules },
    weekly: { through, rules: twist.rules, speed: twist.speed ?? 1, boosts: twist.boosts ?? [] },
  };
  built.set(id, level);
  return level;
}

export const weeklyId = (unlocked: readonly VenueId[], date = new Date()) => 'weekly_' + isoWeek(date) + '_' + weeklyStage(unlocked);
export const weekOf = (id: string) => id.slice(7, 15);
export const weeklySeed = (id: string) => 4099 + (weekNumber(weekOf(id)) ?? 0) * 31;

/** Everyone gets at least a tuned-up kitchen. */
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
  const week = weekOf(levelId);
  const old = save.weekly;
  // A shift held over from an earlier week doesn't disturb this week's record.
  if (old && old.week > week) return { weekly: old, coins: 0 };
  const had = old?.week === week ? old : undefined;
  return {
    weekly: { week, best: Math.max(had?.best ?? 0, score), prize: !!had?.prize || won },
    coins: won && !had?.prize ? WEEKLY_COINS : 0,
  };
}
