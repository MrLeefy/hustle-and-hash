import type { StyleId } from '../types';
import { glowDot } from './glow';

type Context = CanvasRenderingContext2D;
export type GownView = 'front' | 'side' | 'back';

interface Skirt {
  cloth: [top: string, middle: string, hem: string];
  fold: string;
  glow: string;
  trim: string;
  sash: string;
  gem: string;
}

/** The grandest gowns swap the diner apron for a full skirt of their own. */
const skirts: Partial<Record<StyleId, Skirt>> = {
  gown_gold: { cloth: ['#d98706', '#ffc62b', '#ffe78c'], fold: '#a85a04', glow: '#fff6c4', trim: '#fffbe4', sash: '#c3163f', gem: '#ff5470' },
  gown_galaxy: { cloth: ['#120f4e', '#4a1f9c', '#e0409f'], fold: '#0a0a38', glow: '#8a5cff', trim: '#8cf4ff', sash: '#8cf4ff', gem: '#ffffff' },
  gown_sweetheart: { cloth: ['#d42455', '#ff6f98', '#ffc3d3'], fold: '#a6143f', glow: '#ffe3ea', trim: '#fffaf5', sash: '#fffaf5', gem: '#e01c4c' },
  gown_peacock: { cloth: ['#075d73', '#0a8f8c', '#12b58d'], fold: '#063f5c', glow: '#5be3b4', trim: '#ffd15c', sash: '#ffd15c', gem: '#2f5fe0' },
  gown_moonlight: { cloth: ['#93a7d6', '#dbe5fb', '#ffffff'], fold: '#7488bf', glow: '#ffffff', trim: '#fffdf4', sash: '#5d6fb0', gem: '#eaf2ff' },
  gown_headliner: { cloth: ['#1a1424', '#2c2240', '#3b2a55'], fold: '#07050c', glow: '#8f86b8', trim: '#5ff5ea', sash: '#ff6a3d', gem: '#5ff5ea' },
};

const WAIST = -41.5, HEM = -13.5;

function dot(ctx: Context, x: number, y: number, r: number, fill: string) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function spark(ctx: Context, x: number, y: number, r: number, fill = '#fff') {
  if (r < .3) return;
  ctx.fillStyle = fill;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const reach = i % 2 ? r * .26 : r;
    ctx.lineTo(x + Math.sin(i * Math.PI / 4) * reach, y - Math.cos(i * Math.PI / 4) * reach);
  }
  ctx.fill();
}

function heart(ctx: Context, x: number, y: number, r: number, fill: string) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(x, y + r);
  ctx.bezierCurveTo(x - r * 2.1, y - r * .5, x - r * .8, y - r * 1.5, x, y - r * .5);
  ctx.bezierCurveTo(x + r * .8, y - r * 1.5, x + r * 2.1, y - r * .5, x, y + r);
  ctx.fill();
}

