import { record } from './gownArt';
import type { TrailId } from '../types';

type Context = CanvasRenderingContext2D;
const INK = '#321320';
const candy = ['#ff4f7b', '#ffc83d', '#39c98d', '#4db7ff', '#a66bff', '#fffaf0'];

export interface Speck { n: number; a: number; b: number; age: number; size: number; time: number }

function sprinkle(ctx: Context, { n, a, size }: Speck) {
  ctx.rotate(a * 6.3);
  ctx.lineCap = 'round';
  for (const [color, width] of [[INK, 5.4], [candy[n % 6], 3.4]] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width * size;
    ctx.beginPath();
    ctx.moveTo(-3.4 * size, 0);
    ctx.lineTo(3.4 * size, 0);
    ctx.stroke();
  }
}

function note(ctx: Context, { n, a, size, time }: Speck) {
  ctx.rotate((a - .5) * .5 + Math.sin(time * 5 + n) * .18);
  ctx.scale(size * 1.25, size * 1.25);
  const turn = n / 2;
  const pair = turn % 2;
  const fill = ['#ff4f7b', '#2f9fe0', '#ffc83d', '#8a4fe0'][turn % 4];
  ctx.lineCap = 'round';
  for (const [color, stem, grow] of [[INK, 3.4, 1], [fill, 1.6, 0]] as const) {
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.lineWidth = stem;
    ctx.beginPath();
    if (pair) ctx.stroke(new Path2D('M-2 4V-6L6 -8V2M-2 -4.4L6 -6.4'));
    else ctx.stroke(new Path2D('M1.6 4V-7Q3 -4 6 -3'));
    for (const [x, y] of pair ? [[-4, 4.2], [4, 2.2]] : [[-.6, 4.2]]) {
      ctx.beginPath();
      ctx.ellipse(x, y, 2.7 + grow, 2.1 + grow, -.35, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function flake(ctx: Context, { a, size, time }: Speck) {
  ctx.rotate(a * 6.3 + time * .8);
  ctx.lineCap = 'round';
  const r = 7.6 * size;
  for (const [color, width] of [['#2f6fb8', 3], ['#f4fcff', 1.5]] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const x = Math.cos(i * Math.PI / 3), y = Math.sin(i * Math.PI / 3);
      ctx.moveTo(0, 0);
      ctx.lineTo(x * r, y * r);
      ctx.moveTo((x * .6 - y * .3) * r, (y * .6 + x * .3) * r);
      ctx.lineTo(x * .42 * r, y * .42 * r);
      ctx.lineTo((x * .6 + y * .3) * r, (y * .6 - x * .3) * r);
    }
    ctx.stroke();
  }
}

function flutter(ctx: Context, { n, a, size, time }: Speck) {
  ctx.rotate((a - .5) * 1.1);
  const beat = .35 + .65 * Math.abs(Math.sin(time * 9 + n));
  const [wing, tip] = [['#4db7ff', '#c9f1ff'], ['#ff7ab8', '#ffe0ef'], ['#ffc83d', '#fff3b8']][Math.floor(a * 3)];
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = INK;
  for (const s of [-1, 1]) {
    ctx.save();
    try {
      ctx.scale(s * beat * size * 1.35, size * 1.35);
      ctx.fillStyle = wing;
      const lobes = new Path2D('M0 0C2 -9 9 -10 9 -5C9 -1 4 0 0 0C5 0 7 3 6 5.5C4 8 1 5 0 0Z');
      ctx.fill(lobes);
      ctx.stroke(lobes);
      ctx.fillStyle = tip;
      ctx.beginPath();
      ctx.arc(6, -5, 1.6, 0, Math.PI * 2);
      ctx.fill();
    } finally { ctx.restore(); }
  }
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -4 * size);
  ctx.lineTo(0, 4.4 * size);
  ctx.stroke();
}

function bolt(ctx: Context, { a, b, age, time, n }: Speck) {
  // Each bolt flickers, then dies quickly.
  if (Math.sin(time * 38 + n * 2.3) < -.55) return;
  const r = 7 + b * 4;
  ctx.rotate((a - .5) * 1.5);
  ctx.beginPath();
  for (const [x, y] of [[.2, -1.25], [-.62, .12], [-.08, .12], [-.3, 1.2], [.62, -.24], [.06, -.24], [.5, -1.25]]) ctx.lineTo(x * r, y * r * (1 - age * .25));
  ctx.closePath();
  ctx.fillStyle = n % 3 ? '#fff27a' : '#b8f6ff';
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = INK;
  ctx.fill();
  ctx.stroke();
}

function burst(ctx: Context, { n, a, age }: Speck) {
  const [deep, bright] = [['#d3104f', '#ff7aa2'], ['#d97800', '#ffe04a'], ['#0a6fd0', '#7fe6ff'], ['#128a45', '#9dff8f'], ['#7a22d0', '#e2a6ff']][Math.floor(a * 5)];
  const open = 1 - (1 - age) ** 3, far = 4 + open * 24;
  ctx.lineCap = 'round';
  for (let i = 0; i < 12; i++) {
    const turn = i / 12 * Math.PI * 2 + n, reach = i % 2 ? far : far * .68;
    const x = Math.cos(turn), y = Math.sin(turn) * .92;
    // Every spark hangs from the middle first, then lets go and falls.
    const near = reach * Math.max(.12, age * 1.1 - .2), fall = age * age * 6;
    for (const [color, width] of [[deep, 3.4], [bright, 1.7]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width * (1 - age * .45);
      ctx.beginPath();
      ctx.moveTo(x * near, y * near + fall * .5);
      ctx.lineTo(x * reach, y * reach + fall);
      ctx.stroke();
    }
    ctx.fillStyle = '#fffdf0';
    ctx.beginPath();
    ctx.arc(x * reach, y * reach + fall, 1.7 * (1 - age * .5), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#fffdf0';
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(0, 6 * (1 - age * 2.2)), 0, Math.PI * 2);
  ctx.fill();
}

function disc(ctx: Context, { size, time, a, n }: Speck) {
  ctx.rotate((a - .5) * .6);
  record(ctx, 0, 0, 7.4 * size, time * 3 + n, .8);
}

const pieces: Partial<Record<TrailId, { every: number; rise: number; draw: (ctx: Context, speck: Speck) => void }>> = {
  trail_sprinkles: { every: 1, rise: 3, draw: sprinkle },
  trail_notes: { every: 2, rise: 24, draw: note },
  trail_snow: { every: 2, rise: -2, draw: flake },
  trail_butterflies: { every: 2, rise: 30, draw: flutter },
  trail_lightning: { every: 1, rise: 0, draw: bolt },
  trail_fireworks: { every: 4, rise: 34, draw: burst },
  trail_headliner: { every: 3, rise: 12, draw: disc },
};
export const trailPiece = (id: TrailId) => pieces[id];
