import { describe, expect, it } from 'vitest';
import { FIRE, PIANO, ROOM_FEATURES, SPOTLIGHT, TIDE, VENUE_LIST } from '../../src/data';
import {
  computeSeatedDecayRate, createInitialState, dispatchAction, floorSpeed, fireLow, litTable, pianoReady,
  serveInSpotlight, stepRoomFeature, stepSimulation, tideClock,
} from '../../src/engine';
import { getWorldInteractiveEntries, hitTestWorld } from '../../src/renderer/hitTest';
import { complaintPosition } from '../../src/renderer/figureLayout';
import { buildVenueObstacles, hasLineOfSight } from '../../src/engine/navigation';
import { stepSaloonWind } from '../../src/engine/saloon';
import { cleanSpill, helperCleanSeconds } from '../../src/engine/hazards';
import { beginShift, loadShift, SHIFT_KEY } from '../../src/storage/shiftCheckpoint';
import { extractTutorialToastsFromEvents } from '../../src/ui/helpers/tutorials';
import type { GameState, TableState } from '../../src/types';

const start = (levelId: string, seed = 5) => createInitialState({
  levelId, seed, upgrades: {} as never, decor: {} as never, activeBoosts: [], equippedHat: 'none',
});

/** Runs the clock with nobody but the guests given. */
function quiet(levelId: string) {
  const s = start(levelId);
  s.nextWaveIndex = s.totalPlannedParties = 0;
  s.waitress.pos = { x: 640, y: 660 };
  return s;
}

function run(s: GameState, sec: number) {
  for (let t = 0; t < sec; t += .1) {
    s.elapsedSec += .1;
    stepRoomFeature(s, .1);
  }
}

function seat(s: GameState, table: TableState, state: 'READY_TO_ORDER' | 'EATING' = 'READY_TO_ORDER') {
  const played = stepSimulation(start('hustle_hash_1'), 4);
  const party = structuredClone(played.parties[0]);
  Object.assign(party, { id: 'guest_' + table.id, state, assignedTableId: table.id, queueSlot: null, pos: { ...table.pos }, hearts: 2, maxHearts: 3 });
  table.occupiedByPartyId = party.id;
  s.parties.push(party);
  return party;
}

function spill(s: GameState, id: string, x: number, y = 560) {
  s.hazards.spills.push({ id, pos: { x, y }, radius: 24, ageSec: 0, isStinking: false, nearTableId: null, claimedByHelper: false });
}

function store() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
  };
}

describe('Each location has its own special feature', () => {
  it('starts within the first few shifts, in Story, Hard and Endless', () => {
    for (const { id } of VENUE_LIST) {
      const feature = ROOM_FEATURES[id];
      expect(start('endless_' + id).roomFeature?.kind).toBe(feature?.kind);
      if (!feature) continue;
      if (id === 'lagoon_luau') expect(feature.fromShift).toBe(1);
      else expect(feature.fromShift).toBeGreaterThanOrEqual(3);
      expect(feature.fromShift).toBeLessThanOrEqual(6);
      if (feature.fromShift > 1) expect(start(id + '_' + (feature.fromShift - 1)).roomFeature).toBeUndefined();
      expect(start(id + '_' + feature.fromShift).roomFeature?.kind).toBe(feature.kind);
      expect(start('extreme_' + id + '_' + feature.fromShift).roomFeature?.kind).toBe(feature.kind);
    }
    expect(new Set(Object.values(ROOM_FEATURES).map(f => f.kind)).size).toBe(4);
  });

  it('leaves the order of arrivals alone and repeats exactly for a seed', () => {
    const a = stepSimulation(start('lagoon_luau_9', 77), 95), b = stepSimulation(start('lagoon_luau_9', 77), 95);
    expect(a).toEqual(b);
    const without = start('lagoon_luau_9', 77);
    delete without.roomFeature;
    expect(stepSimulation(without, 20).parties).toEqual(stepSimulation(start('lagoon_luau_9', 77), 20).parties);
  });

  it('explains itself in one line, once', () => {
    const s = start('rusty_spur_5');
    const events = [{ type: 'ROOM_FEATURE', feature: 'piano', phase: 'ready', pos: { x: 0, y: 0 } }] as const;
    const [tip] = extractTutorialToastsFromEvents(events, s, new Set());
    expect(tip.body.length).toBeLessThan(90);
    expect(extractTutorialToastsFromEvents(events, s, new Set([tip.key]))).toEqual([]);
  });

  it('stops with the clock when paused', () => {
    const s = dispatchAction(stepSimulation(start('hollywood_9'), 30), { type: 'SET_PAUSED', paused: true });
    expect(stepSimulation(s, 60).roomFeature).toEqual(s.roomFeature);
  });

  it('resumes from a checkpoint and refuses a damaged one', () => {
    const disk = store();
    const s = stepSimulation(start('hollywood_9'), 30);
    beginShift({ state: s }, disk);
    expect(loadShift(disk)?.state.roomFeature).toEqual(s.roomFeature);
    const older = structuredClone(s);
    delete older.roomFeature;
    beginShift({ state: older }, disk);
    expect(loadShift(disk)?.state.roomFeature).toBeUndefined();
    for (const bad of [{ kind: 'tide' }, { atSec: null }, { rng: .5 }, { tableId: 'table_99' }]) {
      beginShift({ state: { ...s, roomFeature: { ...s.roomFeature!, ...bad } as never } }, disk);
      expect(loadShift(disk)).toBeNull();
    }
  });
});

