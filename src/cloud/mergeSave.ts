// Pure, deterministic cross-device save merging for Dizzys Diner cloud sync.

import {
  DEFAULT_OWNED_DECOR,
  DEFAULT_VENUE_UPGRADES,
  CAREER_LEVELS,
  cleanChests,
  cleanDaily,
  cleanWeekly,
  mergeWeekly,
  cleanPurse,
  cleanReceipts,
  cleanStyles,
  cleanWardrobe,
  mergeChests,
  mergeDaily,
  mergePurses,
  mergeReceipts,
  mergeStyles,
  mergeWardrobes,
  STARTING_COINS,
  UPGRADE_LIST,
  VENUE_LIST,
} from '../data';
import { sanitizeSaveData } from '../storage';
import type {
  DecorId,
  EndlessRecord,
  HatId,
  LevelProgress,
  SaveData,
  VenueId,
  VenueUpgrades,
} from '../types';

/**
 * Returns true if the save contains no player progression beyond a fresh default profile.
 * Used so signing into a brand-new phone restores the cloud save verbatim rather than
 * mixing default coins or settings over an established cloud profile.
 */
export function hasPlayerProgress(save: SaveData): boolean {
  if (Object.keys(save.wardrobe?.ranks ?? {}).length || save.styles?.owned.length) return true;
  if (save.tips2x || Object.keys(save.receipts ?? {}).length || save.daily || save.weekly) return true;
  if (Object.keys(save.chests?.wins ?? {}).length || save.chests?.days.length || save.chests?.prizes.length) return true;
  if (save.totalStars > 0) return true;
  if (save.coins !== STARTING_COINS) return true;
  if (save.unlockedVenues.length > 1) return true;
  if (save.unlockedHats.some((hat) => hat !== 'none')) return true;
  if (save.equippedHat !== 'none') return true;
  if (save.ownedDecor.some((d) => !DEFAULT_OWNED_DECOR.includes(d))) return true;

  for (const lvl of CAREER_LEVELS) {
    const entry = save.levels[lvl.id];
    if (entry && (entry.completed || entry.bestStars > 0 || entry.bestScore > 0 || entry.timesPlayed > 0)) {
      return true;
    }
  }

  for (const venue of VENUE_LIST) {
    const upgrades = save.upgradesByVenue[venue.id];
    if (upgrades) {
      for (const up of UPGRADE_LIST) {
        if ((upgrades[up.id] ?? 0) > (DEFAULT_VENUE_UPGRADES[up.id] ?? 0)) {
          return true;
        }
      }
    }
    const rec = save.endlessRecords[venue.id];
    if (rec && (rec.highScore > 0 || rec.bestWave > 0 || rec.bestPartiesServed > 0)) {
      return true;
    }
  }

  return false;
}

