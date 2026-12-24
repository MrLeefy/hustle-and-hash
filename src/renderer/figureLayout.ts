import type { CustomerParty, TableState, WaitressState } from '../types';

// One world scale for Dizzy, Bram and every guest. A seated character bends
// at the hips behind the table. Only the camera may resize the figure.
export const FIGURE_SCALE = 1;
export const HEAD_SIZE = 46;

export function boothFooterY(table: TableState) {
  return table.pos.y + (table.capacity === 6 ? 80 : table.capacity === 4 ? 69 : 52);
}

// Measured from the centre of each sprite at HEAD_SIZE, in right-facing
// torso space. The helmet sits lower than the hair. The head pose and
// jaw pivot depend on direction alone. Blinks are an eyelid overlay.
const jawAnchors = {
  bare:   { side: [-.3, 19.6], front: [1.2, 21], back: [0, 19.1] },
  hat:    { side: [-1.8, 19.7], front: [1.6, 20.8], back: [0, 18.6] },
  helmet: { side: [2, 21.1], front: [.4, 22], back: [-.7, 21.9] },
} as const;

export function dizzyJaw(hat: WaitressState['equippedHat'], frame: 0 | 1 | 2 | 3) {
  const anchors = hat === 'astro_helmet' ? jawAnchors.helmet : hat === 'none' ? jawAnchors.bare : jawAnchors.hat;
  return frame === 3 ? anchors.back : frame === 2 ? anchors.front : anchors.side;
}

// In a skid the shoes roll out toward the toes. Use one axis for the
// sock, ankle and knee, then undo the reflection inside the left shoe.
export function slipLeg(side: number, fall: number, startX: number, startY: number) {
  const x = startX + (side * 24 - startX) * fall;
  const y = startY + ((side < 0 ? 4.5 : 2.5) - startY) * fall;
  const tilt = -side * fall * (side < 0 ? .6 : .45);
  const shin = 12 - (side < 0 ? 3.5 : .8) * fall;
  const alongShin = (distance: number): [number, number] =>
    [x + Math.sin(tilt) * distance, y - Math.cos(tilt) * distance];
  return {
    x, y, ankle: alongShin(4), knee: alongShin(4 + shin),
    mirror: side < 0, shoeAngle: side < 0 ? -tilt : tilt,
  };
}

export function stridePhase(dizzy: WaitressState) {
  return dizzy.animTimer * (dizzy.shoeTier === 3 ? 12 : 19);
}

export { lineMember, lineOffset, lineWidth, seatAnchor } from '../data/guestLayout';

// Keep the reward above the cushion symbols, including on six-tops.
export function matchBadgeY(table: TableState) {
  return table.pos.y - table.size.height / 2 - 6;
}

// Opposite the dessert prompt. Leave both the order and the guests' eyes visible.
export function complaintPosition(table: TableState) {
  const x = table.pos.x - (table.capacity === 6 ? 108 : table.capacity === 4 ? 92 : 82);
  return { x, y: table.pos.y - (table.capacity === 6 ? 76 : 57) };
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