describe('The tide', () => {
  it('brings litter, leaves guest messes and gives no free cleanup points', () => {
    const s = quiet('lagoon_luau_9');
    spill(s, 'left', 300);
    spill(s, 'right', 1000);
    run(s, TIDE.firstSec + TIDE.warnSec - .3);
    expect(s.hazards.spills).toHaveLength(2);
    expect(floorSpeed(s)).toBe(1);
    run(s, 1);
    expect(s.hazards.spills.map(x => x.id)).toEqual(['left', 'right']);
    expect(s.roomFeature?.drift?.length).toBeGreaterThanOrEqual(3);
    run(s, TIDE.rollSec);
    expect(s.hazards.spills.filter(m => !m.debris).map(m => m.id)).toEqual(['left', 'right']);
    expect(s.hazards.spills.filter(m => m.debris).length).toBeGreaterThanOrEqual(3);
    expect(s.breakdown.hazardBonusPoints).toBe(0);
    s.waitress.pos = { x: 640, y: 470 };
    expect(floorSpeed(s)).toBe(TIDE.speed);
    s.waitress.pos = { x: 640, y: 640 };
    expect(floorSpeed(s)).toBe(1);
    run(s, TIDE.wetSec);
    s.waitress.pos = { x: 640, y: 470 };
    expect(floorSpeed(s)).toBe(1);
    expect(tideClock(s)).toBeNull();
    expect(s.roomFeature!.atSec).toBeGreaterThan(s.elapsedSec);
  });

  it('leaves the mess Dizzy is scrubbing', () => {
    const s = quiet('lagoon_luau_9');
    spill(s, 'mine', 800);
    s.waitress.moppingSpillId = 'mine';
    run(s, TIDE.firstSec + TIDE.warnSec + TIDE.rollSec + 1);
    expect(s.hazards.spills.some(m => m.id === 'mine')).toBe(true);
  });

  it('schedules 5–8 waves of 3–8 reachable items on every Lagoon shift with no late waves', () => {
    const sizes = new Set<number>(), counts = new Set<number>();
    for (const mode of ['', 'extreme_']) for (let i = 1; i <= 30; i++) {
      const s = start(mode + 'lagoon_luau_' + i, i * 101);
      const obstacles = buildVenueObstacles(s);
      const ids = new Set<string>();
      let count = 0;
      while (s.roomFeature!.atSec < s.shiftDurationSec) {
        const at = s.roomFeature!.atSec;
        run(s, at + TIDE.warnSec + TIDE.rollSec - s.elapsedSec + .2);
        const items = s.hazards.spills;
        expect(items.length).toBeGreaterThanOrEqual(3);
        expect(items.length).toBeLessThanOrEqual(8);
        sizes.add(items.length);
        for (const {id, pos} of items) {
          expect(ids.has(id)).toBe(false);
          ids.add(id);
          expect(obstacles.some(o => pos.x > o.x1 && pos.x < o.x2 && pos.y > o.y1 && pos.y < o.y2)).toBe(false);
          expect(hitTestWorld(s, pos.x, pos.y, .5)?.id).toBe(id);
        }
        count++;
        run(s, TIDE.wetSec);
        expect(s.roomFeature!.atSec).toBeGreaterThan(at);
      }
      counts.add(count);
      expect(s.pendingEvents.filter(e => e.type === 'ROOM_FEATURE')).toHaveLength(count);
      expect(s.rngState).toBe(s.seed);
    }
    expect([...counts].sort()).toEqual([5, 6, 7, 8]);
    expect([...sizes].sort()).toEqual([3, 4, 5, 6, 7, 8]);
  });

  it('keeps in-flight beach finds through a reload and never brings more after closing', () => {
    const state = start('lagoon_luau_7');
    run(state, TIDE.firstSec + TIDE.warnSec + .1);
    const data = store();
    beginShift({state}, data).write(state);
    const loaded = loadShift(data)!.state;
    expect(loaded.roomFeature?.drift).toEqual(state.roomFeature?.drift);
    run(loaded, TIDE.rollSec);
    expect(loaded.hazards.spills).toHaveLength(state.roomFeature!.drift!.length);
    const ids = loaded.hazards.spills.map(m => m.id);
    loaded.status = 'last_call';
    run(loaded, 60);
    expect(loaded.hazards.spills.map(m => m.id)).toEqual(ids);
  });

  it('does not change the number or types of finds on account of a slower robot', () => {
    const fast = start('lagoon_luau_30', 111);
    const slow = structuredClone(fast);
    for (let i = 0; i < 8; i++) {
      for (const s of [fast, slow]) {
        run(s, s.roomFeature!.atSec - s.elapsedSec + TIDE.warnSec + TIDE.rollSec + .1);
        run(s, TIDE.wetSec);
      }
      const wave = (s: GameState) => s.hazards.spills.filter(m => !m.claimedByHelper).map(m => m.debris);
      expect(wave(slow)).toEqual(wave(fast));
      fast.hazards.spills = [];
      slow.hazards.spills = slow.hazards.spills.slice(-1);
      slow.hazards.spills[0].claimedByHelper = true;
    }
  });

  it('keeps late cleanup taps and bot jobs when the next tide lands in the same place', () => {
    const s = start('lagoon_luau_18');
    run(s, TIDE.firstSec + .2);
    const drift = s.roomFeature!.drift!;
    for (const [i, { pos }] of drift.slice(0, 2).entries()) {
      spill(s, 'old' + i, pos.x, pos.y);
      Object.assign(s.hazards.spills.at(-1)!, { kind: 'trash', debris: 'fish', claimedByHelper: i === 1 });
    }
    const tapped = dispatchAction(s, { type: 'TAP_SPILL', spillId: 'old0' });
    run(tapped, TIDE.warnSec + TIDE.rollSec);
    expect(tapped.waitress.currentTask?.targetId).toBe('old0');
    expect(tapped.hazards.spills).toHaveLength(drift.length + 2);
    for (const item of tapped.hazards.spills) {
      expect(hitTestWorld(tapped, item.pos.x, item.pos.y, .5)?.id).toBe(item.id);
    }
  });

  it('starts complaints earlier for a crowded floor, and only at nearby booths', () => {
    const s = quiet('hustle_hash_1');
    const table = s.tables[0];
    seat(s, table);
    seat(s, s.tables.at(-1)!);
    for (const x of [240, 300, 360]) spill(s, 'trash' + x, x, table.pos.y);
    expect(stepSimulation(s, 3).parties[0].complaintId).toBeUndefined();
    spill(s, 'near', table.pos.x - 90, table.pos.y + 90);
    expect(stepSimulation(s, 1.9).parties[0].complaintId).toBeUndefined();
    const after = stepSimulation(s, 2.2);
    expect(after.parties[0].complaintId).toBeTruthy();
    expect(after.parties[1].complaintId).toBeUndefined();
  });

  it('lets Dizzy scoop nearby beach items without deleting coffee or distant litter', () => {
    const s = start('lagoon_luau_1');
    s.waitress.pos = { x: 640, y: 470 };
    for (const x of [540, 640, 720, 820, 1000]) {
      spill(s, 'item' + x, x, 470);
      if (x !== 720) Object.assign(s.hazards.spills.at(-1)!, { kind:'trash', debris:'fish' });
    }
    const active = dispatchAction(s, { type:'TAP_SPILL', spillId:'item640' });
    expect(stepSimulation(active, 1).hazards.spills).toHaveLength(5);
    const finished = stepSimulation(active, 1.5);
    expect(finished.hazards.spills.map(m => m.id)).toEqual(['item720', 'item820', 'item1000']);
    expect(finished.breakdown.hazardBonusPoints).toBe(10);
  });

  it('points to the offending mess, limits drain to one per booth and shows relief only after the last', () => {
    const s = quiet('hustle_hash_1');
    const table = s.tables[0];
    seat(s, table);
    for (const x of [-120, 120]) spill(s, 'mess' + x, table.pos.x + x, table.pos.y);
    const single = structuredClone(s);
    single.hazards.spills.pop();
    const after = stepSimulation(s, 8);
    const guest = after.parties[0];
    expect(guest.hearts).toBeCloseTo(stepSimulation(single, 8).parties[0].hearts, 6);
    const icon = complaintPosition(table);
    expect(hitTestWorld(after, icon.x, icon.y, .5)?.id).toBe('mess-120');
    cleanSpill(after, 'mess-120', false);
    expect(guest.complaintId).toBe('mess120');
    expect(guest.relievedSec).toBeUndefined();
    cleanSpill(after, 'mess120', true);
    expect(guest.complaintId).toBeUndefined();
    expect(guest.relievedSec).toBeGreaterThan(0);
  });

  it.each([[1, 6, 8, 10], [2, 3, 4, 5], [3, 1, 1.5, 2]])('uses tier %i for each kind of cleanup', (tier, fast, medium, slow) => {
    const s = quiet('hustle_hash_1');
    spill(s, 'paper', 640);
    const mess = s.hazards.spills[0];
    expect(helperCleanSeconds(tier, { ...mess, kind:'trash' })).toBe(fast);
    expect(helperCleanSeconds(tier, { ...mess, kind:'food' })).toBe(medium);
    expect(helperCleanSeconds(tier, { ...mess, kind:'drink' })).toBe(slow);
    expect(helperCleanSeconds(tier, { ...mess, kind:'trash', debris:'fish' })).toBe(slow);
  });
});

