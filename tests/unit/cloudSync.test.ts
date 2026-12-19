import { describe, expect, it } from 'vitest';
import { shouldEnableCloudAuth } from '../../src/cloud/authConfig';
import { areSavesEquivalent, hasPlayerProgress, mergeSaveData } from '../../src/cloud/mergeSave';
import { createDefaultSaveData, persistence } from '../../src/storage';
import type { ShiftResult } from '../../src/types';

function makeWinResult(
  levelId: string,
  score: number,
  starsEarned: 1 | 2 | 3,
  totalCoinsEarned: number,
): ShiftResult {
  return {
    levelId,
    venueId: 'hustle_hash',
    mode: 'career',
    won: true,
    failReason: null,
    starsEarned,
    score,
    breakdown: {
      orderPoints: 200,
      deliveryPoints: 400,
      snackAndDrinkPoints: 0,
      checkAndTipPoints: 300,
      busPoints: 100,
      colorBonusPoints: 200,
      actionChainBonusPoints: 0,
      hazardBonusPoints: 0,
      walkoutPenalties: 0,
      totalScore: score,
    },
    coinsFromTips: Math.floor(totalCoinsEarned * 0.6),
    coinsFromStarBonus: totalCoinsEarned - Math.floor(totalCoinsEarned * 0.6),
    totalCoinsEarned,
    partiesServed: 7,
    walkouts: 0,
    colorMatches: 2,
    maxActionChain: 2,
    wavesCleared: 1,
    elapsedSec: 65,
    objectiveCompleted: true,
    objectiveLabel: 'Serve 7 parties',
  };
}

describe('cloud save merge & auth activation gates', () => {
  it('detects untouched default save vs save with progression', () => {
    const fresh = createDefaultSaveData('2026-12-19T12:00:00.000Z');
    expect(hasPlayerProgress(fresh)).toBe(false);

    const progressed = persistence.recordShiftResult(
      fresh,
      makeWinResult('hustle_hash_1', 1200, 2, 225),
    );
    expect(hasPlayerProgress(progressed)).toBe(true);
  });

  it('restores cloud save verbatim on a brand-new phone', () => {
    const newPhoneLocal = createDefaultSaveData('2026-12-19T15:00:00.000Z');
    const cloudSave = persistence.recordShiftResult(
      createDefaultSaveData('2026-12-19T10:00:00.000Z'),
      makeWinResult('hustle_hash_1', 2100, 3, 350),
    );

    const merged = mergeSaveData(newPhoneLocal, cloudSave);
    expect(merged.totalStars).toBe(3);
    expect(merged.coins).toBe(cloudSave.coins);
    expect(merged.levels.hustle_hash_1.bestStars).toBe(3);
    expect(merged.levels.hustle_hash_2.unlocked).toBe(true);
    expect(areSavesEquivalent(merged, cloudSave)).toBe(true);
  });

  it('keeps local guest progress when signing in to a fresh cloud profile', () => {
    const guestLocal = persistence.recordShiftResult(
      createDefaultSaveData('2026-12-19T11:00:00.000Z'),
      makeWinResult('hustle_hash_1', 1400, 2, 170),
    );
    const emptyCloud = createDefaultSaveData('2026-12-19T14:00:00.000Z');

    const merged = mergeSaveData(guestLocal, emptyCloud);
    expect(merged.totalStars).toBe(2);
    expect(merged.coins).toBe(guestLocal.coins);
    expect(areSavesEquivalent(merged, guestLocal)).toBe(true);
  });

  it('merges concurrent offline play across two devices monotonically without losing unlocks', () => {
    const base = createDefaultSaveData('2026-12-19T10:00:00.000Z');
    const phoneA = persistence.recordShiftResult(
      base,
      makeWinResult('hustle_hash_1', 1900, 3, 450),
    );
    const phoneAWithUpgrade = {
      ...persistence.purchaseUpgrade(phoneA, 'hustle_hash', 'dish_bin'),
      updatedAtIso: '2026-12-19T12:00:00.000Z',
    };
    expect(phoneAWithUpgrade.upgradesByVenue.hustle_hash.dish_bin).toBe(1);

    const phoneB = {
      ...persistence.recordShiftResult(
        phoneA,
        makeWinResult('hustle_hash_2', 2500, 2, 380),
      ),
      updatedAtIso: '2026-12-19T13:00:00.000Z',
    };

    const merged = mergeSaveData(phoneAWithUpgrade, phoneB);
    expect(merged.upgradesByVenue.hustle_hash.dish_bin).toBe(1);
    expect(merged.levels.hustle_hash_1.bestStars).toBe(3);
    expect(merged.levels.hustle_hash_2.completed).toBe(true);
    expect(merged.levels.hustle_hash_2.bestStars).toBe(2);
    expect(merged.levels.hustle_hash_3.unlocked).toBe(true);
    expect(merged.totalStars).toBe(5);
    expect(merged.coins).toBe(phoneB.coins);
  });

  it('gates Clerk auth cleanly when offline, unconfigured, or under webdriver', () => {
    expect(shouldEnableCloudAuth({ publishableKey: '', online: true, webdriver: false, search: '' })).toBe(false);
    expect(shouldEnableCloudAuth({ publishableKey: 'pk_test_abc', online: false, webdriver: false, search: '' })).toBe(false);
    expect(shouldEnableCloudAuth({ publishableKey: 'pk_test_abc', online: true, webdriver: true, search: '' })).toBe(false);
    expect(shouldEnableCloudAuth({ publishableKey: 'pk_test_abc', online: true, webdriver: false, search: '?noauth=1' })).toBe(false);
    expect(shouldEnableCloudAuth({ publishableKey: 'pk_test_abc', online: true, webdriver: true, search: '?forceauth=1' })).toBe(true);
    expect(shouldEnableCloudAuth({ publishableKey: 'pk_test_abc', online: true, webdriver: false, search: '' })).toBe(true);
  });
});
