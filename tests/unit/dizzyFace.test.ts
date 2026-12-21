import { describe, expect, it } from 'vitest';
import { DEFAULT_VENUE_UPGRADES } from '../../src/data';
import { slipDuration } from '../../src/engine/guestWalk';
import { createInitialWaitressState } from '../../src/engine/pathfinding';
import { DizzyMotion, restingPose } from '../../src/renderer/dizzyMotion';
import { dizzyExpression } from '../../src/renderer/dizzyFace';

const start = () => createInitialWaitressState({ x: 0, y: 0 }, DEFAULT_VENUE_UPGRADES, [], 'none');

describe('Dizzy expressions', () => {
  it('blinks without changing the resting mouth, including under hats', () => {
    const dizzy = start();
    expect(dizzyExpression(dizzy, 2.5)).toEqual({ mouth: 'smile', closed: false });
    dizzy.equippedHat = 'astro_helmet';
    expect(dizzyExpression(dizzy, 2.65)).toEqual({ mouth: 'smile', closed: true });
    expect(dizzyExpression(dizzy, 2.8)).toEqual({ mouth: 'smile', closed: false });
  });

  it('uses the remaining stroke time to concentrate, breathe and relax', () => {
    const dizzy = start();
    dizzy.animState = 'mop_spill';
    const beats = [2.3, 1.6, 1, .2].map(seconds => {
      dizzy.taskTimer = seconds;
      return dizzyExpression(dizzy, 1).mouth;
    });
    expect(beats).toEqual(['focus', 'breath', 'focus', 'smile']);
  });

  it('reacts to tips and walkouts without overriding the stages of a slip', () => {
    const dizzy = start();
    expect(dizzyExpression(dizzy, 2, 'walkout').mouth).toBe('worry');
    expect(dizzyExpression(dizzy, 2, 'tip').mouth).toBe('grin');
    dizzy.slipRemaining = slipDuration();
    expect(dizzyExpression(dizzy, 2, 'tip').mouth).toBe('gasp');
    dizzy.slipRemaining -= .35;
    expect(dizzyExpression(dizzy, 2, 'walkout')).toEqual({ mouth: 'wince', closed: true });
    dizzy.slipRemaining = .2;
    expect(dizzyExpression(dizzy, 2).mouth).toBe('worry');
  });

  it('changes mouth shape while chatting and returns to a grin for service', () => {
    const dizzy = start();
    dizzy.animState = 'soothe';
    expect([.1, .3, .75].map(t => dizzyExpression(dizzy, t).mouth)).toEqual(['talk', 'breath', 'smile']);
    dizzy.animState = 'serve';
    expect(dizzyExpression(dizzy, 2).mouth).toBe('grin');
  });
});

describe('Dizzy expression transitions', () => {
  it('keeps the original wardrobe smile across entire idle cycles and blinks', () => {
    const dizzy = start();
    for (let i = 0; i <= 520; i++) {
      const t = i / 30;
      const portrait = dizzyExpression(dizzy, t, 'portrait');
      expect(portrait.mouth).toBe('grin');
      expect(portrait.closed).toBe(dizzyExpression(dizzy, t).closed);
    }
  });

  it('eases both smile dimensions on the body clock at different frame rates', () => {
    const samples = [30, 60, 120].map(fps => {
      const track = new DizzyMotion();
      track.sample('grin', 0);
      expect(track.sample('focus', .01)).toEqual(restingPose('grin'));
      let height = 1;
      for (let i = 1; i < fps / 5; i++) {
        const current = track.sample('focus', .01 + i / fps);
        expect(current.height).toBeLessThan(height);
        height = current.height;
      }
      const pose = track.sample('focus', .21);
      expect(pose.width).toBeGreaterThan(.77);
      expect(pose.width).toBeLessThan(1);
      expect(track.sample('focus', .21)).toEqual(pose);
      expect(track.sample('focus', .35)).toEqual(restingPose('focus'));
      return pose;
    });
    expect(samples[0]).toEqual(samples[1]);
    expect(samples[0]).toEqual(samples[2]);
  });

  it('takes interruptions from the displayed pose and reaches a gasp before the wince', () => {
    const track = new DizzyMotion();
    track.sample('grin', 0);
    track.sample('smile', .04);
    const halfway = track.sample('smile', .2);
    expect(track.sample('worry', .2)).toEqual(halfway);
    const closing = track.sample('worry', .25);
    expect(closing.press).toBeGreaterThan(0);
    expect(track.sample('gasp', .25)).toEqual(closing);
    expect(track.sample('gasp', .37)).toEqual(restingPose('gasp'));
  });

  it('starts clean on a new shift, clock rewind, or resume after a long gap', () => {
    const track = new DizzyMotion();
    track.sample('smile', 1);
    track.sample('breath', 1.02);
    expect(track.sample('talk', .7)).toEqual(restingPose('talk'));
    expect(track.sample('focus', 2)).toEqual(restingPose('focus'));
    track.reset();
    expect(track.sample('grin', 2.01)).toEqual(restingPose('grin'));
  });
});
