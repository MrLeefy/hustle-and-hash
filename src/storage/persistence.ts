// Versioned localStorage persistence and pure immutable progression transitions for Dizzys Diner.

import { profileSuffix } from '../native/profiles';
import type { BoostId, HatId, VenueId } from '../types/entities';
import type { ShiftResult } from '../types/game';
import type {
  DecorId,
  DecorSlot,
  UpgradeId,
  VenueDecorSelection,
  VenueUpgrades,
} from '../types/levels';
import type {
  EndlessRecord,
  LevelProgress,
  PersistenceApi,
  SaveData,
  UserSettings,
} from '../types/storage';
import {
  BOOSTS,
  DECORS,
  DEFAULT_OWNED_DECOR,
  DEFAULT_VENUE_DECOR,
  DEFAULT_VENUE_UPGRADES,
  ENDLESS_BY_ID,
  HATS,
  LEVELS,
  LEVEL_BY_ID,
  CAREER_LEVELS,
  MASTERY_PRIZES,
  cleanChests,
  cleanDaily,
  cleanWeekly,
  finishWeekly,
  weeklyShift,
  cleanPurse,
  cleanReceipts,
  cleanStyles,
  cleanWardrobe,
  gearItem,
  gearRank,
  nextRank,
  MAX_PRE_SHIFT_BOOSTS,
  STARTING_COINS,
  UPGRADES,
  UPGRADE_LIST,
  VENUES,
  VENUE_LIST,
} from '../data';

export const SAVE_STORAGE_KEY = 'hustle_hash_save_v1' + profileSuffix;
export const SAVE_SCHEMA_VERSION = 1;
export const DEFAULT_SFX_VOLUME = 0.85;
export const DEFAULT_BGM_VOLUME = 0.55;
export const DEFAULT_COLORBLIND_PATTERNS = true;
export const MAX_SEEN_TUTORIALS = 100;
export const MAX_TUTORIAL_KEY_LENGTH = 128;

const DECOR_SLOTS: readonly DecorSlot[] = ['floor', 'signage', 'counter'] as const;
const MAX_TOTAL_STARS = LEVELS.length * 3;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface CreatePersistenceOptions {
  /**
   * Explicit storage backend override.
   * Pass `null` to run in memory-only mode; omit to resolve `globalThis.localStorage` dynamically.
   */
  storage?: StorageLike | null;
  /** Storage key override (defaults to SAVE_STORAGE_KEY). */
  storageKey?: string;
  /** Deterministic ISO-8601 clock supplier (defaults to () => new Date().toISOString()). */
  now?: () => string;
}

function defaultNowIso(): string {
  return new Date().toISOString();
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value.length < 10 || value.length > 64) {
    return false;
  }
  return !Number.isNaN(Date.parse(value));
}

function sanitizeNonNegativeSafeInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.min(Number.MAX_SAFE_INTEGER, Math.floor(value));
}

function safeAddInt(a: number, b: number): number {
  const safeA = sanitizeNonNegativeSafeInt(a);
  const safeB = sanitizeNonNegativeSafeInt(b);
  if (safeA >= Number.MAX_SAFE_INTEGER - safeB) {
    return Number.MAX_SAFE_INTEGER;
  }
  return safeA + safeB;
}

function isValidCoinBalance(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER
  );
}

function isValidStarTotal(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_TOTAL_STARS
  );
}

function clampStars(value: unknown): 0 | 1 | 2 | 3 {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  const floored = Math.floor(value);
  if (floored >= 3) {
    return 3;
  }
  if (floored === 2) {
    return 2;
  }
  if (floored === 1) {
    return 1;
  }
  return 0;
}

function sanitizeUnitFloat(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(1, Math.max(0, value));
}

function sanitizeSeenTutorials(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      continue;
    }
    const trimmed = item.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_TUTORIAL_KEY_LENGTH) {
      continue;
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
      if (result.length >= MAX_SEEN_TUTORIALS) {
        break;
      }
    }
  }
  return result;
}

function getDefaultBrowserStorage(): StorageLike | null {
  try {
    const candidate = (globalThis as { localStorage?: unknown }).localStorage;
    if (
      candidate &&
      typeof candidate === 'object' &&
      typeof (candidate as StorageLike).getItem === 'function' &&
      typeof (candidate as StorageLike).setItem === 'function' &&
      typeof (candidate as StorageLike).removeItem === 'function'
    ) {
      return candidate as StorageLike;
    }
    return null;
  } catch {
    // Accessing localStorage getter can throw SecurityError in sandboxed iframes / private browsing.
    return null;
  }
}

function cloneVenueUpgrades(src: VenueUpgrades): VenueUpgrades {
  const out = {} as VenueUpgrades;
  for (const upgrade of UPGRADE_LIST) {
    out[upgrade.id] = src[upgrade.id];
  }
  return out;
}

function cloneVenueDecor(src: VenueDecorSelection): VenueDecorSelection {
  return {
    floor: src.floor,
    signage: src.signage,
    counter: src.counter,
  };
}

