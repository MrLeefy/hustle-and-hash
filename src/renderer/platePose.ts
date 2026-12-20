import type { KitchenState, PassSlotState } from '../types';

function ease(t: number) {
  return t * t * (3 - 2 * t);
}

// The painted food and the moving touch target use the same position. A
// waiting plate stays on its own burner until Bram actually reaches it.
export function platePose(kitchen: KitchenState, slot: PassSlotState) {
  const p = slot.handoff ?? 1;
  const origin = slot.fromBurner === undefined ? null : kitchen.passSlots[slot.fromBurner];
  const targetY = slot.pos.y - 5;
  if (!origin || p >= 1) return { x: slot.pos.x, y: targetY, scale: 1.25 };
  if (p < .5) {
    const lift = ease(2 * p);
    return { x: origin.pos.x, y: 144 - 13 * lift, scale: .62 + .26 * lift };
  }
  const lower = ease(2 * p - 1);
  const palmX = kitchen.chefPos.x - 30;
  return {
    x: palmX + (slot.pos.x - palmX) * lower,
    y: 131 + (targetY - 131) * lower,
    scale: .88 + .37 * lower,
  };
}
