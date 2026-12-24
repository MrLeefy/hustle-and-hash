import { LITTER, SALOON_WIND, SPILL_HITBOX_RADIUS, VENUE_LAYOUTS } from '../data';
import type { GameState, SaloonWind, Vec2 } from '../types';
import { floorRoutes } from './guestWalk';
import { nextRange, normalizeSeed } from './rng';

const diameter = SPILL_HITBOX_RADIUS * 2;

export function validSaloonWind(state: GameState) {
  const wind = state.hazards.wind;
  return wind === undefined || (state.venueId === 'rusty_spur' && Number.isFinite(wind.nextSec) &&
    Number.isInteger(wind.rng) && Array.isArray(wind.rolling) && wind.rolling.length <= 3 &&
    wind.rolling.every(r => Number.isFinite(r.startSec) && Number.isFinite(r.duration) && r.duration > 0 &&
      Array.isArray(r.path) && r.path.length >= 2 && r.path.length <= 32 &&
      r.path.every((p, i) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.at) &&
        (i === 0 ? p.at === 0 : p.at > r.path[i - 1].at))));
}

function roll(wind: SaloonWind, min: number, max: number) {
  const draw = nextRange(wind.rng, min, max);
  wind.rng = draw.nextState;
  return draw.value;
}

function clearOfLitter(state: GameState, pos: Vec2) {
  return state.hazards.spills.every(item =>
    Math.abs(item.pos.x - pos.x) >= diameter || Math.abs(item.pos.y - pos.y) >= diameter);
}

// Choose open pockets alongside the booths and between the two rows. Keep
// the table prompts, hearts, serving positions and the line tappable.
function pockets(state: GameState, wind: SaloonWind) {
  const sites = [];
  for (let x = 262; x <= 1068; x += 62) {
    const middle = Math.round(roll(wind, 446, 458) + (x - 262) * .039);
    for (const y of [316, middle, 583]) {
      if (state.tables.some(t => {
        const dx = Math.abs(t.pos.x - x);
        const dy = y - t.pos.y;
        if (dx < t.size.width / 2 + 58 && Math.abs(dy) < 82) return true;
        if (dy > 0 && dy < 105 && dx < 58) return true;
        if (dy < -70 && dy > -144 && dx < 70) return true;
        return t.capacity === 6 && Math.abs(t.pos.x - 108 - x) < 49 && Math.abs(dy + 76) < 50;
      })) continue;
      const pos = { x, y };
      const priority = roll(wind, 0, 1);
      if (clearOfLitter(state, pos)) sites.push({ pos, priority });
    }
  }
  sites.sort((a, b) => a.priority - b.priority);
  // Let the first two catch in the same pocket when possible. One sweep
  // then clears the pile, while a third weed can drift farther away.
  for (const a of sites) {
    const b = sites.find(s => s !== a && Math.hypot(s.pos.x - a.pos.x, s.pos.y - a.pos.y) <= LITTER.scoopRadius);
    if (b) return [a, b, ...sites.filter(s => s !== a && s !== b)];
  }
  return sites;
}

function startGust(state: GameState, wind: SaloonWind) {
  const room = SALOON_WIND.cap - state.hazards.spills.filter(s => s.debris === 'tumbleweed').length;
  const count = Math.min(room, Math.floor(roll(wind, 2, 4)));
  if (count <= 0) return;
  const route = floorRoutes(state);
  const door = VENUE_LAYOUTS.rusty_spur.stations.doorPos;
  for (const { pos } of pockets(state, wind)) {
    const path = route(door, pos);
    const last = path.at(-1)!;
    if (last.x !== pos.x || last.y !== pos.y) continue;
    const startSec = state.elapsedSec + wind.rolling.length * .44;
    wind.rolling.push({ path, startSec, duration: .7 + last.at / 350 });
    if (wind.rolling.length === count) break;
  }
}

/** Wind runs independently of the piano and the guest arrival stream. */
export function stepSaloonWind(state: GameState) {
  if (state.status !== 'active') {
    delete state.hazards.wind;
    return;
  }
  const wind = state.hazards.wind ??= {
    nextSec: SALOON_WIND.firstSec, rng: normalizeSeed(state.seed + 4099), rolling: [],
  };
  const now = state.elapsedSec;
  if (now >= wind.nextSec && (state.mode === 'endless' || now + 7 < state.shiftDurationSec)) {
    wind.nextSec = now + roll(wind, ...SALOON_WIND.gapSec);
    startGust(state, wind);
  }
  if (!wind.rolling.length) return;
  wind.rolling = wind.rolling.filter(({ path, startSec, duration }) => {
    if (now < startSec + duration) return true;
    const { x, y } = path.at(-1)!;
    const pos = { x, y };
    // A guest might have dropped something here during the roll.
    if (!clearOfLitter(state, pos)) return false;
    const id = 'weed_' + startSec.toFixed(3);
    state.hazards.spills.push({
      id, pos, kind: 'trash', debris: 'tumbleweed', rollAngle: path.at(-1)!.at / 19, radius: SPILL_HITBOX_RADIUS,
      nearTableId: null, ageSec: 0, claimedByHelper: false, isStinking: false,
    });
    state.pendingEvents.push({ type: 'SPILL_SPAWNED', spillId: id, pos, kind: 'trash', debris: 'tumbleweed' });
    return false;
  });
}
