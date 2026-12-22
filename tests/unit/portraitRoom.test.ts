import { describe, expect, it } from 'vitest';
import { DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES, VENUE_LAYOUTS } from '../../src/data';
import { cloneGameState, createInitialState, dispatchAction, stepSimulation } from '../../src/engine';
import { samplePath } from '../../src/engine/guestWalk';
import { computeViewport, getWorldInteractiveEntries, hitTestWorld } from '../../src/renderer';
import { portraitRoom, type Trail } from '../../src/renderer/portraitRoom';
import { isValidViewport } from '../../src/renderer/viewport';
import type { GameState, Vec2, VenueId } from '../../src/types';

const venues = Object.keys(VENUE_LAYOUTS) as VenueId[];
// Room left for the canvas under the status bar on small, common and tall phones, and a tablet.
const screens = [[320, 455], [360, 530], [375, 560], [390, 730], [430, 815], [768, 900]] as const;
const shifts = venues.flatMap(venue => [1, 6, 11, 21, 30].map(shift => `${venue}_${shift}`));
const start = (level: string) => createInitialState({
  levelId: level, seed: 7, unlockedVenues: venues, upgrades: { ...DEFAULT_VENUE_UPGRADES },
  decor: { ...DEFAULT_VENUE_DECOR[venues.find(v => level.startsWith(v))!] }, activeBoosts: [], equippedHat: 'none',
});

/** The booth or fixture that a walker is standing in, if any. */
function blockedBy(shown: GameState, { x, y }: Vec2, except?: string): string {
  const booth = shown.tables.find(t => t.id !== except &&
    Math.abs(x - t.pos.x) < t.size.width / 2 - 12 && Math.abs(y - t.pos.y) < 32);
  if (booth) return `${booth.id} at ${Math.round(x)},${Math.round(y)}`;
  for (const name of ['podium', 'jukebox'] as const) {
    const { pos } = shown.stations[name];
    if (Math.abs(x - pos.x) < 24 && y > pos.y - 42 && y < pos.y + 14) return `${name} at ${Math.round(x)},${Math.round(y)}`;
  }
  return '';
}

