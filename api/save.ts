// Vercel Function: Authenticated cloud save storage backed by Neon Postgres + Clerk JWT verification.
// Self-contained (npm package imports only) so Node 22 native ESM never fails on extensionless relative imports.

import { createClerkClient, verifyToken } from '@clerk/backend';
import { neon } from '@neondatabase/serverless';

const MAX_BODY_BYTES = 64 * 1024;
const SAVE_SCHEMA_VERSION = 1;
// Public PKCE client ID. Only this app may use an OAuth access token for saves.
const ANDROID_CLIENT_ID = 'CBICmj9ex1qAQ88K';

function clerkBackend() {
  return createClerkClient({
    secretKey: process.env.CLERK_SECRET_KEY,
    publishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? process.env.VITE_CLERK_PUBLISHABLE_KEY,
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
    coins: toSafeInt(raw.coins),
    totalStars: toSafeInt(raw.totalStars),
    updatedAtIso,
  };
}

function hasProgress(save: SaveDataLike): boolean {
  if (Object.keys(save.wardrobe?.ranks ?? {}).length) return true;
  if (save.totalStars > 0) return true;
  if (save.coins !== 100) return true;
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
    if (!id.startsWith('extreme_')) totalStars += bestStars;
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
      mergedUp[k] = Math.max(toSafeInt(ua[k]), toSafeInt(ub[k]));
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
  return {
    ...primary,
    wardrobe: { look: (primary.wardrobe ?? secondary.wardrobe)?.look ?? {}, ranks },
    totalStars,
    levels,
    upgradesByVenue,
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
      if (!auth?.isAuthenticated || auth.clientId !== ANDROID_CLIENT_ID || !auth.userId ||
          !auth.scopes.includes('profile')) return null;
      return auth.userId;
    }
    const payload = await verifyToken(token, { secretKey });
    return typeof payload.sub === 'string' && payload.sub.length > 0 ? payload.sub : null;
  } catch {
    return null;
  }
}

export async function GET(request: Request): Promise<Response> {
  try {
    if (!process.env.DATABASE_URL || !process.env.CLERK_SECRET_KEY) {
      return jsonResponse({ error: 'Cloud saves are not configured on this deployment.' }, 503);
    }

    const userId = await authenticateRequest(request);
    if (!userId) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    if (request.headers.get('X-Diner-Android') === '1' &&
        new URL(request.url).searchParams.get('profile') === '1') {
      const user = await clerkBackend().users.getUser(userId);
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
      return jsonResponse({ save: null, updatedAt: null }, 200);
    }

    const row = rows[0];
    const validated = validateSaveEnvelope(row.save_json);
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

    const userId = await authenticateRequest(request);
    if (!userId) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    const rawText = await request.text();
    if (rawText.length === 0 || rawText.length > MAX_BODY_BYTES) {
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

    await ensureSchema();
    const sql = getSql();

    let toStore: SaveDataLike = incoming;
    if (!forceOverwrite) {
      const existingRows = (await sql`
        SELECT save_json
        FROM player_saves
        WHERE user_id = ${userId}
        LIMIT 1
      `) as Array<{ save_json: unknown }>;
      if (existingRows.length > 0) {
        const existing = validateSaveEnvelope(existingRows[0].save_json);
        if (existing) {
          toStore = mergeSavesServer(incoming, existing);
        }
      }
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

export async function OPTIONS(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      Allow: 'GET, PUT, OPTIONS',
      'Cache-Control': 'no-store',
    },
  });
}
