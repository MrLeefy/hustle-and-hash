// Vercel Function: Authenticated cloud save storage backed by Neon Postgres + Clerk JWT verification.
// Self-contained (npm package imports only) so Node 22 native ESM never fails on extensionless relative imports.

import { createHash } from 'node:crypto';
import { createClerkClient, verifyToken } from '@clerk/backend';
import { neon } from '@neondatabase/serverless';

// 180 shifts per mode, with independent records for each, plus upgrades, outfits and years of chests.
const MAX_BODY_BYTES = 256 * 1024;
const SAVE_SCHEMA_VERSION = 1;
// Mirror the starter profile without importing the browser bundle into Vercel.
const STARTING_COINS = 0;
// Mirrors RECEIPT_COINS in src/data/products.ts. A paid amount never leaves this list.
const RECEIPT_COINS = [1000, 1200, 3500, 8000, 10000];
const STARTER_DECOR = new Set(['floor_classic_mint', 'sign_classic_neon', 'counter_chrome']);
// Public PKCE client ID. Only this app may use an OAuth access token for saves.
const TEST_ANDROID_CLIENT_ID = 'CBICmj9ex1qAQ88K';

function productionClerk() {
  return process.env.CLERK_SECRET_KEY?.startsWith('sk_live_') === true;
}

function clerkBackend() {
  return createClerkClient({
    secretKey: process.env.CLERK_SECRET_KEY,
    publishableKey: process.env.VITE_CLERK_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
  });
}
const JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, max-age=0',
};

interface LevelProgressLike {
  levelId: string;
  unlocked: boolean;
  completed: boolean;
  bestStars: number;
  bestScore: number;
  timesPlayed: number;
}

interface EndlessRecordLike {
  venueId: string;
  highScore: number;
  bestWave: number;
  bestPartiesServed: number;
}

interface SaveDataLike {
  schemaVersion: number;
  tieredHelpers?: true;
  coins: number;
  totalStars: number;
  unlockedVenues: string[];
  levels: Record<string, LevelProgressLike>;
  upgradesByVenue: Record<string, Record<string, number>>;
  decorByVenue: Record<string, Record<string, string>>;
  ownedDecor: string[];
  unlockedHats: string[];
  equippedHat: string;
  pairedHat?: string;
  wardrobe?: { look: Record<string, string>; ranks: Record<string, number> };
  styles?: { owned: string[]; worn: Record<string, string> };
  receipts?: Record<string, number>;
  chests?: { seed: string; wins: Record<string, number>; days: string[]; prizes: string[] };
  tips2x?: boolean;
  daily?: { day: string; count: number };
  weekly?: { week: string; best: number; prize: boolean };
  purse?: Record<string, [number, number]>;
  endlessRecords: Record<string, EndlessRecordLike>;
  settings: {
    sfxMuted: boolean;
    bgmMuted: boolean;
    sfxVolume: number;
    bgmVolume: number;
    colorblindPatterns: boolean;
    seenTutorials: string[];
  };
  updatedAtIso: string;
}

let schemaInitialized = false;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toSafeInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
  return Math.min(Number.MAX_SAFE_INTEGER, Math.floor(value));
}

function parseIsoMs(iso: unknown): number {
  if (typeof iso !== 'string') return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

function wardrobeFrom(raw: unknown): SaveDataLike['wardrobe'] {
  if (!isPlainObject(raw) || !isPlainObject(raw.look) || !isPlainObject(raw.ranks)) return;
  const look = Object.fromEntries(Object.entries(raw.look).filter((entry): entry is [string, string] =>
    ['uniform', 'shoes', 'cape'].includes(entry[0]) && typeof entry[1] === 'string' && entry[1].length <= 32));
  const ranks = Object.fromEntries(Object.entries(raw.ranks).filter((entry): entry is [string, number] =>
    /^[a-z][a-z_]{0,31}$/.test(entry[0]) && typeof entry[1] === 'number' && Number.isInteger(entry[1]) &&
      entry[1] >= 1 && entry[1] <= 5));
  return { look, ranks };
}

function receiptsFrom(raw: unknown): SaveDataLike['receipts'] {
  if (!isPlainObject(raw)) return;
  return Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, number] =>
    /^r[a-z0-9]{1,12}$/.test(entry[0]) && RECEIPT_COINS.includes(entry[1] as number))
    .sort(([a], [b]) => a < b ? -1 : 1).slice(0, 500));
}

