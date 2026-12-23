import {
  BOOST_EFFECTS, COOKING_PATIENCE_DECAY_MULT, CUSTOMER_ARCHETYPES,
  getLevelById, HARD_PATIENCE_LOSS, openingPatience, venueStep, getUpgradeTierEffect, hatBonus, PATIENCE_DURATION_MULT, PATIENT_PEOPLE_DECAY_MULT,
  SPILL_STINK_DRAIN_PER_SEC, VENUE_PATIENCE_STEP, TABLE_SIZE_MISMATCH_DECAY_MULT, seatsRequired,
} from '../data';
import type { CustomerParty, GameState, PartyMember } from '../types';
import { warmth } from './roomFeatures';

// Extreme parties leave on the first empty meter. Allow for escorting a group,
// posting several meals and returning with a second tray on a starter grill.
export const EXTREME_SEATING_FLOOR = 1.5;
const EXTREME_LINE_MULT = .7;
const FULL_ROOM_MULT = .5;
const EXTREME_SEATED_MULT = .7;
const EXTREME_KITCHEN_MULT = .4;
const EXTREME_SPILL_MULT = .5;

// Also drives the pre-shift comparison. A tier of zero is the line or a
// standard booth. These effects multiply, so stacking never removes the timer.
export function patienceLossMultiplier(gearPct: number, patientPeople: boolean, boothTier = 0) {
  const booth = boothTier ? getUpgradeTierEffect('plush_booths', boothTier).statDelta.seatedDecayMult ?? 1 : 1;
  const boost = patientPeople ? BOOST_EFFECTS.patient_people.patienceDecayMult ?? PATIENT_PEOPLE_DECAY_MULT : 1;
  return booth * boost * (1 - gearPct / 100);
}

function patienceMultiplier(state: GameState, seated: boolean) {
  const gearPct = state.waitress.outfit?.perks.patienceDecayReductionPct ??
    hatBonus(state.equippedHat, state.pairedHat, 'patienceDecayReductionPct');
  const level = getLevelById(state.levelId);
  const challenge = level?.mastery?.halfPatience ? 2 : 1;
  // Endless already speeds up by itself, so it has no step.
  const step = level ? venueStep(level) * VENUE_PATIENCE_STEP : 0;
  const opening = level ? openingPatience(level) : 1;
  const hardLoss = state.levelId.startsWith('extreme_') ? HARD_PATIENCE_LOSS : 1;
  // Hard loses a whole group on one empty meter, so it takes half the step.
  const venue = 1 + (state.levelId.startsWith('extreme_') ? step / 2 : step);
  return (state.comeback ?? 1) * hardLoss * opening * venue * challenge * patienceLossMultiplier(gearPct, state.activeBoosts.includes('patient_people'),
    seated ? state.upgrades.plush_booths : 0);
}

export function computeLineDecayRate(state: GameState, party: CustomerParty, member?: PartyMember): number {
  const arch = CUSTOMER_ARCHETYPES[member?.archetype ?? party.archetype];
  const base = arch.lineDecayPerSec / PATIENCE_DURATION_MULT;
  const welcome = getUpgradeTierEffect('host_podium', state.upgrades.host_podium).statDelta.lineDecayMult ?? 1;
  let rate = base * patienceMultiplier(state, false) * welcome;
  if (party.members) {
    rate *= EXTREME_LINE_MULT;
    // A dirty booth still needs Dizzy. Only ease the wait when every suitable
    // booth is in use or temporarily closed for repairs.
    const available = state.tables.some(t =>
      t.capacity >= seatsRequired(party) && t.occupiedByPartyId === null && t.wreckedTimer <= 0);
    if (!available) rate *= FULL_ROOM_MULT;
  }
  return rate;
}

export function computeSeatedDecayRate(state: GameState, party: CustomerParty, member?: PartyMember): number {
  const arch = CUSTOMER_ARCHETYPES[member?.archetype ?? party.archetype];
  let rate = arch.seatedDecayPerSec / PATIENCE_DURATION_MULT;
  if (party.members) rate *= EXTREME_SEATED_MULT;
  if (party.state === 'WAITING_FOR_FOOD') {
    // Coffee and the first tray are already served. Other diners still have
    // their own deadline. A held ticket or a plate left on the pass gets no grace.
    if (member?.meal === 'served' || arch.id === 'nova') return 0;
    const posted = party.members && (
      state.kitchen.orderWheel.some(ticket => ticket.partyId === party.id) ||
      state.kitchen.stoveSlots.some(slot => slot.partyId === party.id && slot.status === 'cooking')
    );
    rate *= posted ? EXTREME_KITCHEN_MULT : COOKING_PATIENCE_DECAY_MULT;
  }
  if (member?.dislikesBooth ?? party.tableSizePenaltyActive) rate *= TABLE_SIZE_MISMATCH_DECAY_MULT;
  return rate * patienceMultiplier(state, true) * warmth(state, party);
}

export function extremeSpillRate(state: GameState) {
  return SPILL_STINK_DRAIN_PER_SEC * EXTREME_SPILL_MULT * patienceMultiplier(state, true);
}
