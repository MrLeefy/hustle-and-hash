import { frontHat, hasFrontFit } from './frontHats';
import type { CustomerArchetypeId, HatId, VenueId } from '../types';

export const portraits: Record<CustomerArchetypeId, number> = {
  poppy: 0, tilly: 1, bruno: 2, fizz: 3, jinx: 4, odo: 5,
  marlowe: 6, mopsy: 7, dahlia: 8, gus: 9, otto: 10, nook: 11,
  vip_marguerite: 12, vip_lola: 13, vip_baron_crumb: 14,
};

export const roomPainting = {
  hustle_hash: 'diner',
  lagoon_luau: 'beach',
  moonbase_malt: 'space',
  rusty_spur: 'saloon',
  frostbite: 'lodge',
  hollywood: 'studio',
} as const;

// Both loading paths use the same lossless RGBA sheets.
export const characterSheets = ['dizzy', 'heads', 'friends', 'outfits', 'crew', 'details', 'frowns', 'impatient', 'gestures'] as const;
const pngSheets = new Set<string>(characterSheets);
type Sheet = typeof characterSheets[number] | 'specialties' | 'plates' | 'service' | 'props';
type Art = (typeof roomPainting)[VenueId] | 'splash' | 'wardrobe' | Sheet;
const bitmaps = new Map<Art, HTMLImageElement>();

/** Start loading during the briefing so the first frame uses the same
 * illustrations as the rest of the shift, even on a cold cache. */
export function prepareShiftArtwork(venueId: VenueId, hat: HatId = 'none'): void {
  if (hat !== 'none') artwork('wardrobe');
  if (venueId === 'rusty_spur' || venueId === 'frostbite' || venueId === 'hollywood') artwork('specialties');
  const keys: Art[] = [roomPainting[venueId], ...characterSheets, 'props', 'service', 'plates'];
  for (const key of keys) artwork(key);
}

export function artwork(key: Art): HTMLImageElement | undefined {
  if (typeof Image === 'undefined') return;
  let image = bitmaps.get(key);
  if (!image) {
    image = new Image();
    image.src = '/art/' + key + (pngSheets.has(key) ? '.png' : '.webp');
    void image.decode?.().catch(() => { /* keep the canvas fallback */ });
    bitmaps.set(key, image);
  }
  if (image.complete && image.naturalWidth) return image;
}

// Source rectangles exclude transparent padding so a costume change keeps
// the same neckline and hem. Hand and shoe pivots are relative to the ink.
const crew = [
  [75,20,497,555], [681,20,500,555], [77,634,504,598], [629,683,612,498],
];
const gestures = [
  [8,4,443,351], [468,4,395,328], [8,544,421,531], [468,544,450,332],
];
const details = [
  [111,63,133,221], [375,93,197,152], [680,50,201,240], [976,114,239,123],
  [77,367,166,216], [386,375,162,201], [651,383,253,181], [979,373,230,200],
  [80,683,157,202], [393,694,145,181], [651,725,254,137], [983,690,229,184],
  [77,1004,161,202], [392,1008,151,195], [644,1029,275,148], [976,1018,248,174],
];

/** Dizzy has four poses. The larger 4x4 atlases have transparent gutters. */
export function sprite(
  ctx: CanvasRenderingContext2D, sheet: Sheet, cell: number,
  x: number, y: number, width: number, height = width,
): boolean {
  const image = artwork(sheet);
  if (!image || !ctx.drawImage) return false;
  const count = sheet === 'dizzy' || sheet === 'crew' || sheet === 'gestures' ? 2 : 4;
  if (!Number.isInteger(cell) || cell < 0 || cell >= count * count) return false;
  const crop = (sheet === 'crew' ? crew : sheet === 'details' ? details : sheet === 'gestures' ? gestures : undefined)?.[cell];
  if (crop) {
    ctx.drawImage(image, crop[0], crop[1], crop[2], crop[3], x - width / 2, y - height / 2, width, height);
    return true;
  }
  const w = image.naturalWidth / count;
  const h = image.naturalHeight / count;
  // Matching expression sheets share the whole cell and its pivot.
  ctx.drawImage(image, (cell % count) * w, Math.floor(cell / count) * h, w, h,
    x - width / 2, y - height / 2, width, height);
  return true;
}

// Each row is a complete hairstyle, with the same four directions and
// expression anchors as dizzy.png. The bare head is never under the hat.
export const hatRows: Record<Exclude<HatId, 'none'>, number> = {
  diner_visor: 0, red_bandanna: 1, sailor_cap: 2, coffee_beanie: 3, golden_crown: 4, astro_helmet: 5,
};

export function dizzyPortraitStyle(hat: HatId) {
  if (!hat || hat === 'none') return undefined;
  return {
    backgroundImage: 'url(/art/wardrobe.webp)',
    backgroundSize: '400% 600%',
    backgroundPosition: '66.666667% ' + hatRows[hat] * 20 + '%',
  };
}

export function drawDizzyHead(ctx: CanvasRenderingContext2D, hat: HatId, frame: number, size: number, time: number) {
  const image = hat && hat !== 'none' && artwork('wardrobe');
  if (!image || hatRows[hat] === undefined) {
    return sprite(ctx, 'dizzy', frame, 0, 0, size);
  }
  const row = hatRows[hat];
  const tile = image.naturalWidth / 4;
  const helmet = hat === 'astro_helmet';
  const extent = size * (helmet ? 1.17 : 1.14);
  // Match the chin to the collar despite the deeper helmet seal. Center
  // the gathered hair on the rear beanie frame independently of its pom.
  const x = frame === 3 && hat === 'coffee_beanie' ? 1.8 : 0;
  const y = (frame < 2 ? -.25 : .65) - (helmet ? 1.4 : 0);
  const fitted = frame === 2 && hasFrontFit(hat) && frontHat(hat, image, hatRows);
  if (fitted) ctx.drawImage(fitted, x - extent / 2, y - extent / 2, extent, extent);
  else ctx.drawImage(image, frame * tile, row * tile, tile, tile, x - extent / 2, y - extent / 2, extent, extent);
  if (hat === 'golden_crown' && frame !== 3) glint(ctx, frame === 2 ? 8 : -8, -17, Math.max(0, Math.sin(time * 3.6)) ** 8 * 3.3);
  if (helmet && frame !== 3) glint(ctx, -14, -12, 1.2 + Math.sin(time * 3));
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
