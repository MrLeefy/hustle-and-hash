import { describe, expect, it } from 'vitest';
import { CUSTOMER_ARCHETYPES, DEFAULT_VENUE_DECOR, DEFAULT_VENUE_UPGRADES, EARLY_MENU_READ_SHARE } from '../../src/data';
import { createInitialState, deliverMenuToWaitingParty, dispatchAction, stepSimulation } from '../../src/engine';

function choosingTime(withMenu: boolean) {
  let state = createInitialState({
    levelId: 'hustle_hash_1', seed: 7, upgrades: { ...DEFAULT_VENUE_UPGRADES }, decor: { ...DEFAULT_VENUE_DECOR.hustle_hash }, activeBoosts: [], equippedHat: 'none',
  });
  for (let i = 0; i < 400 && !state.parties.some(p => p.state === 'WAITING_IN_LINE' && !p.walk); i++) state = stepSimulation(state, 0.1);
  const id = state.parties.find(p => p.state === 'WAITING_IN_LINE')!.id;
  const usual = CUSTOMER_ARCHETYPES[state.parties.find(p => p.id === id)!.archetype].readDurationSec;
  if (withMenu) {
    state.waitress.hands.push({ kind: 'MENU' });
    expect(deliverMenuToWaitingParty(state, id)).toBe(true);
  }
  const party = () => state.parties.find(p => p.id === id)!;
  const table = state.tables.find(t => t.capacity >= party().size)!;
  state = dispatchAction(state, { type: 'SEAT_PARTY', partyId: id, tableId: table.id });
  for (let i = 0; i < 400 && party().state !== 'READING_MENU'; i++) state = stepSimulation(state, 0.05);
  expect(party().state).toBe('READING_MENU');
  let seconds = 0;
  for (; seconds < 20 && party().state === 'READING_MENU'; seconds += 0.05) state = stepSimulation(state, 0.05);
  expect(party().state).toBe('READY_TO_ORDER');
  return { seconds, usual };
}

describe('Menus from the welcome stand', () => {
  it('lets a waiting group order sooner once seated', () => {
    const without = choosingTime(false);
    const early = choosingTime(true);
    expect(without.seconds).toBeCloseTo(without.usual, 0);
    expect(Math.abs(early.seconds - early.usual * EARLY_MENU_READ_SHARE)).toBeLessThan(0.15);
  });
});
