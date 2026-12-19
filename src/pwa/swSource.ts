// Builds the production service worker source from sw.template.js + the emitted asset list.

export const SW_VERSION_TOKEN = '__SW_VERSION__';
export const SW_PRECACHE_TOKEN = '__SW_PRECACHE__';

export function buildServiceWorkerSource(
  template: string,
  precacheFiles: readonly string[],
  version: string,
): string {
  const unique = Array.from(new Set(precacheFiles)).sort();
  return template
    .split(SW_VERSION_TOKEN)
    .join(version)
    .split(SW_PRECACHE_TOKEN)
    .join(JSON.stringify(unique, null, 2));
}
