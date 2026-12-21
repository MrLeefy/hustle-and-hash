export type Mouth = 'grin' | 'smile' | 'focus' | 'talk' | 'breath' | 'gasp' | 'wince' | 'worry';

type Ink = Exclude<Mouth, 'smile' | 'focus' | 'talk'>;
export interface MouthPose {
  ink: Ink;
  width: number;
  height: number;
  turn: number;
  focus: number;
  press: number;
}

const poses: Record<Mouth, MouthPose> = {
  grin:   { ink: 'grin',   width: 1,   height: 1,   turn: 0, focus: 0, press: 0 },
  smile:  { ink: 'grin',   width: .92, height: .64, turn: 1, focus: 0, press: 0 },
  focus:  { ink: 'grin',   width: .77, height: .40, turn: 1, focus: 1, press: 0 },
  talk:   { ink: 'grin',   width: .88, height: .82, turn: 1, focus: 0, press: 0 },
  breath: { ink: 'breath', width: 1,   height: 1,   turn: 0, focus: 0, press: 0 },
  gasp:   { ink: 'gasp',   width: 1,   height: 1,   turn: 0, focus: 0, press: 0 },
  wince:  { ink: 'wince',  width: 1,   height: 1,   turn: 0, focus: 0, press: 0 },
  worry:  { ink: 'worry',  width: 1,   height: 1,   turn: 0, focus: 0, press: 0 },
};

export function restingPose(mouth: Mouth) {
  return poses[mouth];
}

function ease(t: number) {
  return t * t * (3 - 2 * t);
}

function duration(from: Mouth, to: Mouth) {
  if (to === 'gasp') return .105;
  if (from === 'talk' || to === 'talk' || to === 'breath') return .135;
  if (to === 'wince') return .155;
  if (to === 'worry' || from === 'breath') return .21;
  return to === 'grin' ? .28 : .32;
}

// One track per renderer. Only the game's animation clock advances it.
// Retarget from the visible pose, including halfway through a syllable.
export class DizzyMotion {
  private last = -Infinity;
  private start = 0;
  private seconds = 0;
  private target: Mouth = 'grin';
  private from = poses.grin;

  reset() {
    this.last = -Infinity;
  }

  sample(mouth: Mouth, time: number): MouthPose {
    if (time < this.last || time - this.last > .4) {
      this.target = mouth;
      this.seconds = 0;
    } else if (this.target !== mouth) {
      this.from = this.at(time);
      this.start = time;
      this.seconds = duration(this.target, mouth);
      this.target = mouth;
    }
    this.last = time;
    return this.at(time);
  }

  private at(time: number): MouthPose {
    const end = poses[this.target];
    if (!this.seconds || time >= this.start + this.seconds) return end;
    const t = (time - this.start) / this.seconds;
    const start = this.from;
    const progress = ease(t);
    const focus = start.focus + (end.focus - start.focus) * progress;
    if (start.ink === end.ink) {
      return {
        ink: end.ink, focus,
        width: start.width + (end.width - start.width) * progress,
        height: start.height + (end.height - start.height) * progress,
        turn: start.turn + (end.turn - start.turn) * progress,
        press: start.press * (1 - progress),
      };
    }
    // Different silhouettes meet at the same gently pressed lips. Never
    // superimpose two sets of teeth, even when switching mid-expression.
    const close = .42 * (1 - start.press);
    if (t < close) return { ...start, focus, press: start.press + (1 - start.press) * ease(t / close) };
    return { ...end, focus, press: 1 - ease((t - close) / (1 - close)) };
  }
}
