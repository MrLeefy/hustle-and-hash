import { describe, expect, it } from 'vitest';
import { DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES, FIXED_STEP_MAX_DT, VENUE_LAYOUTS } from '../../src/data';
import { createInitialState, dispatchAction, stepSimulation } from '../../src/engine';
import { hitTestWorld } from '../../src/renderer';
import { lineMember, seatAnchor } from '../../src/renderer/figureLayout';
import { firstServiceHint } from '../../src/ui/helpers/tutorials';
import type { GameState } from '../../src/types';

function shift() {
  return createInitialState({
    levelId: 'hustle_hash_1', seed: 2014, upgrades: { ...DEFAULT_VENUE_UPGRADES },
    decor: { ...DEFAULT_VENUE_DECOR.hustle_hash }, activeBoosts: [], equippedHat: 'none',
  });
}

function walk(state: GameState, x: number, y: number) {
  return dispatchAction(state, { type: 'TAP_FLOOR', pos: { x, y } });
}

describe('Walking between tables', () => {
  it('remembers a single floor tap during a handoff, with no queue slot or retry', () => {
    const state = shift();
    state.waitress.taskTimer = .25;
    const tapped = walk(state, 659, 515);
    expect(tapped.waitress.queue).toHaveLength(0);
    expect(tapped.waitress.currentTask).toBeNull();
    expect(stepSimulation(tapped, 3).waitress.pos).toEqual({ x: 659, y: 515 });
    const work = dispatchAction(tapped, { type: 'TAP_COFFEE_STATION' });
    expect(work.waitress.waypoints).toHaveLength(0);
    expect(stepSimulation(work, 4).waitress.hands).toEqual([{ kind: 'COFFEE_CUP' }]);
  });

  it('leaves clear aisles and a reachable service point at every career booth', () => {
    for (const venue of ['hustle_hash', 'lagoon_luau', 'moonbase_malt'] as const) {
      for (const [n, count] of [[1, 4], [6, 5], [11, 6], [21, 7]]) {
        const s = createInitialState({
          levelId: venue + '_' + n, seed: 2014, upgrades: { ...DEFAULT_VENUE_UPGRADES },
          decor: { ...DEFAULT_VENUE_DECOR[venue] }, activeBoosts: [], equippedHat: 'none',
        });
        expect(s.tables).toHaveLength(count);
        for (const [i, t] of s.tables.entries()) {
          for (const other of s.tables.slice(i + 1)) {
            const dx = Math.max(0, Math.abs(t.pos.x - other.pos.x) - (t.size.width + other.size.width) / 2);
            const dy = Math.max(0, Math.abs(t.pos.y - other.pos.y) - (t.size.height + other.size.height) / 2);
            expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(110);
          }
          const end = stepSimulation(walk(s, t.servicePos.x, t.servicePos.y), 6);
          expect(end.waitress.pos).toEqual(t.servicePos);
        }
      }
    }
  });

  it('only trips on liquid after it lands, never litter or dropped food', () => {
    for (const kind of ['trash', 'food', 'drink'] as const) {
      const s = shift();
      const hazard = {id: 's', kind, pos: {...s.waitress.pos}, radius: 28, ageSec: 0,
        isStinking: false, nearTableId: null, claimedByHelper: false};
      s.hazards.spills.push(hazard);
      expect(stepSimulation(walk(s, 730, 290), .1).waitress.slipRemaining ?? 0).toBe(0);
      hazard.ageSec = 1;
      const moving = stepSimulation(walk(s, 730, 290), .1);
      expect(!!moving.waitress.slipRemaining).toBe(kind === 'drink');
    }
  });

  it('stays down for three seconds on a wet floor without losing items, clearing the spill or changing the destination', () => {
    const wet = shift();
    wet.waitress.hands.push({kind: 'COFFEE_CUP'});
    wet.hazards.spills.push({id: 's', pos: {...wet.waitress.pos}, radius: 27, ageSec: 0,
      isStinking: false, nearTableId: null, claimedByHelper: false});
    const slow = stepSimulation(walk(wet, 730, 290), .12);
    const fast = stepSimulation(walk(shift(), 730, 290), .12);
    expect(slow.waitress.slipRemaining).toBeGreaterThan(0);
    expect(slow.waitress.pos).not.toEqual(fast.waitress.pos);
    const grounded = stepSimulation(slow, 2.87);
    expect(grounded.waitress.pos).toEqual(wet.waitress.pos);
    expect(grounded.waitress.vel).toEqual({ x: 0, y: 0 });
    expect(grounded.waitress.slipRemaining).toBeGreaterThan(0);
    expect(stepSimulation(grounded, .1).waitress.slipRemaining).toBe(0);
    const end = stepSimulation(grounded, 2);
    expect(end.waitress.pos).toEqual({x:730, y:290});
    expect(end.waitress.hands).toEqual(wet.waitress.hands);
    expect(end.hazards.spills).toHaveLength(1);
  });

  it.each(['hustle_hash_1', 'extreme_hustle_hash_1', 'endless_hustle_hash'])(
    'pauses a crossing for three seconds in %s, but lets Dizzy walk up to mop safely',
    levelId => {
      const s = createInitialState({
        levelId, seed: 2014, upgrades: { ...DEFAULT_VENUE_UPGRADES },
        decor: { ...DEFAULT_VENUE_DECOR.hustle_hash }, activeBoosts: [], equippedHat: 'none',
      });
      s.hazards.spills.push({id: 'slick', pos: {...s.waitress.pos}, radius: 27, ageSec: 0,
        isStinking: false, nearTableId: null, claimedByHelper: false});
      const fallen = stepSimulation(walk(s, 730, 290), 1.5);
      expect(fallen.waitress.pos).toEqual(s.waitress.pos);
      // Contact is registered on the first substep. The timer ticks from the next.
      expect(fallen.waitress.slipRemaining).toBeCloseTo(1.5 + FIXED_STEP_MAX_DT, 6);
      expect(stepSimulation(fallen, 1.5).waitress.pos).toEqual(s.waitress.pos);
      expect(stepSimulation(fallen, 1.6).waitress.pos).not.toEqual(s.waitress.pos);
      const mop = stepSimulation(dispatchAction(s, { type: 'TAP_SPILL', spillId: 'slick' }), .2);
      expect(mop.waitress.slipRemaining ?? 0).toBe(0);
      expect(mop.waitress.moppingSpillId).toBe('slick');
    },
  );

  it('keeps the escort together when a walking guest slips', () => {
    let s = stepSimulation(shift(), 5);
    const partyId = s.parties[0].id;
    s = dispatchAction(s, {type:'SEAT_PARTY',partyId,tableId:'table_1'});
    const path = s.parties[0].walk!.tracks[1];
    const {x,y} = path[0];
    s.hazards.spills.push({id:'s',pos:{x,y},radius:27,ageSec:0,
      isStinking:false, nearTableId:null, claimedByHelper:false});
    s = stepSimulation(s, .08);
    expect(s.parties[0].slipRemaining).toBeGreaterThan(0);
    expect(s.parties[0].stateTimer).toBe(0);
    const waiting = stepSimulation(s, 2.8);
    expect(waiting.parties[0].stateTimer).toBe(0);
    expect(waiting.waitress.pos).toEqual(s.waitress.pos);
    expect(waiting.parties[0].slipRemaining).toBeGreaterThan(0);
    s = stepSimulation(s, 5);
    expect(s.parties[0].assignedTableId).toBe('table_1');
    expect(s.waitress.escortId).toBeUndefined();
    expect(s.parties[0].walk).toBeUndefined();
  });

  it('finishes a full bin trip before collecting the next dirty booth', () => {
    const s = shift();
    Object.assign(s.tables[0], { cleanState: 'dirty', dirtyDishCount: 2 });
    s.waitress.hands.push({ kind: 'DIRTY_DISHES', tableId: 'table_2', dishCount: 3 },
      { kind: 'DIRTY_DISHES', tableId: 'table_3', dishCount: 2 });
    const walking = stepSimulation(dispatchAction(s, { type: 'TAP_DISH_BIN' }), .22);
    expect(walking.waitress.currentTask?.actionType).toBe('DROP_DISH_BIN');
    const planned = dispatchAction(walking, { type: 'TAP_TABLE', tableId: 'table_1' });
    expect(walking.waitress.currentTask?.actionType).toBe('DROP_DISH_BIN');
    expect(planned.waitress.currentTask?.targetId).toBe('dish_bin');
    expect(planned.waitress.queue.map(q => q.targetId)).toEqual(['table_1']);
    const bus = stepSimulation(planned, 6);
    expect(bus.pendingEvents.findIndex(e => e.type === 'DISHES_BINNED')).toBeGreaterThanOrEqual(0);
    expect(bus.pendingEvents.findIndex(e => e.type === 'DISHES_CLEARED')).toBeGreaterThan(
      bus.pendingEvents.findIndex(e => e.type === 'DISHES_BINNED'));
    expect(bus.waitress.hands).toMatchObject([{kind: 'DIRTY_DISHES', tableId: 'table_1'}]);
    expect(bus.tables[0].cleanState).toBe('clean');
    expect(stepSimulation(dispatchAction(bus, { type: 'TAP_DISH_BIN' }), 5).waitress.hands).toEqual([]);
  });

  it('ignores accidental floor taps and stale pass slots during a pickup', () => {
    const walk = stepSimulation(dispatchAction(shift(), { type: 'TAP_COFFEE_STATION' }), .15);
    expect(walk.waitress.currentTask?.actionType).toBe('PICK_UP_COFFEE');
    const rejected = dispatchAction(walk, { type: 'TAP_PASS_SLOT', slotIndex: 0 });
    expect(rejected.waitress.currentTask).toEqual(walk.waitress.currentTask);
    const redirect = dispatchAction(walk, { type: 'TAP_FLOOR', pos: { x: 730, y: 290 } });
    expect(redirect.waitress.currentTask).toEqual(walk.waitress.currentTask);
    expect(redirect.waitress.queue).toEqual([]);
    const after = stepSimulation(redirect, 4);
    expect(after.waitress.pos).toEqual(stepSimulation(walk, 4).waitress.pos);
    expect(after.waitress.hands).toEqual([{kind:'COFFEE_CUP'}]);
  });

  it('retargets a free walk immediately without creating a job or a queued stop', () => {
    const before = shift();
    let s = stepSimulation(walk(before, 730, 290), .15);
    expect(s.waitress.pos).not.toEqual(before.waitress.pos);
    expect(s.waitress.animState).toBe('walk');
    s = walk(s, 659, 515);
    expect(s.waitress.queue).toHaveLength(0);
    expect(s.waitress.currentTask).toBeNull();
    expect(s.waitress.waypoints.at(-1)).toEqual({ x: 659, y: 515 });
    expect(stepSimulation(s, .02).waitress.pos.y).toBeGreaterThan(s.waitress.pos.y);
    s = stepSimulation(s, 3);
    expect(s.waitress.pos).toEqual({ x: 659, y: 515 });
    expect(s.waitress.currentTask).toBeNull();
    expect(s.waitress.animState).toBe('idle');
    expect(s.score).toBe(before.score);
  });

  it('lets work replace a free walk and keeps later work in order despite stray taps', () => {
    const s = walk(shift(), 940, 269);
    const serving = dispatchAction(s, { type: 'TAP_PODIUM' });
    expect(serving.waitress.currentTask?.actionType).toBe('PICK_UP_MENU');
    expect(serving.waitress.waypoints.at(-1)).toEqual(serving.stations.podium.servicePos);
    const waiting = walk(walk(serving, 650, 450), 625, 369);
    expect(waiting.waitress.currentTask).toEqual(serving.waitress.currentTask);
    expect(waiting.waitress.queue).toEqual([]);
    expect(waiting.waitress.waypoints).toEqual(serving.waitress.waypoints);
    const next = dispatchAction(waiting, { type: 'TAP_COFFEE_STATION' });
    expect(next.waitress.queue.map(q => q.actionType)).toEqual(['PICK_UP_COFFEE']);
    const revised = dispatchAction(next, { type: 'CANCEL_QUEUE_INDEX', index: 0 });
    expect(revised.waitress.currentTask).toEqual(serving.waitress.currentTask);
    expect(revised.waitress.queue).toEqual([]);
  });

  it('stops walking, clears selection and interrupts an escort without stranding the party', () => {
    const walking = stepSimulation(walk(shift(), 320, 244), .1);
    const stopped = dispatchAction(walking, { type: 'CLEAR_QUEUE' });
    expect(stopped.waitress.waypoints).toEqual([]);
    expect(stopped.waitress.animState).toBe('idle');
    const s = stepSimulation(stopped, 5);
    expect(s.waitress.pos).toEqual(stopped.waitress.pos);
    const partyId = s.waitingQueueIds[0];
    const selected = dispatchAction(walk(s, 980, 300), { type: 'TAP_WAITING_PARTY', partyId });
    expect(selected.waitress.waypoints).toEqual([]);
    expect(dispatchAction(selected, { type: 'CLEAR_QUEUE' }).selectedPartyId).toBeNull();
    const party = stepSimulation(dispatchAction(selected, { type: 'TAP_TABLE', tableId: 'table_1' }), .2);
    expect(party.waitress.escortId).toBe(partyId);
    const done = stepSimulation(dispatchAction(party, { type: 'CLEAR_QUEUE' }), 6);
    expect(done.waitress.pos).toEqual(party.waitress.pos);
    expect(done.parties.find(p => p.id === partyId)?.state).toBe('READY_TO_ORDER');
  });

  it('ignores invalid coordinates and paused taps, and stops at the room boundary', () => {
    const s = shift();
    const paused = dispatchAction(s, { type: 'SET_PAUSED', paused: true });
    expect(walk(paused, 478, 290)).toBe(paused);
    expect(walk(s, NaN, 290)).toBe(s);
    expect(walk(s, 0, 0).waitress.waypoints.at(-1)).toEqual({ x: 135, y: 228 });
  });

  it('uses the aisle around occupied booths without disturbing guests', () => {
    let s = stepSimulation(shift(), 5);
    const partyId = s.parties[0].id;
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId, tableId: 'table_1' });
    s = walk(stepSimulation(s, 5), 320, 244);
    for (let i = 0; i < 150; i++) {
      s = stepSimulation(s, .04);
      const { x, y } = s.waitress.pos;
      expect(Math.abs(x - 485) < 54 && Math.abs(y - 360) < 42).toBe(false);
    }
    expect(s.waitress.pos).toEqual({ x: 320, y: 244 });
    expect(s.tables[0].occupiedByPartyId).toBe(partyId);
  });
});