function purseFrom(raw: unknown): SaveDataLike['purse'] {
  if (!isPlainObject(raw)) return;
  return Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, [number, number]] =>
    /^d[a-z0-9]{1,12}$/.test(entry[0]) && Array.isArray(entry[1]) && entry[1].length === 2 &&
      entry[1].every(n => Number.isSafeInteger(n) && n >= 0))
    .sort(([a], [b]) => a < b ? -1 : 1).slice(0, 50));
}

// Mirrors cleanChests in src/data/chest.ts.
const chestNumber = (prize: string) => parseInt(prize, 10);
function chestsFrom(raw: unknown): SaveDataLike['chests'] {
  if (!isPlainObject(raw)) return;
  const list = (value: unknown, ok: RegExp) => Array.isArray(value)
    ? Array.from(new Set(value.filter((s): s is string => typeof s === 'string' && ok.test(s)))) : [];
  return {
    seed: typeof raw.seed === 'string' && /^c[a-z0-9]{1,12}$/.test(raw.seed) ? raw.seed : '',
    wins: Object.fromEntries(Object.entries(isPlainObject(raw.wins) ? raw.wins : {})
      .filter((entry): entry is [string, number] => /^d[a-z0-9]{1,12}$/.test(entry[0]) &&
        Number.isSafeInteger(entry[1]) && (entry[1] as number) > 0 && (entry[1] as number) < 1e6)
      .sort(([a], [b]) => a < b ? -1 : 1).slice(0, 50)),
    days: list(raw.days, /^\d{4}-\d\d-\d\d$/).sort().slice(0, 3000),
    prizes: list(raw.prizes, /^([1-9]\d{0,3}):((?:hair|trail|wings|gown)_[a-z]{1,24}|[1-9]\d{0,2})$/)
      .sort((a, b) => chestNumber(a) - chestNumber(b) || (a < b ? -1 : 1)).slice(0, 5000),
  };
}

/** Both devices' chests together, and the chest coins the newest balance never saw. */
function mergeChests(primary: SaveDataLike['chests'], secondary: SaveDataLike['chests']) {
  if (!primary || !secondary) return { chests: primary ?? secondary, coins: 0 };
  const wins = { ...secondary.wins };
  for (const [id, n] of Object.entries(primary.wins)) wins[id] = Math.max(n, wins[id] ?? 0);
  return {
    chests: chestsFrom({
      seed: [primary.seed, secondary.seed].filter(Boolean).sort()[0],
      wins, days: [...primary.days, ...secondary.days], prizes: [...primary.prizes, ...secondary.prizes],
    }),
    coins: secondary.prizes.filter(prize => !primary.prizes.includes(prize))
      .reduce((sum, prize) => sum + (Number(prize.split(':')[1]) || 0), 0),
  };
}

function dailyFrom(raw: unknown): SaveDataLike['daily'] {
  if (!isPlainObject(raw) || typeof raw.day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(raw.day)) return;
  const count = toSafeInt(raw.count);
  return count >= 1 && count <= 100000 ? { day: raw.day, count } : undefined;
}

function weeklyFrom(raw: unknown): SaveDataLike['weekly'] {
  if (!isPlainObject(raw) || typeof raw.week !== 'string' || !/^20\d\d-W(0[1-9]|[1-4]\d|5[0-3])$/.test(raw.week)) return;
  return { week: raw.week, best: toSafeInt(raw.best), prize: raw.prize === true };
}

