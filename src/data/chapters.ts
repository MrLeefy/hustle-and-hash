import type { CustomerArchetypeId, LevelConfig, SeatColor, VenueConfig, VenueId, WaveSpawnEntry } from '../types';
import { CUSTOMER_ARCHETYPES } from './customers';
import { tableCountForShift } from './layout';
import { roadTrip, type Goal, type ShiftPlan } from './roadTrip';

// Each row defines one service in the first three restaurants. The sequence of
// letters is the actual guest list, including a quieter window for VIPs.
const guests = {
  P: 'poppy', T: 'tilly', B: 'bruno', F: 'fizz', J: 'jinx',
  O: 'odo', M: 'marlowe', S: 'mopsy', D: 'dahlia', G: 'gus', A: 'otto', N: 'nook',
} as const;
type Service = [string, string, string, Goal, number, string];

const services: Service[] = [
  // 6–10 · fifth booth
  ['Window Seats', 'A Pier for Two', 'Observation Deck', 'serve', 7, 'PTFBOJPTF'],
  ['Bottomless Cup', 'Island Roast', 'Rocket Fuel', 'coffee', 4, 'FPBTFPJFTB'],
  ['Cherry Checkers', 'Coral Colors', 'Star Patterns', 'match', 3, 'PTBPFTPJTB'],
  ['Pie Social', 'Tart Cart', 'Parfait Parade', 'special', 3, 'TPMBFPTJOFP'],
  ['The Second Review', 'Flashbulb Friday', 'Encore in Orbit', 'vip', 2, 'PFVBTJPTFOP'],
  // 11–15 · sixth booth
  ['Saturday Brunch', 'Big Kahuna Lunch', 'Launch Party', 'serve', 8, 'PTBOFPMBTJF'],
  ['Two at a Time', 'Twin Tides', 'Double Stars', 'chain', 2, 'PPTTBBFFPPTT'],
  ['Clean Sweep', 'Sea Foam', 'Meteor Shower', 'tidy', 3, 'TBFJOPTMFJBP'],
  ['Sundae Stripes', 'Palm Prints', 'Lunar Eclipse', 'match', 3, 'PTBTPTFPTBFP'],
  ['Regulars Only', 'Beach Club', 'Smooth Landing', 'perfect', 0, 'PFTBPFTBPFT'],
  // 16–20 · alternating rushes
  ['Midnight Brew', 'Cold Brew Cove', 'Zero Gravity Joe', 'coffee', 6, 'PFTBFFOJTPFBF'],
  ['Cruise Night', 'Sunset Cruise', 'Shuttle Stop', 'serve', 10, 'TBOPFJTBPOMTF'],
  ['Counter Classics', 'Tiki Tasters', 'Cosmic Cones', 'special', 4, 'BTMFPOTJBFTPO'],
  ['Red Velvet', 'Sunset Stripes', 'Solar Flare', 'match', 4, 'PTBPTJPTBPTFPF'],
  ['Front Page News', 'Island Premiere', 'Stadium Lights', 'vip', 2, 'TFVPBOFJTPMFB'],
  // 21–25 · four new two-tops along the lower aisle
  ['Lucky Seven', 'Seven Seas', 'Seven Satellites', 'serve', 10, 'PFTBOTPJFPMBTJ'],
  ['Three in a Row', 'Triple Wave', 'Triple Orbit', 'chain', 3, 'PPPTTTBBBFFFPPP'],
  ['Drip Patrol', 'Splash Zone', 'Asteroid Alley', 'tidy', 4, 'TBOFJTPBMOTFJP'],
  ['Team Colors', 'Reef Rainbow', 'Northern Lights', 'match', 4, 'PTBPTBPTBFPTBPF'],
  ['Five Star Service', 'Paradise Found', 'Safe Passage', 'perfect', 0, 'PTFBOPTFBPTFOP'],
  // 26–30 · final rush
  ['Breakfast Club', 'Morning Surf', 'First Light', 'coffee', 7, 'FTPFBFTJPFTOFBP'],
  ['Blue Plate Special', 'Festival Feast', 'Meteor Melts', 'special', 5, 'BPTFOJMTPFBOPTF'],
  ['Parade Day', 'Regatta Day', 'Fleet Week', 'serve', 12, 'TPBOFJTPBFMOPFTJ'],
  ['Neon Nights', 'Lantern Festival', 'Lights Out', 'match', 5, 'PTBPTBFPTBPTBFPF'],
  ['The Golden Fork', 'Queen of the Cove', 'The Final Encore', 'vip', 2, 'PFVBTJOFTMBPTFJO'],
];