function parseIsoMs(iso: string): number {
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Compares two SaveData objects ignoring updatedAtIso so cloud sync skips redundant writes.
 */
export function areSavesEquivalent(a: SaveData, b: SaveData): boolean {
  const strip = (s: SaveData) => ({ ...s, wardrobe: cleanWardrobe(s.wardrobe, s.unlockedHats), styles: cleanStyles(s.styles),
    receipts: cleanReceipts(s.receipts), chests: cleanChests(s.chests), tips2x: s.tips2x === true, daily: cleanDaily(s.daily), weekly: cleanWeekly(s.weekly), purse: cleanPurse(s.purse), updatedAtIso: '' });
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
}

/**
 * Merges a local device save with a cloud save from Neon Postgres.
 * - If one side has zero player progress (e.g. brand-new phone), takes the other side verbatim.
 * - If both sides have progress (e.g. played offline on two phones), starts from the newer
 *   save's coins, adds what only the other device earned or spent, and keeps its equipped cosmetics, and settings while monotonically preserving the highest
 *   stars, scores, upgrade tiers, endless records, unlocked venues, owned decor, and unlocked hats.
 */
export function mergeSaveData(
  localRaw: SaveData,
  remoteRaw: SaveData,
  now: () => string = () => new Date().toISOString(),
): SaveData {
  const local = sanitizeSaveData(localRaw, now);
  const remote = sanitizeSaveData(remoteRaw, now);

  const localHasProgress = hasPlayerProgress(local);
  const remoteHasProgress = hasPlayerProgress(remote);

  if (!localHasProgress && remoteHasProgress) {
    return remote;
  }
  if (localHasProgress && !remoteHasProgress) {
    return local;
  }

  const localMs = parseIsoMs(local.updatedAtIso);
  const remoteMs = parseIsoMs(remote.updatedAtIso);
  const primary = localMs >= remoteMs ? local : remote;
  const primaryRawWardrobe = (primary === local ? localRaw : remoteRaw).wardrobe ? primary.wardrobe : undefined;
  const secondary = localMs >= remoteMs ? remote : local;

  const levels: Record<string, LevelProgress> = {};
  for (const lvl of CAREER_LEVELS) {
    const a = primary.levels[lvl.id];
    const b = secondary.levels[lvl.id];
    levels[lvl.id] = {
      levelId: lvl.id,
      unlocked: Boolean(a?.unlocked || b?.unlocked),
      completed: Boolean(a?.completed || b?.completed),
      bestStars: Math.max(a?.bestStars ?? 0, b?.bestStars ?? 0) as 0 | 1 | 2 | 3,
      bestScore: Math.max(a?.bestScore ?? 0, b?.bestScore ?? 0),
      timesPlayed: Math.max(a?.timesPlayed ?? 0, b?.timesPlayed ?? 0),
    };
  }

  const upgradesByVenue = {} as Record<VenueId, VenueUpgrades>;
  const endlessRecords = {} as Record<VenueId, EndlessRecord>;
  for (const venue of VENUE_LIST) {
    const up = {} as VenueUpgrades;
    for (const upgrade of UPGRADE_LIST) {
      up[upgrade.id] = Math.max(
        primary.upgradesByVenue[venue.id]?.[upgrade.id] ?? 0,
        secondary.upgradesByVenue[venue.id]?.[upgrade.id] ?? 0,
      );
    }
    upgradesByVenue[venue.id] = up;

    const ra = primary.endlessRecords[venue.id];
    const rb = secondary.endlessRecords[venue.id];
    endlessRecords[venue.id] = {
      venueId: venue.id,
      highScore: Math.max(ra?.highScore ?? 0, rb?.highScore ?? 0),
      bestWave: Math.max(ra?.bestWave ?? 0, rb?.bestWave ?? 0),
      bestPartiesServed: Math.max(ra?.bestPartiesServed ?? 0, rb?.bestPartiesServed ?? 0),
    };
  }

  const ownedDecor = Array.from(new Set<DecorId>([...primary.ownedDecor, ...secondary.ownedDecor]));
  const unlockedHats = Array.from(new Set<HatId>([...primary.unlockedHats, ...secondary.unlockedHats]));
  const unlockedVenues = Array.from(
    new Set<VenueId>([...primary.unlockedVenues, ...secondary.unlockedVenues]),
  );
  const seenTutorials = Array.from(
    new Set<string>([...primary.settings.seenTutorials, ...secondary.settings.seenTutorials]),
  );

  const paid = mergeReceipts((primary === local ? localRaw : remoteRaw).receipts, secondary.receipts);
  const played = mergePurses((primary === local ? localRaw : remoteRaw).purse, secondary.purse);
  const opened = mergeChests((primary === local ? localRaw : remoteRaw).chests, secondary.chests);
  const mergedCandidate: SaveData = {
    schemaVersion: primary.schemaVersion,
    tieredHelpers: true,
    coins: Math.max(0, primary.coins + paid.coins + played.coins + opened.coins),
    purse: played.purse,
    receipts: paid.receipts,
    chests: opened.chests,
    ...((primary.tips2x || secondary.tips2x) && { tips2x: true }),
    daily: mergeDaily(primary.daily, secondary.daily),
    weekly: mergeWeekly(primary.weekly, secondary.weekly),
    totalStars: primary.totalStars,
    unlockedVenues,
    levels,
    upgradesByVenue,
    decorByVenue: primary.decorByVenue,
    ownedDecor,
    unlockedHats,
    equippedHat: primary.equippedHat,
    pairedHat: primary.pairedHat ?? 'none',
    wardrobe: mergeWardrobes(primaryRawWardrobe, secondary.wardrobe),
    styles: mergeStyles((primary === local ? localRaw : remoteRaw).styles, secondary.styles),
    endlessRecords,
    settings: {
      ...primary.settings,
      seenTutorials,
    },
    updatedAtIso:
      localMs >= remoteMs ? local.updatedAtIso : remote.updatedAtIso,
  };

  return sanitizeSaveData(mergedCandidate, now);
}
