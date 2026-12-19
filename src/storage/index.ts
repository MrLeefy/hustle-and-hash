// Public barrel for versioned localStorage persistence (M4).

export type {
  EndlessRecord,
  LevelProgress,
  PersistenceApi,
  SaveData,
  UserSettings,
  VenueUpgrades,
} from '../types/storage';

export type { CreatePersistenceOptions, StorageLike } from './persistence';

export {
  DEFAULT_BGM_VOLUME,
  DEFAULT_COLORBLIND_PATTERNS,
  DEFAULT_SFX_VOLUME,
  MAX_SEEN_TUTORIALS,
  MAX_TUTORIAL_KEY_LENGTH,
  SAVE_SCHEMA_VERSION,
  SAVE_STORAGE_KEY,
  createDefaultSaveData,
  createPersistenceApi,
  equipHat,
  loadSaveData,
  persistence,
  purchaseHat,
  purchaseUpgrade,
  recordShiftResult,
  resetSaveData,
  sanitizeSaveData,
  saveSaveData,
  selectDecor,
  spendCoinsForBoosts,
  updateSettings,
} from './persistence';
