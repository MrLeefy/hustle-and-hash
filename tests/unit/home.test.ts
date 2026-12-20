import { describe, expect, it } from 'vitest';
import {
  balance,
  blocked,
  conflict,
  dimensions,
  door,
  freshHome,
  PIECES,
  replacePiece,
  ROOMS,
  RUG,
  turnItem,
  walk,
  type Item,
} from '../../src/home/room';

describe('Pip’s apartment preview', () => {
  it.each(PIECES.map(({ name }, kind) => ({ name, kind })))(
    'turns $name through four views without drifting',
    ({ kind }) => {
      const original = { kind, x: 5, y: 3, turn: 0 };
      let i = original;
      for (let turn = 0; turn < 4; turn++) {
        expect(i.turn).toBe(turn);
        const { w, d } = dimensions(i);
        const next = turnItem(i, 1);
        expect(dimensions(next)).toEqual({ w: d, d: w });
        expect([i.x + w / 2, i.y + d / 2]).toEqual([next.x + d / 2, next.y + w / 2]);
        i = next;
      }
      expect(i).toEqual(original);
    },
  );
  it('keeps the door, room edges and other pieces clear after rotation', () => {
    const h = freshHome();
    const sofa = { kind: 0, x: 4, y: 8, turn: 0 };
    expect(conflict(h, sofa)).toBe('');
    expect(conflict(h, turnItem(sofa, 1))).toMatch(/wall/);
    expect(conflict(h, { ...sofa, x: 0, y: 1 })).toMatch(/doorway/);
    expect(conflict(h, { ...sofa, x: 2, y: 5 })).toMatch(/chair/);
    expect(conflict(h, { kind: RUG, x: 1, y: 5, turn: 0 })).toBe('');
  });
  it('keeps the same furniture coordinates, access and owned prices in every expansion', () => {
    const sofa: Item = { kind: 0, x: 5, y: 6, turn: 0 };
    const initial = freshHome();
    const placed = replacePiece(initial, sofa);
    expect(balance(placed)).toBe(balance(initial) - PIECES[0].price);
    const moved = replacePiece(placed, { ...sofa, x: 6 });
    expect(balance(moved)).toBe(balance(placed));
    for (const [size] of ROOMS.entries()) {
      const h = { ...moved, size };
      expect(h.items).toEqual(moved.items);
      for (const item of h.items) {
        expect(conflict(h, item)).toBe('');
        const path = walk(h, door, item);
        expect(path).not.toBeNull();
        let last = door;
        for (const step of path!) {
          expect(blocked(h, step)).toBe(false);
          expect(Math.abs(last.x - step.x) + Math.abs(last.y - step.y)).toBe(1);
          last = step;
        }
      }
    }
  });
  it('allows a walk over a rug but rejects a path through a bed', () => {
    const h = replacePiece(freshHome(), { kind: RUG, x: 5, y: 5, turn: 0 });
    expect(walk(h, door, { x: 6, y: 6 })).not.toBeNull();
    expect(walk(h, door, { x: 10, y: 3 })).toBeNull();
  });
});
