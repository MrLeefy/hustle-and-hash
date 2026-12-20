import type { TableState, Vec2, WaitressState } from '../types';

// One world scale for Pip, Bram and every guest. A seated character bends
// at the hips behind the table. Only the camera may resize the figure.
export const FIGURE_SCALE = .88;
export const HEAD_SIZE = 46;

export function stridePhase(pip: WaitressState) {
  return pip.animTimer * (pip.shoeTier === 3 ? 12 : 19);
}

export function lineOffset(slot: number | null | undefined): number {
  return slot == null ? 0 : (slot - 2) * 12 + 3;
}

// The host stand sits immediately to the right of the front two rows.
// Alternate shoulder depth for large groups there, keeping every face
// visible at full scale. Rows farther down the carpet have a wider aisle.
export function lineWidth(count: number, slot?: number | null) {
  if (count === 6 && (slot ?? 0) >= 2) return 263;
  return count > 2 ? 181 : 157;
}

export function lineMember(count: number, slot: number | null, index: number): Vec2 {
  const tight = count === 6 ? Math.max(0, Math.min(1, 2 - (slot ?? 0))) : 0;
  const pitch = count <= 2 ? 45 : 39 - tight * 12;
  const left = count === 1 ? 65 : count === 2 ? 42 : 22 - tight * 5;
  return {
    x: left - 95 + index * pitch,
    y: lineOffset(slot) + (index % 2 ? 1 : -1) * (1.5 + tight * 5.5),
  };
}

// Fan the middle pair outward on a six-top. The heads stay clear of each
// other and the bill, even with a full table and every menu open.
export function seatAnchor(table: TableState, offset: Vec2): Vec2 {
  const side = Math.sign(offset.x);
  switch (table.capacity) {
    case 6:
      return { x: side * (offset.y === 0 ? 72 : 52), y: 10 + Math.sign(offset.y) * 40 };
    case 4:
      return { x: side * (offset.y < 0 ? 48 : 55), y: 9 + Math.sign(offset.y) * 25 };
    default:
      return { x: side * 45, y: 7 };
  }
}
