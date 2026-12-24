// Pure UI flow helpers: boost accounting, single-record shift latch, BGM phase,
// progression boundary checks, objective/clock/receipt formatting (Node-testable).

import {
  BOOSTS,
  CAMPAIGNS,
  type Campaign,
  MAX_PRE_SHIFT_BOOSTS,
  UPGRADE_LIST,
  VENUE_UNLOCK_MIN_STARS,
  VENUES,
  getLevelById,
} from '../../data';
import { groupsLeft } from '../../engine';
import type {
  BgmPhase,
  BoostId,
  GameState,
  LevelConfig,
  ObjectiveState,
  SaveData,
  ShiftResult,
  UpgradeId,
  VenueId,
} from '../../types';

// The saved Hard ladder still uses its original IDs.
export function campaignFor(levelId: string): Campaign {
  if (levelId.startsWith('extreme_')) return 'Hard';
  return levelId.startsWith('mastery_') ? 'Mastery' : 'Story';
}

export function modeLabel(levelId: string) {
  if (levelId.startsWith('weekly_')) return 'Weekly Special';
  return levelId.startsWith('endless_') ? 'Endless' : campaignFor(levelId);
}

export type AppScreen = 'title' | 'map' | 'gameplay';

/**
 * Single source of truth for document visibility across desktop, mobile WebViews,
 * and synthetic visibility events (`document.hidden` OR `document.visibilityState === 'hidden'`).
 */
export function isDocumentHidden(doc: {
  readonly hidden?: boolean;
  readonly visibilityState?: string;
}): boolean {
  return Boolean(doc.hidden || doc.visibilityState === 'hidden');
}

/**
 * Canonical BGM phase mapping across all screens and gameplay states.
 */
export function computeBgmPhase(screen: AppScreen, gameState: GameState | null): BgmPhase {
  if (screen !== 'gameplay' || !gameState) {
    return 'menu';
  }
  if (gameState.status === 'paused') {
    return 'paused';
  }
  if (gameState.status === 'won' || gameState.status === 'lost' || gameState.status === 'intro') {
    return 'menu';
  }
  if (gameState.status === 'last_call' || gameState.isRushHour) {
    return 'rush';
  }
  return 'playing';
}

/**
 * Total coin cost of a deduplicated boost selection list. A free boost
 * always covers the priciest one, so the player never has to work it out.
 */
export function computeBoostsCost(boostIds: readonly BoostId[], freeBoost = false): number {
  const seen = new Set<BoostId>();
  let total = 0;
  let priciest = 0;
  for (const id of boostIds) {
    if (seen.has(id)) continue;
    const cfg = BOOSTS[id];
    if (!cfg) continue;
    seen.add(id);
    total += cfg.costCoins;
    priciest = Math.max(priciest, cfg.costCoins);
  }
  return freeBoost ? total - priciest : total;
}

export interface ToggleBoostResult {
  readonly next: BoostId[];
  readonly changed: boolean;
  readonly reason?: 'max_boosts' | 'insufficient_coins';
}

/**
 * Pure pre-shift boost toggle logic (max 3 boosts, projected cost <= available coins).
 * Does NOT spend any coins — coin deduction happens atomically on Start Shift.
 */
export function toggleBoostSelection(
  current: readonly BoostId[],
  boostId: BoostId,
  availableCoins: number,
  freeBoost = false,
): ToggleBoostResult {
  if (current.includes(boostId)) {
    return {
      next: current.filter((id) => id !== boostId),
      changed: true,
    };
  }

  if (current.length >= MAX_PRE_SHIFT_BOOSTS) {
    return {
      next: [...current],
      changed: false,
      reason: 'max_boosts',
    };
  }

  const cfg = BOOSTS[boostId];
  if (!cfg) {
    return { next: [...current], changed: false };
  }

  const nextCost = computeBoostsCost([...current, boostId], freeBoost);
  if (nextCost > availableCoins) {
    return {
      next: [...current],
      changed: false,
      reason: 'insufficient_coins',
    };
  }

  return {
    next: [...current, boostId],
    changed: true,
  };
}

/**
 * Reconciles selected pre-shift boosts after visiting the Upgrade Shop so projected cost
 * never exceeds the player's updated coin balance.
 */
