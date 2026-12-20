import { CUSTOMER_ARCHETYPES } from '../data';
import type { CustomerArchetypeId, CustomerParty, PartyMember } from '../types';

// Give each boss a consistent retinue. The other pairings rotate with the
// arrival schedule without consuming gameplay RNG or altering the waves.
const companions: CustomerArchetypeId[] = [
  'marlowe', 'otto', 'nook', 'tilly', 'bruno', 'dahlia', 'odo', 'poppy',
];
const entourage: Partial<Record<CustomerArchetypeId, number>> = {
  vip_marguerite: 0, vip_lola: 3, vip_baron_crumb: 4,
};

export function partyRoles(party: Pick<CustomerParty, 'archetype' | 'size'>, wave: number) {
  const offset = entourage[party.archetype] ?? wave % companions.length;
  const roles = [party.archetype];
  for (let i = 0; roles.length < party.size && i < companions.length; i++) {
    const role = companions[(offset + i) % companions.length];
    if (role !== party.archetype) roles.push(role);
  }
  return roles;
}

export function assembleParty(party: CustomerParty, wave: number): PartyMember[] {
  return partyRoles(party, wave).map(archetype => {
    const config = CUSTOMER_ARCHETYPES[archetype];
    return {
      archetype, hearts: config.initialHearts, maxHearts: config.baseHearts,
      dislikesBooth: false, dishId: null, meal: 'choosing',
    };
  });
}

export function recordMeals(members: PartyMember[], choices: readonly {id: string}[], first: string) {
  let index = choices.findIndex(d => d.id === first);
  for (const guest of members) {
    const coffee = CUSTOMER_ARCHETYPES[guest.archetype].coffeeOnly;
    guest.dishId = coffee ? 'diner_coffee' : choices[index++ % choices.length].id;
    delete guest.cookUntilSec;
    guest.meal = coffee ? 'served' : 'ordered';
  }
}
