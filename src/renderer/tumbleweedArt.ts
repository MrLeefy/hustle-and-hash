import { samplePath } from '../engine/guestWalk';
import type { GameState } from '../types';
import { drawShadowEllipse, traceEllipsePath } from './palette';

const ink = '#482034';
// Uneven knots, fork lengths and curl angles keep the silhouette ragged.
const canes = [
  [.1, 15, 8, '#ee9d38'], [1.27, 18, 5, '#c87634'], [2.14, 14, 10, '#ffcf69'],
  [3.54, 17, 9, '#d58534'], [4.39, 14, 6, '#f6bc59'], [5.22, 18, 8, '#ffdc87'],
] as const;

/** A loose ball of hooked, forked stems. Keep the rim open against the floor. */
export function drawTumbleweed(ctx: CanvasRenderingContext2D, x: number, y: number,
  angle = 0, lift = 0, icon = false) {
  ctx.save();
  try {
    ctx.translate(x, y);
    if (icon) ctx.scale(.62, .62);
    else drawShadowEllipse(ctx, 0, 12, 23 - lift * .35, 6, .34 - lift * .012);
    ctx.translate(0, -lift);
    ctx.rotate(angle);
    ctx.lineCap = ctx.lineJoin = 'round';
    traceEllipsePath(ctx, 0, 0, 16, 15);
    ctx.fillStyle = '#88412a';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = ink;
    ctx.stroke();
    // Two passes keep the fine straw highlights inside a strong silhouette.
    for (const outline of [true, false]) {
      for (const [a, r, tip, color] of canes) {
        ctx.rotate(a);
        ctx.beginPath();
        ctx.moveTo(-r, tip);
        ctx.bezierCurveTo(-r + tip, -3, -r - 8, -r + 2, 6, -r);
        ctx.lineTo(12, -r - 4);
        ctx.moveTo(-10, 2 - r);
        ctx.quadraticCurveTo(-13, -r - 2, -tip, -r - 7);
        ctx.moveTo(-12, -r + 4);
        ctx.lineTo(-19, -r + tip);
        ctx.moveTo(-r, tip);
        ctx.quadraticCurveTo(tip, 13, r - 3, -tip);
        ctx.moveTo(1, 7);
        ctx.quadraticCurveTo(3 - tip, -4, tip, 2 - r);
        ctx.strokeStyle = outline ? ink : color;
        ctx.lineWidth = outline ? 4.8 : 2;
        ctx.stroke();
        ctx.rotate(-a);
      }
    }
    ctx.strokeStyle = '#fff0ad';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-14, -2);
    ctx.quadraticCurveTo(-12, -11, -3, -13);
    ctx.moveTo(-6, -8);
    ctx.quadraticCurveTo(7, -8, 9, 5);
    ctx.stroke();
  } finally { ctx.restore(); }
}

export function drawSaloonWind(ctx: CanvasRenderingContext2D, state: GameState) {
  for (const { path, startSec, duration } of state.hazards.wind?.rolling ?? []) {
    const age = state.elapsedSec - startSec;
    if (age < 0) continue;
    const t = Math.min(1, age / duration);
    const distance = path.at(-1)!.at * (1 - (1 - t) ** 1.5);
    const pos = samplePath(path, distance);
    const lift = Math.abs(Math.sin(distance / 36)) * 12 * (1 - t);
    ctx.save();
    try {
      ctx.globalAlpha *= Math.min(1, age * 6);
      for (let i = 1; i <= 5; i++) {
        if (distance < i * 13) break;
        const dust = samplePath(path, distance - i * 13);
        traceEllipsePath(ctx, dust.x, dust.y + 7 - 2 * i + Math.cos(age * 9 + i) * 3, 8 - i, 5 - i * .5);
        ctx.fillStyle = 'rgba(255,222,140,' + (.5 - i * .08) * (1 - t) + ')';
        ctx.fill();
      }
      drawTumbleweed(ctx, pos.x, pos.y, distance / 19, lift);
    } finally { ctx.restore(); }
  }
}
