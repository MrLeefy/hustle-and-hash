import { SPILL_HITBOX_RADIUS, TIDE, WORLD_WIDTH } from '../data';
import type { BeachDebris, GameState, RoomFeatureState, SpillHazard, Vec2 } from '../types';
import { buildVenueObstacles } from './navigation';
import { nextRange } from './rng';

const rollEnd = TIDE.warnSec + TIDE.rollSec;
const duration = rollEnd + TIDE.wetSec;

/** Leave a dry gap on accelerated shifts, and time to tidy up after the final wave. */
export function tidePeriod(state: GameState) {
  if (state.mode === 'endless') return TIDE.endlessPeriod;
  const available = state.shiftDurationSec - TIDE.firstSec - 3;
  const count = Math.max(5, Math.min(8, state.tables.length + 1, Math.floor(available / 14)));
  return Math.max(duration + .5, available / count);
}

export function tideClock(state: GameState) {
  const f = state.roomFeature;
  if (f?.kind !== 'tide' || state.elapsedSec >= f.untilSec) return null;
  const t = state.elapsedSec - f.atSec;
  return t >= 0 && t < duration ? t : null;
}

export function tideFront(clock: number) {
  const p = Math.max(0, Math.min(1, (clock - TIDE.warnSec) / TIDE.rollSec));
  return WORLD_WIDTH - p * (WORLD_WIDTH - TIDE.left);
}

export function floorSpeed(state: GameState) {
  const clock = tideClock(state);
  if (clock === null || clock < TIDE.warnSec) return 1;
  const { x, y } = state.waitress.pos;
  return x > tideFront(clock) && y > TIDE.laneTop && y < TIDE.laneBottom ? TIDE.speed : 1;
}

// Neither the party stream nor the sequence of ticket and customer IDs
// should depend on how many items the sea brings.
function roll(f: RoomFeatureState, limit: number) {
  const draw = nextRange(f.rng, 0, limit);
  f.rng = draw.nextState;
  return Math.floor(draw.value);
}

function protectedItem(state: GameState, item: SpillHazard) {
  const w = state.waitress;
  return !item.debris || item.claimedByHelper || w.moppingSpillId === item.id ||
    w.currentTask?.targetId === item.id || w.queue.some(t => t.targetId === item.id);
}

function landingSites(state: GameState, floor: SpillHazard[], f?: RoomFeatureState) {
  const obstacles = buildVenueObstacles(state);
  const lower = state.tables.filter(t => t.pos.y > 500);
  const sites = [];
  // Leave full-width tap targets even when two adjacent sites fill. Move
  // under the upper row's hearts and above the lower six-tops' complaints.
  for (let x = 250; x <= 1062; x += 58) {
    const underPrompt = lower.some(t => Math.abs(t.pos.x - x) < 66);
    const aboveComplaint = lower.some(t => t.capacity === 6 && Math.abs(t.pos.x - 108 - x) < 47);
    const underHearts = state.tables.some(t => t.pos.y > 370 && t.pos.y < 400 && Math.abs(t.pos.x - x) < 54);
    const center = underHearts ? 484 : aboveComplaint ? 445 : 469;
    const y = center + (f ? roll(f, 13) - 6 : 0);
    // Draw before filtering occupied spots. Hiring a faster cleaner can
    // change where the next wave lands, never how much it brings.
    const priority = (underPrompt ? 100 : 0) + (f ? roll(f, 100) : 0);
    if (obstacles.some(o => x >= o.x1 && x <= o.x2 && y >= o.y1 && y <= o.y2)) continue;
    if (occupied({ x, y }, floor)) continue;
    sites.push({ pos: { x, y }, priority });
  }
  return sites.sort((a, b) => a.priority - b.priority);
}

function occupied(pos: Vec2, floor: SpillHazard[]) {
  return floor.some(item => Math.hypot(pos.x - item.pos.x, pos.y - item.pos.y) < SPILL_HITBOX_RADIUS * 2);
}

function incoming(state: GameState, f: RoomFeatureState) {
  const sites = landingSites(state, state.hazards.spills.filter(item => protectedItem(state, item)), f);
  const kinds: BeachDebris[] = ['fish', 'seaweed', 'bottle'];
  const count = 3 + roll(f, Math.min(6, state.tables.length - 1));
  const first = roll(f, kinds.length);
  return sites.slice(0, count)
    .map(({ pos }, i) => ({ pos, debris: kinds[(first + i) % kinds.length] }));
}

export function stepTide(state: GameState, f: RoomFeatureState) {
  const elapsed = state.elapsedSec - f.atSec;
  if (elapsed < 0) return;
  if (f.untilSec < f.atSec && elapsed < rollEnd && state.status === 'active' &&
      (state.mode === 'endless' || f.atSec + duration < state.shiftDurationSec)) {
    f.untilSec = f.atSec + duration;
    f.drift = incoming(state, f);
    state.pendingEvents.push({ type: 'ROOM_FEATURE', feature: 'tide', phase: 'start', pos: { x: 1160, y: 470 } });
  }
  if (elapsed >= rollEnd && f.drift) {
    // The undertow only reclaims loose beach finds. No free points, no
    // disappearing orders to clean, and no new chores after closing.
    if (state.status === 'active') {
      const floor = state.hazards.spills.filter(item => protectedItem(state, item));
      const drift = f.drift;
      for (const { pos: planned, debris } of drift) {
        // A player or bot might have claimed the previous wave's item
        // during the warning. Keep that job and land the new find nearby.
        const pos = !occupied(planned, floor) ? planned : landingSites(state, floor)
          .filter(site => !drift.some(d => d.pos.x === site.pos.x))
          .sort((a, b) => Math.abs(a.pos.x - planned.x) - Math.abs(b.pos.x - planned.x))[0]?.pos;
        if (!pos) continue;
        floor.push({
          id: 'tide_' + f.atSec.toFixed(2) + '_' + pos.x, pos: { ...pos }, kind: 'trash', debris,
          radius: SPILL_HITBOX_RADIUS, ageSec: 0, isStinking: false, nearTableId: null, claimedByHelper: false,
        });
      }
      state.hazards.spills = floor;
    }
    delete f.drift;
  }
  if (elapsed >= duration) {
    const next = f.atSec + tidePeriod(state);
    f.atSec = state.mode === 'career' && next + duration >= state.shiftDurationSec
      ? Number.MAX_SAFE_INTEGER : next;
  }
}
