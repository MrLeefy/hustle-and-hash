import { describe, expect, it } from 'vitest';
import { DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES, VENUE_LAYOUTS } from '../../src/data';
import { consumeEvents, createInitialState, dispatchAction, stepSimulation } from '../../src/engine';
import { hitTestWorld } from '../../src/renderer';
import { beginShift, clearShift, loadShift, takeUpdateResume, SHIFT_KEY } from '../../src/storage/shiftCheckpoint';

function testStore() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

function game(levelId = 'hustle_hash_5') {
  return consumeEvents(createInitialState({
    levelId, seed: 78, upgrades: { ...DEFAULT_VENUE_UPGRADES, venue_helper: 1 },
    decor: { ...DEFAULT_VENUE_DECOR.hustle_hash }, activeBoosts: ['carry_four', 'fast_waitress'],
    equippedHat: 'diner_visor',
  })).state;
}

describe('Unfinished shifts', () => {
  it('skips legacy floor jobs on update while preserving real tasks and the new jukebox location', () => {
    const store = testStore();
    const state = game();
    const walk = { id: 'old', actionType: 'WALK_TO', targetId: 'floor', targetPos: { x: 500, y: 460 } };
    const song = { id: 'song', actionType: 'ACTIVATE_JUKEBOX', targetId: 'jukebox', targetPos: { x: 250, y: 234 } };
    Object.assign(state.waitress, { currentTask: walk, queue: [song, walk], waypoints: [walk.targetPos] });
    state.stations.jukebox.pos.x = 250;
    store.setItem(SHIFT_KEY, JSON.stringify({state}));
    const saved = loadShift(store)!.state;
    expect(saved.waitress.currentTask).toBeNull();
    expect(saved.waitress.waypoints).toEqual([]);
    expect(saved.waitress.queue).toEqual([{...song, targetPos: saved.stations.jukebox.servicePos}]);
    expect(saved.stations.jukebox.pos.x).toBeLessThan(250);
  });

  it.each(['hustle_hash_5', 'endless_hustle_hash', 'moonbase_malt_4'])(
    'continues %s at the same tick, preserving RNG, queue, zoom, helpers and boosts', level => {
      const store = testStore();
      const state = game(level);
      const run = beginShift({ state }, store);
      const next = consumeEvents(stepSimulation(state, 21)).state;
      const walking = dispatchAction(next, { type: 'TAP_FLOOR', pos: { x: 658, y: 462 } });
      const paused = dispatchAction(walking, { type: 'SET_PAUSED', paused: true });
      const views = { landscape: { x: 633, y: 412, zoom: 1.6 } };
      // Saves from before the game was landscape only also hold an upright view.
      const older = { portrait: { x: 632, y: 358, zoom: 2.25 }, ...views };
      run.write(paused, older);
      const saved = loadShift(store)!;
      expect(saved.views).toEqual(views);
      expect(saved.state).toEqual(walking);
      expect(stepSimulation(saved.state, 2)).toEqual(stepSimulation(walking, 2));
    },
  );

  it('auto-resumes only once on update, in the same tab and for the same shift', () => {
    const store = testStore();
    const session = testStore();
    const state = game('hustle_hash_21');
    const views = { landscape: { x: 500, y: 310, zoom: 1.6 } };
    const run = beginShift({ state }, store);
    expect(run.prepareUpdate(state, views, session)).toBe(true);
    expect(takeUpdateResume(testStore(), store)).toBe(false);
    expect(takeUpdateResume(session, store)).toBe(true);
    expect(takeUpdateResume(session, store)).toBe(false);
    expect(run.prepareUpdate(state, views, session)).toBe(true);
    beginShift({ state: game() }, store);
    expect(takeUpdateResume(session, store)).toBe(false);
    expect(run.prepareUpdate(state, views, session)).toBe(false);
  });

  it('blocks update reload when the latest shift cannot be saved', () => {
    const state = game();
    const store = testStore();
    const session = testStore();
    const run = beginShift({ state }, store);
    store.setItem = () => { throw Error('full'); };
    const view = { x: 0, y: 360, zoom: 2.25 };
    expect(run.prepareUpdate(stepSimulation(state, 8), { landscape: view }, session)).toBe(false);
    expect(takeUpdateResume(session, store)).toBe(false);
    expect(loadShift(store)?.state.elapsedSec).toBe(0);
  });

  it.each([0, -1, 99, null])('drops invalid arrival pace %s so guests still come', arrivalPace => {
    const store = testStore();
    store.setItem(SHIFT_KEY, JSON.stringify({ state: { ...game(), arrivalPace } }));
    expect(loadShift(store)!.state.arrivalPace).toBeUndefined();
  });

  it.each([0, -1, 3, null])('repairs invalid speed %s before simulating a saved shift', speedMultiplier => {
    const store = testStore();
    const original = game();
    store.setItem(SHIFT_KEY, JSON.stringify({ state: { ...original, speedMultiplier } }));
    const restored = loadShift(store)!.state;
    expect(restored.speedMultiplier).toBe(1);
    expect(restored.activeBoosts).toEqual(original.activeBoosts);
    expect(stepSimulation(restored, 1).elapsedSec).toBeCloseTo(1);
  });

  it('keeps a damaged booth or a dangling party reference out of the renderer', () => {
    const store = testStore();
    for (const damage of [
      (s: ReturnType<typeof game>) => s.tables[0].seatOffsets.pop(),
      (s: ReturnType<typeof game>) => { s.tables[0].occupiedByPartyId = 'missing'; },
      (s: ReturnType<typeof game>) => s.waitingQueueIds.push('missing'),
      (s: ReturnType<typeof game>) => { s.waitress.pos.x = NaN; },
    ]) {
      const state = game();
      damage(state);
      store.setItem(SHIFT_KEY, JSON.stringify({ state }));
      expect(loadShift(store)).toBeNull();
    }
  });

  it.each([
    ['missing guest timer', (s: ReturnType<typeof game>) => { s.parties[0].stateTimer = NaN; }],
    ['unhandled guest state', (s: ReturnType<typeof game>) => { Object.assign(s.parties[0], { state: 'STUCK' }); }],
    ['missing place in line', (s: ReturnType<typeof game>) => { s.waitingQueueIds.shift(); }],
    ['missing booth reservation', (s: ReturnType<typeof game>) => {
      s.waitingQueueIds.shift();
      s.parties[0].state = 'READY_TO_ORDER';
      s.parties[0].assignedTableId = s.tables[0].id;
    }],
    ['missing stove slots', (s: ReturnType<typeof game>) => { s.kitchen.stoveSlots = []; }],
    ['missing pass slots', (s: ReturnType<typeof game>) => { s.kitchen.passSlots = []; }],
  ] as const)('does not offer an unfinishable shift with %s', (_, damage) => {
    const store = testStore();
    const state = stepSimulation(game(), 6);
    expect(state.waitingQueueIds[0]).toBe(state.parties[0].id);
    damage(state);
    store.setItem(SHIFT_KEY, JSON.stringify({ state }));
    expect(loadShift(store)).toBeNull();
  });

  it('prevents a stale tab from replacing or paying out a resumed or finished shift', () => {
    const store = testStore();
    const first = beginShift({ state: game() }, store);
    const second = beginShift(loadShift(store)!, store);
    first.write(game('endless_hustle_hash'));
    expect(first.finish()).toBe(false);
    expect(loadShift(store)?.state.mode).toBe('career');
    expect(second.finish()).toBe(true);
    expect(second.finish()).toBe(false);
    second.write(game());
    expect(loadShift(store)).toBeNull();
  });

  it('a failed first write cannot claim a newer shift when storage recovers', () => {
    const store = testStore();
    const originalWrite = store.setItem;
    store.setItem = () => { throw Error('storage full'); };
    const older = beginShift({ state: game() }, store);
    store.setItem = originalWrite;
    const newer = beginShift({ state: game('lagoon_luau_1') }, store);
    expect(older.ownsShift()).toBe(false);
    expect(older.write(game())).toBe(false);
    expect(older.finish()).toBe(false);
    expect(newer.ownsShift()).toBe(true);
    expect(loadShift(store)?.state.levelId).toBe('lagoon_luau_1');
  });

  it('tolerates corrupt or unavailable storage, and clears recovery on a reset', () => {
    const store = testStore();
    for (const text of ['{', '{}', '{"state":{"levelId":"missing"}}', JSON.stringify({ state: { ...game(), status: 'won' } })]) {
      store.setItem(SHIFT_KEY, text);
      expect(loadShift(store)).toBeNull();
    }
    const run = beginShift({ state: game() }, store);
    clearShift(store);
    expect(run.ownsShift()).toBe(false);
    expect(loadShift(store)).toBeNull();
    expect(beginShift({ state: game() }, null).finish()).toBe(true);
  });

  it.each(['hustle_hash_5', 'lagoon_luau_1', 'moonbase_malt_4'])(
    'allows a generous thumb margin around the bin without stealing booth or spill taps in %s', level => {
      const state = game(level);
      const { x, y } = VENUE_LAYOUTS[state.venueId].stations.dishBinPos;
      for (const scale of [.54, 1, 1.6]) {
        const pad = Math.max(55, 39 / scale);
        for (const dir of [-1, 1]) {
          expect(hitTestWorld(state, x + pad * dir, y - 5, scale)?.kind).toBe('dish_bin');
          expect(hitTestWorld(state, x, y - 6 + pad * dir, scale)?.kind).toBe('dish_bin');
        }
        for (const booth of state.tables) {
          expect(hitTestWorld(state, booth.pos.x, booth.pos.y, scale)?.kind).toBe('table');
        }
      }
      state.hazards.spills.push({
        id: 'near-bin', pos: { x: x - 65, y }, ageSec: 0, radius: 25,
        nearTableId: 'table_1', claimedByHelper: false, isStinking: false,
      });
      expect(hitTestWorld(state, x - 65, y, .54)?.kind).toBe('spill');
      expect(hitTestWorld(state, x - 110, y, .54)?.kind).not.toBe('dish_bin');
    },
  );
});
