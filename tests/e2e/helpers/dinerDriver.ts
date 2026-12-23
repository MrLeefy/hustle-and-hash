import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import type {
  BombableStationId,
  BoostId,
  CarryItem,
  ChainableActionType,
  CustomerArchetypeId,
  DebugPartySummary,
  DebugSnapshot,
  DebugTableSummary,
  DecorId,
  DecorSlot,
  WaitressQueuedActionType,
  HatId,
  InteractiveBound,
  InteractiveBoundKind,
  LevelProgress,
  PassSlotState,
  SaveData,
  SeatColor,
  UpgradeId,
  UserSettings,
  VenueId,
} from '../../../src/types';

// ============================================================================
// Locally Duplicated Public Contract Constants (ZERO Runtime Imports from src/)
// ============================================================================

export const WORLD_WIDTH = 1280;
export const WORLD_HEIGHT = 720;
export const HUD_SAFE_TOP_Y = 68;
export const MAX_DPR = 2.5;
export const MAX_WALKOUTS = 5;
export const MAX_WAITRESS_ACTION_QUEUE = 8;
export const MAX_PRE_SHIFT_BOOSTS = 3;
export const BASE_WAITRESS_SPEED = 240;

export const VALID_BOUND_KINDS: readonly InteractiveBoundKind[] = [
  'waiting_party',
  'table',
  'order_wheel',
  'pass_slot',
  'coffee_station',
  'podium',
  'jukebox',
  'snack_station',
  'dish_bin',
  'spill',
  'jinx_escaping',
  'paparazzi',
  'boss_attack',
  'rocket_warning',
];

export const VENUE_LEVEL_IDS: Record<VenueId, readonly string[]> = {
  hustle_hash: [
    'hustle_hash_1',
    'hustle_hash_2',
    'hustle_hash_3',
    'hustle_hash_4',
    'hustle_hash_5',
  ],
  lagoon_luau: [
    'lagoon_luau_1',
    'lagoon_luau_2',
    'lagoon_luau_3',
    'lagoon_luau_4',
    'lagoon_luau_5',
  ],
  rusty_spur: Array.from({ length: 5 }, (_, i) => 'rusty_spur_' + (i + 1)),
  frostbite: Array.from({ length: 5 }, (_, i) => 'frostbite_' + (i + 1)),
  hollywood: Array.from({ length: 5 }, (_, i) => 'hollywood_' + (i + 1)),
  moonbase_malt: [
    'moonbase_malt_1',
    'moonbase_malt_2',
    'moonbase_malt_3',
    'moonbase_malt_4',
    'moonbase_malt_5',
  ],
};

export const ALL_CAMPAIGN_LEVEL_IDS: readonly string[] = [
  ...VENUE_LEVEL_IDS.hustle_hash,
  ...VENUE_LEVEL_IDS.lagoon_luau,
  ...VENUE_LEVEL_IDS.moonbase_malt,
];

const ALL_VENUES_COMPLETED_LEVELS: Record<string, { stars: 1 | 2 | 3; score?: number }> = {
  hustle_hash_1: { stars: 3, score: 6000 },
  hustle_hash_2: { stars: 3, score: 8000 },
  hustle_hash_3: { stars: 3, score: 8600 },
  hustle_hash_4: { stars: 3, score: 9400 },
  hustle_hash_5: { stars: 3, score: 11000 },
  lagoon_luau_1: { stars: 3, score: 11200 },
  lagoon_luau_2: { stars: 3, score: 12000 },
  lagoon_luau_3: { stars: 3, score: 13000 },
  lagoon_luau_4: { stars: 3, score: 14600 },
  lagoon_luau_5: { stars: 3, score: 14600 },
};

export const ALL_VENUES_PATCH: ProfileSeedPatch = {
  coins: 0,
  totalStars: 30,
  unlockedVenues: ['hustle_hash', 'lagoon_luau', 'moonbase_malt'],
  unlockLevels: [...ALL_CAMPAIGN_LEVEL_IDS],
  completeLevels: { ...ALL_VENUES_COMPLETED_LEVELS },
};

export const RICH_SHOP_PATCH: ProfileSeedPatch = {
  coins: 1200,
  totalStars: 30,
  unlockedVenues: ['hustle_hash', 'lagoon_luau', 'moonbase_malt'],
  unlockLevels: [...ALL_CAMPAIGN_LEVEL_IDS],
  completeLevels: { ...ALL_VENUES_COMPLETED_LEVELS },
};

// ============================================================================
// Telemetry & Error Assertions
// ============================================================================

export interface SessionTelemetry {
  readonly consoleErrors: string[];
  readonly pageErrors: string[];
  readonly externalAudioRequests: string[];
  readonly failedRequests: string[];
  detach(): void;
}

const EXTERNAL_AUDIO_PATTERN = /\.(mp3|wav|ogg|m4a|flac)(\?|#|$)/i;

export function attachTelemetry(page: Page): SessionTelemetry {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalAudioRequests: string[] = [];
  const failedRequests: string[] = [];

  const onConsole = (msg: { type(): string; text(): string }) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  };
  const onPageError = (err: Error) => {
    pageErrors.push(String(err));
  };
  const onRequest = (req: { url(): string }) => {
    const url = req.url();
    if (EXTERNAL_AUDIO_PATTERN.test(url)) {
      externalAudioRequests.push(url);
    }
  };
  const onRequestFailed = (req: { url(): string; failure(): { errorText: string } | null }) => {
    const failureText = req.failure()?.errorText ?? 'unknown';
    // Ignore benign cancelled navigations during page.reload()
    if (!/ERR_ABORTED/i.test(failureText)) {
      failedRequests.push(`${req.url()} (${failureText})`);
    }
  };

  page.on('console', onConsole);
  page.on('pageerror', onPageError);
  page.on('request', onRequest);
  page.on('requestfailed', onRequestFailed);

  return {
    consoleErrors,
    pageErrors,
    externalAudioRequests,
    failedRequests,
    detach() {
      page.off('console', onConsole);
      page.off('pageerror', onPageError);
      page.off('request', onRequest);
      page.off('requestfailed', onRequestFailed);
    },
  };
}

export function assertZeroRuntimeErrors(telemetry: SessionTelemetry): void {
  expect(telemetry.consoleErrors, `Unexpected console.error messages: ${telemetry.consoleErrors.join(' | ')}`).toEqual([]);
  expect(telemetry.pageErrors, `Unexpected uncaught pageerror: ${telemetry.pageErrors.join(' | ')}`).toEqual([]);
}

export function assertZeroExternalAudioRequests(telemetry: SessionTelemetry): void {
  expect(
    telemetry.externalAudioRequests,
    `External audio files must never be fetched: ${telemetry.externalAudioRequests.join(', ')}`,
  ).toEqual([]);
}

// ============================================================================
// Key-Agnostic LocalStorage Discovery & Profile Seeding
// ============================================================================

export interface ProfileSeedPatch {
  coins?: number;
  totalStars?: number;
  unlockedVenues?: VenueId[];
  unlockLevels?: string[];
  completeLevels?: Record<string, { stars: 1 | 2 | 3; score?: number }>;
  upgradesByVenue?: Partial<Record<VenueId, Partial<Record<UpgradeId, number>>>>;
  decorByVenue?: Partial<Record<VenueId, Partial<Record<DecorSlot, DecorId>>>>;
  ownedDecor?: DecorId[];
  unlockedHats?: HatId[];
  equippedHat?: HatId;
  settings?: Partial<UserSettings>;
}

export interface DiscoveredSaveStorage {
  key: string;
  baseSave: SaveData;
}

async function scanStorageForSave(page: Page): Promise<DiscoveredSaveStorage | null> {
  return page.evaluate(() => {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      try {
        const parsed: unknown = JSON.parse(raw);
        if (
          typeof parsed === 'object' &&
          parsed !== null &&
          'schemaVersion' in parsed &&
          typeof (parsed as Record<string, unknown>).schemaVersion === 'number' &&
          'coins' in parsed &&
          typeof (parsed as Record<string, unknown>).coins === 'number' &&
          'levels' in parsed &&
          typeof (parsed as Record<string, unknown>).levels === 'object' &&
          (parsed as Record<string, unknown>).levels !== null &&
          'upgradesByVenue' in parsed &&
          typeof (parsed as Record<string, unknown>).upgradesByVenue === 'object' &&
          (parsed as Record<string, unknown>).upgradesByVenue !== null &&
          'settings' in parsed &&
          typeof (parsed as Record<string, unknown>).settings === 'object' &&
          (parsed as Record<string, unknown>).settings !== null
        ) {
          return { key, baseSave: parsed as SaveData };
        }
      } catch {
        // Jinx non-JSON or unrelated keys
      }
    }
    return null;
  });
}

/**
 * Structurally discovers the app's live localStorage key and default SaveData
 * without hardcoding any internal key name or schemaVersion literal.
 */
export async function discoverSaveStorage(page: Page): Promise<DiscoveredSaveStorage> {
  if (!page.url() || page.url() === 'about:blank') {
    await page.goto('/?seed=1');
    await expect(page.getByTestId('screen-title')).toBeVisible({ timeout: 10_000 });
  }

  let found = await scanStorageForSave(page);
  if (found) {
    return found;
  }

  // Trigger a reversible real UI mutation (toggle SFX twice) so lazy persistence flushes SaveData.
  const sfxBtn = page.getByTestId('btn-toggle-sfx');
  if ((await sfxBtn.count()) > 0 && (await sfxBtn.isVisible())) {
    await sfxBtn.click();
    await expect
      .poll(async () => (await scanStorageForSave(page)) !== null, {
        timeout: 3_000,
        intervals: [100, 200, 300],
      })
      .toBe(true);
    await sfxBtn.click();
    await page.waitForTimeout(150);
    found = await scanStorageForSave(page);
  }

  if (!found) {
    throw new Error('Could not discover SaveData entry in window.localStorage');
  }

  return found;
}

export async function readPersistedSave(page: Page): Promise<SaveData | null> {
  const entry = await scanStorageForSave(page);
  return entry ? entry.baseSave : null;
}

function inferVenueFromLevelId(levelId: string): VenueId | null {
  if (levelId.startsWith('hustle_hash')) return 'hustle_hash';
  if (levelId.startsWith('lagoon_luau')) return 'lagoon_luau';
  if (levelId.startsWith('moonbase_malt')) return 'moonbase_malt';
  if (levelId.includes('rusty_spur_')) return 'rusty_spur';
  if (levelId.includes('frostbite_')) return 'frostbite';
  if (levelId.includes('hollywood_')) return 'hollywood';
  return null;
}