function cloneSaveData(data: SaveData): SaveData {
  const levels: Record<string, LevelProgress> = {};
  for (const lvl of CAREER_LEVELS) {
    const entry = Object.hasOwn(data.levels, lvl.id) ? data.levels[lvl.id] : undefined;
    if (lvl.mastery && !entry) continue;
    levels[lvl.id] = entry
      ? {
          levelId: lvl.id,
          unlocked: entry.unlocked,
          completed: entry.completed,
          bestStars: entry.bestStars,
          bestScore: entry.bestScore,
          timesPlayed: entry.timesPlayed,
        }
      : {
          levelId: lvl.id,
          unlocked: lvl.id === 'hustle_hash_1',
          completed: false,
          bestStars: 0,
          bestScore: 0,
          timesPlayed: 0,
        };
  }

  const upgradesByVenue = {} as Record<VenueId, VenueUpgrades>;
  const decorByVenue = {} as Record<VenueId, VenueDecorSelection>;
  const endlessRecords = {} as Record<VenueId, EndlessRecord>;

  for (const venue of VENUE_LIST) {
    upgradesByVenue[venue.id] = cloneVenueUpgrades(
      data.upgradesByVenue?.[venue.id] ?? DEFAULT_VENUE_UPGRADES,
    );
    decorByVenue[venue.id] = cloneVenueDecor(
      data.decorByVenue?.[venue.id] ?? DEFAULT_VENUE_DECOR[venue.id],
    );
    const rec = data.endlessRecords?.[venue.id];
    endlessRecords[venue.id] = rec
      ? {
          venueId: venue.id,
          highScore: rec.highScore,
          bestWave: rec.bestWave,
          bestPartiesServed: rec.bestPartiesServed,
        }
      : {
          venueId: venue.id,
          highScore: 0,
          bestWave: 0,
          bestPartiesServed: 0,
        };
  }

  return {
    schemaVersion: data.schemaVersion,
    tieredHelpers: true,
    coins: data.coins,
    totalStars: data.totalStars,
    unlockedVenues: [...data.unlockedVenues],
    levels,
    upgradesByVenue,
    decorByVenue,
    ownedDecor: [...data.ownedDecor],
    unlockedHats: [...data.unlockedHats],
    equippedHat: data.equippedHat,
    pairedHat: data.pairedHat ?? 'none',
    wardrobe: cleanWardrobe(data.wardrobe, data.unlockedHats),
    styles: cleanStyles(data.styles),
    receipts: cleanReceipts(data.receipts),
    chests: cleanChests(data.chests),
    ...(data.tips2x === true && { tips2x: true }),
    daily: cleanDaily(data.daily),
    weekly: cleanWeekly(data.weekly),
    purse: cleanPurse(data.purse),
    endlessRecords,
    settings: {
      sfxMuted: data.settings.sfxMuted,
      bgmMuted: data.settings.bgmMuted,
      sfxVolume: data.settings.sfxVolume,
      bgmVolume: data.settings.bgmVolume,
      colorblindPatterns: data.settings.colorblindPatterns,
      seenTutorials: [...data.settings.seenTutorials],
    },
    updatedAtIso: data.updatedAtIso,
  };
}

/**
 * Reconciles monotonic shift/venue unlocks and recomputes totalStars deterministically.
 * Venue unlock semantics (OR rule per PROJECT.md / SCOPE.md / src/data/levels.ts):
 * Unlocking the next venue + its Shift 1 triggers when EITHER the previous venue's final
 * VIP Boss shift is completed OR total bestStars in the previous venue >= minStarsInPreviousVenue (10).
 */
function reconcileProgression(
  inputLevels: Record<string, LevelProgress>,
  initialUnlockedVenues: ReadonlySet<VenueId>,
): {
  levels: Record<string, LevelProgress>;
  unlockedVenues: VenueId[];
  totalStars: number;
} {
  const levels: Record<string, LevelProgress> = {};
  for (const lvl of CAREER_LEVELS) {
    const existing = inputLevels[lvl.id];
    levels[lvl.id] = {
      levelId: lvl.id,
      unlocked: existing ? existing.unlocked : lvl.id === 'hustle_hash_1',
      completed: existing ? existing.completed : false,
      bestStars: existing ? existing.bestStars : 0,
      bestScore: existing ? existing.bestScore : 0,
      timesPlayed: existing ? existing.timesPlayed : 0,
    };
  }

  const unlockedVenueSet = new Set<VenueId>();

  for (const venue of VENUE_LIST) {
    const req = venue.unlockRequirement;
    let isVenueUnlocked = false;

    if (req.previousVenueId === null) {
      isVenueUnlocked = true;
    } else if (unlockedVenueSet.has(req.previousVenueId)) {
      if (initialUnlockedVenues.has(venue.id)) {
        isVenueUnlocked = true;
      } else {
        const prevVenue = VENUES[req.previousVenueId];
        // Completing the first critic visit still opens the next restaurant.
        const criticShiftId = prevVenue.shiftIds[4];
        const criticShiftDone =
          req.requireFinalShiftCompleted && levels[criticShiftId]?.completed === true;
        const prevVenueStars = prevVenue.shiftIds.reduce(
          (sum, shiftId) => sum + (levels[shiftId]?.bestStars ?? 0),
          0,
        );
        const metStarThreshold =
          req.minStarsInPreviousVenue > 0 && prevVenueStars >= req.minStarsInPreviousVenue;
        isVenueUnlocked = criticShiftDone || metStarThreshold;
      }
    }

    if (isVenueUnlocked) {
      unlockedVenueSet.add(venue.id);
      const firstShiftId = venue.shiftIds[0];
      if (firstShiftId && levels[firstShiftId]) {
        levels[firstShiftId] = {
          ...levels[firstShiftId],
          unlocked: true,
        };
      }

      for (let i = 0; i < venue.shiftIds.length - 1; i += 1) {
        const currentId = venue.shiftIds[i];
        const nextId = venue.shiftIds[i + 1];
        if (levels[currentId]?.completed === true && levels[nextId]) {
          levels[nextId] = {
            ...levels[nextId],
            unlocked: true,
          };
        }
      }
    } else {
      for (const shiftId of venue.shiftIds) {
        levels[shiftId] = {
          levelId: shiftId,
          unlocked: false,
          completed: false,
          bestStars: 0,
          bestScore: 0,
          timesPlayed: 0,
        };
      }
    }
  }

  const unlockedVenues = VENUE_LIST.map((v) => v.id).filter((id) => unlockedVenueSet.has(id));
  // Extreme is a parallel ladder within each venue. Its medals cannot skip Story gates.
  for (const lvl of LEVELS) {
    const record = levels['extreme_' + lvl.id];
    const prior = levels['extreme_' + lvl.venueId + '_' + (lvl.shiftNumber - 1)];
    record.unlocked = record.completed || (levels.hustle_hash_5.completed &&
      levels[lvl.id].completed && (lvl.shiftNumber === 1 || !!prior?.completed));
  }

  // Mastery belongs to each restaurant independently. Derive access from
  // wins so a stale unlock flag can never bypass a missing challenge.
  for (const venue of VENUE_LIST) {
    let ready = unlockedVenueSet.has(venue.id) && venue.shiftIds.every(id => levels[id].completed);
    for (const id of venue.shiftIds) {
      const challenge = levels['mastery_' + id];
      challenge.unlocked = ready;
      ready = ready && challenge.completed;
      // Keep the original save footprint until a challenge actually opens.
      if (!challenge.unlocked && !challenge.completed && !challenge.timesPlayed && !challenge.bestScore) {
        delete levels[challenge.levelId];
      }
    }
  }

  const totalStars = LEVELS.reduce((sum, lvl) => sum + levels[lvl.id].bestStars, 0);

  return { levels, unlockedVenues, totalStars };
}

