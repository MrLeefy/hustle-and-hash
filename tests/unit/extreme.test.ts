import { describe, expect, it } from 'vitest';
import { HARD_PATIENCE_LOSS, hatBonus, HAT_LIST, DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES, EXTREME_LEVELS, LEVELS, SCORE_PER_COIN } from '../../src/data';
import { activateJukebox, applyPartyHeartDelta, cloneGameState, createInitialState, dispatchAction,
  computeLineDecayRate, computeSeatedDecayRate, seatParty,
  cleanSpill, spawnSpillNearTable, dropTicketsOnOrderWheel, interactWithTable, pickUpCookedDish, stepSimulation } from '../../src/engine';
import { assembleParty, partyRoles } from '../../src/engine/extreme';
import { createPersistenceApi, createDefaultSaveData, sanitizeSaveData } from '../../src/storage/persistence';
import { mergeSaveData } from '../../src/cloud/mergeSave';
import { loadShift } from '../../src/storage/shiftCheckpoint';

function game(prefix = 'extreme_') {
  return createInitialState({
    levelId: prefix + 'hustle_hash_1', unlockedVenues: ['hustle_hash', 'lagoon_luau'], seed: 310,
    upgrades: { ...DEFAULT_VENUE_UPGRADES },
    decor: { ...DEFAULT_VENUE_DECOR.hustle_hash }, activeBoosts: [], equippedHat: 'none',
  });
}

function booth(size = 4, coffee = false, wait = 28) {
  const state = stepSimulation(game(), 4);
  const table = state.tables[2];
  const p = state.parties[0];
  p.size = size;
  p.archetype = coffee ? 'fizz' : 'poppy';
  if (coffee) p.coursesRemaining = 3;
  p.seatColors = Array(size).fill('red');
  p.members = assembleParty(p, 0);
  p.state = 'READY_TO_ORDER';
  p.assignedTableId = table.id;
  table.occupiedByPartyId = p.id;
  state.waitingQueueIds = [];
  state.nextWaveIndex = state.totalPlannedParties;
  if (coffee) state.waitress.hands.push({kind: 'COFFEE_CUP'});
  expect(interactWithTable(state, table.id)).toBe(true);
  expect(dropTicketsOnOrderWheel(state)).toBe(1);
  return stepSimulation(state, wait);
}

