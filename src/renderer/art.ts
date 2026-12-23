import { frontHat, hasFrontFit } from './frontHats';
import { HEAD_SIZE } from './figureLayout';
import { dyedHead, drawHairStars, HEAD_REACH } from './styleArt';
import type { CustomerArchetypeId, HairId, HatId, VenueId } from '../types';

export const portraits: Record<CustomerArchetypeId, number> = {
  poppy: 0, tilly: 1, bruno: 2, fizz: 3, jinx: 4, odo: 5,
  marlowe: 6, mopsy: 7, dahlia: 8, gus: 9, otto: 10, nook: 11,
  vip_marguerite: 12, vip_lola: 13, vip_baron_crumb: 14,
  // Cell 15 belongs to Bram. The next eight faces use paired expression rows.
  frankie: 16, leilani: 17, kai: 18, nova: 19,
  wyatt: 20, freya: 21, roxie: 22, hugo: 23,
};

export function guestPortrait(id: CustomerArchetypeId, angry = false) {
  const index = portraits[id];
  if (index < 16) return { sheet: angry ? 'frowns' as const : 'heads' as const, cell: index };
  const row = index < 20 ? 0 : 2;
  return { sheet: 'regulars' as const, cell: (row + Number(angry)) * 4 + index % 4 };
}

// The source rows have uneven transparent gutters. The chin of one
// expression must never get sampled as part of the next guest's hair.
const regularRows = [8, 320, 632, 943];
const regularColumns = [0, 313, 627, 941];
export function guestPortraitStyle(id: CustomerArchetypeId) {
  const { sheet, cell } = guestPortrait(id);
  const col = cell % 4, row = Math.floor(cell / 4);
  if (sheet === 'regulars') return {
    backgroundImage: 'url(/art/regulars.webp)',
    backgroundSize: `${125400 / 313}% ${125400 / 311}%`,
    backgroundPosition: `${regularColumns[col] * 100 / 941}% ${regularRows[row] * 100 / 943}%`,
  };
  return { backgroundPosition: `${col * 100 / 3}% ${row * 100 / 3}%` };
}

export const roomPainting = {
  hustle_hash: 'diner',
  lagoon_luau: 'beach',
  moonbase_malt: 'space',
  rusty_spur: 'saloon',
  frostbite: 'lodge',
  hollywood: 'studio',
} as const;

// Lossless WebP: a third smaller than PNG, with identical pixels.
export const characterSheets = ['dizzy', 'heads', 'friends', 'outfits', 'crew', 'details', 'frowns', 'impatient', 'gestures'] as const;
type Sheet = typeof characterSheets[number] | 'kin' | 'regulars' | 'specialties' | 'plates' | 'service' | 'props' | 'sets';
type Art = (typeof roomPainting)[VenueId] | 'splash' | 'wardrobe' | Sheet;
const bitmaps = new Map<Art, HTMLImageElement>();

/** Start loading during the briefing so the first frame uses the same
 * illustrations as the rest of the shift, even on a cold cache. */
export function prepareShiftArtwork(venueId: VenueId, hat: HatId = 'none'): void {
  if (hat !== 'none') artwork('wardrobe');
  if (venueId === 'rusty_spur' || venueId === 'frostbite' || venueId === 'hollywood') artwork('specialties');
  if (venueId !== 'hustle_hash') artwork('sets');
  const keys: Art[] = [roomPainting[venueId], ...characterSheets, 'kin', 'regulars', 'props', 'service', 'plates'];
  for (const key of keys) artwork(key);
}

