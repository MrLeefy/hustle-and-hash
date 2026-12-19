import { describe, expect, it } from 'vitest';
import { MAX_DPR, WORLD_HEIGHT, WORLD_WIDTH } from '../../src/data';
import {
  clientRectToWorld,
  clientToWorld,
  computeViewport,
  getBackingStoreSize,
  isValidViewport,
  worldRectToClient,
  worldToClient,
} from '../../src/renderer';
import type { CanvasRectLike, Rect } from '../../src/types';

describe('viewport.ts — Pure 1280x720 Projection & HiDPI Math', () => {
  it('computes exact scale and zero offsets for standard 16:9 desktop viewports', () => {
    const vp720 = computeViewport(1280, 720, 1);
    expect(vp720).toEqual({
      cssWidth: 1280,
      cssHeight: 720,
      dpr: 1,
      scale: 1,
      offsetX: 0,
      offsetY: 0,
    });
    expect(isValidViewport(vp720)).toBe(true);

    const vp1080 = computeViewport(1920, 1080, 2);
    expect(vp1080.scale).toBeCloseTo(1.5, 9);
    expect(vp1080.offsetX).toBeCloseTo(0, 9);
    expect(vp1080.offsetY).toBeCloseTo(0, 9);
    expect(vp1080.dpr).toBe(2);
  });

  it('caps device pixel ratio strictly at MAX_DPR (2.5)', () => {
    expect(computeViewport(1280, 720, 1.5).dpr).toBe(1.5);
    expect(computeViewport(1280, 720, 2.5).dpr).toBe(2.5);
    expect(computeViewport(1280, 720, 3.0).dpr).toBe(MAX_DPR);
    expect(computeViewport(1280, 720, 5.0).dpr).toBe(MAX_DPR);
  });

  it('centers 16:9 stage cleanly with pillarboxing on ultrawide and mobile landscape', () => {
    const ultra = computeViewport(2560, 1080, 2);
    expect(ultra.scale).toBeCloseTo(1.5, 9);
    expect(ultra.offsetX).toBeCloseTo(320, 9);
    expect(ultra.offsetY).toBeCloseTo(0, 9);
    expect(2 * ultra.offsetX + WORLD_WIDTH * ultra.scale).toBeCloseTo(2560, 9);

    const mobileLandscape = computeViewport(844, 390, 3);
    expect(mobileLandscape.dpr).toBe(2.5);
    expect(mobileLandscape.scale).toBeCloseTo(390 / 720, 9);
    expect(mobileLandscape.offsetX).toBeGreaterThan(0);
    expect(mobileLandscape.offsetY).toBeCloseTo(0, 9);
    expect(
      2 * mobileLandscape.offsetX + WORLD_WIDTH * mobileLandscape.scale,
    ).toBeCloseTo(844, 9);
  });

  it('centers 16:9 stage cleanly with letterboxing on mobile portrait', () => {
    const mobilePortrait = computeViewport(390, 844, 3);
    expect(mobilePortrait.dpr).toBe(2.5);
    expect(mobilePortrait.scale).toBeCloseTo(390 / 1280, 9);
    expect(mobilePortrait.offsetX).toBeCloseTo(0, 9);
    expect(mobilePortrait.offsetY).toBeGreaterThan(0);
    expect(
      2 * mobilePortrait.offsetY + WORLD_HEIGHT * mobilePortrait.scale,
    ).toBeCloseTo(844, 9);
  });

  it('guards degenerate and non-finite inputs without NaN or Infinity', () => {
    const badInputs: Array<[number, number, number]> = [
      [0, 0, 0],
      [-100, -200, -2],
      [Number.NaN, 720, 2],
      [1280, Number.POSITIVE_INFINITY, Number.NaN],
      [Number.NEGATIVE_INFINITY, Number.NaN, Number.POSITIVE_INFINITY],
    ];

    for (const [w, h, dpr] of badInputs) {
      const vp = computeViewport(w, h, dpr);
      expect(isValidViewport(vp)).toBe(true);
      expect(vp.scale).toBeGreaterThan(0);
      expect(vp.dpr).toBeGreaterThan(0);
      expect(vp.dpr).toBeLessThanOrEqual(MAX_DPR);
      expect(vp.offsetX).toBeGreaterThanOrEqual(0);
      expect(vp.offsetY).toBeGreaterThanOrEqual(0);

      const pt = clientToWorld(100, 100, { left: 0, top: 0, width: vp.cssWidth, height: vp.cssHeight }, vp);
      expect(Number.isFinite(pt.x)).toBe(true);
      expect(Number.isFinite(pt.y)).toBe(true);
    }

    expect(
      isValidViewport({
        cssWidth: 0,
        cssHeight: 720,
        dpr: 1,
        scale: 1,
        offsetX: 0,
        offsetY: 0,
      }),
    ).toBe(false);
  });

  it('maintains exact point and rect round-trip invertibility across all aspect ratios & non-zero canvas offsets', () => {
    const configs: Array<{ vp: ReturnType<typeof computeViewport>; rect: CanvasRectLike }> = [
      {
        vp: computeViewport(1280, 720, 1),
        rect: { left: 0, top: 0, width: 1280, height: 720 },
      },
      {
        vp: computeViewport(844, 390, 3),
        rect: { left: 24, top: 12, width: 844, height: 390 },
      },
      {
        vp: computeViewport(390, 844, 3),
        rect: { left: 10, top: 48, width: 390, height: 844 },
      },
      {
        vp: computeViewport(2560, 1080, 2),
        rect: { left: 44, top: 18, width: 2560, height: 1080 },
      },
    ];

    const worldPoints = [
      { x: 0, y: 0 },
      { x: 640, y: 360 },
      { x: 1280, y: 720 },
      { x: -120, y: 360 }, // pillarbox outside-world point stays unclamped
      { x: 640, y: 900 },  // letterbox outside-world point stays unclamped
    ];

    const sampleRect: Rect = { x: 431, y: 318, width: 108, height: 84 };

    for (const { vp, rect } of configs) {
      for (const wp of worldPoints) {
        const client = worldToClient(wp.x, wp.y, rect, vp);
        const back = clientToWorld(client.x, client.y, rect, vp);
        expect(back.x).toBeCloseTo(wp.x, 9);
        expect(back.y).toBeCloseTo(wp.y, 9);

        const clientAgain = worldToClient(back.x, back.y, rect, vp);
        expect(clientAgain.x).toBeCloseTo(client.x, 9);
        expect(clientAgain.y).toBeCloseTo(client.y, 9);
      }

      const clientR = worldRectToClient(sampleRect, rect, vp);
      const backR = clientRectToWorld(clientR, rect, vp);
      expect(backR.x).toBeCloseTo(sampleRect.x, 9);
      expect(backR.y).toBeCloseTo(sampleRect.y, 9);
      expect(backR.width).toBeCloseTo(sampleRect.width, 9);
      expect(backR.height).toBeCloseTo(sampleRect.height, 9);
    }
  });

  it('computes positive integer HiDPI backing-store dimensions capped by MAX_DPR', () => {
    const vp = computeViewport(844, 390, 4);
    const backing = getBackingStoreSize(vp);
    expect(backing.width).toBe(Math.round(844 * MAX_DPR));
    expect(backing.height).toBe(Math.round(390 * MAX_DPR));
    expect(Number.isInteger(backing.width)).toBe(true);
    expect(Number.isInteger(backing.height)).toBe(true);
  });

  it('clamps IEEE 754 rounding overshoot so offsetX >= 0 and offsetY >= 0 across all integer heights 300..1200 (including 844x395)', () => {
    const repro = computeViewport(844, 395, 2);
    expect(repro.offsetX).toBeGreaterThanOrEqual(0);
    expect(repro.offsetY).toBeGreaterThanOrEqual(0);
    expect(isValidViewport(repro)).toBe(true);

    for (let h = 300; h <= 1200; h++) {
      const wide = computeViewport(2560, h, 2);
      expect(wide.offsetX).toBeGreaterThanOrEqual(0);
      expect(wide.offsetY).toBeGreaterThanOrEqual(0);
      expect(isValidViewport(wide)).toBe(true);

      const tall = computeViewport(h, 2560, 2);
      expect(tall.offsetX).toBeGreaterThanOrEqual(0);
      expect(tall.offsetY).toBeGreaterThanOrEqual(0);
      expect(isValidViewport(tall)).toBe(true);
    }
  });

  it('guards subnormal/extreme dimensions, rejects uncapped DPR or negative offsets in isValidViewport, and maps NaN pointers to an out-of-world sentinel', () => {
    const extremeInputs: Array<[number, number, number]> = [
      [1e-322, 1e-322, 1],
      [1e-320, 1e-320, 1],
      [1e-5, 1e-5, 2],
      [1e308, 1e308, 2.5],
      [1e12, 1e12, 5],
    ];

    for (const [w, h, dpr] of extremeInputs) {
      const vp = computeViewport(w, h, dpr);
      expect(isValidViewport(vp)).toBe(true);
      expect(vp.offsetX).toBeGreaterThanOrEqual(0);
      expect(vp.offsetY).toBeGreaterThanOrEqual(0);
      expect(vp.scale).toBeGreaterThanOrEqual(1e-6);
      const backing = getBackingStoreSize(vp);
      expect(Number.isFinite(backing.width)).toBe(true);
      expect(Number.isFinite(backing.height)).toBe(true);
      expect(backing.width).toBeGreaterThan(0);
      expect(backing.height).toBeGreaterThan(0);
    }

    // Manually crafted hostile ViewportTransforms with subnormal scale must still yield finite coords
    const subnormalVp = {
      cssWidth: 1280,
      cssHeight: 720,
      dpr: 1,
      scale: 1e-320,
      offsetX: 0,
      offsetY: 0,
    };
    const rect: CanvasRectLike = { left: 0, top: 0, width: 1280, height: 720 };
    expect(isValidViewport(subnormalVp)).toBe(false);
    const subPt = clientToWorld(640, 360, rect, subnormalVp);
    expect(Number.isFinite(subPt.x)).toBe(true);
    expect(Number.isFinite(subPt.y)).toBe(true);
    const subRect = clientRectToWorld({ x: 10, y: 10, width: 100, height: 50 }, rect, subnormalVp);
    expect(Number.isFinite(subRect.width)).toBe(true);
    expect(Number.isFinite(subRect.height)).toBe(true);

    // isValidViewport must reject uncapped dpr > MAX_DPR and negative offsets
    expect(
      isValidViewport({
        cssWidth: 1280,
        cssHeight: 720,
        dpr: 10,
        scale: 1,
        offsetX: 0,
        offsetY: 0,
      }),
    ).toBe(false);
    expect(
      isValidViewport({
        cssWidth: 1280,
        cssHeight: 720,
        dpr: 2,
        scale: 1,
        offsetX: -0.001,
        offsetY: 0,
      }),
    ).toBe(false);
    expect(
      isValidViewport({
        cssWidth: 1280,
        cssHeight: 720,
        dpr: 2,
        scale: 1,
        offsetX: 0,
        offsetY: -2.84e-14,
      }),
    ).toBe(false);

    // Non-finite client pointers return finite out-of-world sentinel (-1, -1) even when canvasRect.left < 0
    const vp = computeViewport(1280, 720, 1);
    const shiftedRect: CanvasRectLike = { left: -485, top: -360, width: 1280, height: 720 };
    expect(clientToWorld(Number.NaN, Number.NaN, shiftedRect, vp)).toEqual({ x: -1, y: -1 });
    expect(clientToWorld(Number.POSITIVE_INFINITY, 360, shiftedRect, vp)).toEqual({ x: -1, y: -1 });
  });
});
