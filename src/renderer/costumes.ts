import { createLayerCanvas, onLayerReset } from './canvasLayers';
import { tailorUniform } from './wardrobeArt';
import type { SeatColor, GownId, OutfitSlots } from '../types';
import { artwork, sprite } from './art';
import { dyeOutfit } from './outfitDye';
import { drawLuauOutfit } from './luauOutfit';

type Point = [number, number];
type Context = CanvasRenderingContext2D;

// Cut along the painted sleeve seam, in a 256-unit square. Each side has
// a quadratic seam from shoulder to armpit, a shoulder pivot, and the center
// of the cuff. The last four entries use the cropped crew frames in art.ts.
type Cut = readonly [
  topX: number, topY: number, controlX: number, controlY: number,
  pitX: number, pitY: number, pivotX: number, pivotY: number, cuffX: number, cuffY: number,
  exitX?: number, exitY?: number,
];
const cuts: readonly [Cut, Cut | null][] = [
  [[86,24,112,59,93,91,80,49,71,85], [176,24,203,54,191,86,192,47,206,78]],
  [[62,32,96,48,82,97,68,57,63,93], [189,22,207,60,191,98,192,52,205,85]],
  [[57,41,90,57,73,130,59,73,44,110], [189,40,206,71,199,126,211,74,221,103]],
  [[47,58,87,74,76,133,59,91,45,134], [198,52,214,80,208,147,215,86,222,131]],
  [[51,43,95,58,73,133,60,80,44,122], [198,41,209,86,199,135,214,79,221,113]],
  [[45,60,81,78,61,141,51,91,40,135], [204,49,214,94,207,148,216,87,225,127]],
  [[48,59,95,77,76,140,60,91,47,122], [199,55,210,99,205,140,217,88,220,116]],
  [[76,35,105,67,78,106,66,64,54,101], [174,33,199,79,188,111,197,63,206,97]],
  [[51,40,115,61,89,102,76,70,69,94], [174,35,207,57,193,103,193,62,203,86]],
  [[47,44,83,60,75,151,54,103,39,158], [205,41,211,87,207,156,220,99,225,145]],
  [[41,54,87,70,57,149,52,92,31,134], [209,48,226,90,225,142,229,86,239,119]],
  [[75,27,102,54,80,94,66,53,56,90], [168,28,191,55,181,97,184,55,193,84]],
  [[63,29,112,73,82,107,71,67,63,102], [176,26,211,65,200,111,199,65,212,97]],
  [[69,22,104,27,85,80,67,46,61,70], [175,23,199,35,190,84,194,46,205,65]],
  [[38,41,71,67,64,136,51,82,40,124], [206,39,220,86,209,139,215,84,224,119]],
  [[78,22,107,66,78,97,69,60,60,93], [170,25,194,57,184,100,188,60,198,87]],
  [[84,24,113,73,78,89,64,53,52,91,70,105], [170,23,215,59,184,94,190,51,203,91]],
  [[85,24,70,48,81,94,65,53,54,91], [171,24,196,54,180,94,190,53,205,91,187,110]],
  [[86,18,149,62,103,90,83,49,74,88,95,106], null],
  [[54,53,84,78,58,129,50,94,27,147,36,170], [201,53,185,85,202,131,207,94,229,147,218,170]],
];

interface Sleeve {
  image: HTMLCanvasElement;
  pivot: Point;
  cuff: Point;
}
export interface Costume {
  image: HTMLCanvasElement;
  seated?: HTMLCanvasElement;
  width: number;
  height: number;
  top: number;
  left?: Sleeve;
  right?: Sleeve;
}

const cache = new Map<string, Costume>();
onLayerReset(() => cache.clear());
const resolution = 192;

