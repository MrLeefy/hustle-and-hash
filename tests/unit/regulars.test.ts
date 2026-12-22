import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES, ENDLESS_LEVELS, LEVELS, locals, seatsRequired, REGULAR_CUSTOMER_IDS,
} from '../../src/data';
import {
  activateJukebox, applyPartyHeartDelta, awardCheckCollected, computeSeatedDecayRate,
  createInitialState, dropTicketsOnOrderWheel, interactWithTable, pickUpCookedDish,
  evaluateSeatingPreview, seatParty, stepSimulation,
} from '../../src/engine';
import { loadShift } from '../../src/storage/shiftCheckpoint';
import { seatAnchor } from '../../src/data/guestLayout';
import { companionCell } from '../../src/renderer/figures';

// Start at a real scheduled arrival, then keep the room quiet for service.
function arrival(id: keyof typeof locals, hard = false, minShift = 1) {
  const level = LEVELS.find(l => l.venueId === locals[id].debutVenue && l.shiftNumber >= minShift &&
    l.waves.some(w => w.archetype === id))!;
  const state = createInitialState({
    levelId: (hard ? 'extreme_' : '') + level.id, seed: 87,
    upgrades: { ...DEFAULT_VENUE_UPGRADES }, decor: { ...DEFAULT_VENUE_DECOR[level.venueId] },
    activeBoosts: [], equippedHat: 'none',
  });
  state.nextWaveIndex = level.waves.findIndex(w => w.archetype === id);
  state.elapsedSec = level.waves[state.nextWaveIndex].delaySec;
  const arrived = stepSimulation(state, 3);
  expect(arrived.parties[0].archetype).toBe(id);
  arrived.nextWaveIndex = arrived.totalPlannedParties;
  return arrived;
}

