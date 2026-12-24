import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import { getAudioController } from '../audio';
import { isAndroidApp } from '../native/platform';
import { setWhere, shiftEnded, shiftLeft, shiftStarted } from '../reports/reports';
import { invalidateCanvasLayers } from '../renderer/canvasLayers';
import {
  addCoins, addVideoChest, buyStyle, chestStatus, collectDaily, countWin, DECORS, deviceId, ENDLESS_LEVELS, getEndlessById, getLevelById, keepPurchases, localDay, lossesOn, noteCoins, openChest, readPrize, readVideoReward, shiftPayout, styleItem, tipLooks, tipOffers, TIPS_2X, wearStyle,
  WEEKLY_AFTER, WEEKLY_COINS, weeklySeed, weeklyShift, weeklyStage, weeklyUpgrades,
  type Campaign,
  type Payout,
} from '../data';
import { createDefaultSaveData, persistence, sanitizeSaveData, SAVE_STORAGE_KEY } from '../storage';
import { consumeEvents, createInitialHelperBot, createInitialState, dispatchAction } from '../engine';
import { beginShift, clearShift, loadShift, takeUpdateResume, SHIFT_KEY, type ShiftRun } from '../storage/shiftCheckpoint';
import type {
  BgmPhase,
  BoostId,
  DecorId,
  HatId,
  PlaySfxOptions,
  SaveData,
  StyleSlot,
  ShiftResult,
  SoundEffectId,
  UpgradeId,
  VenueId,
} from '../types';
import { UpdateNotice } from './components/UpdateNotice';
import { GameCanvas } from './components/GameCanvas';
import { HowToPlayModal } from './components/HowToPlayModal';
import { CloudSyncProvider, useCloudSync } from '../cloud/CloudSyncContext';
import { areSavesEquivalent } from '../cloud/mergeSave';
import { parseSeedFromSearch, resolveShiftSeed } from './helpers/seed';
import {
  createPreShiftLaunchLatch,
  createShiftRecorder,
  isDocumentHidden,
  isVenueUnlocked,
  shiftGains,
  type ShiftGains,
  type AppScreen,
  type PreShiftLaunchLatch,
  type ShiftRecorder,
  campaignFor,
} from './helpers/shiftFlow';
import { ChestModal } from './screens/ChestModal';
import { DailyGiftModal } from './screens/DailyGiftModal';
import { HatWardrobeModal } from './screens/HatWardrobeModal';
import { StoreModal } from './screens/StoreModal';
import { useStore } from './helpers/useStore';
import { PreShiftModal } from './screens/PreShiftModal';
import { TitleScreen } from './screens/TitleScreen';
import { TurnPhone, useUpright } from './components/TurnPhone';
import { InstallGate } from './components/InstallGate';
import {
  isStandaloneDisplay,
  readInstallGateDismissed,
  shouldShowInstallGate,
  writeInstallGateDismissed,
} from '../pwa/installGate';
import { getInstallSnapshot, promptInstall, subscribeInstall } from '../pwa/installManager';
import { panelOpen, pressEscape } from './helpers/androidBack';
import { createTapGuard } from './helpers/calmTaps';
import { UpgradeShopModal } from './screens/UpgradeShopModal';
import { VenueMapScreen } from './screens/VenueMapScreen';

interface ActiveShiftSession {
  readonly instanceId: number;
  readonly levelId: string;
  readonly run: ShiftRun;
}

const FREE_BOOST_KEY = 'diner_free_boost_v1';
const PlayUpdateNotice = lazy(() => import('./components/PlayUpdateNotice'));
/** The owner's view of crashes and shift numbers. The server decides who may see it. */
const HomeBase = lazy(() => import('./screens/HomeBase'));

function getVenueIdForLevelId(levelId: string): VenueId {
  const career = getLevelById(levelId);
  if (career) return career.venueId;
  const endless = getEndlessById(levelId);
  if (endless) return endless.venueId;
  return 'hustle_hash';
}

function canStartShift(save: SaveData, levelId: string): boolean {
  const weekly = weeklyShift(levelId)?.weekly;
  if (weekly) return save.levels[WEEKLY_AFTER].completed && weekly.through <= weeklyStage(save.unlockedVenues);
  const endless = getEndlessById(levelId);
  return endless ? isVenueUnlocked(save, endless.venueId) : !!save.levels[levelId]?.unlocked;
}

function newShift(instanceId: number, levelId: string, save: SaveData, boosts: BoostId[]): ActiveShiftSession {
  const venue = getVenueIdForLevelId(levelId);
  const weekly = !!weeklyShift(levelId);
  const { state } = consumeEvents(createInitialState({
    levelId,
    losses: lossesOn(save.levels[levelId]),
    unlockedVenues: save.unlockedVenues,
    seed: weekly ? parseSeedFromSearch(window.location.search, () => weeklySeed(levelId)).seed
      : resolveShiftSeed(window.location.search, instanceId),
    upgrades: weekly ? weeklyUpgrades(save.upgradesByVenue[venue]) : save.upgradesByVenue[venue],
    decor: save.decorByVenue[venue],
    activeBoosts: boosts,
    equippedHat: save.equippedHat,
    pairedHat: save.pairedHat,
    wardrobe: save.wardrobe,
    styles: save.styles,
  }));
  return { instanceId, levelId, run: beginShift({ state, tipLooks: tipLooks(save) }) };
}

function safeSessionStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

// A mobile browser may restore a frozen document before it delivers
// cross-window notifications, or without sending a canvas loss event.
function onWindowRestored(restore: () => void) {
  const onVisible = () => {
    if (!isDocumentHidden(document)) restore();
  };
  const onShow = (event: PageTransitionEvent) => {
    if (event.persisted) restore();
  };
  document.addEventListener('visibilitychange', onVisible);
  document.addEventListener('resume', restore);
  window.addEventListener('pageshow', onShow);
  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    document.removeEventListener('resume', restore);
    window.removeEventListener('pageshow', onShow);
  };
}

export function App() {
  const [save, setSave] = useState<SaveData>(() => persistence.loadSaveData());
  const saveRef = useRef<SaveData>(save);
  saveRef.current = save;

  const audio = getAudioController();
  const audioHydratedRef = useRef(false);
  if (!audioHydratedRef.current) {
    // CRITICAL: Hydrate AudioController with saved settings BEFORE any gesture unlocks AudioContext.
    audio.setSfxMuted(save.settings.sfxMuted);
    audio.setBgmMuted(save.settings.bgmMuted);
    audio.setSfxVolume(save.settings.sfxVolume);
    audio.setBgmVolume(save.settings.bgmVolume);
    audio.setBgmContext('menu');
    audioHydratedRef.current = true;
  }

  const getLocalSave = useCallback(() => saveRef.current, []);

  // A retry persists the latest immutable profile. Never re-run a purchase
  // or a shift payout, and never replay an older profile from another tab.
  const pendingSave = useRef<SaveData | null>(null);
  const lastSaved = useRef(save);
  const [saveFailed, setSaveFailed] = useState(false);
  const saveToDevice = useCallback((next: SaveData) => {
    const saved = persistence.saveSaveData(next);
    if (saved) lastSaved.current = next;
    pendingSave.current = saved ? null : next;
    setSaveFailed(!saved);
    return saved;
  }, []);
  const retrySave = useCallback(() => {
    if (pendingSave.current) saveToDevice(pendingSave.current);
  }, [saveToDevice]);

  const showSave = useCallback(
    (merged: SaveData) => {
      saveRef.current = merged;
      setSave(merged);
      audio.setSfxMuted(merged.settings.sfxMuted);
      audio.setBgmMuted(merged.settings.bgmMuted);
      audio.setSfxVolume(merged.settings.sfxVolume);
      audio.setBgmVolume(merged.settings.bgmVolume);
    },
    [audio],
  );

  const applyCloudSave = useCallback((merged: SaveData) => {
    saveToDevice(merged);
    showSave(merged);
  }, [saveToDevice, showSave]);

  // A browser tab and the installed game can share a profile. Read the
  // latest stored version, since a suspended tab may receive old events
  // together. Do not echo another tab's edit back to storage or the cloud.
  useEffect(() => {
    const refresh = (event?: StorageEvent) => {
      if (event && event.key !== SAVE_STORAGE_KEY && event.key !== null) return;
      let incoming: SaveData;
      let raw: string | null;
      try {
        if (event && event.storageArea !== window.localStorage) return;
        raw = window.localStorage.getItem(SAVE_STORAGE_KEY);
        // A failed read on wake must never replace in-memory progress with a new career.
        if (raw === null) {
          if (event?.newValue !== null) return;
          incoming = createDefaultSaveData();
        } else {
          const profile = JSON.parse(raw);
          if (profile?.schemaVersion !== lastSaved.current.schemaVersion || !profile.levels) return;
          incoming = sanitizeSaveData(profile);
        }
      } catch {
        return;
      }
      const previous = lastSaved.current;
      if (raw && areSavesEquivalent(previous, incoming)) return;
      lastSaved.current = incoming;
      // A settings-only change in a second window must not roll back a
      // purchase that is still waiting for room on this device.
      const pending = pendingSave.current;
      if (pending && raw && areSavesEquivalent({ ...previous, settings: incoming.settings }, incoming)) {
        const changed = Object.fromEntries(Object.entries(incoming.settings)
          .filter(([key, value]) => key !== 'seenTutorials' && value !== previous.settings[key as keyof SaveData['settings']]));
        const seenTutorials = [...new Set([...pending.settings.seenTutorials, ...incoming.settings.seenTutorials])];
        pendingSave.current = persistence.updateSettings(pending, { ...changed, seenTutorials });
        showSave(pendingSave.current);
        return;
      }
      pendingSave.current = null;
      setSaveFailed(false);
      showSave(incoming);
    };
    const stopRestoring = onWindowRestored(() => refresh());
    window.addEventListener('storage', refresh);
    window.addEventListener('pagehide', retrySave);
    document.addEventListener('visibilitychange', retrySave);
    return () => {
      stopRestoring();
      window.removeEventListener('storage', refresh);
      window.removeEventListener('pagehide', retrySave);
      document.removeEventListener('visibilitychange', retrySave);
    };
  }, [retrySave, showSave]);

  return (
    <CloudSyncProvider getLocalSave={getLocalSave} onApplyCloudSave={applyCloudSave}>
      <AppShell save={save} saveRef={saveRef} setSave={setSave}
        saveToDevice={saveToDevice} retrySave={saveFailed ? retrySave : undefined} />
    </CloudSyncProvider>
  );
}