export async function seedProfile(
  page: Page,
  patch: ProfileSeedPatch,
  opts?: { seed?: number },
): Promise<{ key: string; save: SaveData }> {
  await page.goto(`/?seed=${opts?.seed ?? 10001}`);
  await expect(page.getByTestId('screen-title')).toBeVisible({ timeout: 10_000 });

  const { key, baseSave } = await discoverSaveStorage(page);
  const next: SaveData = structuredClone(baseSave);

  if (typeof patch.coins === 'number') {
    next.coins = patch.coins;
  }

  const venueSet = new Set<VenueId>(next.unlockedVenues ?? ['hustle_hash']);
  for (const v of patch.unlockedVenues ?? []) {
    venueSet.add(v);
  }

  const unlockIds = new Set<string>(patch.unlockLevels ?? []);
  for (const completedId of Object.keys(patch.completeLevels ?? {})) {
    unlockIds.add(completedId);
  }

  for (const levelId of unlockIds) {
    const inferred = inferVenueFromLevelId(levelId);
    if (inferred) venueSet.add(inferred);
    const existing: LevelProgress | undefined = next.levels[levelId];
    next.levels[levelId] = {
      levelId,
      unlocked: true,
      completed: existing?.completed ?? false,
      bestStars: existing?.bestStars ?? 0,
      bestScore: existing?.bestScore ?? 0,
      timesPlayed: existing?.timesPlayed ?? 0,
    };
  }

  for (const [levelId, comp] of Object.entries(patch.completeLevels ?? {})) {
    const inferred = inferVenueFromLevelId(levelId);
    if (inferred) venueSet.add(inferred);
    const existing: LevelProgress | undefined = next.levels[levelId];
    next.levels[levelId] = {
      levelId,
      unlocked: true,
      completed: true,
      bestStars: comp.stars,
      bestScore: comp.score ?? Math.max(existing?.bestScore ?? 0, 5000),
      timesPlayed: Math.max(existing?.timesPlayed ?? 0, 1),
    };
  }

  // Enforce venue prerequisite consistency so sanitizing loadSaveData() implementations
  // never re-lock lagoon_luau or moonbase_malt on reload.
  const ensureVenueCompletedWithThreeStars = (venueId: VenueId): void => {
    for (const levelId of VENUE_LEVEL_IDS[venueId]) {
      const existing: LevelProgress | undefined = next.levels[levelId];
      next.levels[levelId] = {
        levelId,
        unlocked: true,
        completed: true,
        bestStars: Math.max(existing?.bestStars ?? 0, 3) as 0 | 1 | 2 | 3,
        bestScore: Math.max(existing?.bestScore ?? 0, 10000),
        timesPlayed: Math.max(existing?.timesPlayed ?? 0, 1),
      };
    }
  };

  const routes: VenueId[] = ['moonbase_malt', 'rusty_spur', 'frostbite', 'hollywood'];
  for (let i = routes.length - 1; i > 0; i--) {
    if (venueSet.has(routes[i])) {
      venueSet.add(routes[i - 1]);
      ensureVenueCompletedWithThreeStars(routes[i - 1]);
    }
  }
  if (venueSet.has('moonbase_malt')) {
    venueSet.add('lagoon_luau');
    venueSet.add('hustle_hash');
    ensureVenueCompletedWithThreeStars('lagoon_luau');
    ensureVenueCompletedWithThreeStars('hustle_hash');
  } else if (venueSet.has('lagoon_luau')) {
    venueSet.add('hustle_hash');
    ensureVenueCompletedWithThreeStars('hustle_hash');
  }

  // Ensure sum(levels[*].bestStars) meets patch.totalStars when requested
  const sumLevelStars = (): number =>
    Object.values(next.levels).reduce((acc, lvl) => acc + lvl.bestStars, 0);

  if (typeof patch.totalStars === 'number') {
    let deficit = patch.totalStars - sumLevelStars();
    if (deficit > 0) {
      for (const levelId of ALL_CAMPAIGN_LEVEL_IDS) {
        if (deficit <= 0) break;
        const existing: LevelProgress | undefined = next.levels[levelId];
        const currentStars = existing?.bestStars ?? 0;
        if (currentStars >= 3) continue;
        const add = Math.min(3 - currentStars, deficit);
        const newStars = (currentStars + add) as 0 | 1 | 2 | 3;
        next.levels[levelId] = {
          levelId,
          unlocked: true,
          completed: true,
          bestStars: newStars,
          bestScore: Math.max(existing?.bestScore ?? 0, 5000),
          timesPlayed: Math.max(existing?.timesPlayed ?? 0, 1),
        };
        const inferred = inferVenueFromLevelId(levelId);
        if (inferred) venueSet.add(inferred);
        deficit -= add;
      }
    }
  }

  // Always keep next.totalStars strictly equal to sum(levels[*].bestStars)
  next.totalStars = sumLevelStars();
  next.unlockedVenues = Array.from(venueSet);

  if (patch.upgradesByVenue) {
    for (const [venueKey, upgPatch] of Object.entries(patch.upgradesByVenue)) {
      const venueId = venueKey as VenueId;
      if (!upgPatch || !next.upgradesByVenue[venueId]) continue;
      next.upgradesByVenue[venueId] = {
        ...next.upgradesByVenue[venueId],
        ...upgPatch,
      };
    }
  }

  if (patch.decorByVenue) {
    for (const [venueKey, decPatch] of Object.entries(patch.decorByVenue)) {
      const venueId = venueKey as VenueId;
      if (!decPatch || !next.decorByVenue[venueId]) continue;
      next.decorByVenue[venueId] = {
        ...next.decorByVenue[venueId],
        ...decPatch,
      };
    }
  }

  if (patch.ownedDecor) {
    next.ownedDecor = Array.from(new Set([...(next.ownedDecor ?? []), ...patch.ownedDecor]));
  }

  if (patch.unlockedHats) {
    next.unlockedHats = Array.from(new Set([...(next.unlockedHats ?? ['none']), ...patch.unlockedHats]));
  }

  if (patch.equippedHat) {
    next.equippedHat = patch.equippedHat;
    if (!next.unlockedHats.includes(patch.equippedHat)) {
      next.unlockedHats = [...next.unlockedHats, patch.equippedHat];
    }
  }

  if (patch.settings) {
    next.settings = {
      ...next.settings,
      ...patch.settings,
    };
  }

  next.updatedAtIso = new Date().toISOString();

  await page.evaluate(
    ({ storageKey, serialized }) => {
      window.localStorage.setItem(storageKey, serialized);
    },
    { storageKey: key, serialized: JSON.stringify(next) },
  );

  await page.goto(`/?seed=${opts?.seed ?? 10001}`);
  await expect(page.getByTestId('screen-title')).toBeVisible({ timeout: 10_000 });
  return { key, save: next };
}

export async function seedCorruptProfile(
  page: Page,
  rawPayload: string,
  opts?: { seed?: number; knownKey?: string },
): Promise<string> {
  let key = opts?.knownKey;
  if (!key) {
    const discovered = await discoverSaveStorage(page);
    key = discovered.key;
  }

  await page.evaluate(
    ({ storageKey, payload }) => {
      window.localStorage.setItem(storageKey, payload);
    },
    { storageKey: key, payload: rawPayload },
  );

  await page.goto(`/?seed=${opts?.seed ?? 2015}`);
  await expect(page.getByTestId('screen-title')).toBeVisible({ timeout: 10_000 });
  return key;
}

// ============================================================================
// Navigation, DOM Parsing & UI Helpers
// ============================================================================

export async function openGame(
  page: Page,
  opts?: { seed?: number | string; clearStorage?: boolean; path?: string },
): Promise<void> {
  const path = opts?.path ?? (opts?.seed !== undefined ? `/?seed=${opts.seed}` : '/?seed=1001');
  if (opts?.clearStorage) {
    await page.goto('/?seed=1');
    await page.evaluate(() => window.localStorage.clear());
  }
  await page.goto(path);
  await expect(page.getByTestId('screen-title')).toBeVisible({ timeout: 10_000 });
}

export async function goToVenueMap(page: Page): Promise<void> {
  if (await page.getByTestId('screen-venue-map').isVisible().catch(() => false)) {
    return;
  }
  await page.getByTestId('btn-play-career').click();
  await expect(page.getByTestId('screen-venue-map')).toBeVisible({ timeout: 8_000 });
}

export async function selectVenue(page: Page, venueId: VenueId): Promise<void> {
  await goToVenueMap(page);
  await page.getByTestId(`venue-tab-${venueId}`).click();
}

export async function openLevelBriefing(page: Page, levelId: string): Promise<void> {
  const venue = inferVenueFromLevelId(levelId);
  if (venue) {
    await selectVenue(page, venue);
  } else {
    await goToVenueMap(page);
  }
  const number = Number(levelId.split('_').at(-1));
  await page.getByTestId('shift-range-' + (1 + Math.floor((number - 1) / 5) * 5)).click();
  await page.getByTestId(`level-card-${levelId}`).click();
  await expect(page.getByTestId('modal-pre-shift')).toBeVisible({ timeout: 8_000 });
}

export async function ensureSpeed15x(page: Page): Promise<void> {
  const snap = await getSnapshot(page);
  if (snap.speedMultiplier === 1.5) return;
  await page.getByTestId('btn-speed-toggle').click();
  await waitForSnapshot(page, (s) => s.speedMultiplier === 1.5, 5_000);
}

export async function startShift(
  page: Page,
  opts?: { boosts?: BoostId[]; speed15x?: boolean },
): Promise<void> {
  await expect(page.getByTestId('modal-pre-shift')).toBeVisible({ timeout: 8_000 });
  for (const boostId of opts?.boosts ?? []) {
    await page.getByTestId(`boost-toggle-${boostId}`).click();
  }
  await page.getByTestId('btn-start-shift').click();
  await expect(page.getByTestId('screen-gameplay')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('game-canvas')).toBeVisible({ timeout: 10_000 });
  await waitForDebugHandle(page);
  if (opts?.speed15x) {
    await ensureSpeed15x(page);
  }
}

export async function launchLevel(
  page: Page,
  levelId: string,
  opts?: { boosts?: BoostId[]; speed15x?: boolean },
): Promise<void> {
  await openLevelBriefing(page, levelId);
  await startShift(page, opts);
}

/**
 * Starts Endless Shift cleanly regardless of whether btn-endless-shift routes
 * straight to gameplay, opens Pre-Shift modal, or opens Venue Map first.
 */
export async function startEndlessFromTitle(
  page: Page,
  opts?: { venueId?: VenueId; speed15x?: boolean },
): Promise<void> {
  // Endless takes the title's second button once a shift has been played. Before that it is on the map.
  const endless = page.getByTestId('btn-endless-shift');
  await (await endless.isVisible() ? endless : page.getByTestId('btn-play-career')).click();

  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (await page.getByTestId('screen-gameplay').isVisible().catch(() => false)) {
      break;
    }
    if (await page.getByTestId('modal-pre-shift').isVisible().catch(() => false)) {
      await page.getByTestId('btn-start-shift').click();
      await expect(page.getByTestId('screen-gameplay')).toBeVisible({ timeout: 8_000 });
      break;
    }
    if (await page.getByTestId('screen-venue-map').isVisible().catch(() => false)) {
      if (opts?.venueId) {
        await page.getByTestId(`venue-tab-${opts.venueId}`).click();
      }
      await page.getByTestId('btn-start-endless').click();
      await page.waitForTimeout(150);
      continue;
    }
    await page.waitForTimeout(100);
  }

  await expect(page.getByTestId('screen-gameplay')).toBeVisible({ timeout: 10_000 });
  await waitForDebugHandle(page);
  if (opts?.speed15x) {
    await ensureSpeed15x(page);
  }
}

export async function openUpgradeShop(page: Page, venueId?: VenueId): Promise<void> {
  if (venueId) {
    await selectVenue(page, venueId);
  }
  await page.getByTestId('btn-open-shop').click();
  await expect(page.getByTestId('modal-upgrade-shop')).toBeVisible({ timeout: 8_000 });
}

export async function openHatWardrobe(page: Page): Promise<void> {
  await page.getByTestId('btn-open-hats').click();
  await expect(page.getByTestId('modal-hat-wardrobe')).toBeVisible({ timeout: 8_000 });
}

/**
 * Resiliently clicks a decor card or its nested action button (since PROJECT.md freezes
 * `decor-card-<decorId>` without a separate nested button testid).
 */