function cutSleeve(body: Context, size: Costume, cut: Cut, side: number): Sleeve | undefined {
  const [sx, sy, mx, my, ex, ey, px, py, cx, cy] = cut;
  const edge = side < 0 ? 0 : 256;
  const exitX = cut[10] ?? ex + side * 9;
  const exitY = cut[11] ?? Math.max(ey + 12, cy + 27);
  const image = createLayerCanvas();
  image.width = image.height = resolution;
  const layer = image.getContext('2d');
  if (!layer) return;
  layer.drawImage(size.image, 0, 0);
  // The mask terminates in the gap between the sleeve and the hip.
  for (const paint of [layer, body]) {
    paint.save();
    try {
      paint.scale(resolution / 256, resolution / 256);
      paint.beginPath();
      paint.moveTo(sx, -1);
      paint.lineTo(sx, sy);
      paint.quadraticCurveTo(mx, my, ex, ey);
      paint.lineTo(exitX, exitY);
      paint.lineTo(edge, exitY + 6);
      paint.lineTo(edge, -1);
      paint.closePath();
      paint.globalCompositeOperation = paint === body ? 'destination-out' : 'destination-in';
      paint.fill();
      paint.globalCompositeOperation = 'source-atop';
      paint.strokeStyle = '#321320';
      paint.lineWidth = 5;
      paint.stroke();
    } finally { paint.restore(); }
  }
  // A shaded fold behind the seam keeps the torso closed when the
  // shoulder lifts. Sample it after dyeing so it matches that garment.
  body.save();
  try {
    const x = Math.round((ex - side * 15) * resolution / 256);
    const y = Math.round((sy + ey) * .5 * resolution / 256);
    const [r, g, b, alpha] = body.getImageData(x, y, 1, 1).data;
    body.scale(resolution / 256, resolution / 256);
    body.globalCompositeOperation = 'destination-over';
    body.beginPath();
    body.moveTo(sx, sy + 3);
    body.quadraticCurveTo(px + side * 13, py, ex, ey - 3);
    body.lineTo(ex - side * 15, ey - 12);
    body.lineTo(sx - side * 9, sy + 12);
    body.closePath();
    body.lineWidth = 4.5;
    body.lineJoin = 'round';
    body.strokeStyle = '#321320';
    body.stroke();
    body.fillStyle = alpha < 125 ? '#451635' : 'rgb(' + Math.round(r * .71) + ',' + Math.round(g * .71) + ',' + Math.round(b * .71) + ')';
    body.fill();
  } finally { body.restore(); }
  const point = (x: number, y: number): Point =>
    [(x / 256 - .5) * size.width, size.top + y / 256 * size.height];
  return { image, pivot: point(px, py), cuff: point(cx, cy) };
}

// Each dyed costume and its two sleeves are separated just once. No pixel
// reads, clipping or masking are needed to articulate them during playback.
export function costume(cell: number, color: SeatColor, skirt: boolean, crew = -1,
  uniform?: OutfitSlots['uniform'] | GownId, luauSkin?: string): Costume | undefined {
  const sheet = crew < 0 ? 'outfits' : 'crew';
  const index = crew < 0 ? cell : 16 + crew;
  const key = index + (crew >= 0 ? 'crew' : color) + (uniform ?? '') + (luauSkin ?? '');
  const cached = cache.get(key);
  if (cached) return cached;
  if (typeof document === 'undefined' || !artwork(sheet)) return;
  const image = createLayerCanvas();
  image.width = image.height = resolution;
  const paint = image.getContext('2d', { willReadFrequently: true });
  if (!paint) return;
  if ('imageSmoothingQuality' in paint) paint.imageSmoothingQuality = 'high';
  const hula = luauSkin && typeof Path2D !== 'undefined';
  if (hula) drawLuauOutfit(paint, color, luauSkin);
  else sprite(paint, sheet, crew < 0 ? cell : crew, resolution / 2, resolution / 2, resolution);
  if (uniform && cell === 15) tailorUniform(paint, uniform);
  if (!hula && crew < 0 && color !== 'red' && cell !== 15) {
    const pixels = paint.getImageData(0, 0, resolution, resolution);
    dyeOutfit(pixels.data, color, cell);
    paint.putImageData(pixels, 0, 0);
  }
  const size: Costume = {
    image,
    width: crew === 3 ? 54 : crew >= 0 ? 40 : cell === 10 ? 59 : skirt ? 43 : 39,
    height: crew === 3 ? 40 : crew >= 0 ? 44 : skirt ? 45 : cell === 10 ? 38 : 36,
    top: crew === 3 ? 3.5 : crew >= 0 ? -64.5 : -65,
  };
  const [left, right] = cuts[index];
  size.left = cutSleeve(paint, size, left, -1);
  if (right) size.right = cutSleeve(paint, size, right, 1);
  cache.set(key, size);
  return size;
}

