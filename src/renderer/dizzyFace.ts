import type { HatId, WaitressState } from '../types';
import { slipDuration } from '../engine/guestWalk';

type Mouth = 'grin' | 'smile' | 'focus' | 'breath' | 'talk' | 'gasp' | 'wince' | 'worry';
type Context = CanvasRenderingContext2D;
export type DizzyReaction = 'tip' | 'walkout';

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
  if (reaction === 'tip') return { mouth: 'grin', closed };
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
// Columns follow the head sheet: turned, turned with shut eyes, front.
const lips = {
  bare: [[-.75,11.35], [-1.85,10.85], [1.25,12.5]],
  hat: [[1.0,10.7], [1.0,10.35], [1.8,11.75]],
  helmet: [[1.0,7.75], [1,7.25], [1.7,8.35]],
} as const;

function drawMouth(ctx: Context, mouth: Exclude<Mouth, 'grin'>, turned: boolean, skin: string) {
  const skew = turned ? -1.18 : 0;
  // Cover only the shape of the open smile, keeping the original cheek
  // colour, freckles, nose and jaw outside the lip animation.
  const wash = ctx.createRadialGradient(0, 4, 0, 0, 4, 7.5);
  wash.addColorStop(0, skin);
  wash.addColorStop(.76, skin);
  wash.addColorStop(1, '#fa9876');
  ctx.beginPath();
  ctx.moveTo(-5.7, -.8);
  ctx.quadraticCurveTo(0, -.77, 5.7, -.91);
  ctx.bezierCurveTo(5.9, 1.4, skew + 3.2, 7.35, skew, 7.35);
  ctx.bezierCurveTo(skew - 3, 7.35, -5.9, 1.6, -5.7, -.5);
  ctx.fillStyle = wash;
  ctx.fill();
  ctx.translate(skew * .86, 2.1);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const soft = mouth === 'smile';
  const round = mouth === 'gasp' || mouth === 'breath';
  const talk = mouth === 'talk';
  const teeth = mouth === 'wince';
  const worry = mouth === 'worry';
  const width = soft ? 4.17 : round ? (mouth === 'gasp' ? 1.75 : 1.12) : talk || teeth ? 3.55 : 2.82;
  const depth = soft ? .77 : round ? (mouth === 'gasp' ? 2.15 : 1.38) : talk ? 2.02 : teeth ? .91 : worry ? -.54 : .1;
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
  } else if (talk) {
    ctx.moveTo(-width, -.95);
    ctx.quadraticCurveTo(0, -.22, width, -.95);
    ctx.bezierCurveTo(2.8, 3.05, -2.3, 3.05, -width, -.95);
  } else {
    const arch = soft ? 2.12 : worry ? -1.82 : -.08;
    ctx.moveTo(-width, soft ? -.74 : .24);
    ctx.quadraticCurveTo(.15, arch, width, soft ? -1.17 : -.1);
    ctx.quadraticCurveTo(0, arch + .83, -width, soft ? -.74 : .24);
  }
  ctx.strokeStyle = '#5c1921';
  ctx.fillStyle = teeth ? '#fff7e4' : '#54121d';
  ctx.lineWidth = round || talk || teeth ? .48 : .16;
  ctx.fill();
  ctx.stroke();
  if (soft || talk) {
    ctx.beginPath();
    ctx.moveTo(-width - .23, -.45);
    ctx.quadraticCurveTo(-width - .15, -1.21, -width + .32, -1);
    ctx.moveTo(width + .21, -.81);
    ctx.quadraticCurveTo(width + .15, -1.5, width - .34, -1.29);
    ctx.strokeStyle = '#742126';
    ctx.lineWidth = .32;
    ctx.stroke();
  }
  if (talk) {
    ctx.beginPath();
    ctx.moveTo(-2.91, -.61);
    ctx.quadraticCurveTo(0, -.07, 2.98, -.61);
    ctx.bezierCurveTo(2.33, .37, -2.16, .53, -2.91, -.61);
    ctx.fillStyle = '#fff6e6';
    ctx.fill();
  }
  if (talk || mouth === 'gasp') {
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

// Cache only the moving features. Both side directions share the same
// layers, as do all five hats with the same exposed skin.
const layers = new Map<string, HTMLCanvasElement>();
function drawLayer(ctx: Context, key: string, eyes: boolean, paint: (target: Context) => void) {
  const x = eyes ? -13 : -7;
  const y = eyes ? -12 : -2;
  const width = -2 * x;
  let layer = layers.get(key);
  if (!layer) {
    if (typeof document === 'undefined') return;
    layer = document.createElement('canvas');
    layer.width = width * 8;
    layer.height = 80;
    const target = layer.getContext('2d');
    if (!target) return;
    target.scale(8, 8);
    target.translate(-x, -y);
    paint(target);
    layers.set(key, layer);
  }
  ctx.drawImage(layer, x, y, width, 10);
}

export function drawDizzyExpression(
  ctx: Context, hat: HatId, frame: 0 | 1 | 2, face: ReturnType<typeof dizzyExpression>,
) {
  const { mouth, closed } = face;
  const front = frame === 2;
  if (mouth === 'grin' && !(front && closed)) return;
  const helmet = hat === 'astro_helmet';
  const sheet = hat === 'none' ? lips.bare : helmet ? lips.helmet : lips.hat;
  const [x, y] = sheet[frame];
  ctx.save();
  try {
    ctx.translate(x, y);
    ctx.rotate(front ? -.046 : -.336);
    if (front && (closed || mouth === 'focus')) {
      const lids = !closed ? 'lowered' : mouth === 'wince' ? 'squint' : 'blink';
      drawLayer(ctx, lids + helmet, true, layer => drawLids(layer, lids, helmet));
    }
    if (mouth !== 'grin') {
      const skin = helmet ? '#fcac82' : hat === 'none' ? '#fdb585' : '#fbb085';
      drawLayer(ctx, mouth + skin + front, false, layer => drawMouth(layer, mouth, !front, skin));
    }
  } finally { ctx.restore(); }
}
