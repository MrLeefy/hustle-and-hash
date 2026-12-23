import type { WingsId } from '../types';

type Context = CanvasRenderingContext2D;
type Point = readonly [number, number];
const INK = '#321320';

function shape(ctx: Context, path: string, fill: string | CanvasGradient, line = 1.5, ink = INK) {
  const p = new Path2D(path);
  ctx.fillStyle = fill;
  ctx.fill(p);
  ctx.strokeStyle = ink;
  ctx.lineWidth = line;
  ctx.stroke(p);
}

function fade(ctx: Context, from: Point, to: Point, ...tones: string[]) {
  const color = ctx.createLinearGradient(...from, ...to);
  tones.forEach((tone, i) => color.addColorStop(i / (tones.length - 1), tone));
  return color;
}

function leaf(ctx: Context) {
  shape(ctx, 'M0 1C8 -2 25 2 30 15C20 22 5 17 0 1Z', fade(ctx, [0, 0], [30, 16], '#1f8f55', '#6ed36a'));
  shape(ctx, 'M0 0C0 -17 13 -35 38 -38C41 -18 26 2 0 0Z', fade(ctx, [0, 0], [36, -36], '#15804d', '#4fc566', '#c4f27c'));
  ctx.strokeStyle = '#e9ffc4';
  ctx.lineWidth = 1.3;
  ctx.stroke(new Path2D('M2 -1C12 -10 23 -22 35 -35M9 -8L11 -21M9 -8L23 -8M17 -16L19 -29M17 -16L31 -18M3 2C11 7 19 11 27 14'));
}

