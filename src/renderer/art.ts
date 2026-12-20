import type { CustomerArchetypeId, VenueId } from '../types';

export const portraits: Record<CustomerArchetypeId, number> = {
  poppy: 0, tilly: 1, bruno: 2, fizz: 3, jinx: 4, odo: 5,
  marlowe: 6, mopsy: 7, dahlia: 8, gus: 9, otto: 10, nook: 11,
  vip_marguerite: 12, vip_lola: 13, vip_baron_crumb: 14,
};

export const roomPainting = {
  hustle_hash: 'diner',
  lagoon_luau: 'beach',
  moonbase_malt: 'space',
} as const;

/** Decoded on demand. All art has a synchronous procedural fallback for
 * first paint, non-DOM renderers and environments without WebP support. */
type Sheet = 'plates' | 'service' | 'props' | 'heads' | 'frowns' | 'pip';
type Art = (typeof roomPainting)[VenueId] | 'splash' | Sheet;
const bitmaps = new Map<Art, HTMLImageElement>();

/** Start loading during the briefing so the first frame uses the same
 * illustrations as the rest of the shift, even on a cold cache. */
export function prepareShiftArtwork(venueId: VenueId): void {
  const keys: Art[] = [roomPainting[venueId], 'pip', 'heads', 'props', 'service', 'plates', 'frowns'];
  for (const key of keys) artwork(key);
}

export function artwork(key: Art): HTMLImageElement | undefined {
  if (typeof Image === 'undefined') return;
  let image = bitmaps.get(key);
  if (!image) {
    image = new Image();
    image.src = '/art/' + key + '.webp';
    void image.decode?.().catch(() => { /* keep the canvas fallback */ });
    bitmaps.set(key, image);
  }
  if (image.complete && image.naturalWidth) return image;
}

/** Pip has four poses. The larger 4x4 atlases have transparent gutters. */
export function sprite(
  ctx: CanvasRenderingContext2D, sheet: Sheet, cell: number,
  x: number, y: number, width: number, height = width,
): boolean {
  const image = artwork(sheet);
  if (!image || !ctx.drawImage) return false;
  const count = sheet === 'pip' ? 2 : 4;
  if (!Number.isInteger(cell) || cell < 0 || cell >= count * count) return false;
  const w = image.naturalWidth / count;
  const h = image.naturalHeight / count;
  ctx.drawImage(image, (cell % count) * w, Math.floor(cell / count) * h, w, h,
    x - width / 2, y - height / 2, width, height);
  return true;
}

export function glint(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  if (r < 0.2) return;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  for (const side of [1, -1]) {
    ctx.quadraticCurveTo(x, y, x + r * .68 * side, y);
    ctx.quadraticCurveTo(x, y, x, y + r * side);
  }
  ctx.fillStyle = '#fffad5';
  ctx.fill();
}

export function streetScene(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, time: number) {
  ctx.save();
  try {
    ctx.beginPath();
    ctx.rect(x, y - 28, w, 28);
    ctx.clip();
    ctx.fillStyle = '#37193588';
    for (let i = 0; i < 3; i++) {
      const u = ((time * (0.09 + 0.011 * i) + i * .43) % 1);
      const px = x + (i === 1 ? 1 - u : u) * (w + 30) - 15;
      const py = y + Math.sin(time * 9 + i) - i * 2;
      ctx.beginPath();
      ctx.arc(px, py - 17, 3.3, 0, Math.PI * 2);
      ctx.moveTo(px - 5, py);
      ctx.quadraticCurveTo(px - 6, py - 16, px, py - 14);
      ctx.quadraticCurveTo(px + 6, py - 16, px + 5, py);
      ctx.fill();
    }
  } finally {
    ctx.restore();
  }
}