export async function clickDecorCard(
  page: Page,
  decorId: DecorId,
  opts?: { force?: boolean; timeout?: number },
): Promise<void> {
  const card = page.getByTestId(`decor-card-${decorId}`);
  await expect(card).toBeVisible({ timeout: opts?.timeout ?? 5_000 });
  const clickOpts = { force: opts?.force, timeout: opts?.timeout };
  const nestedButton = card.getByRole('button');
  if ((await nestedButton.count()) > 0 && (await nestedButton.first().isVisible())) {
    await nestedButton.first().click(clickOpts);
  } else {
    await card.click(clickOpts);
  }
}

/**
 * Buys (if locked) and equips a hat via the frozen `btn-hat-action-<hatId>` control.
 */
export async function buyAndEquipHat(page: Page, hatId: HatId): Promise<void> {
  const btn = page.getByTestId(`btn-hat-action-${hatId}`);
  await expect(btn).toBeVisible({ timeout: 5_000 });
  await btn.click();
  await page.waitForTimeout(150);
  const saveAfterFirst = await readPersistedSave(page);
  if (saveAfterFirst && saveAfterFirst.equippedHat !== hatId) {
    const enabled = await btn.isEnabled().catch(() => false);
    if (enabled) {
      await btn.click();
      await page.waitForTimeout(150);
    }
  }
}

export function parseDisplayInt(text: string | null | undefined): number {
  if (!text) {
    throw new Error(`Expected numeric display text, got empty value: ${String(text)}`);
  }
  const normalized = text.replace(/,/g, '');
  const match = normalized.match(/-?\d+/);
  if (!match) {
    throw new Error(`Could not parse integer from display text: "${text}"`);
  }
  return Number.parseInt(match[0], 10);
}

export async function readTestIdInt(page: Page, testId: string): Promise<number> {
  const text = await page.getByTestId(testId).textContent();
  return parseDisplayInt(text);
}

export interface ButtonVisualState {
  ariaPressed: string | null;
  dataMuted: string | null;
  ariaLabel: string | null;
  title: string | null;
  className: string;
  text: string;
  innerHTML: string;
}

export async function readButtonVisualState(locator: Locator): Promise<ButtonVisualState> {
  const [ariaPressed, dataMuted, ariaLabel, title, className, text, innerHTML] = await Promise.all([
    locator.getAttribute('aria-pressed'),
    locator.getAttribute('data-muted'),
    locator.getAttribute('aria-label'),
    locator.getAttribute('title'),
    locator.getAttribute('class'),
    locator.textContent(),
    locator.innerHTML(),
  ]);
  return {
    ariaPressed,
    dataMuted,
    ariaLabel,
    title,
    className: (className ?? '').trim(),
    text: (text ?? '').trim(),
    innerHTML: innerHTML.replace(/\s+/g, ' ').trim(),
  };
}

export async function findOptionalColorblindControl(page: Page): Promise<Locator | null> {
  const candidate = page
    .getByRole('button', { name: /colorblind|pattern|symbol|shape/i })
    .or(page.getByRole('checkbox', { name: /colorblind|pattern|symbol|shape/i }));
  if ((await candidate.count()) > 0 && (await candidate.first().isVisible().catch(() => false))) {
    return candidate.first();
  }
  return null;
}

// ============================================================================
// Read-Only Debug Handle Accessors & Polling
// ============================================================================

export async function waitForDebugHandle(page: Page, timeoutMs = 10_000): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            typeof window.__HUSTLE_DEBUG__?.getSnapshot === 'function' &&
            typeof window.__HUSTLE_DEBUG__?.getInteractiveBounds === 'function',
        ),
      { timeout: timeoutMs, intervals: [50, 100, 150] },
    )
    .toBe(true);
}

export async function getSnapshot(page: Page): Promise<DebugSnapshot> {
  return page.evaluate(() => {
    const dbg = window.__HUSTLE_DEBUG__;
    if (!dbg) {
      throw new Error('window.__HUSTLE_DEBUG__ is not mounted');
    }
    return dbg.getSnapshot();
  });
}

export async function getBounds(page: Page): Promise<InteractiveBound[]> {
  return page.evaluate(() => {
    const dbg = window.__HUSTLE_DEBUG__;
    if (!dbg) {
      throw new Error('window.__HUSTLE_DEBUG__ is not mounted');
    }
    return [...dbg.getInteractiveBounds()];
  });
}

function summarizeSnapshotForError(snap: DebugSnapshot | null): string {
  if (!snap) return 'snapshot=null (debug handle unmounted)';
  const tables = snap.tables
    .map((t) => `${t.id}:${t.cleanState}:${t.partyState ?? 'empty'}(h=${t.partyHearts?.toFixed(2) ?? '-'})`)
    .join(', ');
  const waiting = snap.waitingParties
    .map((p) => `${p.archetype}#${p.queueSlot}:${p.state}(h=${p.hearts.toFixed(2)},b=${p.blueHearts})`)
    .join(', ');
  return `level=${snap.levelId} status=${snap.status} t=${snap.elapsedSec.toFixed(2)}s score=${snap.score} served=${snap.partiesServed} walkouts=${snap.walkouts} combo=${snap.combo}(${snap.comboAction}) hands=${snap.waitress.hands.map((h) => h.kind).join('+') || 'none'} q=${snap.waitress.queueLength} waiting=[${waiting}] tables=[${tables}]`;
}

export async function waitForSnapshot(
  page: Page,
  predicate: (snapshot: DebugSnapshot) => boolean,
  timeoutMs = 15_000,
  pollMs = 120,
  label = 'snapshot condition',
): Promise<DebugSnapshot> {
  const deadline = Date.now() + timeoutMs;
  let lastSnap: DebugSnapshot | null = null;
  while (Date.now() < deadline) {
    try {
      lastSnap = await getSnapshot(page);
      if (predicate(lastSnap)) {
        return lastSnap;
      }
    } catch {
      // Handle transient unmount/mount during restart
    }
    await page.waitForTimeout(pollMs);
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}. Last state: ${summarizeSnapshotForError(lastSnap)}`);
}

export async function waitForBound(
  page: Page,
  predicate: (bound: InteractiveBound) => boolean,
  timeoutMs = 10_000,
  pollMs = 120,
  label = 'interactive bound',
): Promise<InteractiveBound> {
  const deadline = Date.now() + timeoutMs;
  let lastBounds: InteractiveBound[] = [];
  while (Date.now() < deadline) {
    try {
      lastBounds = await getBounds(page);
      const hit = lastBounds.find(predicate);
      if (hit) {
        return hit;
      }
    } catch {
      // Ignore transient unmount
    }
    await page.waitForTimeout(pollMs);
  }
  const summary = lastBounds.map((b) => `${b.kind}:${b.id}`).join(', ');
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}. Available bounds: [${summary}]`);
}

// ============================================================================
// Waiting-Line State Guards & Resilient Bound Matchers
// ============================================================================

export function isReadyInLine(p: DebugPartySummary): boolean {
  return p.state === 'WAITING_IN_LINE' || p.state === 'WAITING_BLUE_HEARTS';
}

export function isSeatReadyInLine(p: DebugPartySummary): boolean {
  return p.state === 'WAITING_IN_LINE' && !p.blueHearts;
}

export function findBound(
  bounds: readonly InteractiveBound[],
  kind: InteractiveBoundKind,
  id?: string,
): InteractiveBound | undefined {
  if (!id) {
    return bounds.find((b) => b.kind === kind);
  }
  return (
    bounds.find((b) => b.kind === kind && b.id === id) ??
    bounds.find(
      (b) =>
        b.kind === kind &&
        (b.meta?.tableId === id ||
          b.meta?.partyId === id ||
          b.meta?.entityId === id ||
          b.meta?.spillId === id ||
          b.meta?.paparazziId === id ||
          b.meta?.attackId === id ||
          b.meta?.rocketId === id ||
          b.meta?.id === id),
    )
  );
}

export async function waitForEntityBound(
  page: Page,
  kind: InteractiveBoundKind,
  id: string,
  timeoutMs = 8_000,
  pollMs = 100,
  label = `${kind}:${id}`,
): Promise<InteractiveBound> {
  return waitForBound(
    page,
    (b) => findBound([b], kind, id) !== undefined,
    timeoutMs,
    pollMs,
    label,
  );
}

export function findPassSlotBound(
  bounds: readonly InteractiveBound[],
  slot: Pick<PassSlotState, 'slotIndex' | 'tableId'>,
): InteractiveBound | undefined {
  const passBounds = bounds.filter((b) => b.kind === 'pass_slot');
  if (passBounds.length === 0) return undefined;

  const byMetaSlot = passBounds.find((b) => b.meta?.slotIndex === slot.slotIndex);
  if (byMetaSlot) return byMetaSlot;

  if (slot.tableId) {
    const byMetaTable = passBounds.find((b) => b.meta?.tableId === slot.tableId);
    if (byMetaTable) return byMetaTable;
  }

  const slotPattern = new RegExp(`(?:^|\\D)${slot.slotIndex}$`);
  const byId = passBounds.find((b) => b.id === String(slot.slotIndex) || slotPattern.test(b.id));
  if (byId) return byId;

  const sortedByX = [...passBounds].sort((a, b) => a.cx - b.cx);
  return sortedByX[slot.slotIndex] ?? sortedByX[0];
}

export function isActionTypeQueued(
  snap: DebugSnapshot,
  actionTypes: readonly WaitressQueuedActionType[],
  slotIndex?: number,
): boolean {
  const matches = (
    task: Readonly<{ actionType: WaitressQueuedActionType; slotIndex?: number }> | null,
  ): boolean => {
    if (!task) return false;
    if (!actionTypes.includes(task.actionType)) return false;
    if (slotIndex !== undefined && task.slotIndex !== slotIndex) return false;
    return true;
  };
  if (matches(snap.waitress.currentTask)) return true;
  return snap.waitress.queue.some((q) => matches(q));
}

export type GuaranteedFarTaskKind =
  | 'podium'
  | 'coffee_station'
  | 'snack_station'
  | 'jukebox'
  | 'dish_bin'
  | 'existing'
  | null;

export interface GuaranteedFarTaskResult {
  queuedTaskId: string | null;
  preSnap: DebugSnapshot;
  chosenKind: GuaranteedFarTaskKind;
  expectedHandKind: CarryItem['kind'] | null;
  initialHandsLen: number;
  initialExpectedKindCount: number;
  initialDishBinStacked: number;
  allowCompletionFallback: boolean;
}

function isStationDisabled(snap: DebugSnapshot, stationKey: BombableStationId): boolean {
  return (snap.hazards.disabledStations[stationKey] ?? 0) > 0;
}

interface FarTaskCandidate {
  tier: 1 | 2;
  chosenKind: 'podium' | 'coffee_station' | 'snack_station' | 'jukebox' | 'dish_bin';
  bound: InteractiveBound;
  logicalX: number;
  expectedHandKind: CarryItem['kind'] | null;
}

