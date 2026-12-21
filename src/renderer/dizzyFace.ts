import { createLayerCanvas, onLayerReset } from './canvasLayers';
import { type Mouth, type MouthPose, restingPose } from './dizzyMotion';
import { drawDizzyHead } from './art';
import { HEAD_SIZE } from './figureLayout';
import type { HatId, WaitressState } from '../types';
import { slipDuration } from '../engine/guestWalk';

type Context = CanvasRenderingContext2D;
export type DizzyReaction = 'tip' | 'walkout' | 'portrait';

// Use the same clock as the body. Seeking, pausing and restoring a shift
// must never leave a reaction running on a separate timer.
export function dizzyExpression(dizzy: WaitressState, time: number, reaction?: DizzyReaction): { mouth: Mouth; closed: boolean } {
  const remaining = dizzy.slipRemaining ?? 0;
  if (remaining > 0) {
    const elapsed = slipDuration(dizzy.outfit?.perks.slipRecoveryPct) - remaining;
    if (elapsed < .21) return { mouth: 'gasp', closed: false };
    if (elapsed < .88) return { mouth: 'wince', closed: true };
    return { mouth: 'worry', closed: remaining > .38 && remaining < .55 };
  }
  const beat = time % 8.6;
  const closed = (beat > 2.6 && beat < 2.74) || (beat > 6.83 && beat < 6.97);
  if (dizzy.isVaulting || dizzy.animState === 'vault') return { mouth: 'gasp', closed: false };
  if (reaction === 'walkout') return { mouth: 'worry', closed };
  if (reaction === 'tip' || reaction === 'portrait') return { mouth: 'grin', closed };
  switch (dizzy.animState) {
    case 'celebrate': return { mouth: 'grin', closed: true };
    case 'serve': return { mouth: 'grin', closed };
    case 'soothe': {
      const syllable = time % .93;
      return { mouth: syllable < .24 ? 'talk' : syllable < .4 ? 'breath' : syllable < .58 ? 'talk' : 'smile', closed };
    }
    case 'scribble': return { mouth: 'focus', closed };
    case 'mop_spill': {
      const left = dizzy.taskTimer;
      const exhale = left > .35 && left % 1.4 < .38;
      return { mouth: left > 0 && left < .32 ? 'smile' : exhale ? 'breath' : 'focus', closed };
    }
    case 'skate_dash':
    case 'walk':
      if (dizzy.escortId) return { mouth: 'smile', closed };
      if (dizzy.hands.length >= dizzy.maxHands) return { mouth: 'focus', closed };
      return { mouth: dizzy.animState === 'skate_dash' && beat % 2.15 > 1.7 ? 'breath' : 'smile', closed };
    default:
      return { mouth: beat < 1.15 || (beat > 5.2 && beat < 6.2) ? 'grin' : 'smile', closed };
  }
}

// Each head has slightly different registration. These are lip corners'
// midpoints at the 46-unit head size, before the left/right reflection.
// Only the open-eye frames supply the head and mouth, even mid-blink.
const lips = {
  bare: { 0: [-.75,11.35], 2: [1.25,12.5] },
  hat: { 0: [1.0,10.7], 2: [1.8,11.75] },
  helmet: { 0: [1.0,7.75], 2: [1.7,8.35] },
} as const;

type MouthFrame = 0 | 2;
const lipTilt = (frame: MouthFrame) => frame === 2 ? -.046 : -.336;

// The same contour bounds both the cheek fill and the sampled smile.
function lipContour(ctx: Context, frame: MouthFrame) {
  const skew = frame === 2 ? 0 : -1.18;
  ctx.beginPath();
  ctx.moveTo(-5.7, -1.08);
  ctx.quadraticCurveTo(0, .23, 5.7, -.96);
  ctx.bezierCurveTo(5.9, 1.4, skew + 3.2, 7.35, skew, 7.35);
  ctx.bezierCurveTo(skew - 3, 7.35, -5.9, 1.6, -5.7, -.5);
  ctx.closePath();
}