interface AppShellProps {
  save: SaveData;
  saveRef: MutableRefObject<SaveData>;
  setSave: Dispatch<SetStateAction<SaveData>>;
  /** False when this device had no room for it. */
  saveToDevice: (next: SaveData) => boolean;
  retrySave?: () => void;
}

function AppShell({ save, saveRef, setSave, saveToDevice, retrySave }: AppShellProps) {
  const audio = getAudioController();
  const cloudSync = useCloudSync();
  const upright = useUpright();

  const [screen, setScreen] = useState<AppScreen>('title');
  const [campaign, setCampaign] = useState<Campaign>('Story');
  const [selectedVenueId, setSelectedVenueId] = useState<VenueId>('hustle_hash');
  const [showHowToPlay, setShowHowToPlay] = useState<boolean>(false);
  const [preShiftLevelId, setPreShiftLevelId] = useState<string | null>(null);
  const [selectedBoosts, setSelectedBoosts] = useState<BoostId[]>([]);
  const [shopVenueId, setShopVenueId] = useState<VenueId | null>(null);
  const [showHats, setShowHats] = useState<boolean>(false);
  const [hatsSlot, setHatsSlot] = useState<'hat' | StyleSlot>('hat');
  const [showStore, setShowStore] = useState(false);
  /** The upgrade shop to go back to when the store closes. */
  const [shopBehindStore, setShopBehindStore] = useState<VenueId | null>(null);
  const [showGift, setShowGift] = useState(false);
  const [showChest, setShowChest] = useState(false);
  const [paid, setPaid] = useState<{ instanceId: number; payout: Payout } | null>(null);
  const [thanks, setThanks] = useState<string | null>(null);
  // A video already watched must still pay after the game closes.
  const [freeBoost, keepFreeBoost] = useState(() => {
    try { return localStorage.getItem(FREE_BOOST_KEY) === '1'; } catch { return false; }
  });
  const setFreeBoost = useCallback((free: boolean) => {
    keepFreeBoost(free);
    try {
      if (free) localStorage.setItem(FREE_BOOST_KEY, '1');
      else localStorage.removeItem(FREE_BOOST_KEY);
      return true;
    } catch { return false; /* It still counts until the game closes. */ }
  }, []);
  useEffect(() => {
    if (!thanks || screen === 'gameplay') return;
    const timer = window.setTimeout(() => setThanks(null), 6000);
    return () => window.clearTimeout(timer);
  }, [screen, thanks]);
  const [activeShift, setActiveShift] = useState<ActiveShiftSession | null>(null);
  const [homeBase, setHomeBase] = useState(() => !isAndroidApp && window.location.hash === '#home-base');

  // For crash reports: what was on screen, and how each shift went.
  const place = screen === 'gameplay' && activeShift ? activeShift.levelId : preShiftLevelId ? 'before ' + preShiftLevelId
    : showStore ? 'store' : showChest ? 'chest' : showGift ? 'gift' : showHats ? 'wardrobe' : shopVenueId ? 'upgrades' : screen;
  useEffect(() => setWhere(place), [place]);
  useEffect(() => {
    if (!activeShift) return;
    shiftStarted(activeShift.levelId);
    return () => {
      if (!activeShift.run.finished) shiftLeft(activeShift.levelId);
    };
  }, [activeShift]);

  const [gains, setGains] = useState<{ instanceId: number; gains: ShiftGains } | null>(null);

  const [canContinue, setCanContinue] = useState(() => !!loadShift());

  useEffect(() => {
    function syncShift(event?: StorageEvent) {
      if (event && event.key !== null && event.key !== SHIFT_KEY) return;
      if (activeShift) {
        if (activeShift.run.finished || activeShift.run.ownsShift()) return;
        setActiveShift(null);
        setScreen('title');
      }
      setCanContinue(!!loadShift());
    }
    const stopRestoring = onWindowRestored(() => {
      invalidateCanvasLayers();
      syncShift();
    });
    window.addEventListener('storage', syncShift);
    return () => {
      stopRestoring();
      window.removeEventListener('storage', syncShift);
    };
  }, [activeShift]);

  // PWA: first-launch install gate (skipped for ?nopwa, navigator.webdriver, standalone and session dismissal).
  const installState = useSyncExternalStore(subscribeInstall, getInstallSnapshot, getInstallSnapshot);
  const [showInstallGate, setShowInstallGate] = useState<boolean>(() =>
    shouldShowInstallGate({
      standalone: isAndroidApp || isStandaloneDisplay(window),
      webdriver: navigator.webdriver === true,
      search: window.location.search,
      dismissed: readInstallGateDismissed(safeSessionStorage()),
    }),
  );
  const handleInstallGateContinue = useCallback((reason: 'dismissed' | 'installed') => {
    if (reason === 'dismissed') writeInstallGateDismissed(safeSessionStorage());
    setShowInstallGate(false);
  }, []);

  const shiftCounterRef = useRef<number>(0);
  const shiftRecorderRef = useRef<ShiftRecorder>(createShiftRecorder());
  const preShiftLaunchLatchRef = useRef<PreShiftLaunchLatch>(createPreShiftLaunchLatch());

  // A reset elsewhere can invalidate a briefing or a finished shift's Replay.
  useEffect(() => {
    if (!save.levels.hustle_hash_5.completed && screen === 'map') {
      setCampaign(current => current === 'Hard' ? 'Story' : current);
    }
    const lockedReplay = activeShift?.run.finished && !canStartShift(save, activeShift.levelId);
    if (lockedReplay || (preShiftLevelId && !canStartShift(save, preShiftLevelId))) {
      if (lockedReplay) {
        setActiveShift(null);
        setScreen('map');
      }
      preShiftLaunchLatchRef.current.release();
      setSelectedBoosts([]);
      setPreShiftLevelId(null);
      setShopVenueId(null);
      setSelectedVenueId('hustle_hash');
    }
  }, [activeShift, preShiftLevelId, save, screen]);

  const stored = useRef(true);
  const taps = useRef(createTapGuard()).current;
  const commitSave = useCallback(
    (next: SaveData, opts?: { forceOverwrite?: boolean; immediate?: boolean }): boolean => {
      if (next === saveRef.current) return false;
      next = noteCoins(saveRef.current, next, deviceId());
      saveRef.current = next;
      stored.current = saveToDevice(next);
      setSave(next);
      cloudSync.pushSave(next, opts);
      return true;
    },
    [cloudSync, saveRef, saveToDevice, setSave],
  );

  const playUiSfx = useCallback(
    (cue: SoundEffectId, opts?: PlaySfxOptions) => {
      audio.unlock();
      audio.playSfx(cue, opts);
    },
    [audio],
  );

  const store = useStore({
    current: () => saveRef.current,
    commit: next => { commitSave(next, { immediate: true }); return stored.current; },
    stored: () => stored.current || !retrySave,
    owned: text => { setThanks(text); playUiSfx('cash_register'); },
    payVideo: (reward, late) => {
      const { coins, boost, chestDay } = readVideoReward(reward) ?? {};
      const iso = () => new Date().toISOString();
      if (late) setThanks('Thanks for watching! ' + (coins ? '+' + coins + ' coins added.' : boost ? 'Your next boost is free.' : 'Your chest is ready.'));
      else playUiSfx(coins ? 'cash_register' : 'star_unlock');
      if (boost) return setFreeBoost(true);
      if (coins) commitSave(addCoins(saveRef.current, coins, iso), { immediate: true });
      else if (chestDay && !commitSave(addVideoChest(saveRef.current, chestDay, iso), { immediate: true })) return true;
      return stored.current;
    },
  });
  // Pays only after the whole video. Closing it early changes nothing.
  const { watch, refreshVideo } = store;
  const watchForCoins = useCallback((coins: number) => watch(`coins:${coins}`), [watch]);

  const openChestScreen = useCallback(() => {
    playUiSfx('seat_pop', { volumeScale: 0.65 });
    refreshVideo();
    setShowChest(true);
  }, [playUiSfx, refreshVideo]);

  const setBgmPhase = useCallback(
    (phase: BgmPhase) => {
      if (audio.getBgmContext() !== phase) {
        audio.setBgmContext(phase);
      }
    },
    [audio],
  );

  // First-gesture Web Audio unlock & app-wide tab-hide suspend/resume
  // NOTE: Never call audio.dispose() on unmount (React 19 StrictMode safe singleton).
  useEffect(() => {
    const unlockOnce = () => {
      audio.unlock();
    };
    const handleVisibility = () => {
      if (isDocumentHidden(document)) {
        audio.suspend();
      } else {
        audio.resume();
      }
    };
    window.addEventListener('pointerdown', unlockOnce, { capture: true, passive: true });
    window.addEventListener('keydown', unlockOnce, { capture: true, passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pointerdown', unlockOnce, { capture: true });
      window.removeEventListener('keydown', unlockOnce, { capture: true });
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [audio]);

  // Keep menu BGM active outside gameplay
  useEffect(() => {
    if (screen !== 'gameplay') {
      setBgmPhase('menu');
    }
  }, [screen, setBgmPhase]);

  const handleToggleSfx = useCallback(() => {
    const nextMuted = !saveRef.current.settings.sfxMuted;
    const next = persistence.updateSettings(saveRef.current, { sfxMuted: nextMuted });
    commitSave(next);
    audio.setSfxMuted(nextMuted);
    if (!nextMuted) {
      playUiSfx('seat_pop', { volumeScale: 0.65 });
    }
  }, [audio, commitSave, playUiSfx]);

  const handleToggleBgm = useCallback(() => {
    const nextMuted = !saveRef.current.settings.bgmMuted;
    const next = persistence.updateSettings(saveRef.current, { bgmMuted: nextMuted });
    commitSave(next);
    audio.setBgmMuted(nextMuted);
    playUiSfx('seat_pop', { volumeScale: 0.65 });
  }, [audio, commitSave, playUiSfx]);

  const handleToggleAllAudio = useCallback(() => {
    const currentlyAnyActive = !saveRef.current.settings.sfxMuted || !saveRef.current.settings.bgmMuted;
    const nextMuted = currentlyAnyActive;
    const next = persistence.updateSettings(saveRef.current, {
      sfxMuted: nextMuted,
      bgmMuted: nextMuted,
    });
    commitSave(next);
    audio.setSfxMuted(nextMuted);
    audio.setBgmMuted(nextMuted);
    if (!nextMuted) {
      playUiSfx('seat_pop', { volumeScale: 0.65 });
    }
  }, [audio, commitSave, playUiSfx]);

  const handleToggleColorblind = useCallback(() => {
    const nextVal = !saveRef.current.settings.colorblindPatterns;
    const next = persistence.updateSettings(saveRef.current, { colorblindPatterns: nextVal });
    commitSave(next);
    playUiSfx('seat_pop', { volumeScale: 0.65 });
  }, [commitSave, playUiSfx]);

  const handleSeenTutorials = useCallback(
    (keys: readonly string[]) => {
      if (keys.length === 0) return;
      const merged = Array.from(new Set([...saveRef.current.settings.seenTutorials, ...keys]));
      const next = persistence.updateSettings(saveRef.current, { seenTutorials: merged });
      commitSave(next);
    },
    [commitSave],
  );

  const handleResetSave = useCallback(() => {
    clearShift();
    setCanContinue(false);
    const fresh = keepPurchases(createDefaultSaveData(), saveRef.current, () => new Date().toISOString());
    saveToDevice(fresh);
    saveRef.current = fresh;
    setSave(fresh);
    cloudSync.pushSave(fresh, { forceOverwrite: true, immediate: true });
    preShiftLaunchLatchRef.current.release();
    setSelectedVenueId('hustle_hash');
    setSelectedBoosts([]);
    setPreShiftLevelId(null);
    setShopVenueId(null);
    setShowHats(false);
    audio.setSfxMuted(fresh.settings.sfxMuted);
    audio.setBgmMuted(fresh.settings.bgmMuted);
    audio.setSfxVolume(fresh.settings.sfxVolume);
    audio.setBgmVolume(fresh.settings.bgmVolume);
    playUiSfx('seat_pop', { volumeScale: 0.65 });
  }, [audio, cloudSync, playUiSfx, saveRef, saveToDevice, setSave]);

  const openPreShift = useCallback(
    (levelId: string) => {
      playUiSfx('seat_pop', { volumeScale: 0.65 });
      preShiftLaunchLatchRef.current.release();
      refreshVideo();
      setSelectedBoosts([]);
      setPreShiftLevelId(levelId);
    },
    [playUiSfx, refreshVideo],
  );

  const handleChangeBoosts = useCallback(
    (next: BoostId[], opts?: { silent?: boolean }) => {
      if (!opts?.silent) {
        playUiSfx('seat_pop', { volumeScale: 0.55 });
      }
      setSelectedBoosts(next);
    },
    [playUiSfx],
  );

  const handleStartShiftFromBriefing = useCallback(() => {
    if (!preShiftLevelId || !canStartShift(saveRef.current, preShiftLevelId)
      || !preShiftLaunchLatchRef.current.tryAcquire()) return;

    if (selectedBoosts.length > 0) {
      const charged = persistence.spendCoinsForBoosts(saveRef.current, selectedBoosts, freeBoost);
      if (charged === saveRef.current) {
        preShiftLaunchLatchRef.current.release();
        playUiSfx('angry_steam_buzz', { volumeScale: 0.6 });
        return;
      }
      commitSave(charged);
      setFreeBoost(false);
      playUiSfx('cash_register');
    } else {
      playUiSfx('door_chime', { volumeScale: 0.7 });
    }

    // Save the purchased run in the launch gesture, before mounting the canvas.
    const session = newShift(++shiftCounterRef.current, preShiftLevelId, saveRef.current, selectedBoosts);
    setCanContinue(false);
    setPreShiftLevelId(null);
    setSelectedBoosts([]);
    setShopVenueId(null);
    setShowHats(false);
    // The weekly special moves around. The map stays where the player left it.
    if (!weeklyShift(preShiftLevelId)) setSelectedVenueId(getVenueIdForLevelId(preShiftLevelId));
    setActiveShift(session);
    setScreen('gameplay');
  }, [commitSave, freeBoost, playUiSfx, preShiftLevelId, saveRef, selectedBoosts]);

  const handleContinue = useCallback((afterUpdate = false) => {
    const checkpoint = loadShift(undefined, saveRef.current.unlockedVenues);
    setCanContinue(false);
    if (!checkpoint) return;
    // A permanent hire bought after leaving this shift also joins on resume.
    const { state } = checkpoint;
    const hired = saveRef.current.upgradesByVenue[state.venueId].venue_helper;
    state.upgrades.venue_helper = Math.max(hired ?? 0, state.upgrades.venue_helper ?? 0);
    if (!state.stations.helper && state.upgrades.venue_helper) {
      state.stations.helper = createInitialHelperBot(state.venueId, state.upgrades);
    }
    if (afterUpdate) {
      // Give the player time to get their bearings and unlock audio.
      checkpoint.state = dispatchAction(checkpoint.state, { type: 'SET_PAUSED', paused: true });
      setShowInstallGate(false);
    }
    const { levelId } = checkpoint.state;
    setCampaign(campaignFor(levelId));
    if (!weeklyShift(levelId)) setSelectedVenueId(checkpoint.state.venueId);
    setActiveShift({ instanceId: ++shiftCounterRef.current, levelId, run: beginShift(checkpoint) });
    setScreen('gameplay');
  }, [saveRef]);

  useEffect(() => {
    if (takeUpdateResume(safeSessionStorage())) handleContinue(true);
  }, [handleContinue]);

  const handleShiftEnded = useCallback(
    (instanceId: number, result: ShiftResult) => {
      // Bonuses are added here, after the shift is scored, so they can't touch the score.
      const payout = shiftPayout(result.totalCoinsEarned, !!saveRef.current.tips2x, activeShift?.run.initial.tipLooks ?? []);
      const recorded = shiftRecorderRef.current.recordOnce(
        instanceId,
        saveRef.current,
        result,
        (before, ended) => {
          const after = persistence.recordShiftResult(before, { ...ended, totalCoinsEarned: payout.total });
          return after === before ? before : noteCoins(before, countWin(after, ended, deviceId()), deviceId());
        },
        saveToDevice,
      );
      if (recorded.recorded) {
        setPaid({ instanceId, payout });
        shiftEnded(result);
      }
      refreshVideo();
      if (recorded.recorded && recorded.nextSave !== saveRef.current) {
        const [had, has] = [saveRef.current.weekly, recorded.nextSave.weekly];
        if (weeklyShift(result.levelId) && has?.prize && !(had?.week === has.week && had.prize)) {
          setThanks('You finished the weekly special! ' + WEEKLY_COINS + ' coins added.');
        }
        setGains({ instanceId, gains: shiftGains(saveRef.current, recorded.nextSave, result.levelId) });
        saveRef.current = recorded.nextSave;
        setSave(recorded.nextSave);
        cloudSync.pushSave(recorded.nextSave, { immediate: true });
      }
    },
    [activeShift, cloudSync, refreshVideo, saveRef, saveToDevice, setSave],
  );

  const handleRestartShift = useCallback(() => {
    if (!activeShift) return;
    playUiSfx('seat_pop', { volumeScale: 0.65 });
    setActiveShift(newShift(++shiftCounterRef.current, activeShift.levelId, saveRef.current, []));
  }, [activeShift, playUiSfx, saveRef]);

  const handleNextShift = useCallback(
    (nextLevelId: string) => {
      playUiSfx('seat_pop', { volumeScale: 0.65 });
      preShiftLaunchLatchRef.current.release();
      setActiveShift(null);
      setScreen('map');
      setSelectedVenueId(getVenueIdForLevelId(nextLevelId));
      setSelectedBoosts([]);
      setPreShiftLevelId(nextLevelId);
    },
    [playUiSfx],
  );

  const handleQuitToMap = useCallback(() => {
    playUiSfx('seat_pop', { volumeScale: 0.65 });
    setCanContinue(!!loadShift());
    setActiveShift(null);
    setShopVenueId(null);
    setScreen('map');
  }, [playUiSfx]);

  const handleBuyUpgrade = useCallback(
    (venueId: VenueId, upgradeId: UpgradeId, displayedTier: number) => {
      if (taps.tooSoon(upgradeId)) return;
      // Two activations before the next render must only pay for the advertised tier.
      if ((saveRef.current.upgradesByVenue[venueId][upgradeId] ?? 0) !== displayedTier) return;
      const next = persistence.purchaseUpgrade(saveRef.current, venueId, upgradeId);
      if (commitSave(next)) {
        taps.bought(upgradeId);
        playUiSfx('cash_register');
      } else {
        playUiSfx('angry_steam_buzz', { volumeScale: 0.6 });
      }
    },
    [commitSave, playUiSfx],
  );

  const handleSelectDecor = useCallback(
    (venueId: VenueId, decorId: DecorId) => {
      const cfg = DECORS[decorId];
      if (!cfg) return;
      const wasOwned = saveRef.current.ownedDecor.includes(decorId) || cfg.costCoins === 0;
      const wasEquipped = saveRef.current.decorByVenue[venueId][cfg.slot] === decorId;
      if (wasOwned && wasEquipped) return;

      const next = persistence.selectDecor(saveRef.current, venueId, decorId);
      if (commitSave(next)) {
        playUiSfx(wasOwned ? 'seat_pop' : 'cash_register', wasOwned ? { volumeScale: 0.65 } : undefined);
      } else {
        playUiSfx('angry_steam_buzz', { volumeScale: 0.6 });
      }
    },
    [commitSave, playUiSfx],
  );

  function openWardrobe() {
    playUiSfx('seat_pop', { volumeScale: 0.65 });
    setHatsSlot('hat');
    setShowHats(true);
  }

  function openStore() {
    playUiSfx('seat_pop', { volumeScale: 0.65 });
    store.clearMessage();
    setShowHats(false);
    setShopBehindStore(null);
    setShowStore(true);
  }

  function closeStore() {
    playUiSfx('seat_pop', { volumeScale: 0.65 });
    setShowStore(false);
    setShopVenueId(shopBehindStore);
  }

  const handleBuyHat = useCallback(
    (hatId: HatId) => {
      const bought = persistence.purchaseHat(saveRef.current, hatId);
      if (bought === saveRef.current) {
        playUiSfx('angry_steam_buzz', { volumeScale: 0.6 });
        return;
      }
      const equipped = persistence.equipHat(bought, hatId);
      commitSave(equipped);
      taps.bought(hatId);
      playUiSfx('cash_register');
    },
    [commitSave, playUiSfx],
  );

  const handleEquipHat = useCallback(
    (hatId: HatId) => {
      if (taps.tooSoon(hatId)) return;
      const next = persistence.equipHat(saveRef.current, hatId);
      if (commitSave(next)) {
        playUiSfx('seat_pop', { volumeScale: 0.65 });
      }
    },
    [commitSave, playUiSfx],
  );

  // The Android Back button asks here first. False lets the phone leave the game.
  useEffect(() => {
    window.dinerBack = () => {
      const ended = screen === 'gameplay' && activeShift?.run.finished;
      if (ended && !shopVenueId && !showStore && !showChest) handleQuitToMap();
      else if (screen === 'gameplay' || panelOpen()) pressEscape();
      else if (screen === 'map') {
        playUiSfx('seat_pop', { volumeScale: 0.65 });
        setScreen('title');
      } else return false;
      return true;
    };
    return () => { delete window.dinerBack; };
  }, [activeShift, handleQuitToMap, playUiSfx, screen, shopVenueId, showChest, showStore]);

  return (
    <>
      {screen !== 'gameplay' && !showInstallGate && <UpdateNotice retrySave={retrySave} />}
      {isAndroidApp && screen !== 'gameplay' && !retrySave && !preShiftLevelId &&
        !shopVenueId && !showHats && !showStore && !showGift && !showChest && !showHowToPlay && !showInstallGate && (
          <Suspense fallback={null}><PlayUpdateNotice /></Suspense>
        )}
      {showInstallGate && <InstallGate onContinue={handleInstallGateContinue} />}

      {screen === 'title' && (
        <TitleScreen
          save={save}
          onOpenWardrobe={openWardrobe}
          onContinue={canContinue ? () => handleContinue() : undefined}
          onPlayCareer={() => {
            setCampaign('Story');
            playUiSfx('seat_pop', { volumeScale: 0.65 });
            setScreen('map');
          }}
          onFirstShift={() => {
            // The briefing can wait. The guide in the diner teaches every step.
            if (!canStartShift(saveRef.current, 'hustle_hash_1')) return;
            playUiSfx('door_chime', { volumeScale: 0.7 });
            setCampaign('Story');
            setSelectedVenueId('hustle_hash');
            setActiveShift(newShift(++shiftCounterRef.current, 'hustle_hash_1', saveRef.current, []));
            setScreen('gameplay');
          }}
          onStartEndless={() => {
            const targetVenue = isVenueUnlocked(save, selectedVenueId)
              ? selectedVenueId
              : 'hustle_hash';
            openPreShift(ENDLESS_LEVELS[targetVenue].id);
          }}
          onOpenHowToPlay={() => {
            playUiSfx('seat_pop', { volumeScale: 0.65 });
            setShowHowToPlay(true);
          }}
          onOpenGift={() => {
            playUiSfx('seat_pop', { volumeScale: 0.65 });
            refreshVideo();
            setShowGift(true);
          }}
          onOpenChest={openChestScreen}
          onOpenStore={store.open ? openStore : undefined}
          onToggleSfx={handleToggleSfx}
          onToggleBgm={handleToggleBgm}
          onInstallApp={
            !isAndroidApp && installState.canPrompt && !installState.installed
              ? () => {
                  void promptInstall();
                }
              : undefined
          }
        />
      )}

      {screen === 'map' && (
        <VenueMapScreen
          campaign={campaign}
          onModeChange={setCampaign}
          save={save}
          selectedVenueId={selectedVenueId}
          onSelectVenue={(venueId) => {
            playUiSfx('seat_pop', { volumeScale: 0.55 });
            setSelectedVenueId(venueId);
          }}
          onSelectLevel={(levelId) => openPreShift(levelId)}
          onStartEndless={(venueId) => openPreShift(ENDLESS_LEVELS[venueId].id)}
          onOpenShop={(venueId) => {
            playUiSfx('seat_pop', { volumeScale: 0.65 });
            setShopVenueId(venueId);
          }}
          onOpenHats={openWardrobe}
          onBackToTitle={() => {
            playUiSfx('seat_pop', { volumeScale: 0.65 });
            setScreen('title');
          }}
          onToggleColorblind={handleToggleColorblind}
          onResetSave={handleResetSave}
        />
      )}

      {screen === 'gameplay' && activeShift && (
        <GameCanvas
          key={activeShift.instanceId}
          shiftInstanceId={activeShift.instanceId}
          levelId={activeShift.levelId}
          run={activeShift.run}
          retrySave={retrySave}
          save={save}
          gains={gains?.instanceId === activeShift.instanceId ? gains.gains : null}
          audio={audio}
          externalModalOpen={shopVenueId !== null || showHats || showStore || showChest || showHowToPlay}
          upright={upright}
          onShiftEnded={handleShiftEnded}
          payout={paid?.instanceId === activeShift.instanceId ? paid.payout : undefined}
          onGet2x={store.prices[TIPS_2X] && tipOffers(save).includes(TIPS_2X) ? openStore : undefined}
          onDoubleCoins={store.videoReady ? watchForCoins : undefined}
          videoNote={store.videoNote}
          onOpenChest={openChestScreen}
          onToggleSfx={handleToggleSfx}
          onToggleBgm={handleToggleBgm}
          onToggleAllAudio={handleToggleAllAudio}
          onSeenTutorials={handleSeenTutorials}
          onRestartShift={handleRestartShift}
          onNextShift={handleNextShift}
          onOpenShopFromResult={() => {
            playUiSfx('seat_pop', { volumeScale: 0.65 });
            setShopVenueId(getVenueIdForLevelId(activeShift.levelId));
          }}
          onQuitToMap={handleQuitToMap}
          onBgmPhaseChange={setBgmPhase}
        />
      )}

      {showHowToPlay && (
        <HowToPlayModal
          hat={save.equippedHat}
          hair={save.styles?.worn.hair}
          onClose={() => {
            playUiSfx('seat_pop', { volumeScale: 0.65 });
            setShowHowToPlay(false);
          }}
        />
      )}

      {preShiftLevelId && (
        <PreShiftModal
          levelId={preShiftLevelId}
          save={save}
          replacingShift={canContinue}
          selectedBoosts={selectedBoosts}
          freeBoost={freeBoost}
          onWatchForBoost={store.videoReady ? () => { void watch('boost'); } : undefined}
          videoNote={store.videoNote}
          suppressEscape={shopVenueId !== null || showStore}
          onChangeBoosts={handleChangeBoosts}
          onStartShift={handleStartShiftFromBriefing}
          onOpenShop={(venueId) => {
            playUiSfx('seat_pop', { volumeScale: 0.65 });
            setShopVenueId(venueId);
          }}
          onBack={() => {
            playUiSfx('seat_pop', { volumeScale: 0.65 });
            preShiftLaunchLatchRef.current.release();
            setSelectedBoosts([]);
            setPreShiftLevelId(null);
          }}
        />
      )}

      {shopVenueId && (
        <UpgradeShopModal
          save={save}
          initialVenueId={shopVenueId}
          onBuyUpgrade={handleBuyUpgrade}
          onSelectDecor={handleSelectDecor}
          onGetCoins={store.open ? venueId => {
            openStore();
            setShopVenueId(null);
            setShopBehindStore(venueId);
          } : undefined}
          onClose={() => {
            playUiSfx('seat_pop', { volumeScale: 0.65 });
            setShopVenueId(null);
          }}
        />
      )}

      {showHats && (
        <HatWardrobeModal
          save={save}
          hasSuspendedShift={canContinue}
          initialSlot={hatsSlot}
          prices={store.prices}
          buying={store.busy}
          storeMessage={store.message}
          onBuyProduct={store.open ? async id => {
            const item = styleItem(id);
            // Like a look bought with coins, it goes straight on.
            if (await store.buy(id) && item) commitSave(wearStyle(saveRef.current, item.slot, item.id, () => new Date().toISOString()));
          } : undefined}
          onOpenStore={store.open ? openStore : undefined}
          onChangeStyle={(id, action) => {
            if (taps.tooSoon(id)) return;
            const iso = () => new Date().toISOString();
            const item = styleItem(id)!;
            const next = action === 'buy' ? buyStyle(saveRef.current, id, iso)
              : wearStyle(saveRef.current, item.slot, action === 'wear' ? id : undefined, iso);
            if (!commitSave(next)) return;
            if (action === 'buy') taps.bought(id);
            playUiSfx(action === 'buy' ? 'cash_register' : 'seat_pop');
          }}
          onBuyHat={handleBuyHat}
          onEquipHat={handleEquipHat}
          onChangeGear={(id, action, rank) => {
            // Ranking up already asks first.
            if (action !== 'upgrade' && taps.tooSoon(id)) return;
            const next = persistence.updateWardrobe(saveRef.current, id, action, rank);
            if (!commitSave(next)) return;
            const paid = action === 'buy' || action === 'upgrade';
            if (paid) taps.bought(id);
            playUiSfx(paid ? 'cash_register' : 'seat_pop');
          }}
          onPairHat={hatId => {
            if (commitSave(persistence.pairHat(saveRef.current, hatId))) playUiSfx('seat_pop');
          }}
          onClose={() => {
            playUiSfx('seat_pop', { volumeScale: 0.65 });
            setShowHats(false);
          }}
        />
      )}

      {showStore && (
        <StoreModal save={save} store={store}
          onTryOn={slot => { setShowStore(false); setHatsSlot(slot); setShowHats(true); }}
          onClose={closeStore} />
      )}

      {showGift && (
        <DailyGiftModal save={save} videoReady={store.videoReady} videoNote={store.videoNote} onDouble={watchForCoins}
          onCollect={() => {
            if (commitSave(collectDaily(saveRef.current, localDay(), () => new Date().toISOString()))) playUiSfx('cash_register');
          }}
          onClose={() => { playUiSfx('seat_pop', { volumeScale: 0.65 }); setShowGift(false); }} />
      )}

      {showChest && (
        <ChestModal save={save} videoReady={store.videoReady} videoNote={store.videoNote}
          onWatch={day => { void watch(`chest:${day}`); }}
          onOpen={() => {
            if (!commitSave(openChest(saveRef.current, () => new Date().toISOString()), { immediate: true })) return;
            playUiSfx('door_chime', { volumeScale: 0.7 });
            return readPrize(chestStatus(saveRef.current).last);
          }}
          onSound={(cue, step) => playUiSfx(cue, { comboStep: step })}
          onWear={id => {
            if (commitSave(wearStyle(saveRef.current, styleItem(id)!.slot, id, () => new Date().toISOString()))) playUiSfx('seat_pop');
          }}
          onClose={() => { playUiSfx('seat_pop', { volumeScale: 0.65 }); setShowChest(false); }} />
      )}

      {thanks && screen !== 'gameplay' && (
        <button type="button" className="store-thanks" role="status" data-testid="store-thanks" onClick={() => setThanks(null)}>{thanks}</button>
      )}

      {homeBase && (
        <Suspense fallback={null}>
          <HomeBase onClose={() => { window.history.replaceState(null, '', window.location.pathname + window.location.search); setHomeBase(false); }} />
        </Suspense>
      )}

      {upright && !homeBase && <TurnPhone save={save} playing={screen === 'gameplay' && !activeShift?.run.finished} />}
    </>
  );
}