export function pruneAffordableBoosts(
  selected: readonly BoostId[],
  availableCoins: number,
  freeBoost = false,
): BoostId[] {
  const kept: BoostId[] = [];
  for (const id of selected) {
    if (kept.length >= MAX_PRE_SHIFT_BOOSTS) break;
    if (kept.includes(id)) continue;
    if (!BOOSTS[id]) continue;
    if (computeBoostsCost([...kept, id], freeBoost) <= availableCoins) kept.push(id);
  }
  return kept;
}

export interface ShiftRecorder {
  recordOnce(
    shiftInstanceId: number,
    currentSave: SaveData,
    result: ShiftResult,
    recordFn: (save: SaveData, result: ShiftResult) => SaveData,
    saveFn: (nextSave: SaveData) => void,
  ): { recorded: boolean; nextSave: SaveData };
  getLastRecordedInstanceId(): number | null;
}

/**
 * StrictMode-safe single-record latch guaranteeing `recordShiftResult` + `saveSaveData`
 * execute strictly ONCE per completed shift instance ID (preventing double coin awards
 * or double `timesPlayed` increments on re-renders).
 */
export function createShiftRecorder(): ShiftRecorder {
  const recordedIds = new Set<number>();
  let lastRecordedId: number | null = null;

  return {
    recordOnce(shiftInstanceId, currentSave, result, recordFn, saveFn) {
      if (recordedIds.has(shiftInstanceId)) {
        return { recorded: false, nextSave: currentSave };
      }
      recordedIds.add(shiftInstanceId);
      lastRecordedId = shiftInstanceId;
      const nextSave = recordFn(currentSave, result);
      if (nextSave !== currentSave) {
        saveFn(nextSave);
      }
      return { recorded: true, nextSave };
    },
    getLastRecordedInstanceId() {
      return lastRecordedId;
    },
  };
}

export interface PreShiftLaunchLatch {
  tryAcquire(): boolean;
  release(): void;
  isLocked(): boolean;
}

/**
 * Synchronous single-flight latch preventing same-JS-turn double clicks on Start Shift
 * from double-charging pre-shift boost coins before React commits modal unmount.
 */
export function createPreShiftLaunchLatch(): PreShiftLaunchLatch {
  let locked = false;
  return {
    tryAcquire() {
      if (locked) return false;
      locked = true;
      return true;
    },
    release() {
      locked = false;
    },
    isLocked() {
      return locked;
    },
  };
}

export interface NextCareerLevelInfo {
  readonly nextLevel: LevelConfig | null;
  readonly isUnlocked: boolean;
  readonly lockedMessage: string | null;
}

/**
 * Resolves the next career shift after a shift finishes, explicitly honoring
 * `save.levels[nextLevel.id]?.unlocked` when advancing to another venue after Shift 30.
 */
export function resolveNextCareerLevel(
  result: ShiftResult,
  save: SaveData,
): NextCareerLevelInfo {
  if (result.mode !== 'career') {
    return { nextLevel: null, isUnlocked: false, lockedMessage: null };
  }
  const ladder = CAMPAIGNS[campaignFor(result.levelId)];
  const idx = ladder.findIndex((lvl) => lvl.id === result.levelId);
  if (idx < 0 || idx + 1 >= ladder.length) {
    return { nextLevel: null, isUnlocked: false, lockedMessage: null };
  }
  const nextLevel = ladder[idx + 1];
  if (nextLevel.mastery && nextLevel.venueId !== result.venueId) {
    return { nextLevel:null, isUnlocked:false, lockedMessage:null };
  }
  const unlocked = Boolean(save.levels[nextLevel.id]?.unlocked);
  if (unlocked) {
    return { nextLevel, isUnlocked: true, lockedMessage: null };
  }
  if (nextLevel.id.startsWith('extreme_') && !save.levels[nextLevel.id.slice(8)]?.completed) {
    return { nextLevel, isUnlocked: false, lockedMessage:
      'Beat Story Shift ' + nextLevel.shiftNumber + ' at ' + VENUES[nextLevel.venueId].name + ' to unlock it in Hard Mode.' };
  }
  const nextVenue = VENUES[nextLevel.venueId];
  const prevVenue = VENUES[result.venueId];
  const lockedMessage =
    nextLevel.venueId !== result.venueId
      ? `Complete ${prevVenue.name} Shift 5 or earn ${VENUE_UNLOCK_MIN_STARS}★ in ${prevVenue.name} to unlock ${nextVenue.name}!`
      : `Win this shift to unlock ${nextLevel.title}!`;
  return { nextLevel, isUnlocked: false, lockedMessage };
}

