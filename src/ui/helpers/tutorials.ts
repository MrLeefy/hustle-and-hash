// Pure first-time contextual tutorial toast extraction & deduplication (Node-testable).

import { CUSTOMER_ARCHETYPES, getLevelById } from '../../data';
import { evaluateSeatingPreview } from '../../engine';
import type { CustomerArchetypeId, GameEvent, GameState, RoomFeatureKind } from '../../types';

export interface TutorialToastItem {
  readonly key: string;
  readonly title: string;
  readonly body: string;
  readonly highlightTargetId?: string;
  /** Nothing to tap right now, so the guide carries on without showing a card. */
  readonly quiet?: boolean;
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

/** The guest card says who they are. The first visit also says what to tap. */
const FIRST_VISIT: Partial<Record<CustomerArchetypeId, string>> = {
  fizz: 'He wants three coffees, one at a time. Tap the coffee maker, then his booth.',
  jinx: 'He bolts for the door after eating. Tap him on his way out!',
  vip_marguerite: 'She wants two meals. Take her second order as soon as she finishes the first.',
};

const FEATURE_TIPS: Record<RoomFeatureKind, { title: string; body: string }> = {
  tide: { title: 'Here comes the tide!', body: 'Water halves your speed. Tap a fish, bottle or seaweed to scoop up nearby litter too.' },
  piano: { title: 'Piano time!', body: 'Tap the piano for a hoedown. Everyone cheers up a little!' },
  fire: { title: 'Cozy fire!', body: 'Tap the fireplace and Dizzy adds a log. Booths in its glow wait more patiently.' },
  spotlight: { title: 'Lights, camera!', body: 'Serve the booth in the spotlight before it moves on for bonus points.' },
};

/** Long enough to read between two jobs. */
export function tipSeconds(tip: TutorialToastItem): number {
  return 2.5 + (tip.title.length + tip.body.length) * .045;
}

/** Every written tip for this shift that the player hasn't seen, in order. */
export function getShiftStartTutorials(
  levelId: string,
  seenKeys: ReadonlySet<string>,
): TutorialToastItem[] {
  // The first key has no number, so tips already seen stay seen.
  return (getLevelById(levelId)?.tutorialTips ?? [])
    .map((body, i) => ({ key: `shift_intro_${levelId}` + (i ? '_' + (i + 1) : ''), title: 'Tip:', body }))
    .filter(tip => !seenKeys.has(tip.key));
}

/** Points out a booth worth waiting for the first time a group's color is taken. */
export function waitForColorTip(state: GameState): TutorialToastItem | null {
  if (state.levelId === 'hustle_hash_1') return null;
  for (const id of state.waitingQueueIds) {
    const party = state.parties.find(p => p.id === id);
    if (party?.state !== 'WAITING_IN_LINE' || party.hearts < 1.7) continue;
    if (state.tables.some(t => evaluateSeatingPreview(state, id, t.id).colorBonus)) continue;
    const booth = state.tables.find(t => t.occupiedByPartyId && t.capacity >= party.size &&
      t.tableColors[0] === party.seatColors[0]);
    if (booth) return {
      key: 'mech_wait_color',
      title: 'Worth the wait!',
      body: `Booth #${booth.tableNumber} matches a group in line. Let them wait until it’s free for bonus points and a heart.`,
      highlightTargetId: booth.id,
    };
  }
  return null;
}

/** The jukebox is worth learning when somebody in line needs it, not before. */
function jukeboxTip(state: GameState): TutorialToastItem | null {
  const { unlocked, cooldownTimer } = state.stations.jukebox;
  if (!unlocked || cooldownTimer > 0) return null;
  const line = state.parties.filter(p => p.state === 'WAITING_IN_LINE');
  if (!line.some(p => p.hearts < 2) || line.some(p => p.archetype === 'marlowe')) return null;
  return {
    key: 'mech_jukebox',
    title: 'Hearts running low?',
    body: 'Tap the jukebox to cheer up everyone in line.',
    highlightTargetId: 'jukebox',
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
  guiding = false,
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
      body: 'Match the shapes (◆ ● ▲ ★ ■) on outfits and booths to keep your color chain!',
    });
  }

  if (!guiding) {
    const check = state.parties.find(p => p.state === 'READY_FOR_CHECK' && p.assignedTableId);
    if (check) pushIfNew({
      key: 'mech_double_tap',
      title: 'Save a trip!',
      body: 'Double-tap $ to collect the check and clear the plates in one go.',
      highlightTargetId: check.assignedTableId!,
    });
    const wait = seenKeys.has('mech_wait_color') ? null : waitForColorTip(state);
    if (wait) pushIfNew(wait);
    const juke = seenKeys.has('mech_jukebox') ? null : jukeboxTip(state);
    if (juke) pushIfNew(juke);
  }

  for (const ev of events) {
    switch (ev.type) {
      case 'PARTY_ARRIVED': {
        if (SPECIAL_ARCHETYPES.has(ev.archetype)) {
          const arch = CUSTOMER_ARCHETYPES[ev.archetype];
          pushIfNew({
            key: `arch_${ev.archetype}`,
            title: arch.isVip ? `VIP! ${arch.name}:` : `New! ${arch.name}:`,
            body: FIRST_VISIT[ev.archetype] ?? arch.description,
            highlightTargetId: ev.partyId,
          });
        }
        break;
      }
      case 'SPILL_SPAWNED':
        if (ev.debris === 'tumbleweed') {
          pushIfNew({
            key: 'mech_tumbleweed', title: 'Tumbleweeds!',
            body: 'Tap a tumbleweed to sweep up the ones nearby. They pile up until you or your robot clears them.',
          });
          break;
        }
        pushIfNew({
          key: 'mech_spill',
          title: ev.kind === 'trash' ? 'Dropped napkin!' : ev.kind === 'food' ? 'Food on the floor!' : 'Coffee spill!',
          body: 'Tap any mess to clean it. A wet floor makes Dizzy fall for 3 seconds!',
        });
        break;
      case 'ROCKET_WARNING':
        pushIfNew({
          key: 'mech_rocket',
          title: 'Rocket Exhaust Blast!',
          body: 'Tap the flashing warning over a booth so Dizzy shields the plates!',
          highlightTargetId: ev.tableId,
        });
        break;
      case 'ROOM_FEATURE':
        pushIfNew({
          key: 'room_' + ev.feature,
          ...FEATURE_TIPS[ev.feature],
          highlightTargetId: ev.tableId ?? (ev.feature === 'tide' ? undefined : 'room_feature'),
        });
        break;
      case 'PAPARAZZI_SPAWNED':
        pushIfNew({
          key: 'mech_paparazzi',
          title: 'Paparazzi Swarm!',
          body: 'Tap each photographer twice, right away. It never breaks your chain!',
          highlightTargetId: ev.tableId,
        });
        break;
      case 'BOSS_ATTACK_SPAWNED':
        pushIfNew({
          key: 'mech_boss_attack',
          title: 'Boss Attack!',
          body: 'Tap the flying orbs before they wreck a station or break hearts!',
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
  const tip = (body: string, highlightTargetId?: string) =>
    ({ key: FIRST_SERVICE, title: '', body, highlightTargetId });
  const wait: TutorialToastItem = { ...tip(''), quiet: true };
  const { hands, currentTask, queue } = state.waitress;
  const tasks = [currentTask, ...queue];
  const dirty = state.tables.find(t => t.cleanState === 'dirty');
  if (hands.some(i => i.kind === 'DIRTY_DISHES')) {
    return tasks.some(t => t?.actionType === 'DROP_DISH_BIN')
      ? wait
      : tip('Tap the blue dish bin.', 'dish_bin');
  }
  if (dirty) return tip('Tap the used plates to clear them.', dirty.id);
  if (state.partiesServed) return null;
  if (state.selectedPartyId) {
    const size = state.parties.find(p => p.id === state.selectedPartyId)?.size;
    const id = state.selectedPartyId;
    const options = state.tables.map(t => ({ table: t, ...evaluateSeatingPreview(state, id, t.id) }))
      .filter(t => t.canSeat)
      .sort((a, b) => (b.colorBonus ?? 0) - (a.colorBonus ?? 0) || a.table.capacity - b.table.capacity);
    const booth = options[0]?.table;
    if (options[0]?.colorBonus) {
      return tip('Booth #' + booth.tableNumber + ' matches! +' + options[0].colorBonus + ' points.', booth.id);
    }
    return booth ? tip('Tap a booth for ' + size + '. Match colors for +1 ♥.', booth.id)
      : tip('Tap the floor to deselect.');
  }
  if (tasks.some(Boolean)) return wait;
  const plate = hands.find(i => i.kind === 'COOKED_DISH');
  if (plate) {
    const t = state.tables.find(t => t.id === plate.tableId);
    if (t) return tip('Tap booth #' + t.tableNumber + ' to serve.', t.id);
  }
  if (hands.some(i => i.kind === 'ORDER_TICKET')) return tip('Paper ticket? Tap the Order Wheel by Bram.', 'order_wheel');
  const ready = state.kitchen.passSlots.find(slot => slot.dishId);
  if (ready && !hands.length) return tip('Tap booth #' + ready.tableNumber + ' to pick up and serve.', ready.tableId ?? undefined);
  if (ready) return tip('Tap plate #' + ready.tableNumber + ' by the chef.', 'pass_slot_' + ready.slotIndex);
  const check = state.parties.find(p => p.state === 'READY_FOR_CHECK');
  if (check) return tip('Tap the booth to collect payment.', check.assignedTableId ?? undefined);
  const order = state.parties.find(p => p.state === 'READY_TO_ORDER');
  if (order) return tip('Tap the booth to take the order.', order.assignedTableId ?? undefined);
  if (state.parties.some(p => p.state === 'WAITING_FOR_FOOD')) return tip('Bram is cooking. Watch for a plate.');
  if (state.parties.some(p => p.state === 'EATING')) return tip('Watch for $ when they finish.');
  if (state.parties.some(p => p.state === 'READING_MENU' || p.state === 'WALKING_TO_TABLE')) {
    return tip('Tap the booth when ! appears.');
  }
  const first = state.parties.find(p => p.state === 'WAITING_IN_LINE');
  return first ? tip('Tap a guest in line.', first.id) : tip('Tap the floor to move Dizzy.');
}
