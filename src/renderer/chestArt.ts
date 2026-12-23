import { glowDot } from './glow';

type Context = CanvasRenderingContext2D;
const INK = '#2f1026';
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (v: number) => { const t = clamp(v); return t * t * (3 - 2 * t); };
/** Goes a little past the end, then settles. */
const spring = (v: number) => { const t = clamp(v) - 1; return 1 + 2.4 * t * t * t + 1.4 * t * t; };
function scatter(seed: number) {
  const v = Math.sin(seed * 127.1 + 11.7) * 43758.5453;
  return v - Math.floor(v);
}

export type ChestTier = 'coins' | 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
/** The light each prize gives off. It shows from the first glimmer, so the chest never pretends. */
export const TIER_LIGHT: Record<ChestTier, readonly [main: string, pale: string]> = {
  coins: ['#ffc42e', '#fff0a8'], common: ['#ff9f6b', '#ffe3cf'], uncommon: ['#2fd67c', '#c9ffdf'], rare: ['#3aa0ff', '#cbe9ff'],
  epic: ['#b45cff', '#ecd2ff'], legendary: ['#ffb01f', '#fff2b0'],
};
/** Seconds from the tap to the prize. Better prizes take a moment longer, and any tap skips it. */
export const OPENING_SEC: Record<ChestTier, number> = { coins: 2, common: 2.1, uncommon: 2.2, rare: 2.4, epic: 2.7, legendary: 3.1 };
const BURST_BEFORE_END = .8;
const PIECES: Record<ChestTier, number> = { coins: 34, common: 26, uncommon: 34, rare: 46, epic: 64, legendary: 96 };

function rounded(ctx: Context, x: number, y: number, w: number, h: number, r: number | number[]) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
function shades(ctx: Context, x0: number, y0: number, x1: number, y1: number, ...colors: string[]) {
  const fill = ctx.createLinearGradient(x0, y0, x1, y1);
  colors.forEach((color, i) => fill.addColorStop(i / (colors.length - 1), color));
  return fill;
}
function starPath(ctx: Context, x: number, y: number, r: number, turn = 0) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const reach = i % 2 ? r * .5 : r, a = i * Math.PI / 5 + turn;
    ctx.lineTo(x + Math.sin(a) * reach, y - Math.cos(a) * reach);
  }
  ctx.closePath();
}
const GOLD = ['#fff3b8', '#ffcf4d', '#e5901d', '#ffd76a'];

function band(ctx: Context, x: number, y: number, h: number) {
  ctx.fillStyle = shades(ctx, x - 10, 0, x + 10, 0, '#c9740f', ...GOLD.slice(0, 2), '#c9740f');
  rounded(ctx, x - 10, y, 20, h, 3);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.stroke();
}
function rivet(ctx: Context, x: number, y: number) {
  ctx.beginPath();
  ctx.arc(x, y, 3.3, 0, Math.PI * 2);
  ctx.fillStyle = '#fff0b4';
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.stroke();
}

/**
 * The dress-up chest from the front, standing on 0,0 and about 220 wide.
 * `lid` runs from 0, shut, to 1, thrown right back.
 */
