import { createLayerCanvas, onLayerReset } from './canvasLayers';

type Context = CanvasRenderingContext2D;

// Light is painted once and kept, then only faded in and out. A blur worked out
// on every frame would be far too slow on a cheap phone.
const lights = new Map<string, HTMLCanvasElement>();
const halos = new Map<string, HTMLCanvasElement>();
onLayerReset(() => { lights.clear(); halos.clear(); });

const SPOT = 64;
/** A soft round light. Alpha multiplies whatever is already set. */
export function glowDot(ctx: Context, x: number, y: number, r: number, color: string, alpha = 1): void {
  if (r <= 0 || alpha <= 0 || typeof document === 'undefined') return;
  let image = lights.get(color);
  if (!image) {
    image = createLayerCanvas();
    image.width = image.height = SPOT;
    const target = image.getContext('2d');
    if (!target) return;
    const light = target.createRadialGradient(SPOT / 2, SPOT / 2, 0, SPOT / 2, SPOT / 2, SPOT / 2);
    for (const [at, strength] of [[0, 'ff'], [.18, 'c8'], [.42, '55'], [.7, '18'], [1, '00']] as const) light.addColorStop(at, color + strength);
    target.fillStyle = light;
    target.fillRect(0, 0, SPOT, SPOT);
    lights.set(color, image);
  }
  const before = ctx.globalAlpha;
  ctx.globalAlpha = before * Math.min(1, alpha);
  ctx.drawImage(image, x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = before;
}

/** How far a halo reaches past its picture, as a share of the picture's width. */
export const HALO_REACH = .3;

/** The picture's own outline in light, softened outward. The key names the picture. */
export function halo(key: string, picture: HTMLCanvasElement, color: string): HTMLCanvasElement | undefined {
  const cached = halos.get(key);
  if (cached) return cached;
  if (typeof document === 'undefined') return;
  const shrink = Math.min(1, 200 / picture.width);
  const width = picture.width * shrink, height = picture.height * shrink, pad = Math.round(width * HALO_REACH);
  const image = createLayerCanvas();
  image.width = Math.round(width + pad * 2);
  image.height = Math.round(height + pad * 2);
  const target = image.getContext('2d');
  if (!target) return;
  // Only the shadow lands on this canvas. The picture itself is drawn out of sight.
  const away = image.width * 2;
  target.shadowColor = color;
  target.shadowOffsetX = away;
  for (const blur of [pad * .8, pad * .3]) {
    target.shadowBlur = blur;
    target.drawImage(picture, pad - away, pad, width, height);
  }
  halos.set(key, image);
  return image;
}
