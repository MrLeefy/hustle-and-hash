import { DISHES } from '../data';
import type { CustomerParty, TableState, Vec2 } from '../types';
import { seatAnchor } from './figureLayout';
import { adjacentCushion } from '../data/guestLayout';

export function placeAt(table: TableState, index: number, party?: CustomerParty | null): Vec2 {
  const offset = table.seatOffsets[index];
  if (party?.archetype === 'kai' && table.capacity >= 4 && index === 0) {
    const a = placeAt(table, 0), b = placeAt(table, adjacentCushion(table));
    return { x: a.x, y: (a.y + b.y) / 2 };
  }
  return {
    x: Math.sign(offset.x) * (table.capacity === 2 ? 11.5 : table.capacity === 4 ? 13.5 : 16),
    y: Math.sign(offset.y) * (table.capacity === 6 ? 21 : 13) - 2,
  };
}

export function snackAt(table: TableState) {
  return { x: 0, y: table.capacity === 2 ? 12 : -2 };
}

export function servingSize(table: TableState) {
  return table.capacity === 6 ? .63 : table.capacity === 4 ? .72 : .66;
}

function ease(t: number, start: number, end: number) {
  const u = Math.max(0, Math.min(1, (t - start) / (end - start)));
  return u * u * (3 - 2 * u);
}

// One simulation clock for both sides of the bite. Each plate loses its
// portion when its own guest takes a bite, including after a pause/resume.
export function diningPose(table: TableState, party: CustomerParty, index: number) {
  const guest = party.members?.[index];
  if (party.state !== 'EATING' || (guest && guest.meal !== 'served')) return;
  const dish = guest?.dishId ?? (party.archetype === 'fizz' ? 'diner_coffee' : party.orderedDishId);
  const main = DISHES[dish ?? '']?.visualKey ?? dish ?? 'cheeseburger';
  const sip = main === 'diner_coffee' || main === 'coffee_cup';
  const progress = Math.max(0, Math.min(.99999, party.eatProgress));
  const cycles = Math.max(2, Math.round(party.stateDuration / (sip ? 1.8 : 1.65)));
  const delay = (index * .37 % 1) * .44;
  const clock = Math.max(0, (progress * cycles - delay) / (1 - delay / cycles));
  const phase = clock % 1;
  const cycle = Math.floor(clock);
  // One final taste of a shared side. Keep the main plate at its own seat.
  const snack = !sip && index === 0 && cycle === cycles - 1 && party.snackServed
    ? party.snackRequestedDishId : null;
  const food = snack ? DISHES[snack]?.visualKey ?? main : main;
  // Take turns with the side. The sandwich is on the plate while picking
  // up a fry, and the fries stay put when both hands are holding the bun.
  const fries = food === 'cheeseburger' || food === 'fish_and_chips';
  const style = sip ? 'cup'
    : fries && cycle % 2 === (food === 'cheeseburger' ? 1 : 0) ? 'fry'
    : ['cheeseburger', 'astro_burger', 'club_sandwich', 'cosmic_ribs', 'canyon_taco', 'star_slider', 'ski_dog', 'premiere_pizza', 'fried_chicken'].includes(food) ? 'both'
    : ['pretzel_bites', 'moon_donut', 'saturn_rings', 'popcorn', 'cookie'].includes(food) ? 'pinch'
    : food === 'grilled_shrimp' ? 'skewer'
    : ['clam_chowder', 'meteorite_sundae', 'star_parfait', 'pink_sundae', 'camp_chili', 'tomato_soup', 'fondue'].includes(food) ? 'spoon'
    : 'fork';
  const reach = ease(phase, 0, .105) * (1 - ease(phase, .79, .995));
  const gather = ease(phase, .08, .29) * (1 - ease(phase, .72, .92));
  const lift = ease(phase, style === 'both' ? .24 : .13, .43) * (1 - ease(phase, .54, style === 'both' ? .74 : .85));
  const take = ease(phase, .08, .16) * (1 - ease(phase, .425, .51));
  const chew = Math.sin(Math.PI * 4 * ease(phase, .46, .85));
  const bites = Math.floor(clock + .54);
  const stage = Math.min(3, Math.floor(3 * bites / cycles)) as 0 | 1 | 2 | 3;
  const before = Math.floor(cycle * 3 / cycles);
  const after = Math.floor((cycle + 1) * 3 / cycles);
  const portion = 1 - .22 * (before + (after - before) * ease(phase, .43, .53));
  const seat = seatAnchor(table, table.seatOffsets[index], party);
  const plate = snack ? snackAt(table) : placeAt(table, index, party);
  return {
    food, style, fries, lift, take, chew, stage, gather, reach, portion, snack,
    size: servingSize(table),
    reachX: Math.abs(seat.x - plate.x),
    reachY: plate.y - seat.y - 47,
    morsel: food.includes('pie') ? '#e34a54' : food.includes('tart') ? '#b4d852'
      : food.includes('lobster') || food.includes('shrimp') ? '#ff7747'
      : food.includes('chowder') || food.includes('sundae') ? '#fff0ca' : '#ffb444',
  };
}

export type DiningPose = NonNullable<ReturnType<typeof diningPose>>;
