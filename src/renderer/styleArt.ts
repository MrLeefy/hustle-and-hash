import { createLayerCanvas, onLayerReset } from './canvasLayers';
import { glowDot, halo, HALO_REACH } from './glow';
import { onHatBand } from './hatBand';
import { trailPiece } from './trailArt';
import { paintNewWing } from './wingArt';
import type { HairId, TrailId, Vec2, WingsId } from '../types';

type Context = CanvasRenderingContext2D;
type RGB = readonly [number, number, number];
type Ramp = readonly [base: RGB, light: RGB, shine: RGB];
type Point = [number, number];

const INK = '#321320';

/** Repeatable scatter. The same step always throws the same petal. */
function scatter(seed: number) {
  const v = Math.sin(seed * 127.1 + 11.7) * 43758.5453;
  return v - Math.floor(v);
}
const mix = (a: RGB, b: RGB, t: number): RGB =>
  [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const unit = (v: number) => Math.max(0, Math.min(1, v));

// ---------------------------------------------------------------- hair
// The painted hair is the only violet in the head. Each dye replaces its
// base, sheen and highlight, so the ink and every painted strand stay.
// A blend runs through its shades in order, wherever flow sends each strand.
const dyes: Record<HairId, readonly Ramp[]> = {
  hair_cocoa: [[[104, 54, 32], [172, 100, 56], [240, 190, 132]]],
  hair_ginger: [[[168, 62, 14], [232, 112, 34], [255, 204, 138]]],
  hair_honey: [[[214, 142, 38], [247, 194, 82], [255, 241, 184]]],
  hair_cherry: [[[176, 18, 40], [236, 62, 66], [255, 178, 158]]],
  hair_blueberry: [[[22, 62, 168], [58, 118, 232], [178, 216, 255]]],
  hair_bubblegum: [[[226, 74, 146], [255, 134, 190], [255, 222, 238]]],
  hair_peach: [[[240, 142, 96], [255, 188, 144], [255, 238, 214]], [[206, 34, 92], [248, 88, 136], [255, 202, 216]]],
  hair_licorice: [[[26, 22, 34], [62, 56, 78], [176, 172, 204]], [[176, 8, 30], [240, 40, 58], [255, 160, 150]]],
  hair_mermaid: [[[8, 138, 112], [72, 214, 170], [232, 255, 244]], [[12, 118, 140], [70, 190, 206], [226, 252, 255]]],
  hair_neapolitan: [[[92, 46, 28], [150, 84, 50], [226, 172, 124]], [[232, 84, 138], [255, 146, 184], [255, 224, 236]],
    [[232, 200, 140], [255, 236, 190], [255, 255, 240]]],
  hair_aurora: [[[6, 132, 92], [44, 236, 150], [214, 255, 206]], [[10, 92, 132], [40, 186, 214], [196, 246, 255]],
    [[116, 22, 140], [214, 72, 226], [255, 200, 250]]],
  hair_sunset: [[[112, 22, 140], [206, 48, 176], [255, 176, 226]], [[226, 26, 92], [255, 84, 112], [255, 206, 190]],
    [[244, 104, 10], [255, 156, 40], [255, 232, 160]], [[250, 184, 24], [255, 224, 84], [255, 255, 214]]],
  hair_headliner: [[[132, 138, 170], [214, 220, 238], [255, 255, 255]], [[176, 184, 212], [240, 240, 248], [255, 255, 255]], [[222, 44, 34], [255, 104, 66], [255, 214, 184]]],
  hair_galaxy: [[[8, 16, 74], [20, 92, 226], [140, 236, 255]], [[72, 14, 140], [150, 60, 246], [226, 190, 255]],
    [[176, 12, 122], [255, 74, 178], [255, 208, 240]]],
};

/** Where a strand sits in its blend, from 0 to 1 across the head. */
function flow(id: HairId, x: number, y: number) {
  // The nebula and the northern lights drift sideways. The rest run root to tip.
  if (id === 'hair_galaxy') return .5 + .5 * Math.sin(x * 13 + Math.sin(y * 11) * 1.7);
  if (id === 'hair_aurora') return (.5 + .5 * Math.sin(x * 15 + Math.sin(y * 9) * 2.2)) ** 1.3;
  if (id === 'hair_sunset') return unit((y - .19) / .44 + Math.sin(x * 26 + y * 16) * .1);
  if (id === 'hair_headliner') return unit((y - .3) / .3) ** 1.3;
  if (id === 'hair_neapolitan') return unit((y - .27) / .33);
  if (id === 'hair_licorice') return unit((y - .4) / .2);
  return unit((y - .3) / .42);
}
function blended(ramps: readonly Ramp[], at: number): Ramp {
  const spot = at * (ramps.length - 1), i = Math.min(ramps.length - 2, Math.floor(spot));
  if (i < 0) return ramps[0];
  const [a, b] = [ramps[i], ramps[i + 1]];
  return [mix(a[0], b[0], spot - i), mix(a[1], b[1], spot - i), mix(a[2], b[2], spot - i)];
}

const HEAD_TILE = 384;
/** How much of the head's own size one dyed tile covers. */
export const HEAD_REACH = 1.3;
interface DyedHead { image: HTMLCanvasElement; stars: Point[] }
const heads = new Map<string, DyedHead>();
onLayerReset(() => heads.clear());

/** Paint returns false while the artwork is still loading. Never cache that. */
export function dyedHead(key: string, id: HairId, paint: (target: Context) => boolean): DyedHead | undefined {
  const cached = heads.get(id + key);
  if (cached) return cached;
  if (typeof document === 'undefined') return;
  const image = createLayerCanvas();
  image.width = image.height = HEAD_TILE;
  const target = image.getContext('2d', { willReadFrequently: true });
  if (!target) return;
  target.save();
  target.translate(HEAD_TILE / 2, HEAD_TILE / 2);
  target.scale(HEAD_TILE / HEAD_REACH, HEAD_TILE / HEAD_REACH);
  const ready = paint(target);
  target.restore();
  if (!ready) return;
  const pixels = target.getImageData(0, 0, HEAD_TILE, HEAD_TILE);
  const d = pixels.data;
  const ramps = dyes[id];
  const starry = id === 'hair_galaxy' || id === 'hair_sunset' || id === 'hair_aurora' || id === 'hair_headliner';
  const strands: number[] = [];
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 12) continue;
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const amount = unit((b - g * 1.05 - 7) / 20) * unit((b - r * .9) / 9);
    if (!amount || onHatBand(key, i / 4 % HEAD_TILE, i / 4 / HEAD_TILE)) continue;
    const x = i / 4 % HEAD_TILE / HEAD_TILE, y = Math.floor(i / 4 / HEAD_TILE) / HEAD_TILE;
    const [base, light, shine] = ramps.length > 1 ? blended(ramps, flow(id, x, y)) : ramps[0];
    const v = b / 255;
    const ink: RGB = [38, 12, 32];
    const color = v < .29 ? mix(ink, base, unit((v - .1) / .19))
      : v < .6 ? mix(base, light, (v - .29) / .31) : mix(light, shine, unit((v - .6) / .3));
    for (let k = 0; k < 3; k++) d[i + k] += (color[k] - d[i + k]) * amount;
    if (amount > .9 && v > .22 && v < .45) strands.push(i / 4);
  }
  target.putImageData(pixels, 0, 0);
  const stars: Point[] = [];
  if (starry && strands.length) {
    for (let i = 0; i < 150; i++) {
      const at = strands[Math.floor(scatter(i + 3) * strands.length)];
      const x = at % HEAD_TILE, y = Math.floor(at / HEAD_TILE);
      const px = (x / HEAD_TILE - .5) * HEAD_REACH, py = (y / HEAD_TILE - .5) * HEAD_REACH;
      if (stars.length < 5 && stars.every(s => Math.hypot(s[0] - px, s[1] - py) > .2)) stars.push([px, py]);
      if (id !== 'hair_galaxy') continue;
      target.globalAlpha = .55 + scatter(i + 90) * .45;
      target.fillStyle = i % 5 ? '#fff' : '#ffe9a0';
      target.beginPath();
      target.arc(x, y, 1.1 + scatter(i + 40) ** 2 * 3.1, 0, Math.PI * 2);
      target.fill();
    }
    target.globalAlpha = 1;
  }
  const result = { image, stars };
  heads.set(id + key, result);
  return result;
}

