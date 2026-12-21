import type { CustomerParty, TableState, WaitressState } from '../types';

// One world scale for Dizzy, Bram and every guest. A seated character bends
// at the hips behind the table. Only the camera may resize the figure.
export const FIGURE_SCALE = 1;
export const HEAD_SIZE = 46;

export function stridePhase(dizzy: WaitressState) {
  return dizzy.animTimer * (dizzy.shoeTier === 3 ? 12 : 19);
}

export { lineMember, lineOffset, lineWidth, seatAnchor } from '../data/guestLayout';

// Keep the reward above the cushion symbols, including on six-tops.
export function matchBadgeY(table: TableState) {
  return table.pos.y - table.size.height / 2 - 6;
}

// Share the visible strip above the diners with touch hit testing. A wide
// Extreme order and a dessert can fit side by side without hiding a face.
export function boothPrompts(table: TableState, party: CustomerParty) {
  const snack = party.snackRequested && !party.snackServed && !!party.snackRequestedDishId;
  const wide = party.state === 'WAITING_FOR_FOOD' && !!party.members;
  const lift = table.capacity === 6 ? 110 : table.capacity === 4 ? 97 : 80;
  const y = table.pos.y - (snack || wide ? lift : table.size.height / 2 + 24);
  const x = table.pos.x - (snack ? 21 : 0);
  const half = wide ? (party.size > 2 ? 37 : 26) : 21;
  return { x, y, half, snackX: snack ? x + half + 23 : null };
}
