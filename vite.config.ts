import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { buildServiceWorkerSource } from './src/pwa/swSource';

/** Static public files that are always part of the offline app shell. */
const SHELL_FILES = [
  './',
  'art/splash.webp',
  'art/logo.webp',
  'art/venues.webp',
  'art/diner.webp',
  'art/beach.webp',
  'art/space.webp',
  'art/plates.webp',
  'art/props.webp',
  'art/service.webp',
  'art/heads.png',
  'art/outfits.png',
  'art/crew.png',
  'art/details.png',
  'art/gestures.png',
  'art/wardrobe.webp',
  'art/friends.png',
  'art/impatient.png',
  'art/frowns.png',
  'art/dizzy.png',
  'index.html',
  'manifest.webmanifest',
  'favicon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
];

/** Emits dist/sw.js with a build-hash cache version and the hashed asset precache list. */
function serviceWorkerPlugin(): Plugin {
  return {
    name: 'dizzys-diner-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const assetFiles = Object.keys(bundle).filter((name) => /\.(js|css|webp)$/.test(name));
      const hash = createHash('sha256');
      for (const name of assetFiles.sort()) hash.update(name);
      for (const name of ['index.html', 'manifest.webmanifest']) hash.update(name);
      // A repaint of a public asset must invalidate installed offline copies too.
      for (const file of SHELL_FILES.slice(1)) {
        hash.update(readFileSync(file === 'index.html' ? file : 'public/' + file));
      }
      const version = hash.digest('hex').slice(0, 12);
      const template = readFileSync(new URL('./src/pwa/sw.template.js', import.meta.url), 'utf8');
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: buildServiceWorkerSource(template, [...SHELL_FILES, ...assetFiles], version),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorkerPlugin()],
  base: '/',
  envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
  },
});
