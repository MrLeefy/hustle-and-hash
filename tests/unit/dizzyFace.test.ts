import { describe, expect, it } from 'vitest';
import { DEFAULT_VENUE_UPGRADES } from '../../src/data';
import { slipDuration } from '../../src/engine/guestWalk';
import { createInitialWaitressState } from '../../src/engine/pathfinding';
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
