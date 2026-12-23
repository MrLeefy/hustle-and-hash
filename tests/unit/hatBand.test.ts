import { expect, it } from 'vitest';
import { onHatBand } from '../../src/renderer/hatBand';

it('keeps hair dye off the sailor cap band and bow, and nowhere else', () => {
  expect(onHatBand('sailor_cap2', 150, 115)).toBe(true);
  expect(onHatBand('sailor_cap2', 150, 165)).toBe(false);
  expect(onHatBand('sailor_cap0', 220, 120)).toBe(true);
  expect(onHatBand('sailor_cap3', 235, 205)).toBe(true);
  expect(onHatBand('sailor_cap3', 195, 230)).toBe(false);
  expect(onHatBand('none2', 150, 115)).toBe(false);
});