function drawWash(ctx: Context, frame: MouthFrame, hat: HatId) {
  const skin = hat === 'astro_helmet' ? '#fcac82' : hat === 'none' ? '#fdb585' : '#fbb085';
  // Cover only the shape of the open smile, keeping the original cheek
  // colour, freckles, nose and jaw outside the lip animation.
  const wash = ctx.createRadialGradient(0, 4, 0, 0, 4, 7.5);
  wash.addColorStop(0, skin);
  wash.addColorStop(.76, skin);
  wash.addColorStop(1, '#fa9876');
  lipContour(ctx, frame);
  ctx.fillStyle = wash;
  ctx.fill();
}

function drawReaction(ctx: Context, mouth: Exclude<MouthPose['ink'], 'grin'>, frame: MouthFrame) {
  const skew = frame === 2 ? 0 : -1.18;
  ctx.translate(skew * .86, 2.1);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const round = mouth === 'gasp' || mouth === 'breath';
  const teeth = mouth === 'wince';
  const width = round ? (mouth === 'gasp' ? 1.75 : 1.12) : teeth ? 3.55 : 3.35;
  const depth = round ? (mouth === 'gasp' ? 2.15 : 1.38) : teeth ? .91 : -.54;
  if (round) ctx.translate(0, .42);
  // Taper the lipstick to the corners. The reflected light rides the
  // lower lip as the mouth opens.
  ctx.beginPath();
  const lip = width * (round ? 1.12 : .73);
  ctx.moveTo(-lip, depth - .46);
  ctx.bezierCurveTo(-lip * .67, depth + 1.44, lip * .48, depth + 1.55, lip, depth - .58);
  ctx.bezierCurveTo(lip * .62, depth - .96, lip * .32, depth - .87, 0, depth - .74);
  ctx.quadraticCurveTo(-lip * .53, depth - 1.05, -lip, depth - .46);
  ctx.fillStyle = '#c44143';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-lip * .69, depth + .15);
  ctx.quadraticCurveTo(0, depth + 1.36, lip * .78, depth - .12);
  ctx.fillStyle = '#ff8983';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-.86, depth + .47);
  ctx.quadraticCurveTo(-.35, depth + .69, .25, depth + .47);
  ctx.strokeStyle = '#fff2d4';
  ctx.lineWidth = .2;
  ctx.stroke();

  ctx.beginPath();
  if (round) {
    ctx.ellipse(0, 0, width, depth, -.08, 0, Math.PI * 2);
  } else if (teeth) {
    ctx.moveTo(-width, .65);
    ctx.bezierCurveTo(-3, -2.5, 2.7, -2.5, width, .65);
    ctx.quadraticCurveTo(width, 1.45, 0, .65);
    ctx.quadraticCurveTo(-width, 1.55, -width, .65);
  } else {
    ctx.moveTo(-width, .52);
    ctx.quadraticCurveTo(.15, -2.25, width, .24);
    ctx.quadraticCurveTo(0, -1.09, -width, .52);
  }
  ctx.strokeStyle = '#5c1921';
  ctx.fillStyle = teeth ? '#fff7e4' : '#54121d';
  ctx.lineWidth = round || teeth ? .48 : .24;
  ctx.fill();
  ctx.stroke();
  if (mouth === 'gasp') {
    ctx.beginPath();
    ctx.moveTo(-1.22, depth * .65);
    ctx.quadraticCurveTo(0, depth * .02, 1.23, depth * .64);
    ctx.quadraticCurveTo(0, depth * 1.12, -1.22, depth * .65);
    ctx.fillStyle = '#fb747b';
    ctx.fill();
  }
}