function mergeWeekly(a: SaveDataLike['weekly'], b: SaveDataLike['weekly']): SaveDataLike['weekly'] {
  if (!a || !b) return a ?? b;
  if (a.week !== b.week) return a.week > b.week ? a : b;
  return { week: a.week, best: Math.max(a.best, b.best), prize: a.prize || b.prize };
}

function stylesFrom(raw: unknown): SaveDataLike['styles'] {
  if (!isPlainObject(raw) || !Array.isArray(raw.owned) || !isPlainObject(raw.worn)) return;
  const known = (id: unknown): id is string => typeof id === 'string' && /^(hair|trail|wings|gown)_[a-z]{1,24}$/.test(id);
  return {
    owned: Array.from(new Set(raw.owned.filter(known))).slice(0, 200),
    worn: Object.fromEntries(Object.entries(raw.worn).filter((entry): entry is [string, string] =>
      ['hair', 'trail', 'wings', 'gown'].includes(entry[0]) && known(entry[1]))),
  };
}

function validateSaveEnvelope(raw: unknown): SaveDataLike | null {
  if (!isPlainObject(raw)) return null;
  if (raw.schemaVersion !== SAVE_SCHEMA_VERSION) return null;
  if (!isPlainObject(raw.levels)) return null;
  if (!isPlainObject(raw.upgradesByVenue)) return null;
  if (!isPlainObject(raw.decorByVenue)) return null;
  if (!isPlainObject(raw.endlessRecords)) return null;
  if (!isPlainObject(raw.settings)) return null;
  if (!Array.isArray(raw.unlockedVenues)) return null;
  if (!Array.isArray(raw.ownedDecor)) return null;
  if (!Array.isArray(raw.unlockedHats)) return null;

  const updatedAtIso =
    typeof raw.updatedAtIso === 'string' && !Number.isNaN(Date.parse(raw.updatedAtIso))
      ? raw.updatedAtIso
      : new Date().toISOString();

  return {
    ...(raw as unknown as SaveDataLike),
    schemaVersion: SAVE_SCHEMA_VERSION,
    wardrobe: wardrobeFrom(raw.wardrobe),
    styles: stylesFrom(raw.styles),
    receipts: receiptsFrom(raw.receipts),
    chests: chestsFrom(raw.chests),
    tips2x: raw.tips2x === true || undefined,
    daily: dailyFrom(raw.daily),
    weekly: weeklyFrom(raw.weekly),
    purse: purseFrom(raw.purse),
    coins: toSafeInt(raw.coins),
    totalStars: toSafeInt(raw.totalStars),
    updatedAtIso,
  };
}

function hasProgress(save: SaveDataLike): boolean {
  if (Object.keys(save.wardrobe?.ranks ?? {}).length || save.styles?.owned.length) return true;
  if (save.tips2x || Object.keys(save.receipts ?? {}).length || save.daily || save.weekly) return true;
  if (Object.keys(save.chests?.wins ?? {}).length || save.chests?.days.length || save.chests?.prizes.length) return true;
  if (save.totalStars > 0) return true;
  if (save.coins !== STARTING_COINS) return true;
  if (save.ownedDecor.some(id => !STARTER_DECOR.has(id))) return true;
  if (save.unlockedVenues.length > 1) return true;
  if (save.unlockedHats.some((h) => h !== 'none')) return true;
  if (save.equippedHat !== 'none') return true;
  for (const lvl of Object.values(save.levels)) {
    if (lvl && (lvl.completed || lvl.bestStars > 0 || lvl.bestScore > 0 || lvl.timesPlayed > 0)) {
      return true;
    }
  }
  for (const rec of Object.values(save.endlessRecords)) {
    if (rec && (rec.highScore > 0 || rec.bestWave > 0 || rec.bestPartiesServed > 0)) {
      return true;
    }
  }
  for (const upgrades of Object.values(save.upgradesByVenue)) {
    if (upgrades && Object.values(upgrades).some((tier) => typeof tier === 'number' && tier > 0)) {
      return true;
    }
  }
  return false;
}