describe('Rusty Spur wind', () => {
  it.each(['rusty_spur_1', 'rusty_spur_6', 'extreme_rusty_spur_11', 'rusty_spur_21', 'endless_rusty_spur'])(
    'rolls from the door around every booth and leaves reachable, persistent litter in %s', level => {
      const s = start(level, 12345);
      const solids = buildVenueObstacles(s);
      const piano = structuredClone(s.roomFeature);
      const before = s.rngState;
      const seen = new Set<string>();
      for (let i = 0; i < 5; i++) {
        s.elapsedSec = s.hazards.wind?.nextSec ?? 7;
        stepSaloonWind(s);
        const rolls = s.hazards.wind!.rolling;
        if (!i) expect(rolls.length).toBeGreaterThanOrEqual(2);
        for (const { path } of rolls) {
          expect(path[0]).toMatchObject({ x: 45, y: 635 });
          for (let j = 1; j < path.length; j++) {
            expect(hasLineOfSight(path[j - 1], path[j], solids)).toBe(true);
          }
        }
        s.elapsedSec += 6;
        stepSaloonWind(s);
        const litter = s.hazards.spills;
        expect(litter.length).toBeLessThanOrEqual(8);
        expect(litter.length).toBe(seen.size + rolls.length);
        for (const item of litter) {
          expect(item.debris).toBe('tumbleweed');
          expect(hitTestWorld(s, item.pos.x, item.pos.y, .5)?.id).toBe(item.id);
          seen.add(item.id);
        }
      }
      expect(seen.size).toBeGreaterThanOrEqual(5);
      expect(s.rngState).toBe(before);
      expect(s.roomFeature).toEqual(piano);
      s.status = 'last_call';
      s.elapsedSec += 40;
      stepSaloonWind(s);
      expect(s.hazards.wind).toBeUndefined();
      expect(s.hazards.spills).toHaveLength(seen.size);
    });

  it('resumes mid-roll, lets a robot clean the floor, and leaves the piano playable', () => {
    const s = start('rusty_spur_5');
    const disk = store();
    const gust = stepSimulation(s, 7.7);
    beginShift({ state: gust }, disk);
    const restored = loadShift(disk)!.state;
    expect(restored.hazards.wind).toEqual(gust.hazards.wind);
    const dirty = stepSimulation(restored, 8);
    expect(dirty.hazards.spills.length).toBeGreaterThanOrEqual(2);
    expect(pianoReady(dirty)).toBe(true);
    const bot = createInitialState({
      levelId: 'rusty_spur_5', seed: s.seed, upgrades: { ...s.upgrades, venue_helper: 3 },
      decor: s.decor, activeBoosts: [], equippedHat: 'none',
    });
    const swept = stepSimulation(bot, 26);
    expect(swept.hazards.spills).toHaveLength(0);
    expect(swept.pendingEvents.some(e => e.type === 'SPILL_CLEANED' && e.byHelper)).toBe(true);
  });
});

