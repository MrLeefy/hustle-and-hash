import { describe, expect, it } from 'vitest';
import {
  allocateId,
  nextChance,
  nextFloat,
  nextInt,
  nextRange,
  nextUint32,
  normalizeSeed,
  pickOne,
  shuffle,
  weightedPick,
} from '../../src/engine/rng';

describe('src/engine/rng — Pure Deterministic Mulberry32 PRNG', () => {
  it('produces bit-identical sequences across 1,000 calls for identical seeds', () => {
    let s1 = normalizeSeed(20141001);
    let s2 = normalizeSeed(20141001);

    for (let i = 0; i < 1000; i++) {
      const r1 = nextFloat(s1);
      const r2 = nextFloat(s2);
      expect(r1.value).toBe(r2.value);
      expect(r1.nextState).toBe(r2.nextState);
      expect(r1.value).toBeGreaterThanOrEqual(0);
      expect(r1.value).toBeLessThan(1);
      s1 = r1.nextState;
      s2 = r2.nextState;
    }
  });

  it('diverges cleanly for distinct seeds and normalizes edge seeds safely', () => {
    const edgeSeeds = [0, -1, 0xffffffff, 123.7, -999.9, Number.NaN, Number.POSITIVE_INFINITY];
    for (const raw of edgeSeeds) {
      const norm = normalizeSeed(raw);
      expect(Number.isInteger(norm)).toBe(true);
      expect(norm).toBeGreaterThanOrEqual(0);
      expect(norm).toBeLessThanOrEqual(0xffffffff);
    }

    // Seed 0 must not degenerate to constant 0
    let state = normalizeSeed(0);
    const uniqueValues = new Set<number>();
    for (let i = 0; i < 20; i++) {
      const step = nextUint32(state);
      uniqueValues.add(step.value);
      state = step.nextState;
    }
    expect(uniqueValues.size).toBeGreaterThan(15);

    // Distinct seeds produce distinct streams
    const streamA: number[] = [];
    const streamB: number[] = [];
    let a = normalizeSeed(42);
    let b = normalizeSeed(43);
    for (let i = 0; i < 20; i++) {
      const ra = nextUint32(a);
      const rb = nextUint32(b);
      streamA.push(ra.value);
      streamB.push(rb.value);
      a = ra.nextState;
      b = rb.nextState;
    }
    expect(streamA).not.toEqual(streamB);
  });

  it('respects inclusive bounds in nextInt, reversed bounds, single-value ranges, and nextRange', () => {
    let s = normalizeSeed(777);
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) {
      const r = nextInt(s, 3, 7);
      expect(Number.isInteger(r.value)).toBe(true);
      expect(r.value).toBeGreaterThanOrEqual(3);
      expect(r.value).toBeLessThanOrEqual(7);
      seen.add(r.value);
      s = r.nextState;
    }
    expect(seen).toEqual(new Set([3, 4, 5, 6, 7]));

    // Single-value range still advances state
    const single = nextInt(s, 5, 5);
    expect(single.value).toBe(5);
    expect(single.nextState).not.toBe(s);

    // Reversed bounds handled cleanly
    const rev = nextInt(single.nextState, 10, 6);
    expect(rev.value).toBeGreaterThanOrEqual(6);
    expect(rev.value).toBeLessThanOrEqual(10);

    // nextRange stays within [min, max)
    let rs = normalizeSeed(12345);
    for (let i = 0; i < 200; i++) {
      const r = nextRange(rs, -2.5, 4.5);
      expect(r.value).toBeGreaterThanOrEqual(-2.5);
      expect(r.value).toBeLessThan(4.5);
      rs = r.nextState;
    }
    const degenerate = nextRange(rs, 10, 5);
    expect(degenerate.value).toBe(10);
    expect(degenerate.nextState).not.toBe(rs);
  });

  it('supports Bernoulli nextChance, pure pickOne, weightedPick, and pure Fisher-Yates shuffle', () => {
    const alwaysTrue = nextChance(100, 1);
    const alwaysFalse = nextChance(100, 0);
    expect(alwaysTrue.value).toBe(true);
    expect(alwaysFalse.value).toBe(false);
    expect(alwaysTrue.nextState).toBe(alwaysFalse.nextState);

    const items = ['red', 'blue', 'green', 'yellow', 'purple'] as const;
    const itemsCopy = [...items];
    const picked = pickOne(999, items);
    expect(items).toContain(picked.value);
    expect(items).toEqual(itemsCopy);
    expect(() => pickOne(999, [])).toThrow(RangeError);

    // Weighted pick honors zero/negative weights and produces expected distribution
    const entries = [
      { item: 'never', weight: 0 },
      { item: 'also_never', weight: -5 },
      { item: 'heavy', weight: 90 },
      { item: 'light', weight: 10 },
    ];
    let ws = normalizeSeed(555);
    let heavyCount = 0;
    let lightCount = 0;
    for (let i = 0; i < 1000; i++) {
      const r = weightedPick(ws, entries);
      expect(r.value).not.toBe('never');
      expect(r.value).not.toBe('also_never');
      if (r.value === 'heavy') heavyCount += 1;
      if (r.value === 'light') lightCount += 1;
      ws = r.nextState;
    }
    expect(heavyCount).toBeGreaterThan(800);
    expect(lightCount).toBeGreaterThan(50);
    expect(() => weightedPick(ws, [])).toThrow(RangeError);
    expect(() => weightedPick(ws, [{ item: 'a', weight: 0 }])).toThrow(RangeError);

    // Pure shuffle returns permutation without mutating input
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const shufA = shuffle(normalizeSeed(888), input);
    const shufB = shuffle(normalizeSeed(888), input);
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(shufA.value).toEqual(shufB.value);
    expect([...shufA.value].sort((a, b) => a - b)).toEqual(input);
    expect(shufA.value).not.toEqual(input);

    // Empty / singleton shuffle safe
    expect(shuffle(123, []).value).toEqual([]);
    expect(shuffle(123, ['only']).value).toEqual(['only']);
  });

  it('allocates strictly monotonic deterministic IDs with allocateId', () => {
    const tracker = { nextEntitySeq: 1 };
    expect(allocateId(tracker, 'party')).toBe('party_1');
    expect(allocateId(tracker, 'spill')).toBe('spill_2');
    expect(allocateId(tracker, 'act')).toBe('act_3');
    expect(tracker.nextEntitySeq).toBe(4);
  });
});
