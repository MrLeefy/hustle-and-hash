import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET, PUT } from '../../api/save';
import { createDefaultSaveData } from '../../src/storage/persistence';

const fake = vi.hoisted(() => ({
  rows: new Map<string, unknown>(),
  authenticateRequest: vi.fn(),
  verifyToken: vi.fn(async () => ({ sub: 'user_one' })),
  getUser: vi.fn(async () => ({ firstName: 'Dizzy', primaryEmailAddress: { emailAddress: 'd@example.test' } })),
}));
vi.mock('@clerk/backend', () => ({
  verifyToken: fake.verifyToken,
  createClerkClient: () => ({ authenticateRequest: fake.authenticateRequest, users: { getUser: fake.getUser } }),
}));
vi.mock('@neondatabase/serverless', () => ({
  neon: () => async (query: TemplateStringsArray, ...values: string[]) => {
    if (query[0].includes('SELECT') && fake.rows.has(values[0]))
      return [{ save_json: fake.rows.get(values[0]), updated_at: new Date() }];
    if (query[0].includes('INSERT')) fake.rows.set(values[0], JSON.parse(values[1]));
    return [];
  },
}));

const auth = { isAuthenticated: true, clientId: 'CBICmj9ex1qAQ88K', scopes: ['profile'], userId: 'user_one' };
const headers = { Authorization: 'Bearer test', 'X-Diner-Android': '1' };
const url = 'https://example.invalid/api/save';
beforeEach(() => {
  vi.stubEnv('CLERK_SECRET_KEY', 'test');
  vi.stubEnv('DATABASE_URL', 'test');
  fake.authenticateRequest.mockResolvedValue({ toAuth: () => auth });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  fake.rows.clear();
});

it('uses the same verified Clerk user for an Android save and web recovery', async () => {
  const save = { ...createDefaultSaveData(), coins: 742 };
  const write = await PUT(new Request(url, {
    method: 'PUT', headers, body: JSON.stringify({ save, userId: 'ignored' }),
  }));
  expect(write.status).toBe(200);
  expect(fake.authenticateRequest).toHaveBeenCalledWith(expect.any(Request), { acceptsToken: 'oauth_token' });
  expect([...fake.rows.keys()]).toEqual(['user_one']);
  const read = await GET(new Request(url, { headers: { Authorization: 'Bearer browser' } }));
  expect((await read.json()).save.coins).toBe(742);
  expect(fake.verifyToken).toHaveBeenCalledOnce();
});

it('takes the Android profile from Clerk and never looks up a caller-supplied user', async () => {
  const profile = await GET(new Request(url + '?profile=1&userId=ignored', { headers }));
  expect(await profile.json()).toEqual({ id: 'user_one', name: 'Dizzy', email: 'd@example.test' });
  expect(fake.getUser).toHaveBeenCalledWith('user_one');
});

it.each([{ clientId: 'other' }, { userId: null }, { scopes: [] }, { isAuthenticated: false }])(
  'rejects unauthorized Android reads and writes %o', async invalid => {
    fake.authenticateRequest.mockResolvedValue({ toAuth: () => ({ ...auth, ...invalid }) });
    expect((await GET(new Request(url + '?profile=1', { headers }))).status).toBe(401);
    expect((await PUT(new Request(url, { method: 'PUT', headers }))).status).toBe(401);
    expect(fake.getUser).not.toHaveBeenCalled();
    expect(fake.verifyToken).not.toHaveBeenCalled();
    expect(fake.rows.size).toBe(0);
  },
);
