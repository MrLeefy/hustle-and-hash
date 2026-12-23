// Vercel Function: crash reports and shift statistics from players' devices, and the owner's view of them.
// Nothing stored here says who a player is. The IP address is never kept, and numbers are only running totals.

import { createHash } from 'node:crypto';
import { verifyToken } from '@clerk/backend';
import { neon } from '@neondatabase/serverless';

const MAX_BODY = 128 * 1024;
const MAX_REPORTS = 40;
/** Anyone can post here, so a flood fills a day's allowance and not the database. */
const NEW_ERRORS_A_DAY = 200;
const NEW_STATS_A_DAY = 20_000;
const POSTS_A_MINUTE = 30;
const KEEP_ERRORS_DAYS = 180;
const KEEP_STATS_DAYS = 400;

const KINDS = ['error', 'promise', 'screen', 'closed', 'freeze', 'handled'];
const NAMES = ['open', 'shift', 'leave', 'buy', 'video'];
/** The most one report may add to each total. */
const VALUES: Record<string, number> = {
  won: 1, stars: 3, score: 1_000_000, seconds: 7200, walkouts: 50, fps: 240, timed: 1,
  lost_score_too_low: 1, lost_objective_failed: 1, lost_too_many_walkouts: 1, lost_endless_lives_depleted: 1,
};
const CORS = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };

type Dict = Record<string, unknown>;
const isDict = (x: unknown): x is Dict => typeof x === 'object' && x !== null && !Array.isArray(x);
const text = (x: unknown, most: number) => (typeof x === 'string' ? x.replace(/\u0000/g, '').slice(0, most) : '');
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });

export interface CleanError { type: 'error'; id: string; kind: string; message: string; stack: string; place: string; trail: string[]; device: string; version: string; platform: string }
export interface CleanStat { type: 'stat'; name: string; key: string; version: string; platform: string; day: string; values: Record<string, number> }

/** Only known fields of the right shape get through. Anything else is dropped. */
export function cleanReport(raw: unknown, now = Date.now()): CleanError | CleanStat | null {
  if (!isDict(raw)) return null;
  const version = text(raw.version, 24), platform = raw.platform === 'android' ? 'android' : 'web';
  if (!/^[\w-]{1,24}$/.test(version)) return null;
  if (raw.type === 'error') {
    const kind = text(raw.kind, 12), message = text(raw.message, 300);
    if (!KINDS.includes(kind) || !message) return null;
    const place = text(raw.where, 60);
    // Numbers differ from phone to phone for the same fault. For a sudden close, the place is all there is to go on.
    const same = kind + '|' + message.replace(/\d+/g, '#') + (kind === 'closed' || kind === 'freeze' ? '|' + place : '');
    return {
      type: 'error', id: createHash('sha256').update(same).digest('hex').slice(0, 16), kind, message, stack: text(raw.stack, 1600), place,
      trail: Array.isArray(raw.trail) ? raw.trail.slice(-15).map(step => text(step, 60)) : [], device: text(raw.device, 160), version, platform,
    };
  }
  if (raw.type !== 'stat') return null;
  const name = text(raw.name, 12), key = text(raw.key, 40), day = text(raw.day, 10), at = Date.parse(day);
  if (!NAMES.includes(name) || !/^[a-z0-9_:]{1,40}$/.test(key) || !/^\d{4}-\d\d-\d\d$/.test(day)) return null;
  // Reports may wait on a phone for a while, but not from last season or next week.
  if (!(at > now - 30 * 86_400_000 && at < now + 2 * 86_400_000)) return null;
  const values: Record<string, number> = {};
  for (const [field, value] of Object.entries(isDict(raw.values) ? raw.values : {})) {
    if (Object.hasOwn(VALUES, field) && typeof value === 'number' && Number.isFinite(value)) values[field] = Math.round(Math.min(VALUES[field], Math.max(0, value)));
  }
  return { type: 'stat', name, key, version, platform, day, values };
}

let ready = false;
function database() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured');
  return neon(process.env.DATABASE_URL);
}
async function tables(sql: ReturnType<typeof database>) {
  if (ready) return;
  await sql`
    CREATE TABLE IF NOT EXISTS game_errors (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, message TEXT NOT NULL, stack TEXT NOT NULL, place TEXT NOT NULL, trail JSONB NOT NULL,
      device TEXT NOT NULL, version TEXT NOT NULL, platform TEXT NOT NULL, times INTEGER NOT NULL DEFAULT 1,
      first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(), last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`;
  await sql`
    CREATE TABLE IF NOT EXISTS game_stats (
      day DATE NOT NULL, name TEXT NOT NULL, key TEXT NOT NULL, platform TEXT NOT NULL, version TEXT NOT NULL,
      times INTEGER NOT NULL DEFAULT 1, totals JSONB NOT NULL DEFAULT '{}', PRIMARY KEY (day, name, key, platform, version)
    )`;
  ready = true;
}

const posts = new Map<string, number>();
let minute = 0;
function tooMany(request: Request): boolean {
  const now = Math.floor(Date.now() / 60_000);
  if (now !== minute) { minute = now; posts.clear(); }
  // Counted in memory for a minute, then forgotten.
  const from = request.headers.get('x-forwarded-for')?.split(',')[0] ?? '';
  const times = (posts.get(from) ?? 0) + 1;
  posts.set(from, times);
  return times > POSTS_A_MINUTE;
}

