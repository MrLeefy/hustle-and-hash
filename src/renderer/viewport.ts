import { HUD_SAFE_TOP_Y, MAX_DPR, WORLD_HEIGHT, WORLD_WIDTH } from '../data';
import type { CanvasRectLike, Rect, RoomStage, Vec2, ViewportTransform } from '../types';

/**
 * Pure, zero-DOM-global viewport projection between the canonical 1280x720
 * logical Dizzys Diner arena and CSS viewport / HiDPI backing-store pixels.
 *
 * Single projection source of truth shared by CanvasRenderer, hitTest,
 * M5 Pointer Events, and window.__HUSTLE_DEBUG__.getInteractiveBounds().
 */

const MIN_VALID_CSS_DIM = 1e-2;
const MAX_VALID_CSS_DIM = 1e7;
const MIN_VALID_SCALE = 1e-6;
const MAX_BACKING_STORE_DIM = 32768;

/** The part of the room that can hold a touch target or a caption. */
export type RoomBounds = Pick<RoomStage, 'left' | 'right' | 'top' | 'bottom'> & Partial<Pick<RoomStage, 'headLift'>>;
export const WORLD_BOUNDS: RoomBounds = { left: 0, right: WORLD_WIDTH, top: HUD_SAFE_TOP_Y, bottom: WORLD_HEIGHT };

function sanitizeScale(scale: number): number {
  return Number.isFinite(scale) && scale >= MIN_VALID_SCALE ? scale : 1;
}

export function computeViewport(
  cssWidth: number,
  cssHeight: number,
  dpr: number,
): ViewportTransform {
  const safeCssWidth =
    Number.isFinite(cssWidth) &&
    cssWidth >= MIN_VALID_CSS_DIM &&
    cssWidth <= MAX_VALID_CSS_DIM
      ? cssWidth
      : WORLD_WIDTH;
  const safeCssHeight =
    Number.isFinite(cssHeight) &&
    cssHeight >= MIN_VALID_CSS_DIM &&
    cssHeight <= MAX_VALID_CSS_DIM
      ? cssHeight
      : WORLD_HEIGHT;
  const safeDpr =
    Number.isFinite(dpr) && dpr > 0 ? Math.min(MAX_DPR, dpr) : 1;

  const rawScale = Math.min(
    safeCssWidth / WORLD_WIDTH,
    safeCssHeight / WORLD_HEIGHT,
  );
  const scale = sanitizeScale(rawScale);
  const offsetX = Math.max(0, (safeCssWidth - WORLD_WIDTH * scale) / 2);
  const offsetY = Math.max(0, (safeCssHeight - WORLD_HEIGHT * scale) / 2);

  return {
    cssWidth: safeCssWidth,
    cssHeight: safeCssHeight,
    dpr: safeDpr,
    scale,
    offsetX,
    offsetY,
  };
}

/**
 * Converts client/viewport CSS coordinates into canonical 1280x720 world space.
 * Intentionally unclamped so clicks in letterbox/pillarbox margins map outside
 * [0..1280] x [0..720] and hitTestWorld cleanly returns null.
 * Non-finite pointer inputs return a finite out-of-world sentinel (-1, -1).
 */
export function clientToWorld(
  clientX: number,
  clientY: number,
  canvasRect: CanvasRectLike,
  vp: ViewportTransform,
): Vec2 {
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
    return { x: -1, y: -1 };
  }

  const safeScale = sanitizeScale(vp.scale);
  const left = Number.isFinite(canvasRect.left) ? canvasRect.left : 0;
  const top = Number.isFinite(canvasRect.top) ? canvasRect.top : 0;
  const offsetX = Number.isFinite(vp.offsetX) ? vp.offsetX : 0;
  const offsetY = Number.isFinite(vp.offsetY) ? vp.offsetY : 0;

  const wx = (clientX - left - offsetX) / safeScale;
  const wy = (clientY - top - offsetY) / safeScale;

  return {
    x: Number.isFinite(wx) ? wx : -1,
    y: Number.isFinite(wy) ? wy : -1,
  };
}

/**
 * Converts canonical 1280x720 world coordinates into client/viewport CSS pixels.
 */
export function worldToClient(
  worldX: number,
  worldY: number,
  canvasRect: CanvasRectLike,
  vp: ViewportTransform,
): Vec2 {
  const safeScale = sanitizeScale(vp.scale);
  const left = Number.isFinite(canvasRect.left) ? canvasRect.left : 0;
  const top = Number.isFinite(canvasRect.top) ? canvasRect.top : 0;
  const offsetX = Number.isFinite(vp.offsetX) ? vp.offsetX : 0;
  const offsetY = Number.isFinite(vp.offsetY) ? vp.offsetY : 0;
  const wx = Number.isFinite(worldX) ? worldX : 0;
  const wy = Number.isFinite(worldY) ? worldY : 0;

  const cx = left + offsetX + wx * safeScale;
  const cy = top + offsetY + wy * safeScale;

  return {
    x: Number.isFinite(cx) ? cx : 0,
    y: Number.isFinite(cy) ? cy : 0,
  };
}

