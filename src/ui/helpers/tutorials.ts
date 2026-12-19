// Pure first-time contextual tutorial toast extraction & deduplication (Node-testable).

import { CUSTOMER_ARCHETYPES, getLevelById } from '../../data';
import type { CustomerArchetypeId, GameEvent, GameState } from '../../types';

export interface TutorialToastItem {
  readonly key: string;
  readonly title: string;
  readonly body: string;
  readonly highlightTargetId?: string;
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
          title: 'SlippyDishes™ Spill!',
          body: 'Tap floor spills or walk Pip over them before they start stinking!',
        });
        break;
      case 'ROCKET_WARNING':
        pushIfNew({
          key: 'mech_rocket',
          title: 'Rocket Exhaust Blast!',
          body: 'Tap the flashing warning above booths to send Pip to shield their plates!',
          highlightTargetId: ev.tableId,
        });
        break;
      case 'PAPARAZZI_SPAWNED':
        pushIfNew({
          key: 'mech_paparazzi',
          title: 'Paparazzi Swarm!',
          body: "Tap Paparazzi twice right away — instant taps won't break Pip's queue or chain!",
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
