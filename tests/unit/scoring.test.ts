import { describe, expect, it } from 'vitest';
import {
  BASE_ACTION_POINTS,
  CHAINABLE_ACTIONS,
  DEFAULT_VENUE_DECOR,
  DEFAULT_VENUE_UPGRADES,
  HEART_TIP_POINTS_PER_HEART,
  NON_BREAKING_ACTIONS,
  SCORE_PER_COIN,
  STAR_2_BONUS_COINS,
  STAR_3_BONUS_COINS,
} from '../../src/data';
import type { CustomerParty, GameState, VenueId } from '../../src/types';
import {
  applyWalkoutPenalty,
  awardChainableAction,
  awardCheckCollected,
  awardColorMatch,
  awardHazardBonus,
  awardSkipCaught,
  computeHeartTip,
  consumeEvents,
  createInitialState,
  finalizeShift,
  isChainableAction,
  recordCoffeeServedForObjective,
  recordPartyServedForObjective,
  recordRocketShieldedForObjective,
  recordSnackServedForObjective,
  recordSpillCleanedForObjective,
  recordWalkoutForObjective,
  syncLiveObjectiveState,
} from '../../src/engine';

function makeState(
  levelId: string,
  opts?: {
    upgrades?: Partial<typeof DEFAULT_VENUE_UPGRADES>;
    equippedHat?:
      | 'none'
      | 'diner_visor'
      | 'red_bandanna'
      | 'sailor_cap'
      | 'astro_helmet'
      | 'coffee_beanie'
      | 'golden_crown';
  },
): GameState {
  const venueId: VenueId = levelId.includes('lagoon_luau')
    ? 'lagoon_luau'
    : levelId.includes('moonbase_malt')
      ? 'moonbase_malt'
      : 'hustle_hash';
  return createInitialState({
    levelId,
    seed: 2026,
    upgrades: { ...DEFAULT_VENUE_UPGRADES, ...opts?.upgrades },
    decor: { ...DEFAULT_VENUE_DECOR[venueId] },
    activeBoosts: [],
    equippedHat: opts?.equippedHat ?? 'none',
  });
}

function makeParty(overrides: Partial<CustomerParty>): CustomerParty {
  return {
    id: 'party_1',
    archetype: 'poppy',
    isVip: false,
    size: 2,
    seatColors: ['red', 'red'],
    hearts: 3.0,
    maxHearts: 3.0,
    blueHearts: false,
    moodTier: 'ecstatic',
    state: 'READY_FOR_CHECK',
    stateTimer: 0,
    stateDuration: 0,
    assignedTableId: 'table_1',
    queueSlot: null,
    pos: { x: 485, y: 360 },
    targetPos: { x: 485, y: 360 },
    facing: 'down',
    coursesRemaining: 0,
    orderedDishId: null,
    snackRequested: false,
    snackRequestedDishId: null,
    snackServed: false,
    chatTimer: 0,
    isFlashing: false,
    hasFlamingEyes: false,
    escapeProgress: 0,
    eatProgress: 1,
    readProgress: 1,
    tableSizePenaltyActive: false,
    jukeboxAnnoyedTimer: 0,
    sootheSparkleTimer: 0,
    transformedFrom: null,
    colorMatchedOnSeat: false,
    spawnedAtSec: 2,
    ...overrides,
  };
}

function assertBreakdownIdentity(state: GameState): void {
  const b = state.breakdown;
  expect(b.walkoutPenalties).toBeGreaterThanOrEqual(0);
  const sumPositive =
    b.orderPoints +
    b.deliveryPoints +
    b.snackAndDrinkPoints +
    b.checkAndTipPoints +
    b.busPoints +
    b.colorBonusPoints +
    b.actionChainBonusPoints +
    b.hazardBonusPoints;
  expect(b.totalScore).toBe(Math.max(0, sumPositive - b.walkoutPenalties));
  expect(state.score).toBe(b.totalScore);
}

