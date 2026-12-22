import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CUSTOMER_ARCHETYPES, HATS } from '../../src/data';
import { characterSheets, hatRows, dizzyPortraitStyle, guestPortrait, portraits, sprite, venuePiece } from '../../src/renderer/art';

describe('Offline illustration sheets', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('includes every painting and sheet in the service worker shell', () => {
    const config = readFileSync('vite.config.ts', 'utf8');
    const files = readdirSync('public/art');
    const sheets = characterSheets.map(name => name + '.webp');
    expect(files).toEqual(expect.arrayContaining(sheets));
    for (const file of files) {
      expect(config).toContain(`'art/${file}'`);
      const bytes = readFileSync('public/art/' + file);
      if (sheets.includes(file)) {
        const dimensions = file === 'dizzy.webp' ? [512, 506] : file === 'outfits.webp' ? [1024, 1024]
          : file === 'gestures.webp' ? [920, 1080] : ['crew.webp', 'details.webp'].includes(file) ? [1254, 1254] : [768, 768];
        // A lossless bitstream packs 14-bit width and height, then the alpha flag.
        expect(bytes.toString('ascii', 12, 16)).toBe('VP8L');
        expect(bytes[20]).toBe(0x2f);
        const header = bytes.readUInt32LE(21);
        expect([(header & 0x3fff) + 1, ((header >>> 14) & 0x3fff) + 1]).toEqual(dimensions);
        expect((header >>> 28) & 1).toBe(1);
      }
      expect(file.endsWith('.webp')).toBe(true);
      expect(bytes.toString('ascii', 8, 12)).toBe('WEBP');
    }
  });

  it('fits every wearable hat to its own row of four head poses', () => {
    expect(Object.keys(hatRows).sort()).toEqual(Object.keys(HATS).filter(hat => hat !== 'none').sort());
    expect(Object.values(hatRows).sort()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(dizzyPortraitStyle('none')).toBeUndefined();
    expect(dizzyPortraitStyle('astro_helmet')?.backgroundPosition).toBe('66.666667% 100%');
  });

  it('assigns each guest a unique portrait and reserves the last cell for Bram', () => {
    expect(Object.keys(portraits).sort()).toEqual(Object.keys(CUSTOMER_ARCHETYPES).sort());
    expect(Object.values(portraits).sort((a,b) => a-b)).toEqual(
      [...Array.from({length:15}, (_, i) => i), 16,17,18,19,20,21,22,23]);
    const faces = Object.values(CUSTOMER_ARCHETYPES).flatMap(c => [guestPortrait(c.id), guestPortrait(c.id, true)]);
    expect(new Set(faces.map(f => f.sheet + f.cell)).size).toBe(46);
    expect(faces.filter(f => f.sheet === 'regulars').map(f => f.cell).sort((a,b)=>a-b))
      .toEqual(Array.from({length:16}, (_, i) => i));
  });

  it('furnishes each restaurant from its own row, and the first diner from the original props', () => {
    vi.stubGlobal('Image', class {
      complete = true;
      naturalWidth = 1080;
      naturalHeight = 1080;
      src = '';
    });
    const drawImage = vi.fn();
    const ctx = { drawImage } as unknown as CanvasRenderingContext2D;
    const crops = (['hustle_hash', 'lagoon_luau', 'moonbase_malt', 'rusty_spur', 'frostbite', 'hollywood'] as const).map(venue => {
      expect(venuePiece(ctx, venue, 'jukebox', 0, 0, 80)).toBe(true);
      const [image, x, y] = drawImage.mock.calls.at(-1)!;
      return [(image as { src: string }).src, x, y];
    });
    expect(crops[0][0]).toBe('/art/props.webp');
    expect(crops.slice(1)).toEqual([0, 1, 2, 3, 4].map(row => ['/art/sets.webp', 216, row * 216]));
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
    expect(sprite(ctx, 'dizzy', 3, 0, 0, 40)).toBe(false);
    images[0].complete = true;
    expect(sprite(ctx, 'dizzy', 3, 0, 0, 40)).toBe(true);
    expect(drawImage).toHaveBeenCalledWith(images[0],400,300,400,300,-20,-20,40,40);
    expect(sprite(ctx, 'dizzy', 4, 0, 0, 40)).toBe(false);
    expect(sprite(ctx, 'heads', 7, 20, 10, 20)).toBe(false);
    images[1].complete = true;
    expect(sprite(ctx, 'heads', 7, 20, 10, 20)).toBe(true);
    expect(drawImage).toHaveBeenCalledWith(images[1],600,150,200,150,10,0,20,20);
    expect(images).toHaveLength(2);
  });
});
