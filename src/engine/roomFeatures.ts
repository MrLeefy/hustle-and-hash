import { FIRE, PIANO, ROOM_FEATURES, SPOTLIGHT, TIDE } from '../data/roomFeatures';
import type { CustomerParty, GameState, RoomFeatureState, TableState, Vec2, VenueId } from '../types';
import { applyPartyHeartDelta } from './customers';
import type { cleanSpill } from './hazards';
import { stepTide } from './tide';
import { validSaloonWind } from './saloon';
export { floorSpeed, tideClock, tideFront } from './tide';
import { nextRange, normalizeSeed, pickOne } from './rng';
import { awardHazardBonus } from './scoring';

type Prune = NonNullable<Parameters<typeof cleanSpill>[3]>;

export function createRoomFeature(venueId: VenueId, shift: number | null, seed: number): RoomFeatureState | undefined {
  const feature = ROOM_FEATURES[venueId];
  if (!feature || (shift !== null && shift < feature.fromShift)) return undefined;
  const first = { tide: TIDE, piano: PIANO, fire: FIRE, spotlight: SPOTLIGHT }[feature.kind].firstSec;
  // A stream of its own, so the guests of a seed arrive exactly as they would without it.
  return { kind: feature.kind, rng: normalizeSeed(seed + 7919), atSec: first, untilSec: 0 };
}

/** Rejects a damaged checkpoint's feature. */
export function validRoomFeature(state: GameState) {
  if (!validSaloonWind(state)) return false;
  const f = state.roomFeature;
  return !f || (f.kind === ROOM_FEATURES[state.venueId]?.kind && Number.isInteger(f.rng) &&
    Number.isFinite(f.atSec) && Number.isFinite(f.untilSec) &&
    (f.drift === undefined || (f.kind === 'tide' && Array.isArray(f.drift) && f.drift.length <= 8 &&
      f.drift.every(item => item?.pos && ['fish', 'seaweed', 'bottle'].includes(item.debris) &&
        Number.isFinite(item.pos.x) && Number.isFinite(item.pos.y) &&
        item.pos.x >= 250 && item.pos.x <= 1062 && item.pos.y > TIDE.laneTop && item.pos.y < TIDE.laneBottom))) &&
    (f.tableId === undefined || state.tables.some(t => t.id === f.tableId)));
}

const between = (f: RoomFeatureState, [min, max]: readonly [number, number]) => {
  const roll = nextRange(f.rng, min, max);
  f.rng = roll.nextState;
  return roll.value;
};

export const pianoReady = (state: GameState) =>
  state.roomFeature?.kind === 'piano' && state.elapsedSec >= state.roomFeature.atSec;

/** Whether the fire could do with a log: out, or burning low. */
export const fireLow = (state: GameState) =>
  state.roomFeature?.kind === 'fire' && state.roomFeature.untilSec - state.elapsedSec < FIRE.topUpSec;

export function nearFire(state: GameState, pos: Vec2) {
  const f = state.roomFeature;
  return f?.kind === 'fire' && f.untilSec > state.elapsedSec && Math.hypot(pos.x - FIRE.x, pos.y - FIRE.y) <= FIRE.radius;
}

/** Guests by a burning fire are in less of a hurry. */
export const warmth = (state: GameState, party: CustomerParty) =>
  party.assignedTableId && nearFire(state, party.pos) ? FIRE.decay : 1;

export function litTable(state: GameState) {
  const f = state.roomFeature;
  return f?.kind === 'spotlight' && f.untilSec > state.elapsedSec ? state.tables.find(t => t.id === f.tableId) : undefined;
}

const waiting = (party?: CustomerParty) =>
  party?.state === 'READY_TO_ORDER' || party?.state === 'WAITING_FOR_FOOD' || party?.state === 'READY_FOR_CHECK';

/** Every kind of table service counts, and the light moves on after one. */
export function serveInSpotlight(state: GameState, table: TableState) {
  if (litTable(state) !== table) return;
  const f = state.roomFeature!;
  f.untilSec = 0;
  f.atSec = state.elapsedSec + between(f, SPOTLIGHT.gapSec);
  state.pendingEvents.push({
    type: 'ROOM_FEATURE', feature: 'spotlight', phase: 'bonus', tableId: table.id, pos: { ...table.pos },
    points: awardHazardBonus(state, SPOTLIGHT.points),
  });
}

export function playPiano(state: GameState, prune: Prune) {
  if (!pianoReady(state)) return false;
  const f = state.roomFeature!;
  f.untilSec = state.elapsedSec + PIANO.playSec;
  f.atSec = state.elapsedSec + PIANO.restSec;
  for (const party of [...state.parties]) {
    // Mopsy only cheers up with a menu.
    if (party.blueHearts) continue;
    applyPartyHeartDelta(state, party, PIANO.hearts, { pruneWaitressQueueTarget: prune });
  }
  state.pendingEvents.push({ type: 'ROOM_FEATURE', feature: 'piano', phase: 'start', pos: { ...ROOM_FEATURES[state.venueId]!.pos! } });
  return true;
}

export function stokeFire(state: GameState) {
  const f = state.roomFeature;
  if (f?.kind !== 'fire') return;
  f.untilSec = state.elapsedSec + FIRE.burnSec;
  f.atSec = f.untilSec;
  state.pendingEvents.push({ type: 'ROOM_FEATURE', feature: 'fire', phase: 'start', pos: { ...ROOM_FEATURES[state.venueId]!.pos! } });
}

export function stepRoomFeature(state: GameState, dt: number) {
  const f = state.roomFeature;
  if (!f) return;
  const now = state.elapsedSec;
  const begins = now >= f.atSec && now - dt < f.atSec;
  const pos = ROOM_FEATURES[state.venueId]?.pos;

  if (f.kind === 'piano' || f.kind === 'fire') {
    if (begins && pos) state.pendingEvents.push({ type: 'ROOM_FEATURE', feature: f.kind, phase: 'ready', pos: { ...pos } });
    return;
  }

  if (f.kind === 'tide') {
    stepTide(state, f);
    return;
  }

  const lit = litTable(state);
  if (lit) {
    if (!lit.occupiedByPartyId) f.untilSec = now;
  } else if (f.untilSec) {
    f.untilSec = 0;
    f.atSec = now + between(f, SPOTLIGHT.gapSec);
  } else if (now >= f.atSec) {
    const options = state.tables.filter(t => waiting(state.parties.find(p => p.id === t.occupiedByPartyId)));
    if (!options.length) {
      f.atSec = now + SPOTLIGHT.retrySec;
      return;
    }
    const pick = pickOne(f.rng, options);
    f.rng = pick.nextState;
    f.tableId = pick.value.id;
    f.untilSec = now + SPOTLIGHT.litSec;
    state.pendingEvents.push({
      type: 'ROOM_FEATURE', feature: 'spotlight', phase: 'start', tableId: f.tableId, pos: { ...pick.value.pos },
    });
  }
}