/**
 * Allocates a completely fresh, unaliased default SaveData matching all Wave-0 frozen contracts.
 */
export function createDefaultSaveData(nowIso?: string): SaveData {
  const levels: Record<string, LevelProgress> = {};
  for (const lvl of CAREER_LEVELS) {
    if (lvl.mastery) continue;
    levels[lvl.id] = {
      levelId: lvl.id,
      unlocked: lvl.id === 'hustle_hash_1',
      completed: false,
      bestStars: 0,
      bestScore: 0,
      timesPlayed: 0,
    };
  }

  const upgradesByVenue = {} as Record<VenueId, VenueUpgrades>;
  const decorByVenue = {} as Record<VenueId, VenueDecorSelection>;
  const endlessRecords = {} as Record<VenueId, EndlessRecord>;

  for (const venue of VENUE_LIST) {
    upgradesByVenue[venue.id] = cloneVenueUpgrades(DEFAULT_VENUE_UPGRADES);
    decorByVenue[venue.id] = cloneVenueDecor(DEFAULT_VENUE_DECOR[venue.id]);
    endlessRecords[venue.id] = {
      venueId: venue.id,
      highScore: 0,
      bestWave: 0,
      bestPartiesServed: 0,
    };
  }

  const unlockedVenues: VenueId[] = VENUE_LIST.filter(
    (v) => v.unlockRequirement.previousVenueId === null,
  ).map((v) => v.id);

  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    tieredHelpers: true,
    coins: STARTING_COINS,
    totalStars: 0,
    unlockedVenues,
    levels,
    upgradesByVenue,
    decorByVenue,
    ownedDecor: [...DEFAULT_OWNED_DECOR],
    unlockedHats: ['none'],
    equippedHat: 'none',
    pairedHat: 'none',
    wardrobe: { look: {}, ranks: {} },
    styles: { owned: [], worn: {} },
    receipts: {},
    chests: cleanChests(undefined),
    purse: {},
    endlessRecords,
    settings: {
      sfxMuted: false,
      bgmMuted: false,
      sfxVolume: DEFAULT_SFX_VOLUME,
      bgmVolume: DEFAULT_BGM_VOLUME,
      colorblindPatterns: DEFAULT_COLORBLIND_PATTERNS,
      seenTutorials: [],
    },
    updatedAtIso: isValidIsoTimestamp(nowIso) ? nowIso : defaultNowIso(),
  };
}

/**
 * Strictly validates, sanitizes, clamps, and reconciles untrusted parsed JSON into a clean SaveData.
 * Immune to prototype pollution, wrong schema versions, NaN/Infinity/negative numbers,
 * unknown IDs, cross-slot decor tampering, and venue-invalid upgrades (e.g., hustle_hash.snack_counter).
 */