export function drawChest(ctx: Context, { lid = 0, light = 0, tier = 'coins', time = 0 }: { lid?: number; light?: number; tier?: ChestTier; time?: number }) {
  const [main, pale] = TIER_LIGHT[tier];
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = INK;
  // The lid turns on a hinge at the back, so from here it flattens and then shows its lining.
  const turn = lid * 1.95, upright = Math.cos(turn), inside = upright < 0;
  const lidAt = -92 - lid * 8;
  if (inside) {
    const tall = 74 * -upright + 8;
    ctx.fillStyle = shades(ctx, 0, lidAt - tall, 0, lidAt, '#7d1636', '#c22a50', '#5f0f2c');
    ctx.beginPath();
    ctx.moveTo(-94, lidAt);
    ctx.bezierCurveTo(-94, lidAt - tall * 1.2, -60, lidAt - tall, 0, lidAt - tall);
    ctx.bezierCurveTo(60, lidAt - tall, 94, lidAt - tall * 1.2, 94, lidAt);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 11;
    ctx.stroke();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#ffc54a';
    ctx.stroke();
    ctx.strokeStyle = INK;
  }
  // The dark inside, and the light that fills it.
  if (lid > .02) {
    ctx.fillStyle = '#3a0c22';
    ctx.beginPath();
    ctx.ellipse(0, -92, 92, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.save();
    ctx.scale(1, .3);
    glowDot(ctx, 0, -306, 120, main, light);
    glowDot(ctx, 0, -306, 78, pale, light);
    ctx.restore();
  }

  // Body: teal enamel, a checkered diner strip and polished gold.
  ctx.fillStyle = shades(ctx, 0, -92, 0, 0, '#3fd0c6', '#149a9b', '#0a6673', '#074a58');
  rounded(ctx, -92, -90, 184, 88, [4, 4, 17, 17]);
  ctx.fill();
  ctx.save();
  ctx.clip();
  for (let i = 0; i < 16; i++) for (let row = 0; row < 2; row++) {
    ctx.fillStyle = (i + row) % 2 ? '#fff7e2' : '#3b1430';
    ctx.fillRect(-92 + i * 11.5, -28 + row * 9, 11.5, 9);
  }
  ctx.fillStyle = shades(ctx, 0, -30, 0, -8, '#ffffff30', '#00000040');
  ctx.fillRect(-92, -28, 184, 18);
  ctx.fillStyle = '#ffffff3d';
  ctx.beginPath();
  ctx.ellipse(-26, -78, 60, 8, -.03, 0, Math.PI * 2);
  ctx.fill();
  if (light) {
    // Light spills down the front from the gap.
    ctx.globalAlpha = light * .6;
    ctx.fillStyle = shades(ctx, 0, -92, 0, -40, main, main + '00');
    ctx.fillRect(-92, -92, 184, 56);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  rounded(ctx, -92, -90, 184, 88, [4, 4, 17, 17]);
  ctx.lineWidth = 5;
  ctx.stroke();
  for (const x of [-60, 60]) {
    band(ctx, x, -90, 88);
    rivet(ctx, x, -78);
    rivet(ctx, x, -40);
  }
  ctx.fillStyle = shades(ctx, 0, -98, 0, -84, ...GOLD);
  rounded(ctx, -97, -97, 194, 12, 5);
  ctx.fill();
  ctx.lineWidth = 3.4;
  ctx.stroke();

  if (!inside) {
    ctx.save();
    ctx.translate(0, lidAt);
    ctx.scale(1 + lid * .06, Math.max(.05, upright));
    const shell = () => {
      ctx.beginPath();
      ctx.moveTo(-97, 0);
      ctx.lineTo(-97, -14);
      ctx.bezierCurveTo(-97, -52, -74, -66, -46, -66);
      ctx.lineTo(46, -66);
      ctx.bezierCurveTo(74, -66, 97, -52, 97, -14);
      ctx.lineTo(97, 0);
      ctx.closePath();
    };
    shell();
    ctx.fillStyle = shades(ctx, 0, -66, 0, 0, '#ff8a86', '#ef3f58', '#c81f48', '#97123a');
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#ffffff66';
    ctx.beginPath();
    ctx.ellipse(-20, -54, 62, 6.5, -.02, 0, Math.PI * 2);
    ctx.fill();
    // A glint crosses the enamel now and then.
    const glint = (time % 3.8) / .9;
    if (glint < 1) {
      ctx.fillStyle = '#ffffff70';
      ctx.beginPath();
      const x = -150 + glint * 300;
      ctx.moveTo(x, 4); ctx.lineTo(x + 24, 4); ctx.lineTo(x + 52, -70); ctx.lineTo(x + 28, -70);
      ctx.fill();
    }
    ctx.restore();
    shell();
    ctx.lineWidth = 5;
    ctx.stroke();
    for (const x of [-60, 60]) {
      band(ctx, x, -64, 62);
      rivet(ctx, x, -50);
      rivet(ctx, x, -20);
    }
    ctx.fillStyle = shades(ctx, 0, -11, 0, 3, ...GOLD);
    rounded(ctx, -100, -10, 200, 12, 5);
    ctx.fill();
    ctx.lineWidth = 3.4;
    ctx.stroke();
    ctx.restore();
  }

  // The star clasp hangs from the lid, and drops onto the front once it opens.
  const drop = smooth(lid * 1.6) * 24;
  glowDot(ctx, 0, -90 + drop, 40, main, light * .9);
  starPath(ctx, 0, -90 + drop, 24);
  ctx.fillStyle = shades(ctx, -14, -112 + drop, 14, -68 + drop, '#fffbe0', '#ffd34d', '#ee9420');
  ctx.fill();
  ctx.lineWidth = 4.6;
  ctx.stroke();
  starPath(ctx, 0, -91 + drop, 12);
  ctx.fillStyle = '#fff8d2';
  ctx.fill();
  ctx.restore();
}

export interface ChestPlace { x: number; y: number; scale: number }

function shadow(ctx: Context, scale: number, strength: number) {
  ctx.save();
  ctx.globalAlpha = strength;
  ctx.fillStyle = '#2a0a20';
  ctx.beginPath();
  ctx.ellipse(0, 2, 104 * scale, 12 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** A chest waiting on the platform. A ready one glimmers and gives a small hop every few seconds. */
export function drawWaiting(ctx: Context, at: ChestPlace, time: number, ready: boolean) {
  const beat = time % 3.4, hop = ready && beat < .7 ? Math.sin(beat / .7 * Math.PI) : 0;
  ctx.save();
  ctx.translate(at.x, at.y);
  shadow(ctx, at.scale, .34 - hop * .1);
  if (ready) glowDot(ctx, 0, -80 * at.scale, 190 * at.scale, '#ffc42e', .5 + .16 * Math.sin(time * 2.2));
  ctx.translate(0, -hop * 13 * at.scale);
  ctx.rotate(Math.sin(beat * 26) * .03 * hop);
  ctx.scale(at.scale, at.scale);
  drawChest(ctx, { light: ready ? .35 + .2 * Math.sin(time * 2.2) : 0, time: ready ? time : 1 });
  if (ready) for (let i = 0; i < 7; i++) {
    const clock = time * .33 + i / 7, p = clock % 1, n = Math.floor(clock) * 7 + i;
    sparkle(ctx, (scatter(n) - .5) * 230, -40 - scatter(n + 50) * 90 - p * 50, 7 * Math.sin(p * Math.PI), '#ffe07a');
  }
  ctx.restore();
}

function sparkle(ctx: Context, x: number, y: number, r: number, color: string) {
  if (r < .4) return;
  glowDot(ctx, x, y, r * 2.2, color, .8);
  ctx.fillStyle = '#fffef4';
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const reach = i % 2 ? r * .22 : r, a = i * Math.PI / 4;
    ctx.lineTo(x + Math.sin(a) * reach, y - Math.cos(a) * reach);
  }
  ctx.fill();
}

function coin(ctx: Context, r: number, turn: number) {
  ctx.scale(Math.max(.18, Math.abs(Math.cos(turn))), 1);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = shades(ctx, 0, -r, 0, r, '#fff0a0', '#ffc533', '#e38a12');
  ctx.fill();
  ctx.strokeStyle = '#8a4708';
  ctx.lineWidth = r * .16;
  ctx.stroke();
  starPath(ctx, 0, 0, r * .52);
  ctx.fillStyle = '#fff6c9';
  ctx.fill();
}

/** Everything thrown out of the chest. `t` is seconds since it burst. */
function fountain(ctx: Context, tier: ChestTier, t: number, scale: number) {
  const [main, pale] = TIER_LIGHT[tier];
  const paper = tier === 'legendary' ? ['#ffc42e', '#ff5f7e', '#38d6c9', '#b46bff', '#fff2b0'] : [main, pale, '#ffd75e', '#ffffff'];
  for (let i = 0; i < PIECES[tier]; i++) {
    const a = scatter(i + 1), b = scatter(i + 301), c = scatter(i + 601), age = t - c * .22;
    const life = 1.5 + b * 1.1;
    if (age < 0 || age > life) continue;
    const speed = (360 + b * 430) * scale, angle = (a - .5) * 1.9, slow = 1 - Math.exp(-age * 2.1);
    const x = Math.sin(angle) * speed * slow * .62, y = -Math.cos(angle) * speed * slow * .62 + 330 * scale * age * age * .5;
    ctx.save();
    ctx.globalAlpha *= clamp((life - age) * 2.4);
    ctx.translate(x + Math.sin(age * 5 + i) * 7 * scale, y - 90 * scale);
    const size = (7 + c * 6) * scale, kind = i % 4;
    if (tier === 'coins' && kind !== 3) coin(ctx, size * 1.35, age * 7 + i);
    else if (kind === 0) sparkle(ctx, 0, 0, size * (1 + .3 * Math.sin(age * 14 + i)), main);
    else if (kind === 1) {
      ctx.rotate(age * 4 + i);
      starPath(ctx, 0, 0, size);
      ctx.fillStyle = paper[i % paper.length];
      ctx.fill();
    } else {
      // Paper turns over as it falls.
      ctx.rotate(i + age * 3 * (a - .5));
      ctx.scale(1, Math.cos(age * 9 + i));
      ctx.fillStyle = paper[(i >> 1) % paper.length];
      ctx.fillRect(-size * .75, -size * .4, size * 1.5, size * .8);
    }
    ctx.restore();
  }
}

function beams(ctx: Context, reach: number, count: number, turn: number, color: string, strength: number) {
  if (strength <= 0) return;
  ctx.save();
  ctx.globalAlpha *= strength;
  const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, reach);
  fill.addColorStop(0, color);
  fill.addColorStop(1, color + '00');
  ctx.fillStyle = fill;
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const a = turn + i * Math.PI * 2 / count, half = Math.PI / count * (.38 + .22 * Math.sin(i * 2.7));
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.sin(a - half) * reach, -Math.cos(a - half) * reach);
    ctx.lineTo(Math.sin(a + half) * reach, -Math.cos(a + half) * reach);
  }
  ctx.fill();
  ctx.restore();
}