/**
 * Projects a canonical world-space rectangle into client/viewport CSS coordinates.
 */
export function worldRectToClient(
  rect: Rect,
  canvasRect: CanvasRectLike,
  vp: ViewportTransform,
): Rect {
  const safeScale = sanitizeScale(vp.scale);
  const topLeft = worldToClient(rect.x, rect.y, canvasRect, vp);
  const width = (Number.isFinite(rect.width) ? rect.width : 0) * safeScale;
  const height = (Number.isFinite(rect.height) ? rect.height : 0) * safeScale;
  return {
    x: topLeft.x,
    y: topLeft.y,
    width: Number.isFinite(width) ? width : 0,
    height: Number.isFinite(height) ? height : 0,
  };
}

/**
 * Projects a client/viewport CSS rectangle into canonical 1280x720 world space.
 */
export function clientRectToWorld(
  rect: Rect,
  canvasRect: CanvasRectLike,
  vp: ViewportTransform,
): Rect {
  const safeScale = sanitizeScale(vp.scale);
  const topLeft = clientToWorld(rect.x, rect.y, canvasRect, vp);
  const width = (Number.isFinite(rect.width) ? rect.width : 0) / safeScale;
  const height = (Number.isFinite(rect.height) ? rect.height : 0) / safeScale;
  return {
    x: topLeft.x,
    y: topLeft.y,
    width: Number.isFinite(width) ? width : 0,
    height: Number.isFinite(height) ? height : 0,
  };
}

/**
 * Computes integer HiDPI backing-store pixel dimensions from a ViewportTransform.
 */
export function getBackingStoreSize(vp: ViewportTransform): {
  width: number;
  height: number;
} {
  const cssW =
    Number.isFinite(vp.cssWidth) &&
    vp.cssWidth >= MIN_VALID_CSS_DIM &&
    vp.cssWidth <= MAX_VALID_CSS_DIM
      ? vp.cssWidth
      : WORLD_WIDTH;
  const cssH =
    Number.isFinite(vp.cssHeight) &&
    vp.cssHeight >= MIN_VALID_CSS_DIM &&
    vp.cssHeight <= MAX_VALID_CSS_DIM
      ? vp.cssHeight
      : WORLD_HEIGHT;
  const safeDpr =
    Number.isFinite(vp.dpr) && vp.dpr > 0 ? Math.min(MAX_DPR, vp.dpr) : 1;

  const rawW = cssW * safeDpr;
  const rawH = cssH * safeDpr;
  return {
    width: Number.isFinite(rawW)
      ? Math.max(1, Math.min(MAX_BACKING_STORE_DIM, Math.round(rawW)))
      : WORLD_WIDTH,
    height: Number.isFinite(rawH)
      ? Math.max(1, Math.min(MAX_BACKING_STORE_DIM, Math.round(rawH)))
      : WORLD_HEIGHT,
  };
}

/**
 * Validates that a ViewportTransform has finite positive rendering dimensions,
 * capped DPR (<= MAX_DPR), bounded pan offsets, and a safe non-degenerate scale. A negative offset
 * is valid only on axes where the zoomed room exceeds the screen.
 */
export function isValidViewport(vp: ViewportTransform): boolean {
  const right = vp.stage?.right ?? WORLD_WIDTH;
  const bottom = vp.stage?.bottom ?? WORLD_HEIGHT;
  const rounding = vp.stage ? .01 : 0;
  return (
    Number.isFinite(vp.cssWidth) &&
    vp.cssWidth >= MIN_VALID_CSS_DIM &&
    vp.cssWidth <= MAX_VALID_CSS_DIM &&
    Number.isFinite(vp.cssHeight) &&
    vp.cssHeight >= MIN_VALID_CSS_DIM &&
    vp.cssHeight <= MAX_VALID_CSS_DIM &&
    Number.isFinite(vp.dpr) &&
    vp.dpr > 0 &&
    vp.dpr <= MAX_DPR &&
    Number.isFinite(vp.scale) &&
    vp.scale >= MIN_VALID_SCALE &&
    Number.isFinite(vp.offsetX) &&
    vp.offsetX >= Math.min(0, vp.cssWidth - right * vp.scale) - rounding &&
    Number.isFinite(vp.offsetY) &&
    vp.offsetY >= Math.min(0, vp.cssHeight - bottom * vp.scale) - rounding
  );
}