describe('Story and Extreme service', () => {
  it('keeps a single Story meter and the same floor and arrival schedule in Extreme', () => {
    expect(stepSimulation(game(''), 5).parties[0].members).toBeUndefined();
    expect(EXTREME_LEVELS).toHaveLength(180);
    for (const [i, x] of EXTREME_LEVELS.entries()) {
      expect(x.waves).toEqual(LEVELS[i].waves);
      expect(x.tableCount).toBe(LEVELS[i].tableCount);
      for (const [wave, w] of x.waves.entries()) {
        const p = {archetype: w.archetype, size: w.partySize};
        const roles = partyRoles(p, wave);
        expect(roles[0]).toBe(w.archetype);
        expect(new Set(roles).size).toBe(w.partySize);
        if (w.archetype.startsWith('vip_')) expect(partyRoles(p, wave + 1)).toEqual(roles);
      }
    }
  });

  it('isolates individual decay, music reactions, and checkpointed members', () => {
    const state = stepSimulation(game(), 6);
    const party = state.parties[0];
    const [first, quiet] = party.members!;
    expect(first.hearts).toBeGreaterThan(quiet.hearts);
    const before = cloneGameState(state);
    state.stations.jukebox.unlocked = true;
    expect(activateJukebox(state, (s, p, delta, memberDelta) =>
      applyPartyHeartDelta(s, p, delta, {memberDelta}))).toBe(true);
    expect(first.hearts).toBeGreaterThan(before.parties[0].members![0].hearts);
    expect(quiet.hearts).toBeLessThan(before.parties[0].members![1].hearts);
    expect(party.hearts).toBe(quiet.hearts);
    const restored = loadShift({getItem: () => JSON.stringify({state}), setItem() {}, removeItem() {}});
    expect(restored?.state.parties[0].members).toEqual(party.members);
    applyPartyHeartDelta(state, party, -quiet.hearts);
    expect(state.walkouts).toBe(1);
    expect(first.hearts).toBeGreaterThan(0);
  });

  it('slows a blocked line, still rewards bussing and lets a depleted guest order after seating', () => {
    const s = stepSimulation(game(), 4);
    const p = s.parties[0];
    const guest = p.members![1];
    guest.archetype = 'dahlia';
    guest.hearts = .04;
    const normal = computeLineDecayRate(s, p, guest);
    // Even the least patient guest leaves time to clear a booth on Hard.
    expect(1.5 / normal).toBeGreaterThan(25);
    for (const table of s.tables) table.occupiedByPartyId = 'full';
    expect(computeLineDecayRate(s, p, guest)).toBeCloseTo(normal / 2);
    const t = s.tables[0];
    t.occupiedByPartyId = null;
    t.cleanState = 'dirty';
    expect(computeLineDecayRate(s, p, guest)).toBe(normal);
    t.cleanState = 'clean';
    expect(seatParty(s, p.id, t.id)).toBe(true);
    expect(guest.hearts).toBe(1.5);
    expect(p.hearts).toBe(guest.hearts);
  });

  it('reduces waiting only once posted and caps overlapping spills with bonuses applied', () => {
    const s = booth(4, false, .08);
    const p = s.parties[0];
    const m = p.members![0];
    const cooking = computeSeatedDecayRate(s, p, m);
    const full = stepSimulation(s, 28);
    expect(computeSeatedDecayRate(full, full.parties[0], full.parties[0].members![0])).toBeGreaterThan(cooking);
    s.activeBoosts = ['patient_people'];
    s.upgrades.plush_booths = 3;
    s.waitress.outfit = { perks: { patienceDecayReductionPct: 10 } };
    const factor = .7 * .65 * .9;
    expect(computeSeatedDecayRate(s, p, m)).toBeCloseTo(cooking * factor, 7);
    const dry = stepSimulation(s, 1);
    for (const id of ['one','two']) {
      s.hazards.spills.push({ id, pos: { ...s.tables[2].pos }, radius: 26, ageSec: 10, isStinking: true,
        nearTableId: p.assignedTableId, claimedByHelper: false });
    }
    const wet = stepSimulation(s, 1);
    expect(dry.parties[0].hearts - wet.parties[0].hearts).toBeCloseTo(.02 * HARD_PATIENCE_LOSS * factor, 5);
  });

  it('offers a quick plate early, then finishes the same ticket only once', () => {
    const s = booth(4, false, .1);
    const burner = s.kitchen.stoveSlots[0];
    expect(burner.nextPlateAtSec).toBeLessThan(burner.cookDuration);
    const early = stepSimulation(s, burner.nextPlateAtSec!);
    const party = early.parties[0];
    const quick = party.members!.find(m => m.cookUntilSec === undefined)!;
    const slow = party.members!.find(m => m.cookUntilSec !== undefined)!;
    quick.hearts = 1;
    slow.hearts = 1;
    expect(early.kitchen.stoveSlots[0].status).toBe('cooking');
    expect(early.kitchen.passSlots[0].dishId).toBe(quick.dishId);
    expect(pickUpCookedDish(early, 0)).toBe(true);
    expect(early.waitress.hands).toHaveLength(1);
    expect(early.waitress.hands[0]).toMatchObject({tray: [quick.dishId]});
    expect(slow.meal).toBe('ordered');
    expect(interactWithTable(early, early.tables[2].id)).toBe(true);
    expect(quick.hearts).toBe(1.5);
    expect(slow.hearts).toBe(1);
    expect(computeSeatedDecayRate(early, party, quick)).toBe(0);
    expect(party.state).toBe('WAITING_FOR_FOOD');
    const done = stepSimulation(early, 12);
    expect(done.kitchen.passSlots.filter(slot => slot.dishId)).toHaveLength(1);
    expect(pickUpCookedDish(done, 0)).toBe(true);
    expect(interactWithTable(done, done.tables[2].id)).toBe(true);
    expect(done.parties[0].members!.find(m => m.dishId === quick.dishId)?.hearts).toBeCloseTo(1.5);
    expect(done.parties[0].state).toBe('EATING');
    expect(done.pendingEvents.filter(e => e.type === 'DISH_SERVED')).toHaveLength(1);
  });

  it('splits four meals into 2+2, keeps the remaining tray on its pad, awards service only once', () => {
    const s = booth();
    const p = s.parties[0];
    const table = s.tables[2];
    expect(new Set(p.members!.map(m => m.dishId)).size).toBe(4);
    s.waitress.hands.push({kind: 'MENU'});
    const i = s.kitchen.passSlots.findIndex(slot => slot.partyId === p.id);
    expect(pickUpCookedDish(s, i)).toBe(true);
    expect(s.waitress.hands[1]).toMatchObject({tray:p.members!.slice(0,2).map(m => m.dishId)});
    expect(s.kitchen.passSlots[i].dishId).toBe(p.members![2].dishId);
    const score = s.score;
    expect(interactWithTable(s, table.id)).toBe(true);
    expect(p.state).toBe('WAITING_FOR_FOOD');
    expect(p.members!.map(m => m.meal)).toEqual(['served','served','ordered','ordered']);
    expect(s.score).toBe(score);
    expect(pickUpCookedDish(s, i)).toBe(true);
    expect(s.kitchen.passSlots[i].dishId).toBeNull();
    expect(interactWithTable(s, table.id)).toBe(true);
    expect(p.state).toBe('EATING');
    expect(s.score).toBeGreaterThan(score);
    expect(s.pendingEvents.filter(e => e.type === 'DISH_SERVED')).toHaveLength(1);
    expect(s.waitress.hands).toEqual([{kind:'MENU'}]);
  });

  it('one pickup and one table tap deliver both trays when hands are free', () => {
    const s = booth();
    expect(pickUpCookedDish(s, 0)).toBe(true);
    expect(s.waitress.hands).toHaveLength(2);
    expect(interactWithTable(s, s.tables[2].id)).toBe(true);
    expect(s.parties[0].members!.every(m => m.meal === 'served')).toBe(true);
    expect(s.waitress.hands).toHaveLength(0);
  });

  it('Fizz drinks coffee and companions can receive their cooked food', () => {
    let s = booth(2, true);
    expect(s.parties[0].members![0]).toMatchObject({dishId:'diner_coffee', meal:'served'});
    expect(pickUpCookedDish(s, 0)).toBe(true);
    expect(interactWithTable(s, s.tables[2].id)).toBe(true);
    expect(s.parties[0].state).toBe('EATING');
    expect(s.parties[0].members![1].meal).toBe('served');
    for (const left of [2, 1]) {
      s = stepSimulation(s, 3.1);
      expect(s.parties[0]).toMatchObject({ state: 'READY_TO_ORDER', coursesRemaining: left });
      s.waitress.hands.push({ kind: 'COFFEE_CUP' });
      expect(interactWithTable(s, s.tables[2].id)).toBe(true);
      expect(s.waitress.hands).toEqual([]);
      expect(s.parties[0].members![0]).toMatchObject({ dishId: 'diner_coffee', meal: 'served' });
      expect(s.parties[0].state).toBe('EATING');
    }
    expect(stepSimulation(s, 3.1).parties[0].state).toBe('READY_FOR_CHECK');
  });

  it.each(['extreme_', ''])('queues the wheel for Fizz only when companions need food (%s)', prefix => {
    let state = stepSimulation(game(prefix), 4);
    const table = state.tables[0];
    const party = state.parties[0];
    party.archetype = 'fizz';
    party.coursesRemaining = 3;
    party.size = 2;
    party.seatColors = ['red', 'red'];
    if (prefix) party.members = assembleParty(party, 0);
    party.state = 'READY_TO_ORDER';
    party.assignedTableId = table.id;
    table.occupiedByPartyId = party.id;
    state.waitingQueueIds = [];
    state.nextWaveIndex = state.totalPlannedParties;
    state.waitress.hands.push({ kind: 'COFFEE_CUP' });
    state = dispatchAction(state, { type: 'TAP_TABLE', tableId: table.id });
    state = dispatchAction(state, { type: 'TAP_ORDER_WHEEL' });
    expect(state.waitress.queue.map(q => q.targetId)).toEqual(prefix ? ['order_wheel'] : []);
    state = stepSimulation(state, 7);
    expect(state.waitress.hands).toEqual([]);
    expect(state.pendingEvents.filter(e => e.type === 'TICKETS_DROPPED')).toHaveLength(prefix ? 1 : 0);
  });

  it('distinguishes Fizz’s delivered cup from companions’ meals in Extreme', () => {
    const s = booth(2, true, 1);
    const table = s.tables[2];
    const p = s.parties[0];
    expect(p.state).toBe('WAITING_FOR_FOOD');
    const cup = spawnSpillNearTable(s, table)!;
    expect(cup.kind).toBe('drink');
    cleanSpill(s, cup.id, false);
    const waiting = spawnSpillNearTable(s, table)!;
    expect(waiting.kind).toBe('trash');
    cleanSpill(s, waiting.id, false);
    const ready = stepSimulation(s, 24);
    expect(pickUpCookedDish(ready, 0)).toBe(true);
    expect(interactWithTable(ready, table.id)).toBe(true);
    expect(spawnSpillNearTable(ready, ready.tables[2])).toMatchObject({
      kind: 'food', dishId: p.members![1].dishId,
    });
  });

  it.each(['','extreme_'])('holds %s last call until all dirty tables are bussed and dishes binned', prefix => {
    let state = game(prefix);
    state.nextWaveIndex = state.totalPlannedParties;
    for (const table of state.tables.slice(0,2)) {
      table.cleanState = 'dirty';
      table.dirtyDishCount = 2;
    }
    state = stepSimulation(state, 5);
    expect(state.status).toBe('last_call');
    for (const table of state.tables.slice(0,2)) {
      state = stepSimulation(dispatchAction(state, {type:'TAP_TABLE', tableId:table.id}), 6);
      expect(state.status).toBe('last_call');
    }
    expect(state.waitress.hands).toHaveLength(2);
    expect(state.tables.every(t => t.cleanState === 'clean')).toBe(true);
    state = stepSimulation(dispatchAction(state, {type:'TAP_DISH_BIN'}), 6);
    expect(state.waitress.hands).toHaveLength(0);
    expect(state.result?.coinsFromTips).toBe(Math.floor(state.score * (prefix ? 1.5 : 1) / SCORE_PER_COIN));
    expect(state.pendingEvents.filter(e => e.type === 'SHIFT_ENDED')).toHaveLength(1);
  });

  it('migrates older profiles and merges both ladders without inflating Story stars', () => {
    const old = createDefaultSaveData();
    for (const x of EXTREME_LEVELS) delete old.levels[x.id];
    for (let i=1; i<=5; i++) Object.assign(old.levels['hustle_hash_'+i], {completed:true,bestStars:2});
    const save = sanitizeSaveData(old);
    expect(save.levels.extreme_hustle_hash_1.unlocked).toBe(true);
    expect(save.levels.extreme_hustle_hash_2.unlocked).toBe(false);
    Object.assign(save.levels.extreme_hustle_hash_1,{completed:true,bestStars:3});
    const merged = mergeSaveData(old,save);
    expect(merged.totalStars).toBe(10);
    expect(merged.levels.extreme_hustle_hash_1.bestStars).toBe(3);
    expect(merged.levels.extreme_hustle_hash_2.unlocked).toBe(true);
    expect(JSON.stringify(merged).length).toBeLessThan(64*1024);
  });
});


