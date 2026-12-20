/** A separate decorating sandbox. No career coins or profile data are read here. */
export const HOME_KEY = 'hh.home.preview.1';
export const DEMO_COINS = 12500;
export const ROOMS = [
  { name: 'Fixer-upper', cols: 14, price: 0 },
  { name: 'Sunny studio', cols: 16, price: 450 },
  { name: 'Corner flat', cols: 18, price: 950 },
  { name: 'Open loft', cols: 21, price: 1550 },
  { name: 'Penthouse', cols: 24, price: 2400 },
];
export const ROWS = 10;
export const THEMES = [
  { art: 'wreck', cut: 453, wall: 'Peeling paper', floor: 'Patchwork', price: 0 },
  { art: 'attic', cut: 451, wall: 'Wildflowers', floor: 'Old oak', price: 60 },
  { art: 'cherry', cut: 348, wall: 'Sunset café', floor: 'Warm maple', price: 125 },
  { art: 'blossom', cut: 352, wall: 'Cherry blush', floor: 'Rose marble', price: 160 },
  { art: 'lagoon', cut: 355, wall: 'Aloha', floor: 'Palm tile', price: 210 },
  { art: 'orbit', cut: 354, wall: 'Stardust', floor: 'Terrazzo', price: 260 },
  { art: 'penthouse', cut: 364, wall: 'Emerald sky', floor: 'Parquet', price: 320 },
];
export const PIECES = [
  { name: 'Love seat', w: 4, d: 2, price: 320 },
  { name: 'Coffee table', w: 3, d: 1, price: 100 },
  { name: 'Monstera', w: 2, d: 2, price: 0 },
  { name: 'Floor lamp', w: 1, d: 1, price: 65 },
  { name: 'Turntable', w: 3, d: 1, price: 240 },
  { name: 'Club chair', w: 2, d: 2, price: 0 },
  { name: 'Heart bed', w: 3, d: 5, price: 0 },
  { name: 'Star rug', w: 5, d: 3, price: 95 },
  { name: 'Wardrobe', w: 3, d: 1, price: 280 },
];
export const RUG = 7;
export type Cell = { x: number; y: number };
export type Item = Cell & { kind: number; turn: number };
export type Home = {
  size: number;
  wall: number;
  floor: number;
  items: Item[];
  owned: number[];
  walls: number[];
  floors: number[];
};
export const freshHome = (): Home => ({
  size: 0,
  wall: 0,
  floor: 0,
  owned: [2, 5, 6],
  walls: [0],
  floors: [0],
  items: [
    { kind: 2, turn: 0, x: 4, y: 0 },
    { kind: 5, turn: 1, x: 2, y: 5 },
    { kind: 6, turn: 0, x: 10, y: 1 },
  ],
});
export function balance(h: Home) {
  return (
    DEMO_COINS -
    ROOMS.slice(0, h.size + 1).reduce((sum, r) => sum + r.price, 0) -
    h.owned.reduce((sum, k) => sum + PIECES[k].price, 0) -
    [...h.walls, ...h.floors].reduce((sum, k) => sum + THEMES[k].price, 0)
  );
}
export function dimensions(i: Item) {
  const { w, d } = PIECES[i.kind];
  return i.turn % 2 ? { w: d, d: w } : { w, d };
}
export function turnItem(i: Item, increment: number): Item {
  const { w, d } = dimensions(i);
  return { ...i, turn: (i.turn + increment + 4) % 4, x: i.x + (w - d) / 2, y: i.y + (d - w) / 2 };
}
export function covers(i: Item, p: Cell): boolean {
  const { w, d } = dimensions(i);
  return p.x >= i.x && p.y >= i.y && p.x < i.x + w && p.y < i.y + d;
}
export function blocked(h: Home, p: Cell) {
  return (
    p.x < 0 ||
    p.y < 0 ||
    p.x >= ROOMS[h.size].cols ||
    p.y >= ROWS ||
    h.items.some((i) => i.kind !== RUG && covers(i, p))
  );
}
const near = (a: Cell, b: Cell) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const neighbors = (p: Cell) => [
  { x: p.x - 1, y: p.y },
  { x: p.x + 1, y: p.y },
  { x: p.x, y: p.y - 1 },
  { x: p.x, y: p.y + 1 },
];
const index = (p: Cell) => p.y * 32 + p.x;

/** Walk only along connected, clear floor cells. Furniture is approached at its nearest edge. */
export function walk(h: Home, from: Cell, goal: Cell | Item): Cell[] | null {
  const parents = new Map<number, Cell>();
  if (blocked(h, from)) return null;
  parents.set(index(from), from);
  const queue = [from];
  for (let j = 0; j < queue.length; j++) {
    const cell = queue[j];
    const adjacent = neighbors(cell);
    if ('kind' in goal ? adjacent.some((p) => covers(goal, p)) : near(cell, goal) === 0) {
      const path: Cell[] = [];
      for (let p = cell; p !== from; p = parents.get(index(p))!) path.push(p);
      return path.reverse();
    }
    for (const next of adjacent) {
      if (parents.has(index(next)) || blocked(h, next)) continue;
      parents.set(index(next), cell);
      queue.push(next);
    }
  }
  return null;
}
export const door = { x: 1, y: 0 };
export function conflict(h: Home, item: Item) {
  const { x, y, kind } = item;
  const { w, d } = dimensions(item);
  if (x < 0 || y < 0 || x + w > ROOMS[h.size].cols || y + d > ROWS) return 'Move away from the wall';
  if (kind === RUG) return '';
  if (x < 3 && y < 2) return 'Leave the doorway clear';
  for (const other of h.items) {
    if (other.kind === kind || other.kind === RUG) continue;
    const s = dimensions(other);
    if (x + w > other.x && x < other.x + s.w && y + d > other.y && y < other.y + s.d)
      return 'Overlaps ' + PIECES[other.kind].name.toLowerCase();
  }
  return '';
}
export function replacePiece(h: Home, item: Item): Home {
  const items = h.items.filter((i) => i.kind !== item.kind);
  return {
    ...h,
    items: [...items, item],
    owned: h.owned.includes(item.kind) ? h.owned : [...h.owned, item.kind],
  };
}
export function loadHome(): Home {
  try {
    const h: Home = JSON.parse(localStorage.getItem(HOME_KEY) ?? 'null');
    const inRange = (n: number, size: number) => Number.isInteger(n) && n >= 0 && n < size;
    const validSet = (a: number[], limit: number) =>
      Array.isArray(a) && new Set(a).size === a.length && a.every((k) => inRange(k, limit));
    if (
      h &&
      inRange(h.size, ROOMS.length) &&
      validSet(h.owned, PIECES.length) &&
      validSet(h.walls, THEMES.length) &&
      validSet(h.floors, THEMES.length) &&
      h.walls.includes(h.wall) &&
      h.floors.includes(h.floor) &&
      balance(h) >= 0 &&
      validSet(
        h.items.map((i) => i.kind),
        PIECES.length,
      ) &&
      h.items.every(
        (i) =>
          h.owned.includes(i.kind) &&
          inRange(i.turn, 4) &&
          Number.isInteger(i.x) &&
          Number.isInteger(i.y) &&
          !conflict(h, i) &&
          walk(h, door, i) !== null,
      )
    )
      return h;
  } catch {
    /* Local storage may be unavailable in a private tab. */
  }
  return freshHome();
}
