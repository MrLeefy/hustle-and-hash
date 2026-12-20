import { drawWaitress } from '../renderer/characterRenderer';
import { artwork } from '../renderer/art';
import { createInitialWaitressState } from '../engine/pathfinding';
import { DEFAULT_VENUE_UPGRADES } from '../data';
import { THEMES, ROWS, ROOMS, RUG, dimensions, type Item, type Home, type Cell } from './room';

export const TILE = 64,
  STEP = 44,
  WALL = 260,
  HEIGHT = WALL + ROWS * STEP + 16;
export const center = (c: Cell) => ({ x: (c.x + 0.5) * TILE, y: WALL + (c.y + 0.5) * STEP });
const files = import.meta.glob<string>('./art/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});
export const url = (id: string) => files['./art/' + id + '.webp'];
const art: Record<string, HTMLImageElement> = {};
export async function loadArt() {
  for (const name of ['pip', 'outfits', 'crew', 'details', 'gestures'] as const) artwork(name);
  await Promise.all(
    ['front', 'right', 'back', ...THEMES.map((t) => t.art)].map(async (key) => {
      const bitmap = new Image();
      bitmap.src = url(key);
      await bitmap.decode();
      art[key] = bitmap;
    }),
  );
}

type Box = [number, number, number, number];
// The atlas gutters vary. Crop each illustration at its actual ink bounds.
const crops: Record<string, Box[]> = {
  front: [
    [29, 77, 380, 300],
    [442, 122, 370, 232],
    [863, 33, 342, 372],
    [130, 419, 180, 402],
    [459, 438, 337, 370],
    [864, 442, 335, 360],
    [43, 849, 349, 373],
    [429, 912, 397, 250],
    [880, 830, 304, 396],
  ],
  right: [
    [85, 43, 263, 340],
    [516, 104, 227, 269],
    [889, 28, 276, 362],
    [134, 409, 172, 398],
    [499, 423, 236, 373],
    [895, 421, 268, 361],
    [45, 852, 393, 343],
    [495, 840, 251, 361],
    [928, 809, 170, 394],
  ],
  back: [
    [30, 86, 384, 290],
    [435, 113, 380, 242],
    [867, 31, 344, 370],
    [124, 413, 194, 410],
    [455, 434, 345, 376],
    [859, 444, 334, 360],
    [42, 857, 358, 370],
    [420, 905, 411, 266],
    [874, 825, 316, 402],
  ],
};
// Use independent projected dimensions for each view. The feet stay on the floor.
const size: [number, number, number, number][] = [
  [250, 171, 140, 205],
  [178, 94, 80, 153],
  [123, 143, 116, 144],
  [77, 176, 76, 176],
  [164, 158, 85, 164],
  [128, 135, 119, 151],
  [192, 259, 304, 176],
  [310, 134, 178, 215],
  [163, 218, 81, 229],
];
const source = (turn: number) => ['front', 'right', 'back', 'right'][turn];
export function icon(kind: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 124;
  const ctx = canvas.getContext('2d')!;
  const crop = crops.front[kind];
  const scale = 116 / Math.max(crop[2], crop[3]);
  const w = crop[2] * scale,
    h = crop[3] * scale;
  ctx.drawImage(art.front, ...crop, (124 - w) / 2, (124 - h) / 2, w, h);
  return canvas.toDataURL();
}

export function paintShell(h: Home) {
  const surface = document.createElement('canvas');
  const width = ROOMS[h.size].cols * TILE;
  surface.width = width * 2;
  surface.height = HEIGHT * 2;
  const ctx = surface.getContext('2d')!;
  ctx.scale(2, 2);
  const a = THEMES[h.wall],
    b = THEMES[h.floor];
  const wall = art[a.art],
    floor = art[b.art];
  // Scale the doorway separately so its walking lane stays put as the flat expands east.
  const trim = [245, 229, 215, 214, 212, 213, 236][h.wall];
  ctx.drawImage(wall, 0, 0, trim, a.cut, 0, 0, 153, WALL);
  ctx.drawImage(wall, trim, 0, wall.width - trim, a.cut, 153, 0, width - 153, WALL);
  ctx.drawImage(floor, 0, b.cut, floor.width, floor.height - b.cut, 0, WALL, width, HEIGHT - WALL);
  const shade = ctx.createLinearGradient(0, WALL, 0, WALL + 44);
  shade.addColorStop(0, '#300f1a66');
  shade.addColorStop(1, '#34171a00');
  ctx.fillStyle = shade;
  ctx.fillRect(0, WALL, width, 44);
  return surface;
}
function rect(i: Item): Box {
  const { w, d } = dimensions(i);
  const [width, height] = i.turn % 2 ? size[i.kind].slice(2) : size[i.kind];
  return [(i.x + w / 2) * TILE - width / 2, WALL + (i.y + d) * STEP - height, width, height];
}
export function pick(items: Item[], p: Cell): Item | undefined {
  const hits = items
    .filter((i) => {
      const [x, y, w, h] = rect(i);
      return p.x >= x && p.x < x + w && p.y >= y && p.y < y + h;
    })
    .sort((a, b) => depth(b) - depth(a));
  if (!hits.length) return;
  const pixel = document.createElement('canvas');
  pixel.width = pixel.height = 1;
  const c = pixel.getContext('2d', { willReadFrequently: true })!;
  return hits.find((i) => {
    const [x, y, w, h] = rect(i);
    const key = source(i.turn);
    const [sx, sy, sw, sh] = crops[key][i.kind];
    const u = (p.x - x) / w;
    c.clearRect(0, 0, 1, 1);
    c.drawImage(
      art[key],
      sx + (i.turn === 3 ? 1 - u : u) * sw,
      sy + ((p.y - y) * sh) / h,
      1,
      1,
      0,
      0,
      1,
      1,
    );
    return c.getImageData(0, 0, 1, 1).data[3] > 60;
  });
}
const depth = (i: Item) => (i.kind === RUG ? -1 : WALL + (i.y + dimensions(i).d) * STEP);
function furniture(c: CanvasRenderingContext2D, i: Item, ghost = false) {
  const [x, y, w, h] = rect(i);
  const key = source(i.turn);
  c.save();
  if (i.kind !== RUG) {
    c.translate(x + w * 0.48, y + h - 7);
    c.scale(w * 0.63, Math.max(13, dimensions(i).d * 10));
    const shadow = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    shadow.addColorStop(0, '#2b1016a8');
    shadow.addColorStop(1, '#310e1b00');
    c.fillStyle = shadow;
    c.fillRect(-1, -1, 2, 2);
  }
  c.restore();
  c.save();
  c.translate(i.turn === 3 ? x + w : x, y - (ghost ? 9 : 0));
  if (i.turn === 3) c.scale(-1, 1);
  if (ghost) c.globalAlpha = 0.85;
  c.drawImage(art[key], ...crops[key][i.kind], 0, 0, w, h);
  c.restore();
}

export function makePip() {
  return createInitialWaitressState({ x: 0, y: -16 }, DEFAULT_VENUE_UPGRADES, [], 'none');
}
export type Motion = { at: Cell; actor: ReturnType<typeof makePip>; route: Cell[]; reach: number };
export function stepPip(m: Motion, dt: number) {
  const actor = m.actor;
  m.reach = Math.max(0, m.reach - dt);
  const goal = m.route[0];
  if (!goal) {
    actor.vel.x = actor.vel.y = 0;
    actor.animState = m.reach > 0 ? 'serve' : 'idle';
    return;
  }
  const end = center(goal),
    dx = end.x - m.at.x,
    dy = end.y - m.at.y;
  const dist = Math.hypot(dx, dy) || 1;
  const step = Math.min(370 * dt, dist);
  actor.vel = { x: (dx / dist) * 240, y: (dy / dist) * 240 };
  actor.facing = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy < 0 ? 'up' : 'down';
  actor.animTimer += dt * 0.78;
  actor.animState = 'walk';
  if (dist <= step) {
    m.at = end;
    m.route.shift();
    if (!m.route.length) m.reach = 0.28;
  } else {
    m.at.x += (dx * step) / dist;
    m.at.y += (dy * step) / dist;
  }
}
export function drawRoom(
  c: CanvasRenderingContext2D,
  shell: HTMLCanvasElement,
  home: Home,
  m: Motion,
  held: Item | null,
  invalid: boolean,
  seconds: number,
) {
  const width = ROOMS[home.size].cols * TILE;
  c.save();
  c.scale(c.canvas.width / width, c.canvas.height / HEIGHT);
  c.drawImage(shell, 0, 0, width, HEIGHT);
  const pieces = home.items.filter((i) => i.kind !== held?.kind).sort((a, b) => depth(a) - depth(b));
  if (held) {
    const { w, d } = dimensions(held);
    c.fillStyle = invalid ? '#bf163855' : '#44ebbf55';
    c.strokeStyle = invalid ? '#c60a39' : '#e2fff2';
    c.lineWidth = 4;
    c.fillRect(held.x * TILE, WALL + held.y * STEP, w * TILE, d * STEP);
    c.strokeRect(held.x * TILE, WALL + held.y * STEP, w * TILE, d * STEP);
  }
  const pip = () => {
    c.save();
    c.translate(m.at.x, m.at.y);
    c.scale(1.55, 1.55);
    drawWaitress(c, m.actor, seconds);
    c.restore();
  };
  let painted = false;
  for (const item of pieces) {
    if (!painted && depth(item) > m.at.y) {
      pip();
      painted = true;
    }
    const [x, y, w] = rect(item);
    const hidesPip = painted && m.at.x > x - 20 && m.at.x < x + w + 20 && m.at.y > y;
    c.save();
    if (hidesPip) c.globalAlpha = 0.38;
    furniture(c, item);
    c.restore();
  }
  if (!painted) pip();
  if (held) furniture(c, held, true);
  c.restore();
}
