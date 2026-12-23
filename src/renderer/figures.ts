import { createLayerCanvas, onLayerReset } from './canvasLayers';
import { companionCount } from '../data/guestLayout';
import type { DiningPose } from './dining';
import type { DizzyMotion } from './dizzyMotion';
import type { OutfitSlots } from '../types';
import { type DizzyReaction, dizzyExpression, drawDizzyExpression } from './dizzyFace';
import { drawCape, tailorShoes, shoeTrim } from './wardrobeArt';
import { drawSkirt } from './gownArt';
import { drawWings } from './styleArt';
import { slipDuration } from '../engine/guestWalk';
import { dizzyRestArm, fitArm, mopStroke } from './armPose';
import { costume, drawTorso, rollSleeve, type Costume } from './costumes';
import { dizzyJaw, HEAD_SIZE, slipLeg, stridePhase } from './figureLayout';
import type { CustomerArchetypeId, CustomerParty, SeatColor, WaitressState } from '../types';
import { artwork, drawDizzyHead, glint, guestPortrait, portraits, sprite } from './art';
import { drawCoffeeMug, drawFoodArt, drawInkedRoundedRect, drawShadowEllipse, traceEllipsePath } from './palette';

type Context = CanvasRenderingContext2D;
type Point = [number, number];
const ink = '#321320';
const cache = new Map<string, HTMLCanvasElement>();
onLayerReset(() => cache.clear());

function oval(ctx: Context, x: number, y: number, w: number, h: number, fill: string, stroke = 0) {
  traceEllipsePath(ctx, x, y, w, h);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.lineWidth = stroke;
    ctx.strokeStyle = ink;
    ctx.stroke();
  }
}

// Narrow reflective metal on the spoon and the tiered serving tray.
function metalRod(ctx: Context, a: Point, b: Point, c: Point, width: number, fill: string, shade: string) {
  ctx.beginPath();
  ctx.moveTo(...a);
  ctx.lineTo((a[0] + b[0] * 2) / 3, (a[1] + b[1] * 2) / 3);
  ctx.quadraticCurveTo(...b, (b[0] * 2 + c[0]) / 3, (b[1] * 2 + c[1]) / 3);
  ctx.lineTo(...c);
  ctx.strokeStyle = ink;
  ctx.lineWidth = width + 3.5;
  ctx.stroke();
  ctx.strokeStyle = shade;
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(a[0] - 1, a[1]);
  ctx.lineTo((a[0] + b[0] * 2) / 3 - 1, (a[1] + b[1] * 2) / 3);
  ctx.quadraticCurveTo(b[0] - 1, b[1] - .6, (b[0] * 2 + c[0]) / 3 - 1, (b[1] * 2 + c[1]) / 3);
  ctx.lineTo(c[0] - .8, c[1] - .6);
  ctx.lineWidth = width * .66;
  ctx.strokeStyle = fill;
  ctx.stroke();
}

function shoe(ctx: Context, x: number, y: number, tilt: number, tier: number, dress: boolean, turn: boolean,
  view: 'front' | 'back' | 'profile' | 'turned' = 'profile', style?: OutfitSlots['shoes'], seatedShin?: number) {
  ctx.save();
  try {
    ctx.translate(x, y);
    if (turn) ctx.scale(-1, 1);
    // A seated sock follows the shin right down to the ankle. Rotate
    // the shoe separately around that joint, above the heel of the sprite.
    if (dress && seatedShin !== undefined) {
      ctx.save();
      try {
        ctx.rotate(-seatedShin);
        drawInkedRoundedRect(ctx, -3.5, -5.8, 7, 7, 1.6, {
          fill: '#fff5da', shadow: '#c6938e', lineWidth: 1.1,
        });
      } finally { ctx.restore(); }
    }
    ctx.rotate(tilt);
    if (seatedShin !== undefined) ctx.translate(0, 3);
    const skate = tier === 3;
    const sneaker = tier >= 0;
    const profile = view === 'profile';
    const row = sneaker ? 4 : dress ? 8 : 12;
    const turned = view === 'turned';
    const frame = skate ? 7 : row + (profile ? 2 : turned ? 3 : view === 'back' ? 1 : 0);
    const width = skate ? 15.6 : profile ? 15 : turned ? 14.4 : dress ? 10.2 : 11.2;
    const height = skate ? 12.4 : profile && !sneaker ? 8 : 9.5;
    const toe = profile || skate ? 2.4 : turned ? 2 : 0;
    if (sneaker || dress) {
      if (seatedShin === undefined) drawInkedRoundedRect(ctx, -3.5, -8.8, 7, 5, 1.8, {
        fill: '#fff5da', shadow: '#c6938e', lineWidth: 1.1,
      });
      // The strap is cut out on the Mary Janes. Keep the stocking behind
      // the opening even when the foot rocks onto the toe.
      if (dress && !sneaker) {
        if (seatedShin !== undefined) oval(ctx, 1.6, -1.1, 3.6, 2, '#fff3da');
        else oval(ctx, toe, -1.65, profile ? 4.3 : 3.1, 2.7, '#fff3da');
      }
    }
    const shoes = inkedParts(undefined, style);
    if (shoes) {
      const n = shoes.height;
      ctx.drawImage(shoes, (frame - 4) * n, 0, n, n, toe - width * .6, 3.6 - height * 1.1, width * 1.2, height * 1.2);
    } else {
      oval(ctx, toe, -1, width / 2, height * .4, sneaker ? '#e82d39' : '#692437', 1.4);
    }
    if (style) shoeTrim(ctx, style, toe);
    if (tier === 1 || tier === 2) {
      oval(ctx, -1, -6.9, 3, .92, tier === 1 ? '#41cde5' : '#ffbe24');
      if (tier === 2) glint(ctx, 2.5, -3, 2.35);
    }
  } finally { ctx.restore(); }
}

interface Pose {
  cell: number;
  color: SeatColor;
  skin: string;
  shadow: string;
  phase: number;
  moving: boolean;
  side: boolean;
  bob: number;
  lean: number;
  fall?: number;
  time: number;
  dizzy?: WaitressState;
  party?: CustomerParty;
  hula?: boolean;
  seated?: boolean;
  back?: boolean;
  stance?: number;
  trays?: Point[];
  menuGrips?: Point[];
  meal?: DiningPose;
  supportGrip?: Grip;
  nearGrip?: Grip;
  leftElbow?: Point;
  rightElbow?: Point;
  mop?: ReturnType<typeof mopStroke>;
}
const dresses = new Set([0, 1, 7, 8, 11, 12, 13, 15]);

// Contact, compression, toe-off, passing and heel recovery. X and Y
// track the ankle. Negative angles roll onto the heel, positive onto the toe.
const strideKeys = [
  [0,     12, -4, -.14],
  [.16,   0, -3,  0],
  [.34, -13, -5,  .25],
  [.47, -16,-10,  .78],
  [.60, -10,-15,  .93],
  [.75,   0,-12,  .48],
  [.90,  10, -7, -.08],
  [1,    12, -4, -.14],
] as const;

function gaitAt(t: number) {
  let i = 1;
  while (i < strideKeys.length - 1 && t > strideKeys[i][0]) i++;
  const a = strideKeys[i - 1], b = strideKeys[i];
  const u = (t - a[0]) / (b[0] - a[0]);
  // Keep the grounded phase nearly linear, then round the arc of the heel.
  const w = i <= 2 ? u : u * u * (3 - 2 * u);
  return { x: a[1] + (b[1] - a[1]) * w, y: a[2] + (b[2] - a[2]) * w,
    angle: a[3] + (b[3] - a[3]) * w };
}