export function artwork(key: Art): HTMLImageElement | undefined {
  if (typeof Image === 'undefined') return;
  let image = bitmaps.get(key);
  if (!image) {
    image = new Image();
    image.src = '/art/' + key + '.webp';
    void image.decode?.().catch(() => { /* keep the canvas fallback */ });
    // A dropped connection must not leave the fallback art up for the whole shift.
    image.onerror = () => { setTimeout(() => bitmaps.delete(key), 3000); };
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
  const count = sheet === 'dizzy' || sheet === 'crew' || sheet === 'gestures' ? 2 : sheet === 'sets' ? 5 : 4;
  const rows = sheet === 'kin' ? 6 : count;
  if (!Number.isInteger(cell) || cell < 0 || cell >= count * rows) return false;
  if (sheet === 'regulars') {
    ctx.drawImage(image, regularColumns[cell % 4], regularRows[Math.floor(cell / 4)], 313, 311,
      x - width / 2, y - height / 2, width, height);
    return true;
  }
  const crop = (sheet === 'crew' ? crew : sheet === 'details' ? details : sheet === 'gestures' ? gestures : undefined)?.[cell];
  if (crop) {
    ctx.drawImage(image, crop[0], crop[1], crop[2], crop[3], x - width / 2, y - height / 2, width, height);
    return true;
  }
  const w = image.naturalWidth / count;
  const h = image.naturalHeight / rows;
  // Matching expression sheets share the whole cell and its pivot.
  ctx.drawImage(image, (cell % count) * w, Math.floor(cell / count) * h, w, h,
    x - width / 2, y - height / 2, width, height);
  return true;
}

// Every restaurant after the first diner has a row of its own furniture.
const setRows: Partial<Record<VenueId, number>> = {
  lagoon_luau: 0, moonbase_malt: 1, rusty_spur: 2, frostbite: 3, hollywood: 4,
};
const setPieces = {
  door: ['service', 7, 0], jukebox: ['props', 5, 1], podium: ['props', 4, 2],
  centerpiece: ['props', 15, 3], lamp: ['props', 2, 4],
} as const;
/** The set cells have a margin around the original outline for thatch, fins and hats. */
const SET_MARGIN = 1.125;
export function venuePiece(
  ctx: CanvasRenderingContext2D, venue: VenueId, piece: keyof typeof setPieces,
  x: number, y: number, width: number, height = width,
): boolean {
  const [sheet, cell, column] = setPieces[piece];
  const row = setRows[venue];
  if (row !== undefined && sprite(ctx, 'sets', row * 5 + column, x, y, width * SET_MARGIN, height * SET_MARGIN)) return true;
  return sprite(ctx, sheet, cell, x, y, width, height);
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

export function drawDizzyHead(ctx: CanvasRenderingContext2D, hat: HatId, frame: number, size: number, time: number, hair?: HairId) {
  if (hair) {
    // A hat that has not arrived yet falls back to the bare head, uncached under its own key.
    const worn = hat !== 'none' && artwork('wardrobe') ? hat : 'none';
    const dyed = dyedHead(worn + frame, hair, target => paintDizzyHead(target, worn, frame, 1));
    if (dyed) {
      const reach = size * HEAD_REACH;
      ctx.drawImage(dyed.image, -reach / 2, -reach / 2, reach, reach);
      drawHairStars(ctx, hair, dyed.stars, size, time);
      hatGlints(ctx, worn, frame, time);
      return true;
    }
  }
  const drawn = paintDizzyHead(ctx, hat, frame, size);
  if (hat !== 'none' && artwork('wardrobe')) hatGlints(ctx, hat, frame, time);
  return drawn;
}

function hatGlints(ctx: CanvasRenderingContext2D, hat: HatId, frame: number, time: number) {
  if (hat === 'golden_crown' && frame !== 3) glint(ctx, frame === 2 ? 8 : -8, -17, Math.max(0, Math.sin(time * 3.6)) ** 8 * 3.3);
  if (hat === 'astro_helmet' && frame !== 3) glint(ctx, -14, -12, 1.2 + Math.sin(time * 3));
}

function paintDizzyHead(ctx: CanvasRenderingContext2D, hat: HatId, frame: number, size: number) {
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
  const unit = size / HEAD_SIZE;
  const x = (frame === 3 && hat === 'coffee_beanie' ? 1.8 : 0) * unit;
  const y = ((frame < 2 ? -.25 : .65) - (helmet ? 1.4 : 0)) * unit;
  const fitted = frame === 2 && hasFrontFit(hat) && frontHat(hat, image, hatRows);
  if (fitted) ctx.drawImage(fitted, x - extent / 2, y - extent / 2, extent, extent);
  else ctx.drawImage(image, frame * tile, row * tile, tile, tile, x - extent / 2, y - extent / 2, extent, extent);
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