export function sanitizeSaveData(raw: unknown, now: () => string = defaultNowIso): SaveData {
  if (!isPlainObject(raw) || raw.schemaVersion !== SAVE_SCHEMA_VERSION) {
    return createDefaultSaveData(now());
  }

  const coins = sanitizeNonNegativeSafeInt(raw.coins);

  // 1. Levels (built strictly from canonical LEVELS allowlist)
  const rawLevels = isPlainObject(raw.levels) ? raw.levels : null;
  const sanitizedLevels: Record<string, LevelProgress> = {};
  for (const lvl of CAREER_LEVELS) {
    const rawEntry =
      rawLevels && Object.hasOwn(rawLevels, lvl.id) && isPlainObject(rawLevels[lvl.id])
        ? (rawLevels[lvl.id] as Record<string, unknown>)
        : null;

    const completed = rawEntry !== null && rawEntry.completed === true;
    const bestStars: 0 | 1 | 2 | 3 = completed && rawEntry ? clampStars(rawEntry.bestStars) : 0;
    const bestScore = rawEntry ? sanitizeNonNegativeSafeInt(rawEntry.bestScore) : 0;
    const timesPlayed = rawEntry ? sanitizeNonNegativeSafeInt(rawEntry.timesPlayed) : 0;
    const unlocked = completed || (rawEntry !== null && rawEntry.unlocked === true);

    sanitizedLevels[lvl.id] = {
      levelId: lvl.id,
      unlocked,
      completed,
      bestStars,
      bestScore,
      timesPlayed,
    };
  }

  // 2. Unlocked venues + monotonic progression reconciliation
  const initialVenueSet = new Set<VenueId>(['hustle_hash']);
  if (Array.isArray(raw.unlockedVenues)) {
    for (const item of raw.unlockedVenues) {
      if (typeof item === 'string' && Object.hasOwn(VENUES, item)) {
        initialVenueSet.add(item as VenueId);
      }
    }
  }
  const reconciled = reconcileProgression(sanitizedLevels, initialVenueSet);

  // 3. Per-venue upgrades (enforcing maxTier AND availableVenues, clamping hustle_hash.snack_counter to 0)
  const rawUpgradesByVenue = isPlainObject(raw.upgradesByVenue) ? raw.upgradesByVenue : null;
  const upgradesByVenue = {} as Record<VenueId, VenueUpgrades>;
  for (const venue of VENUE_LIST) {
    const rawVenueUpgrades =
      rawUpgradesByVenue &&
      Object.hasOwn(rawUpgradesByVenue, venue.id) &&
      isPlainObject(rawUpgradesByVenue[venue.id])
        ? (rawUpgradesByVenue[venue.id] as Record<string, unknown>)
        : null;

    const venueUpgrades = {} as VenueUpgrades;
    for (const upgrade of UPGRADE_LIST) {
      if (!upgrade.availableVenues.includes(venue.id)) {
        venueUpgrades[upgrade.id] = 0;
        continue;
      }
      const rawTier =
        rawVenueUpgrades && Object.hasOwn(rawVenueUpgrades, upgrade.id)
          ? rawVenueUpgrades[upgrade.id]
          : 0;
      const floored = sanitizeNonNegativeSafeInt(rawTier);
      venueUpgrades[upgrade.id] = upgrade.id === 'venue_helper' && !raw.tieredHelpers && rawTier === 1
        ? 3 : Math.min(upgrade.maxTier, floored);
    }
    upgradesByVenue[venue.id] = venueUpgrades;
  }

  // 4. Owned decor (global allowlist + deduplicated, defaults always included)
  const ownedDecorSet = new Set<DecorId>(DEFAULT_OWNED_DECOR);
  if (Array.isArray(raw.ownedDecor)) {
    for (const item of raw.ownedDecor) {
      if (typeof item === 'string' && Object.hasOwn(DECORS, item)) {
        ownedDecorSet.add(item as DecorId);
      }
    }
  }
  const ownedDecor = Array.from(ownedDecorSet);

  // 5. Active decor per venue (must be known, match exact slot, AND be owned)
  const rawDecorByVenue = isPlainObject(raw.decorByVenue) ? raw.decorByVenue : null;
  const decorByVenue = {} as Record<VenueId, VenueDecorSelection>;
  for (const venue of VENUE_LIST) {
    const rawVenueDecor =
      rawDecorByVenue &&
      Object.hasOwn(rawDecorByVenue, venue.id) &&
      isPlainObject(rawDecorByVenue[venue.id])
        ? (rawDecorByVenue[venue.id] as Record<string, unknown>)
        : null;

    const selection = cloneVenueDecor(DEFAULT_VENUE_DECOR[venue.id]);
    for (const slot of DECOR_SLOTS) {
      const candidate =
        rawVenueDecor && Object.hasOwn(rawVenueDecor, slot) ? rawVenueDecor[slot] : undefined;
      if (
        typeof candidate === 'string' &&
        Object.hasOwn(DECORS, candidate) &&
        DECORS[candidate as DecorId].slot === slot &&
        ownedDecorSet.has(candidate as DecorId)
      ) {
        selection[slot] = candidate as DecorId;
      }
    }
    decorByVenue[venue.id] = selection;
  }

  // 6. Unlocked & equipped hats ('none' always owned)
  const unlockedHatSet = new Set<HatId>(['none']);
  if (Array.isArray(raw.unlockedHats)) {
    for (const item of raw.unlockedHats) {
      if (typeof item === 'string' && Object.hasOwn(HATS, item)) {
        unlockedHatSet.add(item as HatId);
      }
    }
  }
  const unlockedHats = Array.from(unlockedHatSet);
  const rawEquippedHat = raw.equippedHat;
  const equippedHat: HatId =
    typeof rawEquippedHat === 'string' &&
    Object.hasOwn(HATS, rawEquippedHat) &&
    unlockedHatSet.has(rawEquippedHat as HatId)
      ? (rawEquippedHat as HatId)
      : 'none';

  // 7. Endless shift records per venue
  const rawEndless = isPlainObject(raw.endlessRecords) ? raw.endlessRecords : null;
  const endlessRecords = {} as Record<VenueId, EndlessRecord>;
  for (const venue of VENUE_LIST) {
    const rec =
      rawEndless &&
      Object.hasOwn(rawEndless, venue.id) &&
      isPlainObject(rawEndless[venue.id])
        ? (rawEndless[venue.id] as Record<string, unknown>)
        : null;
    endlessRecords[venue.id] = {
      venueId: venue.id,
      highScore: rec ? sanitizeNonNegativeSafeInt(rec.highScore) : 0,
      bestWave: rec ? sanitizeNonNegativeSafeInt(rec.bestWave) : 0,
      bestPartiesServed: rec ? sanitizeNonNegativeSafeInt(rec.bestPartiesServed) : 0,
    };
  }

  // 8. User settings
  const rawSettings = isPlainObject(raw.settings) ? raw.settings : null;
  const settings: UserSettings = {
    sfxMuted: rawSettings !== null && typeof rawSettings.sfxMuted === 'boolean' ? rawSettings.sfxMuted : false,
    bgmMuted: rawSettings !== null && typeof rawSettings.bgmMuted === 'boolean' ? rawSettings.bgmMuted : false,
    sfxVolume: sanitizeUnitFloat(rawSettings?.sfxVolume, DEFAULT_SFX_VOLUME),
    bgmVolume: sanitizeUnitFloat(rawSettings?.bgmVolume, DEFAULT_BGM_VOLUME),
    colorblindPatterns:
      rawSettings !== null && typeof rawSettings.colorblindPatterns === 'boolean'
        ? rawSettings.colorblindPatterns
        : DEFAULT_COLORBLIND_PATTERNS,
    seenTutorials: sanitizeSeenTutorials(rawSettings?.seenTutorials),
  };

  const updatedAtIso = isValidIsoTimestamp(raw.updatedAtIso) ? raw.updatedAtIso : now();

  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    tieredHelpers: true,
    coins,
    totalStars: reconciled.totalStars,
    unlockedVenues: reconciled.unlockedVenues,
    levels: reconciled.levels,
    upgradesByVenue,
    decorByVenue,
    ownedDecor,
    unlockedHats,
    equippedHat,
    pairedHat: typeof raw.pairedHat === 'string' && raw.pairedHat !== equippedHat &&
      unlockedHatSet.has(raw.pairedHat as HatId) ? raw.pairedHat as HatId : 'none',
    wardrobe: earnedWardrobe(raw.wardrobe, unlockedHats, reconciled.levels),
    styles: cleanStyles(raw.styles),
    receipts: cleanReceipts(raw.receipts),
    chests: cleanChests(raw.chests),
    ...(raw.tips2x === true && { tips2x: true }),
    daily: cleanDaily(raw.daily),
    weekly: cleanWeekly(raw.weekly),
    purse: cleanPurse(raw.purse),
    endlessRecords,
    settings,
    updatedAtIso,
  };
}