function stride(ctx: Context, pose: Pose, side: number) {
  const { moving, phase, dizzy, cell } = pose;
  const skirt = dresses.has(cell);
  const skate = dizzy?.shoeTier === 3;
  const vault = dizzy?.isVaulting;
  const profile = moving && pose.side;
  const t = (phase / (Math.PI * 2) + (side < 0 ? .5 : 0)) % 1;
  const spread = cell === 10 ? 10.3 : pose.stance === 1 ? 6.6 : 7.4;
  const impatient = pose.party?.moodTier === 'annoyed' || pose.party?.moodTier === 'critical';
  const tap = impatient && !moving && side > 0 ? Math.max(0, Math.sin(pose.time * 15)) : 0;
  let x = side * spread;
  let y = -3 - side * 1.1 - 1.6 * tap;
  let angle = -.32 * tap;
  if (vault) {
    x = side > 0 ? 8 : -16;
    y = side > 0 ? -15 : -9;
    angle = side > 0 ? .18 : .83;
  } else if (skate && moving) {
    const push = Math.cos(phase) * side;
    x = profile ? 12 * push : side * (8 + 4 * push);
    y = -5 - Math.max(0, -push) * 2.5;
    angle = push * -.09;
  } else if (moving) {
    const step = gaitAt(t);
    if (profile) {
      x = step.x;
      y = step.y;
      angle = step.angle;
    } else {
      // Foreshortening when moving toward or away from the camera.
      x = side * (6.3 + 1.25 * Math.sin(t * Math.PI * 2));
      y = (step.y + 3) * .7 - 3.25 + (pose.back ? -1 : 1) * step.x * .11;
      angle = (step.angle - .15) * .15;
    }
  }
  const hip: Point = [side * (cell === 10 ? profile ? 4.5 : 8 : profile ? 3 : 6), -31 + pose.bob];
  if (pose.fall) {
    const skid = slipLeg(side, pose.fall, x, y);
    leg(ctx, pose, hip, skid.knee, skid.ankle, false);
    const view = pose.fall > .15 || (side > 0 && dizzy) ? 'profile' : side > 0 ? 'turned' : 'front';
    shoe(ctx, skid.x, skid.y, skid.shoeAngle, dizzy?.shoeTier ?? -1, skirt, skid.mirror, view, dizzy?.outfit?.shoes);
    return;
  }
  const ankle: Point = [x + 3 * Math.sin(angle), y - 4 * Math.cos(angle)];
  const dx = ankle[0] - hip[0], dy = ankle[1] - hip[1];
  const d = Math.max(1, Math.hypot(dx, dy));
  // Two-segment knee solve with a forward bend in profile. For a
  // front-facing pose the knee rises toward the viewer, not sideways.
  const bend = profile ? Math.sqrt(Math.max(.5, 13.7 ** 2 - d * d / 4)) : .35 * side;
  const knee: Point = [hip[0] + dx / 2 + dy * bend / d, hip[1] + dy / 2 - dx * bend / d];
  const far = profile && side < 0;
  leg(ctx, pose, hip, knee, ankle, far);
  shoe(ctx, x, y, angle, dizzy?.shoeTier ?? -1, skirt, side < 0 && !profile,
    profile ? 'profile' : pose.back ? 'back' : !moving && side > 0 ? dizzy ? 'profile' : 'turned' : 'front', dizzy?.outfit?.shoes);
}

type Gesture = keyof typeof gestures;

// The wrist is the pivot of each hand. A small per-tone atlas preserves
// the painted highlights and dark linework, including on waving fingers.
const gestures = {
  relaxed: 0, hold: 1, wave: 2, balance: 3, swing: 4, knuckles: 5, backWave: 6, menu: 7,
};
const handFrames = [
  [-2.57,-2.98,6.58,9.6], [-2.8,-4,9,7.8], [-4.8,-11,11.2,13.5], [-2.7,-4.4,13,6.9],
  [-2.32,-3.25,9.85,7.9], [-2.54,-4.36,9.1,7.82], [-5.7,-11.1,11.2,13.6], [-2.48,-4.88,8.65,6.8],
] as const;
export function inkedParts(skin?: string, style?: OutfitSlots['shoes']) {
  if (typeof document === 'undefined' || !artwork('details') || (skin && !artwork('gestures'))) return;
  const key = skin ? 'hands' + skin : 'shoes' + (style ?? '');
  const ready = cache.get(key);
  if (ready) return ready;
  const source = document.createElement('canvas');
  const sheet = createLayerCanvas();
  const n = 48;
  const count = skin ? 8 : 12;
  source.width = sheet.width = n * count;
  source.height = sheet.height = n;
  const paint = source.getContext('2d', { willReadFrequently: true });
  const under = sheet.getContext('2d');
  if (!paint || !under) return;
  if ('imageSmoothingQuality' in paint) paint.imageSmoothingQuality = 'high';
  for (let i = 0; i < count; i++) {
    const reverse = skin && i >= 4;
    sprite(paint, reverse ? 'gestures' : 'details', reverse ? i - 4 : skin ? i : i + 4,
      n * (i + .5), n / 2, n - 8);
  }
  if (skin) {
    const pixels = paint.getImageData(0, 0, source.width, n);
    const values = [1, 3, 5].map(start => parseInt(skin.slice(start, start + 2), 16));
    const data = pixels.data;
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3] || data[i] < 105) continue;
      // Map the flat midtone on each source sheet to the exact arm
      // colour. Keep the painted finger shadows and highlights.
      // The grip sheet has almost-opaque interiors (alpha 253). Prevent
      // the expanded ink beneath them from tinting skin at the seam.
      if (data[i + 3] >= 250) data[i + 3] = 255;
      const midtone = i / 4 % source.width < n * 4 ? 184 : 172;
      const tone = data[i + 1] - midtone;
      const light = Math.abs(tone) <= 2 ? 1 : data[i + 1] / midtone;
      for (let k = 0; k < 3; k++) {
        data[i+k] = values[k] * Math.min(1, light) + (255 - values[k]) * Math.max(0, light - 1) * 1.9;
      }
    }
    paint.putImageData(pixels, 0, 0);
  }
  if (style && !skin) tailorShoes(paint, style, n);
  // Expand the silhouette once at atlas resolution, so the tiny fingertips
  // and soles keep the same ink weight as the rest of the animation.
  for (let a = 0; a < 8; a++) {
    const r = skin ? 2.8 : 1.9;
    under.drawImage(source, Math.cos(a * Math.PI / 4) * r, Math.sin(a * Math.PI / 4) * r);
  }
  under.globalCompositeOperation = 'source-in';
  under.fillStyle = ink;
  under.fillRect(0, 0, source.width, n);
  under.globalCompositeOperation = 'source-over';
  under.drawImage(source, 0, 0);
  cache.set(key, sheet);
  return sheet;
}

// The interior join uses the very same radius as the end of the
// forearm. The outer ink can never thicken the seam across the grip.
const wristRatio = .71;
function armRadius(pose: Pose) { return builds[pose.cell][0] * .91; }

function hand(ctx: Context, x: number, y: number, pose: Pose, gesture: Gesture, side: number, angle = 0) {
  // Menu hands face inward from opposite edges of the page.
  const facing = gesture === 'menu' ? -side : side;
  const sheet = inkedParts(pose.skin);
  if (!sheet) {
    oval(ctx, x, y, 3.2, 3.6, pose.skin, 1);
    return;
  }
  ctx.save();
  try {
    ctx.translate(x, y);
    const size = Math.min(1.45, builds[pose.cell][0] / 2.1);
    const n = sheet.height;
    ctx.rotate(angle);
    // Hands drawn lengthwise point to the right. Flip about the axis
    // of the forearm so the thumb stays on its anatomical side.
    if (gesture === 'swing' || gesture === 'knuckles') ctx.scale(size, -side * size);
    else ctx.scale(size * facing, size);
    const index = gestures[gesture];
    const [left, top, width, height] = handFrames[index];
    // The closed grip includes a square-ended wrist. Stop at the pivot:
    // the arm already supplies that contour, even at maximum flexion.
    const trim = gesture === 'knuckles' ? -left : 0;
    const crop = n * trim / width;
    ctx.drawImage(sheet, index * n + crop, 0, n - crop, n, left + trim, top, width - trim, height);
  } finally { ctx.restore(); }

  // Join the painted wrist to the forearm along its actual centreline.
  // A grip can pivot independently of the arm as the shaft swings.
  const elbow = side < 0 ? pose.leftElbow : pose.rightElbow;
  if (elbow) {
    const dx = elbow[0] - x, dy = elbow[1] - y;
    const back = Math.min(1, 3.2 / Math.max(.01, Math.hypot(dx, dy)));
    const direction = gesture === 'relaxed' ? angle + Math.PI / 2
      : gesture === 'wave' || gesture === 'backWave' ? angle - Math.PI / 2
      : (gesture === 'balance' || gesture === 'menu') && facing < 0 ? angle + Math.PI : angle;
    const radius = armRadius(pose) * wristRatio;
    ctx.save();
    try {
      ctx.beginPath();
      ctx.moveTo(x + dx * back, y + dy * back);
      ctx.lineTo(x, y);
      ctx.lineTo(x + Math.cos(direction) * radius * .45, y + Math.sin(direction) * radius * .45);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 2 * radius;
      ctx.strokeStyle = pose.skin;
      ctx.stroke();
    } finally { ctx.restore(); }
  }
}

