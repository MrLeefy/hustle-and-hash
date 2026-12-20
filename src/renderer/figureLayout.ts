import type { WaitressState } from '../types';

// One world scale for Pip, Bram and every guest. A seated character bends
// at the hips behind the table. Only the camera may resize the figure.
export const FIGURE_SCALE = .88;
export const HEAD_SIZE = 46;

export function stridePhase(pip: WaitressState) {
  return pip.animTimer * (pip.shoeTier === 3 ? 12 : 19);
}

export { lineMember, lineOffset, lineWidth, seatAnchor } from '../data/guestLayout';