describe('Coffee rounds on resume', () => {
  it('credits the first cup of an old two-cup order once and leaves the new order stable', () => {
    const s = start('hustle_hash_3');
    const guest = seat(s, s.tables[0]);
    guest.archetype = 'fizz';
    guest.coursesRemaining = 1;
    const disk = store();
    disk.setItem(SHIFT_KEY, JSON.stringify({ state: s }));
    const resumed = loadShift(disk)!.state;
    expect(resumed.parties[0].coursesRemaining).toBe(2);
    beginShift({ state: resumed }, disk);
    expect(loadShift(disk)!.state.parties[0].coursesRemaining).toBe(2);
    guest.state = 'READY_FOR_CHECK';
    guest.coursesRemaining = 0;
    disk.setItem(SHIFT_KEY, JSON.stringify({ state: s }));
    expect(loadShift(disk)!.state.parties[0].coursesRemaining).toBe(0);
  });
});

describe('The piano', () => {
  it('cheers everyone up with one tap, then needs a rest', () => {
    let s = quiet('rusty_spur_9');
    const party = seat(s, s.tables[0]);
    expect(dispatchAction(s, { type: 'TAP_ROOM_FEATURE' }).parties[0].hearts).toBe(2);
    run(s, PIANO.firstSec + .2);
    expect(pianoReady(s)).toBe(true);
    expect(getWorldInteractiveEntries(s).find(e => e.kind === 'room_feature')?.meta?.ready).toBe(true);
    s = dispatchAction(s, { type: 'TAP_ROOM_FEATURE' });
    expect(s.parties[0].hearts).toBeCloseTo(party.hearts + PIANO.hearts);
    expect(s.waitress.currentTask).toBeNull();
    expect(pianoReady(s)).toBe(false);
    expect(dispatchAction(s, { type: 'TAP_ROOM_FEATURE' }).parties[0].hearts).toBe(s.parties[0].hearts);
  });
});

