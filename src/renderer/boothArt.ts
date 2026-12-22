import { createLayerCanvas, onLayerReset } from './canvasLayers';
import type { SeatColor, TableState, VenueId } from '../types';
import {
  drawColorblindBadge, getSeatColorVisual, traceEllipsePath, traceRoundedRectPath,
  type ResolvedVenuePalette, type SeatVisualToken,
} from './palette';

type Context = CanvasRenderingContext2D;
type Paint = string | CanvasGradient;
const ink = '#391926';

// Material accents stay on the frame. The upholstery is always the gameplay color.
const finishes = {
  hustle_hash: { rim: '#fffbea', mid: '#b4d8d8', dark: '#485366', accent: '#d54043', welt: '#fff4cc' },
  lagoon_luau: { rim: '#fff0a1', mid: '#df9035', dark: '#833624', accent: '#087c71', welt: '#ffdda0' },
  rusty_spur: { rim: '#ffe6a1', mid: '#be6930', dark: '#612422', accent: '#10544e', welt: '#ffd781' },
  frostbite: { rim: '#fff7df', mid: '#80b4c9', dark: '#173854', accent: '#186576', welt: '#e1ffff' },
  hollywood: { rim: '#ffedb2', mid: '#dd9d47', dark: '#391d40', accent: '#60204e', welt: '#ffe8ac' },
  moonbase_malt: { rim: '#e8ffff', mid: '#859ad1', dark: '#2f345c', accent: '#4366b9', welt: '#66fffc' },
};

function bevel(c: Context, x: number, y: number, dx: number, dy: number, ...stops: string[]) {
  const g = c.createLinearGradient(x, y, x + dx, y + dy);
  stops.forEach((color, i) => g.addColorStop(i / (stops.length - 1), color));
  return g;
}

function box(c: Context, x: number, y: number, w: number, h: number, r: number, fill: Paint,
  pen = 0, stroke: Paint = ink) {
  traceRoundedRectPath(c, x, y, w, h, r);
  c.fillStyle = fill;
  c.fill();
  if (pen) {
    c.strokeStyle = stroke;
    c.lineWidth = pen;
    c.stroke();
  }
}

function seam(c: Context, x: number, y: number, x1: number, y1: number, pen: number, color: Paint) {
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x1, y1);
  c.lineWidth = pen;
  c.strokeStyle = color;
  c.stroke();
}

// The eye is above the aisle. The padded top recedes toward the kitchen,
// while the rolled nose, end panel and plinth face the viewer.
interface Panel {
  index: number;
  color: SeatColor | null;
  leather: SeatVisualToken;
}

function silhouette(c: Context, fill: Paint, pen: number, stroke: Paint = ink) {
  c.closePath();
  c.fillStyle = fill;
  c.fill();
  if (pen) {
    c.strokeStyle = stroke;
    c.lineWidth = pen;
    c.stroke();
  }
}