function mergeSavesServer(incoming: SaveDataLike, existing: SaveDataLike): SaveDataLike {
  const inProg = hasProgress(incoming);
  const exProg = hasProgress(existing);
  if (!inProg && exProg) return existing;
  if (inProg && !exProg) return incoming;

  const primary = parseIsoMs(incoming.updatedAtIso) >= parseIsoMs(existing.updatedAtIso)
    ? incoming
    : existing;
  const secondary = primary === incoming ? existing : incoming;

  const levels: Record<string, LevelProgressLike> = {};
  const levelIds = new Set([...Object.keys(primary.levels), ...Object.keys(secondary.levels)]);
  let totalStars = 0;
  for (const id of levelIds) {
    const a = primary.levels[id];
    const b = secondary.levels[id];
    const bestStars = Math.min(3, Math.max(toSafeInt(a?.bestStars), toSafeInt(b?.bestStars)));
    if (!id.startsWith('extreme_') && !id.startsWith('mastery_')) totalStars += bestStars;
    levels[id] = {
      levelId: id,
      unlocked: Boolean(a?.unlocked || b?.unlocked),
      completed: Boolean(a?.completed || b?.completed),
      bestStars,
      bestScore: Math.max(toSafeInt(a?.bestScore), toSafeInt(b?.bestScore)),
      timesPlayed: Math.max(toSafeInt(a?.timesPlayed), toSafeInt(b?.timesPlayed)),
    };
  }

  const upgradesByVenue: Record<string, Record<string, number>> = {};
  const venueIds = new Set([
    ...Object.keys(primary.upgradesByVenue),
    ...Object.keys(secondary.upgradesByVenue),
  ]);
  for (const venueId of venueIds) {
    const ua = primary.upgradesByVenue[venueId] ?? {};
    const ub = secondary.upgradesByVenue[venueId] ?? {};
    const keys = new Set([...Object.keys(ua), ...Object.keys(ub)]);
    const mergedUp: Record<string, number> = {};
    for (const k of keys) {
      // A pre-tier permanent hire already had a one-second cleaning cycle.
      const a = k === 'venue_helper' && !primary.tieredHelpers && ua[k] === 1 ? 3 : toSafeInt(ua[k]);
      const b = k === 'venue_helper' && !secondary.tieredHelpers && ub[k] === 1 ? 3 : toSafeInt(ub[k]);
      mergedUp[k] = Math.max(a, b);
    }
    upgradesByVenue[venueId] = mergedUp;
  }

  const endlessRecords: Record<string, EndlessRecordLike> = {};
  const endlessVenues = new Set([
    ...Object.keys(primary.endlessRecords),
    ...Object.keys(secondary.endlessRecords),
  ]);
  for (const venueId of endlessVenues) {
    const ra = primary.endlessRecords[venueId];
    const rb = secondary.endlessRecords[venueId];
    endlessRecords[venueId] = {
      venueId,
      highScore: Math.max(toSafeInt(ra?.highScore), toSafeInt(rb?.highScore)),
      bestWave: Math.max(toSafeInt(ra?.bestWave), toSafeInt(rb?.bestWave)),
      bestPartiesServed: Math.max(toSafeInt(ra?.bestPartiesServed), toSafeInt(rb?.bestPartiesServed)),
    };
  }

  const ranks = { ...secondary.wardrobe?.ranks };
  for (const [id, rank] of Object.entries(primary.wardrobe?.ranks ?? {})) {
    ranks[id] = Math.max(rank, toSafeInt(ranks[id]));
  }
  // The newest balance wins, plus any coins paid for only on the other device.
  // A save from before receipts cannot say what its balance already includes.
  const paid = primary.receipts
    ? Object.entries(secondary.receipts ?? {}).filter(([key]) => !Object.hasOwn(primary.receipts!, key)) : [];
  // Each device counts its own earning and spending. Add what the newest save has not seen.
  const purse = { ...secondary.purse, ...primary.purse };
  let played = 0;
  for (const [id, [earned, spent]] of Object.entries(secondary.purse ?? {})) {
    const [e, s] = primary.purse?.[id] ?? [0, 0];
    purse[id] = [Math.max(e, earned), Math.max(s, spent)];
    if (primary.purse) played += purse[id][0] - e - (purse[id][1] - s);
  }
  const opened = mergeChests(primary.chests, secondary.chests);
  const [a, b] = [primary.daily, secondary.daily];
  return {
    ...primary,
    coins: Math.max(0, primary.coins + played + opened.coins + paid.reduce((sum, [, coins]) => sum + coins, 0)),
    purse: purseFrom(purse),
    receipts: { ...secondary.receipts, ...primary.receipts },
    chests: opened.chests,
    // Paid for once and kept, even if an older game never heard of it.
    tips2x: primary.tips2x || secondary.tips2x,
    daily: !a || !b ? a ?? b : a.count !== b.count ? (a.count > b.count ? a : b) : a.day >= b.day ? a : b,
    weekly: mergeWeekly(primary.weekly, secondary.weekly),
    wardrobe: { look: (primary.wardrobe ?? secondary.wardrobe)?.look ?? {}, ranks },
    // A look that was paid for must survive an older game that never heard of it.
    styles: {
      owned: Array.from(new Set([...(primary.styles?.owned ?? []), ...(secondary.styles?.owned ?? [])])),
      worn: (primary.styles ?? secondary.styles)?.worn ?? {},
    },
    totalStars,
    levels,
    upgradesByVenue,
    tieredHelpers: true,
    endlessRecords,
    unlockedVenues: Array.from(new Set([...primary.unlockedVenues, ...secondary.unlockedVenues])),
    ownedDecor: Array.from(new Set([...primary.ownedDecor, ...secondary.ownedDecor])),
    unlockedHats: Array.from(new Set([...primary.unlockedHats, ...secondary.unlockedHats])),
    settings: {
      ...primary.settings,
      seenTutorials: Array.from(
        new Set([
          ...(Array.isArray(primary.settings.seenTutorials) ? primary.settings.seenTutorials : []),
          ...(Array.isArray(secondary.settings.seenTutorials) ? secondary.settings.seenTutorials : []),
        ]),
      ),
    },
  };
}