/**
 * Career shifts end when everyone has been served, so they count groups. Endless shows the wave and time.
 */
export function formatClockDisplay(
  state: Pick<GameState, 'mode' | 'status' | 'elapsedSec' | 'endlessWave' | 'parties' | 'totalPlannedParties' | 'nextWaveIndex'>,
): { text: string; short?: string; isLastCall: boolean } {
  if (state.mode === 'endless') {
    const elapsedFloor = Math.max(0, Math.floor(state.elapsedSec));
    const mins = Math.floor(elapsedFloor / 60);
    const secs = elapsedFloor % 60;
    return {
      text: `W${Math.max(1, state.endlessWave)} · ${mins}:${secs < 10 ? '0' : ''}${secs}`,
      isLastCall: false,
    };
  }

  const left = groupsLeft(state);
  return {
    text: left + (left === 1 ? ' group left' : ' groups left'),
    short: left + ' left',
    isLastCall: state.status === 'last_call',
  };
}

/**
 * Formats live ObjectiveState for HUD, Pause, and Pre-Shift reminders without ugly "0/0" glitches.
 */
export function formatObjectiveDisplay(
  obj: ObjectiveState,
  endlessWave = 1,
): { progressText: string; isComplete: boolean; isFailed: boolean } {
  switch (obj.type) {
    case 'no_walkouts':
      return {
        progressText: obj.failed ? '✗ Walkout!' : '✓ 0 Walkouts',
        isComplete: !obj.failed,
        isFailed: obj.failed,
      };
    case 'satisfy_vip':
      if (obj.completed) {
        return { progressText: '✓ VIP Happy', isComplete: true, isFailed: false };
      }
      if (obj.failed) {
        return { progressText: '✗ VIP Unhappy', isComplete: false, isFailed: true };
      }
      if (obj.current > 0) {
        return {
          progressText: `${obj.current.toFixed(1)}/${obj.target}♥`,
          isComplete: false,
          isFailed: false,
        };
      }
      return { progressText: 'VIP Incoming', isComplete: false, isFailed: false };
    case 'action_chain':
      return {
        progressText: `x${obj.current}/x${obj.target}`,
        isComplete: obj.completed,
        isFailed: obj.failed,
      };
    case 'survive_waves':
      return {
        progressText: `Wave ${Math.max(1, endlessWave)} (${obj.current} cleared)`,
        isComplete: false,
        isFailed: obj.failed,
      };
    default: {
      const clamped = Math.min(obj.current, obj.target);
      return {
        progressText: `${obj.completed ? '✓ ' : ''}${clamped}/${obj.target}`,
        isComplete: obj.completed,
        isFailed: obj.failed,
      };
    }
  }
}

/**
 * Computes human-readable receipt status banner & subtext from ShiftResult.
 */
export function formatReceiptStatus(result: ShiftResult): {
  headline: string;
  subtext: string;
} {
  if (result.won) {
    return {
      headline: 'SHIFT COMPLETE!',
      subtext:
        result.starsEarned === 3
          ? 'Three-star Hashville legend! Chef Bram is beaming!'
          : result.starsEarned === 2
            ? 'Great work, Dizzy! Bonus coins added to the till!'
            : 'Shift cleared! Upgrade your diner for 3 stars!',
    };
  }

  if (result.mode === 'endless' || result.failReason === 'endless_lives_depleted') {
    return {
      headline: 'ENDLESS SHIFT OVER — 5 WALKOUTS!',
      subtext: `You survived ${result.wavesCleared} wave${result.wavesCleared === 1 ? '' : 's'} and banked +${result.totalCoinsEarned} coins!`,
    };
  }

  switch (result.failReason) {
    case 'too_many_walkouts':
      return {
        headline: 'SHIFT FAILED — 5 WALKOUTS!',
        subtext: 'Five guests walked out! Use Coffee, Podium Menus, or the Jukebox to save hearts.',
      };
    case 'objective_failed':
      return {
        headline: 'SHIFT FAILED — GOAL MISSED!',
        subtext: `${modeLabel(result.levelId)} Goal not finished: ${result.objectiveLabel}`,
      };
    case 'score_too_low':
      return {
        headline: 'SHIFT FAILED — SCORE TOO LOW!',
        subtext: 'Reach the 1★ score bar with Color Chains and Action Combos!',
      };
    default:
      return {
        headline: 'SHIFT FAILED — TRY AGAIN!',
        subtext: 'Give it another go — tip coins were still added to your bank!',
      };
  }
}