function collectGuaranteedFarTaskCandidates(
  snap: DebugSnapshot,
  bounds: readonly InteractiveBound[],
): FarTaskCandidate[] {
  const candidates: FarTaskCandidate[] = [];
  const hasFreeHand = snap.waitress.hands.length < snap.waitress.maxHands;

  // Priority 1: Non-disabled pickup stations when Dizzy has a free hand
  if (hasFreeHand) {
    if (snap.stations.podiumReadyMenus >= 1 && !isStationDisabled(snap, 'podium')) {
      const b = findBound(bounds, 'podium');
      if (b) {
        candidates.push({
          tier: 1,
          chosenKind: 'podium',
          bound: b,
          logicalX: 215,
          expectedHandKind: 'MENU',
        });
      }
    }
    if (snap.stations.coffeeReadyCups >= 1 && !isStationDisabled(snap, 'coffee')) {
      const b = findBound(bounds, 'coffee_station');
      if (b) {
        candidates.push({
          tier: 1,
          chosenKind: 'coffee_station',
          bound: b,
          logicalX: 920,
          expectedHandKind: 'COFFEE_CUP',
        });
      }
    }
    if (
      snap.stations.snackUnlocked &&
      snap.stations.snackReady >= 1 &&
      !isStationDisabled(snap, 'snack')
    ) {
      const b = findBound(bounds, 'snack_station');
      if (b) {
        candidates.push({
          tier: 1,
          chosenKind: 'snack_station',
          bound: b,
          logicalX: 1020,
          expectedHandKind: 'SNACK_PLATE',
        });
      }
    }
  }

  // Priority 2: Non-pickup valid tasks (jukebox when line ready, or dish_bin ONLY when hands are full)
  if (
    snap.stations.jukeboxUnlocked &&
    snap.stations.jukeboxCooldown <= 0 &&
    !isStationDisabled(snap, 'jukebox') &&
    snap.waitingParties.some((p) => isSeatReadyInLine(p))
  ) {
    const b = findBound(bounds, 'jukebox');
    if (b) {
      candidates.push({
        tier: 2,
        chosenKind: 'jukebox',
        bound: b,
        logicalX: 185,
        expectedHandKind: null,
      });
    }
  }
  if (snap.waitress.hands.length >= snap.waitress.maxHands) {
    const b = findBound(bounds, 'dish_bin');
    if (b) {
      candidates.push({
        tier: 2,
        chosenKind: 'dish_bin',
        bound: b,
        logicalX: 1145,
        expectedHandKind: null,
      });
    }
  }

  return candidates;
}

/**
 * Queues a genuinely valid, non-disabled, distant station task (never empty-handed
 * dish_bin, never disabled stations, never stale pre-existing task IDs with wrong
 * completion predicates) so instant-interrupt tests can strictly assert Dizzy's queue
 * stays intact without hollow false-passes or vacuous `currentTask === null` checks.
 */
export async function queueGuaranteedFarTask(page: Page): Promise<GuaranteedFarTaskResult> {
  let initialSnap = await getSnapshot(page);
  let bounds = await getBounds(page);
  let candidates = collectGuaranteedFarTaskCandidates(initialSnap, bounds);

  // Fallback wait if all non-disabled pickup/jukebox stations are momentarily recharging
  if (candidates.length === 0) {
    initialSnap = await waitForSnapshot(
      page,
      (s) => {
        const hasFree = s.waitress.hands.length < s.waitress.maxHands;
        const pickupReady =
          hasFree &&
          ((s.stations.podiumReadyMenus >= 1 && !isStationDisabled(s, 'podium')) ||
            (s.stations.coffeeReadyCups >= 1 && !isStationDisabled(s, 'coffee')) ||
            (s.stations.snackUnlocked &&
              s.stations.snackReady >= 1 &&
              !isStationDisabled(s, 'snack')));
        const jukeboxReady =
          s.stations.jukeboxUnlocked &&
          s.stations.jukeboxCooldown <= 0 &&
          !isStationDisabled(s, 'jukebox') &&
          s.waitingParties.some((p) => isSeatReadyInLine(p));
        const handsFull = s.waitress.hands.length >= s.waitress.maxHands;
        return pickupReady || jukeboxReady || handsFull;
      },
      4_500,
      80,
      'non-disabled far station ready for queueGuaranteedFarTask',
    ).catch(() => getSnapshot(page));
    bounds = await getBounds(page);
    candidates = collectGuaranteedFarTaskCandidates(initialSnap, bounds);
  }

  const pickBestCandidate = (
    snap: DebugSnapshot,
    pool: readonly FarTaskCandidate[],
  ): FarTaskCandidate | undefined => {
    const byFarthest = (a: FarTaskCandidate, b: FarTaskCandidate): number =>
      Math.abs(b.logicalX - snap.waitress.pos.x) - Math.abs(a.logicalX - snap.waitress.pos.x);

    const tier1 = pool.filter((c) => c.tier === 1).sort(byFarthest);
    const tier2 = pool.filter((c) => c.tier === 2).sort(byFarthest);

    if (tier1.length > 0) {
      const bestTier1 = tier1[0]!;
      // If the sole ready pickup station is right under Dizzy's feet (<120px) and a far Tier-2 station (>=300px) is ready, pick the far station
      if (
        Math.abs(bestTier1.logicalX - snap.waitress.pos.x) < 120 &&
        tier2.length > 0 &&
        Math.abs(tier2[0]!.logicalX - snap.waitress.pos.x) >= 300
      ) {
        return tier2[0];
      }
      return bestTier1;
    }
    return tier2[0];
  };

  const tryCandidate = async (
    candidate: FarTaskCandidate,
    snapBeforeClick: DebugSnapshot,
    timeoutMs: number,
  ): Promise<{ snap: DebugSnapshot; newTaskId: string | null }> => {
    const taskIdsBefore = new Set<string>(
      [snapBeforeClick.waitress.currentTask?.id, ...snapBeforeClick.waitress.queue.map((q) => q.id)].filter(
        (id): id is string => Boolean(id),
      ),
    );
    const findNewTaskId = (s: DebugSnapshot): string | null => {
      for (let i = s.waitress.queue.length - 1; i >= 0; i -= 1) {
        const id = s.waitress.queue[i]!.id;
        if (!taskIdsBefore.has(id)) return id;
      }
      if (s.waitress.currentTask && !taskIdsBefore.has(s.waitress.currentTask.id)) {
        return s.waitress.currentTask.id;
      }
      return null;
    };

    await clickBound(page, candidate.bound);
    const afterSnap = await waitForSnapshot(
      page,
      (s) => findNewTaskId(s) !== null,
      timeoutMs,
      40,
      `new guaranteed far Dizzy task (${candidate.chosenKind}) queued`,
    ).catch(() => getSnapshot(page));

    return { snap: afterSnap, newTaskId: findNewTaskId(afterSnap) };
  };

  let activeChosen = pickBestCandidate(initialSnap, candidates);
  let preSnap: DebugSnapshot = initialSnap;
  let newTaskId: string | null = null;

  if (activeChosen) {
    const firstAttempt = await tryCandidate(
      activeChosen,
      initialSnap,
      candidates.length > 1 ? 1_200 : 2_000,
    );
    preSnap = firstAttempt.snap;
    newTaskId = firstAttempt.newTaskId;

    // Single retry on an alternate valid non-disabled station if a 1-frame race rejected the first click
    if (newTaskId === null) {
      const retryBounds = await getBounds(page);
      const retryCandidates = collectGuaranteedFarTaskCandidates(preSnap, retryBounds).filter(
        (c) => c.chosenKind !== activeChosen!.chosenKind,
      );
      const retryChosen = pickBestCandidate(preSnap, retryCandidates);
      if (retryChosen) {
        activeChosen = retryChosen;
        const retryAttempt = await tryCandidate(retryChosen, preSnap, 1_200);
        preSnap = retryAttempt.snap;
        newTaskId = retryAttempt.newTaskId;
      }
    }
  } else {
    preSnap = await getSnapshot(page);
  }

  if (activeChosen && newTaskId !== null) {
    // newTaskId is actively pending in preSnap (not yet executed), so preSnap reflects the exact pre-task hand/bin counts
    const initialExpectedKindCount =
      activeChosen.expectedHandKind !== null
        ? preSnap.waitress.hands.filter((h) => h.kind === activeChosen.expectedHandKind).length
        : 0;
    return {
      queuedTaskId: newTaskId,
      preSnap,
      chosenKind: activeChosen.chosenKind,
      expectedHandKind: activeChosen.expectedHandKind,
      initialHandsLen: preSnap.waitress.hands.length,
      initialExpectedKindCount,
      initialDishBinStacked: preSnap.stations.dishBinStacked,
      allowCompletionFallback: true,
    };
  }

  // Fallback only if no new task ID appeared (e.g., queue already full at 8) AND a pre-existing queued task exists:
  // enforce strict ID-only preservation (never mismatched hand/bin completion fallback).
  if (preSnap.waitress.queue.length > 0) {
    return {
      queuedTaskId: preSnap.waitress.queue[preSnap.waitress.queue.length - 1]!.id,
      preSnap,
      chosenKind: 'existing',
      expectedHandKind: null,
      initialHandsLen: preSnap.waitress.hands.length,
      initialExpectedKindCount: 0,
      initialDishBinStacked: preSnap.stations.dishBinStacked,
      allowCompletionFallback: false,
    };
  }

  return {
    queuedTaskId: null,
    preSnap,
    chosenKind: null,
    expectedHandKind: null,
    initialHandsLen: preSnap.waitress.hands.length,
    initialExpectedKindCount: 0,
    initialDishBinStacked: preSnap.stations.dishBinStacked,
    allowCompletionFallback: false,
  };
}

export function isQueuedTaskPreserved(
  postSnap: DebugSnapshot,
  queued: GuaranteedFarTaskResult,
): boolean {
  if (!queued.queuedTaskId) return false;
  if (postSnap.waitress.currentTask?.id === queued.queuedTaskId) return true;
  if (postSnap.waitress.queue.some((q) => q.id === queued.queuedTaskId)) return true;
  if (!queued.allowCompletionFallback) return false;
  if (queued.expectedHandKind !== null) {
    return (
      postSnap.waitress.hands.filter((h) => h.kind === queued.expectedHandKind).length >
      queued.initialExpectedKindCount
    );
  }
  if (queued.chosenKind === 'dish_bin') {
    return (
      postSnap.waitress.hands.length === 0 &&
      postSnap.stations.dishBinStacked >= queued.initialDishBinStacked
    );
  }
  if (queued.chosenKind === 'jukebox') {
    return postSnap.stations.jukeboxCooldown > 0;
  }
  return false;
}

// ============================================================================
// Pointer, Drag, Double-Click & Touch Helpers
// ============================================================================

export async function waitForAnimationFrames(page: Page, count = 2): Promise<void> {
  await page.evaluate(
    (n) =>
      new Promise<void>((resolve) => {
        let seen = 0;
        const step = () => {
          seen += 1;
          if (seen >= n) {
            resolve();
          } else {
            window.requestAnimationFrame(step);
          }
        };
        window.requestAnimationFrame(step);
      }),
    count,
  );
}

async function assertPointInViewport(page: Page, x: number, y: number, label: string): Promise<void> {
  const vp = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  expect(Number.isFinite(x), `${label}: cx must be finite (got ${x})`).toBe(true);
  expect(Number.isFinite(y), `${label}: cy must be finite (got ${y})`).toBe(true);
  expect(x, `${label}: cx=${x} outside [0, ${vp.width}]`).toBeGreaterThanOrEqual(0);
  expect(x, `${label}: cx=${x} outside [0, ${vp.width}]`).toBeLessThanOrEqual(vp.width);
  expect(y, `${label}: cy=${y} outside [0, ${vp.height}]`).toBeGreaterThanOrEqual(0);
  expect(y, `${label}: cy=${y} outside [0, ${vp.height}]`).toBeLessThanOrEqual(vp.height);
}

export async function clickBound(page: Page, bound: InteractiveBound): Promise<void> {
  await assertPointInViewport(page, bound.cx, bound.cy, `${bound.kind}:${bound.id}`);
  await page.mouse.click(bound.cx, bound.cy);
  await waitForAnimationFrames(page, 1);
}