const palette: SeatColor[] = ['red', 'blue', 'green', 'yellow', 'purple'];
// Palette offsets in arrival order. Stagger returns across service rounds so
// the same table won't automatically line up with the same color every time.
const floorColors: Record<number, readonly number[]> = {
  4: [0, 1, 2, 3, 2, 1, 3, 0, 2, 0, 1],
  5: [0, 1, 2, 3, 4, 3, 0, 1, 4, 2, 0],
  6: [0, 1, 2, 3, 4, 3, 0, 4, 1, 2, 1, 2, 4],
  7: [0, 1, 2, 3, 4, 2, 0, 1, 4, 3, 1, 0, 4, 3, 2, 4],
};
// Color objectives use their own order to account for the scripted large
// parties and the time it takes to clear a matching booth for another group.
const challengeColors: Partial<Record<number, readonly number[]>> = {
  8: [0, 1, 2, 3, 4, 3, 1, 0, 2, 4],
  14: [0, 1, 2, 3, 4, 1, 4, 0, 3, 2, 3, 0],
  19: [0, 1, 2, 3, 4, 0, 1, 4, 3, 2, 1, 0, 2, 4],
  24: [0, 1, 2, 3, 2, 3, 1, 0, 4, 3, 1, 2, 1, 3, 2],
  29: [0, 1, 2, 3, 1, 3, 2, 4, 0, 2, 3, 1, 4, 1, 0, 3],
};

// With service at the open ends, the first matching booth can still be
// occupied when its color returns. Trade two arrivals' colors on these
// floors, keeping the same palette, party order, arrival times and goals.
const returnSwaps: Partial<Record<VenueId, Record<number, [number, number]>>> = {
  hustle_hash: { 27: [11, 12] },
  lagoon_luau: { 27: [11, 12] },
  moonbase_malt: { 10: [5, 6], 12: [7, 8] },
  rusty_spur: { 10: [5, 6], 12: [7, 8], 28: [11, 12] },
  hollywood: { 7: [8, 9], 18: [7, 8], 27: [7, 8], 28: [11, 12] },
};
const regulars: CustomerArchetypeId[][] = [
  ['tilly', 'poppy', 'bruno'],
  ['odo', 'marlowe', 'mopsy'],
  ['gus', 'otto', 'nook'],
];

