// Pure deterministic Mulberry32 PRNG — zero ambient randomness, zero hidden global state.

export interface RngResult<T> {
  readonly value: T;
  readonly nextState: number;
}

export interface WeightedEntry<T> {
  readonly item: T;
  readonly weight: number;
}

const DEFAULT_FALLBACK_SEED = 0x6d2b79f5;

/** Epsilon tolerance preventing IEEE-754 float64 substep drift on exact-duration timer boundaries. */
export const TIMER_EPS = 1e-6;

/**
 * Normalizes any finite numeric seed (signed, float, or 0) into an unsigned 32-bit integer.
 * Non-finite inputs fall back deterministically to 0x6d2b79f5.
 */
export function normalizeSeed(seed: number): number {
  if (!Number.isFinite(seed)) {
    return DEFAULT_FALLBACK_SEED;
  }
  return Math.trunc(seed) >>> 0;
}

/**
 * Core Mulberry32 step returning a raw uint32 in [0, 0xFFFFFFFF] and the next uint32 state.
 */
export function nextUint32(rngState: number): RngResult<number> {
  const nextState = ((rngState >>> 0) + 0x6d2b79f5) >>> 0;
  let t = nextState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = (t ^ (t >>> 14)) >>> 0;
  return { value, nextState };
}

/**
 * Uniform floating-point sample strictly in [0, 1).
 */
export function nextFloat(rngState: number): RngResult<number> {
  const { value, nextState } = nextUint32(rngState);
  return { value: value / 4294967296, nextState };
}

/**
 * Uniform floating-point sample in [min, max).
 * If max <= min, returns min while still advancing rngState by one step.
 */
export function nextRange(rngState: number, min: number, max: number): RngResult<number> {
  const { value: f, nextState } = nextFloat(rngState);
  if (max <= min) {
    return { value: min, nextState };
  }
  return { value: min + f * (max - min), nextState };
}

/**
 * Uniform integer sample in [minInclusive, maxInclusive] (both bounds inclusive).
 * Gracefully handles reversed bounds and single-value ranges while always advancing rngState by 1 step.
 */
export function nextInt(
  rngState: number,
  minInclusive: number,
  maxInclusive: number,
): RngResult<number> {
  const lo = Math.ceil(Math.min(minInclusive, maxInclusive));
  const hi = Math.floor(Math.max(minInclusive, maxInclusive));
  const { value: f, nextState } = nextFloat(rngState);
  if (hi <= lo) {
    return { value: lo, nextState };
  }
  const span = hi - lo + 1;
  return { value: lo + Math.floor(f * span), nextState };
}

/**
 * Bernoulli trial returning true with the given probability in [0, 1].
 * Always advances rngState by one step.
 */
export function nextChance(rngState: number, probability: number): RngResult<boolean> {
  const { value: f, nextState } = nextFloat(rngState);
  if (probability <= 0) {
    return { value: false, nextState };
  }
  if (probability >= 1) {
    return { value: true, nextState };
  }
  return { value: f < probability, nextState };
}

/**
 * Uniformly selects one element from a non-empty readonly array.
 * Throws RangeError if items is empty.
 */
export function pickOne<T>(rngState: number, items: readonly T[]): RngResult<T> {
  if (items.length === 0) {
    throw new RangeError('pickOne requires a non-empty array');
  }
  const { value: idx, nextState } = nextInt(rngState, 0, items.length - 1);
  return { value: items[idx], nextState };
}

/**
 * Weighted random selection over entries with positive finite weights (<= 0 or NaN treated as 0).
 * Throws RangeError if entries is empty or total positive weight <= 0.
 */
export function weightedPick<T>(
  rngState: number,
  entries: readonly WeightedEntry<T>[],
): RngResult<T> {
  if (entries.length === 0) {
    throw new RangeError('weightedPick requires at least one entry');
  }
  let totalWeight = 0;
  let lastPositiveIndex = -1;
  for (let i = 0; i < entries.length; i++) {
    const w = entries[i].weight;
    if (Number.isFinite(w) && w > 0) {
      totalWeight += w;
      lastPositiveIndex = i;
    }
  }
  if (totalWeight <= 0 || lastPositiveIndex < 0) {
    throw new RangeError('weightedPick requires positive total weight');
  }

  const { value: f, nextState } = nextFloat(rngState);
  const threshold = f * totalWeight;
  let acc = 0;
  for (let i = 0; i < entries.length; i++) {
    const w = entries[i].weight;
    if (!Number.isFinite(w) || w <= 0) continue;
    acc += w;
    if (threshold < acc) {
      return { value: entries[i].item, nextState };
    }
  }
  return { value: entries[lastPositiveIndex].item, nextState };
}

/**
 * Pure Fisher-Yates shuffle returning a new array without mutating the input.
 */
export function shuffle<T>(rngState: number, items: readonly T[]): RngResult<T[]> {
  const copy = items.slice();
  let current = rngState >>> 0;
  for (let i = copy.length - 1; i > 0; i--) {
    const step = nextInt(current, 0, i);
    current = step.nextState;
    const j = step.value;
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return { value: copy, nextState: current };
}

/**
 * Allocates a deterministic monotonic entity ID on a cloned simulation draft.
 */
export function allocateId(state: { nextEntitySeq: number }, prefix: string): string {
  const seq = state.nextEntitySeq;
  state.nextEntitySeq = seq + 1;
  return `${prefix}_${seq}`;
}
