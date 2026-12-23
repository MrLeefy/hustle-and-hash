import { describe, expect, it } from 'vitest';
import { FIRE, PIANO, ROOM_FEATURES, SPOTLIGHT, TIDE, VENUE_LIST } from '../../src/data';
import {
  computeSeatedDecayRate, createInitialState, dispatchAction, floorSpeed, fireLow, litTable, pianoReady,
  serveInSpotlight, stepRoomFeature, stepSimulation, tideClock,
} from '../../src/engine';
import { getWorldInteractiveEntries } from '../../src/renderer/hitTest';
import { beginShift, loadShift } from '../../src/storage/shiftCheckpoint';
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
    stepRoomFeature(s, .1, () => undefined);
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
      expect(feature.fromShift).toBeGreaterThanOrEqual(3);
      expect(feature.fromShift).toBeLessThanOrEqual(6);
      expect(start(id + '_' + (feature.fromShift - 1)).roomFeature).toBeUndefined();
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
  it('washes messes away from right to left, then leaves a slow aisle that dries', () => {
    const s = quiet('lagoon_luau_9');
    spill(s, 'left', 300);
    spill(s, 'right', 1000);
    run(s, TIDE.firstSec + TIDE.warnSec - .3);
    expect(s.hazards.spills).toHaveLength(2);
    expect(floorSpeed(s)).toBe(1);
    run(s, 1);
    expect(s.hazards.spills.map(x => x.id)).toEqual(['left']);
    run(s, TIDE.rollSec);
    expect(s.hazards.spills).toEqual([]);
    expect(s.breakdown.hazardBonusPoints).toBe(100);
    s.waitress.pos = { x: 640, y: 470 };
    expect(floorSpeed(s)).toBe(TIDE.speed);
    s.waitress.pos = { x: 640, y: 640 };
    expect(floorSpeed(s)).toBe(1);
    run(s, TIDE.wetSec);
    s.waitress.pos = { x: 640, y: 470 };
    expect(floorSpeed(s)).toBe(1);
    expect(tideClock(s)).toBeNull();
    expect(s.roomFeature!.atSec - s.elapsedSec).toBeGreaterThan(TIDE.gapSec[0] - 2);
  });

  it('leaves the mess Dizzy is scrubbing', () => {
    const s = quiet('lagoon_luau_9');
    spill(s, 'mine', 800);
    s.waitress.moppingSpillId = 'mine';
    run(s, TIDE.firstSec + TIDE.warnSec + TIDE.rollSec + 1);
    expect(s.hazards.spills).toHaveLength(1);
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
