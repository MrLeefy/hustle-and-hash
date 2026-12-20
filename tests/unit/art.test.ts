import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CUSTOMER_ARCHETYPES } from '../../src/data';
import { portraits, sprite } from '../../src/renderer/art';

describe('Offline illustration sheets', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('includes every painting and sheet in the service worker shell', () => {
    const config = readFileSync('vite.config.ts', 'utf8');
    for (const file of readdirSync('public/art')) {
      expect(config).toContain(`'art/${file}'`);
      expect(readFileSync('public/art/' + file).toString('ascii', 8, 12)).toBe('WEBP');
    }
  });

  it('assigns each guest a unique portrait and reserves the last cell for Bram', () => {
    expect(Object.keys(portraits).sort()).toEqual(Object.keys(CUSTOMER_ARCHETYPES).sort());
    expect(Object.values(portraits).sort((a,b) => a-b)).toEqual(Array.from({length:15}, (_, i) => i));
  });

  it('falls back during decoding and crops the 2x2 and 4x4 sheets independently', () => {
    class MockImage {
      complete = false;
      naturalWidth = 800;
      naturalHeight = 600;
      constructor() { images.push(this); }
    }
    const images: MockImage[] = [];
    vi.stubGlobal('Image', MockImage);
    const drawImage = vi.fn();
    const ctx = { drawImage } as unknown as CanvasRenderingContext2D;
    expect(sprite(ctx, 'pip', 3, 0, 0, 40)).toBe(false);
    images[0].complete = true;
    expect(sprite(ctx, 'pip', 3, 0, 0, 40)).toBe(true);
    expect(drawImage).toHaveBeenCalledWith(images[0],400,300,400,300,-20,-20,40,40);
    expect(sprite(ctx, 'pip', 4, 0, 0, 40)).toBe(false);
    expect(sprite(ctx, 'heads', 7, 20, 10, 20)).toBe(false);
    images[1].complete = true;
    expect(sprite(ctx, 'heads', 7, 20, 10, 20)).toBe(true);
    expect(drawImage).toHaveBeenCalledWith(images[1],600,150,200,150,10,0,20,20);
    expect(images).toHaveLength(2);
  });
});