describe('src/engine/scoring — Action Chains, ScoreBreakdown, Tips, All 10 Objectives & Results', () => {
  it('scales all 5 chainable actions x1..x5 capped at x5 and treats all 15 non-breaking actions as non-chainable', () => {
    for (const act of CHAINABLE_ACTIONS) {
      expect(isChainableAction(act)).toBe(true);
    }
    for (const act of NON_BREAKING_ACTIONS) {
      expect(isChainableAction(act)).toBe(false);
    }

    const s = makeState('hustle_hash_1');
    const results = [];
    for (let i = 0; i < 6; i++) {
      results.push(awardChainableAction(s, 'TAKE_ORDER'));
      assertBreakdownIdentity(s);
    }
    expect(results.map((r) => r.streak)).toEqual([1, 2, 3, 4, 5, 5]);
    expect(results.map((r) => r.totalPoints)).toEqual([20, 40, 60, 80, 100, 100]);
    expect(s.breakdown.orderPoints).toBe(120);
    expect(s.breakdown.actionChainBonusPoints).toBe(280);
    expect(s.score).toBe(400);

    // Switching to another chainable action resets streak to 1
    const deliv = awardChainableAction(s, 'DELIVER_FOOD');
    expect(deliv.streak).toBe(1);
    expect(deliv.totalPoints).toBe(BASE_ACTION_POINTS.DELIVER_FOOD);
    expect(s.actionChain.maxStreakAchieved).toBe(5);
    assertBreakdownIdentity(s);
  });

  it('maintains zero-double-counting ScoreBreakdown identity across mixed scoring & walkouts', () => {
    const s = makeState('lagoon_luau_1', {
      upgrades: { dish_bin: 2, plush_booths: 2 },
      equippedHat: 'golden_crown',
    });

    awardChainableAction(s, 'TAKE_ORDER');
    assertBreakdownIdentity(s);
    awardChainableAction(s, 'TAKE_ORDER');
    assertBreakdownIdentity(s);
    awardChainableAction(s, 'DELIVER_FOOD');
    assertBreakdownIdentity(s);
    awardChainableAction(s, 'DELIVER_DRINK_OR_DESSERT');
    assertBreakdownIdentity(s);
    awardCheckCollected(s, makeParty({ archetype: 'dahlia', hearts: 2.95, size: 2 }));
    assertBreakdownIdentity(s);
    awardSkipCaught(s, makeParty({ archetype: 'jinx', hearts: 2.5, size: 2 }));
    assertBreakdownIdentity(s);
    awardChainableAction(s, 'CLEAR_DISHES');
    assertBreakdownIdentity(s);
    awardColorMatch(s, s.tables[0], 2, 'red');
    assertBreakdownIdentity(s);
    awardHazardBonus(s, 50);
    assertBreakdownIdentity(s);
    applyWalkoutPenalty(s, 'line');
    assertBreakdownIdentity(s);
    applyWalkoutPenalty(s, 'seated');
    assertBreakdownIdentity(s);
    applyWalkoutPenalty(s, 'jinx_escaped');
    assertBreakdownIdentity(s);
    expect(s.breakdown.walkoutPenalties).toBe(650);
  });

  it('computes exact Heart Tips with archetype multipliers, Dahlia/VIP full-heart bonus, plush_booths, and hats', () => {
    const baseUpgrades = { ...DEFAULT_VENUE_UPGRADES };
    const poppy2 = makeParty({ archetype: 'poppy', size: 2, hearts: 3.0 });
    expect(computeHeartTip(poppy2, baseUpgrades, 'none')).toBe(
      Math.round(3.0 * HEART_TIP_POINTS_PER_HEART * 1.0 * 2),
    );

    // Dahlia at 2.5 hearts (no full-heart bonus) vs 2.95 hearts (+150 bonus!)
    const dahliaMid = makeParty({ archetype: 'dahlia', size: 2, hearts: 2.5 });
    const dahliaFull = makeParty({ archetype: 'dahlia', size: 2, hearts: 2.95 });
    expect(computeHeartTip(dahliaMid, baseUpgrades, 'none')).toBe(
      Math.round(2.5 * 50 * 1.7 * 2),
    );
    expect(computeHeartTip(dahliaFull, baseUpgrades, 'none')).toBe(
      Math.round(2.95 * 50 * 1.7 * 2 + 150),
    );

    // Plush booths tier 3 (1.3x) + golden_crown (+12%)
    const marguerite = makeParty({ archetype: 'vip_marguerite', isVip: true, size: 2, hearts: 3.0 });
    const expectedMarguerite = Math.round((3.0 * 50 * 2.2 * 2 + 100) * 1.3 * 1.12);
    expect(
      computeHeartTip(marguerite, { ...baseUpgrades, plush_booths: 3 }, 'golden_crown'),
    ).toBe(expectedMarguerite);

    // Dish Bin tier 2 clear bonus (30 * 1.4 = 42)
    const sBin = makeState('hustle_hash_1', { upgrades: { dish_bin: 2 } });
    const bus = awardChainableAction(sBin, 'CLEAR_DISHES');
    expect(bus.basePoints).toBe(42);

    // Coffee Beanie (+12% Color Match bonus)
    const sHat = makeState('hustle_hash_1', { equippedHat: 'coffee_beanie' });
    sHat.tables[0].colorStreak = 1;
    const cm = awardColorMatch(sHat, sHat.tables[0], 2, 'blue');
    expect(cm.colorStreak).toBe(2);
    expect(cm.colorBonus).toBe(Math.round(100 * 2 * 2 * 1.12));
  });

  it('clamps score at 0 on walkout penalties while preserving positive breakdown.walkoutPenalties', () => {
    const s = makeState('hustle_hash_1');
    awardHazardBonus(s, 100);
    expect(s.score).toBe(100);

    const res = applyWalkoutPenalty(s, 'seated');
    expect(res.signedPenalty).toBe(-300);
    expect(res.magnitude).toBe(300);
    expect(s.score).toBe(0);
    expect(s.breakdown.totalScore).toBe(0);
    expect(s.breakdown.walkoutPenalties).toBe(300);
  });

  it('tracks all 10 ObjectiveTypes accurately including satisfy_vip latch and no_walkouts finalization', () => {
    // 1. serve_parties (hustle_hash_1: target 6)
    const sServe = makeState('hustle_hash_1');
    sServe.partiesServed = 6;
    syncLiveObjectiveState(sServe);
    expect(sServe.objective.completed).toBe(true);

    // 2. color_matches (hustle_hash_2: target 3)
    const sColor = makeState('hustle_hash_2');
    for (let i = 0; i < 3; i++) {
      awardColorMatch(sColor, sColor.tables[0], 1, 'red');
    }
    expect(sColor.objective.current).toBe(3);
    expect(sColor.objective.completed).toBe(true);

    // 3. serve_coffees (hustle_hash_3: target 4)
    const sCoffee = makeState('hustle_hash_3');
    for (let i = 0; i < 4; i++) recordCoffeeServedForObjective(sCoffee);
    expect(sCoffee.objective.completed).toBe(true);

    // 4. clean_spills (hustle_hash_4: target 2)
    const sSpills = makeState('hustle_hash_4');
    recordSpillCleanedForObjective(sSpills);
    recordSpillCleanedForObjective(sSpills);
    expect(sSpills.objective.completed).toBe(true);

    // 5. satisfy_vip (hustle_hash_10: vip_marguerite >= 2)
    const sVip = makeState('hustle_hash_10');
    const marguerite = makeParty({ archetype: 'vip_marguerite', isVip: true, hearts: 2.6 });
    sVip.parties.push(marguerite);
    syncLiveObjectiveState(sVip);
    // Must stay completed=false while VIP is still dining!
    expect(sVip.objective.current).toBe(2.6);
    expect(sVip.objective.completed).toBe(false);
    // Latches completed=true when VIP pays at >= 2.0 hearts
    recordPartyServedForObjective(sVip, marguerite);
    expect(sVip.objective.completed).toBe(true);
    expect(sVip.objective.failed).toBe(false);
    // Stays latched completed=true even after VIP leaves state.parties!
    sVip.parties = [];
    syncLiveObjectiveState(sVip);
    expect(sVip.objective.completed).toBe(true);

    // VIP paying below target latches failed=true
    const sVipFail = makeState('hustle_hash_10');
    recordPartyServedForObjective(
      sVipFail,
      makeParty({ archetype: 'vip_marguerite', isVip: true, hearts: 1.5 }),
    );
    expect(sVipFail.objective.completed).toBe(false);
    expect(sVipFail.objective.failed).toBe(true);

    // 6. serve_snacks (lagoon_luau_1: target 3)
    const sSnack = makeState('lagoon_luau_1');
    for (let i = 0; i < 3; i++) recordSnackServedForObjective(sSnack);
    expect(sSnack.objective.completed).toBe(true);

    // 7. no_walkouts (lagoon_luau_3: target 0)
    const sNoWalkWin = makeState('lagoon_luau_3');
    expect(sNoWalkWin.objective.completed).toBe(false); // false during shift
    awardHazardBonus(sNoWalkWin, sNoWalkWin.starThresholds[0]);
    const resNoWalkWin = finalizeShift(sNoWalkWin, 'completed_all_parties');
    expect(resNoWalkWin.won).toBe(true);
    expect(sNoWalkWin.objective.completed).toBe(true);

    const sNoWalkFail = makeState('lagoon_luau_3');
    sNoWalkFail.walkouts = 1;
    recordWalkoutForObjective(sNoWalkFail, makeParty({}));
    expect(sNoWalkFail.objective.failed).toBe(true);
    expect(sNoWalkFail.objective.completed).toBe(false);

    // 8. action_chain (lagoon_luau_4: target 3) — stays completed even if chain resets later
    const sChain = makeState('lagoon_luau_4');
    awardChainableAction(sChain, 'TAKE_ORDER');
    awardChainableAction(sChain, 'TAKE_ORDER');
    awardChainableAction(sChain, 'TAKE_ORDER');
    expect(sChain.objective.completed).toBe(true);
    awardChainableAction(sChain, 'DELIVER_FOOD'); // resets streak to 1
    expect(sChain.objective.completed).toBe(true);

    // 9. shield_rockets (moonbase_malt_1: target 2)
    const sRocket = makeState('moonbase_malt_1');
    recordRocketShieldedForObjective(sRocket);
    recordRocketShieldedForObjective(sRocket);
    expect(sRocket.objective.completed).toBe(true);

    // 10. survive_waves (endless_hustle_hash: target 1)
    const sEndless = makeState('endless_hustle_hash');
    sEndless.partiesServed = 6; // partiesPerWave === 6
    syncLiveObjectiveState(sEndless);
    expect(sEndless.objective.current).toBe(1);
    expect(sEndless.objective.completed).toBe(true);
  });

  it('emits STAR_THRESHOLD_REACHED on crossings and produces exact Coin payouts & all 4 ShiftFailReasons', () => {
    // Multi-star jump -> emits stars 1, 2, 3 once each
    const sWin = makeState('hustle_hash_1');
    sWin.partiesServed = 6;
    awardHazardBonus(sWin, sWin.starThresholds[2]);
    const starEvs = consumeEvents(sWin).events.filter((e) => e.type === 'STAR_THRESHOLD_REACHED');
    expect(starEvs.map((e) => (e.type === 'STAR_THRESHOLD_REACHED' ? e.star : 0))).toEqual([
      1, 2, 3,
    ]);
    const res3 = finalizeShift(sWin, 'completed_all_parties');
    expect(res3.won).toBe(true);
    expect(res3.starsEarned).toBe(3);
    expect(res3.coinsFromTips).toBe(Math.floor(sWin.score / SCORE_PER_COIN));
    expect(res3.coinsFromStarBonus).toBe(STAR_3_BONUS_COINS);
    expect(res3.totalCoinsEarned).toBe(res3.coinsFromTips + STAR_3_BONUS_COINS);

    // 2-star bonus check
    const s2 = makeState('hustle_hash_1');
    s2.partiesServed = 6;
    awardHazardBonus(s2, s2.starThresholds[1]);
    const res2 = finalizeShift(s2, 'completed_all_parties');
    expect(res2.starsEarned).toBe(2);
    expect(res2.coinsFromStarBonus).toBe(STAR_2_BONUS_COINS);

    // Fail reason 1: score_too_low
    const sLow = makeState('hustle_hash_1');
    sLow.partiesServed = 6;
    awardHazardBonus(sLow, 100);
    const resLow = finalizeShift(sLow, 'completed_all_parties');
    expect(resLow.won).toBe(false);
    expect(resLow.failReason).toBe('score_too_low');
    expect(resLow.starsEarned).toBe(0);

    // Fail reason 2: objective_failed
    const sObj = makeState('hustle_hash_1');
    sObj.partiesServed = 2;
    awardHazardBonus(sObj, sObj.starThresholds[2]);
    const resObj = finalizeShift(sObj, 'completed_all_parties');
    expect(resObj.won).toBe(false);
    expect(resObj.failReason).toBe('objective_failed');
    expect(resObj.starsEarned).toBe(0);

    // Fail reason 3: too_many_walkouts
    const sWalk = makeState('hustle_hash_1');
    sWalk.walkouts = 5;
    const resWalk = finalizeShift(sWalk, 'max_walkouts');
    expect(resWalk.won).toBe(false);
    expect(resWalk.failReason).toBe('too_many_walkouts');

    // Fail reason 4: endless_lives_depleted
    const sEnd = makeState('endless_hustle_hash');
    sEnd.partiesServed = 12;
    sEnd.walkouts = 5;
    awardHazardBonus(sEnd, sEnd.starThresholds[0]);
    const resEnd = finalizeShift(sEnd, 'max_walkouts');
    expect(resEnd.won).toBe(false);
    expect(resEnd.failReason).toBe('endless_lives_depleted');
    expect(resEnd.wavesCleared).toBe(2);
    expect(resEnd.starsEarned).toBe(1);
    expect(resEnd.totalCoinsEarned).toBeGreaterThan(0);
  });
});
