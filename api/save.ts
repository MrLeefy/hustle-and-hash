// Vercel Function: Authenticated cloud save storage backed by Neon Postgres + Clerk JWT verification.

import { verifyToken } from '@clerk/backend';
import { neon } from '@neondatabase/serverless';
import { mergeSaveData } from '../src/cloud/mergeSave';
import { sanitizeSaveData } from '../src/storage/persistence';
import type { SaveData } from '../src/types/storage';

const MAX_BODY_BYTES = 64 * 1024;
const JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, max-age=0',
};

let schemaInitialized = false;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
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
    const sanitized = sanitizeSaveData(row.save_json);
    const updatedAt =
      row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at);

    return jsonResponse({ save: sanitized, updatedAt }, 200);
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

    if (typeof parsed !== 'object' || parsed === null || !('save' in parsed)) {
      return jsonResponse({ error: 'Missing save field.' }, 400);
    }

    const body = parsed as { save: unknown; forceOverwrite?: unknown };
    const incoming = sanitizeSaveData(body.save);
    const forceOverwrite = body.forceOverwrite === true;

    await ensureSchema();
    const sql = getSql();

    let toStore: SaveData = incoming;
    if (!forceOverwrite) {
      const existingRows = (await sql`
        SELECT save_json
        FROM player_saves
        WHERE user_id = ${userId}
        LIMIT 1
      `) as Array<{ save_json: unknown }>;
      if (existingRows.length > 0) {
        const existing = sanitizeSaveData(existingRows[0].save_json);
        toStore = mergeSaveData(incoming, existing);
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
