import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { buildServiceWorkerSource } from './src/pwa/swSource';
import { buildInstallMetadata } from './src/pwa/manifestBuild';

/** Static public files that are always part of the offline app shell. */
const SHELL_FILES = [
  './',
  'art/splash.webp',
  'art/logo.webp',
  'art/venues.webp',
  'art/postcards.webp', 'art/saloon.webp', 'art/lodge.webp', 'art/studio.webp', 'art/specialties.webp',
  'art/diner.webp',
  'art/beach.webp',
  'art/space.webp',
  'art/plates.webp',
  'art/props.webp',
  'art/service.webp',
  'art/sets.webp',
  'art/heads.webp',
  'art/regulars.webp',
  'art/outfits.webp',
  'art/crew.webp',
  'art/details.webp',
  'art/gestures.webp',
  'art/wardrobe.webp',
  'art/friends.webp',
  'art/kin.webp',
  'art/impatient.webp',
  'art/frowns.webp',
  'art/dizzy.webp',
  'index.html',
  'manifest.webmanifest',
  'favicon.svg',
];

/** Emits dist/sw.js with a build-hash cache version and the hashed asset precache list. */
function serviceWorkerPlugin(): Plugin {
  const install = buildInstallMetadata(
    readFileSync('public/manifest.webmanifest', 'utf8'),
    path => readFileSync('public' + path),
  );
  return {
    name: 'dizzys-diner-service-worker',
    apply: 'build',
    transformIndexHtml: install.updateHtml,
    generateBundle(_options, bundle) {
      this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: install.manifest });
      const assetFiles = Object.keys(bundle).filter((name) => /\.(js|css|webp)$/.test(name));
      const template = readFileSync(new URL('./src/pwa/sw.template.js', import.meta.url), 'utf8');
      const hash = createHash('sha256');
      for (const name of assetFiles.sort()) hash.update(name);
      hash.update(template);
      hash.update(install.manifest);
      // A repaint of a public asset must invalidate installed offline copies too.
      const digests: Record<string, string> = {};
      for (const file of SHELL_FILES.slice(1)) {
        const bytes = readFileSync(file === 'index.html' ? file : 'public/' + file);
        hash.update(bytes);
        if (file.startsWith('art/')) digests[file] = createHash('sha256').update(bytes).digest('hex');
      }
      const version = hash.digest('hex').slice(0, 12);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: buildServiceWorkerSource(template, [...SHELL_FILES, ...install.iconPaths, ...assetFiles], version, digests),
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