export async function tapOrClickBound(
  page: Page,
  bound: InteractiveBound,
  testInfo: TestInfo,
): Promise<void> {
  await assertPointInViewport(page, bound.cx, bound.cy, `${bound.kind}:${bound.id}`);
  if (testInfo.project.use.hasTouch === true) {
    await page.touchscreen.tap(bound.cx, bound.cy);
  } else {
    await page.mouse.click(bound.cx, bound.cy);
  }
  await waitForAnimationFrames(page, 1);
}

export async function doubleClickBound(page: Page, bound: InteractiveBound): Promise<void> {
  await assertPointInViewport(page, bound.cx, bound.cy, `dblclick ${bound.kind}:${bound.id}`);
  await page.mouse.dblclick(bound.cx, bound.cy, { delay: 50 });
  await waitForAnimationFrames(page, 2);
}

export async function dragBoundToBound(
  page: Page,
  from: InteractiveBound,
  to: Pick<InteractiveBound, 'cx' | 'cy' | 'kind' | 'id'>,
  steps = 12,
): Promise<void> {
  await assertPointInViewport(page, from.cx, from.cy, `drag-from ${from.kind}:${from.id}`);
  await assertPointInViewport(page, to.cx, to.cy, `drag-to ${to.kind}:${to.id}`);
  await page.mouse.move(from.cx, from.cy);
  await page.mouse.down();
  await page.mouse.move(to.cx, to.cy, { steps });
  await waitForAnimationFrames(page, 2);
  await page.mouse.up();
  await waitForAnimationFrames(page, 2);
}

export async function findEmptyFloorClientPoint(page: Page): Promise<{ x: number; y: number }> {
  const bounds = await getBounds(page);
  const canvasBox = await page.getByTestId('game-canvas').boundingBox();
  if (!canvasBox) {
    throw new Error('game-canvas boundingBox unavailable');
  }

  const clearances = [28, 18, 10];
  for (const pad of clearances) {
    for (let gy = 0.36; gy <= 0.84; gy += 0.06) {
      for (let gx = 0.25; gx <= 0.82; gx += 0.05) {
        const px = canvasBox.x + canvasBox.width * gx;
        const py = canvasBox.y + canvasBox.height * gy;
        const collides = bounds.some(
          (b) =>
            px >= b.x - pad &&
            px <= b.x + b.width + pad &&
            py >= b.y - pad &&
            py <= b.y + b.height + pad,
        );
        if (!collides) {
          return { x: px, y: py };
        }
      }
    }
  }

  return {
    x: canvasBox.x + canvasBox.width * 0.5,
    y: canvasBox.y + canvasBox.height * 0.64,
  };
}

export async function dragBoundToEmptyFloor(page: Page, from: InteractiveBound): Promise<void> {
  const empty = await findEmptyFloorClientPoint(page);
  await dragBoundToBound(
    page,
    from,
    { id: 'empty_floor', kind: 'table', cx: empty.x, cy: empty.y },
    12,
  );
}

// ============================================================================
// High-Level Real-Input Gameplay Helpers
// ============================================================================

export async function tapSeatParty(
  page: Page,
  partyId: string,
  tableId: string,
  testInfo?: TestInfo,
): Promise<void> {
  const partyBound = await waitForEntityBound(
    page,
    'waiting_party',
    partyId,
    8_000,
    100,
    `waiting_party:${partyId}`,
  );
  if (testInfo) {
    await tapOrClickBound(page, partyBound, testInfo);
  } else {
    await clickBound(page, partyBound);
  }

  const tableBound = await waitForEntityBound(
    page,
    'table',
    tableId,
    5_000,
    100,
    `table:${tableId}`,
  );
  if (testInfo) {
    await tapOrClickBound(page, tableBound, testInfo);
  } else {
    await clickBound(page, tableBound);
  }
}

export async function dragSeatParty(page: Page, partyId: string, tableId: string): Promise<void> {
  const partyBound = await waitForEntityBound(
    page,
    'waiting_party',
    partyId,
    8_000,
    100,
    `waiting_party:${partyId}`,
  );
  const tableBound = await waitForEntityBound(
    page,
    'table',
    tableId,
    5_000,
    100,
    `table:${tableId}`,
  );
  await dragBoundToBound(page, partyBound, tableBound, 12);
}

export async function clickStation(
  page: Page,
  kind: 'order_wheel' | 'coffee_station' | 'podium' | 'jukebox' | 'snack_station' | 'dish_bin',
): Promise<InteractiveBound> {
  const bound = await waitForBound(page, (b) => b.kind === kind, 8_000, 100, kind);
  await clickBound(page, bound);
  return bound;
}

export async function clickTable(page: Page, tableId: string): Promise<InteractiveBound> {
  const bound = await waitForEntityBound(page, 'table', tableId, 8_000, 100, `table:${tableId}`);
  await clickBound(page, bound);
  return bound;
}

export async function clickPassSlotForTable(
  page: Page,
  tableId: string,
  timeoutMs = 20_000,
): Promise<PassSlotState> {
  const snap = await waitForSnapshot(
    page,
    (s) => s.kitchen.passSlots.some((slot) => slot.tableId === tableId && slot.dishId !== null),
    timeoutMs,
    120,
    `pass slot ready for ${tableId}`,
  );
  const readySlot = snap.kitchen.passSlots.find(
    (slot) => slot.tableId === tableId && slot.dishId !== null,
  );
  if (!readySlot) {
    throw new Error(`Pass slot disappeared for ${tableId}`);
  }
  const bounds = await getBounds(page);
  const passBound = findPassSlotBound(bounds, readySlot);
  if (!passBound) {
    throw new Error(`No pass_slot bound found for slotIndex=${readySlot.slotIndex} table=${tableId}`);
  }
  await clickBound(page, passBound);
  return readySlot;
}

// ============================================================================
// Canvas, Viewport, HUD Clearance & Anti-Cheat Assertions
// ============================================================================

export async function assertZeroOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
  expect(
    metrics.scrollHeight,
    `Vertical overflow detected: scrollHeight=${metrics.scrollHeight} > innerHeight=${metrics.innerHeight}`,
  ).toBeLessThanOrEqual(metrics.innerHeight);
}

export async function assertCanvasHiDpiRatio(page: Page): Promise<void> {
  const m = await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="game-canvas"]');
    if (!canvas) throw new Error('game-canvas not found');
    const rect = canvas.getBoundingClientRect();
    return {
      width: canvas.width,
      height: canvas.height,
      cssWidth: rect.width,
      cssHeight: rect.height,
      dpr: window.devicePixelRatio || 1,
    };
  });
  expect(m.cssWidth).toBeGreaterThanOrEqual(300);
  expect(m.cssHeight).toBeGreaterThanOrEqual(160);
  const expectedScale = Math.min(m.dpr, MAX_DPR);
  expect(m.width / m.cssWidth).toBeGreaterThanOrEqual(expectedScale - 0.15);
  expect(m.height / m.cssHeight).toBeGreaterThanOrEqual(expectedScale - 0.15);
}

export async function assertCanvasNonBlank(
  page: Page,
  opts?: { requireMotion?: boolean; minDistinctColors?: number; motionWaitMs?: number },
): Promise<void> {
  const canvasLocator = page.getByTestId('game-canvas');
  await expect(canvasLocator).toBeVisible({ timeout: 8_000 });
  await assertCanvasHiDpiRatio(page);

  const sampleCanvas = async () =>
    page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="game-canvas"]');
      if (!canvas) throw new Error('game-canvas not found');
      const w = 160;
      const h = 90;
      const offscreen = document.createElement('canvas');
      offscreen.width = w;
      offscreen.height = h;
      const ctx = offscreen.getContext('2d');
      if (!ctx) throw new Error('Failed to obtain offscreen 2d context');
      ctx.drawImage(canvas, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data;

      let opaquePixels = 0;
      const colorBuckets = new Set<number>();
      const pixels: number[] = [];

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const a = data[i + 3];
        if (a > 200) opaquePixels += 1;
        colorBuckets.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
        pixels.push(r, g, b);
      }

      return {
        opaqueRatio: opaquePixels / (w * h),
        distinctColors: colorBuckets.size,
        pixels,
      };
    });

  const frameA = await sampleCanvas();
  expect(frameA.opaqueRatio, 'Canvas appears mostly transparent/blank').toBeGreaterThanOrEqual(0.9);
  expect(
    frameA.distinctColors,
    `Canvas has too few distinct colors (${frameA.distinctColors})`,
  ).toBeGreaterThanOrEqual(opts?.minDistinctColors ?? 8);

  if (opts?.requireMotion) {
    await page.waitForTimeout(opts.motionWaitMs ?? 350);
    const frameB = await sampleCanvas();
    let changedPixels = 0;
    for (let i = 0; i < frameA.pixels.length; i += 3) {
      const diff =
        Math.abs(frameA.pixels[i] - frameB.pixels[i]) +
        Math.abs(frameA.pixels[i + 1] - frameB.pixels[i + 1]) +
        Math.abs(frameA.pixels[i + 2] - frameB.pixels[i + 2]);
      if (diff > 12) {
        changedPixels += 1;
      }
    }
    expect(changedPixels, 'Canvas pixels did not animate between frames').toBeGreaterThan(0);
  }
}

/**
 * Verifies Shift 14 monochrome rendering via either CSS grayscale filter on the canvas
 * OR interior sampled canvas pixels having grayscale channels (|R-G| <= 12 && |G-B| <= 12).
 */
export async function assertCanvasMonochrome(page: Page): Promise<void> {
  const result = await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="game-canvas"]');
    if (!canvas) throw new Error('game-canvas not found');
    const cssFilter = window.getComputedStyle(canvas).filter || '';
    const hasCssGrayscale =
      /grayscale\(\s*(?:0?\.[5-9]\d*|1(?:\.0+)?|[5-9]\d(?:\.\d+)?%|100(?:\.0+)?%)\s*\)/i.test(
        cssFilter,
      );

    const w = 160;
    const h = 90;
    const offscreen = document.createElement('canvas');
    offscreen.width = w;
    offscreen.height = h;
    const ctx = offscreen.getContext('2d');
    if (!ctx) throw new Error('Failed to obtain offscreen 2d context');
    ctx.drawImage(canvas, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;

    let sampled = 0;
    let gray = 0;
    // Sample interior dining area (avoiding outer letterbox edges & top HUD band)
    for (let y = 16; y < h - 8; y += 1) {
      for (let x = 20; x < w - 20; x += 1) {
        const idx = (y * w + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const a = data[idx + 3];
        if (a < 200) continue;
        sampled += 1;
        if (Math.abs(r - g) <= 12 && Math.abs(g - b) <= 12 && Math.abs(r - b) <= 12) {
          gray += 1;
        }
      }
    }
    const grayscaleRatio = sampled > 0 ? gray / sampled : 0;
    return { cssFilter, hasCssGrayscale, grayscaleRatio, sampled };
  });

  expect(result.sampled).toBeGreaterThan(100);
  expect(
    result.hasCssGrayscale || result.grayscaleRatio >= 0.9,
    `Expected monochrome rendering on Shift 14 (cssFilter="${result.cssFilter}", grayscaleRatio=${result.grayscaleRatio.toFixed(3)})`,
  ).toBe(true);
}

/**
 * Verifies every interactive bound sits strictly below the top HUD bar (and scaled virtual HUD_SAFE_TOP_Y)
 * and within viewport dimensions across both desktop (1280x720) and mobile-landscape (844x390).
 */
