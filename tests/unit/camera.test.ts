import { describe, expect, it } from 'vitest';
import { MAX_ZOOM, OVERVIEW, cameraViewport, moveCamera } from '../../src/renderer/camera';
import { clientToWorld, computeViewport, isValidViewport, worldToClient } from '../../src/renderer/viewport';

describe('Dining room camera', () => {
  const base = computeViewport(844, 390, 2);
  const rect = { left: 0, top: 0, width: 844, height: 390 };
  const center = { x: 422, y: 195 };

  it('retains the world point under a moving pinch and inverts the new projection', () => {
    const from = { x: 305, y: 166 };
    const to = { x: 389, y: 194 };
    const before = clientToWorld(from.x, from.y, rect, base);
    const zoomed = cameraViewport(base, moveCamera(base, OVERVIEW, 2, from, to));
    expect(isValidViewport(zoomed)).toBe(true);
    const screen = worldToClient(before.x, before.y, rect, zoomed);
    expect(screen.x).toBeCloseTo(to.x);
    expect(screen.y).toBeCloseTo(to.y);
    expect(clientToWorld(screen.x, screen.y, rect, zoomed).x).toBeCloseTo(before.x);
  });

  it('bounds both axes, reverses at the edge and restores the exact overview', () => {
    const corner = moveCamera(base, OVERVIEW, 8, center, { x: 9000, y: 9000 });
    expect(corner.zoom).toBe(MAX_ZOOM);
    const vp = cameraViewport(base, corner);
    expect(vp.offsetX).toBeCloseTo(0);
    expect(vp.offsetY).toBeCloseTo(0);
    const reversed = moveCamera(base, corner, corner.zoom, center, { x: 412, y: 185 });
    expect(cameraViewport(base, reversed).offsetX).toBeCloseTo(-10);
    expect(cameraViewport(base, moveCamera(base, reversed, .8, center, center))).toBe(base);
  });

  it('centers the shorter axis when rotating a zoomed phone', () => {
    const portrait = computeViewport(375, 667, 2);
    const vp = cameraViewport(portrait, moveCamera(base, OVERVIEW, 2, center, center));
    expect(vp.offsetY).toBeCloseTo((667 - 720 * vp.scale) / 2);
    expect(isValidViewport(vp)).toBe(true);
  });
});
