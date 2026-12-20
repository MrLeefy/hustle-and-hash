import { describe, expect, it } from 'vitest';
import { fitArm } from '../../src/renderer/armPose';
import { shoulderJoint } from '../../src/renderer/costumes';

describe('Animated sleeves', () => {
  it('carries the cuff with the elbow without stretching the sleeve', () => {
    const back = shoulderJoint([-7, -56], [-9, -49], [-23, -46], .5);
    const ahead = shoulderJoint([-7, -56], [-9, -49], [1, -46], .5);
    expect(back.turn).toBeGreaterThan(0);
    expect(ahead.turn).toBeLessThan(0);
    expect(ahead.cuff[0] - back.cuff[0]).toBeGreaterThan(6);
    for (const { cuff, x, y } of [back, ahead]) {
      expect(Math.hypot(cuff[0] - x, cuff[1] - y)).toBeCloseTo(Math.hypot(2, 7));
    }
  });

  it('mirrors shoulder rolls and raises both the pivot and cuff on a wave', () => {
    const left = shoulderJoint([-10, -56], [-12, -50], [-21, -48], 1.6);
    const right = shoulderJoint([10, -56], [12, -50], [21, -48], 1.6);
    const low = shoulderJoint([-10, -56], [-12, -50], [-21, -48], 0);
    expect(left.cuff[0]).toBeCloseTo(-right.cuff[0]);
    expect(left.cuff[1]).toBeCloseTo(right.cuff[1]);
    expect(low.y - left.y).toBeCloseTo(1.6);
    expect(low.cuff[1] - left.cuff[1]).toBeCloseTo(1.6);
  });

  it('counts the hidden part of each upper arm, including long sleeves and raised elbows', () => {
    for (const covered of [4, 6.85, 9.4, 11]) {
      for (let step = 0; step < 32; step++) {
        const a = step * Math.PI / 16;
        const cuff: [number, number] = [covered * Math.cos(a), covered * Math.sin(a)];
        const { elbow, wrist } = fitArm({ cuff, covered }, [24, -21], [31, -29], 12, 10, step % 2 === 0);
        const visible = Math.hypot(elbow[0] - cuff[0], elbow[1] - cuff[1]);
        expect(visible + covered).toBeCloseTo(12);
        expect(Math.hypot(wrist[0] - elbow[0], wrist[1] - elbow[1])).toBeLessThanOrEqual(10.00001);
      }
    }
  });

  it('retains reachable grips and never stretches to hit an unreachable tray', () => {
    const shoulder = { cuff: [0, 6] as [number, number], covered: 6 };
    const grip = fitArm(shoulder, [0, 15], [13, 6], 12, 10);
    expect(grip.wrist).toEqual([13, 6]);
    const extended = fitArm(shoulder, [0, 15], [0, 40], 12, 10);
    expect(extended.wrist[1]).toBeCloseTo(22);
  });
});
