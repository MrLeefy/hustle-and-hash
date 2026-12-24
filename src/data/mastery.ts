import type { CustomerArchetypeId, LevelConfig, LevelObjectiveConfig, WaveSpawnEntry } from '../types';

type Goal = 'serve' | 'perfect' | 'chain' | 'match' | 'all';
type Twist = 'pairs' | 'trios' | 'short' | 'starter' | 'vip' | 'blackout';
type Challenge = [title: string, goal: Goal, ...twists: Twist[]];

// The same chapter teaches a different restaurant's roster and floor plan.
// Pair the rules only after players have had a chance to learn them separately.
const challenges: readonly Challenge[] = [
  ['Two at the Door', 'serve', 'pairs'],
  ['Clean Record', 'perfect'],
  ['Short Fuses', 'serve', 'short'],
  ['Old Stove', 'chain', 'starter'],
  ['Private Lunch', 'all', 'vip'],

  ['Matching Pairs', 'match', 'pairs'],
  ['Quick Turnaround', 'chain', 'short'],
  ['Candlelight Café', 'serve', 'blackout'],
  ['From Scratch', 'all', 'starter'],
  ['A Royal Rush', 'perfect', 'pairs'],

  ['Save My Seat', 'match', 'short'],
  ['Double Tickets', 'chain', 'pairs'],
  ['Midnight Oil', 'perfect', 'blackout'],
  ['House Colors', 'match', 'starter'],
  ['After Hours', 'all', 'vip', 'blackout'],

  ['Twin Burners', 'serve', 'starter', 'pairs'],
  ['One Chance', 'perfect', 'short'],
  ['By Lantern Light', 'chain', 'trios', 'blackout'],
  ['A Full House', 'all', 'pairs'],
  ['The Critics’ Table', 'all', 'vip', 'starter'],

  ['Night Parade', 'serve', 'blackout', 'pairs'],
  ['Double Espresso', 'serve', 'short', 'pairs'],
  ['Small Kitchen', 'perfect', 'starter'],
  ['Color Rush', 'match', 'starter', 'pairs'],
  ['The Guest List', 'all', 'vip', 'short'],

  ['Lights Out', 'perfect', 'blackout', 'pairs'],
  ['Short Order', 'chain', 'short', 'pairs'],
  ['Flash Service', 'all', 'short'],
  ['Back to Basics', 'all', 'starter', 'pairs'],
  ['The Grand Banquet', 'all', 'vip', 'pairs', 'blackout'],
];

function challengeGoal(goal: Goal, count: number, chapter: number): LevelObjectiveConfig {
  switch (goal) {
    case 'perfect': return {type:'no_walkouts', target:0, label:'Finish without a walkout'};
    case 'chain': {
      const target = chapter < 2 ? 2 : 3;
      return {type:'action_chain', target, label:'Chain ' + target + ' matching actions'};
    }
    case 'match': {
      const target = 2 + Math.floor(chapter / 2);
      return {type:'color_matches', target, label:'Match ' + target + ' booth colors'};
    }
    case 'serve':
    case 'all': {
      const all = goal === 'all';
      const target = all ? count : count - 1;
      return {type:'serve_parties', target, label:(all ? 'Serve all ' : 'Serve ') + target + ' parties'};
    }
  }
}

export function masteryShift(base: LevelConfig, host: CustomerArchetypeId): LevelConfig {
  const n = base.shiftNumber;
  const chapter = Math.floor((n - 1) / 5);
  const [title, goal, ...twists] = challenges[n - 1];
  const pairs = twists.includes('pairs');
  const trios = twists.includes('trios');
  const halfPatience = twists.includes('short');
  const starterKitchen = twists.includes('starter');
  const blackout = twists.includes('blackout');
  const vip = twists.includes('vip');
  const rules = [
    pairs && 'Two parties arrive together',
    trios && 'Three parties per rush',
    halfPatience && 'Half patience',
    starterKitchen && 'Starter grill and heat lamps',
    vip && 'VIP parties only',
    blackout && 'Lights out',
  ].filter(Boolean).join(' · ') || 'Keep every guest happy';

  // Leave recovery time between rushes. VIPs use their own two-seat parties,
  // local boss abilities and entourage, with space for full service between visits.
  const count = vip ? Math.max(5, 3 + chapter) : base.waves.length;
  // Small paired rushes need room for the extra trip back to the brewer.
  const pairGap = base.waves.some(w => w.archetype === 'fizz') ? 14 : 13;
  const gap = vip ? 26 : starterKitchen ? 16 : halfPatience ? 14 : pairs && n <= 10 ? pairGap : 10;
  const waves = Array.from({length:count}, (_, i): WaveSpawnEntry => {
    // Overlap the first few reading windows for three-action chains, then
    // leave a breather before the next pair. Trios arrive a second apart.
    const arrival = pairs ? i - i % 2 : i;
    let delaySec = 1 + arrival * gap;
    if (trios) delaySec = 1 + Math.floor(i / 3) * 30 + (i % 3);
    if (pairs && goal === 'chain') {
      const openingGap = halfPatience ? 4 : 8;
      if (arrival >= 2) delaySec = 1 + openingGap + (arrival - 2) * gap + (arrival >= 4 ? 6 : 0);
    }
    if (!vip) return {...base.waves[i], delaySec};
    const color = base.allowedColors[i % Math.min(3, base.allowedColors.length)];
    return {delaySec, archetype:host, partySize:2, colors:[color, color]};
  });
  // A coffee-only guest in every trio breaks the order-taking opportunity.
  // Keep the same guests, colors and table sizes, but let three diners
  // order together before coffee arrives in the second rush.
  if (trios && waves[0].archetype === 'fizz') {
    const later = waves.find((w, i) => i >= 3 && w.archetype === 'dahlia' && w.partySize === waves[0].partySize);
    if (later) {
      [waves[0].archetype, later.archetype] = [later.archetype, waves[0].archetype];
      [waves[0].requestsSnack, later.requestsSnack] = [later.requestsSnack, waves[0].requestsSnack];
    }
  }
  // On the small rush floors, let an early color come back once there
  // has been time to bus a two-top. A match still depends on booth choice.
  if (pairs && !vip && n <= 10) {
    const first = waves.find(w => w.partySize === 2);
    const last = [...waves].reverse().find(w => w.partySize === 2);
    if (first?.colors && last) last.colors = [...first.colors];
  }
  const objective = challengeGoal(goal, count, chapter);
  return {
    ...base, id:'mastery_' + base.id, title, objective, waves,
    mastery:{halfPatience, starterKitchen, rules},
    shiftDurationSec:waves[count-1].delaySec + 15,
    isVipBossShift:vip || base.isVipBossShift,
    isPowerOutageShift:blackout,
    featuredArchetypes:vip ? [host] : [...new Set(waves.map(w => w.archetype))],
    starThresholds:[count * 400, count * 600, count * 780],
    comicIntro:{speaker:'waitress', headline:title, line:goal === 'chain'
      ? rules + '. Take several orders in a row. Posting tickets between tables keeps the chain.'
      : rules},
    tutorialTips:undefined,
  };
}