function upholster(c: Context, venue: VenueId, tier: number, panels: Panel[], w: number, pitch: number) {
  const { rim, mid, dark, welt } = finishes[venue];
  const beach = venue === 'lagoon_luau', space = venue === 'moonbase_malt';
  const n = panels.length;
  const depth = n * pitch;
  const rise = n === 1 ? 24 : 19;
  const trim = tier >= 3 ? '#ffdb68' : mid;
  const pipe = tier >= 3 ? '#ffe692' : welt;
  const base = beach ? '#964726' : space ? '#353466' : '#642538';
  const rail = w - 9;
  const face = depth - 2;
  c.lineCap = c.lineJoin = 'round';

  // One connected shell and one recessed foot under the entire bench.
  box(c, 3, face + 5, w - 4, 10, 4, base, 2.1);
  box(c, 1, face + 3, w, 9, 4, bevel(c, 0, face + 3, 0, 9, dark, rim, trim, dark), 1.8);
  seam(c, 6, face + 10, w - 6, face + 10, 1.6, space ? welt : rim);
  box(c, .5, 1, w, depth + 6, 6, base, 2);

  // In perspective the near end is wider. A shared, swept backrest rises
  // from behind the seat, then curves over into the aisle-facing end cap.
  c.beginPath();
  c.moveTo(rail - 5, 5);
  c.lineTo(rail - 2, -rise + 6);
  c.quadraticCurveTo(rail, -rise - 3, w + 1, -rise);
  c.quadraticCurveTo(w + 6, -rise + 1, w + 5, -rise + 9);
  c.lineTo(w + 4, face + 1);
  c.quadraticCurveTo(w + 4, face + 9, w - 3, face + 9);
  c.lineTo(rail - 5, depth + 5);
  silhouette(c, bevel(c, rail - 3, 0, 16, 0, base, trim, rim, dark), 2.1);

  for (let i = 0; i < n; i++) {
    const { leather: { fill, highlight, shadow }, color } = panels[i];
    const top = i * pitch, y = top + pitch;
    const far = i === 0, near = i === n - 1;
    const inset = (n - 1 - i) * 1.35;
    const edge = y - (near ? 2 : 0);
    // Hide the edge of the bottom layer within each upholstered seam.
    box(c, inset, top + 1, rail + 4 - inset, pitch + (near ? 5 : 2), 5,
      bevel(c, 0, edge - 1, 0, 9, fill, shadow, shadow, base), 1.7);
    c.beginPath();
    c.moveTo(inset, edge - 4);
    c.lineTo(inset + 1.7, top + 4);
    c.quadraticCurveTo(inset + 2, top - 1, inset + 8, top - 1);
    c.lineTo(rail + 4, top - 1);
    c.lineTo(rail + 3, edge + 1);
    c.lineTo(inset + 6, edge + 1);
    c.quadraticCurveTo(inset, edge + 1, inset, edge - 4);
    silhouette(c, bevel(c, 0, top, 0, pitch, highlight, fill, fill, highlight), 1.3);
    seam(c, inset + 4, edge - .5, rail - 4, edge - .5, tier ? 1.5 : 1, tier ? pipe : '#fffae4cc');
    seam(c, inset + 4, top + 4, inset + 3, top + pitch * .46, 1.6, '#fffae491');
    if (!color) {
      // The small button depressions and pulled seams remain visible on
      // unused seats, with plain leather behind the match symbol.
      for (const dy of [.28, .67]) {
        const sy = top + dy * pitch;
        seam(c, inset + 5, sy + 1, rail - 1, sy + 1, 1.1, '#fff4dc92');
        seam(c, inset + 5, sy, rail - 1, sy, 1, '#762b3844');
        traceEllipsePath(c, rail / 2, sy, 1.55, 1.1);
        c.fillStyle = '#884a3d';
        c.fill();
      }
    }
    // The side facing the diner is visible all the way down to the crease.
    const high = top - rise, low = near ? edge - rise : y - rise;
    c.beginPath();
    c.moveTo(rail - 5, top + 1);
    c.lineTo(rail - 2, high + (far ? 6 : 0));
    if (far) c.quadraticCurveTo(rail - 1, high - 2, w - 3, high);
    else c.lineTo(w - 3, high);
    c.lineTo(w + 1, high + 1);
    c.lineTo(w + 1, low + 5);
    c.lineTo(rail + 1, edge + 2);
    c.lineTo(rail - 5, edge + 2);
    silhouette(c, bevel(c, rail - 5, 0, 13, 0, shadow, fill, highlight, fill), 1.35);
    seam(c, rail + 1, high + 3, rail - 3, top + 1, 1.1, '#fff0bd77');
    seam(c, rail - 5, top + 2, rail - 5, edge - 2, 1.25, '#50142a70');
    // Raised roll at the crown with short stitched channels.
    box(c, rail + 1, high, 10, low - high + 4, far || near ? 4 : 2,
      bevel(c, rail + 1, 0, 10, 0, shadow, highlight, fill, shadow), 1.35);
    for (const part of [1 / 3, 2 / 3]) {
      const sy = high + (low - high) * part;
      seam(c, rail + 1, sy, w + 1, sy + 1, 1.1, '#6e1b3470');
      seam(c, rail + 2, sy + 1.1, w, sy + 2, .85, '#fff7ddae');
    }
  }

  const { shadow, fill, highlight } = panels[n - 1].leather;
  // Rounded cutaway seen on the near end. The trim runs down the
  // upright, around the seat, and across the front of the plinth.
  const peak = face - rise;
  c.beginPath();
  c.moveTo(rail - 5, face + 3);
  c.lineTo(rail - 1, peak + 5);
  c.quadraticCurveTo(rail + 1, peak - 4, w + 1, peak);
  c.quadraticCurveTo(w + 5, peak + 2, w + 4, peak + 8);
  c.lineTo(w + 3, face + 3);
  c.quadraticCurveTo(w + 3, face + 9, w - 5, face + 9);
  c.lineTo(rail - 3, face + 9);
  c.quadraticCurveTo(rail - 7, face + 9, rail - 5, face + 3);
  silhouette(c, bevel(c, rail - 4, peak, 13, rise, highlight, fill, shadow), 1.9);
  c.beginPath();
  c.moveTo(rail - 2, face + 3);
  c.lineTo(rail + 2, peak + 5);
  c.quadraticCurveTo(rail + 5, peak, w, peak + 5);
  c.lineTo(w, face + 2);
  c.quadraticCurveTo(w, face + 6, w - 6, face + 6);
  c.strokeStyle = pipe;
  c.lineWidth = space || tier > 1 ? 2 : 1.2;
  c.stroke();
  if (beach) {
    seam(c, w + 1, -rise + 3, w + 1, peak, 4, dark);
    seam(c, w + 1, -rise + 3, w + 1, peak, 2.5, '#ffbd4e');
    for (let j = 0; j <= n; j++) {
      const y = -rise + 4 + j * (depth - 10) / n;
      for (const k of [0, 2]) seam(c, w - 1, y + k, w + 3, y + k - 1, 1.5, '#ffe4a4');
    }
  } else if (space) {
    seam(c, w + 2, -rise + 5, w + 2, peak - 2, 1.9, pipe);
    seam(c, rail + 3, face, rail + 4, face - 4, 1.6, '#dbffff');
  } else {
    seam(c, rail + 3, -rise + 4, rail + 3, -rise + 8, 1.9, '#ffffe4c9');
    seam(c, 6, face + 4, rail - 10, face + 4, 1.1, '#ffead487');
  }
}

