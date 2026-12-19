// Renders public/favicon.svg into the PWA PNG icons (public/icons/*) with headless Chromium.
// Usage: PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright node scripts/gen-icons.mjs
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const svg = readFileSync(new URL('../public/favicon.svg', import.meta.url), 'utf8');
const outDir = new URL('../public/icons/', import.meta.url);
mkdirSync(outDir, { recursive: true });
const dataUri = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;

/** @param {number} size @param {number} scale @param {string|null} bg */
function html(size, scale, bg) {
  const inner = Math.round(size * scale);
  return `<!doctype html><html><body style="margin:0;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;background:${bg ?? 'transparent'}"><img src="${dataUri}" width="${inner}" height="${inner}" /></body></html>`;
}

const targets = [
  { file: 'icon-192.png', size: 192, scale: 1, bg: null },
  { file: 'icon-512.png', size: 512, scale: 1, bg: null },
  // Maskable: full-bleed violet background, art kept inside the 80% safe zone.
  { file: 'icon-maskable-512.png', size: 512, scale: 0.72, bg: '#7B3FA0' },
  { file: 'apple-touch-icon.png', size: 180, scale: 0.86, bg: '#7B3FA0' },
];

const browser = await chromium.launch();
try {
  for (const t of targets) {
    const page = await browser.newPage({ viewport: { width: t.size, height: t.size }, deviceScaleFactor: 1 });
    await page.setContent(html(t.size, t.scale, t.bg));
    await page.waitForFunction(() => document.images[0]?.complete);
    const buf = await page.screenshot({ omitBackground: t.bg === null, type: 'png' });
    writeFileSync(new URL(t.file, outDir), buf);
    await page.close();
    console.log('wrote', t.file, buf.length);
  }
} finally {
  await browser.close();
}