export async function assertBoundsClearTopHud(page: Page): Promise<void> {
  const bounds = await getBounds(page);
  expect(bounds.length).toBeGreaterThan(0);

  const layout = await page.evaluate(() => {
    const hudIds = [
      'hud-score',
      'hud-star-bar',
      'hud-goal',
      'hud-clock',
      'hud-walkouts',
      'btn-speed-toggle',
      'btn-pause',
    ];
    let hudBottom = 0;
    for (const id of hudIds) {
      const el = document.querySelector(`[data-testid="${id}"]`);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        hudBottom = Math.max(hudBottom, r.bottom);
      }
    }
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="game-canvas"]');
    const rect = canvas?.getBoundingClientRect();
    const fittedHeight = rect ? Math.min(rect.height, rect.width * (720 / 1280)) : window.innerHeight;
    const offsetY = rect ? (rect.height - fittedHeight) / 2 : 0;
    const scaledSafeTop = (rect ? rect.top : 0) + offsetY + (68 / 720) * fittedHeight;

    return {
      hudBottom,
      scaledSafeTop,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
    };
  });

  const minTopY = Math.min(layout.hudBottom, layout.scaledSafeTop) - 4;
  for (const bound of bounds) {
    expect(bound.y, `Bound ${bound.kind}:${bound.id} has negative y=${bound.y}`).toBeGreaterThanOrEqual(0);
    expect(
      bound.y,
      `Bound ${bound.kind}:${bound.id} (y=${bound.y}) overlaps top HUD safe area (minTopY=${minTopY.toFixed(1)}, hudBottom=${layout.hudBottom.toFixed(1)})`,
    ).toBeGreaterThanOrEqual(minTopY);
    expect(bound.cx).toBeGreaterThanOrEqual(0);
    expect(bound.cx).toBeLessThanOrEqual(layout.innerWidth);
    expect(bound.cy).toBeGreaterThanOrEqual(layout.hudBottom - 4);
    expect(bound.cy).toBeLessThanOrEqual(layout.innerHeight);
  }
}

export async function assertDebugHandleReadOnly(page: Page): Promise<void> {
  const inspection = await page.evaluate(() => {
    const dbg = window.__HUSTLE_DEBUG__ as unknown as Record<string, unknown> | undefined;
    if (!dbg) {
      throw new Error('window.__HUSTLE_DEBUG__ is missing');
    }
    const ownKeys = Object.keys(dbg).sort();
    const proto = Object.getPrototypeOf(dbg);
    const protoKeys =
      proto && proto !== Object.prototype
        ? Object.getOwnPropertyNames(proto).filter((k) => k !== 'constructor')
        : [];
    const snap1 = window.__HUSTLE_DEBUG__!.getSnapshot();
    const isTopFrozen = Object.isFrozen(snap1);
    const isWaitressFrozen = Object.isFrozen(snap1.waitress);
    const beforeScore = snap1.score;
    let mutationThrew = false;
    try {
      (snap1 as unknown as { score: number }).score = 999999;
    } catch {
      mutationThrew = true;
    }
    const snap2 = window.__HUSTLE_DEBUG__!.getSnapshot();
    return {
      ownKeys,
      protoKeys,
      isTopFrozen,
      isWaitressFrozen,
      mutationThrew,
      beforeScore,
      afterScore: snap2.score,
    };
  });

  expect(inspection.ownKeys).toEqual(['getInteractiveBounds', 'getSnapshot']);
  expect(inspection.protoKeys).toEqual([]);
  expect(inspection.isTopFrozen).toBe(true);
  expect(inspection.isWaitressFrozen).toBe(true);
  expect(inspection.afterScore).toBe(inspection.beforeScore);
}

// ============================================================================
// Honest Reactive Player-Bot (100% Real Canvas Clicks + Read-Only Snapshot)
// ============================================================================

export interface PlayStepOptions {
  allowSeating?: boolean;
  maxSeatedTotal?: number;
  maxTargetServed?: number;
  preferColorMatch?: boolean;
  enableSoothe?: boolean;
  enableInterrupts?: boolean;
  enableSpills?: boolean;
  enableSnacks?: boolean;
  enableChecks?: boolean;
  enableBussing?: boolean;
  enablePassPickup?: boolean;
  enableOrders?: boolean;
  enableCoffee?: boolean;
  enableMopsyCure?: boolean;
  maxQueuedWaitressTasks?: number;
  jinxTableIds?: readonly string[];
  jinxPartyArchetypes?: readonly CustomerArchetypeId[];
}

export interface ObservedServiceMilestones {
  sawReadingOrOrdering: boolean;
  sawChefCooking: boolean;
  sawPlateOnPass: boolean;
  sawWaitressCarryingCookedDish: boolean;
  sawDirectTableDelivery: boolean;
  sawDirtyTableCleared: boolean;
  sawSkipCaught: boolean;
  sawSpillCleaned: boolean;
}

export interface PlayUntilResult {
  snapshot: DebugSnapshot;
  actionsIssued: number;
  observed: ObservedServiceMilestones;
}

interface BotMemory {
  inFlightUntil: Map<string, number>;
  seatedPartyIds: Set<string>;
  prevTableStates: Map<string, { cleanState: 'clean' | 'dirty'; partyState: string | null }>;
  prevEscapingCount: number;
  prevSpillCount: number;
  observed: ObservedServiceMilestones;
}

function createBotMemory(): BotMemory {
  return {
    inFlightUntil: new Map<string, number>(),
    seatedPartyIds: new Set<string>(),
    prevTableStates: new Map(),
    prevEscapingCount: 0,
    prevSpillCount: 0,
    observed: {
      sawReadingOrOrdering: false,
      sawChefCooking: false,
      sawPlateOnPass: false,
      sawWaitressCarryingCookedDish: false,
      sawDirectTableDelivery: false,
      sawDirtyTableCleared: false,
      sawSkipCaught: false,
      sawSpillCleaned: false,
    },
  };
}

function recordMilestones(snap: DebugSnapshot, mem: BotMemory): void {
  for (const t of snap.tables) {
    const prev = mem.prevTableStates.get(t.id);
    if (t.partyState === 'READING_MENU' || t.partyState === 'READY_TO_ORDER') {
      mem.observed.sawReadingOrOrdering = true;
    }
    if (prev?.partyState === 'WAITING_FOR_FOOD' && t.partyState === 'EATING') {
      mem.observed.sawDirectTableDelivery = true;
    }
    if (prev?.cleanState === 'dirty' && t.cleanState === 'clean') {
      mem.observed.sawDirtyTableCleared = true;
    }
    if (t.occupiedByPartyId) {
      mem.seatedPartyIds.add(t.occupiedByPartyId);
    }
    mem.prevTableStates.set(t.id, { cleanState: t.cleanState, partyState: t.partyState });
  }

  if (snap.kitchen.stoveSlots.some((s) => s.status === 'cooking' || s.status === 'holding_ready')) {
    mem.observed.sawChefCooking = true;
  }
  if (snap.kitchen.passSlots.some((s) => s.dishId !== null)) {
    mem.observed.sawPlateOnPass = true;
  }
  if (snap.waitress.hands.some((h) => h.kind === 'COOKED_DISH')) {
    mem.observed.sawWaitressCarryingCookedDish = true;
  }
  if (mem.prevEscapingCount > 0 && snap.escapingParties.length < mem.prevEscapingCount) {
    mem.observed.sawSkipCaught = true;
  }
  if (mem.prevSpillCount > 0 && snap.hazards.spillCount < mem.prevSpillCount) {
    mem.observed.sawSpillCleaned = true;
  }

  mem.prevEscapingCount = snap.escapingParties.length;
  mem.prevSpillCount = snap.hazards.spillCount;
}

function isTargetBusy(snap: DebugSnapshot, mem: BotMemory, targetKey: string, targetId?: string): boolean {
  const now = Date.now();
  const expiry = mem.inFlightUntil.get(targetKey);
  if (expiry && expiry > now) return true;
  if (targetId) {
    if (snap.waitress.currentTask?.targetId === targetId) return true;
    if (snap.waitress.queue.some((q) => q.targetId === targetId)) return true;
  }
  return false;
}

function markInFlight(mem: BotMemory, targetKey: string, durationMs = 650): void {
  mem.inFlightUntil.set(targetKey, Date.now() + durationMs);
}

function scoreTableForParty(
  party: DebugPartySummary,
  table: DebugTableSummary,
  preferColorMatch: boolean,
): number {
  let score = 0;

  // Color match preference
  if (preferColorMatch) {
    const matchedSeats = party.seatColors.reduce((acc, c: SeatColor, idx) => {
      const seatColor = table.tableColors[idx] ?? table.tableColors[0];
      return acc + (seatColor === c ? 1 : 0);
    }, 0);
    if (matchedSeats > 0) {
      score += 100 + matchedSeats * 25 + table.colorStreak * 15;
    } else if (table.tableColors.every((c) => c === null)) {
      score += 15;
    }
  }

  // Archetype size preferences (Otto dislikes 2-top; Nook dislikes 6-top)
  if (party.archetype === 'otto') {
    score += table.capacity >= 4 ? 80 : -140;
  } else if (party.archetype === 'nook') {
    score += table.capacity <= 4 ? 80 : -140;
  }

  // Preserve larger booths for larger groups
  if (table.capacity === party.size) {
    score += 30;
  } else {
    score -= (table.capacity - party.size) * 8;
  }

  return score;
}

function findMatchingHandItem(hands: readonly CarryItem[], kind: CarryItem['kind']): CarryItem | undefined {
  return hands.find((h) => h.kind === kind);
}

const STATION_IN_FLIGHT_MS = 1_500;

const SOOTHABLE_WAITING_STATES = new Set<string>([
  'READING_MENU',
  'READY_TO_ORDER',
  'WAITING_FOR_FOOD',
  'READY_FOR_CHECK',
]);