function drawLids(ctx: Context, expression: 'blink' | 'squint' | 'lowered', helmet: boolean) {
  const wince = expression === 'squint';
  for (const sign of [-1, 1]) {
    ctx.save();
    try {
      ctx.scale(sign, 1);
      const outside = (helmet ? 11.65 : 11.16) + (sign > 0 ? .11 : -.04);
      const lid = ctx.createLinearGradient(0, -10.8, 0, -2.85);
      lid.addColorStop(0, helmet ? '#f8a47b' : '#fbb181');
      lid.addColorStop(.38, '#ed926a');
      lid.addColorStop(.79, '#ffb083');
      lid.addColorStop(1, '#fa9971');
      ctx.fillStyle = lid;
      ctx.beginPath();
      ctx.moveTo(1.85, -2.98);
      ctx.bezierCurveTo(1.85, -9.2, 5, -11.74, 8.18, -10.93);
      ctx.quadraticCurveTo(outside - 1.3, -11.15, outside - .52, -9.78);
      ctx.bezierCurveTo(outside + .56, -8.1, outside + .21, -6.12, 8.79, -2.81);
      ctx.quadraticCurveTo(5.44, -3.28, 1.85, -2.98);
      if (expression === 'lowered') {
        ctx.closePath();
        ctx.clip();
        ctx.beginPath();
        ctx.moveTo(1.8, -5.22);
        ctx.quadraticCurveTo(6.4, -9.76, 10.85, -6.94);
        ctx.lineTo(12.4, -12);
        ctx.lineTo(1.8, -12);
      }
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(2.7, -6.63);
      ctx.quadraticCurveTo(5.6, -11.76, 8.97, -8.58);
      ctx.quadraticCurveTo(5.6, -11.08, 2.7, -6.63);
      ctx.fillStyle = '#bd5c48';
      ctx.fill();
      ctx.beginPath();
      if (expression === 'lowered') {
        ctx.moveTo(2.06, -5.24);
        ctx.quadraticCurveTo(5.65, -9.42, 9.05, -8.19);
        ctx.quadraticCurveTo(9.64, -8.22, 9.8, -9.3);
        ctx.quadraticCurveTo(10.11, -8.3, 9.82, -7.92);
        ctx.quadraticCurveTo(10.68, -7.79, 11.24, -8.4);
        ctx.quadraticCurveTo(10.43, -6.37, 8.92, -6.88);
        ctx.quadraticCurveTo(5.64, -7.81, 2.06, -5.24);
        ctx.fillStyle = '#321320';
        ctx.fill();
        continue;
      }
      ctx.moveTo(2.35, -3.81);
      ctx.quadraticCurveTo(5.45, wince ? -4.92 : -7.75, 8.21, -5.38);
      ctx.quadraticCurveTo(9.08, -5.55, 9.45, -6.69);
      ctx.quadraticCurveTo(9.63, -5.5, 8.97, -5.06);
      ctx.quadraticCurveTo(9.62, -4.93, 10.04, -5.34);
      ctx.quadraticCurveTo(9.39, -4.03, 8.03, -4.3);
      ctx.quadraticCurveTo(5.45, wince ? -3.75 : -6.16, 2.35, -3.81);
      ctx.fillStyle = '#321320';
      ctx.fill();
    } finally { ctx.restore(); }
  }
}

// Cache only the moving features. The eyelids share a layer across hats.
const layers = new Map<string, HTMLCanvasElement>();
onLayerReset(() => layers.clear());
function featureLayer(key: string, eyes: boolean, paint: (target: Context) => void) {
  const x = eyes ? -13 : -7;
  const y = eyes ? -12 : -2;
  const width = -2 * x;
  let layer = layers.get(key);
  if (!layer) {
    if (typeof document === 'undefined') return;
    layer = createLayerCanvas();
    layer.width = width * 8;
    layer.height = 80;
    const target = layer.getContext('2d');
    if (!target) return;
    target.scale(8, 8);
    target.translate(-x, -y);
    paint(target);
    layers.set(key, layer);
  }
  return layer;
}

