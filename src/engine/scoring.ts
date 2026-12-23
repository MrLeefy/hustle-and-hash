// original Dizzys Diner scoring, Action Chains, Color Matches, Tips, Objectives & Shift Results.

import type {
  ActionChainState,
  ChainableActionType,
  ColorChainState,
  CustomerParty,
  EndlessVenueConfig,
  GameMode,
  GameState,
  HatId,
  ShiftOutfit,
  LevelConfig,
  ObjectiveState,
  ScoreBreakdown,
  SeatColor,
  ShiftFailReason,
  ShiftResult,
  TableState,
  VenueUpgrades,
} from '../types';
import {
  BASE_ACTION_POINTS,
  CHAINABLE_ACTIONS,
  COLOR_MATCH_BASE_POINTS,
  CUSTOMER_ARCHETYPES,
  endlessCoins,
  ENDLESS_LEVELS,
  comebackGoal,
  hatBonus,
  HAZARD_INTERRUPT_BONUS_POINTS,
  HEART_TIP_POINTS_PER_HEART,
  MAX_ACTION_CHAIN,
  MAX_COLOR_STREAK,
  SCORE_PER_COIN,
  JINX_ESCAPE_PENALTY,
  STAR_2_BONUS_COINS,
  STAR_3_BONUS_COINS,
  WALKOUT_LINE_PENALTY,
  WALKOUT_SEATED_PENALTY,
  getUpgradeTierEffect,
} from '../data';

/** Full-heart bonus tolerance so real checks collected right at ~3.0 hearts reliably qualify. */
export const FULL_HEART_TIP_THRESHOLD_DELTA = 0.1;

const CHAINABLE_ACTION_SET: ReadonlySet<string> = new Set<string>(CHAINABLE_ACTIONS);

export function createEmptyScoreBreakdown(): ScoreBreakdown {
  return {
    orderPoints: 0,
    deliveryPoints: 0,
    snackAndDrinkPoints: 0,
    checkAndTipPoints: 0,
    busPoints: 0,
    colorBonusPoints: 0,
    actionChainBonusPoints: 0,
    hazardBonusPoints: 0,
    walkoutPenalties: 0,
    totalScore: 0,
  };
}

export function createInitialActionChain(): ActionChainState {
  return {
    lastAction: null,
    streak: 0,
    maxStreakAchieved: 0,
    totalChainBonusPoints: 0,
  };
}

export function createInitialColorChain(): ColorChainState {
  return {
    totalColorMatches: 0,
    totalColorBonusPoints: 0,
    highestTableStreak: 0,
    lastMatchedColor: null,
    colorWheelSegments: [],
  };
}

export function createInitialObjective(params: {
  mode: GameMode;
  level?: LevelConfig;
  endless?: EndlessVenueConfig;
  losses?: number;
}): ObjectiveState {
  if (params.mode === 'career' && params.level) {
    const obj = comebackGoal(params.level, params.losses);
    return {
      type: obj.type,
      label: obj.label,
      target: obj.target,
      current: 0,
      // 'no_walkouts' resolves strictly at finalizeShift (false while shift runs).
      completed: false,
      failed: false,
      ...(obj.vipArchetype ? { vipArchetype: obj.vipArchetype } : {}),
    };
  }
  return {
    type: 'survive_waves',
    label: 'Survive endless waves (5 walkouts ends shift)',
    target: 1,
    current: 0,
    completed: false,
    failed: false,
  };
}

export function isChainableAction(action: string): action is ChainableActionType {
  return CHAINABLE_ACTION_SET.has(action);
}

/**
 * Single source of truth enforcing the Paper Guest Check receipt invariant:
 * breakdown.totalScore === state.score === Math.max(0, sumPositive - breakdown.walkoutPenalties).
 */
export function recomputeTotalScore(state: GameState): number {
  const b = state.breakdown;
  const sumPositive =
    b.orderPoints +
    b.deliveryPoints +
    b.snackAndDrinkPoints +
    b.checkAndTipPoints +
    b.busPoints +
    b.colorBonusPoints +
    b.actionChainBonusPoints +
    b.hazardBonusPoints;
  const total = Math.max(0, sumPositive - b.walkoutPenalties);
  b.totalScore = total;
  state.score = total;
  return total;
}

export function computeStarsForScore(
  score: number,
  thresholds: readonly [number, number, number],
): 0 | 1 | 2 | 3 {
  if (score >= thresholds[2]) return 3;
  if (score >= thresholds[1]) return 2;
  if (score >= thresholds[0]) return 1;
  return 0;
}

