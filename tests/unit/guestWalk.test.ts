import { describe, expect, it } from 'vitest';
import { DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES, VENUE_LAYOUTS } from '../../src/data';
import { seatAnchor } from '../../src/data/guestLayout';
import {
  buildVenueObstacles, computePath, createInitialState, dispatchAction, hasLineOfSight, stepSimulation,
} from '../../src/engine';
import { startDeparture, startSeating } from '../../src/engine/guestWalk';
import type { Footpath, GameState, VenueId } from '../../src/types';

function shift(venue: VenueId = 'hustle_hash') {
  return stepSimulation(createInitialState({
    levelId: venue + '_1', seed: 40101, upgrades: { ...DEFAULT_VENUE_UPGRADES },
    decor: { ...DEFAULT_VENUE_DECOR[venue] }, activeBoosts: [], equippedHat: 'none',
  }), 6);
}

function verifyPath(state: GameState, path: Footpath, dizzy: boolean) {
  const solids = buildVenueObstacles(state);
  const bounds = VENUE_LAYOUTS[state.venueId].walkableBounds;
  expect(path.length).toBeGreaterThan(1);
  for (const [i, point] of path.entries()) {
    expect(point.y).toBeGreaterThanOrEqual(bounds.y);
    expect(point.y).toBeLessThanOrEqual(bounds.y + bounds.height);
    expect(point.x).toBeGreaterThanOrEqual(dizzy ? bounds.x : 16);
    expect(point.x).toBeLessThanOrEqual(bounds.x + bounds.width);
    if (i > 0) {
      expect(point.at).toBeGreaterThan(path[i - 1].at);
      expect(hasLineOfSight(path[i - 1], point, solids)).toBe(true);
    }
  }
}

describe('Escorting each guest through the aisle', () => {
  it('seats each pair face to face at every booth size without moving a cushion', () => {
    const tables = shift('lagoon_luau').tables;
    expect(new Set(tables.map(t => t.capacity))).toEqual(new Set([2, 4, 6]));
    for (const table of tables) {
      const seen = new Set<number>();
      for (let i = 0; i < table.capacity; i += 2) {
        const left = table.seatOffsets[i], right = table.seatOffsets[i + 1];
        expect(left.x).toBeLessThan(0);
        expect(right).toEqual({ x: -left.x, y: left.y });
        expect(seen.has(left.y)).toBe(false);
        seen.add(left.y);
      }
    }
  });

  for (const venue of Object.keys(VENUE_LAYOUTS) as VenueId[]) {
    it(venue + ' routes every line slot to every cushion and back out to the door', () => {
      const state = shift(venue);
      const layout = VENUE_LAYOUTS[venue];
      for (const table of state.tables) {
        for (const [slot, pos] of layout.stations.queueSlots.entries()) {
          state.waitress.escortId = undefined;
          const party = {
            ...state.parties[0], pos: { ...pos }, queueSlot: slot, assignedTableId: table.id,
            size: table.capacity, seatColors: Array(table.capacity).fill('red'), stateTimer: 0,
          };
          startSeating(state, party, table);
          const walk = party.walk!;
          verifyPath(state, walk.guide!, true);
          expect(walk.tracks).toHaveLength(table.capacity);
          for (const [i, track] of walk.tracks.entries()) {
            verifyPath(state, track, false);
            const offset = seatAnchor(table, table.seatOffsets[i]);
            expect(track.at(-1)).toMatchObject({ x: table.pos.x + offset.x, y: table.servicePos.y });
          }
          party.pos = { ...table.pos };
          party.walk = undefined;
          startDeparture(state, party, 360);
          for (const track of party.walk!.tracks) {
            verifyPath(state, track, false);
            expect(track.at(-1)).toMatchObject(layout.stations.doorPos);
          }
        }
      }
    });
  }

  it('meets the party, leads the walk and steps aside without consuming a hand or task', () => {
    const state = shift();
    const partyId = state.waitingQueueIds[0];
    const next = dispatchAction(state, { type: 'SEAT_PARTY', partyId, tableId: 'table_1' });
    const walk = next.parties.find(p => p.id === partyId)!.walk!;
    expect(next.waitress.escortId).toBe(partyId);
    const lead = stepSimulation(next, walk.guide![1].at + .28);
    expect(lead.waitress.pos.x).toBeGreaterThan(lead.parties.find(p => p.id === partyId)!.pos.x);
    const done = stepSimulation(next, walk.duration + .1);
    expect(done.waitress.escortId).toBeUndefined();
    expect(done.waitress.pos.x).toBeGreaterThan(done.tables[0].pos.x + done.tables[0].size.width / 2);
    expect(done.waitress.hands).toEqual([]);
    expect(done.waitress.queue).toEqual([]);
    expect(done.parties.find(p => p.id === partyId)?.state).toBe('READING_MENU');
    expect(next.waitress.pos).toEqual(state.waitress.pos);
  });

  it('queues service during an escort and ignores stray floor taps', () => {
    const state = shift();
    const partyId = state.waitingQueueIds[0];
    const next = stepSimulation(dispatchAction(state, { type: 'SEAT_PARTY', partyId, tableId: 'table_2' }), .4);
    for (const command of [{ type: 'TAP_COFFEE_STATION' }, { type: 'TAP_FLOOR', pos: { x: 320, y: 460 } }] as const) {
      const acted = dispatchAction(next, command);
      expect(acted.waitress.escortId).toBe(partyId);
      expect(acted.waitress.queue).toHaveLength(command.type === 'TAP_FLOOR' ? 0 : 1);
      const done = stepSimulation(acted, 6);
      expect(done.waitress.escortId).toBeUndefined();
      expect(done.tables[1].occupiedByPartyId).toBe(partyId);
      expect(done.parties.find(p => p.id === partyId)?.state).toBe('READY_TO_ORDER');
      if (command.type === 'TAP_FLOOR') expect(done.waitress.pos).toEqual(stepSimulation(next, 6).waitress.pos);
      else expect(done.waitress.hands).toEqual([{ kind: 'COFFEE_CUP' }]);
    }
  });

  it('never falls back to cutting through an impassable wall', () => {
    expect(computePath({x: 10, y: 40}, {x: 90, y: 40}, {x: 0, y: 0, width: 100, height: 100},
      [{ id: 'wall', kind: 'table', x1: 40, x2: 60, y1: -1, y2: 101 }])).toEqual([]);
  });
});