export async function playRealShiftStep(
  page: Page,
  opts: PlayStepOptions = {},
  internalMem?: BotMemory,
): Promise<boolean> {
  const mem = internalMem ?? createBotMemory();
  const snap = await getSnapshot(page);
  recordMilestones(snap, mem);

  if (snap.status !== 'active' && snap.status !== 'last_call') {
    return false;
  }

  const bounds = await getBounds(page);
  const jinxTables = new Set(opts.jinxTableIds ?? []);
  const jinxArchetypes = new Set(opts.jinxPartyArchetypes ?? []);

  // 1. Instant non-disruptive interrupts (Jinx, Boss Attacks, Paparazzi) & Rocket Warnings
  if (opts.enableInterrupts !== false) {
    for (const escaping of snap.escapingParties) {
      const b = findBound(bounds, 'jinx_escaping', escaping.id);
      if (b && !isTargetBusy(snap, mem, `jinx:${escaping.id}`)) {
        await clickBound(page, b);
        markInFlight(mem, `jinx:${escaping.id}`, 300);
        return true;
      }
    }

    for (const attack of snap.hazards.bossAttacks) {
      const b = findBound(bounds, 'boss_attack', attack.id);
      if (b && !isTargetBusy(snap, mem, `boss:${attack.id}`)) {
        await clickBound(page, b);
        markInFlight(mem, `boss:${attack.id}`, 250);
        return true;
      }
    }

    for (const pap of snap.hazards.paparazzi) {
      const b = findBound(bounds, 'paparazzi', pap.id);
      if (b && !isTargetBusy(snap, mem, `pap:${pap.id}`)) {
        await clickBound(page, b);
        markInFlight(mem, `pap:${pap.id}`, 180);
        return true;
      }
    }

    for (const rocket of snap.hazards.rocketWarnings) {
      if (rocket.shieldedBy !== 'none') continue;
      const b = findBound(bounds, 'rocket_warning', rocket.id);
      if (
        b &&
        !isTargetBusy(snap, mem, `rocket:${rocket.id}`, rocket.id) &&
        !isTargetBusy(snap, mem, `rocket:${rocket.tableId}`, rocket.tableId)
      ) {
        await clickBound(page, b);
        markInFlight(mem, `rocket:${rocket.id}`, 1_200);
        markInFlight(mem, `rocket:${rocket.tableId}`, 1_200);
        return true;
      }
    }
  }

  // 2. Seat waiting parties (hand-free & queue-free — deferred while Dizzy holds a MENU!)
  const maxSeated = opts.maxSeatedTotal ?? Number.POSITIVE_INFINITY;
  const currentlySeatedCount = snap.tables.filter((t) => t.occupiedByPartyId !== null).length;
  const underTargetServed =
    opts.maxTargetServed === undefined ||
    snap.partiesServed + currentlySeatedCount < opts.maxTargetServed;
  const holdingMenu = snap.waitress.hands.some((h) => h.kind === 'MENU');

  if (
    opts.allowSeating !== false &&
    !holdingMenu &&
    underTargetServed &&
    mem.seatedPartyIds.size < maxSeated
  ) {
    const seatableParties = snap.waitingParties
      .filter(
        (p) =>
          isSeatReadyInLine(p) &&
          !jinxArchetypes.has(p.archetype) &&
          !isTargetBusy(snap, mem, `seat:${p.id}`),
      )
      .sort((a, b) => a.hearts - b.hearts);

    const openTables = snap.tables.filter(
      (t) =>
        t.cleanState === 'clean' &&
        t.occupiedByPartyId === null &&
        t.wreckedTimer <= 0 &&
        !jinxTables.has(t.id),
    );

    for (const party of seatableParties) {
      const fittingTables = openTables.filter((t) => t.capacity >= party.size);
      if (fittingTables.length === 0) continue;

      fittingTables.sort(
        (a, b) =>
          scoreTableForParty(party, b, opts.preferColorMatch !== false) -
          scoreTableForParty(party, a, opts.preferColorMatch !== false),
      );
      const bestTable = fittingTables[0];
      const partyBound = findBound(bounds, 'waiting_party', party.id);
      const tableBound = findBound(bounds, 'table', bestTable.id);
      if (partyBound && tableBound) {
        if (snap.selectedPartyId !== party.id) {
          await clickBound(page, partyBound);
        }
        await clickBound(page, tableBound);
        markInFlight(mem, `seat:${party.id}`, 1_000);
        return true;
      }
    }
  }

  // Respect Dizzy queue cap to avoid action spam
  const maxQueued = opts.maxQueuedWaitressTasks ?? 3;
  const activeTaskCount = snap.waitress.queueLength + (snap.waitress.currentTask ? 1 : 0);
  if (activeTaskCount >= maxQueued) {
    return false;
  }

  const hands = snap.waitress.hands;
  const freeHands = snap.waitress.maxHands - hands.length;

  // 3. Deliver / offload items already in Dizzy's hands (prevents hands-full deadlock)
  const heldDish = findMatchingHandItem(hands, 'COOKED_DISH');
  if (heldDish && heldDish.kind === 'COOKED_DISH') {
    const destTable = snap.tables.find(
      (t) => t.id === heldDish.tableId && t.partyState === 'WAITING_FOR_FOOD',
    );
    if (destTable) {
      const tb = findBound(bounds, 'table', destTable.id);
      if (tb && !isTargetBusy(snap, mem, `deliver:${destTable.id}`, destTable.id)) {
        await clickBound(page, tb);
        markInFlight(mem, `deliver:${destTable.id}`, 1_000);
        return true;
      }
    } else {
      const bin = findBound(bounds, 'dish_bin');
      if (
        bin &&
        !isTargetBusy(snap, mem, 'dish_bin') &&
        !isActionTypeQueued(snap, ['DROP_DISH_BIN'])
      ) {
        await clickBound(page, bin);
        markInFlight(mem, 'dish_bin', STATION_IN_FLIGHT_MS);
        return true;
      }
    }
  }

  const heldCoffee = findMatchingHandItem(hands, 'COFFEE_CUP');
  if (heldCoffee) {
    const fizzTable = snap.tables.find(
      (t) =>
        t.partyArchetype === 'fizz' &&
        t.partyState === 'READY_TO_ORDER' &&
        !jinxTables.has(t.id),
    );
    const lowHeartTable = [...snap.tables]
      .filter(
        (t) =>
          t.occupiedByPartyId !== null &&
          t.partyState !== null &&
          SOOTHABLE_WAITING_STATES.has(t.partyState) &&
          (t.partyHearts ?? 3) < 2.5 &&
          !jinxTables.has(t.id),
      )
      .sort((a, b) => (a.partyHearts ?? 3) - (b.partyHearts ?? 3))[0];
    const targetTable = fizzTable ?? lowHeartTable;
    if (targetTable) {
      const tb = findBound(bounds, 'table', targetTable.id);
      if (tb && !isTargetBusy(snap, mem, `coffee:${targetTable.id}`, targetTable.id)) {
        await clickBound(page, tb);
        markInFlight(mem, `coffee:${targetTable.id}`, 1_000);
        return true;
      }
    } else {
      const bin = findBound(bounds, 'dish_bin');
      if (
        bin &&
        !isTargetBusy(snap, mem, 'dish_bin') &&
        !isActionTypeQueued(snap, ['DROP_DISH_BIN'])
      ) {
        await clickBound(page, bin);
        markInFlight(mem, 'dish_bin', STATION_IN_FLIGHT_MS);
        return true;
      }
    }
  }

  const heldSnack = findMatchingHandItem(hands, 'SNACK_PLATE');
  if (heldSnack) {
    const snackTable = snap.tables.find(
      (t) => t.snackRequestedDishId !== null && !jinxTables.has(t.id),
    );
    if (snackTable) {
      const tb = findBound(bounds, 'table', snackTable.id);
      if (tb && !isTargetBusy(snap, mem, `snack:${snackTable.id}`, snackTable.id)) {
        await clickBound(page, tb);
        markInFlight(mem, `snack:${snackTable.id}`, 1_000);
        return true;
      }
    } else {
      const bin = findBound(bounds, 'dish_bin');
      if (
        bin &&
        !isTargetBusy(snap, mem, 'dish_bin') &&
        !isActionTypeQueued(snap, ['DROP_DISH_BIN'])
      ) {
        await clickBound(page, bin);
        markInFlight(mem, 'dish_bin', STATION_IN_FLIGHT_MS);
        return true;
      }
    }
  }

  const heldMenu = findMatchingHandItem(hands, 'MENU');
  if (heldMenu) {
    const mopsy = snap.waitingParties.find((p) => isReadyInLine(p) && p.blueHearts);
    const lowWaiting = [...snap.waitingParties]
      .filter((p) => isSeatReadyInLine(p) && p.archetype !== 'fizz' && p.hearts < 2.6)
      .sort((a, b) => a.hearts - b.hearts)[0];
    const targetParty = mopsy ?? lowWaiting;
    if (targetParty) {
      const pb = findBound(bounds, 'waiting_party', targetParty.id);
      if (pb && !isTargetBusy(snap, mem, `menu:${targetParty.id}`, targetParty.id)) {
        await clickBound(page, pb);
        markInFlight(mem, `menu:${targetParty.id}`, 1_000);
        return true;
      }
    } else {
      const bin = findBound(bounds, 'dish_bin');
      if (
        bin &&
        !isTargetBusy(snap, mem, 'dish_bin') &&
        !isActionTypeQueued(snap, ['DROP_DISH_BIN'])
      ) {
        await clickBound(page, bin);
        markInFlight(mem, 'dish_bin', STATION_IN_FLIGHT_MS);
        return true;
      }
    }
  }

  const heldTicket = findMatchingHandItem(hands, 'ORDER_TICKET');
  if (heldTicket) {
    const ticketDropPlanned = isActionTypeQueued(snap, ['DROP_ORDER_WHEEL', 'PICK_UP_COOKED_DISH']);
    const anotherReadyOrder =
      opts.enableOrders !== false &&
      freeHands > 0 &&
      snap.tables.some(
        (t) =>
          t.partyState === 'READY_TO_ORDER' &&
          t.partyArchetype !== 'fizz' &&
          !jinxTables.has(t.id) &&
          !isTargetBusy(snap, mem, `order:${t.id}`, t.id),
      );
    if (!anotherReadyOrder && !ticketDropPlanned) {
      const readyPassSlot =
        opts.enablePassPickup !== false && freeHands > 0
          ? snap.kitchen.passSlots.find(
              (s) => s.dishId !== null && s.tableId !== null && !jinxTables.has(s.tableId),
            )
          : undefined;
      if (readyPassSlot) {
        const passKey = `pass:${readyPassSlot.slotIndex}`;
        if (
          !isTargetBusy(snap, mem, passKey) &&
          !isActionTypeQueued(snap, ['PICK_UP_COOKED_DISH'], readyPassSlot.slotIndex)
        ) {
          const pb = findPassSlotBound(bounds, readyPassSlot);
          if (pb) {
            await clickBound(page, pb);
            markInFlight(mem, passKey, STATION_IN_FLIGHT_MS);
            return true;
          }
        }
      } else {
        const wheel = findBound(bounds, 'order_wheel');
        if (
          wheel &&
          !isTargetBusy(snap, mem, 'order_wheel') &&
          !isActionTypeQueued(snap, ['DROP_ORDER_WHEEL'])
        ) {
          await clickBound(page, wheel);
          markInFlight(mem, 'order_wheel', STATION_IN_FLIGHT_MS);
          return true;
        }
      }
    }
  }

  const heldDirty = findMatchingHandItem(hands, 'DIRTY_DISHES');
  if (heldDirty) {
    const anotherDirty =
      opts.enableBussing !== false &&
      freeHands > 0 &&
      snap.tables.some(
        (t) =>
          t.cleanState === 'dirty' &&
          t.occupiedByPartyId === null &&
          !jinxTables.has(t.id) &&
          !isTargetBusy(snap, mem, `bus:${t.id}`, t.id),
      );
    if (!anotherDirty) {
      const bin = findBound(bounds, 'dish_bin');
      if (
        bin &&
        !isTargetBusy(snap, mem, 'dish_bin') &&
        !isActionTypeQueued(snap, ['DROP_DISH_BIN'])
      ) {
        await clickBound(page, bin);
        markInFlight(mem, 'dish_bin', STATION_IN_FLIGHT_MS);
        return true;
      }
    }
  }

  // 4. Core Table-Side Service Priorities
  // 4a. Collect Checks (hand-free!)
  if (opts.enableChecks !== false) {
    const checkTables = snap.tables
      .filter(
        (t) =>
          t.partyState === 'READY_FOR_CHECK' &&
          !jinxTables.has(t.id) &&
          !isTargetBusy(snap, mem, `check:${t.id}`, t.id),
      )
      .sort((a, b) => (a.partyHearts ?? 3) - (b.partyHearts ?? 3));

    for (const table of checkTables) {
      const tb = findBound(bounds, 'table', table.id);
      if (tb) {
        await clickBound(page, tb);
        markInFlight(mem, `check:${table.id}`, 1_000);
        return true;
      }
    }
  }

  // 4b. Pick up Ready Dishes from Kitchen Pass
  if (opts.enablePassPickup !== false && freeHands > 0) {
    const readySlots = snap.kitchen.passSlots.filter(
      (s) =>
        s.dishId !== null &&
        s.tableId !== null &&
        !jinxTables.has(s.tableId) &&
        !isTargetBusy(snap, mem, `pass:${s.slotIndex}`) &&
        !isActionTypeQueued(snap, ['PICK_UP_COOKED_DISH'], s.slotIndex),
    );
    for (const slot of readySlots) {
      const pb = findPassSlotBound(bounds, slot);
      if (pb) {
        await clickBound(page, pb);
        markInFlight(mem, `pass:${slot.slotIndex}`, STATION_IN_FLIGHT_MS);
        return true;
      }
    }
  }

  // 4c. Pour Coffee for Fizz Malone
  if (opts.enableCoffee !== false && freeHands > 0 && snap.stations.coffeeReadyCups > 0) {
    const fizzReady = snap.tables.some(
      (t) =>
        t.partyArchetype === 'fizz' &&
        t.partyState === 'READY_TO_ORDER' &&
        !jinxTables.has(t.id),
    );
    if (
      fizzReady &&
      !isTargetBusy(snap, mem, 'coffee_station') &&
      !isActionTypeQueued(snap, ['PICK_UP_COFFEE'])
    ) {
      const cb = findBound(bounds, 'coffee_station');
      if (cb) {
        await clickBound(page, cb);
        markInFlight(mem, 'coffee_station', STATION_IN_FLIGHT_MS);
        return true;
      }
    }
  }

  // 4d. Take Orders from Seated Tables
  if (opts.enableOrders !== false && freeHands > 0) {
    const orderingTables = snap.tables
      .filter(
        (t) =>
          t.partyState === 'READY_TO_ORDER' &&
          t.partyArchetype !== 'fizz' &&
          !jinxTables.has(t.id) &&
          !isTargetBusy(snap, mem, `order:${t.id}`, t.id),
      )
      .sort((a, b) => (a.partyHearts ?? 3) - (b.partyHearts ?? 3));

    for (const table of orderingTables) {
      const tb = findBound(bounds, 'table', table.id);
      if (tb) {
        await clickBound(page, tb);
        markInFlight(mem, `order:${table.id}`, 1_000);
        return true;
      }
    }
  }

  // 4e. Pick up Snacks for Venue 2+ requests
  if (
    opts.enableSnacks !== false &&
    freeHands > 0 &&
    snap.stations.snackUnlocked &&
    snap.stations.snackReady > 0
  ) {
    const needsSnack = snap.tables.some(
      (t) => t.snackRequestedDishId !== null && !jinxTables.has(t.id),
    );
    if (
      needsSnack &&
      !isTargetBusy(snap, mem, 'snack_station') &&
      !isActionTypeQueued(snap, ['PICK_UP_SNACK'])
    ) {
      const sb = findBound(bounds, 'snack_station');
      if (sb) {
        await clickBound(page, sb);
        markInFlight(mem, 'snack_station', STATION_IN_FLIGHT_MS);
        return true;
      }
    }
  }

  // 4f. Pick up Menu for waiting Mopsy (blue hearts)
  if (opts.enableMopsyCure !== false && freeHands > 0 && snap.stations.podiumReadyMenus > 0) {
    const waitingMopsy = snap.waitingParties.some(
      (p) => isReadyInLine(p) && p.blueHearts && !jinxArchetypes.has(p.archetype),
    );
    if (
      waitingMopsy &&
      !isTargetBusy(snap, mem, 'podium') &&
      !isActionTypeQueued(snap, ['PICK_UP_MENU'])
    ) {
      const pb = findBound(bounds, 'podium');
      if (pb) {
        await clickBound(page, pb);
        markInFlight(mem, 'podium', STATION_IN_FLIGHT_MS);
        return true;
      }
    }
  }

  // 4g. Bus Dirty Dishes
  if (opts.enableBussing !== false && freeHands > 0) {
    const dirtyTables = snap.tables.filter(
      (t) =>
        t.cleanState === 'dirty' &&
        t.occupiedByPartyId === null &&
        !jinxTables.has(t.id) &&
        !isTargetBusy(snap, mem, `bus:${t.id}`, t.id),
    );
    for (const table of dirtyTables) {
      const tb = findBound(bounds, 'table', table.id);
      if (tb) {
        await clickBound(page, tb);
        markInFlight(mem, `bus:${table.id}`, 1_000);
        return true;
      }
    }
  }

  // 4h. Clean Spills
  if (opts.enableSpills !== false) {
    const spill = snap.hazards.spills.find(
      (s) => !s.claimedByHelper && !isTargetBusy(snap, mem, `spill:${s.id}`, s.id),
    );
    if (spill) {
      const sb = findBound(bounds, 'spill', spill.id);
      if (sb) {
        await clickBound(page, sb);
        markInFlight(mem, `spill:${spill.id}`, STATION_IN_FLIGHT_MS);
        return true;
      }
    }
  }

  // 4i. Emergency Soothe (Jukebox line-only when no Marlowe, or Coffee for seated waiting states)
  if (opts.enableSoothe !== false) {
    const hasKingstonInLine = snap.waitingParties.some((p) => p.archetype === 'marlowe');
    const urgentWaiting = snap.waitingParties.some(
      (p) => isSeatReadyInLine(p) && p.hearts < 1.25,
    );
    if (
      urgentWaiting &&
      !hasKingstonInLine &&
      snap.stations.jukeboxUnlocked &&
      snap.stations.jukeboxCooldown <= 0 &&
      !isTargetBusy(snap, mem, 'jukebox') &&
      !isActionTypeQueued(snap, ['ACTIVATE_JUKEBOX'])
    ) {
      const jb = findBound(bounds, 'jukebox');
      if (jb) {
        await clickBound(page, jb);
        markInFlight(mem, 'jukebox', STATION_IN_FLIGHT_MS);
        return true;
      }
    }

    const urgentSeated = snap.tables.some(
      (t) =>
        t.occupiedByPartyId !== null &&
        t.partyState !== null &&
        SOOTHABLE_WAITING_STATES.has(t.partyState) &&
        (t.partyHearts ?? 3) < 1.1 &&
        !jinxTables.has(t.id),
    );
    if (
      urgentSeated &&
      freeHands > 0 &&
      snap.stations.coffeeReadyCups > 0 &&
      !isTargetBusy(snap, mem, 'coffee_station') &&
      !isActionTypeQueued(snap, ['PICK_UP_COFFEE'])
    ) {
      const cb = findBound(bounds, 'coffee_station');
      if (cb) {
        await clickBound(page, cb);
        markInFlight(mem, 'coffee_station', STATION_IN_FLIGHT_MS);
        return true;
      }
    }
  }

  return false;
}