/**
 * Updates state.starsEarned from state.score vs starThresholds and emits
 * STAR_THRESHOLD_REACHED for each newly crossed star (1, 2, 3) on upward crossings.
 */
export function syncStarsAndEmitCrossings(state: GameState): 0 | 1 | 2 | 3 {
  const prev = state.starsEarned;
  const next = computeStarsForScore(state.score, state.starThresholds);
  state.starsEarned = next;
  if (next > prev) {
    for (let s = prev + 1; s <= next; s++) {
      state.pendingEvents.push({
        type: 'STAR_THRESHOLD_REACHED',
        star: s as 1 | 2 | 3,
        score: state.score,
      });
    }
  }
  return next;
}

/**
 * Applies the original 5-action Action Chain (x1..x5).
 * Base points go into the action's dedicated breakdown bucket;
 * extra multiplier points base * (streak - 1) go into actionChainBonusPoints
 * so there is ZERO double-counting in ScoreBreakdown.
 */
export function awardChainableAction(
  state: GameState,
  actionType: ChainableActionType,
): { basePoints: number; chainBonusPoints: number; totalPoints: number; streak: number } {
  const chain = state.actionChain;
  if (chain.lastAction === actionType) {
    chain.streak = Math.min(MAX_ACTION_CHAIN, chain.streak + 1);
  } else {
    chain.lastAction = actionType;
    chain.streak = 1;
  }
  if (chain.streak > chain.maxStreakAchieved) {
    chain.maxStreakAchieved = chain.streak;
  }

  let basePoints = BASE_ACTION_POINTS[actionType];
  if (actionType === 'CLEAR_DISHES') {
    basePoints = Math.round(basePoints * state.stations.dishBin.clearBonusMultiplier);
  }

  const bonus = state.waitress.outfit?.perks.comboBonusPct ?? 0;
  const chainBonusPoints = Math.round(basePoints * (chain.streak - 1) * (1 + bonus / 100));
  const totalPoints = basePoints + chainBonusPoints;

  switch (actionType) {
    case 'TAKE_ORDER':
      state.breakdown.orderPoints += basePoints;
      break;
    case 'DELIVER_FOOD':
      state.breakdown.deliveryPoints += basePoints;
      break;
    case 'DELIVER_DRINK_OR_DESSERT':
      state.breakdown.snackAndDrinkPoints += basePoints;
      break;
    case 'PICK_UP_CHECK':
      state.breakdown.checkAndTipPoints += basePoints;
      break;
    case 'CLEAR_DISHES':
      state.breakdown.busPoints += basePoints;
      break;
  }

  if (chainBonusPoints > 0) {
    state.breakdown.actionChainBonusPoints += chainBonusPoints;
    chain.totalChainBonusPoints += chainBonusPoints;
  }

  recomputeTotalScore(state);
  syncStarsAndEmitCrossings(state);
  syncLiveObjectiveState(state);

  return {
    basePoints,
    chainBonusPoints,
    totalPoints,
    streak: chain.streak,
  };
}

/** Every 6% of service gear adds 1% to tips. */
const SERVICE_PER_TIP = 6;

/**
 * Exact Heart Tip calculation including archetype multiplier, party size,
 * full-heart tip bonus (hearts >= maxHearts - 0.1), plush_booths upgrade, and hat tip perk.
 */
export function computeHeartTip(
  party: CustomerParty,
  upgrades: VenueUpgrades,
  equippedHat: HatId,
  pairedHat?: HatId,
  outfit?: ShiftOutfit,
): number {
  const cfg = CUSTOMER_ARCHETYPES[party.archetype];
  const plushTipMult =
    getUpgradeTierEffect('plush_booths', upgrades.plush_booths).statDelta.tipMult ?? 1.0;
  const hotFood = getUpgradeTierEffect('pass_heat_lamp', upgrades.pass_heat_lamp).statDelta.tipMult ?? 1;
  const hatTipPct = outfit?.perks.tipBonusPct ?? hatBonus(equippedHat, pairedHat, 'tipBonusPct');
  // Good service earns a little more too.
  const hatTipMult = 1 + (hatTipPct + (outfit?.perks.serviceSpeedPct ?? 0) / SERVICE_PER_TIP) / 100;

  const rawHeartTip =
    Math.max(0, party.hearts) * HEART_TIP_POINTS_PER_HEART * cfg.tipMultiplier * party.size;
  const qualifiesFullHeart = party.hearts >= party.maxHearts - FULL_HEART_TIP_THRESHOLD_DELTA;
  const fullHeartBonus = qualifiesFullHeart ? cfg.fullHeartTipBonus : 0;

  return Math.round((rawHeartTip + fullHeartBonus) * plushTipMult * hotFood * hatTipMult);
}

