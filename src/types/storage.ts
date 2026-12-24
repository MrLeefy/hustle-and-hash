// Wave-0 Frozen Contract — Layer 3 (imports from ./entities, ./levels, ./game only, 100% pure types).

import type { BoostId, HatId, VenueId, Wardrobe, GearId, Styles, Chests, DailyGift, WeeklyRecord } from './entities';
import type {
  DecorId,
  UpgradeId,
  VenueDecorSelection,
  VenueUpgrades,
} from './levels';
import type { ShiftResult } from './game';

export type { VenueUpgrades } from './levels';

export interface LevelProgress {
  levelId: string;
  unlocked: boolean;
  completed: boolean;
  bestStars: 0 | 1 | 2 | 3;
  bestScore: number;
  timesPlayed: number;
}

export interface EndlessRecord {
  venueId: VenueId;
  highScore: number;
  bestWave: number;
  bestPartiesServed: number;
}

export interface UserSettings {
  sfxMuted: boolean;
  bgmMuted: boolean;
  /** 0..1 linear gain (default 0.85). */
  sfxVolume: number;
  /** 0..1 linear gain (default 0.55). */
  bgmVolume: number;
  /** Show geometric colorblind pattern badges on outfits & booths (default true). */
  colorblindPatterns: boolean;
  /** Dismissed first-time contextual tutorial tip keys. */
  seenTutorials: string[];
}

export interface SaveData {
  schemaVersion: number;
  /** Older saves used 1 for a permanent one-second helper. */
  tieredHelpers?: true;
  coins: number;
  totalStars: number;
  unlockedVenues: VenueId[];
  levels: Record<string, LevelProgress>;
  upgradesByVenue: Record<VenueId, VenueUpgrades>;
  decorByVenue: Record<VenueId, VenueDecorSelection>;
  ownedDecor: DecorId[];
  unlockedHats: HatId[];
  equippedHat: HatId;
  pairedHat?: HatId;
  wardrobe?: Wardrobe;
  styles?: Styles;
  /** Coin packs already paid out, by receipt. */
  receipts?: Record<string, number>;
  chests?: Chests;
  /** Bought once: every shift pays its coins twice. */
  tips2x?: boolean;
  daily?: DailyGift;
  weekly?: WeeklyRecord;
  /** Coins earned and spent so far on each device. */
  purse?: Record<string, [earned: number, spent: number]>;
  endlessRecords: Record<VenueId, EndlessRecord>;
  settings: UserSettings;
  updatedAtIso: string;
}

export interface PersistenceApi {
  loadSaveData(): SaveData;
  saveSaveData(data: SaveData): boolean;
  resetSaveData(): SaveData;
  recordShiftResult(data: SaveData, result: ShiftResult): SaveData;
  purchaseUpgrade(data: SaveData, venueId: VenueId, upgradeId: UpgradeId): SaveData;
  updateWardrobe(data: SaveData, id: GearId, action: 'buy' | 'equip' | 'remove' | 'upgrade', expectedRank: number): SaveData;
  purchaseHat(data: SaveData, hatId: HatId): SaveData;
  equipHat(data: SaveData, hatId: HatId): SaveData;
  pairHat(data: SaveData, hatId: HatId): SaveData;
  /** Atomically buys (if unowned and affordable) and equips decor into its slot for venueId. */
  selectDecor(data: SaveData, venueId: VenueId, decorId: DecorId): SaveData;
  /** Deducts Coin cost for selected pre-shift boosts (no-op if insufficient coins). */
  /** An earned free boost covers the priciest one selected. */
  spendCoinsForBoosts(data: SaveData, boostIds: readonly BoostId[], freeBoost?: boolean): SaveData;
  updateSettings(data: SaveData, patch: Partial<UserSettings>): SaveData;
}