function pattern(ctx: Context, id: StyleId, at: (u: number, v: number) => [number, number], time: number) {
  if (id === 'gown_galaxy') {
    const [cx, cy] = at(.12, .62);
    for (const [color, width, turn] of [['#ff8fe0', 2.6, 0], ['#8cf4ff', 2, Math.PI]] as const) {
      ctx.strokeStyle = color;
      ctx.lineCap = 'round';
      for (let k = 0; k < 9; k++) {
        const a = k * .42, r = 1.5 + k * 1.5;
        ctx.globalAlpha = 1 - k * .085;
        ctx.lineWidth = width * (1 - k * .07);
        ctx.beginPath();
        for (let j = 0; j < 4; j++) {
          const b = a + j * .15 + turn + time * .35, q = r + j * .5;
          ctx.lineTo(cx + Math.cos(b) * q * 1.3, cy + Math.sin(b) * q * .7);
        }
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    dot(ctx, cx, cy, 2.2, '#fffbe0');
    for (let i = 0; i < 26; i++) {
      const [x, y] = at((i * .755 % 1 * 2 - 1) * .92, .1 + (i * .57 % 1) * .84);
      dot(ctx, x, y, i % 4 ? .6 : 1, i % 3 ? '#fff' : '#ffe9a0');
    }
    return;
  }
  if (id === 'gown_gold') {
    // A band of light rolls around the pleats.
    const roll = (time * .32 % 1) * 3 - 1.5;
    for (let i = -4; i <= 4; i++) {
      const u = i / 4.5, near = Math.max(0, 1 - Math.abs(u - roll) * 2);
      const [ax, ay] = at(u * .8, .05), [bx, by] = at(u, .98), [cx, cy] = at(u + .1, .98);
      ctx.fillStyle = near > 0 ? '#fffdf0' : '#fff0a6';
      ctx.globalAlpha = .75 + near * .25;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.lineTo(cx, cy);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#c3163f';
    for (let i = -4; i <= 4; i++) {
      const [x, y] = at(i / 4.4, .8);
      ctx.beginPath();
      ctx.moveTo(x, y - 1.9);
      ctx.lineTo(x + 1.4, y);
      ctx.lineTo(x, y + 1.9);
      ctx.lineTo(x - 1.4, y);
      ctx.fill();
    }
    return;
  }
  if (id === 'gown_peacock') {
    for (const [v, count, size] of [[.92, 6, 1], [.62, 5, .86], [.34, 3, .7]] as const) {
      for (let i = 0; i < count; i++) {
        const [x, y] = at((i / (count - 1) * 2 - 1) * .86, v);
        ctx.save();
        try {
          ctx.translate(x, y - 2);
          ctx.scale(size, size);
          for (const [r, color] of [[4.7, '#0b4d63'], [4, '#54d98f'], [2.9, '#ffd15c'], [2, '#1b63d8'], [.95, '#0b1f5c']] as const) {
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.ellipse(0, 0, r * .82, r, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        } finally { ctx.restore(); }
      }
    }
    return;
  }
  if (id === 'gown_headliner') {
    record(ctx, ...at(-.04, .6), 12.4, time);
    // Two neon tubes run down each side, like the lights on a jukebox.
    for (const [u, tube, glow] of [[-.8, '#ff6a3d', '#ff8f5c'], [-.62, '#5ff5ea', '#1fc9c4'], [.6, '#5ff5ea', '#1fc9c4'], [.78, '#ff6a3d', '#ff8f5c']] as const) {
      const hum = .8 + .2 * Math.sin(time * 3 + u * 9);
      for (const [color, width, alpha] of [[glow, 5, .3 * hum], [tube, 2.3, 1], ['#fffdf4', .8, hum]] as const) {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(...at(u * .9, .08));
        ctx.quadraticCurveTo(...at(u, .5), ...at(u, .9));
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    return;
  }
  // Swags of pearls or lace, one below the other.
  const love = id === 'gown_sweetheart';
  const rows = love ? [.3, .66] : [.3, .56, .82];
  for (const v of rows) {
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = at(i / 2 - 1, v), [bx, by] = at((i + 1) / 2 - 1, v);
      const mx = (ax + bx) / 2, my = (ay + by) / 2 + (love ? 5 : 6);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.quadraticCurveTo(mx, my, bx, by);
      if (love) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#fffaf5';
        ctx.stroke();
      } else {
        for (let k = 0; k <= 5; k++) {
          const t = k / 5, q = 1 - t;
          dot(ctx, q * q * ax + 2 * q * t * mx + t * t * bx, q * q * ay + 2 * q * t * my + t * t * by, 1, '#6f82ba');
          dot(ctx, q * q * ax + 2 * q * t * mx + t * t * bx - .2, q * q * ay + 2 * q * t * my + t * t * by - .25, .78, '#ffffff');
        }
      }
    }
    if (love) for (let i = 1; i < 4; i++) {
      const [x, y] = at(i / 2 - 1, v);
      heart(ctx, x, y + .4, 3.1, '#fffaf5');
      heart(ctx, x, y + .4, 2.3, '#d3133f');
    }
  }
}

/** A record with turning shine and a bright label. */
export function record(ctx: Context, x: number, y: number, r: number, turn: number, tilt = .92) {
  ctx.save();
  try {
    ctx.translate(x, y);
    ctx.scale(1, tilt);
    dot(ctx, 0, 0, r + .9, '#5ff5ea');
    dot(ctx, 0, 0, r, '#0c0912');
    ctx.strokeStyle = '#5b5075';
    ctx.lineWidth = r * .035;
    for (const ring of [.92, .82, .72, .62, .52]) {
      ctx.beginPath();
      ctx.arc(0, 0, r * ring, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    for (const side of [0, Math.PI]) {
      const a = side + .7 + Math.sin(turn * 1.4) * .5;
      ctx.globalAlpha = .34;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r * .95, a - .24, a + .24);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    dot(ctx, 0, 0, r * .4, '#ff6a3d');
    dot(ctx, 0, 0, r * .27, '#ffd15c');
    ctx.rotate(turn * 2);
    ctx.fillStyle = '#c3163f';
    ctx.fillRect(-r * .2, -r * .05, r * .13, r * .1);
    ctx.fillRect(r * .07, -r * .05, r * .13, r * .1);
    dot(ctx, 0, 0, r * .06, '#321320');
  } finally { ctx.restore(); }
}

export const hasFullSkirt = (id: StyleId | undefined) => !!id && !!skirts[id];

/** The grandest gowns light the air around the hem. */
const gownLight: Partial<Record<StyleId, readonly [floor: string, ...motes: string[]]>> = {
  gown_gold: ['#ffc02e', '#ffd75e', '#fff3b0'], gown_galaxy: ['#8a4dff', '#8cf4ff', '#ff8be0'], gown_headliner: ['#22e8dc', '#5ff5ea', '#ff8f5c'],
  gown_sweetheart: ['#ff6f98', '#ff9ab8', '#ffe3ea'], gown_moonlight: ['#a9c2ff', '#ffffff', '#cfdcff'], gown_peacock: ['#1fd6a8', '#5be3b4', '#ffd15c'],
};

/** Lights circle the skirt. Half are drawn before it and half after, so they pass behind her. */
function orbit(ctx: Context, colors: readonly string[], time: number, middle: number, front: boolean) {
  for (let i = 0; i < 7; i++) {
    const turn = time * .8 + i * Math.PI * 2 / 7, near = Math.sin(turn);
    if ((near >= 0) !== front) continue;
    const x = middle + Math.cos(turn) * 27, y = HEM - 9 + near * 6 - 7 * (.5 + .5 * Math.sin(time * 1.3 + i * 2.4));
    const strength = .5 + .5 * Math.sin(time * 3 + i * 1.9);
    glowDot(ctx, x, y, 5.2 + near, colors[i % colors.length], .35 + .5 * strength);
    spark(ctx, x, y, 1.4 + 1.7 * strength);
  }
}

/** Drawn over the costume, before her arms. The feet are at 0. */
export function drawSkirt(ctx: Context, id: StyleId | undefined, time: number, phase: number, moving: boolean, view: GownView) {
  const look = id && skirts[id];
  if (!look) return;
  const sway = Math.sin(time * 2.2) * .7 + (moving ? Math.sin(phase) * 2.2 : 0);
  const side = view === 'side';
  const back = side ? -3.5 - (moving ? 3 : 0) : 0;
  const wide = side ? 21.5 : 22.5, middle = side ? 1.5 : 0;
  // u runs across the skirt from -1 to 1, v from her waist to the hem.
  const at = (u: number, v: number): [number, number] => {
    const reach = 8.6 + (wide - 8.6) * Math.sin(Math.min(1, v) * Math.PI / 2) ** .82;
    return [middle + u * reach + (back + sway) * v * v, WAIST + (HEM - WAIST) * v + (1 - u * u) * 2.6 * v];
  };
  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const outline = () => {
      ctx.beginPath();
      for (let i = 0; i <= 8; i++) ctx.lineTo(...at(-1, i / 8));
      for (let i = 0; i < 6; i++) {
        const [x, y] = at((i + 1) / 3 - 1, 1), [mx, my] = at((i + .5) / 3 - 1, 1);
        ctx.quadraticCurveTo(mx, my + 2.6, x, y);
      }
      for (let i = 8; i >= 0; i--) ctx.lineTo(...at(1, i / 8));
      ctx.closePath();
    };
    const light = gownLight[id];
    if (light) {
      ctx.save();
      ctx.translate(middle, HEM + 3);
      ctx.scale(1, .5);
      glowDot(ctx, 0, 0, 40, light[0], .36 + .08 * Math.sin(time * 1.9));
      ctx.restore();
      orbit(ctx, light.slice(1), time, middle, false);
    }
    const cloth = ctx.createLinearGradient(0, WAIST, 0, HEM + 2);
    look.cloth.forEach((color, i) => cloth.addColorStop(i / 2, color));
    outline();
    ctx.fillStyle = cloth;
    ctx.fill();
    ctx.save();
    try {
      outline();
      ctx.clip();
      for (let i = 0; i < 6; i++) {
        const u = i / 3 - 1, dark = i % 2 === 0;
        ctx.globalAlpha = dark ? .42 : .3;
        ctx.fillStyle = dark ? look.fold : look.glow;
        ctx.beginPath();
        ctx.moveTo(...at(u + .12, 0));
        ctx.quadraticCurveTo(...at(u + .02, .5), ...at(u, 1.15));
        ctx.lineTo(...at(u + .2, 1.15));
        ctx.quadraticCurveTo(...at(u + .16, .5), ...at(u + .12, 0));
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      pattern(ctx, id, at, time);
      // The edge away from the light turns into shadow.
      ctx.globalAlpha = .34;
      ctx.fillStyle = look.fold;
      ctx.beginPath();
      for (let i = 0; i <= 8; i++) ctx.lineTo(...at(1.05, i / 8));
      ctx.lineTo(...at(.72, 1.1));
      ctx.quadraticCurveTo(...at(.86, .5), ...at(.7, 0));
      ctx.fill();
    } finally { ctx.restore(); }
    ctx.beginPath();
    ctx.moveTo(...at(-.98, .97));
    for (let i = 0; i < 6; i++) {
      const [x, y] = at((i + 1) / 3 - 1, .97), [mx, my] = at((i + .5) / 3 - 1, .97);
      ctx.quadraticCurveTo(mx, my + 2.4, x, y);
    }
    ctx.lineWidth = 2;
    ctx.strokeStyle = look.trim;
    ctx.stroke();
    outline();
    ctx.lineWidth = 1.7;
    ctx.strokeStyle = '#321320';
    ctx.stroke();
    sash(ctx, look, view, middle);
    if (id !== 'gown_sweetheart') {
      for (const [i, [u, v]] of ([[-.7, .75], [.45, .4], [.15, .92], [-.3, .3]] as const).entries()) {
        spark(ctx, ...at(u, v), Math.max(0, Math.sin(time * 2.4 + i * 1.8)) ** 3 * 4.6);
      }
    }
    if (light) orbit(ctx, light.slice(1), time, middle, true);
  } finally { ctx.restore(); }
}

function sash(ctx: Context, look: Skirt, view: GownView, middle: number) {
  ctx.fillStyle = look.sash;
  ctx.strokeStyle = '#321320';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(middle - 9.4, WAIST - 2.2);
  ctx.quadraticCurveTo(middle, WAIST + .4, middle + 9.4, WAIST - 2.2);
  ctx.lineTo(middle + 9.6, WAIST + 1.8);
  ctx.quadraticCurveTo(middle, WAIST + 4.6, middle - 9.6, WAIST + 1.8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  const x = view === 'side' ? middle - 8 : 0, y = WAIST + 1;
  if (view !== 'front') {
    // The bow ties at the back.
    const size = view === 'back' ? 1 : .8;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + s * 3 * size, y + 8 * size, x + s * 5.5 * size, y + 14 * size);
      ctx.lineTo(x + s * 1.2 * size, y + 12.4 * size);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x + s * 4 * size, y - 7 * size, x + s * 12 * size, y - 6 * size, x + s * 10.5 * size, y + .5);
      ctx.bezierCurveTo(x + s * 11 * size, y + 5.5 * size, x + s * 4 * size, y + 4.5 * size, x, y);
      ctx.fill();
      ctx.stroke();
    }
  }
  const gx = view === 'side' ? middle + 5.5 : 0;
  ctx.fillStyle = look.gem;
  ctx.beginPath();
  ctx.ellipse(view === 'side' ? x : gx, y, 2.7, 2.3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  dot(ctx, (view === 'side' ? x : gx) - .8, y - .7, .7, '#fff');
}