/** The whole opening, worked out from the clock alone, so a slow phone skips frames and never the timing. */
export function drawOpening(ctx: Context, width: number, height: number, from: ChestPlace, tier: ChestTier, t: number) {
  const [main, pale] = TIER_LIGHT[tier];
  const end = OPENING_SEC[tier], burst = end - BURST_BEFORE_END, since = t - burst;
  const go = smooth(t / .42);
  const to = { x: width / 2, y: height * .83, scale: Math.min(width * .34 / 220, height * .5 / 180) };
  const scale = from.scale + (to.scale - from.scale) * go;
  const x = from.x + (to.x - from.x) * go, y = from.y + (to.y - from.y) * go - Math.sin(go * Math.PI) * height * .08;
  const charge = clamp((t - .4) / (burst - .4));

  // The house lights go down.
  ctx.save();
  ctx.globalAlpha = go;
  const room = ctx.createRadialGradient(width / 2, height * .6, 0, width / 2, height * .6, width * .7);
  room.addColorStop(0, '#5b2352');
  room.addColorStop(.5, '#2b1238');
  room.addColorStop(1, '#0d0a20');
  ctx.fillStyle = room;
  ctx.fillRect(0, 0, width, height);
  // Two spotlights swing in and meet on the chest.
  for (const side of [-1, 1]) {
    const swing = side * (1 - smooth(t / .8)) * width * .3;
    ctx.globalAlpha = go * .2;
    ctx.fillStyle = shades(ctx, 0, 0, 0, to.y, '#fff3c8', '#fff3c810');
    ctx.beginPath();
    ctx.moveTo(width / 2 + side * width * .34 - 8, -10);
    ctx.lineTo(width / 2 + side * width * .34 + 8, -10);
    ctx.lineTo(to.x + swing + 118 * scale, to.y + 6);
    ctx.lineTo(to.x + swing - 118 * scale, to.y + 6);
    ctx.fill();
  }
  ctx.globalAlpha = go * .5;
  ctx.fillStyle = '#ffe9b4';
  ctx.beginPath();
  ctx.ellipse(to.x, to.y + 2, 150 * scale, 19 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(x, y);
  const open = since > 0 ? spring(since / .42) : 0;
  const heart = -92 * scale;
  // Rays grow behind the chest as it fills, then sweep the room.
  ctx.save();
  ctx.translate(0, heart);
  if (since > 0) {
    beams(ctx, Math.hypot(width, height) * smooth(since / .3), 12, t * .5, main, .55);
    beams(ctx, Math.hypot(width, height) * .7 * smooth(since / .3), 9, -t * .35, pale, .4);
  } else beams(ctx, 260 * scale * charge, 12, t * .5, main, .5 * charge);
  glowDot(ctx, 0, 0, (150 + 130 * charge + (since > 0 ? 110 : 0)) * scale, main, .3 + .6 * charge);
  ctx.restore();

  // Lights are drawn in from the room. They arrive faster as it fills.
  if (since < 0 && t > .4) for (let i = 0; i < 18; i++) {
    const clock = t * (.8 + charge) + i / 18, p = clock % 1, n = Math.floor(clock) * 18 + i;
    const a = scatter(n) * Math.PI * 2, far = (1 - p) ** 1.5 * 230 * scale;
    sparkle(ctx, Math.sin(a) * far, heart - Math.cos(a) * far * .8, 8 * scale * Math.sin(p * Math.PI), main);
  }

  // Three hops, each bigger and closer to the last.
  let jump = 0, squash = 0;
  const span = burst - .5;
  for (const [at, long, size] of [[.05, .24, .5], [.4, .22, .75], [.68, .24, 1]] as const) {
    const p = (t - .5 - at * span) / (long * span);
    if (p > 0 && p < 1) jump = Math.sin(p * Math.PI) * size;
    if (p >= 1 && p < 1.35) squash = Math.sin((p - 1) / .35 * Math.PI) * .09 * size;
  }
  if (since < 0 && since > -.16) squash = .17 * smooth((since + .16) / .16);
  if (since >= 0) squash = -.2 * Math.exp(-since * 9) * Math.cos(since * 22);
  const shake = since < 0 ? Math.sin(t * 58) * .035 * charge * charge : 0;
  shadow(ctx, scale, .5 - .2 * jump);
  ctx.save();
  ctx.translate(0, -jump * 26 * scale);
  ctx.rotate(shake + (jump ? Math.sin(t * 24) * .05 * jump : 0));
  ctx.scale(scale * (1 + squash), scale * (1 - squash));
  drawChest(ctx, { lid: open, light: since > 0 ? 1 : charge, tier, time: 2 });
  ctx.restore();

  if (since > 0) {
    // A shock ring, a column of light and the prize rising out as a star.
    const ring = clamp(since / .5);
    ctx.save();
    ctx.translate(0, heart);
    ctx.globalAlpha = 1 - ring;
    ctx.lineWidth = 16 * scale * (1 - ring) + 1;
    ctx.strokeStyle = pale;
    ctx.beginPath();
    ctx.ellipse(0, 0, 330 * scale * smooth(ring), 190 * scale * smooth(ring), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    fountain(ctx, tier, since, scale);
    const rise = smooth(since / .6), up = heart - 118 * scale * rise, size = 34 * scale * spring(since / .4);
    glowDot(ctx, 0, up, size * 4.4, main, .95);
    glowDot(ctx, 0, up, size * 2.4, '#ffffff', .95);
    ctx.save();
    ctx.translate(0, up);
    if (tier === 'coins') coin(ctx, size, since * 7);
    else {
      starPath(ctx, 0, 0, size, Math.sin(since * 6) * .24);
      ctx.fillStyle = shades(ctx, 0, -size, 0, size, '#ffffff', pale, main);
      ctx.fill();
      ctx.lineWidth = 4 * scale;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
  // One soft flash as it opens and a wash of light into the reveal. Never a strobe.
  const flash = since > 0 ? Math.max(.6 * (1 - since / .3), clamp((since - .56) / .24)) : 0;
  if (flash > 0) {
    ctx.save();
    ctx.globalAlpha = clamp(flash);
    ctx.fillStyle = '#fff8e4';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}

/** Confetti over the prize, then a few lights that stay with the rarest ones. */
export function drawReveal(ctx: Context, width: number, height: number, at: ChestPlace, tier: ChestTier, t: number) {
  if (t < .4) {
    ctx.save();
    ctx.globalAlpha = 1 - smooth(t / .4);
    ctx.fillStyle = '#fff8e4';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
  const [main, pale] = TIER_LIGHT[tier];
  const paper = tier === 'legendary' ? ['#ffc42e', '#ff5f7e', '#38d6c9', '#b46bff'] : [main, pale, '#ffd75e'];
  const unit = Math.max(.6, height / 400), count = PIECES[tier] * .7;
  for (let i = 0; i < count; i++) {
    const a = scatter(i + 41), b = scatter(i + 141), age = t - b * 1.1, fall = age * (85 + a * 75) * unit;
    if (age < 0 || fall > height + 30) continue;
    ctx.save();
    ctx.globalAlpha = clamp((height - fall) / 60) * .95;
    ctx.translate(scatter(i + 241) * width + Math.sin(age * 2.4 + i) * 16, fall - 14);
    ctx.rotate(i + age * 2 * (a - .5));
    ctx.scale(1, Math.cos(age * 6 + i));
    ctx.fillStyle = paper[i % paper.length];
    const size = (5 + b * 5) * unit;
    if (i % 3) ctx.fillRect(-size * .8, -size * .4, size * 1.6, size * .8);
    else { starPath(ctx, 0, 0, size); ctx.fill(); }
    ctx.restore();
  }
  const stay = tier === 'legendary' ? 9 : tier === 'epic' ? 6 : tier === 'rare' ? 4 : 0;
  for (let i = 0; i < stay; i++) {
    const clock = t * .4 + i / stay, p = clock % 1, n = Math.floor(clock) * stay + i;
    sparkle(ctx, at.x + (scatter(n) - .5) * 210 * at.scale * 1.25, at.y - (20 + scatter(n + 70) * 210) * at.scale * 1.1, 8 * at.scale * Math.sin(p * Math.PI), main);
  }
}
/** Seconds after which a reveal has nothing left to move, for prizes with no lasting lights. */
export const REVEAL_ENDS = 7;