/** What a finished shift changed, read from the saves on either side of it. */
export interface ShiftGains {
  readonly opened: readonly VenueId[];
  readonly firstWin: boolean;
  readonly bestScoreBefore: number;
}

export function shiftGains(before: SaveData, after: SaveData, levelId: string): ShiftGains {
  const had = before.levels[levelId];
  return {
    opened: after.unlockedVenues.filter(id => !before.unlockedVenues.includes(id)),
    firstWin: !had?.completed && !!after.levels[levelId]?.completed,
    bestScoreBefore: had?.bestScore ?? 0,
  };
}

/** One line under the stamp. It says what is worth knowing next, before any flavor text. */
export function receiptNote(result: ShiftResult, goals: readonly number[], gains?: ShiftGains | null): string {
  const money = (n: number) => '$' + n.toLocaleString();
  if (result.mode === 'career' && result.won) {
    if (gains?.firstWin && result.levelId === 'hustle_hash_5') return 'Hard Mode and the weekly special are open on the map!';
    const goal = goals[result.starsEarned];
    if (result.starsEarned < 3 && goal > result.score) return money(goal - result.score) + ' more would earn star ' + (result.starsEarned + 1) + '.';
    if (gains && gains.bestScoreBefore > 0 && result.score > gains.bestScoreBefore) return 'A new best! You beat ' + money(gains.bestScoreBefore) + '.';
  }
  if (result.failReason === 'score_too_low' && goals[0] > result.score) {
    return 'Just ' + money(goals[0] - result.score) + ' short. Match booth colors and repeat an action for bonus points.';
  }
  if (result.failReason === 'objective_failed') {
    // Say what to try, rather than repeat the goal.
    const goal = getLevelById(result.levelId)?.objective.type;
    if (goal === 'satisfy_vip') return 'Your VIP left short on hearts. Bring coffee to the booth while they wait to win some back.';
    if (goal === 'action_chain') return 'Let a few checks ($) build up, then collect them one after another with nothing in between.';
    if (goal === 'color_matches') return 'Need more color matches. Let a group wait in line until a booth in their color is free.';
  }
  return formatReceiptStatus(result).subtext;
}

export interface UpgradePick {
  /** Reads after “enough to”. */
  readonly text: string;
  readonly cost: number;
  readonly affordable: boolean;
}

// What a new player feels first: quicker meals, a quicker Dizzy, happier booths.
const UPGRADE_ORDER: readonly UpgradeId[] = ['stove_grill', 'waitress_shoes', 'plush_booths'];

/** One upgrade to look forward to: a good one in reach, or else the nearest. */
export function suggestUpgrade(save: SaveData, venueId: VenueId): UpgradePick | null {
  if (!isVenueUnlocked(save, venueId)) return null;
  const owned = save.upgradesByVenue[venueId];
  const rank = (id: UpgradeId) => (UPGRADE_ORDER.indexOf(id) + UPGRADE_ORDER.length + 1) % (UPGRADE_ORDER.length + 1);
  const next = UPGRADE_LIST.flatMap(cfg => {
    const tier = cfg.availableVenues.includes(venueId) ? cfg.tiers[(owned[cfg.id] ?? 0) + 1] : undefined;
    // The helper has a different name in each place.
    const text = cfg.id === 'venue_helper'
      ? (owned.venue_helper ? 'upgrade ' : 'hire ') + VENUES[venueId].helperName : 'upgrade ' + cfg.name;
    return tier ? [{ id: cfg.id, text, cost: tier.costCoins }] : [];
  });
  const inReach = next.filter(n => n.cost <= save.coins).sort((a, b) => rank(a.id) - rank(b.id) || a.cost - b.cost);
  const pick = inReach[0] ?? next.sort((a, b) => a.cost - b.cost)[0];
  return pick ? { text: pick.text, cost: pick.cost, affordable: pick.cost <= save.coins } : null;
}