// ============================================================================
// Pure Immutable Progression & Store State Transitions
// ============================================================================

function recordShiftResultInternal(
  data: SaveData,
  result: ShiftResult,
  now: () => string,
): SaveData {
  if (!isPlainObject(result)) {
    return data;
  }

  const levelId = result.levelId;
  const isEndless =
    result.mode === 'endless' ||
    (typeof levelId === 'string' && Object.hasOwn(ENDLESS_BY_ID, levelId));

  if (isEndless) {
    let venueId: VenueId | null = null;
    if (typeof levelId === 'string' && Object.hasOwn(ENDLESS_BY_ID, levelId)) {
      venueId = ENDLESS_BY_ID[levelId].venueId;
    } else if (typeof result.venueId === 'string' && Object.hasOwn(VENUES, result.venueId)) {
      venueId = result.venueId;
    }
    if (!venueId) {
      return data;
    }

    const next = cloneSaveData(data);
    const prev = next.endlessRecords[venueId];
    const score = sanitizeNonNegativeSafeInt(result.score);
    const wavesCleared = sanitizeNonNegativeSafeInt(result.wavesCleared);
    const partiesServed = sanitizeNonNegativeSafeInt(result.partiesServed);
    const coinsDelta = sanitizeNonNegativeSafeInt(result.totalCoinsEarned);

    next.endlessRecords[venueId] = {
      venueId,
      highScore: Math.max(sanitizeNonNegativeSafeInt(prev.highScore), score),
      bestWave: Math.max(sanitizeNonNegativeSafeInt(prev.bestWave), wavesCleared),
      bestPartiesServed: Math.max(sanitizeNonNegativeSafeInt(prev.bestPartiesServed), partiesServed),
    };
    next.coins = safeAddInt(next.coins, coinsDelta);
    next.updatedAtIso = now();
    return next;
  }

  if (typeof levelId === 'string' && weeklyShift(levelId)) {
    const { weekly, coins } = finishWeekly(data, levelId, sanitizeNonNegativeSafeInt(result.score), result.won === true);
    const next = cloneSaveData(data);
    next.weekly = weekly;
    next.coins = safeAddInt(next.coins, sanitizeNonNegativeSafeInt(result.totalCoinsEarned) + coins);
    next.updatedAtIso = now();
    return next;
  }

  if (typeof levelId !== 'string' || !Object.hasOwn(LEVEL_BY_ID, levelId)) {
    return data;
  }

  const levelCfg = LEVEL_BY_ID[levelId];
  if (levelCfg.mastery && !data.levels[levelId]?.unlocked) return data;
  const next = cloneSaveData(data);
  const prev = next.levels[levelCfg.id];
  const won = result.won === true;
  const score = sanitizeNonNegativeSafeInt(result.score);
  const starsToRecord: 0 | 1 | 2 | 3 = won ? clampStars(result.starsEarned) : 0;
  const coinsDelta = sanitizeNonNegativeSafeInt(result.totalCoinsEarned);

  next.levels[levelCfg.id] = {
    levelId: levelCfg.id,
    unlocked: true,
    completed: prev.completed || won,
    bestStars: Math.max(clampStars(prev.bestStars), starsToRecord) as 0 | 1 | 2 | 3,
    bestScore: Math.max(sanitizeNonNegativeSafeInt(prev.bestScore), score),
    timesPlayed: safeAddInt(prev.timesPlayed, 1),
  };

  next.coins = safeAddInt(next.coins, coinsDelta);

  const initialVenueSet = new Set<VenueId>(['hustle_hash']);
  if (Array.isArray(next.unlockedVenues)) {
    for (const v of next.unlockedVenues) {
      if (typeof v === 'string' && Object.hasOwn(VENUES, v)) {
        initialVenueSet.add(v);
      }
    }
  }
  const reconciled = reconcileProgression(next.levels, initialVenueSet);
  next.levels = reconciled.levels;
  next.unlockedVenues = reconciled.unlockedVenues;
  next.totalStars = reconciled.totalStars;
  next.wardrobe = earnedWardrobe(next.wardrobe, next.unlockedHats, reconciled.levels);
  next.updatedAtIso = now();
  return next;
}