function getSql() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not configured');
  }
  return neon(databaseUrl);
}

async function ensureSchema(): Promise<void> {
  if (schemaInitialized) return;
  const sql = getSql();
  await sql`
    CREATE TABLE IF NOT EXISTS player_saves (
      user_id TEXT PRIMARY KEY,
      save_json JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      client_updated_at TEXT NOT NULL
    )
  `;
  schemaInitialized = true;
}

async function authenticateRequest(request: Request): Promise<string | null> {
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) {
    throw new Error('CLERK_SECRET_KEY is not configured');
  }
  const authHeader = request.headers.get('authorization') ?? '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;

  const token = match[1].trim();
  if (!token) return null;

  try {
    if (request.headers.get('X-Diner-Android') === '1') {
      const auth = (await clerkBackend().authenticateRequest(request, { acceptsToken: 'oauth_token' })).toAuth();
      const clientId = productionClerk() ? process.env.CLERK_ANDROID_CLIENT_ID : TEST_ANDROID_CLIENT_ID;
      if (!clientId || !auth?.isAuthenticated || auth.clientId !== clientId || !auth.userId ||
          !auth.scopes.includes('profile')) return null;
      return auth.userId;
    }
    const payload = await verifyToken(token, { secretKey });
    return typeof payload.sub === 'string' && payload.sub.length > 0 ? payload.sub : null;
  } catch {
    return null;
  }
}