// Both sides can share a supersampled image. Keep transient color
// transitions out of the cache and support non-DOM canvas contexts.
const swatches = new Map<string, HTMLCanvasElement>();
onLayerReset(() => swatches.clear());
function paintBench(c: Context, venue: VenueId, tier: number, panels: Panel[], w: number, pitch: number) {
  const stable = panels.every(p => getSeatColorVisual(p.color).fill.toLowerCase() === p.leather.fill.toLowerCase());
  if (stable && typeof document !== 'undefined' && typeof c.drawImage === 'function') {
    const key = [venue, tier, ...panels.map(p => p.color ?? '-')].join('/');
    const width = w + 11, height = pitch * panels.length + 47;
    let canvas = swatches.get(key);
    if (!canvas) {
      canvas = createLayerCanvas();
      canvas.width = width * 3;
      canvas.height = height * 3;
      const brush = canvas.getContext('2d');
      if (brush) {
        brush.scale(3, 3);
        brush.translate(3, 29);
        upholster(brush, venue, tier, panels, w, pitch);
        if (swatches.size >= 24) swatches.delete(swatches.keys().next().value!);
        swatches.set(key, canvas);
      } else canvas = undefined;
    }
    if (canvas) {
      c.drawImage(canvas, -3, -29, width, height);
      return;
    }
  }
  upholster(c, venue, tier, panels, w, pitch);
}

function benchSize(table: TableState) {
  const single = table.capacity === 2;
  const long = table.capacity === 6;
  return { single, long, w: single ? 33 : long ? 45 : 38, pitch: single ? 37 : long ? 32 : 38 };
}