// Rebuild from the merged wins too, so a missing wardrobe or a second device
// can't lose an earned uniform. Never auto-equip over the player's choice.
function earnedWardrobe(raw: unknown, hats: HatId[], levels: SaveData['levels']) {
  const wardrobe = cleanWardrobe(raw, hats);
  for (const venue of VENUE_LIST) {
    const id = MASTERY_PRIZES[venue.id].id;
    if (venue.shiftIds.every(shift => levels['mastery_' + shift]?.completed)) {
      wardrobe.ranks[id] ??= 1;
    } else {
      delete wardrobe.ranks[id];
      if (wardrobe.look.uniform === id) delete wardrobe.look.uniform;
    }
  }
  return wardrobe;
}

function purchaseUpgradeInternal(
  data: SaveData,
  venueId: VenueId,
  upgradeId: UpgradeId,
  now: () => string,
): SaveData {
  if (
    typeof venueId !== 'string' ||
    !Object.hasOwn(VENUES, venueId) ||
    typeof upgradeId !== 'string' ||
    !Object.hasOwn(UPGRADES, upgradeId)
  ) {
    return data;
  }

  if (!Array.isArray(data.unlockedVenues) || !data.unlockedVenues.includes(venueId)) {
    return data;
  }

  const cfg = UPGRADES[upgradeId];
  if (!cfg.availableVenues.includes(venueId)) {
    return data;
  }

  const currentTier = data.upgradesByVenue?.[venueId]?.[upgradeId];
  if (
    typeof currentTier !== 'number' ||
    !Number.isInteger(currentTier) ||
    currentTier < 0 ||
    currentTier >= cfg.maxTier
  ) {
    return data;
  }

  const nextTier = currentTier + 1;
  const tierEffect = cfg.tiers[nextTier];
  if (!tierEffect || tierEffect.tier !== nextTier) {
    return data;
  }

  if (!isValidCoinBalance(data.coins) || data.coins < tierEffect.costCoins) {
    return data;
  }

  const next = cloneSaveData(data);
  next.coins = data.coins - tierEffect.costCoins;
  next.upgradesByVenue[venueId][upgradeId] = nextTier;
  next.updatedAtIso = now();
  return next;
}

function purchaseHatInternal(data: SaveData, hatId: HatId, now: () => string): SaveData {
  if (typeof hatId !== 'string' || !Object.hasOwn(HATS, hatId)) {
    return data;
  }

  if (hatId === 'none' || (Array.isArray(data.unlockedHats) && data.unlockedHats.includes(hatId))) {
    return data;
  }

  const cfg = HATS[hatId];
  if (!isValidStarTotal(data.totalStars) || data.totalStars < cfg.requiredStars) {
    return data;
  }

  if (!isValidCoinBalance(data.coins) || data.coins < cfg.costCoins) {
    return data;
  }

  const next = cloneSaveData(data);
  next.coins = data.coins - cfg.costCoins;
  if (!next.unlockedHats.includes('none')) {
    next.unlockedHats.unshift('none');
  }
  next.unlockedHats.push(hatId);
  next.updatedAtIso = now();
  return next;
}

function equipHatInternal(data: SaveData, hatId: HatId, now: () => string): SaveData {
  if (typeof hatId !== 'string' || !Object.hasOwn(HATS, hatId)) {
    return data;
  }

  const isOwned = hatId === 'none' || (Array.isArray(data.unlockedHats) && data.unlockedHats.includes(hatId));
  if (!isOwned) {
    return data;
  }

  if (data.equippedHat === hatId && Array.isArray(data.unlockedHats) && data.unlockedHats.includes('none')) {
    return data;
  }

  const next = cloneSaveData(data);
  if (!next.unlockedHats.includes('none')) {
    next.unlockedHats.unshift('none');
  }
  // Promoting the support hat swaps the two slots without losing either purchase.
  if (next.pairedHat === hatId) next.pairedHat = hatId === 'none' ? 'none' : data.equippedHat;
  next.equippedHat = hatId;
  next.updatedAtIso = now();
  return next;
}