describe('Full groups and touch guidance', () => {
  it('accepts the raised station artwork and keeps the jukebox approach aligned', () => {
    const state = stepSimulation(shift(), 5);
    const { jukebox, podium } = state.stations;
    expect(jukebox.pos.x).toBeLessThan(250);
    expect(jukebox.pos.x).toBe(jukebox.servicePos.x);
    for (const scale of [.54, 1, 2]) {
      expect(hitTestWorld(state, jukebox.pos.x, jukebox.pos.y - 50, scale)?.kind).toBe('jukebox');
      expect(hitTestWorld(state, podium.pos.x, podium.pos.y - 41, scale)?.kind).toBe('podium');
    }
    expect(dispatchAction(state, { type: 'TAP_JUKEBOX' }).waitress.currentTask?.targetPos).toEqual(jukebox.servicePos);
  });

  it('selects all six illustrated members in each line position, preserving the podium and jukebox', () => {
    const s = stepSimulation(shift(), 5);
    const p = s.parties[0];
    p.size = 6;
    for (const [index, pos] of VENUE_LAYOUTS.hustle_hash.stations.queueSlots.entries()) {
      p.pos = { ...pos };
      p.queueSlot = index;
      for (let member = 0; member < 6; member++) {
        const m = lineMember(6, index, member);
        const hit = hitTestWorld(s, pos.x + m.x, pos.y + m.y - 25, .54);
        expect(hit?.id).toBe(p.id);
      }
      const { podium, jukebox } = s.stations;
      expect(hitTestWorld(s, podium.pos.x, podium.pos.y, .54)?.kind).toBe('podium');
      expect(hitTestWorld(s, jukebox.pos.x, jukebox.pos.y, .54)?.kind).toBe('jukebox');
    }
  });

  it('keeps every head separate at the largest table', () => {
    const table = { ...shift().tables[0], ...VENUE_LAYOUTS.lagoon_luau.tables[4] };
    const anchors = table.seatOffsets.map(o => seatAnchor(table, o));
    expect(anchors).toHaveLength(6);
    for (const [i, a] of anchors.entries()) {
      for (const b of anchors.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(42);
    }
  });

  it('routes both raised snack and order prompts to their booth', () => {
    const s = stepSimulation(shift(), 5);
    const table = s.tables[2];
    const p = s.parties[0];
    Object.assign(p, { assignedTableId: table.id, state: 'READY_TO_ORDER',
      snackRequested: true, snackRequestedDishId: 'ds_key_lime_tart' });
    table.occupiedByPartyId = p.id;
    for (const x of [-21, 23]) {
      expect(hitTestWorld(s, table.pos.x + x, table.pos.y - 97, .52)?.id).toBe(table.id);
    }
  });

  it('guides the first seat, lets floor taps deselect and makes order bubbles tappable', () => {
    let s = shift();
    expect(firstServiceHint(s)?.body).toMatch(/floor/);
    s = stepSimulation(s, 5);
    const partyId = s.parties[0].id;
    expect(firstServiceHint(s)?.highlightTargetId).toBe(partyId);
    s = dispatchAction(s, { type: 'TAP_WAITING_PARTY', partyId });
    expect(firstServiceHint(s)?.highlightTargetId).toMatch(/^table_/);
    expect(walk(s, 640, 340).selectedPartyId).toBeNull();
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    s = stepSimulation(s, 7);
    expect(hitTestWorld(s, 485, 294, 1)?.id).toBe('table_1');
    // Outer edge, guest's head, tabletop and heart strip all refer to the same booth.
    for (const [x, y] of [[549, 360], [425, 310], [485, 360], [485, 413]]) {
      expect(hitTestWorld(s, x, y, .48)?.id).toBe('table_1');
    }
    expect(firstServiceHint(s)?.highlightTargetId).toBe('table_1');
  });
});