// The 8x mouth tile is in lip coordinates (-7,-2) to (7,8). Cache a
// single original smile per head angle. Only its destination changes.
function animateMouth(ctx: Context, hat: HatId, frame: MouthFrame, x: number, y: number, pose: MouthPose) {
  const { ink, width, height, turn, press } = pose;
  if (ink === 'grin' && height === 1 && !press) return;
  const wash = featureLayer('wash' + hat + frame, false, layer => drawWash(layer, frame, hat));
  const image = featureLayer(ink + hat + frame, false, layer => {
    if (ink !== 'grin') return drawReaction(layer, ink, frame);
    lipContour(layer, frame);
    layer.clip();
    layer.rotate(-lipTilt(frame));
    layer.translate(-x, -y);
    drawDizzyHead(layer, hat, frame, HEAD_SIZE, 0);
  });
  if (!wash || !image) return;
  ctx.drawImage(wash, -7, -2, 14, 10);
  if (press > 0) {
    // The corners meet before changing silhouette. Keep a single ink
    // line through the contact so even a slow frame never loses the lips.
    const cx = frame === 2 ? 0 : -.86;
    const cy = 2.35;
    if (press > .67) {
      ctx.save();
      try {
        ctx.globalAlpha *= (press - .67) / .33;
        ctx.fillStyle = '#8c2832';
        ctx.beginPath();
        ctx.ellipse(cx, cy, 2.22, .29, 0, 0, 2 * Math.PI);
        ctx.fill();
      } finally { ctx.restore(); }
    }
    if (press === 1) return;
    const radius = ink === 'grin' ? width * 4.83 : ink === 'gasp' ? 1.75 : ink === 'breath' ? 1.12 : 3.4;
    ctx.translate(cx, cy);
    ctx.scale(1 + (2.18 / radius - 1) * press, 1 - press);
    ctx.translate(-cx, -cy);
  }
  if (ink !== 'grin') {
    ctx.drawImage(image, -7, -2, 14, 10);
    return;
  }
  ctx.translate(frame === 2 ? 0 : -.52 * turn, (1 - height) * 2.8);
  // Preserve the full thickness of the upper lip. Stretch only the part
  // below the teeth line, joining the two slices at source pixel 21.
  const hinge = .625;
  const opening = (6.8 * height - hinge) / (6.8 - hinge);
  ctx.drawImage(image, 0, 0, 112, 21, -7 * width, -2, 14 * width, 2 + hinge);
  ctx.drawImage(image, 0, 21, 112, 59, -7 * width, hinge, 14 * width, (8 - hinge) * opening);
}

const lipAnchors = (hat: HatId) => hat === 'none' ? lips.bare : hat === 'astro_helmet' ? lips.helmet : lips.hat;