function selectDecorInternal(
  data: SaveData,
  venueId: VenueId,
  decorId: DecorId,
  now: () => string,
): SaveData {
  if (
    typeof venueId !== 'string' ||
    !Object.hasOwn(VENUES, venueId) ||
    typeof decorId !== 'string' ||
    !Object.hasOwn(DECORS, decorId)
  ) {
    return data;
  }

  if (!Array.isArray(data.unlockedVenues) || !data.unlockedVenues.includes(venueId)) {
    return data;
  }

  const cfg = DECORS[decorId];
  const alreadyOwned =
    cfg.costCoins === 0 || (Array.isArray(data.ownedDecor) && data.ownedDecor.includes(decorId));

  if (!alreadyOwned) {
    if (!isValidCoinBalance(data.coins) || data.coins < cfg.costCoins) {
      return data;
    }
  }

  const next = cloneSaveData(data);
  if (!alreadyOwned) {
    next.coins = data.coins - cfg.costCoins;
  }
  if (!next.ownedDecor.includes(decorId)) {
    next.ownedDecor.push(decorId);
  }
  next.decorByVenue[venueId][cfg.slot] = decorId;
  next.updatedAtIso = now();
  return next;
}

function isBoostId(value: unknown): value is BoostId {
  return typeof value === 'string' && Object.hasOwn(BOOSTS, value);
}

function spendCoinsForBoostsInternal(
  data: SaveData,
  boostIds: readonly BoostId[],
  freeBoost: boolean,
  now: () => string,
): SaveData {
  if (!Array.isArray(boostIds) || boostIds.length === 0) {
    return data;
  }

  const uniqueIds: BoostId[] = [];
  const seen = new Set<BoostId>();
  for (const rawId of boostIds) {
    if (!isBoostId(rawId)) {
      return data;
    }
    if (!seen.has(rawId)) {
      seen.add(rawId);
      uniqueIds.push(rawId);
    }
  }

  if (uniqueIds.length === 0 || uniqueIds.length > MAX_PRE_SHIFT_BOOSTS) {
    return data;
  }

  const costs = uniqueIds.map(id => BOOSTS[id].costCoins);
  const totalCost = costs.reduce((sum, cost) => sum + cost, 0) - (freeBoost ? Math.max(...costs) : 0);
  if (!isValidCoinBalance(data.coins) || data.coins < totalCost) {
    return data;
  }

  const next = cloneSaveData(data);
  next.coins = data.coins - totalCost;
  next.updatedAtIso = now();
  return next;
}

function updateSettingsInternal(
  data: SaveData,
  patch: Partial<UserSettings>,
  now: () => string,
): SaveData {
  if (!isPlainObject(patch)) {
    return data;
  }

  const next = cloneSaveData(data);
  const s = next.settings;

  if (Object.hasOwn(patch, 'sfxMuted') && typeof patch.sfxMuted === 'boolean') {
    s.sfxMuted = patch.sfxMuted;
  }
  if (Object.hasOwn(patch, 'bgmMuted') && typeof patch.bgmMuted === 'boolean') {
    s.bgmMuted = patch.bgmMuted;
  }
  if (
    Object.hasOwn(patch, 'sfxVolume') &&
    typeof patch.sfxVolume === 'number' &&
    Number.isFinite(patch.sfxVolume)
  ) {
    s.sfxVolume = Math.min(1, Math.max(0, patch.sfxVolume));
  }
  if (
    Object.hasOwn(patch, 'bgmVolume') &&
    typeof patch.bgmVolume === 'number' &&
    Number.isFinite(patch.bgmVolume)
  ) {
    s.bgmVolume = Math.min(1, Math.max(0, patch.bgmVolume));
  }
  if (
    Object.hasOwn(patch, 'colorblindPatterns') &&
    typeof patch.colorblindPatterns === 'boolean'
  ) {
    s.colorblindPatterns = patch.colorblindPatterns;
  }
  if (Object.hasOwn(patch, 'seenTutorials') && Array.isArray(patch.seenTutorials)) {
    s.seenTutorials = sanitizeSeenTutorials(patch.seenTutorials);
  }

  next.updatedAtIso = now();
  return next;
}

// ============================================================================
// PersistenceApi Factory & Default Instance / Standalone Functions
// ============================================================================