/** The place's name without its last word, short enough for a button. */
export function shortVenueName(venueId: VenueId): string {
  return VENUES[venueId].name.split(' ').slice(0, -1).join(' ');
}

/** The shift the map offers first: the next one to beat here, or the nearest one elsewhere. */
export function nextShiftToPlay(save: SaveData, campaign: Campaign, venueId: VenueId): LevelConfig | null {
  const open = CAMPAIGNS[campaign].filter(l => save.levels[l.id]?.unlocked && !save.levels[l.id].completed);
  return open.find(l => l.venueId === venueId) ?? open[0] ?? null;
}

/** Nobody has finished a shift on this save yet. */
export function isNewPlayer(save: SaveData): boolean {
  return save.totalStars === 0 && save.levels.hustle_hash_1.timesPlayed === 0 &&
    !Object.values(save.levels).some(l => l.completed);
}

export interface ReceiptBreakdownRows {
  readonly mealTips: number;
  readonly colorBonuses: number;
  readonly comboBonuses: number;
  readonly hazardBonuses: number;
  readonly walkoutPenalties: number;
  readonly totalScore: number;
}

/**
 * Reconciles ScoreBreakdown buckets cleanly for the printed Paper Guest Check receipt.
 * `Math.max(0, mealTips + colorBonuses + comboBonuses + hazardBonuses - walkoutPenalties) === totalScore`.
 */
export function computeReceiptRows(result: ShiftResult): ReceiptBreakdownRows {
  const b = result.breakdown;
  const mealTips =
    b.orderPoints +
    b.deliveryPoints +
    b.snackAndDrinkPoints +
    b.checkAndTipPoints +
    b.busPoints;
  return {
    mealTips,
    colorBonuses: b.colorBonusPoints,
    comboBonuses: b.actionChainBonusPoints,
    hazardBonuses: b.hazardBonusPoints,
    walkoutPenalties: b.walkoutPenalties,
    totalScore: result.score,
  };
}

/**
 * Returns true if the player has unlocked `venueId`.
 */
export function isVenueUnlocked(save: SaveData, venueId: VenueId): boolean {
  return save.unlockedVenues.includes(venueId);
}

/**
 * Computes total earned stars within a single venue.
 */
export function getVenueEarnedStars(save: SaveData, venueId: VenueId): number {
  const venue = VENUES[venueId];
  let sum = 0;
  for (const shiftId of venue.shiftIds) {
    sum += save.levels[shiftId]?.bestStars ?? 0;
  }
  return sum;
}

/**
 * Friendly requirement message for locked venues on the Venue Map.
 */
export function getVenueUnlockHint(save: SaveData, venueId: VenueId): string | null {
  if (isVenueUnlocked(save, venueId)) return null;
  const cfg = VENUES[venueId];
  const prevId = cfg.unlockRequirement.previousVenueId;
  if (!prevId) return null;
  const prevVenue = VENUES[prevId];
  const prevStars = getVenueEarnedStars(save, prevId);
  return `Complete ${prevVenue.name} Shift 5 OR earn ${cfg.unlockRequirement.minStarsInPreviousVenue}★ in ${prevVenue.name} (${prevStars}/${cfg.unlockRequirement.minStarsInPreviousVenue}★)`;
}

/**
 * Returns true when the player can currently afford at least one unmaxed upgrade in `venueId`.
 */
export function canAffordAnyVenueUpgrade(save: SaveData, venueId: VenueId): boolean {
  if (!isVenueUnlocked(save, venueId)) return false;
  const upgrades = save.upgradesByVenue[venueId];
  for (const cfg of UPGRADE_LIST) {
    if (!cfg.availableVenues.includes(venueId)) continue;
    const tier = upgrades[cfg.id] ?? 0;
    if (tier >= cfg.maxTier) continue;
    const nextTier = cfg.tiers[tier + 1];
    if (nextTier && save.coins >= nextTier.costCoins) {
      return true;
    }
  }
  return false;
}
