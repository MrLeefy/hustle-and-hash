// Builds the production service worker source from sw.template.js + the emitted asset list.

export const SW_VERSION_TOKEN = '__SW_VERSION__';
export const SW_PRECACHE_TOKEN = '__SW_PRECACHE__';
export const SW_DIGESTS_TOKEN = '__SW_DIGESTS__';

export function buildServiceWorkerSource(
  template: string,
  precacheFiles: readonly string[],
  version: string,
  /** SHA-256 of files that keep the same URL when their contents change. */
  digests: Readonly<Record<string, string>> = {},
): string {
  const unique = Array.from(new Set(precacheFiles)).sort();
  return template
    .split(SW_VERSION_TOKEN)
    .join(version)
    .split(SW_PRECACHE_TOKEN)
    .join(JSON.stringify(unique, null, 2))
    .split(SW_DIGESTS_TOKEN)
    .join(JSON.stringify(digests, null, 2));
}