// Shared by check preview and settlement. Specials pay once, regardless of
// how many people ordered coffee or how many seats matched the booth.
export function checkSpecial(party: CustomerParty, checkStreak: number): number {
  switch (party.archetype) {
    case 'leilani': return party.colorMatchedOnSeat ? 150 : 0;
    case 'freya': return party.servedHotCoffee ? 150 : 0;
    case 'roxie': return party.stateTimer <= 8 ? 150 : 0;
    case 'hugo': return checkStreak >= 2 ? 200 : 0;
    default: return 0;
  }
}

export function awardCheckCollected(
  state: GameState,
  party: CustomerParty,
): { totalPoints: number; heartTip: number; tipCoins: number; chainStreak: number; extraTip: number } {
  const chainAward = awardChainableAction(state, 'PICK_UP_CHECK');
  const extraTip = checkSpecial(party, chainAward.streak);
  const heartTip = computeHeartTip(party, state.upgrades, state.equippedHat, state.pairedHat, state.waitress.outfit);
  state.breakdown.checkAndTipPoints += heartTip + extraTip;

  recomputeTotalScore(state);
  syncStarsAndEmitCrossings(state);

  const totalPoints = chainAward.totalPoints + heartTip + extraTip;
  const tipCoins = Math.max(1, Math.floor(totalPoints / SCORE_PER_COIN));
  return {
    totalPoints,
    heartTip,
    extraTip,
    tipCoins,
    chainStreak: chainAward.streak,
  };
}

/**
 * Awards non-chain-breaking Jinx catch: full Heart Tip + HAZARD_INTERRUPT_BONUS_POINTS (+50).
 */
export function awardSkipCaught(
  state: GameState,
  party: CustomerParty,
): { totalPoints: number; tipCoins: number } {
  const heartTip = computeHeartTip(party, state.upgrades, state.equippedHat, state.pairedHat, state.waitress.outfit);
  const catchBonus = HAZARD_INTERRUPT_BONUS_POINTS;

  state.breakdown.checkAndTipPoints += heartTip;
  state.breakdown.hazardBonusPoints += catchBonus;

  recomputeTotalScore(state);
  syncStarsAndEmitCrossings(state);

  const totalPoints = heartTip + catchBonus;
  const tipCoins = Math.max(1, Math.floor(totalPoints / SCORE_PER_COIN));
  return { totalPoints, tipCoins };
}

/** Shared by seating previews and the actual score award, including outfit bonuses. */
export function previewColorMatch(state: GameState, table: TableState, matchedSeats: number) {
  // Pre-painted seats start at 1x. A return visit earns the first 2x chain.
  const colorStreak = Math.min(MAX_COLOR_STREAK, table.colorStreak + 1);
  const pct = state.waitress.outfit?.perks.colorBonusPct ?? hatBonus(state.equippedHat, state.pairedHat, 'colorBonusPct');
  const colorBonus = Math.round(COLOR_MATCH_BASE_POINTS * matchedSeats * colorStreak * (1 + pct / 100));
  return { colorStreak, colorBonus };
}

/**
 * Awards Color Match points and updates ColorChainState & color_matches objective.
 * Assumes matchedSeats >= 1; caller handles repaint when matchedSeats === 0.
 */
export function awardColorMatch(
  state: GameState,
  table: TableState,
  matchedSeats: number,
  primaryMatchedColor: SeatColor,
): { colorStreak: number; colorBonus: number } {
  if (matchedSeats <= 0) {
    table.colorStreak = 1;
    return { colorStreak: 1, colorBonus: 0 };
  }

  const { colorStreak, colorBonus } = previewColorMatch(state, table, matchedSeats);
  table.colorStreak = colorStreak;

  const cc = state.colorChain;
  cc.totalColorMatches += 1;
  cc.totalColorBonusPoints += colorBonus;
  if (table.colorStreak > cc.highestTableStreak) {
    cc.highestTableStreak = table.colorStreak;
  }
  cc.lastMatchedColor = primaryMatchedColor;
  cc.colorWheelSegments = [...cc.colorWheelSegments, primaryMatchedColor].slice(-6);

  state.breakdown.colorBonusPoints += colorBonus;
  recomputeTotalScore(state);
  syncStarsAndEmitCrossings(state);
  syncLiveObjectiveState(state);

  return { colorStreak: table.colorStreak, colorBonus };
}