describe('the upright phone room', () => {
  it('fits every booth and station of every shift on one screen', () => {
    for (const level of shifts) for (const [width, height] of screens) {
      const live = start(level);
      const room = portraitRoom(live, computeViewport(width, height, 2));
      const { viewport } = room, stage = viewport.stage!;
      const where = `${level} at ${width}x${height}`;
      expect(isValidViewport(viewport), where).toBe(true);
      const state = room.project(live);
      for (const entry of getWorldInteractiveEntries(state, stage)) {
        const { x, y } = entry.worldPos;
        expect(x, `${where} ${entry.id}`).toBeGreaterThan(stage.left + 8);
        expect(x, `${where} ${entry.id}`).toBeLessThan(stage.right - 8);
        expect(y, `${where} ${entry.id}`).toBeGreaterThan(stage.top);
        expect(y, `${where} ${entry.id}`).toBeLessThan(stage.bottom - 8);
      }
      for (const a of state.tables) for (const b of state.tables) {
        if (a.id >= b.id) continue;
        const apart = Math.abs(a.pos.x - b.pos.x) >= (a.size.width + b.size.width) / 2 ||
          Math.abs(a.pos.y - b.pos.y) >= (a.size.height + b.size.height) / 2 + 40;
        expect(apart, `${where} ${a.id} and ${b.id}`).toBe(true);
      }
      for (const table of state.tables) {
        expect(hitTestWorld(state, table.pos.x, table.pos.y, viewport.scale, stage)?.id, where).toBe(table.id);
        expect(table.pos.x - table.size.width / 2, where).toBeGreaterThan(stage.carpet.x + 170);
      }
      const { dishBin, podium, jukebox } = state.stations;
      for (const [kind, { pos }] of [['dish_bin', dishBin], ['podium', podium], ...(jukebox.unlocked ? [['jukebox', jukebox]] : [])] as [string, typeof dishBin][]) {
        expect(hitTestWorld(state, pos.x, pos.y, viewport.scale, stage)?.kind, where).toBe(kind);
      }
    }
  });

  it('keeps the counter in the same order as the wide room, with desserts at the right end', () => {
    for (const venue of venues) for (const lamp of [0, 1, 2] as const) for (const [width, height] of screens) {
      const live = createInitialState({
        levelId: `${venue}_30`, seed: 7, unlockedVenues: venues,
        upgrades: { ...DEFAULT_VENUE_UPGRADES, pass_heat_lamp: lamp },
        decor: { ...DEFAULT_VENUE_DECOR[venue] }, activeBoosts: [], equippedHat: 'none',
      });
      const { viewport, project } = portraitRoom(live, computeViewport(width, height, 2));
      const stage = viewport.stage!, state = project(live);
      const { coffee, snack } = state.stations;
      const where = `${venue} lamp ${lamp} at ${width}x${height}`;
      const line = [state.kitchen.orderWheelPos, ...state.kitchen.passSlots.map(s => s.pos), coffee.pos,
        ...(snack.unlocked ? [snack.pos] : [])];
      expect(state.kitchen.passSlots, where).toHaveLength(4 + lamp);
      for (let i = 1; i < line.length; i++) expect(line[i].x - line[i - 1].x, where).toBeGreaterThan(50);
      for (const slot of state.kitchen.passSlots) {
        for (const dx of [-24, 0, 24]) {
          expect(hitTestWorld(state, slot.pos.x + dx, slot.pos.y, viewport.scale, stage)?.id, where).toBe('pass_slot_' + slot.slotIndex);
        }
      }
      expect(hitTestWorld(state, coffee.pos.x, coffee.pos.y, viewport.scale, stage)?.kind, where).toBe('coffee_station');
      if (!snack.unlocked) continue;
      expect(snack.pos.y, where).toBe(live.stations.snack.pos.y);
      expect(snack.pos.x + 33, where).toBeLessThan(stage.right);
      expect(hitTestWorld(state, snack.pos.x, snack.pos.y, viewport.scale, stage)?.kind, where).toBe('snack_station');
    }
  });

  it('never changes the shift itself', () => {
    const live = start('rusty_spur_21');
    const before = JSON.stringify(live);
    const room = portraitRoom(live, computeViewport(390, 730, 2));
    room.project(live);
    room.find({ x: 600, y: 500 });
    expect(JSON.stringify(live)).toBe(before);
  });

  it('sends Dizzy to the floor under the tap', () => {
    for (const level of ['hustle_hash_1', 'hollywood_30']) {
      const live = start(level);
      const room = portraitRoom(live, computeViewport(390, 730, 2));
      const stage = room.viewport.stage!;
      const project = room.project(live);
      for (const table of project.tables) {
        const tap = { x: table.pos.x, y: table.servicePos.y };
        const seen = room.place(room.find(tap));
        expect(Math.hypot(seen.x - tap.x, seen.y - tap.y), `${level} ${table.id}`).toBeLessThan(30);
      }
      const bin = room.find({ x: stage.right - 48, y: stage.bottom - 116 });
      expect(Math.hypot(bin.x - 1076, bin.y - 450)).toBeLessThan(40);
    }
  });

  it('starts Dizzy in an aisle, never on a booth', () => {
    for (const level of shifts) for (const [width, height] of screens) {
      const live = start(level);
      const { waitress, tables } = portraitRoom(live, computeViewport(width, height, 2)).project(live);
      for (const { id, pos, size } of tables) {
        expect(Math.abs(waitress.pos.x - pos.x) < size.width / 2 - 8 && Math.abs(waitress.pos.y - pos.y) < size.height / 2,
          `${level} at ${width}x${height}: ${id}`).toBe(false);
      }
    }
  });

  it('walks Dizzy along the aisles and arrives when the real trip ends', () => {
    let live = start('rusty_spur_21');
    live.status = 'active';
    const trail: Trail = {};
    const room = portraitRoom(live, computeViewport(390, 730, 2), trail);
    const stops = [6, 0, 5, 2, 1, 4, 3, 6].map(i => live.tables[i]);
    for (const target of stops) {
      live = dispatchAction(live, { type: 'TAP_FLOOR', tableId: target.id, pos: { ...target.servicePos } });
      let last = room.project(live).waitress.pos;
      for (let i = 0; i < 400 && (live.waitress.currentTask || live.waitress.waypoints.length); i++) {
        live = stepSimulation(live, 1 / 60);
        const shown = room.project(live);
        const { pos } = shown.waitress;
        // No jumps, and never across a tabletop.
        expect(Math.hypot(pos.x - last.x, pos.y - last.y)).toBeLessThan(25);
        expect(blockedBy(shown, pos)).toBe('');
        last = pos;
      }
      const goal = room.project(live).tables.find(t => t.id === target.id)!.servicePos;
      // An empty booth can be approached from either side, so allow for her stopping just beside its front.
      expect(Math.hypot(last.x - goal.x, last.y - goal.y), target.id).toBeLessThan(30);
      const real = room.place(live.waitress.pos);
      expect(Math.hypot(last.x - real.x, last.y - real.y), target.id).toBeLessThan(1);
    }
  });

  it('walks Dizzy between every station around the furniture', () => {
    for (const [width, height] of [[360, 530], [390, 730]]) for (const level of ['hustle_hash_18', 'lagoon_luau_24', 'hollywood_30']) {
      let live = start(level);
      live.status = 'active';
      const room = portraitRoom(live, computeViewport(width, height, 2), {});
      const { jukebox, podium, coffee, dishBin, snack } = live.stations;
      const desserts = snack.unlocked ? [snack] : [];
      const spots = [jukebox, dishBin, podium, live.tables[4], coffee, ...desserts, jukebox, podium, ...desserts, dishBin, coffee, podium, jukebox];
      for (const { servicePos } of spots) {
        live = dispatchAction(live, { type: 'TAP_FLOOR', pos: { ...servicePos } });
        for (let i = 0; i < 400 && live.waitress.currentTask; i++) {
          live = stepSimulation(live, 1 / 60);
          live.hazards.spills = [];
          const shown = room.project(live);
          expect(blockedBy(shown, shown.waitress.pos), `${level} ${width}`).toBe('');
        }
        const { pos } = room.project(live).waitress;
        const seen = room.place(servicePos);
        expect(Math.hypot(pos.x - seen.x, pos.y - seen.y), `${level} ${width}`).toBeLessThan(12);
      }
    }
  });

  it('brings guests to every booth around the furniture', () => {
    for (const [width, height] of [[360, 530], [390, 730]]) for (const level of ['hustle_hash_18', 'lagoon_luau_24', 'hollywood_30']) {
      let waiting = start(level);
      waiting.status = 'active';
      for (let i = 0; i < 1200 && !waiting.parties.some(p => p.state === 'WAITING_IN_LINE'); i++) {
        waiting = stepSimulation(waiting, 1 / 60);
      }
      const party = waiting.parties.find(p => p.state === 'WAITING_IN_LINE')!;
      for (const table of waiting.tables.filter(t => t.capacity >= party.size)) {
        let live = dispatchAction(cloneGameState(waiting), { type: 'SEAT_PARTY', partyId: party.id, tableId: table.id });
        const room = portraitRoom(live, computeViewport(width, height, 2), {});
        let walked = 0;
        for (let i = 0; i < 500; i++) {
          live = stepSimulation(live, 1 / 60);
          const guest = live.parties.find(p => p.id === party.id)!;
          if (guest.state !== 'WALKING_TO_TABLE') {
            if (walked) break;
            continue;
          }
          walked++;
          const shown = room.project(live);
          const seen = shown.parties.find(p => p.id === party.id)!;
          // The end of a wide group waits right beside the host stand.
          if (seen.stateTimer > .5) for (const track of seen.walk!.tracks) {
            expect(blockedBy(shown, samplePath(track, seen.stateTimer), table.id), `${level} ${width} to ${table.id}`).toBe('');
          }
        }
        expect(walked, `${level} ${table.id}`).toBeGreaterThan(0);
      }
    }
  });
});
