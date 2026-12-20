import { describe, expect, it } from 'vitest';
import { dyeOutfit } from '../../src/renderer/outfitDye';

describe('Character costume dye', () => {
  const cherry = [201, 26, 42, 255];
  const trim = [50, 19, 32, 255, 255, 245, 234, 255, 255, 190, 42, 255, 201, 26, 42, 0];

  it('keeps plum, ink, ivory, gold, transparent pixels and red assignments intact', () => {
    const bytes = new Uint8ClampedArray([...cherry, ...trim]);
    dyeOutfit(bytes, 'green', 15);
    dyeOutfit(bytes, 'red', 0);
    expect([...bytes]).toEqual([...cherry, ...trim]);
    dyeOutfit(bytes, 'blue', 0);
    expect([...bytes.slice(4)]).toEqual(trim);
  });

  it.each(['green', 'yellow', 'blue', 'purple'] as const)('shifts cherry to %s without flattening shadows', color => {
    const expected = { green: 'gbr', yellow: 'rgb', blue: 'bgr', purple: 'brg' };
    const bytes = new Uint8ClampedArray([...cherry, 100, 13, 21, 127]);
    for (let cell = 0; cell < 15; cell++) {
      const copy = bytes.slice();
      dyeOutfit(copy, color, cell);
      const channels = [0, 1, 2].sort((a, b) => copy[b] - copy[a]);
      expect(channels.map(i => 'rgb'[i]).join('')).toBe(expected[color]);
      expect(copy[channels[0]]).toBeGreaterThan(copy[4 + channels[0]]);
      expect([copy[3], copy[7]]).toEqual([255, 127]);
    }
  });
});