/**
 * Awards non-chain-breaking hazard bonus (spills, rockets, paparazzi, boss attacks).
 */
export function awardHazardBonus(
  state: GameState,
  points: number = HAZARD_INTERRUPT_BONUS_POINTS,
): number {
  const awarded = Math.max(0, Math.round(points));
  state.breakdown.hazardBonusPoints += awarded;
  recomputeTotalScore(state);
  syncStarsAndEmitCrossings(state);
  return awarded;
}

/**
 * Applies signed walkout penalty (-200 / -300 / -150), records positive magnitude
 * in breakdown.walkoutPenalties, and clamps state.score >= 0.
 */
export function applyWalkoutPenalty(
  state: GameState,
  reason: 'line' | 'seated' | 'jinx_escaped',
): { signedPenalty: number; magnitude: number } {
  const signedPenalty =
    reason === 'line'
      ? WALKOUT_LINE_PENALTY
      : reason === 'seated'
        ? WALKOUT_SEATED_PENALTY
        : JINX_ESCAPE_PENALTY;
  const magnitude = Math.abs(signedPenalty);

  state.breakdown.walkoutPenalties += magnitude;
  recomputeTotalScore(state);
  syncStarsAndEmitCrossings(state);

  return { signedPenalty, magnitude };
}

// ============================================================================
// Objective Tracking (All 10 ObjectiveTypes)
// ============================================================================

export function syncLiveObjectiveState(state: GameState): void {
  const obj = state.objective;
  switch (obj.type) {
    case 'serve_parties':
      obj.current = state.partiesServed;
      obj.completed = obj.current >= obj.target;
      break;
    case 'color_matches':
      obj.current = state.colorChain.totalColorMatches;
      obj.completed = obj.current >= obj.target;
      break;
    case 'action_chain':
      obj.current = state.actionChain.maxStreakAchieved;
      obj.completed = obj.current >= obj.target;
      break;
    case 'no_walkouts':
      obj.current = state.walkouts;
      if (state.walkouts > 0) {
        obj.failed = true;
        obj.completed = false;
      }
      // Remains completed=false during live play; finalized to true iff walkouts === 0 on finalizeShift.
      break;
    case 'satisfy_vip':
      // Once latched completed or failed on VIP check/walkout, preserve latched state.
      if (!obj.completed && !obj.failed && obj.vipArchetype) {
        const vip = state.parties.find((p) => p.archetype === obj.vipArchetype);
        if (vip) {
          obj.current = Math.round(vip.hearts * 10) / 10;
        }
      }
      break;
    case 'survive_waves': {
      const cfg = ENDLESS_LEVELS[state.venueId];
      const wavesCleared = Math.floor(state.partiesServed / cfg.partiesPerWave);
      obj.current = wavesCleared;
      obj.completed = wavesCleared >= obj.target;
      break;
    }
    case 'serve_coffees':
    case 'serve_snacks':
    case 'clean_spills':
    case 'shield_rockets':
      // Event-driven counters; only check completion threshold here.
      obj.completed = obj.current >= obj.target;
      break;
  }
}

export function recordPartyServedForObjective(state: GameState, party: CustomerParty): void {
  const obj = state.objective;
  if (obj.type === 'satisfy_vip' && obj.vipArchetype === party.archetype) {
    if (!obj.completed && !obj.failed) {
      obj.current = Math.round(party.hearts * 10) / 10;
      if (party.hearts >= obj.target - 0.001) {
        obj.completed = true;
        obj.failed = false;
      } else {
        obj.completed = false;
        obj.failed = true;
      }
    }
  }
  syncLiveObjectiveState(state);
}

export function recordCoffeeServedForObjective(state: GameState): void {
  const obj = state.objective;
  if (obj.type === 'serve_coffees') {
    obj.current += 1;
    obj.completed = obj.current >= obj.target;
  }
}

export function recordSnackServedForObjective(state: GameState): void {
  const obj = state.objective;
  if (obj.type === 'serve_snacks') {
    obj.current += 1;
    obj.completed = obj.current >= obj.target;
  }
}