// Three-quarter eyes have different widths. Paint the lids in the fixed
// head's lip coordinates so neither the hat nor jaw moves with a blink.
function turnedLids(ctx: Context, hat: HatId) {
  const bare = hat === 'none';
  const helmet = hat === 'astro_helmet';
  const skin = helmet ? '#ffab81' : bare ? '#ffb884' : '#ffb186';
  const lid = ctx.createLinearGradient(0, -10.4, 0, -3.1);
  lid.addColorStop(0, skin);
  lid.addColorStop(.38, helmet ? '#f8a17a' : '#fba878');
  lid.addColorStop(.84, skin);
  lid.addColorStop(1, '#fda77c');

  // Far eye, bounded by the curl and nose.
  const edge = bare ? -8.1 : helmet ? -9.03 : -8.68;
  const high = bare ? -10.18 : helmet ? -10.93 : -10.52;
  ctx.fillStyle = lid;
  ctx.beginPath();
  ctx.moveTo(edge, high + .56);
  ctx.quadraticCurveTo(edge + .66, high - .22, -6.28, high);
  ctx.bezierCurveTo(-3.76, high + .19, -2.02, -7.16, -2.36, -3.98);
  ctx.quadraticCurveTo(-2.45, -3.10, -3.62, -3.38);
  ctx.quadraticCurveTo(-5.88, -3.73, edge + .66, -3.18);
  ctx.quadraticCurveTo(edge + .02, -5.1, edge, high + .56);
  ctx.fill();

  // Near eye, including the outer lashes.
  const outside = bare ? 10.34 : helmet ? 11.46 : 11.11;
  ctx.beginPath();
  ctx.moveTo(1.13, -3);
  ctx.bezierCurveTo(.59, -7.4, 2.52, high - .71, 6.39, high - .15);
  ctx.bezierCurveTo(outside, high - .26, outside + .28, -7.09, outside - .33, -5.51);
  ctx.quadraticCurveTo(outside - 1.08, -3.51, outside - 2.12, -3.07);
  ctx.quadraticCurveTo(5.12, -3.63, 1.17, -3);
  ctx.fill();

  ctx.fillStyle = '#ba5944';
  ctx.beginPath();
  ctx.moveTo(edge + 1.05, -6.64);
  ctx.quadraticCurveTo(-5.25, -9.75, -2.97, -5.78);
  ctx.quadraticCurveTo(-5.31, -9.26, edge + 1.05, -6.64);
  ctx.moveTo(2, -5.95);
  ctx.quadraticCurveTo(4.29, -10.42, 8.31, -7.31);
  ctx.quadraticCurveTo(4.52, -9.73, 2, -5.95);
  ctx.fill();

  ctx.fillStyle = '#210d1c';
  ctx.beginPath();
  ctx.moveTo(-2.87, -4.4);
  ctx.quadraticCurveTo(-4.25, -7.05, edge + 1.34, -6.77);
  ctx.quadraticCurveTo(edge + .88, -6.93, edge + .63, -7.57);
  ctx.quadraticCurveTo(edge + .31, -7.12, edge + .8, -6.54);
  ctx.quadraticCurveTo(edge, -6.17, edge - .76, -6.7);
  ctx.quadraticCurveTo(edge - .6, -6.08, edge, -5.75);
  ctx.lineTo(edge - .76, -5.65);
  ctx.quadraticCurveTo(edge, -5.16, edge + .59, -4.91);
  ctx.quadraticCurveTo(-5.57, -6.9, -2.87, -4.4);
  ctx.moveTo(1.73, -4.4);
  ctx.quadraticCurveTo(3.81, -7.87, 7.16, -6.91);
  ctx.quadraticCurveTo(7.84, -7.04, 8.03, -7.61);
  ctx.quadraticCurveTo(8.18, -7.22, 7.86, -6.69);
  ctx.quadraticCurveTo(8.69, -6.51, 9.24, -7.14);
  ctx.quadraticCurveTo(9.23, -6.48, 8.65, -6.07);
  ctx.quadraticCurveTo(9.53, -5.66, 10.22, -6.12);
  ctx.quadraticCurveTo(9.85, -5.41, 9.18, -5.18);
  ctx.lineTo(10.01, -4.91);
  ctx.quadraticCurveTo(9.1, -4.55, 8.56, -4.61);
  ctx.quadraticCurveTo(5.19, -7.47, 1.73, -4.4);
  ctx.fill();
}

export function drawDizzyExpression(
  ctx: Context, hat: HatId, frame: MouthFrame, face: ReturnType<typeof dizzyExpression>,
  pose = restingPose(face.mouth),
) {
  const front = frame === 2;
  const drawEyes = face.closed || (front && pose.focus > 0);
  if (!drawEyes && pose.ink === 'grin' && pose.height === 1 && !pose.press) return;
  const helmet = hat === 'astro_helmet';
  const [x, y] = lipAnchors(hat)[frame];
  ctx.save();
  try {
    ctx.translate(x, y);
    ctx.rotate(lipTilt(frame));
    if (!front && face.closed) {
      const eyes = featureLayer('turned' + hat, true, layer => turnedLids(layer, hat));
      if (eyes) ctx.drawImage(eyes, -13, -12, 26, 10);
    } else if (drawEyes) {
      const lids = !face.closed ? 'lowered' : face.mouth === 'wince' ? 'squint' : 'blink';
      const eyes = featureLayer(lids + helmet, true, layer => drawLids(layer, lids, helmet));
      if (eyes) {
        ctx.save();
        try {
          if (!face.closed) {
            ctx.globalAlpha *= pose.focus;
            ctx.translate(0, -1.25 * (1 - pose.focus));
          }
          ctx.drawImage(eyes, -13, -12, 26, 10);
        } finally { ctx.restore(); }
      }
    }
    animateMouth(ctx, hat, frame, x, y, pose);
  } finally { ctx.restore(); }
}
