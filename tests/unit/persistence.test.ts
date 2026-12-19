import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  BoostId,
  DecorId,
  HatId,
  SaveData,
  ShiftResult,
  UpgradeId,
  VenueId,
} from '../../src/types';
import {
  BOOSTS,
  DECORS,
  DEFAULT_OWNED_DECOR,
  DEFAULT_VENUE_DECOR,
  DEFAULT_VENUE_UPGRADES,
  HATS,
  LEVELS,
  STAR_2_BONUS_COINS,
  STAR_3_BONUS_COINS,
  STARTING_COINS,
  UPGRADES,
  UPGRADE_LIST,
  VENUE_LIST,
} from '../../src/data';
import {
  DEFAULT_BGM_VOLUME,
  DEFAULT_COLORBLIND_PATTERNS,
  DEFAULT_SFX_VOLUME,
  SAVE_SCHEMA_VERSION,
  SAVE_STORAGE_KEY,
  createDefaultSaveData,
  createPersistenceApi,
  equipHat,
  loadSaveData,
  purchaseHat,
  purchaseUpgrade,
  recordShiftResult,
  resetSaveData,
  sanitizeSaveData,
  saveSaveData,
  selectDecor,
  spendCoinsForBoosts,
  updateSettings,
} from '../../src/storage';

// ============================================================================
// Mock Web Storage & Helpers (Vitest Node Environment)
// ============================================================================

class MockStorage implements Storage {
  private readonly store = new Map<string, string>();
  throwOnGet: Error | null = null;
  throwOnSet: Error | null = null;
  throwOnRemove: Error | null = null;

