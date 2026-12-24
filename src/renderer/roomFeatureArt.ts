import { FIRE, PIANO, ROOM_FEATURES, SPOTLIGHT, TIDE } from '../data';
import { fireLow, litTable, nearFire, pianoReady, tideClock, tideFront } from '../engine/roomFeatures';
import type { GameState, TableState } from '../types';
import { glint } from './art';
import { drawBeachFind } from './beachArt';
import { drawSaloonWind } from './tumbleweedArt';
import { clamp, clampAlpha, drawInkedRoundedRect, drawShadowEllipse, traceEllipsePath, traceRoundedRectPath, traceStarPath } from './palette';

const INK = '#381c29';
const FLOOR_TOP = 226;
const RIGHT = 1280;

/** A wavy line down the floor, leaning a little like a real wave front. */
function traceFront(ctx: CanvasRenderingContext2D, x: number, time: number, first = true) {
  for (let y = FLOOR_TOP; y <= 724; y += 14) {
    const at = x + Math.sin(y / 31 + time * 2.2) * 9 + Math.sin(y / 13 - time * 1.4) * 3;
    if (first && y === FLOOR_TOP) ctx.moveTo(at, y);
    else ctx.lineTo(at, y);
  }
}

function drawTide(ctx: CanvasRenderingContext2D, state: GameState, time: number) {
  const clock = tideClock(state);
  if (clock === null) return;
  const { warnSec, rollSec, wetSec, left, laneTop, laneBottom } = TIDE;
  if (clock < warnSec) {
    // Ripples at the water's edge point the way it will come.
    const x = 1248 - 26 * (clock / warnSec);
    drawWater(ctx, x, time, .8);
    return;
  }
  const after = clock - warnSec - rollSec;
  if (after < 1) drawWater(ctx, tideFront(clock), time, after > 0 ? 1 - after : 1);
  if (after < 0) {
    const progress = 1 + after / rollSec;
    for (const item of state.roomFeature?.drift ?? []) {
      const x = RIGHT + 32 + (item.pos.x - RIGHT - 32) * progress;
      const bob = Math.sin(time * 8 + item.pos.x) * 13 * (1 - progress);
      drawBeachFind(ctx, item.debris, x, item.pos.y + bob, time);
    }
    return;
  }
  // A shallow pool stays behind in the aisle and dries from both ends.
  const dry = clamp((after - (wetSec - 1.4)) / 1.4, 0, 1);
  const inset = dry * 260;
  ctx.save();
  try {
    ctx.globalAlpha = clampAlpha(Math.min(1, after + .3) * (1 - dry));
    const x = left + inset, w = 1106 - left - inset * 2;
    traceRoundedRectPath(ctx, x, laneTop, w, laneBottom - laneTop, 38);
    ctx.fillStyle = 'rgba(84,200,232,.62)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(245,255,252,.85)';
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 9; i++) {
      const px = left + 60 + i * 96 + Math.sin(time * 1.2 + i) * 9, py = laneTop + 22 + (i % 3) * 19;
      if (px < x + 24 || px + 34 > x + w - 14) continue;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.quadraticCurveTo(px + 9, py - 7, px + 18, py);
      ctx.quadraticCurveTo(px + 27, py + 7, px + 36, py);
      ctx.stroke();
    }
  } finally {
    ctx.restore();
  }
}