// Dark veins stay between the panes, the way lead holds stained glass.
function butterfly(ctx: Context) {
  const vein = '#2a1022';
  shape(ctx, 'M0 1C14 -3 33 3 36 14C38 25 30 34 22 31C12 28 5 15 0 1Z', vein, 1.4);
  shape(ctx, 'M0 0C1 -20 16 -45 44 -46C52 -45 50 -28 41 -14C31 -2 12 3 0 0Z', vein, 1.4);
  const top = fade(ctx, [0, 0], [46, -44], '#ffd23f', '#ff8a1e', '#f2421b');
  const low = fade(ctx, [0, 0], [32, 28], '#ffdf5e', '#ff9a24', '#ff5a3c');
  ctx.fillStyle = top;
  for (const pane of ['M4 -4C6 -17 14 -30 25 -36C22 -24 14 -11 4 -4Z', 'M7 -4C17 -13 24 -24 28 -37C33 -40 38 -41 41 -41C38 -28 24 -11 7 -4Z',
    'M12 -3C25 -9 36 -21 42 -33C46 -31 42 -20 36 -13C30 -6 20 -2 12 -3Z']) ctx.fill(new Path2D(pane));
  ctx.fillStyle = low;
  for (const pane of ['M5 3C14 1 26 3 31 10C23 11 12 8 5 3Z', 'M6 6C15 11 24 13 32 13C34 19 31 22 28 23C19 20 11 14 6 6Z', 'M8 11C14 18 20 22 26 25C24 29 20 27 17 25C13 22 10 17 8 11Z']) ctx.fill(new Path2D(pane));
  ctx.fillStyle = '#fff8e2';
  for (const [x, y, r] of [[45.5, -42, 1.5], [46.4, -36, 1.3], [45.6, -30, 1.2], [42.6, -23, 1.2], [38, -15.5, 1.1], [35.2, 15, 1.2], [34, 21, 1.3], [30.5, 27, 1.3], [24.5, 29.4, 1.1]]) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

const palms = {
  wings_dragon: { skin: ['#0a7a5c', '#3cc98a', '#e8ff8a'], bone: '#0f8a63', edge: '#ffd15c', claw: '#fff2c4' },
  wings_bat: { skin: ['#2a1160', '#7431d8', '#f48cff'], bone: '#2b124f', edge: '#f0a8ff', claw: '#ffe27a' },
} as const;

function membrane(ctx: Context, id: 'wings_dragon' | 'wings_bat') {
  const { skin, bone, edge, claw } = palms[id];
  const bat = id === 'wings_bat';
  const wrist: Point = bat ? [17, -37] : [18, -34];
  const tips: Point[] = bat ? [[50, -40], [49, -10], [35, 14], [15, 24]] : [[49, -43], [48, -14], [37, 10], [17, 21]];
  const web = new Path2D();
  web.moveTo(0, 0);
  web.quadraticCurveTo(5, -24, wrist[0], wrist[1]);
  web.quadraticCurveTo(34, wrist[1] - 8, tips[0][0], tips[0][1]);
  tips.slice(1).concat([[0, 9]]).forEach(([x, y], i) => {
    const [a, b] = tips[i];
    // Each web sags towards the wrist between two fingers.
    web.quadraticCurveTo((a + x) / 2 * .72 + wrist[0] * .28, (b + y) / 2 * .72 + wrist[1] * .28 + 3, x, y);
  });
  web.closePath();
  const glow = ctx.createRadialGradient(wrist[0] - 2, wrist[1] + 4, 3, wrist[0], wrist[1] + 8, 47);
  skin.forEach((tone, i) => glow.addColorStop([.05, .5, 1][i], tone));
  ctx.fillStyle = glow;
  ctx.fill(web);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.4;
  ctx.stroke(web);
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.2;
  ctx.stroke(web);
  for (const [color, width] of [[INK, 4.6], [bone, 2.6]] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (const [x, y] of tips) {
      ctx.moveTo(...wrist);
      ctx.quadraticCurveTo((wrist[0] + x) / 2 + 3, (wrist[1] + y) / 2 - 4, x, y);
    }
    ctx.moveTo(0, 2);
    ctx.quadraticCurveTo(5, -22, ...wrist);
    ctx.stroke();
  }
  shape(ctx, `M${wrist[0] - 3} ${wrist[1] + 1}Q${wrist[0] - 5} ${wrist[1] - 7} ${wrist[0] + 2} ${wrist[1] - 10}Q${wrist[0] + 1} ${wrist[1] - 4} ${wrist[0] + 3} ${wrist[1]}Z`, claw, 1.1);
}

function frost(ctx: Context) {
  const crystal = (angle: number, length: number, width: number, x: number, y: number) => {
    ctx.save();
    try {
      ctx.translate(x, y);
      ctx.rotate(angle);
      const w = width;
      shape(ctx, `M0 0L${length * .3} ${-w}L${length * .8} ${-w * .72}L${length} 0L${length * .74} ${w * .8}L${length * .26} ${w * .8}Z`,
        fade(ctx, [0, 0], [length, 0], '#2f7fd8', '#7fd3ff', '#eafcff'), 1.4, '#1d3b78');
      ctx.fillStyle = '#ffffffb8';
      ctx.fill(new Path2D(`M${length * .1} 0L${length * .32} ${-w * .74}L${length * .78} ${-w * .52}L${length * .95} 0Z`));
      ctx.fillStyle = '#4aa6ee73';
      ctx.fill(new Path2D(`M${length * .1} 0L${length * .27} ${w * .66}L${length * .72} ${w * .66}L${length * .95} 0Z`));
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = .8;
      ctx.stroke(new Path2D(`M${length * .06} 0L${length * .96} 0`));
    } finally { ctx.restore(); }
  };
  crystal(.98, 27, 4.4, 0, 1);
  crystal(.5, 36, 5, 1, 0);
  crystal(.05, 44, 5.4, 2, -2);
  crystal(-.38, 50, 5.8, 2, -4);
  crystal(-.82, 53, 6.2, 1, -5);
  crystal(-1.22, 36, 4.6, 0, -5);
  crystal(-.6, 26, 4, 1, -2);
  crystal(-.1, 22, 3.6, 1, 0);
  shape(ctx, 'M-2 -8L5 -7L8 -1L4 6L-3 5Z', '#eafcff', 1.3, '#1d3b78');
}

// Glass tubes bend around each other the way they do on an old jukebox.
function jukebox(ctx: Context) {
  shape(ctx, 'M0 3C-1 -20 12 -43 32 -45C49 -46 52 -26 45 -8C39 8 28 22 14 27C5 26 1 15 0 3Z', fade(ctx, [0, 20], [44, -40], '#0f0b18', '#2a1f40', '#4a3568'), 3.4);
  shape(ctx, 'M0 3C-1 -20 12 -43 32 -45C49 -46 52 -26 45 -8C39 8 28 22 14 27C5 26 1 15 0 3Z', '#0000', 1.3, '#e8ecf6');
  const tubes: [string, string, string][] = [
    ['M3.5 5C2.500 -17 14 -38.500 31.500 -40.500C45 -41.500 47 -25 41 -9.500C35.500 5 26 18 14.500 22.500', '#ff5a36', '#ff8a5c'],
    ['M7 5C6.500 -14 16.500 -32.500 31 -34.500C41 -35 41.500 -23 36.500 -10.500C32 2 24 13 15 17.500', '#ffc83d', '#ffe08a'],
    ['M10.500 4.500C10.500 -11 19 -27 30.500 -28.500C37 -28.500 36.500 -20 32 -11C28 -1.500 22 8 15.500 12', '#ff4f9a', '#ff9cc8'],
    ['M14 3.500C14.500 -8 21.500 -21 29.500 -22.500C33 -22 31.500 -16 27.500 -9.500C24 -3 20 3 16 6.500', '#3ff0e4', '#a6fff8'],
  ];
  for (const [path, tube, glow] of tubes) {
    const line = new Path2D(path);
    for (const [color, width, alpha] of [[glow, 6, .3], [tube, 3.300, 1], ['#fffef6', 1.100, .95]] as const) {
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke(line);
    }
  }
  ctx.globalAlpha = 1;
  // Chrome caps hold the ends of every tube.
  shape(ctx, 'M-1 2C4 5 11 7 18 5L19 9.500C11 11.500 4 10 -1 7Z', fade(ctx, [0, 2], [0, 11], '#ffffff', '#b6bfd4', '#6f7a96', '#e6ebf5'), 1.200);
}

/** One wing from the shoulder blade out to the right. False when it is drawn elsewhere. */
export function paintNewWing(ctx: Context, id: WingsId): boolean {
  if (id === 'wings_leaf') leaf(ctx);
  else if (id === 'wings_butterfly') butterfly(ctx);
  else if (id === 'wings_dragon' || id === 'wings_bat') membrane(ctx, id);
  else if (id === 'wings_frost') frost(ctx);
  else if (id === 'wings_headliner') jukebox(ctx);
  else return false;
  return true;
}