export async function POST(request: Request): Promise<Response> {
  if (tooMany(request)) return json({ error: 'Too many reports.' }, 429);
  let list: (CleanError | CleanStat)[];
  try {
    const body = await request.text();
    if (body.length > MAX_BODY) return json({ error: 'Too large.' }, 413);
    const { reports } = JSON.parse(body);
    if (!Array.isArray(reports)) throw new Error('No reports');
    list = reports.slice(0, MAX_REPORTS).flatMap(raw => cleanReport(raw) ?? []);
  } catch { return json({ error: 'Not a report.' }, 400); }
  if (!list.length) return json({ kept: 0 });

  try {
    const sql = database();
    await tables(sql);
    const [room] = await sql`
      SELECT (SELECT COUNT(*) FROM game_errors WHERE first_seen > NOW() - INTERVAL '1 day')::int AS errors,
        (SELECT COUNT(*) FROM game_stats WHERE day >= CURRENT_DATE - 1)::int AS stats`;
    for (const r of list) {
      if (r.type === 'error') {
        // The newest example is the useful one, since old versions are replaced.
        const [row] = room.errors < NEW_ERRORS_A_DAY ? await sql`
          INSERT INTO game_errors AS e (id, kind, message, stack, place, trail, device, version, platform)
          VALUES (${r.id}, ${r.kind}, ${r.message}, ${r.stack}, ${r.place}, ${JSON.stringify(r.trail)}::jsonb, ${r.device}, ${r.version}, ${r.platform})
          ON CONFLICT (id) DO UPDATE SET times = e.times + 1, last_seen = NOW(), stack = EXCLUDED.stack, place = EXCLUDED.place,
            trail = EXCLUDED.trail, device = EXCLUDED.device, version = EXCLUDED.version, platform = EXCLUDED.platform
          RETURNING times` : await sql`UPDATE game_errors SET times = times + 1, last_seen = NOW() WHERE id = ${r.id} RETURNING times`;
        // A new kind of fault also shows up in Vercel's own error list.
        if (row?.times === 1) { room.errors++; console.error('[player error]', r.id, r.kind, r.message, '|', r.place, '|', r.device); }
      } else if (room.stats < NEW_STATS_A_DAY) {
        await sql`
          INSERT INTO game_stats AS s (day, name, key, platform, version, totals)
          VALUES (${r.day}, ${r.name}, ${r.key}, ${r.platform}, ${r.version}, ${JSON.stringify(r.values)}::jsonb)
          ON CONFLICT (day, name, key, platform, version) DO UPDATE SET times = s.times + 1, totals = (
            SELECT COALESCE(jsonb_object_agg(field, total), '{}') FROM (
              SELECT field, SUM(value::numeric) AS total FROM (
                SELECT * FROM jsonb_each_text(s.totals) UNION ALL SELECT * FROM jsonb_each_text(EXCLUDED.totals)
              ) AS both_rows(field, value) GROUP BY field
            ) AS summed)`;
      }
    }
    if (Math.random() < .01) {
      await sql`DELETE FROM game_errors WHERE last_seen < NOW() - ${KEEP_ERRORS_DAYS} * INTERVAL '1 day'`;
      await sql`DELETE FROM game_stats WHERE day < CURRENT_DATE - ${KEEP_STATS_DAYS}::int`;
    }
    return json({ kept: list.length });
  } catch (error) {
    console.error('[api/report POST]', error);
    return json({ error: 'Not stored.' }, 500);
  }
}

/** Only the owner's own sign-in may read reports. Set OWNER_USER_ID in Vercel. */
export async function GET(request: Request): Promise<Response> {
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  const secretKey = process.env.CLERK_SECRET_KEY;
  let user: string | undefined;
  try { if (token && secretKey) user = (await verifyToken(token, { secretKey })).sub; } catch { /* Not signed in. */ }
  if (!user) return json({ error: 'Sign in first.' }, 401);
  // Telling somebody their own ID is safe, and the owner needs it once to set this up.
  if (!process.env.OWNER_USER_ID || user !== process.env.OWNER_USER_ID) return json({ error: 'Not the owner.', you: user }, 403);
  const days = Math.min(90, Math.max(1, Math.floor(Number(new URL(request.url).searchParams.get('days'))) || 7));
  try {
    const sql = database();
    await tables(sql);
    const [errors, stats] = await Promise.all([
      sql`SELECT * FROM game_errors WHERE last_seen > NOW() - ${days} * INTERVAL '1 day' ORDER BY last_seen DESC LIMIT 100`,
      sql`
        SELECT name, key, platform, SUM(n)::int AS times, COALESCE(jsonb_object_agg(field, total) FILTER (WHERE field IS NOT NULL), '{}') AS totals FROM (
          SELECT name, key, platform, field, SUM(value::numeric) AS total, 0 AS n
            FROM game_stats, jsonb_each_text(totals) AS each_total(field, value) WHERE day > CURRENT_DATE - ${days}::int GROUP BY 1, 2, 3, 4
          UNION ALL SELECT name, key, platform, NULL, NULL, SUM(times) FROM game_stats WHERE day > CURRENT_DATE - ${days}::int GROUP BY 1, 2, 3
        ) AS parts GROUP BY 1, 2, 3 ORDER BY times DESC LIMIT 2000`,
    ]);
    return json({ days, errors, stats });
  } catch (error) {
    console.error('[api/report GET]', error);
    return json({ error: 'Could not read reports.' }, 500);
  }
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: { ...CORS, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type' } });
}