describe('The fireplace', () => {
  it('is lit by Dizzy and slows the clock at the booths in its glow', () => {
    let s = quiet('frostbite_9');
    const far = seat(s, s.tables[0]), near = seat(s, s.tables[2]);
    const [cold, plain] = [computeSeatedDecayRate(s, near), computeSeatedDecayRate(s, far)];
    s = dispatchAction(s, { type: 'TAP_ROOM_FEATURE' });
    s = dispatchAction(s, { type: 'TAP_ROOM_FEATURE' });
    expect([s.waitress.currentTask, ...s.waitress.queue].filter(t => t?.actionType === 'STOKE_FIRE')).toHaveLength(1);
    s.nextSpillAtSec = 0;
    for (let i = 0; i < 80 && !s.roomFeature!.untilSec; i++) s = stepSimulation(s, .1);
    expect(s.roomFeature!.untilSec).toBeGreaterThan(s.elapsedSec + FIRE.burnSec - 1);
    expect(fireLow(s)).toBe(false);
    expect(computeSeatedDecayRate(s, s.parties[1])).toBeCloseTo(cold * FIRE.decay);
    expect(computeSeatedDecayRate(s, s.parties[0])).toBeCloseTo(plain);
    run(s, FIRE.burnSec);
    expect(fireLow(s)).toBe(true);
    expect(computeSeatedDecayRate(s, s.parties[1])).toBeCloseTo(cold);
  });
});

describe('The spotlight', () => {
  it('lands on a waiting booth and pays once for serving it in time', () => {
    const s = quiet('hollywood_9');
    run(s, SPOTLIGHT.firstSec + 1);
    expect(litTable(s)).toBeUndefined();
    seat(s, s.tables[0], 'EATING');
    seat(s, s.tables[1]);
    run(s, SPOTLIGHT.retrySec + .2);
    expect(litTable(s)?.id).toBe(s.tables[1].id);
    serveInSpotlight(s, s.tables[0]);
    expect(s.score).toBe(0);
    serveInSpotlight(s, s.tables[1]);
    serveInSpotlight(s, s.tables[1]);
    expect(s.score).toBe(SPOTLIGHT.points);
    expect(litTable(s)).toBeUndefined();
  });

  it('moves on without a penalty', () => {
    const s = quiet('hollywood_9');
    seat(s, s.tables[1]);
    run(s, SPOTLIGHT.firstSec + SPOTLIGHT.litSec + 1);
    expect(litTable(s)).toBeUndefined();
    expect(s.score).toBe(0);
    expect(s.parties[0].hearts).toBe(2);
    expect(s.roomFeature!.atSec).toBeGreaterThan(s.elapsedSec);
  });
});