// A tapered, curved outline has the same winding as the round joint at
// either end. No holes appear as the two segments cross during a bend.
function taperedSegment(ctx: Context, a: Point, b: Point, ra: number, rb: number) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = Math.max(.01, Math.hypot(dx, dy));
  const x = dy / len, y = -dx / len;
  const mx = a[0] + dx * .38, my = a[1] + dy * .38;
  const bulge = (ra + rb) * .58;
  ctx.moveTo(a[0] + x * ra, a[1] + y * ra);
  ctx.quadraticCurveTo(mx + x * bulge, my + y * bulge, b[0] + x * rb, b[1] + y * rb);
  ctx.lineTo(b[0] - x * rb, b[1] - y * rb);
  ctx.quadraticCurveTo(mx - x * bulge, my - y * bulge, a[0] - x * ra, a[1] - y * ra);
  ctx.closePath();
  ctx.moveTo(a[0] + ra, a[1]);
  ctx.arc(a[0], a[1], ra, 0, 2 * Math.PI);
  ctx.closePath();
  ctx.moveTo(b[0] + rb, b[1]);
  ctx.arc(b[0], b[1], rb, 0, 2 * Math.PI);
  ctx.closePath();
}

// Each cut of clothing sets four radii in costume space. The sleeve
// opening, thigh, knee and ankle retain their proportions in every pose.
// Order follows the costume atlas, ending with the server uniform.
const builds = [
  [2.52,3.45,2.85,2.10], [2.38,3.25,2.70,2.05], [2.70,4.85,4.05,3.55], [2.38,4.10,3.45,3.04],
  [2.55,4.45,3.90,3.35], [2.75,4.95,4.10,3.65], [2.60,4.60,3.90,3.35], [2.32,3.23,2.65,2.02],
  [2.48,3.35,2.75,2.15], [2.72,4.92,4.10,3.54], [3.24,6.55,5.2,4.33], [2.30,3.12,2.52,1.94],
  [2.72,3.67,3.03,2.34], [2.42,3.25,2.70,2.04], [2.65,4.65,3.97,3.45], [2.36,3.30,2.67,2.02],
] as const;