// Keep the bodice and belt fixed. Below them the cloth goes forward over
// the thighs, then falls back over the knees. Bake the projection once so
// both benches use the same mirrored hem, print and ink at every frame.
function seatedSkirt(source: HTMLCanvasElement) {
  const lap = createLayerCanvas();
  lap.width = resolution * 1.5;
  lap.height = resolution;
  const paint = lap.getContext('2d');
  if (!paint) return source;
  const waist = Math.round(resolution * .54);
  const depth = Math.round((resolution - waist) * .8);
  const step = (resolution - waist) / depth;
  paint.drawImage(source, 0, 0, resolution, waist, 0, 0, resolution, waist);
  for (let y = 0; y < depth; y++) {
    const t = (y + .5) / depth;
    const spread = Math.sin(Math.PI * t);
    const reach = 1 - (1 - Math.min(1, t * 1.8)) ** 3;
    const right = reach * .12 + spread * .17;
    const left = t * .19 - spread * .095;
    paint.drawImage(source, 0, waist + y * step, resolution, step,
      resolution * left, waist + y, resolution * (1 + right - left), 1);
  }
  // A glint across the lap and a shadow under the fold give the knee
  // a rounded edge even on a phone.
  const fold = paint.createLinearGradient(0, waist, 0, waist + depth);
  fold.addColorStop(0, '#fff0bc00');
  fold.addColorStop(.38, '#fff0bc30');
  fold.addColorStop(.57, '#49112a00');
  fold.addColorStop(.68, '#49112a3a');
  fold.addColorStop(1, '#49112a14');
  paint.globalCompositeOperation = 'source-atop';
  paint.fillStyle = fold;
  paint.fillRect(0, waist, lap.width, depth);
  return lap;
}

export function drawTorso(ctx: Context, suit: Costume, sittingInSkirt = false) {
  const image = sittingInSkirt ? suit.seated ??= seatedSkirt(suit.image) : suit.image;
  ctx.drawImage(image, -suit.width / 2, suit.top, suit.width * image.width / resolution, suit.height);
}

export function shoulderJoint(pivot: Point, cuff: Point, elbow: Point, lift: number) {
  const dx = cuff[0] - pivot[0], dy = cuff[1] - pivot[1];
  const ex = elbow[0] - pivot[0], ey = elbow[1] - pivot[1];
  const angle = Math.atan2(dx * ey - dy * ex, dx * ex + dy * ey);
  const turn = Math.max(-1.12, Math.min(1.12, angle * .9));
  const x = pivot[0] - Math.sin(turn) * .76;
  const y = pivot[1] - lift - Math.abs(turn) * .6;
  const opening: Point = [x + dx * Math.cos(turn) - dy * Math.sin(turn),
    y + dx * Math.sin(turn) + dy * Math.cos(turn)];
  return { x, y, turn, cuff: opening, covered: Math.hypot(dx, dy) };
}

export function rollSleeve(ctx: Context, suit: Costume, side: number, elbow: Point, lift: number, behind = false) {
  const sleeve = side < 0 ? suit.left : suit.right;
  // The far shoulder is hidden behind the three-quarter dress, but its
  // upper arm still starts inside the garment.
  if (!sleeve) return shoulderJoint([9, -56], [11, -49], elbow, lift);
  const { pivot, cuff } = sleeve;
  const joint = shoulderJoint(pivot, cuff, elbow, lift);
  if (behind) {
    // The far arm passes behind the rib cage on the back swing.
    const tuck = Math.max(0, Math.min(1, (pivot[0] - elbow[0]) / 9));
    joint.x -= tuck * 6;
    joint.cuff[0] -= tuck * 6;
  }
  ctx.save();
  try {
    ctx.translate(joint.x, joint.y);
    ctx.rotate(joint.turn);
    ctx.drawImage(sleeve.image, -pivot[0] - suit.width / 2, suit.top - pivot[1], suit.width, suit.height);
  } finally { ctx.restore(); }
  return joint;
}