// ---------------------------------------------------------------- wings
const WING = { x: -8, y: -48, width: 60, height: 84, scale: 6 };
const wings = new Map<WingsId, HTMLCanvasElement>();
onLayerReset(() => wings.clear());

function plume(ctx: Context, angle: number, length: number, width: number, fill: string | CanvasGradient, line = 1.3) {
  ctx.save();
  try {
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(length * .3, -width, length * .82, -width, length, -width * .08);
    ctx.bezierCurveTo(length * .86, width * .72, length * .3, width * .8, 0, 0);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = line;
    ctx.stroke();
  } finally { ctx.restore(); }
}

// One wing, drawn from the shoulder blade out to the right.
function paintWing(ctx: Context, id: WingsId) {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (paintNewWing(ctx, id)) return;
  if (id === 'wings_bee' || id === 'wings_fairy') {
    const fairy = id === 'wings_fairy';
    const film = ctx.createLinearGradient(0, fairy ? 22 : 14, fairy ? 42 : 30, fairy ? -40 : -26);
    const tones = fairy ? ['#ff9be4e6', '#b990ffe0', '#6fe7ffe6', '#f4fffff2'] : ['#fff3b0e6', '#e3fbffd9', '#ffffffe6'];
    tones.forEach((tone, i) => film.addColorStop(i / (tones.length - 1), tone));
    const upper = new Path2D(fairy
      ? 'M0 0C2 -22 18 -45 40 -44C49 -43 45 -24 36 -14C27 -4 10 2 0 0Z'
      : 'M0 0C2 -15 14 -29 27 -27C37 -24 32 -9 21 -4C13 0 5 1 0 0Z');
    const lower = new Path2D(fairy
      ? 'M0 1C12 0 28 2 32 12C35 22 29 31 23 33C20 27 8 22 0 1Z'
      : 'M0 1C9 0 21 1 22 8C22 15 11 16 0 1Z');
    for (const lobe of [lower, upper]) {
      ctx.fillStyle = film;
      ctx.fill(lobe);
      ctx.strokeStyle = fairy ? '#5b2a8c' : INK;
      ctx.lineWidth = 1.7;
      ctx.stroke(lobe);
    }
    ctx.strokeStyle = fairy ? '#ffffffd9' : '#a8926dcc';
    ctx.lineWidth = fairy ? 1.1 : .9;
    ctx.stroke(new Path2D(fairy
      ? 'M3 -3C12 -18 22 -31 36 -39M4 -3C16 -12 27 -20 40 -27M4 -2C14 -7 24 -11 33 -14M4 3C13 8 20 15 25 27M5 3C15 5 23 8 28 13'
      : 'M3 -3C10 -12 17 -19 26 -22M4 -2C13 -7 20 -10 28 -13M4 3C10 6 14 8 19 9'));
    if (fairy) {
      ctx.fillStyle = '#fff';
      for (const [x, y, r] of [[37, -36, 1.7], [31, -22, 1.2], [22, -30, 1.1], [26, 20, 1.5], [18, 9, 1]]) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return;
  }
  const flame = id === 'wings_phoenix';
  const shade = (length: number, deep: boolean) => {
    const color = ctx.createLinearGradient(0, 0, length, 0);
    const tones = flame ? deep ? ['#ffb02e', '#ff6a1c', '#e02a22', '#a80f38'] : ['#ffe07a', '#ffb02e', '#ff7a1e', '#e8381f']
      : deep ? ['#a9b9e2', '#dfe8ff', '#ffffff'] : ['#d3dcf6', '#ffffff', '#ffffff'];
    tones.forEach((tone, i) => color.addColorStop(i / (tones.length - 1), tone));
    return color;
  };
  // Feathers hang from the arm: short and downward at her back, long and
  // sweeping up at the tip. Each shorter row covers the roots of the last.
  const arm = (t: number): Point => [2 * t * (1 - t) * 5 + t * t * 21, -2 * t * (1 - t) * 21 - t * t * 24];
  const row = (count: number, reach: number, width: number, deep: boolean, line: number) => {
    for (let i = count - 1; i >= 0; i--) {
      const t = i / (count - 1);
      const length = reach * (15 + 17 * Math.sin(t * Math.PI / 2));
      const [x, y] = arm(t);
      ctx.save();
      try {
        ctx.translate(x, y);
        plume(ctx, 1.42 - t * 2.02, length, width, shade(length, deep), line);
      } finally { ctx.restore(); }
    }
  };
  row(9, 1, flame ? 5.4 : 5.8, true, 1.3);
  row(8, .63, 4.9, false, 1.1);
  row(6, .34, 4.2, !flame, .9);
  ctx.beginPath();
  ctx.moveTo(-1.5, 1);
  ctx.quadraticCurveTo(3, -22, 21, -27.5);
  ctx.quadraticCurveTo(26, -26, 23, -21.5);
  ctx.quadraticCurveTo(9, -16, 3.5, 2);
  ctx.closePath();
  ctx.fillStyle = flame ? '#ffd658' : '#ffffff';
  ctx.fill();
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

function wing(id: WingsId) {
  let image = wings.get(id);
  if (!image && typeof document !== 'undefined' && typeof Path2D !== 'undefined') {
    image = createLayerCanvas();
    image.width = WING.width * WING.scale;
    image.height = WING.height * WING.scale;
    const target = image.getContext('2d');
    if (!target) return;
    target.scale(WING.scale, WING.scale);
    target.translate(-WING.x, -WING.y);
    paintWing(target, id);
    wings.set(id, image);
  }
  return image;
}

/** The light each pair gives off. The plainer pairs have none, so a glow still means something. */
const wingLight: Partial<Record<WingsId, readonly [color: string, strength: number]>> = {
  wings_angel: ['#ffd76a', .6], wings_butterfly: ['#ff9a2e', .55], wings_dragon: ['#1fe08f', .55], wings_frost: ['#4fd2ff', .8],
  wings_bat: ['#a044ff', .85], wings_fairy: ['#ff6fe6', .8], wings_phoenix: ['#ff5a14', .95], wings_headliner: ['#22e8dc', .9],
};

let sheet: HTMLCanvasElement | undefined;
onLayerReset(() => { sheet = undefined; });
/** Every few seconds a band of light slides across the wing, and only the wing. */
function sheen(ctx: Context, image: HTMLCanvasElement, time: number, strength: number) {
  const at = (time % 4.6) / .8;
  if (at > 1) return;
  if (!sheet) {
    sheet = createLayerCanvas();
    sheet.width = WING.width * 3;
    sheet.height = WING.height * 3;
  }
  const target = sheet.getContext('2d');
  if (!target) return;
  const { width, height } = sheet;
  target.globalCompositeOperation = 'source-over';
  target.clearRect(0, 0, width, height);
  const x = (at * 1.9 - .5) * width, band = target.createLinearGradient(x - 26, 0, x + 26, 26);
  band.addColorStop(0, '#ffffff00');
  band.addColorStop(.5, '#ffffff');
  band.addColorStop(1, '#ffffff00');
  target.fillStyle = band;
  target.fillRect(0, 0, width, height);
  target.globalCompositeOperation = 'destination-in';
  target.drawImage(image, 0, 0, width, height);
  const before = ctx.globalAlpha;
  ctx.globalAlpha = before * strength * Math.sin(at * Math.PI);
  ctx.drawImage(sheet, WING.x, WING.y, WING.width, WING.height);
  ctx.globalAlpha = before;
}

/** Small lights that leave the wing and fade. Each runs its own loop, so nothing has to be remembered. */
function motes(ctx: Context, time: number, side: number, { count, rate, colors, size, rise, from = 14, reach = 28, top = -34, tall = 34 }: {
  count: number; rate: number; colors: readonly string[]; size: number;
  /** How far one travels up. Less than 0 falls. */
  rise: number; from?: number; reach?: number; top?: number; tall?: number;
}) {
  for (let k = 0; k < count; k++) {
    const clock = time * rate + k / count + side * .37, p = clock - Math.floor(clock), turn = Math.floor(clock) * 7 + k + side * 31;
    const x = from + scatter(turn) * reach + Math.sin(time * 2 + k * 2.1) * 2.4, y = top + scatter(turn + 200) * tall - rise * p;
    const fade = Math.min(1, p * 5) * (1 - p), color = colors[(k + turn) % colors.length];
    glowDot(ctx, x, y, size * 3, color, fade * .8);
    glowDot(ctx, x, y, size * 1.1, '#ffffff', fade);
  }
}

/** Same frame as a cape: the figure's feet are at 0 and it faces right in profile.
 * From behind the light falls on her dress, so it is turned down. */
export function drawWings(ctx: Context, id: WingsId, time: number, moving: boolean, side: boolean, glowing = 1) {
  const image = wing(id);
  if (!image) return;
  const quick = id === 'wings_bee' ? 21 : id === 'wings_fairy' ? 8 : id === 'wings_butterfly' ? 5 : 3.1;
  const beat = Math.sin(time * quick * (moving ? 1.6 : 1));
  const spread = (id === 'wings_bee' ? .84 : .88) + beat * (id === 'wings_bee' ? .16 : .11);
  // Profile shows both wings swept behind her, the far one peeking above.
  const poses = side
    ? [{ x: -3, flip: -1, turn: -.34, size: .8 }, { x: -5, flip: -1, turn: .06, size: .94 }]
    : [{ x: -4, flip: -1, turn: 0, size: 1 }, { x: 4, flip: 1, turn: 0, size: 1 }];
  for (const [i, pose] of poses.entries()) {
    ctx.save();
    try {
      ctx.translate(pose.x, -50);
      ctx.scale(pose.flip * spread * pose.size, pose.size);
      ctx.rotate(pose.turn - beat * .07);
      if (side && !i) ctx.globalAlpha *= .82;
      const light = wingLight[id];
      const glow = light && halo(id, image, light[0]);
      if (light && glow) {
        const flicker = id === 'wings_phoenix' ? .1 * Math.sin(time * 11) + .06 * Math.sin(time * 17.3) : 0;
        const pad = WING.width * HALO_REACH, before = ctx.globalAlpha;
        ctx.globalAlpha = before * glowing * Math.max(0, Math.min(1, light[1] * (.82 + .18 * Math.sin(time * 2.1 + i * .4) + flicker)));
        ctx.drawImage(glow, WING.x - pad, WING.y - pad, WING.width + pad * 2, WING.height + pad * 2);
        ctx.globalAlpha = before;
      }
      ctx.drawImage(image, WING.x, WING.y, WING.width, WING.height);
      if (light) sheen(ctx, image, time + i * .12, .62);
      if (id === 'wings_angel') {
        motes(ctx, time, i, { count: 4, rate: .28, colors: ['#ffe9a8', '#ffffff'], size: 1.7, rise: -26 });
        twinkle(ctx, 34, -40, time * 2 + i * 2, 5);
      } else if (id === 'wings_butterfly') {
        motes(ctx, time, i, { count: 4, rate: .36, colors: ['#ffb13d', '#ff7a2a'], size: 1.6, rise: 14 });
        twinkle(ctx, 40, -34, time * 2.4 + i, 5);
        twinkle(ctx, 28, 18, time * 2.4 + i + 2.6, 4.2);
      } else if (id === 'wings_dragon') {
        motes(ctx, time, i, { count: 5, rate: .5, colors: ['#5dffb4', '#c8ff5a'], size: 1.5, rise: 22 });
      } else if (id === 'wings_leaf') {
        twinkle(ctx, 32, -30, time * 1.8 + i * 2, 4);
      } else if (id === 'wings_fairy') {
        motes(ctx, time, i, { count: 7, rate: .42, colors: ['#ff9be4', '#8ee9ff', '#fff08a'], size: 1.7, rise: -30 });
        twinkle(ctx, 37, -36, time * 3 + i, 4.4);
        twinkle(ctx, 25, 21, time * 3 + i + 2, 3.6);
      } else if (id === 'wings_frost') {
        for (const [k, [x, y]] of ([[37, -43], [47, -23], [45, 0], [30, 17]] as const).entries()) twinkle(ctx, x, y, time * 2.3 + k * 1.6 + i, 5);
        for (let k = 0; k < 4; k++) {
          const p = (time * .35 + k * .26 + i * .13) % 1;
          ctx.globalAlpha = (1 - p) * .95;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(16 + k * 9 + Math.sin(time * 2 + k) * 2, -14 + p * 44, 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (id === 'wings_bat') {
        motes(ctx, time, i, { count: 5, rate: .34, colors: ['#b56bff', '#ff7ae0'], size: 1.8, rise: 20 });
        twinkle(ctx, 40, -32, time * 2.2 + i, 5, '#ffd9ff');
        twinkle(ctx, 34, -4, time * 2.2 + i + 2.2, 4.4, '#ffd9ff');
      } else if (id === 'wings_headliner') {
        // A bright spot runs around each tube.
        for (const [k, [x, y]] of ([[31, -40], [44, -20], [33, 8], [14, -28]] as const).entries()) twinkle(ctx, x, y, time * 3.4 - k * 1.1 + i * 3.1, 6);
      } else if (id === 'wings_phoenix') {
        motes(ctx, time, i, { count: 7, rate: .7, colors: ['#ff7a1e', '#ffc23d'], size: 1.9, rise: 30 });
        for (let k = 0; k < 4; k++) {
          const p = (time * .8 + k * .27 + i * .13) % 1;
          ctx.globalAlpha = (1 - p) * .9;
          ctx.fillStyle = k % 2 ? '#ffd45c' : '#ff7a2a';
          ctx.beginPath();
          ctx.arc(22 + k * 6 + Math.sin(time * 5 + k) * 2, -26 - k * 3 - p * 18, 1.9 * (1 - p * .6), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } finally { ctx.restore(); }
  }
}

function twinkle(ctx: Context, x: number, y: number, phase: number, size: number, color = '#fffef0') {
  const r = Math.max(0, Math.sin(phase)) ** 3 * size;
  if (r < .25) return;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  for (const sign of [1, -1]) {
    ctx.quadraticCurveTo(x, y, x + r * .7 * sign, y);
    ctx.quadraticCurveTo(x, y, x, y + r * sign);
  }
  ctx.fillStyle = color;
  ctx.fill();
  glowDot(ctx, x, y, r * 1.5, '#ffffff', .55);
}

export function drawHairStars(ctx: Context, id: HairId, stars: readonly Point[], size: number, time: number) {
  const warm = id === 'hair_sunset';
  stars.forEach(([x, y], i) => twinkle(ctx, x * size, y * size, time * 2.2 + i * 1.7, size * .13, warm ? '#fffbd0' : undefined));
  if (id !== 'hair_galaxy' && !warm) return;
  // Little lights circle her buns, and pass out of sight behind them.
  for (let i = 0; i < 5; i++) {
    const turn = time * .9 + i * Math.PI * .4;
    const near = Math.sin(turn);
    if (near < -.35) continue;
    const x = Math.cos(turn) * size * .52, y = -size * .2 + near * size * .1 + Math.sin(i * 2.4) * size * .06;
    twinkle(ctx, x, y, Math.PI / 2, size * (.045 + .035 * (near + .35)), i % 2 ? warm ? '#ff8f3c' : '#8cf4ff' : warm ? '#ffe36e' : '#ffd9f4');
  }
}

// ---------------------------------------------------------------- trails
export interface TrailStep extends Vec2 { t: number; n: number }
const LIFE = .95;

/** Remembers where Dizzy just walked, on the same clock as the shift. */
export class FloorTrail {
  private steps: TrailStep[] = [];
  private count = 0;

  follow(pos: Vec2, time: number): readonly TrailStep[] {
    const last = this.steps.at(-1);
    // A new shift, a restored one or a long pause must not draw one long smear.
    if (last && (time < last.t || time - last.t > LIFE || Math.hypot(pos.x - last.x, pos.y - last.y) > 90)) this.steps = [];
    while (this.steps.length && time - this.steps[0].t > LIFE) this.steps.shift();
    const from = this.steps.at(-1);
    if (!from || Math.hypot(pos.x - from.x, pos.y - from.y) > 7) {
      this.steps.push({ x: pos.x, y: pos.y, t: time, n: this.count++ });
    } else if (this.steps.length === 1) {
      // Standing still keeps one fresh point to start the next walk from.
      from.t = time;
    }
    return this.steps;
  }
}

function heart(ctx: Context, r: number) {
  ctx.beginPath();
  ctx.moveTo(0, r);
  ctx.bezierCurveTo(-r * 2.1, -r * .5, -r * .8, -r * 1.5, 0, -r * .5);
  ctx.bezierCurveTo(r * .8, -r * 1.5, r * 2.1, -r * .5, 0, r);
}

function star(ctx: Context, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const reach = i % 2 ? r * .46 : r;
    ctx.lineTo(Math.sin(i * Math.PI / 5) * reach, -Math.cos(i * Math.PI / 5) * reach);
  }
  ctx.closePath();
}

// A ribbon narrows towards its oldest step, so it never ends in a hard edge.
function ribbon(ctx: Context, steps: readonly TrailStep[], time: number, from: number, to: number, lift: number, fill: string) {
  const near: Point[] = [], far: Point[] = [];
  steps.forEach((step, i) => {
    const a = steps[Math.max(0, i - 1)], b = steps[Math.min(steps.length - 1, i + 1)];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    // The floor is seen at an angle, so a band is flatter across than along.
    const nx = -(b.y - a.y) / length, ny = (b.x - a.x) / length * .72;
    const flip = ny > 0 || (ny === 0 && nx > 0) ? 1 : -1;
    const fade = unit(1 - (time - step.t) / LIFE) ** .7;
    const wave = Math.sin(step.n * .55 - time * 7) * 1.6 * (1 - fade);
    const y = step.y - lift + wave;
    near.push([step.x + nx * flip * from * fade, y + ny * flip * from * fade]);
    far.unshift([step.x + nx * flip * to * fade, y + ny * flip * to * fade]);
  });
  ctx.beginPath();
  for (const [x, y] of [...near, ...far]) ctx.lineTo(x, y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

/** The rarer trails light the floor a little. */
const trailLight: Partial<Record<TrailId, string>> = {
  trail_stars: '#ffc02e', trail_lightning: '#5cc8ff', trail_comet: '#ff8a2a', trail_headliner: '#2ee6dc', trail_butterflies: '#c58bff',
};

export function drawTrail(ctx: Context, id: TrailId, steps: readonly TrailStep[], time: number) {
  if (steps.length < 2) return;
  ctx.save();
  try {
    ctx.lineJoin = 'round';
    if (id === 'trail_rainbow') {
      for (const [from, color] of [[-20, '#ff6f9a'], [2, '#6fb4ff']] as const) {
        ctx.globalAlpha = .2;
        ribbon(ctx, steps, time, from, from + 18, 3, color);
      }
      ctx.globalAlpha = .92;
      ['#ff4f6d', '#ff9a3d', '#ffe14f', '#54dc8c', '#4db7ff', '#a66bff'].forEach((color, i) =>
        ribbon(ctx, steps, time, -12 + i * 4, -7.6 + i * 4, 3, color));
    } else if (id === 'trail_comet') {
      ctx.globalAlpha = .22;
      ribbon(ctx, steps, time, -21, 21, 5, '#ff7a2a');
      ctx.globalAlpha = .8;
      ribbon(ctx, steps, time, -13, 13, 5, '#ff5a2b');
      ribbon(ctx, steps, time, -9, 9, 5, '#ffab2e');
      ctx.globalAlpha = 1;
      ribbon(ctx, steps, time, -4.5, 4.5, 5, '#fff3b0');
    } else if (id === 'trail_headliner') {
      for (const [from, color] of [[-11, '#ff5a36'], [6, '#1fd8d0']] as const) {
        ctx.globalAlpha = .35;
        ribbon(ctx, steps, time, from - 2, from + 7, 4, color);
        ctx.globalAlpha = 1;
        ribbon(ctx, steps, time, from, from + 5, 4, color);
        ribbon(ctx, steps, time, from + 1.7, from + 3.3, 4, '#fffdf0');
      }
    } else if (id === 'trail_lightning') {
      ctx.globalAlpha = .22;
      ribbon(ctx, steps, time, -15, 15, 4, '#5cc8ff');
      ctx.globalAlpha = .85;
      ribbon(ctx, steps, time, -7, 7, 4, '#2f7dff');
      ribbon(ctx, steps, time, -3.4, 3.4, 4, '#b8f6ff');
      ctx.globalAlpha = 1;
    }
    const piece = trailPiece(id);
    for (const step of steps) {
      const age = (time - step.t) / LIFE;
      if (age < 0 || age > 1) continue;
      const a = scatter(step.n), b = scatter(step.n + 500);
      const rainbow = id === 'trail_rainbow', comet = id === 'trail_comet';
      if (step.n % (piece?.every ?? (rainbow ? 3 : 1))) continue;
      ctx.save();
      try {
        const rise = piece ? piece.rise * age : id === 'trail_petals' ? 5 * age : (rainbow ? 8 : 20) * age;
        ctx.translate(step.x + (a - .5) * (comet || rainbow ? 26 : 20) + Math.sin(time * 4 + step.n) * 2,
          step.y + (b - .5) * 12 - 4 - rise);
        ctx.globalAlpha *= unit((1 - age) * 1.7);
        const light = trailLight[id];
        if (light && step.n % 2 === 0) glowDot(ctx, 0, 0, 15, light, .6);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.1;
        const size = (.7 + b * .5) * (1 - age * .35);
        if (piece) {
          piece.draw(ctx, { n: step.n, a, b, age, size, time });
        } else if (id === 'trail_bubbles') {
          ctx.beginPath();
          ctx.arc(0, 0, 5 * size, 0, Math.PI * 2);
          ctx.fillStyle = '#d9faffb8';
          ctx.fill();
          ctx.strokeStyle = '#2f8fb4';
          ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.beginPath();
          ctx.arc(-1.6 * size, -1.8 * size, 1.3 * size, 0, Math.PI * 2);
          ctx.fill();
        } else if (id === 'trail_petals') {
          ctx.rotate(a * 6.3 + age * 2.4);
          ctx.beginPath();
          ctx.moveTo(-6 * size, 0);
          ctx.quadraticCurveTo(-1 * size, -5.4 * size, 6 * size, -1.4 * size);
          ctx.lineTo(4.4 * size, 0);
          ctx.lineTo(6 * size, 1.6 * size);
          ctx.quadraticCurveTo(-1 * size, 5 * size, -6 * size, 0);
          ctx.fillStyle = step.n % 3 ? '#ffb3cf' : '#ffe0ea';
          ctx.fill();
          ctx.strokeStyle = '#b3486f';
          ctx.stroke();
        } else if (id === 'trail_hearts') {
          ctx.rotate((a - .5) * .7);
          heart(ctx, 5.4 * size);
          ctx.fillStyle = step.n % 3 ? '#ff4d79' : '#ff9ab8';
          ctx.fill();
          ctx.stroke();
        } else if (comet || rainbow) {
          twinkle(ctx, 0, 0, 1.2, 6 * size, rainbow ? '#fff' : '#ffe27a');
        } else {
          ctx.rotate(a * 2 + time * 1.5);
          star(ctx, 7 * size);
          ctx.fillStyle = step.n % 3 ? '#ffc83d' : '#fff0a8';
          ctx.fill();
          ctx.stroke();
        }
      } finally { ctx.restore(); }
    }
  } finally { ctx.restore(); }
}

/** A curling sample path for the fitting room and item cards. */
export function sampleTrail(time: number, length: number, end: Vec2): TrailStep[] {
  const count = 22;
  const drift = Math.floor(time * 24);
  return Array.from({ length: count }, (_, i) => {
    const back = (count - 1 - i + (time * 24) % 1) / count;
    return { x: end.x - length * back, y: end.y - Math.sin(back * 4.4) * length * .13, t: time - back * LIFE, n: drift + i };
  });
}
