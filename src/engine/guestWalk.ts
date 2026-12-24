import { SPILL_FLIGHT_SEC, VENUE_LAYOUTS } from '../data';
import { lineMember, seatAnchor } from '../data/guestLayout';
import type { CustomerParty, Footpath, GameState, TableState, Vec2 } from '../types';
import { buildVenueObstacles, computePath } from './navigation';

export const SIT_SECONDS = .20;
export const PARTY_SEAT_WALK_SPEED_PX = 360;
/** Between the menu stand and the first booth, where Dizzy meets a group. */
export const MEETING_X = 283;
const FOOT_Y = 16;
type Point = Vec2 & { at: number };

function distance(a: Vec2, b: Vec2) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// Guests and windblown litter enter on the carpet beside the front door.
// The kitchen, dish bin and helper dock lie outside the floor limits.
export function floorRoutes(state: GameState) {
  const { walkableBounds: floor } = VENUE_LAYOUTS[state.venueId];
  const carpet = { ...floor, x: 16, width: floor.width + floor.x - 16 };
  const solids = buildVenueObstacles(state);
  return (from: Vec2, to: Vec2, dizzy = false): Point[] => {
    const points = [{ x: from.x, y: from.y, at: 0 }];
    for (const p of computePath(from, to, dizzy ? floor : carpet, solids)) {
      const prev = points.at(-1)!;
      const d = distance(prev, p);
      if (d > 1e-6) points.push({ ...p, at: prev.at + d });
    }
    return points;
  };
}

function timed(points: Footpath, start: number, end: number): Point[] {
  const scale = (end - start) / (points.at(-1)!.at || 1);
  return points.map(p => ({ x: p.x, y: p.y, at: start + p.at * scale }));
}

export function samplePath(track: Footpath, time: number) {
  let a = track[0];
  for (let i = 1; i < track.length; i++) {
    const b = track[i];
    if (time < b.at) {
      const f = Math.max(0, (time - a.at) / (b.at - a.at));
      const dx = b.x - a.x, dy = b.y - a.y;
      return { x: a.x + dx * f, y: a.y + dy * f, dx, dy };
    }
    a = b;
  }
  return { x: a.x, y: a.y, dx: 0, dy: 0 };
}

function lineStart(party: CustomerParty, index: number) {
  const delta = lineMember(party.size, party.queueSlot, index);
  return { x: Math.max(20, party.pos.x + delta.x), y: party.pos.y + delta.y + 41 - FOOT_Y };
}

// Stop on the aisle directly in front of the assigned cushion. Sliding into
// the seat is a separate animation, never a walk towards the tabletop.
function benchEntry(table: TableState, i: number, party: CustomerParty) {
  const anchor = seatAnchor(table, table.seatOffsets[i], party);
  return { x: table.pos.x + anchor.x, y: table.servicePos.y };
}

export function startSeating(state: GameState, party: CustomerParty, table: TableState) {
  const route = floorRoutes(state);
  const dizzy = state.waitress;
  // Carrying a meal or a ticket is already a commitment. Let the party
  // seat itself instead of walking it across the room with full hands.
  // Seating supersedes free movement even when full hands prevent guiding.
  if (!dizzy.currentTask) dizzy.waypoints = [];
  const guide = !dizzy.hands.length && !dizzy.slipRemaining && !dizzy.escortId && !dizzy.queue.length && !dizzy.taskTimer &&
    !dizzy.currentTask;
  // Meet at the mouth of the main aisle. Walk together to the booth,
  // the guests stepping off in order from the near end of the line.
  const meet = { x: MEETING_X, y: table.servicePos.y };
  const approach = guide ? route(dizzy.pos, meet, true) : undefined;
  const speed = PARTY_SEAT_WALK_SPEED_PX;
  const first = route(lineStart(party, party.size - 1), meet);
  const meetAt = Math.max(first.at(-1)!.at / speed - .13,
    approach ? approach.at(-1)!.at / Math.max(410, dizzy.speed * 1.25) : 0);
  const tracks = party.seatColors.map((_, i) => {
    const rank = party.size - 1 - i;
    const start = rank === 0 ? first : route(lineStart(party, i), meet);
    const end = route(meet, benchEntry(table, i, party));
    const join = meetAt + .13 + rank * .121;
    const arrival = join + end.at(-1)!.at / speed;
    return [...timed(start, 0, join), ...timed(end, join, arrival).slice(1)];
  });
  const duration = Math.max(...tracks.map(track => track.at(-1)!.at)) + SIT_SECONDS;
  let guidePath: Footpath | undefined;
  if (approach) {
    // Step aside at the end of the bench so the last guest can pass and
    // the table number, order bubble and hearts stay visible.
    const service = route(meet, {
      x: table.pos.x + (table.capacity === 6 ? 116 : 98),
      y: table.servicePos.y,
    }, true);
    guidePath = [...timed(approach, 0, meetAt),
      ...timed(service, meetAt, Math.min(duration - .13, meetAt + service.at(-1)!.at / speed)).slice(1)];
    dizzy.currentTask = null;
    dizzy.waypoints = [];
    dizzy.escortId = party.id;
  }
  party.trippedOn = undefined;
  party.walk = { tracks, duration, guide: guidePath, boarding: true };
  party.stateDuration = duration;
  party.targetPos = benchEntry(table, 0, party);
  updateWalk(party);
}