/** The cushions along one side of a booth, from the kitchen toward the viewer. */
function benchPanels(table: TableState, side: number, visuals?: readonly SeatVisualToken[]): Panel[] {
  const panels: Panel[] = [];
  for (const [index, offset] of table.seatOffsets.entries()) {
    if (Math.sign(offset.x) !== side) continue;
    const color = table.tableColors[index] ?? null;
    panels.push({ index, color, leather: visuals?.[index] ?? getSeatColorVisual(color) });
  }
  // Sort spatially instead of assuming a specific historical save order.
  return panels.sort((a, b) => table.seatOffsets[a.index].y - table.seatOffsets[b.index].y);
}

function benchStart({ capacity }: TableState) {
  return capacity === 2 ? 28 : capacity === 6 ? 34 : 31;
}

/** How far the back of a bench stands from the center of the table. */
export function benchReach(table: TableState) {
  return benchStart(table) + benchSize(table).w + 2;
}

/** Move from the center of the table to the inner corner of one bench. */
function placeBench(c: Context, table: TableState, side: number, rows: number) {
  const { pitch } = benchSize(table);
  c.scale(side, 1);
  c.translate(benchStart(table), benchTop(table));
  // Aisle ends spread slightly while the rear corners recede.
  c.transform?.(1, 0, .072, 1, -.03 * rows * pitch, 0);
}

function benchTop({ capacity }: TableState) {
  return capacity === 2 ? -15 : capacity === 6 ? -38 : -28;
}

/** The backrest and end panel in front of a seated guest. They wrap around the
 * back and hips from the shoulders down, so the guest sits in the booth, not on it. */
export function drawSeatBack(c: Context, table: TableState, venue: VenueId, tier: number,
  visuals: readonly SeatVisualToken[] | undefined, side: number, shoulder: number) {
  const panels = benchPanels(table, side, visuals);
  if (!panels.length) return;
  const { w, pitch } = benchSize(table);
  const rail = w - 9, face = panels.length * pitch - 2;
  const peak = face - (panels.length === 1 ? 24 : 19);
  const top = Math.min(peak, shoulder - benchTop(table));
  c.save();
  try {
    placeBench(c, table, side, panels.length);
    c.beginPath();
    c.moveTo(rail + .3, top);
    c.lineTo(w + 8, top);
    c.lineTo(w + 8, face + 16);
    c.lineTo(rail - 6, face + 16);
    c.lineTo(rail - 6, face + 3);
    c.lineTo(rail - 2, peak + 5);
    c.lineTo(rail + .3, peak - 1);
    c.closePath();
    c.clip();
    paintBench(c, venue, tier, panels, w, pitch);
  } finally { c.restore(); }
}

export function drawBenches(c: Context, table: TableState, venue: VenueId, tier: number,
  visuals: readonly SeatVisualToken[] | undefined, guests: number, badges: boolean, monochrome: boolean) {
  const { single, long, w, pitch } = benchSize(table);
  // Recess the footwell between the seats. The shoes are rendered above
  // the floor and behind the table edge, with a contact shadow at the toe.
  const end = single ? 34 : long ? 70 : 60;
  const half = single ? 32 : long ? 41 : 38;
  const top = single ? 16 : long ? 35 : 30;
  const { dark, mid, rim } = finishes[venue];
  box(c, -half, top, half * 2, end - top, 4,
    bevel(c, 0, top, 0, end - top, '#291327', '#432638', dark), 2);
  if (!single) {
    box(c, -9, top, 18, end - top - 6, 3, bevel(c, -9, 0, 18, 0, dark, mid, rim, mid, dark), 1.5);
    box(c, -17, end - 9, 34, 6, 3, dark, 1.5);
    seam(c, -13, end - 7, 13, end - 7, 1.4, mid);
  }
  for (const side of [-1, 1]) {
    const panels = benchPanels(table, side, visuals);
    if (!panels.length) continue;
    c.save();
    try {
      placeBench(c, table, side, panels.length);
      paintBench(c, venue, tier, panels, w, pitch);
      if (badges) panels.forEach(({ color, index }, row) => {
        if (color && index >= guests) drawColorblindBadge(c, (w - 13) / 2 + 1, (row + .5) * pitch, color,
          single || long ? 10.5 : 12, { style: monochrome ? 'full' : 'stitched', monochrome });
      });
    } finally { c.restore(); }
  }
}

