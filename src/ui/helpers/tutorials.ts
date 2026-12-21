// Pure first-time contextual tutorial toast extraction & deduplication (Node-testable).

import { CUSTOMER_ARCHETYPES, getLevelById } from '../../data';
import { evaluateSeatingPreview } from '../../engine';
import type { CustomerArchetypeId, GameEvent, GameState } from '../../types';

export interface TutorialToastItem {
  readonly key: string;
  readonly title: string;
  readonly body: string;
  readonly highlightTargetId?: string;
  readonly zone?: 'line' | 'tables' | 'pass' | 'bin';
}

const SPECIAL_ARCHETYPES: ReadonlySet<CustomerArchetypeId> = new Set<CustomerArchetypeId>([
  'fizz',
  'jinx',
  'marlowe',
  'mopsy',
  'dahlia',
  'gus',
  'otto',
  'nook',
  'vip_marguerite',
  'vip_lola',
  'vip_baron_crumb',
]);

/**
 * Returns an initial authored shift tutorial toast if the shift defines `tutorialTips`
 * and its key has not been seen yet.
 */
export function getShiftStartTutorial(
  levelId: string,
  seenKeys: ReadonlySet<string>,
): TutorialToastItem | null {
  const level = getLevelById(levelId);
  if (!level || !level.tutorialTips || level.tutorialTips.length === 0) {
    return null;
  }
  const key = `shift_intro_${level.id}`;
  if (seenKeys.has(key)) {
    return null;
  }
  return {
    key,
    title: level.isPowerOutageShift ? 'Power Outage Tip' : `${level.title} Tip`,
    body: level.tutorialTips[0],
  };
}

/**
 * Extracts first-time contextual tutorial toasts from live GameEvents & blackout state.
 * Mutates nothing; callers add emitted keys to `seenKeys` & persist via `updateSettings`.
 */
export function extractTutorialToastsFromEvents(
  events: readonly GameEvent[],
  state: GameState,
  seenKeys: ReadonlySet<string>,
): TutorialToastItem[] {
  const items: TutorialToastItem[] = [];
  const emittedThisBatch = new Set<string>();

  const pushIfNew = (item: TutorialToastItem) => {
    if (seenKeys.has(item.key) || emittedThisBatch.has(item.key)) return;
    emittedThisBatch.add(item.key);
    items.push(item);
  };

  if (state.hazards.powerOutageActive) {
    pushIfNew({
      key: 'mech_blackout',
      title: 'Blackout Shift!',
      body: 'Match geometric shapes (◆ ● ▲ ★ ■) on outfits & booths to keep Color Chains alive!',
    });
  }

  for (const ev of events) {
    switch (ev.type) {
      case 'PARTY_ARRIVED': {
        if (SPECIAL_ARCHETYPES.has(ev.archetype)) {
          const arch = CUSTOMER_ARCHETYPES[ev.archetype];
          pushIfNew({
            key: `arch_${ev.archetype}`,
            title: arch.isVip ? `VIP Alert: ${arch.name}` : `New Guest: ${arch.name}`,
            body: arch.description,
            highlightTargetId: ev.partyId,
          });
        }
        break;
      }
      case 'SPILL_SPAWNED':
        pushIfNew({
          key: 'mech_spill',
          title: ev.kind === 'trash' ? 'Dropped napkin!' : ev.kind === 'food' ? 'Food on the floor!' : 'Coffee spill!',
          body: 'Tap any mess to clean it before guests lose patience. Wet floors cause a 3-second fall!',
        });
        break;
      case 'ROCKET_WARNING':
        pushIfNew({
          key: 'mech_rocket',
          title: 'Rocket Exhaust Blast!',
          body: 'Tap the flashing warning above booths to send Dizzy to shield their plates!',
          highlightTargetId: ev.tableId,
        });
        break;
      case 'PAPARAZZI_SPAWNED':
        pushIfNew({
          key: 'mech_paparazzi',
          title: 'Paparazzi Swarm!',
          body: "Tap Paparazzi twice right away — instant taps won't break Dizzy's queue or chain!",
          highlightTargetId: ev.tableId,
        });
        break;
      case 'BOSS_ATTACK_SPAWNED':
        pushIfNew({
          key: 'mech_boss_attack',
          title: 'Baron Von Crumb Boss Attack!',
          body: 'Tap flying boss orbs out of the air immediately before they wreck stations or hearts!',
        });
        break;
      default:
        break;
    }
  }

  return items;
}

