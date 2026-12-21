import { createLayerCanvas, onLayerReset } from './canvasLayers';
import type { HatId } from '../types';

export function hasFrontFit(hat: HatId): hat is 'diner_visor' | 'coffee_beanie' {
  return hat === 'diner_visor' || hat === 'coffee_beanie';
}

type Context = CanvasRenderingContext2D;
type Rows = Record<Exclude<HatId, 'none'>, number>;

// The sailor pose has the matching unoccluded fringe. Join it to the
// twin buns behind the band, keeping both curls in front of its ends.
// Draw once in a 472-unit design grid, then reuse the single head tile.
function drawVisor(ctx: Context, sheet: HTMLImageElement, tile: number, rows: Rows) {
  ctx.scale(tile / 472, tile / 472);
  function pose(row: number, path: string) {
    ctx.save();
    try {
      ctx.clip(new Path2D(path));
      ctx.drawImage(sheet, tile * 2, row * tile, tile, tile, 0, 0, 472, 472);
    } finally { ctx.restore(); }
  }
  function ink(path: string, fill: string | CanvasGradient, outline?: string, width = 3) {
    const shape = new Path2D(path);
    ctx.fillStyle = fill;
    ctx.fill(shape);
    if (outline) {
      ctx.strokeStyle = outline;
      ctx.lineWidth = width;
      ctx.stroke(shape);
    }
  }
  const plum = '#210d20';
  ctx.lineJoin = 'round';
  pose(rows.diner_visor, 'M0 0H472V206H389L352 151H145L98 187Q91 191 83 184H0Z');
  ink('M91 179Q105 173 125 146L354 141Q381 173 383 191L378 217L338 244H142L96 211Q100 200 91 179Z', plum);
  pose(rows.sailor_cap, 'M0 472V210H99Q120 152 236 141Q344 143 379 210H472V472Z');
  const teal = ctx.createLinearGradient(99, 0, 383, 0);
  teal.addColorStop(0, '#1b4040');
  teal.addColorStop(.14, '#48887e');
  teal.addColorStop(.39, '#78b9ae');
  teal.addColorStop(.7, '#62a59a');
  teal.addColorStop(.92, '#34776c');
  teal.addColorStop(1, '#203c39');
  const cream = ctx.createLinearGradient(0, 153, 0, 225);
  cream.addColorStop(0, '#fff9e9');
  cream.addColorStop(.64, '#ffeccf');
  cream.addColorStop(1, '#d1947d');

  // Curved band with a cream welt wrapping down behind the temples.
  ink('M97 207C112 137 175 105 243 106C319 107 369 146 381 214Q328 158 242 158Q165 158 97 207Z', cream, plum, 5);
  ink('M99 206C119 148 179 115 243 116C312 117 365 153 379 212Q320 165 242 164Q168 164 99 206Z', teal, '#473437', 2.2);
  ink('M113 182Q161 145 221 141Q162 152 119 195Z', '#9ad1ba');
  // The shadow and underside separate the peak from the band and fringe.
  ink('M112 200C159 161 324 155 370 208Q357 226 340 210Q310 193 240 207Q179 192 134 215Q111 222 112 200Z', '#25142a70');
  ink('M107 200C119 175 191 156 243 156C302 156 359 177 373 200C382 218 369 226 347 207Q310 189 241 196Q180 191 131 210Q99 228 107 200Z', '#204743', plum, 4.2);
  ink('M108 200C122 175 182 157 243 157C302 157 354 176 373 201Q329 186 241 200Q159 189 108 200Z', teal);
  ink('M137 182Q179 159 231 160Q187 165 162 177Z', '#c2e3cd');
  ink('M108 212C102 191 143 176 179 179Q241 186 300 179C346 176 382 193 373 212C367 192 334 189 299 193Q240 203 178 193C141 191 117 196 108 212Z', cream, plum, 3.4);
  ink('M136 187Q160 176 214 184Q165 181 136 187Z', '#fff');
  // Reuse the original gold heart at its exact center.
  pose(rows.diner_visor, 'M245 125C229 108 211 132 229 147L245 157Q271 145 271 131C271 120 256 114 245 125Z');
}

const fronts = new Map<HatId, HTMLCanvasElement>();
onLayerReset(() => fronts.clear());

// Compose each front view just once. Side and back views stay on the atlas.
export function frontHat(hat: 'diner_visor' | 'coffee_beanie', sheet: HTMLImageElement, rows: Rows) {
  const cached = fronts.get(hat);
  if (cached) return cached;
  if (typeof document === 'undefined' || typeof Path2D === 'undefined') return;
  const tile = sheet.naturalWidth / 4;
  const canvas = createLayerCanvas();
  canvas.width = canvas.height = tile;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const x = 2 * tile;
  const y = rows[hat] * tile;
  if (hat === 'diner_visor') {
    drawVisor(ctx, sheet, tile, rows);
  } else {
    ctx.drawImage(sheet, x, y, tile, tile, 0, 0, tile, tile);
    // Taper the left knit panel towards the temple. Keep the pom, coffee
    // emblem, face and the loose curl below the hat on the original grid.
    const edge = Math.round(tile * .385);
    const top = Math.round(tile * .122);
    const bottom = Math.round(tile * .668);
    ctx.clearRect(0, top, edge, bottom - top);
    for (let i = top; i < bottom; i++) {
      const t = (i - top) / (bottom - top);
      const inset = tile * .067 * Math.sin(Math.PI * t ** 1.12) ** 2;
      ctx.drawImage(sheet, x, y + i, edge, 1, inset, i, edge - inset, 1);
    }
  }
  fronts.set(hat, canvas);
  return canvas;
}