describe('Touring regulars', () => {
  it('introduces one or two locals per restaurant and lets each visit other venues', () => {
    for (const schedule of Object.values(ENDLESS_LEVELS)) {
      const home = Object.values(locals).filter(c => c.debutVenue === schedule.venueId);
      expect([1, 2]).toContain(home.length);
      expect(schedule.archetypePoolByWave.at(-1)!.archetypes).toEqual(expect.arrayContaining([...REGULAR_CUSTOMER_IDS]));
      const shifts = LEVELS.filter(l => l.venueId === schedule.venueId);
      expect(new Set(shifts.flatMap(l => l.featuredArchetypes))).toEqual(
        new Set([...REGULAR_CUSTOMER_IDS, ...shifts.filter(l => l.isVipBossShift).map(l => l.objective.vipArchetype)]));
      for (let i = 5; i <= shifts.length - 8; i++) {
        const seen = new Set(shifts.slice(i, i + 8).flatMap(l => l.featuredArchetypes));
        for (const id of REGULAR_CUSTOMER_IDS) {
          if (!Object.hasOwn(locals, id)) expect(seen.has(id), schedule.id + ' missed ' + id).toBe(true);
        }
      }
    }
    for (const regular of Object.values(locals)) {
      const visits = LEVELS.filter(l => l.waves.some(w => w.archetype === regular.id));
      expect(visits.some(l => l.venueId === regular.debutVenue)).toBe(true);
      expect(new Set(visits.map(l => l.venueId)).size, regular.name).toBe(6);
    }
  });

  it.each([false, true])('serves one surfer three different courses, including across a reload (Hard %s)', hard => {
    let state = arrival('kai', hard);
    const guest = state.parties[0];
    const small = state.tables.find(t => t.capacity === 2)!;
    const booth = state.tables.find(t => t.capacity === 4)!;
    expect(guest.size).toBe(1);
    expect(seatsRequired(guest)).toBe(4);
    expect(seatParty(state, guest.id, small.id)).toBe(false);
    expect(small.occupiedByPartyId).toBeNull();
    expect(guest.state).toBe('WAITING_IN_LINE');
    const [a,b] = booth.seatOffsets.filter(o => o.x < 0).map(offset => seatAnchor(booth, offset));
    booth.tableColors.fill(null);
    expect(seatAnchor(booth, booth.seatOffsets[0], guest)).toEqual({ x: (a.x+b.x)/2, y: (a.y+b.y)/2 });
    expect(seatParty(state, guest.id, booth.id)).toBe(true);
    expect(booth.tableColors).toEqual(booth.seatOffsets.map(o => o.x < 0 ? guest.seatColors[0] : null));
    state = stepSimulation(state, 9);
    const meals = new Set<string>();
    for (let course = 0; course < 3; course++) {
      expect(state.parties[0].state).toBe('READY_TO_ORDER');
      expect(interactWithTable(state, booth.id)).toBe(true);
      meals.add(state.parties[0].orderedDishId!);
      expect(dropTicketsOnOrderWheel(state)).toBe(1);
      state = stepSimulation(state, 24);
      expect(pickUpCookedDish(state, 0)).toBe(true);
      expect(interactWithTable(state, booth.id)).toBe(true);
      expect(state.parties[0].coursesRemaining).toBe(2 - course);
      expect(state.parties[0].state).toBe('EATING');
      if (course === 1) {
        const snapshot = JSON.stringify({ state });
        state = loadShift({ getItem: () => snapshot, setItem() {}, removeItem() {} })!.state;
      }
      state = stepSimulation(state, 4);
    }
    expect(meals.size).toBe(3);
    expect(state.parties[0].state).toBe('READY_FOR_CHECK');
    expect(interactWithTable(state, booth.id)).toBe(true);
    expect(state.partiesServed).toBe(1);
  });

  it('only scores the occupied side of a six-top, never the surfboard', () => {
    const state = arrival('kai', false, 16);
    const guest = state.parties[0];
    const booth = state.tables.find(t => t.capacity === 6)!;
    const color = guest.seatColors[0];
    booth.tableColors = booth.seatOffsets.map(o => o.x > 0 ? color : null);
    expect(evaluateSeatingPreview(state, guest.id, booth.id).matchedSeats).toBe(0);
    booth.tableColors.fill(color);
    expect(evaluateSeatingPreview(state, guest.id, booth.id).matchedSeats).toBe(2);
    booth.tableColors.fill(null);
    expect(seatParty(state, guest.id, booth.id)).toBe(true);
    const painted = booth.seatOffsets.filter((_, i) => booth.tableColors[i] !== null);
    expect(painted).toHaveLength(2);
    expect(painted[0].x).toBe(painted[1].x);
    expect(painted.some(o => o.y === 0)).toBe(true);
    expect(guest.walk?.tracks).toHaveLength(1);
  });

  it('gives Story groups distinct, stable faces with one personality', () => {
    const party = arrival('wyatt').parties[0];
    expect(party.members).toBeUndefined();
    expect(companionCell(party, 0)).toBe(-1);
    const cells = Array.from({ length: 5 }, (_, i) => companionCell(party, i + 1));
    expect(new Set(cells).size).toBe(5);
    expect(companionCell({ ...party, state: 'EATING' }, 1)).toBe(cells[0]);
    const hard = arrival('wyatt', true).parties[0];
    expect(companionCell(hard, 1)).toBe(-1);
  });

  it('pauses only Nova’s kitchen wait in a mixed party', () => {
    const state = arrival('nova', true);
    const guest = state.parties[0];
    const [pilot, companion] = guest.members!;
    guest.state = 'READY_TO_ORDER';
    expect(computeSeatedDecayRate(state, guest, pilot)).toBeGreaterThan(0);
    guest.state = 'WAITING_FOR_FOOD';
    expect(computeSeatedDecayRate(state, guest, pilot)).toBe(0);
    expect(computeSeatedDecayRate(state, guest, companion)).toBeGreaterThan(0);
  });

  it('Frankie adds a heart for listeners and leaves Marlowe’s dislike intact', () => {
    const state = arrival('frankie');
    const party = state.parties[0];
    party.hearts = .7;
    const fan = { ...party, id: 'fan', archetype: 'poppy' as const };
    const quiet = { ...party, id: 'quiet', archetype: 'marlowe' as const, hearts: 2 };
    state.parties.push(fan, quiet);
    expect(activateJukebox(state, (s,p,d,memberDelta) =>
      applyPartyHeartDelta(s,p,d,{ memberDelta }))).toBe(true);
    expect(fan.hearts).toBeCloseTo(2.7);
    expect(quiet.hearts).toBeLessThan(2);
  });

  it('Wyatt is ready to order on arrival at his booth', () => {
    const state = arrival('wyatt');
    const party = state.parties[0];
    expect(seatParty(state, party.id, state.tables[0].id)).toBe(true);
    const seated = stepSimulation(state, party.stateDuration + .1);
    expect(seated.parties[0].state).toBe('READY_TO_ORDER');
  });

  it('applies only earned tips and pays the coffee bonus once', () => {
    const state = arrival('freya');
    const party = state.parties[0];
    expect(seatParty(state, party.id, state.tables[0].id)).toBe(true);
    party.state = 'READING_MENU';
    party.hearts = .8;
    for (let i = 0; i < 2; i++) {
      state.waitress.hands.push({ kind: 'COFFEE_CUP' });
      expect(interactWithTable(state, state.tables[0].id)).toBe(true);
      if (i === 0) expect(party.hearts).toBeCloseTo(2.8);
    }
    party.state = 'READY_FOR_CHECK';
    const check = awardCheckCollected(state, party);
    expect(check.extraTip).toBe(150);
    expect(state.breakdown.checkAndTipPoints).toBe(check.totalPoints);
    expect(awardCheckCollected(state, { ...party, archetype: 'hugo' }).extraTip).toBe(200);
    state.actionChain.lastAction = null;
    expect(awardCheckCollected(state, { ...party, archetype: 'hugo' }).extraTip).toBe(0);
    for (const earned of [true, false]) {
      expect(awardCheckCollected(state, { ...party, archetype: 'leilani', colorMatchedOnSeat: earned }).extraTip).toBe(earned ? 150 : 0);
      expect(awardCheckCollected(state, { ...party, archetype: 'roxie', stateTimer: earned ? 8 : 8.01 }).extraTip).toBe(earned ? 150 : 0);
    }
  });
});
