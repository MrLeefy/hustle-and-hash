import { WORLD_HEIGHT, WORLD_WIDTH } from '../data';
import type { Vec2, ViewportTransform } from '../types';

export interface RoomCamera extends Vec2 {
  zoom: number;
}

export const OVERVIEW: RoomCamera = { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2, zoom: 1 };
export const MAX_ZOOM = 5;

function axisOffset(size: number, span: number, center: number): number {
  if (span <= size) return (size - span) / 2;
  return Math.min(0, Math.max(size - span, size / 2 - center));
}

// Fit the working floor from the top of the kitchen to the bottom
// patience meters. Center any crop on the line, pass and dish bin.
export function diningViewport(base: ViewportTransform, deepBooths = false): ViewportTransform {
  const { cssWidth, cssHeight } = base;
  if (cssWidth < cssHeight) return base;
  // Six-tops on the lower row have a third pair of guests. Their shoes
  // reach world y=668. Keep the tighter framing everywhere else.
  const scale = Math.min(cssWidth / 1210, cssHeight / (deepBooths ? 650 : 610));
  const width = cssWidth / scale;
  const height = cssHeight / scale;
  return {
    ...base, scale,
    offsetX: Math.max(0, (width - WORLD_WIDTH) / 2) * scale,
    offsetY: Math.max(deepBooths ? -26 : -29, (height - WORLD_HEIGHT) / 2) * scale,
  };
}

/** Whether art around a world point can reach the screen. A zoomed phone shows
 * a few booths at a time, and drawing the hidden ones costs as much as the visible ones. */
export function inView(vp: ViewportTransform, at: Vec2, reach: { x: number; up: number; down: number }): boolean {
  const left = vp.offsetX + (at.x - reach.x) * vp.scale;
  const right = vp.offsetX + (at.x + reach.x) * vp.scale;
  const top = vp.offsetY + (at.y - reach.up) * vp.scale;
  const bottom = vp.offsetY + (at.y + reach.down) * vp.scale;
  return right >= 0 && left <= vp.cssWidth && bottom >= 0 && top <= vp.cssHeight;
}

export function cameraViewport(base: ViewportTransform, view: RoomCamera): ViewportTransform {
  if (view.zoom <= 1) return base;
  const scale = base.scale * view.zoom;
  return {
    ...base,
    scale,
    offsetX: axisOffset(base.cssWidth, WORLD_WIDTH * scale, view.x * scale),
    offsetY: axisOffset(base.cssHeight, WORLD_HEIGHT * scale, view.y * scale),
  };
}

/** The world point under the old finger midpoint stays under the new one.
 * Recover the clamped center so reversing a drag at a wall responds immediately. */
export function moveCamera(
  base: ViewportTransform,
  view: RoomCamera,
  requestedZoom: number,
  from: Vec2,
  to: Vec2,
): RoomCamera {
  if (!Number.isFinite(requestedZoom) || requestedZoom <= 1) return OVERVIEW;
  const zoom = Math.min(MAX_ZOOM, requestedZoom);
  const before = cameraViewport(base, view);
  const scale = base.scale * zoom;
  const cx = base.cssWidth / 2;
  const cy = base.cssHeight / 2;
  const after = cameraViewport(base, {
    zoom,
    x: (from.x - before.offsetX) / before.scale + (cx - to.x) / scale,
    y: (from.y - before.offsetY) / before.scale + (cy - to.y) / scale,
  });
  return { zoom, x: (cx - after.offsetX) / scale, y: (cy - after.offsetY) / scale };
}
