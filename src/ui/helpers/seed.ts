// Pure URL ?seed=<number> parsing & deterministic run seeding helpers (Node-testable).

import { normalizeSeed } from '../../engine';

export interface ParsedSeedResult {
  readonly seed: number;
  readonly isExplicit: boolean;
}

/**
 * Parses `?seed=<number>` from a query string (e.g. `window.location.search`).
 * - Valid finite numeric string -> `normalizeSeed(n)` with `isExplicit: true`.
 * - Missing, blank, non-numeric, NaN, or Infinity -> `normalizeSeed(fallbackFn())` with `isExplicit: false`.
 */
export function parseSeedFromSearch(
  search: string,
  fallbackFn: () => number = () => Date.now(),
): ParsedSeedResult {
  const trimmedSearch = search.trim();
  if (trimmedSearch.length > 0) {
    const params = new URLSearchParams(trimmedSearch.startsWith('?') ? trimmedSearch : `?${trimmedSearch}`);
    const raw = params.get('seed');
    if (raw !== null) {
      const cleaned = raw.trim();
      if (cleaned.length > 0) {
        const parsed = Number(cleaned);
        if (Number.isFinite(parsed)) {
          return {
            seed: normalizeSeed(parsed),
            isExplicit: true,
          };
        }
      }
    }
  }

  return {
    seed: normalizeSeed(fallbackFn()),
    isExplicit: false,
  };
}

/**
 * Resolves the seed for launching or restarting a shift.
 * When `?seed=<number>` is explicitly supplied in the URL, preserves that exact seed
 * for deterministic runs; otherwise allocates a fresh normalized seed.
 */
export function resolveShiftSeed(
  search: string,
  runSequence: number,
  fallbackFn: () => number = () => Date.now(),
): number {
  const parsed = parseSeedFromSearch(search, () => fallbackFn() + runSequence * 9973);
  return parsed.seed;
}