  get length(): number {
    return this.store.size;
  }

  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }

  getItem(key: string): string | null {
    if (this.throwOnGet) {
      throw this.throwOnGet;
    }
    return this.store.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.throwOnSet) {
      throw this.throwOnSet;
    }
    this.store.set(key, String(value));
  }

  removeItem(key: string): void {
    if (this.throwOnRemove) {
      throw this.throwOnRemove;
    }
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.freeze(value);
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function makeShiftResult(overrides: Partial<ShiftResult> = {}): ShiftResult {
  return {
    levelId: 'greasy_spoon_1',
    venueId: 'greasy_spoon',
    mode: 'career',
    won: true,
    failReason: null,
    starsEarned: 1,
    score: 2000,
    breakdown: {
      orderPoints: 200,
      deliveryPoints: 500,
      snackAndDrinkPoints: 0,
      checkAndTipPoints: 700,
      busPoints: 200,
      colorBonusPoints: 300,
      actionChainBonusPoints: 100,
      hazardBonusPoints: 0,
      walkoutPenalties: 0,
      totalScore: 2000,
    },
    coinsFromTips: 100,
    coinsFromStarBonus: 0,
    totalCoinsEarned: 100,
    partiesServed: 6,
    walkouts: 0,
    colorMatches: 3,
    maxActionChain: 3,
    wavesCleared: 1,
    elapsedSec: 74,
    objectiveCompleted: true,
    objectiveLabel: 'Serve 6 dining parties at booths',
    ...overrides,
  };
}

let mockStorage: MockStorage;

beforeEach(() => {
  mockStorage = new MockStorage();
  vi.stubGlobal('localStorage', mockStorage);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ============================================================================
// Suite 1: Fresh Default Save & Schema Invariants
// ============================================================================

describe('1. Fresh default save & schema invariants', () => {
  it('creates a valid unaliased default SaveData matching all frozen Wave-0 contracts', () => {
    const save = loadSaveData();

    expect(save.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(save.coins).toBe(STARTING_COINS);
    expect(save.totalStars).toBe(0);
    expect(save.unlockedVenues).toEqual(['greasy_spoon']);

    // All 15 canonical campaign levels present; ONLY greasy_spoon_1 unlocked
    expect(Object.keys(save.levels)).toHaveLength(15);
    for (const lvl of LEVELS) {
      const progress = save.levels[lvl.id];
      expect(progress).toBeDefined();
      expect(progress.levelId).toBe(lvl.id);
      expect(progress.unlocked).toBe(lvl.id === 'greasy_spoon_1');
      expect(progress.completed).toBe(false);
      expect(progress.bestStars).toBe(0);
      expect(progress.bestScore).toBe(0);
      expect(progress.timesPlayed).toBe(0);
    }

    // All 3 venues x 10 upgrades initialized to tier 0 and NOT aliased to frozen constants
    for (const venue of VENUE_LIST) {
      expect(save.upgradesByVenue[venue.id]).toEqual(DEFAULT_VENUE_UPGRADES);
      expect(save.upgradesByVenue[venue.id]).not.toBe(DEFAULT_VENUE_UPGRADES);

      expect(save.decorByVenue[venue.id]).toEqual(DEFAULT_VENUE_DECOR[venue.id]);
      expect(save.decorByVenue[venue.id]).not.toBe(DEFAULT_VENUE_DECOR[venue.id]);

      expect(save.endlessRecords[venue.id]).toEqual({
        venueId: venue.id,
        highScore: 0,
        bestWave: 0,
        bestPartiesServed: 0,
      });
    }

    expect(save.ownedDecor).toEqual([...DEFAULT_OWNED_DECOR]);
    expect(save.ownedDecor).not.toBe(DEFAULT_OWNED_DECOR);
    expect(save.unlockedHats).toEqual(['none']);
    expect(save.equippedHat).toBe('none');

    expect(save.settings).toEqual({
      sfxMuted: false,
      bgmMuted: false,
      sfxVolume: DEFAULT_SFX_VOLUME,
      bgmVolume: DEFAULT_BGM_VOLUME,
      colorblindPatterns: DEFAULT_COLORBLIND_PATTERNS,
      seenTutorials: [],
    });
    expect(Number.isNaN(Date.parse(save.updatedAtIso))).toBe(false);

    // Distinct calls allocate isolated objects
    const other = createDefaultSaveData();
    other.coins = 999;
    other.unlockedVenues.push('deep_sea');
    other.upgradesByVenue.greasy_spoon.flo_shoes = 2;
    other.settings.seenTutorials.push('tip_1');
    expect(save.coins).toBe(0);
    expect(save.unlockedVenues).toEqual(['greasy_spoon']);
    expect(save.upgradesByVenue.greasy_spoon.flo_shoes).toBe(0);
    expect(save.settings.seenTutorials).toEqual([]);
  });
});

// ============================================================================
// Suite 2: Round-Trip & Storage Fault Resilience
// ============================================================================

describe('2. Round-trip persistence & storage fault resilience', () => {
  it('round-trips SaveData losslessly through localStorage and resets cleanly', () => {
    let save = loadSaveData();
    save = recordShiftResult(
      save,
      makeShiftResult({
        levelId: 'greasy_spoon_1',
        starsEarned: 3,
        score: 5600,
        totalCoinsEarned: 405,
      }),
    );
    save = purchaseUpgrade(save, 'greasy_spoon', 'flo_shoes');
    save = updateSettings(save, {
      sfxMuted: true,
      bgmVolume: 0.35,
      seenTutorials: ['seat_color_match'],
    });

    saveSaveData(save);
    expect(mockStorage.getItem(SAVE_STORAGE_KEY)).not.toBeNull();

    const reloaded = loadSaveData();
    expect(reloaded).toEqual(save);

    const reset = resetSaveData();
    expect(reset.coins).toBe(0);
    expect(reset.totalStars).toBe(0);
    expect(reset.levels.greasy_spoon_1.completed).toBe(false);
    expect(loadSaveData()).toEqual(reset);
  });

  it('survives missing localStorage (Node/SSR), SecurityError getter, and QuotaExceededError', () => {
    // 1. Unstubbed Node environment (localStorage === undefined)
    vi.unstubAllGlobals();
    const fallbackSave = loadSaveData();
    expect(fallbackSave.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(() => saveSaveData(fallbackSave)).not.toThrow();
    expect(resetSaveData().coins).toBe(0);

    // 2. Hostile throwing localStorage getter (Safari private / sandboxed iframe)
    const originalDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('Storage access denied', 'SecurityError');
      },
    });
    try {
      expect(() => loadSaveData()).not.toThrow();
      expect(() => saveSaveData(fallbackSave)).not.toThrow();
      expect(() => resetSaveData()).not.toThrow();
    } finally {
      if (originalDesc) {
        Object.defineProperty(globalThis, 'localStorage', originalDesc);
      } else {
        delete (globalThis as { localStorage?: unknown }).localStorage;
      }
    }

    // 3. Throwing getItem / setItem (QuotaExceededError) / removeItem via injectable storage
    const faultyStorage = new MockStorage();
    const api = createPersistenceApi({
      storage: faultyStorage,
      now: () => '2026-12-18T20:00:00.000Z',
    });

    faultyStorage.throwOnGet = new DOMException('Denied', 'SecurityError');
    expect(api.loadSaveData().coins).toBe(0);
    faultyStorage.throwOnGet = null;

    faultyStorage.throwOnSet = new DOMException('Quota exceeded', 'QuotaExceededError');
    expect(() => api.saveSaveData(createDefaultSaveData())).not.toThrow();
    expect(() => api.resetSaveData()).not.toThrow();

    faultyStorage.throwOnRemove = new DOMException('Denied', 'SecurityError');
    expect(() => api.resetSaveData()).not.toThrow();
  });
});

// ============================================================================
// Suite 3: Corrupt & Adversarial JSON Sanitization
// ============================================================================

describe('3. Corrupt & adversarial JSON sanitization', () => {
  it('resets cleanly on malformed JSON, non-object roots, and wrong schemaVersion', () => {
    const badPayloads = [
      '',
      '   ',
      '{truncated',
      'undefined',
      'null',
      '[]',
      '42',
      '"hello"',
      'true',
      JSON.stringify({}),
      JSON.stringify({ schemaVersion: 0, coins: 9999 }),
      JSON.stringify({ schemaVersion: 2, coins: 9999 }),
      JSON.stringify({ schemaVersion: '1', coins: 9999 }),
      JSON.stringify({ schemaVersion: 1.5, coins: 9999 }),
    ];

    for (const payload of badPayloads) {
      mockStorage.setItem(SAVE_STORAGE_KEY, payload);
      const loaded = loadSaveData();
      expect(loaded.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
      expect(loaded.coins).toBe(0);
      expect(loaded.unlockedVenues).toEqual(['greasy_spoon']);
      expect(loaded.levels.greasy_spoon_1.unlocked).toBe(true);
    }
  });

  it('neutralizes prototype pollution, numeric exploits, tampered totals, and invalid IDs', () => {
    const poisonedJson = JSON.stringify({
      schemaVersion: 1,
      coins: -500,
      totalStars: 999,
      unlockedVenues: ['greasy_spoon', 'greasy_spoon', 'hacked_venue', '__proto__'],
      levels: {
        __proto__: { polluted: true },
        constructor: { hacked: true },
        greasy_spoon_1: {
          levelId: 'greasy_spoon_1',
          unlocked: false,
          completed: false,
          bestStars: 3, // tampered: completed=false must force bestStars=0
          bestScore: -120,
          timesPlayed: 4.8,
        },
        greasy_spoon_2: {
          levelId: 'greasy_spoon_2',
          unlocked: true,
          completed: true,
          bestStars: 99, // clamped to 3
          bestScore: 1e300, // clamped to MAX_SAFE_INTEGER
          timesPlayed: -10,
        },
        evil_level: { unlocked: true, completed: true, bestStars: 3 },
      },
      upgradesByVenue: {
        greasy_spoon: {
          flo_shoes: 99, // clamped to maxTier 3
          coffee_machine: -4, // clamped to 0
          dish_bin: 1.9, // floored to 1
          snack_counter: 2, // INVALID in greasy_spoon -> forced to 0!
          evil_upgrade: 5,
        },
        deep_sea: {
          snack_counter: 2, // valid in deep_sea
        },
      },
      ownedDecor: ['floor_classic_mint', 'floor_classic_mint', 'fake_decor', 'floor_starlight'],
      decorByVenue: {
        greasy_spoon: {
          floor: 'sign_classic_neon', // wrong slot -> fallback to floor_classic_mint
          signage: 'sign_gold_marquee', // unowned -> fallback to sign_classic_neon
          counter: 'counter_chrome',
        },
        deep_sea: {
          floor: 'floor_starlight', // owned + matching slot -> preserved!
          signage: 'sign_classic_neon',
          counter: 'counter_chrome',
        },
      },
      unlockedHats: ['none', 'none', 'diner_visor', 'fake_hat'],
      equippedHat: 'golden_crown', // unowned -> fallback to 'none'
      endlessRecords: {
        greasy_spoon: {
          venueId: 'greasy_spoon',
          highScore: -50,
          bestWave: 7.9,
          bestPartiesServed: 1e20,
        },
      },
      settings: {
        sfxMuted: 'yes', // wrong type -> false
        bgmMuted: true,
        sfxVolume: 9.5, // clamped to 1
        bgmVolume: -3, // clamped to 0
        colorblindPatterns: 0, // wrong type -> default true
        seenTutorials: ['  tip_a  ', 'tip_a', '', 123, 'x'.repeat(200), 'tip_b'],
      },
      updatedAtIso: 'not-a-date',
    });

    // Inject raw __proto__ key at root via string parsing
    const rawWithProto = poisonedJson.replace(
      '"schemaVersion":1,',
      '"schemaVersion":1,"__proto__":{"pollutedRoot":true},',
    );
    mockStorage.setItem(SAVE_STORAGE_KEY, rawWithProto);

    const loaded = loadSaveData();

    // Zero prototype pollution
    expect(({} as { polluted?: unknown }).polluted).toBeUndefined();
    expect(({} as { pollutedRoot?: unknown }).pollutedRoot).toBeUndefined();
    expect(Object.keys(loaded.levels)).toHaveLength(15);
    expect(Object.hasOwn(loaded.levels, 'evil_level')).toBe(false);

    // Numeric clamping & recomputed totals
    expect(loaded.coins).toBe(0);
    expect(loaded.levels.greasy_spoon_1.unlocked).toBe(true);
    expect(loaded.levels.greasy_spoon_1.bestStars).toBe(0);
    expect(loaded.levels.greasy_spoon_1.bestScore).toBe(0);
    expect(loaded.levels.greasy_spoon_1.timesPlayed).toBe(4);
    expect(loaded.levels.greasy_spoon_2.bestStars).toBe(3);
    expect(loaded.levels.greasy_spoon_2.bestScore).toBe(Number.MAX_SAFE_INTEGER);
    expect(loaded.levels.greasy_spoon_2.timesPlayed).toBe(0);
    expect(loaded.levels.greasy_spoon_3.unlocked).toBe(true); // unlocked by greasy_spoon_2 completion
    expect(loaded.totalStars).toBe(3); // recomputed strictly from levels (NOT 999)

    // Upgrades clamped + greasy_spoon.snack_counter forced to 0
    expect(loaded.upgradesByVenue.greasy_spoon.flo_shoes).toBe(3);
    expect(loaded.upgradesByVenue.greasy_spoon.coffee_machine).toBe(0);
    expect(loaded.upgradesByVenue.greasy_spoon.dish_bin).toBe(1);
    expect(loaded.upgradesByVenue.greasy_spoon.snack_counter).toBe(0);
    expect(loaded.upgradesByVenue.deep_sea.snack_counter).toBe(2);

    // Decor & Hats sanitized
    expect(loaded.ownedDecor).toEqual([
      'floor_classic_mint',
      'sign_classic_neon',
      'counter_chrome',
      'floor_starlight',
    ]);
    expect(loaded.decorByVenue.greasy_spoon.floor).toBe('floor_classic_mint');
    expect(loaded.decorByVenue.greasy_spoon.signage).toBe('sign_classic_neon');
    expect(loaded.decorByVenue.deep_sea.floor).toBe('floor_starlight');
    expect(loaded.unlockedHats).toEqual(['none', 'diner_visor']);
    expect(loaded.equippedHat).toBe('none');

    // Endless records & settings sanitized
    expect(loaded.endlessRecords.greasy_spoon).toEqual({
      venueId: 'greasy_spoon',
      highScore: 0,
      bestWave: 7,
      bestPartiesServed: Number.MAX_SAFE_INTEGER,
    });
    expect(loaded.settings).toEqual({
      sfxMuted: false,
      bgmMuted: true,
      sfxVolume: 1,
      bgmVolume: 0,
      colorblindPatterns: true,
      seenTutorials: ['tip_a', 'tip_b'],
    });
    expect(Number.isNaN(Date.parse(loaded.updatedAtIso))).toBe(false);

    // Also test in-memory NaN/Infinity values directly via sanitizeSaveData
    const nanSanitized = sanitizeSaveData({
      schemaVersion: 1,
      coins: Number.NaN,
      settings: { sfxVolume: Number.NaN, bgmVolume: Number.POSITIVE_INFINITY },
    });
    expect(nanSanitized.coins).toBe(0);
    expect(nanSanitized.settings.sfxVolume).toBe(DEFAULT_SFX_VOLUME);
    expect(nanSanitized.settings.bgmVolume).toBe(DEFAULT_BGM_VOLUME);
  });
});

// ============================================================================
// Suite 4: 15-Shift / 3-Venue Campaign Progression (OR Venue Unlock Rule)
// ============================================================================

describe('4. 15-shift / 3-venue campaign progression (OR venue unlock semantics)', () => {
  it('unlocks next venue via Path A: completing Shift 5 (even with < 10 stars)', () => {
    let save = createDefaultSaveData();

    // Complete Greasy Spoon Shifts 1..4 at 1★ each (4★ total < 10★, Shift 5 incomplete)
    for (let i = 1; i <= 4; i += 1) {
      save = recordShiftResult(
        save,
        makeShiftResult({
          levelId: `greasy_spoon_${i}`,
          venueId: 'greasy_spoon',
          won: true,
          starsEarned: 1,
          score: 1800,
          totalCoinsEarned: 90,
        }),
      );
      expect(save.levels[`greasy_spoon_${i + 1}`].unlocked).toBe(true);
      expect(save.unlockedVenues).toEqual(['greasy_spoon']);
      expect(save.levels.deep_sea_1.unlocked).toBe(false);
    }

    // Complete Shift 5 (VIP Boss Gordon) with 1★ (5★ total < 10★) -> unlocks deep_sea + deep_sea_1!
    save = recordShiftResult(
      save,
      makeShiftResult({
        levelId: 'greasy_spoon_5',
        venueId: 'greasy_spoon',
        won: true,
        starsEarned: 1,
        score: 2600,
        totalCoinsEarned: 130,
      }),
    );
    expect(save.totalStars).toBe(5);
    expect(save.unlockedVenues).toEqual(['greasy_spoon', 'deep_sea']);
    expect(save.levels.deep_sea_1.unlocked).toBe(true);
    expect(save.levels.deep_sea_2.unlocked).toBe(false);

    // Complete Deep Sea Shifts 1..5 at 1★ each -> unlocks rocket_diner + rocket_diner_1!
    for (let i = 1; i <= 5; i += 1) {
      save = recordShiftResult(
        save,
        makeShiftResult({
          levelId: `deep_sea_${i}`,
          venueId: 'deep_sea',
          won: true,
          starsEarned: 1,
          score: 2800,
          totalCoinsEarned: 140,
        }),
      );
    }
    expect(save.totalStars).toBe(10);
    expect(save.unlockedVenues).toEqual(['greasy_spoon', 'deep_sea', 'rocket_diner']);
    expect(save.levels.rocket_diner_1.unlocked).toBe(true);

    // Complete all Rocket Diner Shifts 1..5 at 3★ without error after final shift
    for (let i = 1; i <= 5; i += 1) {
      save = recordShiftResult(
        save,
        makeShiftResult({
          levelId: `rocket_diner_${i}`,
          venueId: 'rocket_diner',
          won: true,
          starsEarned: 3,
          score: 9000,
          totalCoinsEarned: 575,
        }),
      );
    }
    expect(save.levels.rocket_diner_5.completed).toBe(true);
    expect(save.levels.rocket_diner_5.bestStars).toBe(3);
  });

  it('unlocks next venue via Path B: reaching >= 10 stars in previous venue without Shift 5', () => {
    let save = createDefaultSaveData();

    // Shifts 1..3 at 3★ each = 9★ (< 10★) and Shift 5 NOT completed -> deep_sea stays LOCKED!
    for (let i = 1; i <= 3; i += 1) {
      save = recordShiftResult(
        save,
        makeShiftResult({
          levelId: `greasy_spoon_${i}`,
          venueId: 'greasy_spoon',
          won: true,
          starsEarned: 3,
          score: 6000,
          totalCoinsEarned: 425,
        }),
      );
    }
    expect(save.totalStars).toBe(9);
    expect(save.unlockedVenues).toEqual(['greasy_spoon']);
    expect(save.levels.deep_sea_1.unlocked).toBe(false);

    // Shift 4 at 1★ brings Greasy Spoon stars to 10★ (Shift 5 still NOT completed) -> unlocks deep_sea + deep_sea_1!
    save = recordShiftResult(
      save,
      makeShiftResult({
        levelId: 'greasy_spoon_4',
        venueId: 'greasy_spoon',
        won: true,
        starsEarned: 1,
        score: 2500,
        totalCoinsEarned: 125,
      }),
    );
    expect(save.totalStars).toBe(10);
    expect(save.levels.greasy_spoon_5.completed).toBe(false);
    expect(save.levels.greasy_spoon_5.unlocked).toBe(true);
    expect(save.unlockedVenues).toEqual(['greasy_spoon', 'deep_sea']);
    expect(save.levels.deep_sea_1.unlocked).toBe(true);
  });

  it('keeps replays idempotent, never double-counts star bonus coins, and handles losses & bad inputs safely', () => {
    let save = createDefaultSaveData();

    // Failed first shift: never completes, never awards forged stars, never unlocks shift 2
    save = recordShiftResult(
      save,
      makeShiftResult({
        levelId: 'greasy_spoon_1',
        won: false,
        failReason: 'too_many_walkouts',
        starsEarned: 3, // adversarial stars on a loss -> MUST be ignored
        score: 900,
        totalCoinsEarned: 0,
      }),
    );
    expect(save.levels.greasy_spoon_1.completed).toBe(false);
    expect(save.levels.greasy_spoon_1.bestStars).toBe(0);
    expect(save.levels.greasy_spoon_1.timesPlayed).toBe(1);
    expect(save.levels.greasy_spoon_2.unlocked).toBe(false);
    expect(save.totalStars).toBe(0);

    // Win shift 1 with 3★ (totalCoinsEarned ALREADY includes STAR_3_BONUS_COINS)
    const exactCoins = 270 + STAR_3_BONUS_COINS;
    save = recordShiftResult(
      save,
      makeShiftResult({
        levelId: 'greasy_spoon_1',
        won: true,
        starsEarned: 3,
        score: 5400,
        coinsFromTips: 270,
        coinsFromStarBonus: STAR_3_BONUS_COINS,
        totalCoinsEarned: exactCoins,
      }),
    );
    expect(save.coins).toBe(exactCoins); // strictly NO double-adding STAR_3_BONUS_COINS!
    expect(save.levels.greasy_spoon_1.bestStars).toBe(3);
    expect(save.levels.greasy_spoon_1.bestScore).toBe(5400);
    expect(save.totalStars).toBe(3);

    // Worse replay (2★ / 3600 pts): preserves 3★ / 5400, banks exact totalCoinsEarned (no double STAR_2_BONUS_COINS)
    const replayCoins = 180 + STAR_2_BONUS_COINS;
    save = recordShiftResult(
      save,
      makeShiftResult({
        levelId: 'greasy_spoon_1',
        won: true,
        starsEarned: 2,
        score: 3600,
        coinsFromTips: 180,
        coinsFromStarBonus: STAR_2_BONUS_COINS,
        totalCoinsEarned: replayCoins,
      }),
    );
    expect(save.levels.greasy_spoon_1.bestStars).toBe(3);
    expect(save.levels.greasy_spoon_1.bestScore).toBe(5400);
    expect(save.levels.greasy_spoon_1.timesPlayed).toBe(3);
    expect(save.totalStars).toBe(3);
    expect(save.coins).toBe(exactCoins + replayCoins);

    // Subsequent loss preserves prior completion, stars, and unlocks
    save = recordShiftResult(
      save,
      makeShiftResult({
        levelId: 'greasy_spoon_1',
        won: false,
        failReason: 'score_too_low',
        starsEarned: 0,
        score: 500,
        totalCoinsEarned: 15,
      }),
    );
    expect(save.levels.greasy_spoon_1.completed).toBe(true);
    expect(save.levels.greasy_spoon_1.bestStars).toBe(3);
    expect(save.levels.greasy_spoon_2.unlocked).toBe(true);
    expect(save.coins).toBe(exactCoins + replayCoins + 15);

    // Adversarial ShiftResult: negative / NaN / Infinity values never corrupt coins or scores
    const beforeBad = save;
    save = recordShiftResult(
      save,
      makeShiftResult({
        levelId: 'greasy_spoon_1',
        won: true,
        starsEarned: 1,
        score: Number.NaN,
        totalCoinsEarned: -9999,
      }),
    );
    expect(save.coins).toBe(beforeBad.coins);
    expect(save.levels.greasy_spoon_1.bestScore).toBe(5400);

    // Unknown levelId is a safe no-op
    const unchanged = recordShiftResult(save, makeShiftResult({ levelId: 'nonexistent_shift' }));
    expect(unchanged).toBe(save);
  });
});

// ============================================================================
// Suite 5: Endless Mode Records
// ============================================================================

describe('5. Endless shift records', () => {
  it('tracks highScore, bestWave, and bestPartiesServed per venue and banks coins even with won: false', () => {
    let save = createDefaultSaveData();

    save = recordShiftResult(
      save,
      makeShiftResult({
        levelId: 'endless_greasy_spoon',
        venueId: 'greasy_spoon',
        mode: 'endless',
        won: false,
        failReason: 'endless_lives_depleted',
        starsEarned: 0,
        score: 8400,
        wavesCleared: 4,
        partiesServed: 25,
        totalCoinsEarned: 420,
      }),
    );

    expect(save.coins).toBe(420);
    expect(save.totalStars).toBe(0);
    expect(Object.keys(save.levels)).toHaveLength(15);
    expect(Object.hasOwn(save.levels, 'endless_greasy_spoon')).toBe(false);
    expect(save.endlessRecords.greasy_spoon).toEqual({
      venueId: 'greasy_spoon',
      highScore: 8400,
      bestWave: 4,
      bestPartiesServed: 25,
    });
    expect(save.endlessRecords.deep_sea.highScore).toBe(0);

    // Second run with higher wave & parties but lower score -> Math.max per field!
    save = recordShiftResult(
      save,
      makeShiftResult({
        levelId: 'endless_greasy_spoon',
        venueId: 'greasy_spoon',
        mode: 'endless',
        won: false,
        failReason: 'endless_lives_depleted',
        starsEarned: 0,
        score: 7100,
        wavesCleared: 6,
        partiesServed: 34,
        totalCoinsEarned: 355,
      }),
    );
    expect(save.coins).toBe(775);
    expect(save.endlessRecords.greasy_spoon).toEqual({
      venueId: 'greasy_spoon',
      highScore: 8400,
      bestWave: 6,
      bestPartiesServed: 34,
    });

    // Separate venue record stays isolated
    save = recordShiftResult(
      save,
      makeShiftResult({
        levelId: 'endless_deep_sea',
        venueId: 'deep_sea',
        mode: 'endless',
        won: false,
        failReason: 'endless_lives_depleted',
        score: 12000,
        wavesCleared: 5,
        partiesServed: 31,
        totalCoinsEarned: 600,
      }),
    );
    expect(save.endlessRecords.deep_sea).toEqual({
      venueId: 'deep_sea',
      highScore: 12000,
      bestWave: 5,
      bestPartiesServed: 31,
    });
    expect(save.endlessRecords.greasy_spoon.highScore).toBe(8400);
  });
});

// ============================================================================
// Suite 6: Restaurant Store Upgrades (purchaseUpgrade)
// ============================================================================

describe('6. Upgrades (purchaseUpgrade)', () => {
  it('purchases sequential tiers with exact costs and enforces maxTier, funds, locked venue & snack_counter availability', () => {
    let save = createDefaultSaveData();
    save = { ...save, coins: 10_000 };

    // Sequential coffee_machine upgrades 0 -> 1 -> 2 -> 3
    const coffeeCosts = UPGRADES.coffee_machine.tiers.slice(1).map((t) => t.costCoins);
    let expectedCoins = save.coins;
    for (let tier = 1; tier <= UPGRADES.coffee_machine.maxTier; tier += 1) {
      save = purchaseUpgrade(save, 'greasy_spoon', 'coffee_machine');
      expectedCoins -= coffeeCosts[tier - 1];
      expect(save.upgradesByVenue.greasy_spoon.coffee_machine).toBe(tier);
      expect(save.upgradesByVenue.deep_sea.coffee_machine).toBe(0);
      expect(save.coins).toBe(expectedCoins);
    }

    // Beyond maxTier is a no-op
    const maxed = purchaseUpgrade(save, 'greasy_spoon', 'coffee_machine');
    expect(maxed).toBe(save);

    // venue_helper maxTier 1 (300 coins)
    save = purchaseUpgrade(save, 'greasy_spoon', 'venue_helper');
    expect(save.upgradesByVenue.greasy_spoon.venue_helper).toBe(1);
    expect(purchaseUpgrade(save, 'greasy_spoon', 'venue_helper')).toBe(save);

    // snack_counter is NOT available in greasy_spoon -> MUST reject even with ample coins!
    const snackRejected = purchaseUpgrade(save, 'greasy_spoon', 'snack_counter');
    expect(snackRejected).toBe(save);
    expect(snackRejected.upgradesByVenue.greasy_spoon.snack_counter).toBe(0);

    // Locked venue (deep_sea) rejected until unlocked
    expect(purchaseUpgrade(save, 'deep_sea', 'coffee_machine')).toBe(save);

    // Unlock deep_sea -> snack_counter now purchasable in deep_sea!
    save = { ...save, unlockedVenues: ['greasy_spoon', 'deep_sea'] };
    const coinsBeforeSnack = save.coins;
    save = purchaseUpgrade(save, 'deep_sea', 'snack_counter');
    expect(save.upgradesByVenue.deep_sea.snack_counter).toBe(1);
    expect(save.coins).toBe(coinsBeforeSnack - UPGRADES.snack_counter.tiers[1].costCoins);

    // Insufficient funds rejected (exact cost - 1)
    const exactNextCost = UPGRADES.flo_shoes.tiers[1].costCoins;
    const lowFunds = { ...save, coins: exactNextCost - 1 };
    expect(purchaseUpgrade(lowFunds, 'greasy_spoon', 'flo_shoes')).toBe(lowFunds);

    // Invalid venueId / upgradeId rejected
    expect(purchaseUpgrade(save, 'invalid' as VenueId, 'flo_shoes')).toBe(save);
    expect(purchaseUpgrade(save, 'greasy_spoon', 'invalid' as UpgradeId)).toBe(save);

    // Sanity check all 10 upgrades exist
    expect(UPGRADE_LIST).toHaveLength(10);
  });
});

// ============================================================================
// Suite 7: Collectible Hats (purchaseHat & equipHat)
// ============================================================================

describe('7. Collectible hats (purchaseHat & equipHat)', () => {
  it('enforces both coin cost and requiredStars, keeps equippedHat unchanged on buy, and validates equipHat', () => {
    let save = createDefaultSaveData();
    save = { ...save, coins: 1000, totalStars: 2 };

    // diner_visor requires 0★ and 120 coins -> succeeds, does NOT auto-equip
    save = purchaseHat(save, 'diner_visor');
    expect(save.coins).toBe(1000 - HATS.diner_visor.costCoins);
    expect(save.unlockedHats).toContain('diner_visor');
    expect(save.equippedHat).toBe('none');

    // Duplicate purchase & 'none' purchase are no-ops
    expect(purchaseHat(save, 'diner_visor')).toBe(save);
    expect(purchaseHat(save, 'none')).toBe(save);

    // Star-gate check: red_bandanna requires 3★ (160c) -> blocked at 2★ even with 880 coins!
    expect(purchaseHat(save, 'red_bandanna')).toBe(save);

    // Once totalStars >= 3 -> succeeds
    save = { ...save, totalStars: 3 };
    const coinsBeforeBandanna = save.coins;
    save = purchaseHat(save, 'red_bandanna');
    expect(save.unlockedHats).toContain('red_bandanna');
    expect(save.coins).toBe(coinsBeforeBandanna - HATS.red_bandanna.costCoins);

    // Insufficient coins blocked even when stars met
    const poorStarRich = { ...save, totalStars: 30, coins: HATS.golden_crown.costCoins - 1 };
    expect(purchaseHat(poorStarRich, 'golden_crown')).toBe(poorStarRich);

    // equipHat rejects unowned and unknown hats, allows owned hats and 'none'
    expect(equipHat(save, 'golden_crown')).toBe(save);
    expect(equipHat(save, 'unknown_hat' as HatId)).toBe(save);

    save = equipHat(save, 'red_bandanna');
    expect(save.equippedHat).toBe('red_bandanna');
    expect(equipHat(save, 'red_bandanna')).toBe(save); // already equipped no-op

    save = equipHat(save, 'none');
    expect(save.equippedHat).toBe('none');
  });
});

// ============================================================================
// Suite 8: Cosmetic Decor (selectDecor)
// ============================================================================

describe('8. Cosmetic decor (selectDecor)', () => {
  it('atomically buys & equips unowned paid decor, reuses cross-venue for 0 coins, and isolates slots', () => {
    let save = createDefaultSaveData();
    save = {
      ...save,
      coins: 400,
      unlockedVenues: ['greasy_spoon', 'deep_sea'],
    };

    // Buy + equip paid floor decor in greasy_spoon
    const cherryCost = DECORS.floor_cherry_check.costCoins;
    save = selectDecor(save, 'greasy_spoon', 'floor_cherry_check');
    expect(save.coins).toBe(400 - cherryCost);
    expect(save.ownedDecor).toContain('floor_cherry_check');
    expect(save.decorByVenue.greasy_spoon.floor).toBe('floor_cherry_check');
    expect(save.decorByVenue.greasy_spoon.signage).toBe('sign_classic_neon');
    expect(save.decorByVenue.deep_sea.floor).toBe('floor_classic_mint');

    // Cross-venue reuse of already-owned paid decor charges 0 coins and avoids duplicate ownedDecor
    const coinsAfterFirstBuy = save.coins;
    const ownedCount = save.ownedDecor.length;
    save = selectDecor(save, 'deep_sea', 'floor_cherry_check');
    expect(save.coins).toBe(coinsAfterFirstBuy);
    expect(save.ownedDecor).toHaveLength(ownedCount);
    expect(save.decorByVenue.deep_sea.floor).toBe('floor_cherry_check');

    // Switching back to free default costs 0 coins
    save = selectDecor(save, 'greasy_spoon', 'floor_classic_mint');
    expect(save.coins).toBe(coinsAfterFirstBuy);
    expect(save.decorByVenue.greasy_spoon.floor).toBe('floor_classic_mint');

    // Insufficient coins for unowned paid decor is an atomic no-op (neither buys nor equips)
    const unaffordable = selectDecor(save, 'greasy_spoon', 'sign_atomic_glow'); // costs 300 > 240
    expect(unaffordable).toBe(save);
    expect(unaffordable.ownedDecor).not.toContain('sign_atomic_glow');
    expect(unaffordable.decorByVenue.greasy_spoon.signage).toBe('sign_classic_neon');

    // Locked venue (rocket_diner) rejected
    expect(selectDecor(save, 'rocket_diner', 'floor_cherry_check')).toBe(save);

    // Unknown IDs rejected
    expect(selectDecor(save, 'greasy_spoon', 'fake_decor' as DecorId)).toBe(save);
    expect(selectDecor(save, 'fake_venue' as VenueId, 'floor_classic_mint')).toBe(save);
  });
});

// ============================================================================
// Suite 9: Pre-Shift Boosts (spendCoinsForBoosts)
// ============================================================================

describe('9. Pre-shift boosts (spendCoinsForBoosts)', () => {
  it('atomically deducts 1..3 valid boosts, deduplicates without double-charging, and rejects >3 / invalid / unaffordable', () => {
    const base = { ...createDefaultSaveData(), coins: 300 };

    // Empty array -> no-op
    expect(spendCoinsForBoosts(base, [])).toBe(base);

    // 3 valid boosts: 75 + 90 + 110 = 275
    const threeCost =
      BOOSTS.fast_flo.costCoins +
      BOOSTS.carry_four.costCoins +
      BOOSTS.order_slingshot.costCoins;
    const afterThree = spendCoinsForBoosts(base, ['fast_flo', 'carry_four', 'order_slingshot']);
    expect(afterThree.coins).toBe(300 - threeCost);

    // Duplicate IDs deduplicated without double-charging (fast_flo charged once = 75)
    const afterDup = spendCoinsForBoosts(base, ['fast_flo', 'fast_flo']);
    expect(afterDup.coins).toBe(300 - BOOSTS.fast_flo.costCoins);

    // Insufficient funds (274 < 275) -> atomic no-op (0 deducted)
    const tight = { ...base, coins: threeCost - 1 };
    expect(spendCoinsForBoosts(tight, ['fast_flo', 'carry_four', 'order_slingshot'])).toBe(tight);

    // > MAX_PRE_SHIFT_BOOSTS (4 unique boosts) -> atomic no-op even with 10,000 coins
    const rich = { ...base, coins: 10_000 };
    expect(
      spendCoinsForBoosts(rich, ['fast_flo', 'carry_four', 'order_slingshot', 'patient_people']),
    ).toBe(rich);

    // Unknown boost ID -> atomic no-op
    expect(spendCoinsForBoosts(rich, ['fast_flo', 'cheat_boost' as BoostId])).toBe(rich);
  });
});

// ============================================================================
// Suite 10: Settings, Deep Immutability & Reset
// ============================================================================

describe('10. Settings merging, deep immutability across all transitions & reset', () => {
  it('merges partial settings cleanly, clamps volumes, ignores bad types & deduplicates seenTutorials', () => {
    let save = createDefaultSaveData();

    save = updateSettings(save, { sfxMuted: true, sfxVolume: 1.8 });
    expect(save.settings.sfxMuted).toBe(true);
    expect(save.settings.bgmMuted).toBe(false);
    expect(save.settings.sfxVolume).toBe(1);
    expect(save.settings.bgmVolume).toBe(DEFAULT_BGM_VOLUME);

    save = updateSettings(save, {
      bgmVolume: -0.5,
      colorblindPatterns: false,
      seenTutorials: ['  first_order ', 'first_order', '', 'color_chain'],
    });
    expect(save.settings.bgmVolume).toBe(0);
    expect(save.settings.colorblindPatterns).toBe(false);
    expect(save.settings.seenTutorials).toEqual(['first_order', 'color_chain']);

    // Non-finite numbers and wrong runtime types are ignored without corrupting prior valid values
    save = updateSettings(save, {
      sfxVolume: Number.NaN,
      bgmVolume: Number.POSITIVE_INFINITY,
      sfxMuted: 'nope' as unknown as boolean,
    });
    expect(save.settings.sfxVolume).toBe(1);
    expect(save.settings.bgmVolume).toBe(0);
    expect(save.settings.sfxMuted).toBe(true);
  });

  it('never mutates deeply frozen SaveData across every PersistenceApi state-transition method', () => {
    const frozenBase: SaveData = deepFreeze({
      ...createDefaultSaveData('2026-12-18T19:00:00.000Z'),
      coins: 1500,
      totalStars: 12,
      unlockedVenues: ['greasy_spoon', 'deep_sea'],
    });

    expect(() => saveSaveData(frozenBase)).not.toThrow();

    const afterShift = recordShiftResult(frozenBase, makeShiftResult({ totalCoinsEarned: 150 }));
    expect(afterShift).not.toBe(frozenBase);
    expect(frozenBase.coins).toBe(1500);
    expect(afterShift.coins).toBe(1650);

    const afterEndless = recordShiftResult(
      frozenBase,
      makeShiftResult({
        levelId: 'endless_greasy_spoon',
        mode: 'endless',
        won: false,
        score: 5000,
        wavesCleared: 3,
        partiesServed: 18,
        totalCoinsEarned: 250,
      }),
    );
    expect(afterEndless.endlessRecords.greasy_spoon.highScore).toBe(5000);
    expect(frozenBase.endlessRecords.greasy_spoon.highScore).toBe(0);

    const afterUpgrade = purchaseUpgrade(frozenBase, 'greasy_spoon', 'flo_shoes');
    expect(afterUpgrade.upgradesByVenue.greasy_spoon.flo_shoes).toBe(1);
    expect(frozenBase.upgradesByVenue.greasy_spoon.flo_shoes).toBe(0);

    const afterHatBuy = deepFreeze(purchaseHat(frozenBase, 'diner_visor'));
    expect(afterHatBuy.unlockedHats).toContain('diner_visor');
    expect(frozenBase.unlockedHats).not.toContain('diner_visor');

    const afterHatEquip = equipHat(afterHatBuy, 'diner_visor');
    expect(afterHatEquip.equippedHat).toBe('diner_visor');
    expect(afterHatBuy.equippedHat).toBe('none');

    const afterDecor = selectDecor(frozenBase, 'greasy_spoon', 'floor_cherry_check');
    expect(afterDecor.decorByVenue.greasy_spoon.floor).toBe('floor_cherry_check');
    expect(frozenBase.decorByVenue.greasy_spoon.floor).toBe('floor_classic_mint');

    const afterBoosts = spendCoinsForBoosts(frozenBase, ['fast_flo', 'patient_people']);
    expect(afterBoosts.coins).toBe(
      1500 - BOOSTS.fast_flo.costCoins - BOOSTS.patient_people.costCoins,
    );
    expect(frozenBase.coins).toBe(1500);

    const afterSettings = updateSettings(frozenBase, {
      bgmMuted: true,
      seenTutorials: ['intro_done'],
    });
    expect(afterSettings.settings.bgmMuted).toBe(true);
    expect(frozenBase.settings.bgmMuted).toBe(false);
    expect(frozenBase.settings.seenTutorials).toEqual([]);
  });

  it('enforces strict monotonic venue prefix order and zeroes tampered shifts inside locked venues', () => {
    // Case A: tampered levels.deep_sea_5 & rocket_diner_5 completed with 3★ while deep_sea is NOT unlocked
    const tamperedByLevel = JSON.stringify({
      schemaVersion: SAVE_SCHEMA_VERSION,
      coins: 500,
      unlockedVenues: ['greasy_spoon'],
      levels: {
        deep_sea_5: {
          levelId: 'deep_sea_5',
          unlocked: true,
          completed: true,
          bestStars: 3,
          bestScore: 15000,
          timesPlayed: 4,
        },
        rocket_diner_5: {
          levelId: 'rocket_diner_5',
          unlocked: true,
          completed: true,
          bestStars: 3,
          bestScore: 20000,
          timesPlayed: 2,
        },
      },
    });
    mockStorage.setItem(SAVE_STORAGE_KEY, tamperedByLevel);
    const loadedA = loadSaveData();
    expect(loadedA.unlockedVenues).toEqual(['greasy_spoon']);
    expect(loadedA.levels.deep_sea_1.unlocked).toBe(false);
    expect(loadedA.levels.deep_sea_5).toEqual({
      levelId: 'deep_sea_5',
      unlocked: false,
      completed: false,
      bestStars: 0,
      bestScore: 0,
      timesPlayed: 0,
    });
    expect(loadedA.levels.rocket_diner_1.unlocked).toBe(false);
    expect(loadedA.levels.rocket_diner_5).toEqual({
      levelId: 'rocket_diner_5',
      unlocked: false,
      completed: false,
      bestStars: 0,
      bestScore: 0,
      timesPlayed: 0,
    });
    // Tampered locked-venue stars MUST NOT inflate totalStars or bypass Hat star gates
    expect(loadedA.totalStars).toBe(0);
    expect(purchaseHat(loadedA, 'red_bandanna')).toBe(loadedA);

    // Winning greasy_spoon_5 unlocks ONLY ['greasy_spoon', 'deep_sea'] (NO leapfrog to rocket_diner!)
    const afterGs5 = recordShiftResult(
      loadedA,
      makeShiftResult({
        levelId: 'greasy_spoon_5',
        won: true,
        starsEarned: 1,
        score: 4200,
        totalCoinsEarned: 120,
      }),
    );
    expect(afterGs5.unlockedVenues).toEqual(['greasy_spoon', 'deep_sea']);
    expect(afterGs5.levels.deep_sea_1.unlocked).toBe(true);
    expect(afterGs5.levels.deep_sea_5.completed).toBe(false);
    expect(afterGs5.levels.rocket_diner_1.unlocked).toBe(false);
    expect(afterGs5.totalStars).toBe(1);

    // Case B: tampered unlockedVenues skips deep_sea -> ['greasy_spoon', 'rocket_diner']
    const tamperedByVenueArray = JSON.stringify({
      schemaVersion: SAVE_SCHEMA_VERSION,
      coins: 500,
      unlockedVenues: ['greasy_spoon', 'rocket_diner'],
      levels: {},
    });
    mockStorage.setItem(SAVE_STORAGE_KEY, tamperedByVenueArray);
    const loadedB = loadSaveData();
    expect(loadedB.unlockedVenues).toEqual(['greasy_spoon']);
    expect(loadedB.levels.deep_sea_1.unlocked).toBe(false);
    expect(loadedB.levels.rocket_diner_1.unlocked).toBe(false);
    expect(loadedB.totalStars).toBe(0);
  });
});