export function extraShifts(venue: VenueConfig, vip: CustomerArchetypeId): LevelConfig[] {
  const v = venue.orderIndex;
  const itinerary = roadTrip[venue.id];
  const plan: ShiftPlan[] = itinerary ?? services.map(([diner, lagoon, moon, goal, target, lineup]) =>
    [[diner, lagoon, moon][v], goal, target, lineup]);
  return plan.map(([title, goal, target, lineup], offset) => {
    const n = offset + (itinerary ? 1 : 6);
    const tableCount = tableCountForShift(n);
    // Keep return colors in reach with the smaller cast before Moonbase
    // opens, including when Kai occupies a booth for three courses.
    const colors = venue.id === 'lagoon_luau' && n === 6
      ? [4, 1, 2, 3, 0, 1, 2, 3, 4]
      : venue.id === 'hustle_hash' && n === 29
      ? [0, 1, 2, 3, 1, 0, 2, 3, 4, 2, 3, 1, 4, 1, 0, 3]
      : (venue.id === 'lagoon_luau' || venue.id === 'frostbite') && n === 16
      ? [0, 1, 2, 3, 4, 3, 1, 2, 3, 0, 1, 2, 4]
      : [...(challengeColors[n] ?? floorColors[tableCount])];
    const swap = returnSwaps[venue.id]?.[n];
    if (swap) {
      const [a, b] = swap;
      [colors[a], colors[b]] = [colors[b], colors[a]];
    }
    const boss = goal === 'vip';
    const hearts = v && n <= 10 ? 1 : target;
    const blackout = v === 2 && (n === 14 || n === 29);
    const count = lineup.length;
    const rockets = v === 2 && (goal === 'tidy' || n % 3 === 0 || boss);
    const snacks = v > 0 && (goal === 'special' || n % 2 === 1);
    const spills = goal === 'tidy' || (n % 2 === 0 && goal !== 'perfect') || (goal === 'special' && !v);
    const interval = Math.max(8, 14 - Math.floor((n - 5) / 4));
    const waves: WaveSpawnEntry[] = [];
    let time = 2;
    let snackIndex = 0;
    for (const [i, code] of Array.from(lineup).entries()) {
      let archetype: CustomerArchetypeId = code === 'V' ? vip : guests[code as keyof typeof guests];
      if (!itinerary && (code === 'O' || code === 'M')) archetype = regulars[v][(i + n) % 3];
      if (!itinerary && v && code === 'B' && goal !== 'match') archetype = v === 1 ? 'dahlia' : 'otto';
      const guest = CUSTOMER_ARCHETYPES[archetype];
      const partySize = code === 'B' && guest.allowedPartySizes.includes(4)
        ? (v && i % 2 && guest.allowedPartySizes.includes(6) ? 6 : 4) : 2;
      const color = palette[(colors[i % colors.length] + n + v) % palette.length];
      const requestsSnack = snacks && !guest.coffeeOnly && !guest.isVip &&
        (goal === 'special' ? snackIndex++ % 3 !== 2 : snackIndex++ % 3 === 0);
      if (i) {
        // Pairs arrive together with a pause to post tickets. VIPs get a
        // full cooking interval before another order joins the kitchen.
        const stagger = goal === 'chain' ? (i % 3 === 0 ? 8 : -4) : (i % 2 ? -2 : 2);
        // Coach arrivals, ski-lift groups and cinema intermissions have a
        // different cadence, with a recovery gap after each small rush.
        const rhythm = v === 3 ? [-3, -1, 4] : v === 4 ? [-3, 3] : [-2, -2, -1, 5];
        const beat = itinerary && goal !== 'chain' && goal !== 'match' ? rhythm[(i - 1) % rhythm.length] : stagger;
        time += interval + beat + (boss && i === 3 ? 13 : 0);
      }
      waves.push({ delaySec: time, archetype, partySize, colors: Array<SeatColor>(partySize).fill(color), requestsSnack });
    }
    const objective: LevelConfig['objective'] = (() => {
      switch (goal) {
        case 'serve': return { type: 'serve_parties', target, label: 'Serve ' + target + ' dining parties' };
        case 'coffee': return { type: 'serve_coffees', target, label: 'Serve ' + target + ' coffees' };
        case 'chain': return { type: 'action_chain', target, label: 'Chain ' + target + ' matching actions' };
        case 'match': return { type: 'color_matches', target, label: 'Get ' + target + ' Color-Match booth seatings' };
        case 'perfect': return { type: 'no_walkouts', target, label: 'Finish without a walkout' };
        // Away from home the first critics are easier to please.
        case 'vip': return { type: 'satisfy_vip', target: hearts, vipArchetype: vip,
          label: 'Finish with ' + hearts + (hearts === 1 ? '+ VIP heart' : '+ VIP hearts') };
        case 'special':
          if (snacks) return { type: 'serve_snacks', target, label: 'Serve ' + target + ' desserts' };
          return { type: 'clean_spills', target, label: 'Clean up ' + target + ' floor messes' };
        case 'tidy':
          return rockets ? { type: 'shield_rockets', target, label: 'Shield ' + target + ' rocket blasts' }
            : { type: 'clean_spills', target, label: 'Clean up ' + target + ' floor messes' };
      }
    })();
    const roster = Array.from(new Set(waves.map(w => w.archetype)));
    const tips: Record<Goal, string> = {
      serve: 'Seat pairs in small booths first. Save the big booths for larger groups.',
      chain: 'Try taking several orders in a row before visiting the wheel.',
      coffee: 'Fizz asks for two rounds. Bring a second cup before moving on.',
      match: 'Let a group wait in line until a booth in their color is free. Each match gives a heart back.',
      perfect: 'Watch the hearts in line and use the jukebox before anyone gets impatient.',
      vip: CUSTOMER_ARCHETYPES[vip].description,
      special: snacks ? 'Look for dessert bubbles and tap the snack counter for a treat.' : 'Tap a spill to clean it, or let Moppo help.',
      tidy: rockets ? 'Tap a rocket warning to protect the booth before impact.' : 'Clean up spills, food and litter before nearby guests lose patience.',
    };
    return {
      id: venue.id + '_' + n, venueId: venue.id, shiftNumber: n, globalShiftIndex: v * 30 + n,
      title, tableCount, isVipBossShift: boss, shiftDurationSec: time + 13,
      starThresholds: [count * 375, count * 580, count * (v ? 760 : 700)],
      objective, allowedColors: [...palette], featuredArchetypes: roster, waves,
      enableSpills: spills, spillIntervalSec: spills ? (n >= 21 ? 20 : 24) : 0,
      enableRocketBlasts: rockets, rocketIntervalSec: rockets ? 23 : 0,
      enableSnackOrders: snacks, isPowerOutageShift: blackout, jukeboxUnlockedByDefault: true,
      comicIntro: { speaker: boss ? 'chef' : 'waitress', headline: title,
        line: tips[goal], highlightArchetype: boss ? vip : roster[0] },
    };
  });
}
