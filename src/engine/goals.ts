import type { GameState } from '../types';

const LEAVING = new Set(['PAID_LEAVING', 'WALKOUT_ANGRY', 'WALKOUT_JINX']);

/** Groups still to serve, whether they are inside or on their way. */
export function groupsLeft(state: Pick<GameState, 'parties' | 'totalPlannedParties' | 'nextWaveIndex'>): number {
  return Math.max(0, state.totalPlannedParties - state.nextWaveIndex) +
    state.parties.filter(p => !LEAVING.has(p.state)).length;
}

/** True once the shift can no longer be won, however well the rest goes. */
export function goalOutOfReach(state: GameState): boolean {
  if (state.mode !== 'career' || state.result) return false;
  const goal = state.objective;
  if (goal.completed) return false;
  if (goal.failed) return true;
  if (goal.type === 'serve_parties') return state.partiesServed + groupsLeft(state) < goal.target;
  if (goal.type === 'color_matches') {
    const toSeat = state.totalPlannedParties - state.nextWaveIndex +
      state.parties.filter(p => ['ARRIVING', 'WAITING_IN_LINE', 'WAITING_BLUE_HEARTS'].includes(p.state)).length;
    return goal.current + toSeat < goal.target;
  }
  return false;
}