function drawWater(ctx: CanvasRenderingContext2D, front: number, time: number, alpha: number) {
  ctx.save();
  try {
    ctx.globalAlpha = clampAlpha(alpha);
    ctx.beginPath();
    traceFront(ctx, front, time);
    ctx.lineTo(RIGHT, 724);
    ctx.lineTo(RIGHT, FLOOR_TOP);
    ctx.closePath();
    // Clear at the far wall, so the water has no hard edge beside a wide screen.
    const water = ctx.createLinearGradient(front, 0, RIGHT, 0);
    water.addColorStop(0, 'rgba(120,226,240,.82)');
    water.addColorStop(.4, 'rgba(46,170,214,.72)');
    water.addColorStop(1, 'rgba(46,170,214,0)');
    ctx.fillStyle = water;
    ctx.fill();
    for (const [back, width, color] of [[26, 4, 'rgba(255,255,255,.55)'], [10, 5, 'rgba(255,255,255,.7)'], [0, 11, '#f7fffb']] as const) {
      ctx.beginPath();
      traceFront(ctx, front + back, time + back / 20);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
  } finally {
    ctx.restore();
  }
}

function drawGlow(ctx: CanvasRenderingContext2D, state: GameState, time: number) {
  const f = state.roomFeature!;
  const left = f.untilSec - state.elapsedSec;
  const pos = ROOM_FEATURES[state.venueId]?.pos;
  if (left <= 0 || !pos) return;
  const lit = Math.min(1, left / 5);
  const flicker = Math.sin(time * 2.3) * 5;
  ctx.save();
  try {
    ctx.beginPath();
    ctx.rect(0, FLOOR_TOP, RIGHT, 720 - FLOOR_TOP);
    ctx.clip();
    // Both pools fade out before the edge of the room, which a wide screen shows past.
    for (const [x, y, r, strength] of [[FIRE.x, FIRE.y, 345, .72], [pos.x, pos.y + 40, 108, .5]]) {
      const glow = ctx.createRadialGradient(x, y, 20, x, y, r + flicker);
      glow.addColorStop(0, 'rgba(255,164,48,' + strength * lit + ')');
      glow.addColorStop(.6, 'rgba(255,174,76,' + .6 * strength * lit + ')');
      glow.addColorStop(1, 'rgba(255,186,96,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - r - 6, FLOOR_TOP, r * 2 + 12, 720 - FLOOR_TOP);
    }
  } finally {
    ctx.restore();
  }
}

const poolSize = (table: TableState) => ({ rx: table.size.width / 2 + 44, ry: table.size.height / 2 + 30 });

/** On the floor, below every booth and guest. */
export function drawRoomFeatureFloor(ctx: CanvasRenderingContext2D, state: GameState, time: number) {
  const f = state.roomFeature;
  if (state.hazards.wind) drawSaloonWind(ctx, state);
  if (f?.kind === 'tide') drawTide(ctx, state, time);
  if (f?.kind === 'fire') drawGlow(ctx, state, time);
  const table = litTable(state);
  if (!table) return;
  const { rx, ry } = poolSize(table);
  ctx.save();
  try {
    traceEllipsePath(ctx, table.pos.x, table.pos.y + 8, rx, ry);
    ctx.fillStyle = 'rgba(255,244,178,.78)';
    ctx.fill();
    ctx.strokeStyle = '#fffbe2';
    ctx.lineWidth = 5;
    ctx.stroke();
  } finally {
    ctx.restore();
  }
}

function flame(ctx: CanvasRenderingContext2D, x: number, base: number, w: number, h: number, color: string) {
  ctx.beginPath();
  ctx.moveTo(x, base - h);
  ctx.bezierCurveTo(x + w * .2, base - h * .6, x + w * .62, base - h * .5, x + w * .5, base - h * .18);
  ctx.quadraticCurveTo(x + w * .4, base, x, base);
  ctx.quadraticCurveTo(x - w * .4, base, x - w * .5, base - h * .18);
  ctx.bezierCurveTo(x - w * .56, base - h * .46, x - w * .14, base - h * .56, x, base - h);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawFireplace(ctx: CanvasRenderingContext2D, state: GameState, x: number, y: number, time: number) {
  const left = state.roomFeature!.untilSec - state.elapsedSec;
  drawShadowEllipse(ctx, x, y + 47, 54, 10);
  // Stone surround
  drawInkedRoundedRect(ctx, x - 44, y - 38, 88, 84, 7, { fill: '#a9abb8', shadow: '#83869a', shadowHeight: 9 });
  ctx.strokeStyle = 'rgba(56,28,41,.38)';
  ctx.lineWidth = 1.8;
  for (const [sx, sy, w] of [[-42, -12, 15], [-42, 12, 15], [28, -14, 14], [28, 10, 14], [-20, -26, 40]]) {
    ctx.beginPath();
    ctx.moveTo(x + sx, y + sy);
    ctx.lineTo(x + sx + w, y + sy);
    ctx.stroke();
  }
  for (const [sx, sy, color] of [[-41, -34, '#c3c5cf'], [-41, -9, '#bcbecb'], [30, -11, '#c3c5cf'], [-41, 15, '#9a9cad'], [30, 13, '#b6b8c6']] as const) {
    traceRoundedRectPath(ctx, x + sx, y + sy, 11, 17, 4);
    ctx.fillStyle = color;
    ctx.fill();
  }
  // Mantel, with a sprig and a candle
  drawInkedRoundedRect(ctx, x - 51, y - 48, 102, 15, 5, { fill: '#9a5b34', highlight: '#c47f4b', shadow: '#77401f', highlightHeight: 4, shadowHeight: 4 });
  drawInkedRoundedRect(ctx, x + 24, y - 63, 9, 16, 2, { fill: '#fff4dd', lineWidth: 2 });
  if (left > 0) flame(ctx, x + 28.5, y - 63, 7, 11, '#ffb733');
  for (const [dx, dy, r] of [[-30, -51, 9], [-19, -53, 8], [-39, -51, 7]]) {
    traceStarPath(ctx, x + dx, y + dy, r, r * .55, 6);
    ctx.fillStyle = '#3d8a5c';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  for (const dx of [-34, -24]) {
    traceEllipsePath(ctx, x + dx, y - 50, 3, 3);
    ctx.fillStyle = '#e2394b';
    ctx.fill();
  }
  // Hearth
  ctx.beginPath();
  ctx.moveTo(x - 26, y + 38);
  ctx.lineTo(x - 26, y + 2);
  ctx.quadraticCurveTo(x, y - 27, x + 26, y + 2);
  ctx.lineTo(x + 26, y + 38);
  ctx.closePath();
  ctx.fillStyle = left > 0 ? '#5b2020' : '#2f2230';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  if (left > 0) {
    const size = clamp(left / FIRE.topUpSec, .45, 1);
    const sway = Math.sin(time * 6) * 2;
    flame(ctx, x - 9 + sway * .5, y + 32, 22, 34 * size, '#ff7a2f');
    flame(ctx, x + 9 - sway * .5, y + 32, 22, 30 * size, '#ff7a2f');
    flame(ctx, x + sway, y + 32, 27, 47 * size, '#ff9a34');
    flame(ctx, x + sway * .6, y + 32, 15, 29 * size, '#ffdc68');
  }
  for (const [dx, dy, turn] of [[-1, 33, .12], [1, 32, -.14]]) {
    ctx.save();
    try {
      ctx.translate(x + dx, y + dy);
      ctx.rotate(turn);
      drawInkedRoundedRect(ctx, -20, -5, 40, 10, 5, { fill: left > 0 ? '#8c4a28' : '#8d6446', lineWidth: 2 });
    } finally {
      ctx.restore();
    }
  }
}

function drawPiano(ctx: CanvasRenderingContext2D, state: GameState, x: number, y: number, time: number) {
  const playing = state.roomFeature!.untilSec > state.elapsedSec;
  drawShadowEllipse(ctx, x, y + 47, 54, 10);
  for (const side of [-1, 1]) {
    drawInkedRoundedRect(ctx, x + side * 40 - 5, y + 8, 10, 38, 3, { fill: '#7a3f22', shadow: '#5b2b16', shadowHeight: 6, lineWidth: 2.2 });
  }
  drawInkedRoundedRect(ctx, x - 44, y - 40, 88, 82, 6, { fill: '#9c5530', shadow: '#743a1e', shadowHeight: 14 });
  drawInkedRoundedRect(ctx, x - 49, y - 50, 98, 13, 5, { fill: '#b86a3c', highlight: '#dd9460', highlightHeight: 4 });
  // The paper roll that plays it
  drawInkedRoundedRect(ctx, x - 24, y - 30, 48, 27, 4, { fill: '#fff4dd', lineWidth: 2.2 });
  ctx.save();
  try {
    traceRoundedRectPath(ctx, x - 22, y - 28, 44, 23, 3);
    ctx.clip();
    ctx.fillStyle = '#a34b37';
    const roll = playing ? (time * 26) % 24 : 0;
    for (let i = -1; i < 3; i++) {
      for (const [dx, dy] of [[-16, 2], [-6, 13], [4, 6], [13, 17]]) ctx.fillRect(x + dx, y - 28 + i * 24 + dy + roll, 5, 3);
    }
  } finally {
    ctx.restore();
  }
  for (const side of [-1, 1]) {
    drawInkedRoundedRect(ctx, x + side * 34 - 4, y - 28, 8, 16, 3, { fill: '#ffcf57', lineWidth: 2 });
  }
  // Keys
  drawInkedRoundedRect(ctx, x - 48, y + 3, 96, 17, 4, { fill: '#7a3f22', lineWidth: 2.4 });
  const down = playing ? Math.floor(time * 9) : -1;
  for (let i = 0; i < 11; i++) {
    const pressed = playing && (i * 5 + down) % 7 === 0;
    ctx.fillStyle = pressed ? '#ffcf57' : '#fffaf0';
    ctx.fillRect(x - 43 + i * 7.9, y + 6 + (pressed ? 1.5 : 0), 6.7, 11);
  }
  ctx.fillStyle = INK;
  for (const i of [0, 1, 3, 4, 5, 7, 8]) ctx.fillRect(x - 38.5 + i * 7.9 + 1, y + 6, 4.4, 6);
  for (const dx of [-7, 7]) drawInkedRoundedRect(ctx, x + dx - 4, y + 38, 8, 7, 2, { fill: '#ffcf57', lineWidth: 1.8 });
  if (!playing) return;
  ctx.font = '900 22px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  for (let i = 0; i < 3; i++) {
    const p = (time * .55 + i / 3) % 1;
    ctx.save();
    try {
      ctx.globalAlpha = Math.sin(p * Math.PI);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4;
      ctx.fillStyle = ['#ffe066', '#7fe3d4', '#ff9fb6'][i];
      const nx = x - 30 + i * 28 + Math.sin(p * 7 + i) * 6, ny = y - 50 - p * 34;
      ctx.strokeText(i % 2 ? '♫' : '♪', nx, ny);
      ctx.fillText(i % 2 ? '♫' : '♪', nx, ny);
    } finally {
      ctx.restore();
    }
  }
}

/** How full the ring around a resting piano or a burning fire should be. */
function charge(state: GameState) {
  const { kind, atSec, untilSec } = state.roomFeature!;
  if (kind === 'piano') return 1 - clamp((atSec - state.elapsedSec) / PIANO.restSec, 0, 1);
  return clamp((untilSec - state.elapsedSec) / FIRE.burnSec, 0, 1);
}

export function drawRoomFeatureStation(ctx: CanvasRenderingContext2D, state: GameState, time: number) {
  const f = state.roomFeature;
  const pos = ROOM_FEATURES[state.venueId]?.pos;
  if (!f || !pos) return;
  const ready = pianoReady(state) || (fireLow(state) && state.elapsedSec >= FIRE.firstSec);
  ctx.save();
  try {
    if (f.kind === 'piano') drawPiano(ctx, state, pos.x, pos.y, time);
    else drawFireplace(ctx, state, pos.x, pos.y, time);
    // A small badge says whether it can be used yet.
    const bx = pos.x + 43, by = pos.y - 52;
    const r = ready ? 14 + Math.sin(time * 4) * 1.2 : 11;
    traceEllipsePath(ctx, bx, by, r + 3, r + 3);
    ctx.fillStyle = INK;
    ctx.fill();
    traceEllipsePath(ctx, bx, by, r, r);
    ctx.fillStyle = ready ? '#ffcf57' : '#6d5562';
    ctx.fill();
    if (ready) {
      if (f.kind === 'fire') flame(ctx, bx, by + 9, 14, 19, '#e2571c');
      else {
        ctx.fillStyle = INK;
        ctx.font = '900 18px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('♪', bx, by + 1);
      }
      glint(ctx, bx + 12, by - 12, 7);
    } else {
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.arc(bx, by, r - 1.5, -Math.PI / 2, -Math.PI / 2 + charge(state) * Math.PI * 2);
      ctx.closePath();
      ctx.fillStyle = '#ffcf57';
      ctx.fill();
    }
  } finally {
    ctx.restore();
  }
}

/** Over the booths: the beam from the ceiling, its countdown, and a flame by each warm booth. */
export function drawRoomFeatureAir(ctx: CanvasRenderingContext2D, state: GameState) {
  if (state.roomFeature?.kind === 'fire') {
    for (const table of state.tables) {
      if (!table.occupiedByPartyId || !nearFire(state, table.pos)) continue;
      const x = table.pos.x - table.size.width / 2 - 2, y = table.pos.y + table.size.height / 2 + 6;
      flame(ctx, x, y + 2, 27, 35, INK);
      flame(ctx, x, y - 1.5, 20, 28, '#ff9a34');
      flame(ctx, x, y - 2, 10, 14, '#ffe27a');
    }
    return;
  }
  const table = litTable(state);
  if (!table) return;
  const { x, y } = table.pos;
  const { rx, ry } = poolSize(table);
  ctx.save();
  try {
    const top = x + (640 - x) * .35;
    const beam = ctx.createLinearGradient(0, 60, 0, y + 8);
    beam.addColorStop(0, 'rgba(255,250,214,.34)');
    beam.addColorStop(1, 'rgba(255,246,190,.1)');
    ctx.beginPath();
    ctx.moveTo(top - 16, 60);
    ctx.lineTo(top + 16, 60);
    ctx.lineTo(x + rx, y + 8);
    ctx.ellipse(x, y + 8, rx, ry, 0, 0, Math.PI);
    ctx.closePath();
    ctx.fillStyle = beam;
    ctx.fill();
    // The star shrinks to nothing as the light gets ready to move on.
    const left = clamp((state.roomFeature!.untilSec - state.elapsedSec) / SPOTLIGHT.litSec, 0, 1);
    const sx = x + table.size.width / 2 + 20, sy = y - table.size.height / 2 - 22;
    traceEllipsePath(ctx, sx, sy, 18, 18);
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.arc(sx, sy, 15.5, -Math.PI / 2, -Math.PI / 2 + left * Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = '#ff6f91';
    ctx.fill();
    traceStarPath(ctx, sx, sy, 11, 5, 5);
    ctx.fillStyle = '#ffe27a';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  } finally {
    ctx.restore();
  }
}
