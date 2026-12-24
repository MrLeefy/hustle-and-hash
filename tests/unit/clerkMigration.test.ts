import { createHash } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET, PUT } from '../../api/save';
import { createDefaultSaveData } from '../../src/storage/persistence';
import type { SaveData } from '../../src/types';

const mock = vi.hoisted(() => ({
  rows: new Map<string, SaveData>(),
  owners: new Map<string, { user_id: string; production_id?: string }>(),
  subject: 'production_A',
  external: [{ provider: 'oauth_google', providerUserId: 'google_A', verification: { status: 'verified' } }],
  client: 'production_android',
}));
vi.mock('@clerk/backend', () => ({
  verifyToken: async () => ({ sub: mock.subject }),
  createClerkClient: () => ({
    users: { getUser: async (id: string) => ({ externalAccounts: mock.external, firstName: id }) },
    authenticateRequest: async () => ({
      toAuth: () => ({ userId: mock.subject, clientId: mock.client, isAuthenticated: true, scopes: ['profile'] }),
    }),
  }),
}));
vi.mock('@neondatabase/serverless', () => ({
  neon: () => async (query: TemplateStringsArray, ...values: string[]) => {
    const [key, value, productionId] = values;
    if (query[0].includes('SELECT user_id')) {
      return [...mock.owners.values()].filter(owner => owner.production_id === key);
    }
    if (query[0].includes('INSERT INTO diner_recovery')) {
      const owner = mock.owners.get(key) ?? { user_id: value };
      if (owner.production_id && owner.production_id !== productionId) return [];
      owner.production_id = productionId;
      mock.owners.set(key, owner);
      return [owner];
    }
    if (query[0].includes('SELECT')) return mock.rows.has(key) ? [{ save_json: mock.rows.get(key) }] : [];
    if (query[0].includes('INSERT')) mock.rows.set(key, JSON.parse(value));
    return [];
  },
}));

const endpoint = 'https://example.invalid/api/save';
const headers = { Authorization: 'Bearer fixture' };
const read = () => GET(new Request(endpoint, { headers }));
const write = (save: SaveData) => PUT(new Request(endpoint, {
  method: 'PUT', headers, body: JSON.stringify({ save, user_id: 'untrusted' }),
}));

beforeEach(() => {
  vi.stubEnv('CLERK_SECRET_KEY', 'sk_live_fixture');
  vi.stubEnv('CLERK_ANDROID_CLIENT_ID', 'production_android');
  vi.stubEnv('DATABASE_URL', 'fixture');
  mock.external[0].verification.status = 'verified';
  mock.external[0].providerUserId = 'google_A';
  mock.subject = 'production_A';
  mock.client = 'production_android';
  mock.owners.set(createHash('sha256').update('oauth_google:google_A').digest('hex'), { user_id: 'original' });
  const existing = createDefaultSaveData();
  existing.coins = 731;
  existing.upgradesByVenue.hustle_hash.dish_bin = 1;
  mock.rows.set('original', existing);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  mock.owners.clear();
  mock.rows.clear();
});

it('restores the complete original career, protecting upgrades if a fresh device writes first', async () => {
  const result = await write(createDefaultSaveData());
  expect(result.status).toBe(200);
  expect([...mock.rows.keys()]).toEqual(['original']);
  const restored = (await (await read()).json()).save;
  expect(restored.coins).toBe(731);
  expect(restored.upgradesByVenue.hustle_hash.dish_bin).toBe(1);
});

it('keeps a pre-tier hire and a newly purchased Rookie distinct across cloud merges', async () => {
  const old = mock.rows.get('original')!;
  delete old.tieredHelpers;
  old.upgradesByVenue.hustle_hash.venue_helper = 1;
  const current = createDefaultSaveData();
  current.upgradesByVenue.lagoon_luau.venue_helper = 1;
  for (let i = 0; i < 2; i++) {
    expect((await write(current)).status).toBe(200);
    const restored = (await (await read()).json()).save;
    expect(restored.tieredHelpers).toBe(true);
    expect(restored.upgradesByVenue.hustle_hash.venue_helper).toBe(3);
    expect(restored.upgradesByVenue.lagoon_luau.venue_helper).toBe(1);
  }
});

it('uses the original Android profile key and the current Clerk name across migration', async () => {
  const profile = () => GET(new Request(endpoint + '?profile=1', { headers: { ...headers, 'X-Diner-Android': '1' } }));
  expect(await (await profile()).json()).toMatchObject({ id: 'original', name: 'production_A' });
  mock.client = 'CBICmj9ex1qAQ88K';
  expect((await profile()).status).toBe(401);
});

it('keeps a new Google player separate', async () => {
  mock.external[0].providerUserId = 'different';
  expect((await (await read()).json()).save).toBeNull();
  expect((await write(createDefaultSaveData())).status).toBe(200);
  expect(mock.rows.get('original')?.coins).toBe(731);
  expect(mock.rows.has(mock.subject)).toBe(true);
});

it('blocks unverified identities, duplicate claims and missing legacy saves', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mock.external[0].verification.status = 'unverified';
  expect((await write(createDefaultSaveData())).status).toBe(500);
  mock.external[0].verification.status = 'verified';
  expect((await read()).status).toBe(200);
  mock.subject = 'other';
  expect((await read()).status).toBe(500);
  mock.subject = 'production_A';
  mock.rows.clear();
  expect((await read()).status).toBe(500);
  expect((await write(createDefaultSaveData())).status).toBe(500);
  expect(mock.rows.size).toBe(0);
});