export function recordSpillCleanedForObjective(state: GameState): void {
  const obj = state.objective;
  if (obj.type === 'clean_spills') {
    obj.current += 1;
    obj.completed = obj.current >= obj.target;
  }
}

export function recordRocketShieldedForObjective(state: GameState): void {
  const obj = state.objective;
  if (obj.type === 'shield_rockets') {
    obj.current += 1;
    obj.completed = obj.current >= obj.target;
  }
}

export function recordWalkoutForObjective(state: GameState, party: CustomerParty): void {
  const obj = state.objective;
  if (obj.type === 'no_walkouts') {
    obj.current = state.walkouts;
    obj.failed = true;
    obj.completed = false;
  } else if (obj.type === 'satisfy_vip' && obj.vipArchetype === party.archetype) {
    if (!obj.completed) {
      obj.current = 0;
      obj.failed = true;
      obj.completed = false;
    }
  }
}

// ============================================================================
// Shift Finalization, Stars & Coin Payout
// ============================================================================

export function finalizeShift(
  state: GameState,
  trigger: 'completed_all_parties' | 'max_walkouts',
): ShiftResult {
  // Idempotent guard if already finalized
  if (state.result !== null && (state.status === 'won' || state.status === 'lost')) {
    return state.result;
  }

  recomputeTotalScore(state);
  const obj = state.objective;

  let won = false;
  let failReason: ShiftFailReason | null = null;
  let starsEarned: 0 | 1 | 2 | 3 = 0;
  let wavesCleared = 0;

  if (state.mode === 'endless') {
    const cfg = ENDLESS_LEVELS[state.venueId];
    wavesCleared = Math.floor(state.partiesServed / cfg.partiesPerWave);
    obj.current = wavesCleared;
    obj.completed = wavesCleared >= obj.target;
    obj.failed = !obj.completed;

    won = false;
    failReason = 'endless_lives_depleted';
    starsEarned = computeStarsForScore(state.score, state.starThresholds);
    state.status = 'lost';
  } else {
    // Career mode objective finalization
    syncLiveObjectiveState(state);
    if (obj.type === 'no_walkouts') {
      obj.current = state.walkouts;
      obj.completed = state.walkouts === 0 && !obj.failed;
      obj.failed = state.walkouts > 0 || obj.failed;
    } else if (!obj.completed) {
      obj.failed = true;
    }

    const hitMaxWalkouts = trigger === 'max_walkouts' || state.walkouts >= state.maxWalkouts;
    const metScore = state.score >= state.starThresholds[0];
    const metObjective = obj.completed && !obj.failed;

    if (!hitMaxWalkouts && metScore && metObjective) {
      won = true;
      failReason = null;
      starsEarned = computeStarsForScore(state.score, state.starThresholds);
      wavesCleared = 1;
      state.status = 'won';
    } else {
      won = false;
      starsEarned = 0;
      wavesCleared = 0;
      if (hitMaxWalkouts) {
        failReason = 'too_many_walkouts';
      } else if (!metObjective) {
        failReason = 'objective_failed';
      } else {
        failReason = 'score_too_low';
      }
      state.status = 'lost';
    }
  }

  state.starsEarned = starsEarned;

  const multiplier = state.levelId.startsWith('extreme_') ? 1.5 : 1;
  const tips = Math.floor(state.score * multiplier / SCORE_PER_COIN);
  const coinsFromTips = state.mode === 'endless' ? endlessCoins(tips) : tips;
  const coinsFromStarBonus =
    starsEarned === 3 ? STAR_3_BONUS_COINS : starsEarned === 2 ? STAR_2_BONUS_COINS : 0;
  const totalCoinsEarned = coinsFromTips + coinsFromStarBonus;

  const result: ShiftResult = {
    levelId: state.levelId,
    venueId: state.venueId,
    mode: state.mode,
    won,
    failReason,
    starsEarned,
    score: state.score,
    breakdown: { ...state.breakdown },
    coinsFromTips,
    coinsFromStarBonus,
    totalCoinsEarned,
    partiesServed: state.partiesServed,
    walkouts: state.walkouts,
    colorMatches: state.colorChain.totalColorMatches,
    maxActionChain: state.actionChain.maxStreakAchieved,
    wavesCleared,
    elapsedSec: state.elapsedSec,
    objectiveCompleted: obj.completed && !obj.failed,
    objectiveLabel: obj.label,
  };

  state.result = result;
  state.pendingEvents.push({
    type: 'SHIFT_ENDED',
    won,
    starsEarned,
    failReason,
  });

  return result;
}