export function createPersistenceApi(options?: CreatePersistenceOptions): PersistenceApi {
  const storageKey = options?.storageKey ?? SAVE_STORAGE_KEY;
  const now = options?.now ?? defaultNowIso;
  const hasExplicitStorage = options !== undefined && Object.hasOwn(options, 'storage');

  const resolveStorage = (): StorageLike | null => {
    if (hasExplicitStorage) {
      return options?.storage ?? null;
    }
    return getDefaultBrowserStorage();
  };

  return {
    loadSaveData(): SaveData {
      const storage = resolveStorage();
      if (!storage) {
        return createDefaultSaveData(now());
      }

      let raw: string | null = null;
      try {
        raw = storage.getItem(storageKey);
      } catch {
        return createDefaultSaveData(now());
      }

      if (typeof raw !== 'string' || raw.trim().length === 0) {
        return createDefaultSaveData(now());
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        // Keep the unreadable copy. The next save would otherwise replace it for good.
        try { storage.setItem(storageKey + '_damaged', raw); } catch { /* No room. */ }
        return createDefaultSaveData(now());
      }

      return sanitizeSaveData(parsed, now);
    },

    saveSaveData(data: SaveData): boolean {
      const sanitized = sanitizeSaveData(data, now);
      const storage = resolveStorage();
      if (!storage) return false;
      try {
        storage.setItem(storageKey, JSON.stringify(sanitized));
        return true;
      } catch {
        // Keep the previous valid snapshot and let the UI retry the latest one.
        return false;
      }
    },

    resetSaveData(): SaveData {
      const fresh = createDefaultSaveData(now());
      const storage = resolveStorage();
      if (storage) {
        try {
          storage.removeItem(storageKey);
        } catch {
          // Ignore removeItem SecurityError
        }
        try {
          storage.setItem(storageKey, JSON.stringify(fresh));
        } catch {
          // Ignore QuotaExceededError / SecurityError
        }
      }
      return cloneSaveData(fresh);
    },

    recordShiftResult(data: SaveData, result: ShiftResult): SaveData {
      return recordShiftResultInternal(data, result, now);
    },

    purchaseUpgrade(data: SaveData, venueId: VenueId, upgradeId: UpgradeId): SaveData {
      return purchaseUpgradeInternal(data, venueId, upgradeId, now);
    },

    purchaseHat(data: SaveData, hatId: HatId): SaveData {
      return purchaseHatInternal(data, hatId, now);
    },

    equipHat(data: SaveData, hatId: HatId): SaveData {
      return equipHatInternal(data, hatId, now);
    },

    updateWardrobe(data, id, action, expectedRank) {
      const item = gearItem(id);
      if (!item || item.id === 'none') return data;
      const rank = gearRank(data, id);
      // Reject stale UI events, especially duplicate taps on a rank purchase.
      if (rank !== expectedRank || (rank === 0) !== (action === 'buy')) return data;
      const wardrobe = cleanWardrobe(data.wardrobe, data.unlockedHats);
      let coins = data.coins;
      if (action === 'buy' || action === 'upgrade') {
        if (action === 'buy' && !('slot' in item)) return data;
        const price = nextRank(id, rank);
        if (!price || !isValidStarTotal(data.totalStars) || data.totalStars < price.stars ||
            !isValidCoinBalance(coins) || coins < price.coins) return data;
        coins -= price.coins;
        wardrobe.ranks[id] = price.rank;
      }
      if (action !== 'upgrade') {
        if (!('slot' in item)) return data;
        const equipped = wardrobe.look[item.slot] === id;
        if (action === 'remove' && equipped) delete wardrobe.look[item.slot];
        else if ((action === 'buy' || action === 'equip') && !equipped) {
          Object.assign(wardrobe.look, { [item.slot]: id });
        } else return data;
      }
      return { ...cloneSaveData(data), coins, wardrobe, updatedAtIso: now() };
    },

    pairHat(data: SaveData, hatId: HatId): SaveData {
      if (!Object.hasOwn(HATS, hatId) || hatId === (data.pairedHat ?? 'none') ||
          (hatId !== 'none' && (hatId === data.equippedHat || !data.unlockedHats.includes(hatId)))) return data;
      return { ...cloneSaveData(data), pairedHat: hatId, updatedAtIso: now() };
    },

    selectDecor(data: SaveData, venueId: VenueId, decorId: DecorId): SaveData {
      return selectDecorInternal(data, venueId, decorId, now);
    },

    spendCoinsForBoosts(data: SaveData, boostIds: readonly BoostId[], freeBoost = false): SaveData {
      return spendCoinsForBoostsInternal(data, boostIds, freeBoost, now);
    },

    updateSettings(data: SaveData, patch: Partial<UserSettings>): SaveData {
      return updateSettingsInternal(data, patch, now);
    },
  };
}

export const persistence: PersistenceApi = createPersistenceApi();

export function loadSaveData(): SaveData {
  return persistence.loadSaveData();
}

export function saveSaveData(data: SaveData): boolean {
  return persistence.saveSaveData(data);
}

export function resetSaveData(): SaveData {
  return persistence.resetSaveData();
}

export function recordShiftResult(data: SaveData, result: ShiftResult): SaveData {
  return persistence.recordShiftResult(data, result);
}

export function purchaseUpgrade(
  data: SaveData,
  venueId: VenueId,
  upgradeId: UpgradeId,
): SaveData {
  return persistence.purchaseUpgrade(data, venueId, upgradeId);
}

export function purchaseHat(data: SaveData, hatId: HatId): SaveData {
  return persistence.purchaseHat(data, hatId);
}

export function equipHat(data: SaveData, hatId: HatId): SaveData {
  return persistence.equipHat(data, hatId);
}

export function selectDecor(data: SaveData, venueId: VenueId, decorId: DecorId): SaveData {
  return persistence.selectDecor(data, venueId, decorId);
}

export function spendCoinsForBoosts(data: SaveData, boostIds: readonly BoostId[]): SaveData {
  return persistence.spendCoinsForBoosts(data, boostIds);
}

export function updateSettings(data: SaveData, patch: Partial<UserSettings>): SaveData {
  return persistence.updateSettings(data, patch);
}