export function drawDiningSurface(c: Context, palette: ResolvedVenuePalette, tier: number, w: number, h: number) {
  const venue = palette.venueId;
  const { rim, mid, dark, accent, welt } = finishes[venue];
  const wood = venue === 'lagoon_luau' || venue === 'rusty_spur' || venue === 'frostbite';
  const space = venue === 'moonbase_malt';
  const r = space ? 12 : 8;
  const l = -w / 2, t = -h / 2;
  const trim = tier >= 3 ? '#ffcf5c' : mid;
  const surface = wood ? '#ffdf9a' : palette.tableTop.laminate;
  box(c, l + 2, t + 9, w - 4, h, r, dark, 2);
  box(c, l, t + 5, w, h, r, bevel(c, l, 0, w, 0, dark, trim, rim, trim, dark), 2);
  seam(c, l + 5, -t + 3, -l - 5, -t + 3, 1.4, space ? welt : dark);
  // Follow the same perspective as the benches. The rear edge of the
  // laminate is slightly narrower than the chrome lip at the front.
  const top = (inset: number, paint: Paint, pen: number, line: string) => {
    const far = w / 2 - inset - 1.9, near = w / 2 - inset + .6;
    const y = t + inset, base = -y;
    c.beginPath();
    c.moveTo(-far + r, y);
    c.lineTo(far - r, y);
    c.quadraticCurveTo(far, y, far, y + r);
    c.lineTo(near, base - r);
    c.quadraticCurveTo(near, base, near - r, base);
    c.lineTo(-near + r, base);
    c.quadraticCurveTo(-near, base, -near, base - r);
    c.lineTo(-far, y + r);
    c.quadraticCurveTo(-far, y, -far + r, y);
    silhouette(c, paint, pen, line);
  };
  top(0, bevel(c, l, t, 0, h, rim, trim, rim, dark), 2.2, ink);
  top(2,
    bevel(c, 0, t, 0, h, wood ? '#fff0bd' : '#fffefd', surface, surface, wood ? '#edb972' : '#e3dde0'),
    1, wood ? '#a34c24' : '#827380');
  if (wood) {
    for (const y of [-.25, 0, .25]) {
      seam(c, l + 3, y * h, -l - 3, y * h, .9, '#ad5a293b');
      seam(c, l + 3, y * h + 1, -l - 3, y * h + 1, .8, '#fff6cd9c');
    }
  }
  // Short accent lines follow the edges and leave the food and check clear.
  for (const side of [-1, 1]) {
    const x = side * (w / 2 - 5);
    seam(c, x - side * 1.6, t + 10, x, -t - 10, space ? 2 : 1.2, space ? welt : accent + '77');
    if (tier >= 1) seam(c, x - side * 3.6, t + 11, x - side * 2, -t - 11, .9, accent + '70');
    if (tier >= 2) {
      for (let k = 0; k < 3; k++) {
        box(c, side * (w / 2 - 9 - k * 3.5) - 1.5, t + 4, 3, 3, space ? 1.5 : .5,
          k === 1 ? trim : accent);
      }
    }
  }
}

// White restaurant china with a recessed well, double rim and silverware.
// Keep the silhouette simple enough to read beside the color symbols.
export function placeSetting(c: Context, x: number, y: number, venue: VenueId) {
  const { accent, dark } = finishes[venue];
  traceEllipsePath(c, x, y + 1.4, 10, 6.6);
  c.fillStyle = '#70304842';
  c.fill();
  traceEllipsePath(c, x, y, 9, 6);
  c.fillStyle = '#fffffc';
  c.fill();
  c.strokeStyle = dark;
  c.lineWidth = 1.15;
  c.stroke();
  traceEllipsePath(c, x, y, 6.8, 4.5);
  c.fillStyle = '#e5eced';
  c.fill();
  c.strokeStyle = accent;
  c.lineWidth = .85;
  c.stroke();
  seam(c, x - 2.6, y + 2.6, x + .2, y - 2.6, 2.2, dark);
  seam(c, x - 2.5, y + 2, x, y - 2.5, 1, '#fff');
  seam(c, x + .7, y + 2.6, x + 3.3, y - 2.6, 1.7, dark);
}
