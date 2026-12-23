import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DELETE, OPTIONS } from '../../api/save';

const db = vi.hoisted(() => ({
  saves: new Set<string>(),
  snapshot: new Set<string>(),
  owners: [] as { user_id: string; production_id: string | null }[],
  recovery: true,
  subject: 'user_one' as string | null,
  failAt: '',
  log: [] as string[],
  deleteUser: vi.fn(async (_id: string) => {}),
}));
vi.mock('@clerk/backend', () => ({
  verifyToken: async () => { if (!db.subject) throw new Error('bad token'); return { sub: db.subject }; },
  createClerkClient: () => ({ users: {
    deleteUser: async (id: string) => { db.log.push('sign-in'); return db.deleteUser(id); },
    getUser: async () => { throw Object.assign(new Error('gone'), { status: 404 }); },
  } }),
}));
vi.mock('@neondatabase/serverless', () => ({
  neon: () => async (query: TemplateStringsArray, ...values: string[]) => {
    const text = query.join('?');
    if (db.failAt && text.includes(db.failAt)) throw new Error('database down');
    if (text.includes('to_regclass')) return [{ owners: db.recovery, snapshot: db.recovery }];
    if (text.includes('SELECT user_id')) return db.owners.filter(o => o.production_id === values[0]);
    if (text.includes('DELETE FROM player_saves')) { db.log.push('save'); values.forEach(v => db.saves.delete(v)); }
    else if (text.includes('DELETE FROM diner_recovery.clerk_snapshot_v1')) { db.log.push('snapshot'); values.forEach(v => db.snapshot.delete(v)); }
    else if (text.includes('DELETE FROM diner_recovery.google_owners_v1')) {
      db.log.push('link');
      db.owners = db.owners.filter(o => !values.slice(0, 2).includes(o.user_id) && o.production_id !== values[2]);
    } else if (!text.includes('CREATE TABLE')) throw new Error('Unexpected query: ' + text);
    return [];
  },
}));

const url = 'https://example.invalid/api/save';
const erase = (query = '') => DELETE(new Request(url + query, { method: 'DELETE', headers: { Authorization: 'Bearer t' } }));
beforeEach(() => {
  vi.stubEnv('CLERK_SECRET_KEY', 'sk_live_fixture');
  vi.stubEnv('DATABASE_URL', 'fixture');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  db.saves = new Set(['original', 'user_one', 'someone_else']);
  db.snapshot = new Set(['original', 'someone_else']);
  db.owners = [{ user_id: 'original', production_id: 'user_one' }, { user_id: 'someone_else', production_id: 'user_two' }];
  Object.assign(db, { recovery: true, subject: 'user_one', failAt: '', log: [] });
  db.deleteUser.mockReset().mockResolvedValue(undefined);
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it('erases the career, its recovery copy, its link and the sign-in, and nobody else', async () => {
  const response = await erase('?userId=someone_else');
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ deleted: true });
  expect([...db.saves]).toEqual(['someone_else']);
  expect([...db.snapshot]).toEqual(['someone_else']);
  expect(db.owners.map(o => o.user_id)).toEqual(['someone_else']);
  expect(db.deleteUser.mock.calls).toEqual([['user_one']]);
});

it('removes the sign-in only after the data, then sweeps up a late upload', async () => {
  db.deleteUser.mockImplementation(async () => { db.saves.add('user_one'); });
  expect((await erase()).status).toBe(200);
  expect(db.log).toEqual(['save', 'snapshot', 'link', 'sign-in', 'save', 'snapshot', 'link']);
  expect([...db.saves]).toEqual(['someone_else']);
});

it.each(['DELETE FROM player_saves', 'DELETE FROM diner_recovery.clerk_snapshot_v1', 'DELETE FROM diner_recovery.google_owners_v1'])(
  'keeps the sign-in when "%s" fails, so the player can try again', async step => {
    db.failAt = step;
    expect((await erase()).status).toBe(500);
    expect(db.deleteUser).not.toHaveBeenCalled();
    db.failAt = '';
    expect((await erase()).status).toBe(200);
    expect([...db.saves, ...db.snapshot, ...db.owners.map(o => o.user_id)]).toEqual(Array(3).fill('someone_else'));
  });

it('finishes when an earlier try already removed the sign-in, but reports a real failure', async () => {
  db.deleteUser.mockRejectedValueOnce(Object.assign(new Error('gone'), { status: 404 }));
  expect((await erase()).status).toBe(200);
  db.deleteUser.mockRejectedValueOnce(Object.assign(new Error('busy'), { status: 503 }));
  expect((await erase()).status).toBe(500);
});

it('works before the recovery tables exist and refuses anyone without a valid sign-in', async () => {
  Object.assign(db, { recovery: false, owners: [] });
  vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_fixture');
  expect((await erase()).status).toBe(200);
  expect(db.log).toEqual(['save', 'sign-in', 'save']);
  Object.assign(db, { subject: null, log: [] });
  expect((await erase()).status).toBe(401);
  expect(db.log).toEqual([]);
  expect((await OPTIONS()).headers.get('Allow')).toContain('DELETE');
});
