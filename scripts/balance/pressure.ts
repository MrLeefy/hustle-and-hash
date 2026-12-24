import {
  arrivalPace, CUSTOMER_ARCHETYPES, getDishById, getUpgradeTierEffect, guestSchedule, HARD_PATIENCE_LOSS, locationPatience,
  LITTER, openingCookSpeed, SALOON_WIND, shiftOutfit, VENUE_PATIENCE_STEP, venueStep,
} from '../../src/data';
import type { LevelConfig, VenueConfig } from '../../src/types';
import type { Kit } from './kit';

/** Typical walk between two stops on the floor, in pixels. */
const LEG = 300;

/** How hard a shift presses on a player with this kit: the share of the evening Dizzy is busy,
 * times how fast the guests lose patience. Simulated players lose more hearts as it rises
 * (correlation .95 over every shift and kit, .7 to .8 with one kind of kit). */
export function pressure(level: LevelConfig, venue: VenueConfig, kit: Kit): number {
  const { upgrades } = kit, hard = level.id.startsWith('extreme_');
  const { perks } = shiftOutfit({ equippedHat: kit.hat, pairedHat: kit.pairedHat, wardrobe: kit.wardrobe });
  const stat = (id: keyof typeof upgrades, key: string) =>
    (getUpgradeTierEffect(id, upgrades[id]).statDelta as Record<string, number>)[key] ?? 1;
  const { waves } = guestSchedule(level, venue.orderIndex);
  const length = level.shiftDurationSec / arrivalPace(level, upgrades, perks);
  const leg = LEG / (stat('waitress_shoes', 'waitressSpeed') * (1 + (perks.speedBonusPct ?? 0) / 100)) + .25;
  const cookTimes = venue.dishIds.map(id => getDishById(id)!.cookTimeSec);
  const cook = cookTimes.reduce((a, b) => a + b, 0) / cookTimes.length /
    (stat('stove_grill', 'cookSpeedMult') * (1 + (perks.cookSpeedBonusPct ?? 0) / 100) * openingCookSpeed(level));
  const drain = (1 - (perks.patienceDecayReductionPct ?? 0) / 100) * locationPatience(level) * (hard ? HARD_PATIENCE_LOSS : 1) *
    (1 + VENUE_PATIENCE_STEP * venueStep(level, venue.orderIndex) * (hard ? .5 : 1));

  let busy = 0, line = 0, seated = 0;
  for (const { archetype, requestsSnack } of waves) {
    const guest = CUSTOMER_ARCHETYPES[archetype], courses = guest.isVip ? 2 : guest.defaultCourses;
    const stops = (guest.coffeeOnly ? 2 : 4) * courses + 3 + (requestsSnack ? 2 : 0) + (guest.startsBlueHearts ? 2 : 0);
    busy += stops * leg + guest.chatDelaySec * 3;
    line += guest.lineDecayPerSec;
    seated += guest.seatedDecayPerSec * courses * ((guest.coffeeOnly ? 4 : cook) + 3 * leg);
  }
  const help = upgrades.venue_helper ? .3 : 1;
  // Two or three weeds per gust. The first pair shares a sweep when there is room.
  const meanGap = (SALOON_WIND.gapSec[0] + SALOON_WIND.gapSec[1]) / 2;
  const sweeps = venue.id === 'rusty_spur' ? 1.5 * help * (leg + LITTER.scoopSec) / meanGap : 0;
  const messes = (level.enableSpills ? help * (3 + leg) / level.spillIntervalSec : 0) +
    (level.enableRocketBlasts ? 1.35 * help * (2 * leg + .5) / level.rocketIntervalSec : 0);
  const impatience = 10 * line * stat('host_podium', 'lineDecayMult') + .2 * seated * stat('plush_booths', 'seatedDecayMult');
  return (busy / length + messes + sweeps) * drain * impatience / waves.length;
}
