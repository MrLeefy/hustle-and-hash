import type { CustomerArchetypeId, CustomerParty, TableState, Vec2 } from '../types';

// Two guests together are always twins. In larger groups, repeat time-sensitive
// guests and guests with special service or seating needs. Keep ordinary and
// bonus-only parties visually varied.
const matchingGuests = new Set<CustomerArchetypeId>([
  'jinx', 'dahlia', 'mopsy', 'fizz', 'marlowe', 'tilly', 'gus', 'otto', 'nook',
  'wyatt', 'roxie',
]);

// In shared-personality parties the first and last positions are visible
// at opposite ends of the line and on opposite sides of the booth.
export function companionCount(party: CustomerParty): number {
  if (party.members) return 0;
  const repeat = !party.isVip && (party.size === 2 || party.size > 2 && matchingGuests.has(party.archetype));
  return party.size - (repeat ? 2 : 1);
}

export function lineOffset(slot: number | null | undefined): number {
  return slot == null ? 0 : (slot - 2) * 12 + 3;
}

// The jukebox and the menu stand sit immediately to the right of the first
// four rows. Alternate shoulder depth for large groups there, keeping every
// face visible at full scale. The last row has the wider end of the carpet.
export function lineWidth(count: number, slot?: number | null) {
  if (count === 6 && (slot ?? 0) >= 4) return 263;
  return count > 2 ? 181 : 157;
}

export function lineMember(count: number, slot: number | null, index: number): Vec2 {
  const tight = count === 6 ? Math.max(0, Math.min(1, 4 - (slot ?? 0))) : 0;
  const pitch = count <= 2 ? 45 : 39 - tight * 12;
  const left = count === 1 ? 65 : count === 2 ? 42 : 22 - tight * 5;
  return {
    x: left - 95 + index * pitch,
    y: lineOffset(slot) + (index % 2 ? 1 : -1) * (1.5 + tight * 5.5),
  };
}

// Fan the middle pair outward on a six-top. The heads stay clear of each
// other and the bill, even with a full table and every menu open.
// Runtime seats are sorted in facing pairs, starting at the centre on
// six-tops. Locate the next cushion on the first guest's side geometrically.
export function adjacentCushion(table: TableState): number {
  return table.seatOffsets.findIndex((p, i) => i > 0 && p.x * table.seatOffsets[0].x > 0);
}

export function seatAnchor(table: TableState, offset: Vec2, party?: CustomerParty): Vec2 {
  const side = Math.sign(offset.x);
  // Kai sits midway along the first two cushions on one bench. The board
  // leans on the facing bench, never occupying a guest or order slot.
  if (party?.archetype === 'kai' && table.capacity >= 4) {
    const a = seatAnchor(table, table.seatOffsets[0]);
    const b = seatAnchor(table, table.seatOffsets[adjacentCushion(table)]);
    return { x: side * Math.abs(a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  // The origin follows the torso. Allow room below it for the seated
  // shins and shoes inside the front edge of each bench.
  switch (table.capacity) {
    case 6:
      return { x: side * (offset.y === 0 ? 72 : 52), y: -8 + Math.sign(offset.y) * 40 };
    case 4:
      return { x: side * (offset.y < 0 ? 48 : 55), y: -3 + Math.sign(offset.y) * 24 };
    default:
      return { x: side * 45, y: -5 };
  }
}