export async function playShiftUntil(
  page: Page,
  stopPredicate: (snapshot: DebugSnapshot) => boolean,
  maxMs: number,
  opts: PlayStepOptions = {},
): Promise<PlayUntilResult> {
  const mem = createBotMemory();
  const deadline = Date.now() + maxMs;
  let actionsIssued = 0;
  let lastSnap = await getSnapshot(page);
  recordMilestones(lastSnap, mem);

  while (Date.now() < deadline) {
    if (stopPredicate(lastSnap)) {
      return {
        snapshot: lastSnap,
        actionsIssued,
        observed: { ...mem.observed },
      };
    }

    const acted = await playRealShiftStep(page, opts, mem);
    if (acted) {
      actionsIssued += 1;
    }
    await page.waitForTimeout(acted ? 120 : 180);

    lastSnap = await getSnapshot(page);
    recordMilestones(lastSnap, mem);
  }

  throw new Error(
    `playShiftUntil timed out after ${maxMs}ms (${actionsIssued} actions). Last state: ${summarizeSnapshotForError(lastSnap)}`,
  );
}

/**
 * Helper to complete a full single-table service cycle (Seat -> Order -> Wheel -> Cook -> Pass -> Deliver -> Check -> Bus)
 * for one specific clean table, returning observed snapshots at key checkpoints.
 */
export async function serveSingleTableFullCycle(
  page: Page,
  tableId: string,
  opts?: { busToDishBin?: boolean; doubleTapCheckBus?: boolean },
): Promise<{
  orderedDishId: string | null;
  postCheckSnap: DebugSnapshot;
  finalSnap: DebugSnapshot;
}> {
  // Wait for READY_TO_ORDER
  await waitForSnapshot(
    page,
    (s) => s.tables.some((t) => t.id === tableId && t.partyState === 'READY_TO_ORDER'),
    15_000,
    120,
    `${tableId} READY_TO_ORDER`,
  );

  // Take order
  await clickTable(page, tableId);
  const afterOrder = await waitForSnapshot(
    page,
    (s) =>
      s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET' && h.tableId === tableId) ||
      s.tables.some((t) => t.id === tableId && t.partyState === 'WAITING_FOR_FOOD'),
    10_000,
    100,
    `${tableId} order taken`,
  );
  const orderedDishId =
    afterOrder.tables.find((t) => t.id === tableId)?.partyOrderedDishId ?? null;

  // Drop ticket on Order Wheel
  await clickStation(page, 'order_wheel');
  await waitForSnapshot(
    page,
    (s) => !s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET' && h.tableId === tableId),
    10_000,
    100,
    `${tableId} ticket dropped on order_wheel`,
  );

  // Pick up cooked plate from Kitchen Pass and carry straight to table
  await clickPassSlotForTable(page, tableId, 20_000);
  await waitForSnapshot(
    page,
    (s) => s.waitress.hands.some((h) => h.kind === 'COOKED_DISH' && h.tableId === tableId),
    10_000,
    100,
    `${tableId} cooked dish picked up`,
  );
  await clickTable(page, tableId);

  // Wait for party to eat and ask for check
  await waitForSnapshot(
    page,
    (s) => s.tables.some((t) => t.id === tableId && t.partyState === 'READY_FOR_CHECK'),
    20_000,
    120,
    `${tableId} READY_FOR_CHECK`,
  );

  // Collect check (optionally double-tap Check+Bus)
  const tableBound = await waitForEntityBound(
    page,
    'table',
    tableId,
    5_000,
    100,
    `table:${tableId} for check`,
  );
  if (opts?.doubleTapCheckBus) {
    await doubleClickBound(page, tableBound);
  } else {
    await clickBound(page, tableBound);
  }

  const postCheckSnap = await waitForSnapshot(
    page,
    (s) => s.tables.some((t) => t.id === tableId && t.occupiedByPartyId === null),
    10_000,
    100,
    `${tableId} check collected`,
  );

  if (opts?.busToDishBin !== false) {
    const tableNow = postCheckSnap.tables.find((t) => t.id === tableId);
    if (tableNow && tableNow.cleanState === 'dirty') {
      await clickTable(page, tableId);
      await waitForSnapshot(
        page,
        (s) => s.tables.some((t) => t.id === tableId && t.cleanState === 'clean'),
        10_000,
        100,
        `${tableId} dirty dishes picked up`,
      );
    }
    const afterPick = await getSnapshot(page);
    if (afterPick.waitress.hands.some((h) => h.kind === 'DIRTY_DISHES')) {
      await clickStation(page, 'dish_bin');
      await waitForSnapshot(
        page,
        (s) => !s.waitress.hands.some((h) => h.kind === 'DIRTY_DISHES'),
        10_000,
        100,
        'dirty dishes dropped at dish_bin',
      );
    }
  }

  const finalSnap = await getSnapshot(page);
  return { orderedDishId, postCheckSnap, finalSnap };
}

export function formatChainLabel(action: ChainableActionType | null): string {
  return action ?? 'none';
}