// The original save key stays fixed across Clerk instances. Never accept an
// owner from the client, or infer account ownership from an email address.
async function saveOwner(subject: string): Promise<string> {
  if (!productionClerk()) return subject;
  const sql = getSql();
  const existing = await sql`
    SELECT user_id FROM diner_recovery.google_owners_v1 WHERE production_id = ${subject}
  `;
  if (existing.length === 1) return existing[0].user_id;

  const user = await clerkBackend().users.getUser(subject);
  const google = user.externalAccounts.filter(account =>
    account.provider === 'oauth_google' && account.verification?.status === 'verified' && account.providerUserId);
  if (google.length !== 1) throw new Error('One verified Google identity is required for save migration.');
  const hash = createHash('sha256').update('oauth_google:' + google[0].providerUserId).digest('hex');

  // Existing players claim their reserved key once. New players start with
  // their production ID. Concurrent first logins cannot reassign a career.
  const linked = await sql`
    INSERT INTO diner_recovery.google_owners_v1 AS owner (google_hash, user_id, production_id)
    VALUES (${hash}, ${subject}, ${subject})
    ON CONFLICT (google_hash) DO UPDATE SET production_id = EXCLUDED.production_id
    WHERE owner.production_id IS NULL OR owner.production_id = EXCLUDED.production_id
    RETURNING user_id
  `;
  if (linked.length !== 1) throw new Error('Cloud save ownership conflict.');
  return linked[0].user_id;
}

export async function GET(request: Request): Promise<Response> {
  try {
    if (!process.env.DATABASE_URL || !process.env.CLERK_SECRET_KEY) {
      return jsonResponse({ error: 'Cloud saves are not configured on this deployment.' }, 503);
    }

    const subject = await authenticateRequest(request);
    if (!subject) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }
    const userId = await saveOwner(subject);

    if (request.headers.get('X-Diner-Android') === '1' &&
        new URL(request.url).searchParams.get('profile') === '1') {
      const user = await clerkBackend().users.getUser(subject);
      const email = user.primaryEmailAddress?.emailAddress;
      return jsonResponse({ id: userId, name: user.firstName || user.username || email?.split('@')[0] || 'Player',
        email: email ?? null });
    }
    await ensureSchema();
    const sql = getSql();
    const rows = (await sql`
      SELECT save_json, updated_at
      FROM player_saves
      WHERE user_id = ${userId}
      LIMIT 1
    `) as Array<{ save_json: unknown; updated_at: string | Date }>;

    if (rows.length === 0) {
      if (subject !== userId) throw new Error('Existing career missing. Restore from backup before allowing sync.');
      return jsonResponse({ save: null, updatedAt: null }, 200);
    }

    const row = rows[0];
    const validated = validateSaveEnvelope(row.save_json);
    if (subject !== userId && !validated) throw new Error('Existing career needs recovery.');
    const updatedAt =
      row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at);

    return jsonResponse({ save: validated, updatedAt }, 200);
  } catch (err) {
    console.error('[api/save GET]', err);
    return jsonResponse({ error: 'Failed to load cloud save.' }, 500);
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    if (!process.env.DATABASE_URL || !process.env.CLERK_SECRET_KEY) {
      return jsonResponse({ error: 'Cloud saves are not configured on this deployment.' }, 503);
    }

    const subject = await authenticateRequest(request);
    if (!subject) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    const rawText = await request.text();
    if (rawText.length === 0 || Buffer.byteLength(rawText, 'utf8') > MAX_BODY_BYTES) {
      return jsonResponse({ error: 'Invalid save payload size.' }, 400);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return jsonResponse({ error: 'Invalid JSON body.' }, 400);
    }

    if (!isPlainObject(parsed) || !('save' in parsed)) {
      return jsonResponse({ error: 'Missing save field.' }, 400);
    }

    const incoming = validateSaveEnvelope(parsed.save);
    if (!incoming) {
      return jsonResponse({ error: 'Invalid save schema.' }, 400);
    }

    const forceOverwrite = parsed.forceOverwrite === true;
    const userId = await saveOwner(subject);

    await ensureSchema();
    const sql = getSql();

    let toStore: SaveDataLike = incoming;
    if (!forceOverwrite || subject !== userId) {
      const existingRows = (await sql`
        SELECT save_json
        FROM player_saves
        WHERE user_id = ${userId}
        LIMIT 1
      `) as Array<{ save_json: unknown }>;
      const existing = validateSaveEnvelope(existingRows[0]?.save_json);
      if (subject !== userId && !existing) throw new Error('Existing career needs recovery.');
      if (existing && !forceOverwrite) toStore = mergeSavesServer(incoming, existing);
    }

    const savedRows = (await sql`
      INSERT INTO player_saves (user_id, save_json, updated_at, client_updated_at)
      VALUES (${userId}, ${JSON.stringify(toStore)}::jsonb, NOW(), ${toStore.updatedAtIso})
      ON CONFLICT (user_id) DO UPDATE
      SET
        save_json = EXCLUDED.save_json,
        updated_at = NOW(),
        client_updated_at = EXCLUDED.client_updated_at
      RETURNING updated_at
    `) as Array<{ updated_at: string | Date }>;

    const updatedAt =
      savedRows[0]?.updated_at instanceof Date
        ? savedRows[0].updated_at.toISOString()
        : String(savedRows[0]?.updated_at ?? new Date().toISOString());

    return jsonResponse({ save: toStore, updatedAt }, 200);
  } catch (err) {
    console.error('[api/save PUT]', err);
    return jsonResponse({ error: 'Failed to store cloud save.' }, 500);
  }
}

