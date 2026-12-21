import { createHash } from 'node:crypto';

// Build only. Keep the manifest URL, id, scope and launch URL stable across
// renames. A single revision covers both launcher labels and every icon.
export function buildInstallMetadata(source: string, readIcon: (path: string) => Uint8Array) {
  const manifest: { name: string; short_name: string; icons: { src: string }[] } = JSON.parse(source);
  const paths = [...manifest.icons.map(icon => icon.src), '/icons/apple-touch-icon.png'];
  const hash = createHash('sha256').update(JSON.stringify([manifest.name, manifest.short_name]));
  for (const path of paths) hash.update(path).update(readIcon(path));
  const revision = hash.digest('hex').slice(0, 12);
  // The original paths still work for older installations during rollout.
  const versioned = (path: string) => path + '?v=' + revision;
  for (const icon of manifest.icons) icon.src = versioned(icon.src);

  return {
    manifest: JSON.stringify(manifest, null, 2) + '\n',
    iconPaths: paths.map(path => versioned(path).slice(1)),
    updateHtml(html: string) {
      for (const path of paths) {
        html = html.replaceAll('href="' + path + '"', 'href="' + versioned(path) + '"');
      }
      return html.replace(/(<meta name="(apple-mobile-web-app-title|application-name)" content=")[^"]*/g,
        (_, prefix: string, key: string) => {
          const name = key === 'application-name' ? manifest.name : manifest.short_name;
          return prefix + name.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
        });
    },
  };
}