export function startDeparture(state: GameState, party: CustomerParty, speed: number, duration?: number) {
  const door = VENUE_LAYOUTS[state.venueId].stations.doorPos;
  const table = state.tables.find(t => t.id === party.assignedTableId);
  const route = floorRoutes(state);
  const departingFrom = !party.walk ? table?.id : undefined;
  const tracks = party.seatColors.map((_, i) => {
    const prev = party.walk?.tracks[i];
    const from = prev ? samplePath(prev, party.stateTimer)
      : table ? benchEntry(table, i, party) : lineStart(party, i);
    const out = route(from, door);
    const delay = (departingFrom ? SIT_SECONDS : 0) + i * .09;
    return timed(out, delay, duration ?? delay + out.at(-1)!.at / speed);
  });
  party.trippedOn = undefined;
  party.walk = { tracks, duration: duration ?? Math.max(...tracks.map(t => t.at(-1)!.at)), boarding: false, departingFrom };
  if (state.waitress.escortId === party.id) state.waitress.escortId = undefined;
  party.pos = { x: tracks[0][0].x, y: tracks[0][0].y };
}

export function updateWalk(party: CustomerParty) {
  const walk = party.walk!;
  const { x, y, dx, dy } = samplePath(walk.tracks[0], party.stateTimer);
  party.pos = { x, y };
  if (dx || dy) party.facing = Math.abs(dx) >= Math.abs(dy)
    ? dx >= 0 ? 'right' : 'left' : dy >= 0 ? 'down' : 'up';
  return party.stateTimer + 1e-6 >= walk.duration;
}

export const SLIP_SECONDS = 3;
export function slipDuration(recoveryPct = 0) {
  return SLIP_SECONDS * (1 - recoveryPct / 100);
}

// Stop the route clock without changing the path, queued taps or held items.
// The party and its guide wait together, once per puddle on each trip.
export function stepFooting(state: GameState, dt: number) {
  const dizzy = state.waitress;
  const spills = state.hazards.spills;
  if (!spills.length && !dizzy.slippedOn && !dizzy.slipRemaining && !state.parties.some(p => p.slipRemaining)) return;
  const wet = (pos: Vec2, ignore?: string) => spills.find(spill =>
    (!spill.kind || (spill.kind === 'drink' && spill.ageSec >= SPILL_FLIGHT_SEC)) &&
    spill.id !== ignore && ((pos.x - spill.pos.x) / spill.radius) ** 2 +
      ((pos.y - spill.pos.y) / (spill.radius * .64)) ** 2 <= 1);
  const remaining = (time: number) => time > dt + 1e-7 ? time - dt : 0;
  if (dizzy.slipRemaining) dizzy.slipRemaining = remaining(dizzy.slipRemaining);
  const escort = dizzy.escortId ? state.parties.find(p => p.id === dizzy.escortId) : undefined;
  const contact = wet(dizzy.pos, dizzy.currentTask?.actionType === 'CLEAN_SPILL' ? dizzy.currentTask.targetId : undefined);
  if (!contact) dizzy.slippedOn = undefined;
  else if (contact.id !== dizzy.slippedOn && !dizzy.slipRemaining && !dizzy.taskTimer && !dizzy.isVaulting &&
      (dizzy.currentTask || dizzy.waypoints.length || escort)) {
    dizzy.slippedOn = contact.id;
    if (!escort?.trippedOn?.includes(contact.id)) {
      dizzy.slipRemaining = slipDuration(dizzy.outfit?.perks.slipRecoveryPct);
      if (escort) escort.trippedOn = [...(escort.trippedOn ?? []), contact.id];
    }
  }

  for (const party of state.parties) {
    if (party.slipRemaining) {
      party.slipRemaining = remaining(party.slipRemaining);
      if (!party.slipRemaining) party.slippingMember = undefined;
    }
    if (party === escort && dizzy.slipRemaining && !party.slipRemaining) {
      party.slipRemaining = dizzy.slipRemaining;
      party.slippingMember = undefined;
    }
    if (!spills.length || party.slipRemaining) continue;
    const tracks = party.walk?.tracks;
    if (!tracks && party.state !== 'ARRIVING') continue;
    for (let i = 0; i < (tracks?.length ?? 1); i++) {
      const foot = tracks ? samplePath(tracks[i], party.stateTimer) : undefined;
      if (foot && !(foot.dx || foot.dy)) continue;
      const hit = wet(foot ?? party.pos);
      if (!hit || party.trippedOn?.includes(hit.id)) continue;
      party.trippedOn = [...(party.trippedOn ?? []), hit.id];
      party.slippingMember = i;
      party.slipRemaining = SLIP_SECONDS;
      break;
    }
  }
}

export function stepEscort(state: GameState, dt: number): boolean {
  const dizzy = state.waitress;
  const party = state.parties.find(p => p.id === dizzy.escortId);
  const guide = party?.walk?.guide;
  if (!party || !guide || party.state !== 'WALKING_TO_TABLE') {
    dizzy.escortId = undefined;
    return false;
  }
  if (party.slipRemaining) {
    dizzy.vel = { x: 0, y: 0 };
    dizzy.animState = 'idle';
    return true;
  }
  const t = party.stateTimer + dt;
  const { x, y, dx, dy } = samplePath(guide, t);
  dizzy.vel = { x: (x - dizzy.pos.x) / dt, y: (y - dizzy.pos.y) / dt };
  dizzy.pos = { x, y };
  if (dx || dy) {
    dizzy.animState = dizzy.shoeTier === 3 ? 'skate_dash' : 'walk';
    dizzy.facing = Math.abs(dx) >= Math.abs(dy) ? dx > 0 ? 'right' : 'left' : dy > 0 ? 'down' : 'up';
  } else {
    dizzy.facing = 'left';
    dizzy.animState = 'serve';
  }
  if (t + 1e-6 >= party.stateDuration) dizzy.escortId = undefined;
  return true;
}
