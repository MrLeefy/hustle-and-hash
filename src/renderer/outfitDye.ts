import type { SeatColor } from '../types';

// Hue in degrees. The cherry fabric in the source is centered at 355°.
// Its original saturation and value carry the folds and reflected light.
const hue = { blue: 212, green: 149, purple: 277, yellow: 46 };

export function dyeOutfit(bytes: Uint8ClampedArray, color: SeatColor, cell: number): void {
  if (color === 'red' || cell === 15) return;
  for (let i = 0; i < bytes.length; i += 4) {
    const r = bytes[i], g = bytes[i + 1], b = bytes[i + 2];
    // Restrict the conversion to the red sector. Avoid the ink, neutral
    // collars, warm gold thread and patches of the ivory undershirts.
    if (!bytes[i + 3] || r < 62 || r <= g || r <= b) continue;
    const chroma = r - Math.min(g, b);
    const saturation = chroma / r;
    const redHue = 60 * (g - b) / chroma;
    if (saturation < .16 || redHue < -28 || redHue > 13) continue;
    const h = (hue[color] + (redHue + 5) * .4) / 60;
    const value = Math.min(255, r * (color === 'yellow' ? 1.13 : 1.04));
    const c = saturation * value;
    const x = c * (1 - Math.abs(h % 2 - 1));
    const m = value - c;
    // The four target hues stay within sectors 0, 2, 3 and 4.
    bytes[i] = color === 'yellow' ? value : color === 'purple' ? x + m : m;
    bytes[i+1] = color === 'green' ? value : color === 'purple' ? m : x + m;
    bytes[i+2] = color === 'yellow' ? m : color === 'green' ? x + m : value;
  }
}