function leg(ctx: Context, pose: Pose, hip: Point, knee: Point, ankle: Point, far: boolean) {
  const [, thigh, joint, heel] = builds[pose.cell];
  const skirt = dresses.has(pose.cell);
  const contour = (edge: number) => {
    ctx.beginPath();
    taperedSegment(ctx, hip, knee, thigh + edge, joint + edge);
    taperedSegment(ctx, knee, ankle, joint + edge, heel + edge);
    ctx.fill();
  };
  ctx.fillStyle = ink;
  contour(1.22);
  ctx.fillStyle = skirt ? pose.skin : '#403550';
  contour(0);
  if (far) {
    ctx.fillStyle = '#4b122947';
    ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(hip[0] + 1, hip[1]);
  ctx.lineTo(knee[0] + .95, knee[1] + .55);
  ctx.lineTo(ankle[0] + .75, ankle[1]);
  ctx.lineWidth = skirt ? 1.65 : 2.3;
  ctx.strokeStyle = skirt ? '#a1312038' : '#1e112770';
  ctx.stroke();
  if (skirt && !far) oval(ctx, knee[0] - .75, knee[1] - .8, 1.12, .72, '#fff6cc99');
}

function drawArm(ctx: Context, cuff: Point, elbow: Point, wrist: Point, pose: Pose) {
  const radius = armRadius(pose);
  const contour = (stroke: number) => {
    ctx.beginPath();
    taperedSegment(ctx, cuff, elbow, radius + stroke, radius * .91 + stroke);
    taperedSegment(ctx, elbow, wrist, radius * .91 + stroke, radius * wristRatio + stroke);
    ctx.fill();
  };
  ctx.fillStyle = ink;
  contour(1.12);
  ctx.fillStyle = pose.skin;
  contour(0);
  // Narrow warm reflected light. Shade with translucency for every skin tone.
  ctx.beginPath();
  ctx.moveTo(cuff[0] + .62, cuff[1] + .66);
  ctx.lineTo(elbow[0] + .85, elbow[1] + .86);
  ctx.lineTo(wrist[0] + .6, wrist[1] + .62);
  ctx.strokeStyle = '#a62d252e';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  oval(ctx, elbow[0] - .7, elbow[1] - .6, 1.18, .8, '#ffebbf70');
}

// Keep the chef's wrists and tools on the same pivots throughout the chop.
export function chefChop(time: number) { return 11 + Math.sin(time * 21) * 5.5; }

export function chefArm(ctx: Context, suit: Costume, side: number, height: number, raised = false) {
  const guide: Point = [side * (raised ? 27.5 : 24), raised ? 23 + (height - 11) * .5 : 32];
  const shoulder = rollSleeve(ctx, suit, side, guide, raised ? (21 - height) * .16 : 0);
  const start = shoulder.cuff;
  const { elbow, wrist: end } = fitArm(shoulder, guide, [side * (raised ? 24 : 16), height], 14.5, 12.5);
  for (const edge of [1.1, 0]) {
    ctx.fillStyle = edge ? ink : '#ffad71';
    ctx.beginPath();
    taperedSegment(ctx, start, elbow, 3.1 + edge, 3 + edge);
    taperedSegment(ctx, elbow, end, 3 + edge, 2.16 + edge);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(start[0], start[1]);
  ctx.lineTo(elbow[0] + side * 1.6, elbow[1]);
  ctx.lineTo(end[0] + side, end[1]);
  ctx.lineWidth = 1.9;
  ctx.strokeStyle = '#d157365e';
  ctx.stroke();
  chefGrip(ctx, end[0], end[1], raised);
}

export function chefGrip(ctx: Context, x: number, y: number, raised = true) {
  const hands = inkedParts('#ffad71');
  if (!hands) return oval(ctx, x, y, 4.5, 4.2, '#ffad71', 1.4);
  const n = hands.height;
  ctx.save();
  try {
    ctx.translate(x, y);
    ctx.scale(x < 0 ? 1 : -1, 1);
    ctx.rotate(raised ? -1.29 : -.23);
    const frame = raised ? gestures.knuckles : gestures.swing;
    ctx.drawImage(hands, frame * n, 0, n, n, -4.5, raised ? -5.85 : -4.3, 11.6, 10.4);
    oval(ctx, -2.5, .1, 2.5, 1.96, '#ffad71');
  } finally { ctx.restore(); }
}

interface Grip {
  wrist: Point;
  angle: number;
  cuff: Point;
  elbow: Point;
}

function fingertips(grip: Grip): Point {
  return [grip.wrist[0] + Math.cos(grip.angle) * 3, grip.wrist[1] + Math.sin(grip.angle) * 3];
}

// Draw the food in the same coordinates as the fingers. When lifting a
// sandwich, the second hand meets it at chest height before both elbows bend.
function dine(ctx: Context, pose: Pose, meal: DiningPose, near: Grip, support?: Grip) {
  const { lift, reachX, reachY, take, style, gather } = meal;
  const [hx, hy] = fingertips(near);
  drawArm(ctx, near.cuff, near.elbow, near.wrist, pose);
  if (style === 'both' && support) {
    const [lx, ly] = fingertips(support);
    // The bun leaves a stationary plate. Reduce the portion at mouth
    // contact and lower the remainder back onto the same plate.
    const centerX = (lx + hx) / 2;
    const centerY = (ly + hy) / 2 - 3.8 - lift * (1 - meal.portion) * 5;
    const fromX = reachX + (meal.fries ? 1.5 : 0);
    const x = fromX + (centerX - fromX) * gather;
    const y = reachY - 3 + (centerY - reachY + 3) * gather;
    const shrink = meal.portion + gather * (.92 - meal.portion) * .78;
    if (meal.stage < 3 || lift > 0) {
      ctx.save();
      try {
        ctx.translate(x, y);
        ctx.rotate(-pose.lean * (1 - gather) - .08 * lift);
        drawFoodArt(ctx, meal.food, 0, 0, meal.size * 35 * shrink * (meal.stage === 3 ? lift : 1));
      } finally { ctx.restore(); }
    }

    // Only the far fingertips wrap around the edge of the roll.
    if (gather > .64 && meal.stage < 3) {
      ctx.save();
      try {
        ctx.globalAlpha *= Math.min(1, (gather - .64) / .28);
        hand(ctx, ...support.wrist, pose, 'knuckles', 1, support.angle);
      } finally { ctx.restore(); }
    }
  } else if (style === 'cup') {
    const x = reachX + (hx + 5 - reachX) * gather;
    const y = reachY + (hy - 5 - reachY) * gather;
    ctx.save();
    try {
      ctx.translate(x, y);
      ctx.rotate(-.25 * lift);
      ctx.scale(-1, 1);
      drawCoffeeMug(ctx, 0, 0, .6, { empty: meal.stage === 3 && lift < .05 });
    } finally { ctx.restore(); }
  } else if (style === 'fry' || style === 'pinch' || style === 'skewer') {
    if (take > 0) {
      const x = hx + (8 - hx) * lift + 12 * (1 - lift);
      const y = hy + (-67 - hy) * lift - 2 * (1 - lift);
      const endX = hx + (x - hx) * take;
      const endY = hy + (y - hy) * take;
      if (style !== 'pinch') {
        ctx.beginPath();
        ctx.moveTo(hx, hy);
        ctx.lineTo(endX, endY);
        ctx.strokeStyle = ink;
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.strokeStyle = style === 'fry' ? '#ffce3a' : '#ffc989';
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }
      if (style === 'skewer') oval(ctx, endX, endY, 3.7, 2.6, '#ff8550', 1);
      if (style === 'pinch') {
        const x = (hx + endX) / 2, y = (hy + endY) / 2;
        if (meal.food === 'saturn_rings') {
          traceEllipsePath(ctx, x, y, 4 * take, 4 * take);
          ctx.strokeStyle = ink;
          ctx.lineWidth = 4;
          ctx.stroke();
          ctx.strokeStyle = '#ffad27';
          ctx.lineWidth = 2.4;
          ctx.stroke();
        } else drawFoodArt(ctx, meal.food, x, y, 13 * take);
      }
    }
  } else {
    // Pivot the utensil from the near edge of the plate into the smile.
    const dx = reachX - hx - 4;
    const dy = reachY - hy - 3;
    const reach = Math.min(1, 16 / Math.max(1, Math.hypot(dx, dy)));
    const x = hx + dx * reach * (1 - lift) + (7.6 - hx) * lift;
    const y = hy + dy * reach * (1 - lift) - 1.8 * Math.sin(lift * Math.PI) + (-66.7 - hy) * lift;
    ctx.beginPath();
    ctx.moveTo(hx + (hx - x) * .22, hy + (hy - y) * .22);
    ctx.lineTo(x, y);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3.3;
    ctx.stroke();
    ctx.strokeStyle = '#e6faff';
    ctx.lineWidth = 1.55;
    ctx.stroke();
    if (style === 'spoon') oval(ctx, x, y, 3, 1.9, '#bfdce3', 1.15);
    else {
      const theta = Math.atan2(y - hy, x - hx);
      ctx.save();
      try {
        ctx.translate(x, y);
        ctx.rotate(theta);
        ctx.beginPath();
        for (const tine of [-1.7, 0, 1.7]) {
          ctx.moveTo(-4, 0);
          ctx.lineTo(-2, tine);
          ctx.lineTo(1, tine);
        }
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.strokeStyle = '#e7fbff';
        ctx.lineWidth = .95;
        ctx.stroke();
      } finally { ctx.restore(); }
    }
    if (take > 0) oval(ctx, x, y - take * 1.5, 3.3 * take, 2.45 * take, meal.morsel, 1);
  }
  hand(ctx, ...near.wrist, pose, 'knuckles', -1, near.angle);
}

function arm(ctx: Context, pose: Pose, suit: Costume, side: number, behind = false) {
  const cuff = (side < 0 ? suit.left : suit.right)?.cuff ?? [11, -49];
  const { moving, phase, seated, party, dizzy, time } = pose;
  const swing = moving ? -Math.cos(phase) * side : 0;
  const hello = !seated && !moving && side === -1 && pose.stance === 2 && party?.moodTier === 'happy' &&
    (time + phase * .04) % 6 < 1.15 && (party?.size ?? 1) <= 2;
  const wave = (seated && party?.state === 'READY_TO_ORDER' && side < 0 &&
    ((time + phase) % 3.2 < 1.9 || party.size === 1)) || hello;
  const bite = side < 0 || pose.meal?.style === 'both' ? pose.meal : undefined;
  const reads = seated && party?.state === 'READING_MENU';
  const present = dizzy?.escortId && dizzy.animState === 'serve' && !dizzy.hands.length && side > 0;
  const serving = dizzy && (side < 0 ? dizzy.hands.length > 0 : !pose.mop && dizzy.hands.length > 1);
  const writing = dizzy?.animState === 'scribble' && side > 0;
  const wiping = pose.mop && !serving;
  const raised = dizzy?.animState === 'celebrate';
  const x = cuff[0];
  const sway = Math.sin(time * (party?.moodTier === 'annoyed' ? 13 : 4) + side);
  let elbow: Point = [side * 18, -40];
  let palm: Point;
  const relaxed = !pose.fall && !seated && !moving && !serving && !raised && !wiping && !wave &&
    !present && !writing && party?.moodTier !== 'critical' && party?.moodTier !== 'flaming';
  if (serving) {
    elbow = [side * 16.5, -41];
    palm = [side * 25, -42 + (moving ? Math.sin(phase + (side > 0 ? 1 : 0)) * 1.25 : 0)];
  } else if (pose.fall) {
    elbow = [x + side * 8, cuff[1] + 7];
    palm = [x + side * 14, cuff[1] + 11 - pose.fall * 9];
  } else if (present) {
    elbow = [x + 6, cuff[1] + 9];
    palm = [x + 15, cuff[1] + 3 + 2 * sway];
  } else if (pose.mop) {
    elbow = side < 0 ? [-14, -46] : [13, -44];
    palm = side < 0 ? pose.mop.upper : pose.mop.lower;
  } else if (writing) {
    palm = [12 + Math.sin(time * 19) * 8, -50];
  } else if (wave || raised) {
    elbow = [x + side * 9.5, cuff[1] + 1];
    const turn = .39 + Math.sin(time * 9) * .28;
    palm = [elbow[0] + side * Math.sin(turn) * 10.5, elbow[1] - Math.cos(turn) * 10.5];
  } else if (bite) {
    const { lift, reachY, gather, style, reach } = bite;
    const hold = style === 'both';
    const bend = hold ? gather : lift;
    const extend = reach * (1 - bend);
    const height = Math.max(-52, Math.min(-42, reachY + 3));
    if (side < 0) {
      // The near shoulder rolls forward, then the elbow folds beside the ribs.
      elbow = [-9 + 5 * extend, -39 - 3 * extend - 5 * lift];
      const wristX = -2 + 12 * extend + (hold ? 2 : 4.5) * bend;
      const wristY = -37 + (height + 37) * extend - 8 * bend - 11 * lift;
      palm = [wristX, wristY];
    } else {
      // The far arm reaches behind the food, never across the shirt.
      elbow = [10 + 4 * extend, -43 - 2 * lift];
      palm = [9 + 14 * extend + 3.5 * bend, -39 + (height + 39) * extend - 6 * bend - 10 * lift];
    }
  } else if (seated) {
    elbow = behind ? [9, -41] : [x + side * 6, cuff[1] + 10];
    palm = reads ? [side < 0 ? -12 : 15, -42 + Math.sin(time * 4)]
      : behind ? [5, -44 + sway] : [side * 12, -34 + sway * 2];
  } else if (moving && pose.side) {
    // Side stride: the forward hand rises toward the chest while the
    // trailing elbow bends behind the waist, counter to the nearer foot.
    const arc = dizzy && side > 0 ? 6.5 : 9;
    elbow = [x - 3 + swing * arc, cuff[1] + 10 - Math.abs(swing) * 3.5];
    palm = [elbow[0] + 9 + swing * 4, elbow[1] + 3 - swing * 9 + sway];
  } else if (moving) {
    elbow = [x + side * ((dizzy ? 3.1 : 5.9) + swing * 1.7), cuff[1] + 9 + swing * 1.8];
    palm = [x + side * (pose.back ? 5 - swing * 3 : 3 - swing * 5), cuff[1] + 16 - swing * 5 + sway];
  } else if (dizzy) {
    ({ elbow, wrist: palm } = dizzyRestArm(!!pose.side, side, sway));
  } else if (relaxed) {
    const flare = dresses.has(pose.cell) ? (pose.cell === 1 ? 5.4 : 8.15) : 1.85;
    const reach = (dresses.has(pose.cell) ? 15.6 : 14.9) - (side > 0 ? 1.4 : 0);
    const rest = (pose.stance ?? 0) * .48 + sway * .7;
    elbow = [x + side * (.63 * flare + 1.1), cuff[1] + reach * .56];
    palm = [x + side * (flare + rest), cuff[1] + reach + sway * .4];
  } else {
    elbow = [x + side * 4.8, cuff[1] + 10];
    palm = [side * 1.8, -42 + side * 2 + sway];
  }
  const lift = wave || raised ? 1.6 + sway * .45 : moving ? .42 + swing * .7
    : serving ? .7 : bite ? (pose.cell === 10 ? .2 : .8) + .9 * bite.lift : .27 * sway;
  const shoulder = rollSleeve(ctx, suit, side, elbow, lift, behind);
  const build = builds[pose.cell][0];
  const upper = 12.1 + (build - 2.36) * 2.4;
  const lower = 10.7 + (build - 2.36) * 1.8;
  const reach = fitArm(shoulder, elbow, palm, upper, lower, (moving && !serving) || !!wave || !!raised);
  elbow = reach.elbow;
  palm = reach.wrist;
  if (side < 0) pose.leftElbow = elbow;
  else pose.rightElbow = elbow;
  if (reads && pose.menuGrips) pose.menuGrips[side > 0 ? 1 : 0] = palm;
  if (serving && pose.trays) pose.trays[side > 0 ? 1 : 0] = [palm[0] + side * 6.5, palm[1] - 2.4];
  if (!bite || behind) drawArm(ctx, shoulder.cuff, elbow, palm, pose);
  if (reads || wiping) return;
  const angle = Math.atan2(palm[1] - elbow[1], palm[0] - elbow[0]);
  if (bite) {
    const grip = { cuff: shoulder.cuff, elbow, wrist: palm, angle };
    if (side > 0) {
      pose.supportGrip = grip;
      // The palm stays behind the bun. A single pass below draws the
      // fingers curling over the edge when the second hand joins.
      if (bite.gather < .64) hand(ctx, ...palm, pose, 'knuckles', 1, angle);
    } else pose.nearGrip = grip;
    return;
  }
  const drawHand = () => {
    if (serving || present) hand(ctx, ...palm, pose, 'balance', side);
    else if (pose.fall) {
      // Spread the free fingers to catch the fall. The open palm points
      // up in the atlas, so turn it along the forearm, thumb uppermost.
      hand(ctx, ...palm, pose, 'wave', side, angle + Math.PI / 2 - side * .12);
    } else if (wave || raised) {
      hand(ctx, ...palm, pose, pose.back ? 'backWave' : 'wave', side, (angle + Math.PI / 2) * .6);
    } else if (relaxed || (moving && !pose.side)) {
      hand(ctx, ...palm, pose, 'relaxed', side, angle - Math.PI / 2);
    } else if (writing) {
      // Show the fingers around the utensil when viewed from inside.
      const [x, y] = palm;
      metalRod(ctx, [x - 6, y + 6], [x + 1, y - 1], [x + 7, y - 7], 1.25, '#ffed87', '#e38324');
      const inside = side > 0 && pose.side && !pose.back;
      hand(ctx, ...palm, pose, inside ? 'hold' : 'knuckles', inside ? 1 : side, angle);
    } else {
      hand(ctx, ...palm, pose, 'swing', side, angle);
    }
  };
  if (behind && writing) return drawHand;
  drawHand();
}

// Centre, depth and half-width at the opening of each individual collar.
// Lapels end in a V. Scalloped and crew collars have a softer curve.
const collars: readonly (readonly [number, number, number, boolean?])[] = [
  [2,-57.8,4.25], [1,-59,3.95], [1,-61.1,4,true], [1,-58.4,4,true],
  [1.4,-59.7,4.2], [1,-60.5,4.25], [.5,-59,4.7,true], [-.6,-57.1,4.25],
  [2,-55.6,4.4,true], [1,-58.8,4,true], [1.9,-58,5.3,true], [.6,-60.3,3.8],
  [0,-62,4], [0,-62,4], [0,-62,3.8,true], [0,-58.8,4],
];

export function drawNeck(ctx: Context, skin: string, cell: number, profile = false) {
  const [cx, bottom, opening, pointed] = profile ? [1.1,-59.1,3.85] as const : collars[cell];
  const broad = cell === 10;
  // Dizzy's painted collar already supplies a strong dark edge.
  const dizzy = cell === 15;
  const half = broad ? 9.1 : dizzy ? opening : opening + .55;
  // The bottom edge falls just inside the painted collar trim.
  const l = cx - half, r = cx + half;
  ctx.beginPath();
  ctx.moveTo(-half, -76);
  ctx.bezierCurveTo(-half + .7, -71, -half + .2, -65, l, -63);
  if (broad) {
    ctx.bezierCurveTo(l + 2, -61, cx, -59, cx + 1, bottom);
    ctx.quadraticCurveTo(cx + 4, -61, r, -62);
  } else if (pointed) {
    ctx.lineTo(cx + 1, bottom);
    ctx.lineTo(r, -62);
  } else {
    ctx.bezierCurveTo(l + .4, bottom + .5, r + .6, bottom + 1, r, -62);
  }
  ctx.bezierCurveTo(half - .65, -65, half - .45, -71, half, -76);
  ctx.closePath();
  ctx.fillStyle = skin;
  ctx.fill();
  ctx.lineWidth = dizzy ? .68 : 1.15;
  ctx.strokeStyle = dizzy ? '#73363a' : ink;
  ctx.stroke();
  ctx.save();
  try {
    ctx.clip();
    ctx.beginPath();
    ctx.moveTo(-11, -76);
    ctx.lineTo(11, -76);
    ctx.lineTo(11, -61.4);
    ctx.quadraticCurveTo(-1, -61.6, -11, -67);
    ctx.fillStyle = 'rgba(113,35,36,.28)';
    ctx.fill();
  } finally { ctx.restore(); }
}

function positionTorso(ctx: Context, pose: Pose) {
  const { moving, phase, bob } = pose;
  ctx.translate(moving ? Math.sin(phase) * 1.4 : 0, -32 + bob);
  ctx.rotate(pose.lean);
  ctx.translate(0, 32);
  if (!pose.dizzy && !pose.meal) {
    ctx.translate(0, -59);
    ctx.rotate(moving ? -.055 * Math.sin(phase - .65) : Math.sin(pose.time * 3) * .011);
    ctx.translate(0, 59);
  }
}

function body(ctx: Context, pose: Pose, head: (behind: boolean) => void) {
  const { dizzy, moving, seated, cell, phase, time } = pose;
  const skirt = dresses.has(cell);
  const crew = dizzy && artwork('crew') ? pose.back ? 1 : pose.side ? 2 : 0 : -1;
  const style = dizzy?.outfit?.style;
  const suit = costume(cell, pose.color, skirt, crew, style?.gown ?? dizzy?.outfit?.uniform, pose.hula ? pose.skin : undefined);
  if (!suit) return;
  const cape = dizzy?.outfit?.cape;
  if ((cape || style?.wings) && !pose.back) {
    ctx.save();
    try {
      positionTorso(ctx, pose);
      if (style?.wings) drawWings(ctx, style.wings, time, moving, !!pose.side);
      if (cape) drawCape(ctx, cape, time, phase, moving, !!pose.side);
    } finally { ctx.restore(); }
  }
  if (!seated) {
    stride(ctx, pose, -1);
    stride(ctx, pose, 1);
  } else {
    // Under a skirt, tuck both knees inside the hem. Only the lower legs
    // emerge below it, even when the guest leans forward to take a bite.
    const impatient = pose.party?.moodTier === 'annoyed' || pose.party?.moodTier === 'critical' ||
      pose.party?.moodTier === 'flaming';
    const eating = pose.party?.state === 'EATING';
    const quick = pose.party?.archetype === 'tilly' || pose.party?.archetype === 'fizz';
    const beat = time * (eating ? 2.8 : quick ? 6.4 : 4.1) + phase * .036;
    for (const far of [true, false]) {
      // Tilly's pencil skirt is narrower than the flared dresses.
      const kx = cell === 1 ? (far ? 14 : 6) : skirt ? (far ? 20 : 12) : (far ? 25 : 18);
      const ky = skirt ? (far ? -33 : -31) : (far ? -32 : -29);
      const wave = beat + (far ? Math.PI * .86 : 0);
      const tap = !far && impatient ? Math.pow(Math.max(0, Math.sin(time * 17)), 2) : 0;
      const arc = impatient ? .1 : skirt ? (eating ? .14 : .2) : eating ? .22 : .42;
      const swing = (far ? .48 : .36) + Math.sin(wave) * arc;
      const ankleX = kx + 14 * Math.sin(swing);
      const ankleY = ky + 14 * Math.cos(swing) - 2 * tap;
      oval(ctx, ankleX + 2.4, ky + 21, 8.2, 1.85, '#260e2459');
      if (skirt) {
        // The upper thigh is inside the fabric, including the back knee
        // when the torso bobs down or the guest leans toward the table.
        ctx.save();
        try {
          ctx.beginPath();
          ctx.rect(-35, -31, 76, 40);
          ctx.clip();
          leg(ctx, pose, [far ? 5 : 0, -34], [kx, ky], [ankleX, ankleY], far);
        } finally { ctx.restore(); }
      } else {
        leg(ctx, pose, [far ? 5 : 0, -34], [kx, ky], [ankleX, ankleY], far);
      }
      const shin = Math.atan2(ankleX - kx, ankleY - ky);
      const toe = .1 - shin * .6 - .26 * tap;
      shoe(ctx, ankleX, ankleY, toe, -1, skirt, false, 'profile', undefined, shin);
    }
  }
  ctx.save();
  try {
    positionTorso(ctx, pose);
    // The profile hides the far shoulder. Its arm can emerge beside the
    // waist or under a tray, but never through the neckerchief.
    const farHidden = seated || crew === 2 || (moving && pose.side && !dizzy) ||
      (!moving && !seated && !dizzy && pose.party?.moodTier !== 'critical' && pose.party?.moodTier !== 'flaming');
    if (seated && pose.party?.state === 'READING_MENU') pose.menuGrips = [];
    const overApron = farHidden ? arm(ctx, pose, suit, 1, true) : undefined;
    if (!dizzy) head(true);
    drawTorso(ctx, suit, !!seated && skirt);
    drawSkirt(ctx, style?.gown, time, phase, moving, pose.back ? 'back' : pose.side ? 'side' : 'front');
    if (cape && pose.back) drawCape(ctx, cape, time, phase, moving, false);
    if (style?.wings && pose.back) drawWings(ctx, style.wings, time, moving, false);
    if (pose.back) {
      ctx.save();
      try {
        ctx.translate(0, -4);
        drawNeck(ctx, pose.skin, cell);
      } finally { ctx.restore(); }
    } else drawNeck(ctx, pose.skin, cell, !!dizzy && !!pose.side);
    overApron?.();
    if (!farHidden) arm(ctx, pose, suit, 1);
    arm(ctx, pose, suit, -1);
    // Chin and hair always overlap the neckline, including on the
    // highest point of a stride. Menus stay low enough to see the face.
    head(false);
    if (pose.meal && pose.nearGrip) dine(ctx, pose, pose.meal, pose.nearGrip, pose.supportGrip);
    if (pose.menuGrips) {
      const open = Math.min(1, (pose.party?.stateTimer ?? 1) / .24);
      sprite(ctx, 'service', 9, 2, -43 + Math.sin(time * 4), 30 + open, 17 + open * 9);
      hand(ctx, ...pose.menuGrips[0], pose, 'menu', -1);
      hand(ctx, ...pose.menuGrips[1], pose, 'menu', 1);
    }
    if (pose.mop) {
      // Draw the shaft over the forearms, then curl the fingers over it.
      const { base, angle, upper, lower } = pose.mop;
      ctx.save();
      try {
        ctx.translate(...base);
        ctx.rotate(angle);
        drawInkedRoundedRect(ctx, -1.65, -57, 3.3, 57, 1.6, { fill: '#dd8742', lineWidth: 1.25 });
        ctx.fillStyle = '#ffeb9e';
        ctx.fillRect(-.95, -55, .95, 53);
      } finally { ctx.restore(); }
      if (!dizzy?.hands.length) hand(ctx, ...upper, pose, 'knuckles', -1, angle);
      hand(ctx, ...lower, pose, 'knuckles', 1, angle + Math.PI);
      ctx.translate(...base);
      ctx.rotate(-pose.lean);
      for (let i = -3; i <= 3; i++) oval(ctx, i * 4, 3 - Math.abs(i) * .5, 3, 4, '#e8fff5', 1.1);
      drawInkedRoundedRect(ctx, -13, -4, 26, 7, 3, { fill: '#169cab', highlight: '#9afff4', lineWidth: 1.8 });
    }
  } finally { ctx.restore(); }
}

const friendSkin = ['#ffcfad','#af5637','#ffb788','#eb9454','#b35832','#ffb783','#f9ba86','#d9874a',
  '#ffd0a6','#b85d30','#fdb884','#ffbd8e','#9c4929','#fac292','#ffc196','#f7ba8e'];
const friendClothes = [0,0,0,0,3,2,4,9,1,8,11,7,9,5,6,10];
const touringClothes = [3, 8, 10, 11, 9, 6, 13, 14];
// Alternate styles, ages and silhouettes for the remaining companions.
const companions = [4, 0, 13, 8, 5, 1, 12, 10, 6, 2, 15, 9, 7, 3, 14, 11];
export function companionCell(party: CustomerParty, member: number): number {
  if (member === 0) return -1;
  if (party.isVip) {
    const lead = party.members?.[0].archetype ?? party.archetype;
    const cast = lead === 'vip_marguerite' ? 6 : lead === 'vip_lola' ? 9 : 12;
    return 4 + (cast - 4 + member - 1) % 12;
  }
  // -1 draws the actual guest's face, skin and clothes in every pose.
  if (member > companionCount(party)) return -1;
  const offset = party.companionOffset ?? (Number(party.id.split('_').at(-1)) || 0);
  return companions[(offset + member - 1) % companions.length];
}

// The matching guest at the far end of a party is a relative of the first: the
// same face with other hair, skin, clothes and accessories. Never a twin.
type Kin = { cell: number; skin: string; clothes: number };
const kin: Partial<Record<CustomerArchetypeId, Kin>> = {
  jinx: { cell: 0, skin: '#c37845', clothes: 6 },
  dahlia: { cell: 1, skin: '#d08a55', clothes: 0 },
  mopsy: { cell: 2, skin: '#eeb48e', clothes: 11 },
  fizz: { cell: 3, skin: '#b8693c', clothes: 2 },
  marlowe: { cell: 4, skin: '#e59a62', clothes: 4 },
  tilly: { cell: 5, skin: '#b9703f', clothes: 8 },
  gus: { cell: 6, skin: '#d58f5c', clothes: 2 },
  otto: { cell: 7, skin: '#c07747', clothes: 10 },
  nook: { cell: 8, skin: '#f0aa78', clothes: 7 },
  wyatt: { cell: 9, skin: '#ba7040', clothes: 4 },
  roxie: { cell: 10, skin: '#ffbb8b', clothes: 8 },
};
/** Angry faces are twelve cells below the happy ones. */
const KIN_ANGRY = 12;
export function relative(party: CustomerParty, member: number): Kin | undefined {
  if (member === 0 || party.members || party.isVip || companionCell(party, member) >= 0) return;
  return kin[party.archetype];
}

// Translation from the cell centre to the throat, plus the lower hairline
// behind the ear. Both expressions use exactly the same neck pivot.
type NeckFit = readonly [x: number, y: number, hairEdge?: number];
const guests: NeckFit[] = [
  [-2.6,-77.7,-5], [-1.65,-77], [-1.65,-77.8], [-2.6,-77], [-2.75,-77],
  [-1.3,-77.6], [-2,-77.7], [-1.65,-76.3,-8], [-1.7,-75,-6], [-1.7,-77.3],
  [.65,-78], [-1.8,-74,-8], [0,-78], [-1.4,-77,-6], [-1.4,-77.6],
  [0,0], // Bram has his own rig
  [-2,-77.5], [-1.8,-76,-7], [-1,-77.8,-8], [-2,-76],
  [-2.8,-78,-8], [-2,-77,-8], [-1.7,-77,-6], [-2.7,-77.5],
];
// The neck extends up under the jaw. Account for the part hidden by
// the face and collar separately from the visible skin at the throat.
const neckLift = [6.7, 7.5, 9, 8.4, 8.1, 7.5, 7.4, 7, 6, 7.3, 7.75, 7.5, 7, 6.5, 8.6];
// Heavier faces carry their jowls low. The heaviest chins cover the collar and
// rest on the chest, so a round head never balances on a thin neck.
const jowls: Partial<Record<CustomerArchetypeId, number>> = { otto: -5.5, kai: -4.5, odo: 2, gus: 3, wyatt: 3.4 };
const friendJowls: Record<number, number> = { 15: -5.5 };
// Their bodies are bigger all round, which makes up for the lower head.
const BIG_BODY = 1.18;
const friends: NeckFit[] = [
  [-2.45,-77.7,-5], [-2.7,-77.7,-5], [-2.4,-77.7,-5], [-2.7,-77.7,-5],
  [-1.75,-77.3], [-2,-77.3], [-2.8,-77.6], [-3,-77.4], [-2.95,-76.3,-6],
  [-2.9,-77], [-2.4,-77,-6], [-3.3,-75.5,-6], [-2.15,-77.8], [-2,-77.6], [-1.85,-77.1], [.8,-77.8],
];

// A heel skid, a soft bounce on landing and a short push back to standing.
// Use the simulation clock for the pose so pausing also freezes the fall.
function fallPose(remaining: number, recoveryPct = 0) {
  const duration = slipDuration(recoveryPct);
  const elapsed = Math.max(0, duration - remaining);
  const down = Math.min(1, elapsed / .24);
  const up = Math.min(1, remaining / .32);
  return down * down * up * up * (3 - 2 * up);
}

function dazed(ctx: Context, remaining: number, time: number) {
  if (remaining <= 0) return;
  ctx.save();
  try {
    for (let i = 0; i < 3; i++) {
      const t = time * 5 + i * Math.PI * 2 / 3;
      glint(ctx, -9 + 22 * Math.sin(t), -87 + 5 * Math.cos(t), 5);
    }
    oval(ctx, -9, -88, 10, 10, '#ffd554', 1.9);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#431529';
    ctx.font = 'bold 15px sans-serif';
    // The bubble follows the fall, but its number always reads upright.
    ctx.translate(-9, -87);
    if ((ctx.getTransform?.()?.a ?? 1) < 0) ctx.scale(-1, 1);
    ctx.fillText(String(Math.ceil(remaining)), 0, 0);
  } finally { ctx.restore(); }
}

/** Guests whose bodies are wider than a booth cushion. */
export function isBroad(party: CustomerParty, member: number): boolean {
  const friend = companionCell(party, member);
  return ((friend < 0 ? jowls[party.archetype] : friendJowls[friend]) ?? 1) < 0;
}

export function guestFigure(
  ctx: Context, party: CustomerParty, member: number, color: SeatColor, time: number,
  seated: boolean, skin: string, angry: boolean, meal?: DiningPose,
) {
  const index = portraits[party.archetype];
  const id = Number(party.id.split('_').at(-1)) || 1;
  // The matching guests share the briefing portrait, including mood changes.
  const escort = party.isVip && member > 0;
  const friend = companionCell(party, member);
  const related = artwork('kin') ? relative(party, member) : undefined;
  const cell = friend >= 0 ? friendClothes[friend] : related ? related.clothes
    : index >= 16 ? touringClothes[index - 16] : index;
  const tone = friend >= 0 ? friendSkin[friend] : related?.skin ?? skin;
  const walking = !seated && party.state !== 'WAITING_IN_LINE' && party.state !== 'WAITING_BLUE_HEARTS';
  const slip = walking && party.slippingMember === member ? party.slipRemaining ?? 0 : 0;
  const fall = slip ? fallPose(slip) : 0;
  if (fall) angry = true;
  const phase = (walking ? party.stateTimer * (party.state === 'JINX_ESCAPING' ? 22 : 14) : 0) + id * 1.84 + member;
  const lively = index === 1 || index === 3 || index === 4 || index === 8 || index === 16 || index === 22;
  const calm = index === 2 || index === 5 || index === 6 || index === 18 || index === 19;
  const beat = time * (lively ? 5.7 : calm ? 2.3 : 3.7) + id + member * (party.members ? 2.65 : .18);
  const fidget = !walking && !seated && lively ? Math.max(0, Math.sin(beat)) ** 4 : 0;
  const relieved = seated && party.state === 'EATING'
    ? Math.max(0, 1 - party.stateTimer / .72) * Math.sin(party.stateTimer * 13) : 0;
  const pose: Pose = {
    cell, color, party, meal, stance: lively ? 2 : index % 4, moving: walking && !party.slipRemaining, fall, phase, time, seated, skin: tone,
    hula: friend < 0 && party.archetype === 'leilani',
    shadow: '#8c452d', side: party.facing === 'left' || party.facing === 'right',
    bob: fall ? 23 * fall : walking ? Math.cos(phase * 2) * 1.9 : Math.sin(beat) * (calm ? .8 : 1.3) - 5 * relieved - 2.2 * fidget,
    lean: walking ? .067 - .4 * fall : meal ? .035 + (1 - meal.lift) * .14 : Math.sin(beat * .57) * .023 + (member % 2 ? -.008 : .006),
  };
  if (meal) {
    // Invert the lean and bob so the food rests on the plate until pickup.
    const dy = meal.reachY + 32 - pose.bob;
    const c = Math.cos(pose.lean), s = Math.sin(pose.lean);
    pose.meal = { ...meal, reachX: meal.reachX * c + dy * s, reachY: dy * c - meal.reachX * s - 32 };
  }
  const [x, y, hairEdge] = friend < 0 ? guests[index] : friends[friend];
  const lift = (friend < 0 ? jowls[party.archetype] : friendJowls[friend]) ?? neckLift[cell];
  const big = lift < 0 ? BIG_BODY : 1;
  // Grow up from the shoes, or from the seat of a booth.
  const root = seated ? -20 : 0;
  const enlarge = () => {
    if (big === 1) return;
    ctx.translate(0, root);
    ctx.scale(big, big);
    ctx.translate(0, -root);
  };
  if (pose.meal && big > 1) {
    // The plate stays where it is on the table.
    pose.meal = { ...pose.meal, reachX: pose.meal.reachX / big, reachY: root + (pose.meal.reachY - root) / big };
  }
  ctx.save();
  enlarge();
  body(ctx, pose, behind => {
    if (behind && hairEdge === undefined) return;
    ctx.save();
    try {
      // Nodding and reading rotate at the neck. The jaw stays in front of
      // the collar while the bottom curls tuck behind the shoulders.
      const nod = meal ? 1.35 * meal.lift + .85 * meal.chew : Math.cos(beat) * .46;
      ctx.translate(0, -67);
      ctx.rotate(party.state === 'READING_MENU' ? .065 : meal ? .05 + .055 * (1 - meal.lift) : Math.sin(beat) * .03);
      ctx.scale(1 / big, 1 / big);
      ctx.translate(x, y + 67 - lift + nod);
      if (!behind && hairEdge !== undefined) {
        ctx.beginPath();
        ctx.moveTo(-24, 10);
        ctx.lineTo(hairEdge - 3, 10);
        ctx.lineTo(hairEdge + 1, 16);
        ctx.lineTo(hairEdge + 9, 21);
        ctx.lineTo(hairEdge + 9, 24);
        ctx.lineTo(24, 24);
        ctx.lineTo(24, -24);
        ctx.lineTo(-24, -24);
        ctx.closePath();
        ctx.clip();
      }
      if (friend >= 0 && artwork('friends')) {
        sprite(ctx, angry && artwork('impatient') ? 'impatient' : 'friends', friend, 0, 0, HEAD_SIZE);
      }
      else {
        const face = related
          ? { sheet: 'kin' as const, cell: related.cell + (angry ? KIN_ANGRY : 0) }
          : guestPortrait(party.archetype, angry);
        if (!sprite(ctx, face.sheet, face.cell, 0, 0, HEAD_SIZE))
          sprite(ctx, 'heads', cell, 0, 0, HEAD_SIZE);
      }
      if (!behind && escort) {
        ctx.fillStyle = '#fabe2d';
        ctx.strokeStyle = '#531932';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const a = k * Math.PI / 5;
          const r = k % 2 ? 2.6 : 5.7;
          ctx.lineTo(-14 + Math.sin(a) * r, -12 - Math.cos(a) * r);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      if (!behind && (party.moodTier === 'ecstatic' || relieved > 0)) glint(ctx, -21, -7, 5 + 2 * Math.sin(beat));
    } finally { ctx.restore(); }
  });
  ctx.restore();
  if (fall > .65) dazed(ctx, slip, time);
  const near = pose.nearGrip;
  const serving = pose.meal;
  if (!serving || !near) return;
  return () => {
    ctx.save();
    try {
      enlarge();
      positionTorso(ctx, pose);
      dine(ctx, pose, serving, near, pose.supportGrip);
    } finally { ctx.restore(); }
  };
}

export function dizzyFigure(
  ctx: Context, dizzy: WaitressState, time: number,
  carry: (index: number, x: number, y: number, scale?: number) => void,
  reaction?: DizzyReaction,
  motion?: DizzyMotion,
) {
  const slip = dizzy.slipRemaining ?? 0;
  const fall = slip ? fallPose(slip, dizzy.outfit?.perks.slipRecoveryPct) : 0;
  const moving = !slip && Math.hypot(dizzy.vel.x, dizzy.vel.y) > 12;
  const side = dizzy.facing === 'left' || dizzy.facing === 'right';
  const back = !fall && dizzy.facing === 'up';
  const phase = stridePhase(dizzy);
  const bob = fall ? 23 * fall : moving ? 1.9 * Math.sin(phase * 2 + .27) : Math.sin(time * 3.4) * 1.2
    + (dizzy.animState === 'mop_spill' ? 5 : 0);
  const strideLean = side ? .13 : .025 * Math.cos(phase);
  const mopping = !fall && !moving && dizzy.animState === 'mop_spill';
  const mop = mopping ? mopStroke(Math.sin(time * 9), bob) : undefined;
  const pose: Pose = {
    cell: 15, color: 'red', skin: '#ffbc8e', shadow: '#bc5934', phase, moving, side,
    bob, fall, mop, lean: mop?.lean ?? (fall ? -.32 * fall : dizzy.isVaulting ? .28
      : moving ? strideLean : dizzy.animState === 'serve' ? .17 : 0),
    time, dizzy, back, trays: dizzy.hands.length ? [] : undefined,
  };
  const flip = dizzy.facing === 'left' ? -1 : 1;
  ctx.save();
  try {
    ctx.scale(flip, 1);
    body(ctx, pose, () => {
      const face = dizzyExpression(dizzy, time, reaction);
      const mouth = motion?.sample(face.mouth, time);
      const head = back ? 3 : side ? 0 : 2;
      ctx.save();
      try {
        const lift = moving ? Math.cos(phase * 2 - .7) * .32 : 0;
        const tilt = moving ? (side ? -.07 : 0) + .035 * Math.sin(phase) : .024 * Math.sin(time * 2.5);
        // In three-quarter view the chin projects ahead of the fixed neck.
        // The torso reflection mirrors this offset when Dizzy faces left.
        const hat = dizzy.equippedHat !== 'none' && artwork('wardrobe') ? dizzy.equippedHat : 'none';
        const [jawX, jawY] = dizzyJaw(hat, head);
        ctx.translate(side ? 4.35 : 0, (back ? -63.6 : side ? -62.45 : -62) + lift);
        ctx.rotate(tilt - (side ? .075 : 0));
        ctx.translate(-jawX, -jawY);
        if (head === 0) ctx.scale(-1, 1);
        drawDizzyHead(ctx, hat, head, HEAD_SIZE, time, dizzy.outfit?.style?.hair);
        if (head !== 3) drawDizzyExpression(ctx, hat, head, face, mouth);
      } finally { ctx.restore(); }
    });
    if (fall > .65) dazed(ctx, slip, time);
  } finally { ctx.restore(); }
  for (let i = 0; i < dizzy.hands.length; i++) {
    // Project each wrist through the same torso transform. Tray height
    // and the supporting hand stay together on turns and at full stride.
    const slot = mopping ? 0 : i % 2;
    const side = slot ? 1 : -1;
    const contact = pose.trays?.[slot];
    if (!contact) continue;
    const wristY = contact[1] + 32;
    const x = flip * (contact[0] * Math.cos(pose.lean) - wristY * Math.sin(pose.lean)
      + (moving ? Math.sin(phase) * 1.4 : 0));
    const trayY = -32 + bob + contact[0] * Math.sin(pose.lean) + wristY * Math.cos(pose.lean) - 9;
    if (mopping && dizzy.hands.length > 1) {
      // Nest dishes on the free arm's tiered tray during the stroke.
      const double = dizzy.hands.length > 2;
      const shelfY = trayY - (i % 2) * 30;
      if (i === 1) {
        const post = x - flip * (double ? 7 : 13);
        metalRod(ctx, [post, trayY + 6], [post, trayY - 9], [post, trayY - 24], 1.5, '#fffdf0', '#8198ae');
      }
      const shelfX = double ? x + flip * (i < 2 ? 3.5 : -19) : x;
      carry(i, shelfX, shelfY, double ? .68 : .84);
      continue;
    }
    const y = i < 2 ? trayY : trayY - 32;
    if (i >= 2) {
      const post = x + side * flip * 14;
      metalRod(ctx, [post, y + 36], [post, y + 21], [post, y + 5], 1.65, '#fffdf0', '#8198ae');
    }
    // The top shelf sits outboard so the ticket clears Dizzy's eyes.
    const shelfX = i < 2 ? x : side * flip * Math.max(41, Math.abs(x) + 7);
    carry(i, shelfX, y);
  }
}

export function guestShadow(ctx: Context, x: number, y: number) {
  drawShadowEllipse(ctx, x + 1, y + 1, 17, 4.2, .32);
}
