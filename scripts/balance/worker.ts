import { parentPort } from 'node:worker_threads';
import { getLevelById, VENUE_LIST, VENUES } from '../../src/data';
import { play, SKILLS } from './bot';
import { kitFor, tierOf, type KitName } from './kit';

export interface Job { level: string; skill: keyof typeof SKILLS; kit: KitName | number; seed: number; losses?: number; own?: any }
const open = VENUE_LIST.map(v => v.id);
export function run(j: Job) {
  const level = getLevelById(j.level)!;
  const kit = typeof j.kit === 'number' ? { ...kitFor('none', level.venueId, 0, 1), upgrades: tierOf(level.venueId, j.kit) }
    : kitFor(j.kit, level.venueId, VENUES[level.venueId].orderIndex, level.shiftNumber, j.skill as 'weak');
  const r = play(j.level, SKILLS[j.skill], { seed: j.seed * 13, losses: j.losses, ...kit, ...j.own, unlockedVenues: open.slice(0, VENUES[level.venueId].orderIndex + 1) });
  return { ...j, venue: level.venueId, n: level.shiftNumber, won: r.won, stars: r.stars, score: r.score, goals: r.state.starThresholds, walk: r.walk,
    idle: r.dead / r.sec, sec: r.sec, coins: r.coins, mood: r.mood, dead: r.dead, why: r.reason };
}
parentPort?.on('message', (j: Job) => parentPort!.postMessage(run(j)));