describe('Hat pairing', () => {
  it('keeps the new prices and combines distinct hats without destroying either', () => {
    const api = createPersistenceApi();
    expect(HAT_LIST.map(h => h.costCoins)).toEqual([0,180,240,300,390,510,825]);
    let save = {...createDefaultSaveData(), coins:1000, totalStars:10};
    for (const hat of ['red_bandanna','diner_visor'] as const) save = api.purchaseHat(save,hat);
    save = api.equipHat(save,'red_bandanna');
    expect(api.pairHat(save,'golden_crown')).toBe(save);
    expect(api.pairHat(save,'red_bandanna')).toBe(save);
    save = api.pairHat(save,'diner_visor');
    expect(save.coins).toBe(580);
    expect(hatBonus(save.equippedHat, save.pairedHat, 'speedBonusPct')).toBe(8);
    expect(hatBonus(save.equippedHat, save.pairedHat, 'tipBonusPct')).toBe(4);
    save = api.equipHat(save,'diner_visor');
    expect(mergeSaveData(createDefaultSaveData(), save).pairedHat).toBe('red_bandanna');
    expect(api.pairHat(save,'none').pairedHat).toBe('none');
    expect(sanitizeSaveData({...save,pairedHat:'diner_visor'}).pairedHat).toBe('none');
    expect(sanitizeSaveData({...save,pairedHat:'astro_helmet'}).pairedHat).toBe('none');
    expect(hatBonus('golden_crown','diner_visor','tipBonusPct')).toBe(16);
    expect(hatBonus('golden_crown','golden_crown','tipBonusPct')).toBe(12);
  });
});