// The opening shift teaches one action at a time. Nothing pauses the clock,
// changes a task, or assumes the player picked a particular table.
export const FIRST_SERVICE = 'first_table_service';

export function firstServiceHint(state: GameState): TutorialToastItem | null {
  const tip = (body: string, zone?: TutorialToastItem['zone'], highlightTargetId?: string) =>
    ({ key: FIRST_SERVICE, title: '', body, zone, highlightTargetId });
  const { hands, currentTask, queue } = state.waitress;
  const tasks = [currentTask, ...queue];
  const dirty = state.tables.find(t => t.cleanState === 'dirty');
  if (hands.some(i => i.kind === 'DIRTY_DISHES')) {
    return tasks.some(t => t?.actionType === 'DROP_DISH_BIN')
      ? tip('Dizzy is clearing the dishes.')
      : tip('Tap the blue dish bin.', 'bin', 'dish_bin');
  }
  if (dirty) return tip('Tap the used plates to clear them.', 'tables', dirty.id);
  if (state.partiesServed) return null;
  if (state.selectedPartyId) {
    const size = state.parties.find(p => p.id === state.selectedPartyId)?.size;
    const id = state.selectedPartyId;
    const options = state.tables.map(t => ({ table: t, ...evaluateSeatingPreview(state, id, t.id) }))
      .filter(t => t.canSeat)
      .sort((a, b) => (b.colorBonus ?? 0) - (a.colorBonus ?? 0) || a.table.capacity - b.table.capacity);
    const booth = options[0]?.table;
    if (options[0]?.colorBonus) {
      return tip('Booth #' + booth.tableNumber + ' matches! +' + options[0].colorBonus + ' points.', 'tables', booth.id);
    }
    return booth ? tip('Tap a booth for ' + size + '. Match colors for +1 ♥.', 'tables', booth.id)
      : tip('Tap the floor to deselect.');
  }
  if (tasks.some(t => t && t.actionType !== 'WALK_TO')) return tip('Dizzy is on her way.');
  const plate = hands.find(i => i.kind === 'COOKED_DISH');
  if (plate) {
    const t = state.tables.find(t => t.id === plate.tableId);
    if (t) return tip('Tap booth #' + t.tableNumber + ' to serve.', 'tables', t.id);
  }
  if (hands.some(i => i.kind === 'ORDER_TICKET')) return tip('Paper ticket? Tap the Order Wheel by Bram.', 'pass', 'order_wheel');
  const ready = state.kitchen.passSlots.find(slot => slot.dishId);
  if (ready && !hands.length) return tip('Tap booth #' + ready.tableNumber + ' to pick up and serve.', 'tables', ready.tableId ?? undefined);
  if (ready) return tip('Tap plate #' + ready.tableNumber + ' by the chef.', 'pass', 'pass_slot_' + ready.slotIndex);
  const check = state.parties.find(p => p.state === 'READY_FOR_CHECK');
  if (check) return tip('Tap the booth to collect payment.', 'tables', check.assignedTableId ?? undefined);
  const order = state.parties.find(p => p.state === 'READY_TO_ORDER');
  if (order) return tip('Tap the booth to take the order.', 'tables', order.assignedTableId ?? undefined);
  if (state.parties.some(p => p.state === 'WAITING_FOR_FOOD')) return tip('Bram is cooking. Watch for a plate.', 'pass');
  if (state.parties.some(p => p.state === 'EATING')) return tip('Watch for $ when they finish.', 'tables');
  if (state.parties.some(p => p.state === 'READING_MENU' || p.state === 'WALKING_TO_TABLE')) {
    return tip('Tap the booth when ! appears.', 'tables');
  }
  const first = state.parties.find(p => p.state === 'WAITING_IN_LINE');
  return first ? tip('Tap a guest in line.', 'line', first.id) : tip('Tap the floor to move Dizzy.');
}
