import { expect, test } from '@playwright/test';
import { characterSheets } from '../../src/renderer/art';
import { assertZeroRuntimeErrors, attachTelemetry, openGame } from './helpers/dinerDriver';

test('Character sheets keep transparent gutters and stable expression anchors @sheets', async ({page}) => {
  const telemetry = attachTelemetry(page);
  await openGame(page);
  const result = await page.evaluate(async names => {
    const centers: Record<string, number[][]> = {};
    let gutter = Infinity;
    for (const name of names) {
      const image = new Image();
      image.src = '/art/' + name + '.webp';
      await image.decode();
      const cols = name === 'crew' || name === 'dizzy' || name === 'gestures' ? 2 : 4;
      const canvas = document.createElement('canvas');
      const w = canvas.width = image.naturalWidth, h = canvas.height = image.naturalHeight;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, w, h).data;
      centers[name] = [];
      for (let row = 0; row < cols; row++) for (let col = 0; col < cols; col++) {
        const x0 = Math.round(col * w / cols), x1 = Math.round((col + 1) * w / cols);
        const y0 = Math.round(row * h / cols), y1 = Math.round((row + 1) * h / cols);
        let mass = 0, sx = 0, sy = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          const alpha = pixels[(y * w + x) * 4 + 3];
          if (!alpha) continue;
          gutter = Math.min(gutter, x - x0, y - y0, x1 - x - 1, y1 - y - 1);
          mass += alpha;
          sx += x * alpha;
          sy += y * alpha;
        }
        if (!mass) throw Error('Empty sprite in ' + name + ' at ' + col + ', ' + row);
        centers[name].push([sx / mass, sy / mass]);
      }
    }
    const drift = (from: string, to: string) => centers[from].map(([x,y], i) =>
      Math.hypot(x - centers[to][i][0], y - centers[to][i][1]));
    return { gutter, offsets: [...drift('heads', 'frowns'), ...drift('friends', 'impatient')] };
  }, characterSheets);
  expect(result.gutter).toBeGreaterThanOrEqual(2);
  expect(result.offsets).toHaveLength(32);
  // Under half a world pixel at the 46-unit head size, including every VIP.
  expect(Math.max(...result.offsets)).toBeLessThan(2);
  assertZeroRuntimeErrors(telemetry);
});