/**
 * Permanently deletes the signed-in player: their career, every recovery copy
 * of it, and their sign-in. Only the verified token decides whose.
 */
export async function DELETE(request: Request): Promise<Response> {
  try {
    if (!process.env.DATABASE_URL || !process.env.CLERK_SECRET_KEY) {
      return jsonResponse({ error: 'Cloud saves are not configured on this deployment.' }, 503);
    }
    const subject = await authenticateRequest(request);
    if (!subject) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }
    const gone = (error: { status?: number }) => {
      if (error?.status !== 404) throw error;
    };
    const owner = await saveOwner(subject).catch(error => { gone(error); return subject; });
    await ensureSchema();
    // The sign-in goes last. Until it does, a player can sign in and try again.
    await erasePlayer(subject, owner);
    await clerkBackend().users.deleteUser(subject).catch(gone);
    // Another device may have uploaded in between. Its token is dead now.
    await erasePlayer(subject, owner).catch(err => console.error('[api/save DELETE sweep]', err));
    return jsonResponse({ deleted: true }, 200);
  } catch (err) {
    console.error('[api/save DELETE]', err);
    return jsonResponse({ error: 'Failed to delete the account.' }, 500);
  }
}

async function erasePlayer(subject: string, owner: string): Promise<void> {
  const sql = getSql();
  const [recovery] = await sql`
    SELECT to_regclass('diner_recovery.google_owners_v1') IS NOT NULL AS owners,
      to_regclass('diner_recovery.clerk_snapshot_v1') IS NOT NULL AS snapshot
  `;
  await sql`DELETE FROM player_saves WHERE user_id IN (${subject}, ${owner})`;
  if (recovery?.snapshot) {
    await sql`DELETE FROM diner_recovery.clerk_snapshot_v1 WHERE user_id IN (${subject}, ${owner})`;
  }
  // This link finds the rest, so it is always the last to go.
  if (recovery?.owners) {
    await sql`
      DELETE FROM diner_recovery.google_owners_v1
      WHERE user_id IN (${subject}, ${owner}) OR production_id = ${subject}
    `;
  }
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      Allow: 'GET, PUT, DELETE, OPTIONS',
      'Cache-Control': 'no-store',
    },
  });
}
