import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanReport, GET, POST } from '../../api/report';
import { describeDevice, scrub } from '../../src/reports/reports';
import { addUp } from '../../src/ui/screens/HomeBase';

const db = vi.hoisted(() => ({ log: [] as { text: string; values: unknown[] }[], room: { errors: 0, stats: 0 }, subject: null as string | null }));
vi.mock('@clerk/backend', () => ({ verifyToken: async () => { if (!db.subject) throw new Error('bad token'); return { sub: db.subject }; } }));
vi.mock('@neondatabase/serverless', () => ({ neon: () => async (parts: TemplateStringsArray, ...values: unknown[]) => {
  const text = parts.join('?');
  db.log.push({ text, values });
  return text.includes('AS errors') ? [{ ...db.room }] : text.includes('RETURNING times') ? [{ times: 2 }] : [];
} }));

beforeEach(() => {
  Object.assign(db, { log: [], room: { errors: 0, stats: 0 }, subject: null });
  vi.stubEnv('DATABASE_URL', 'postgres://test'); vi.stubEnv('CLERK_SECRET_KEY', 'test');
});
afterEach(() => vi.unstubAllEnvs());

const today = () => new Date().toISOString().slice(0, 10);
const fault = { type: 'error', kind: 'error', message: 'TypeError: x is not a function', stack: 'at a.js:1:2', where: 'map', trail: ['at map'], device: 'Android 14, Pixel 7', version: 'abc-123', platform: 'android' };
const shift = () => ({ type: 'stat', name: 'shift', key: 'hustle_hash_1', values: { won: 1, stars: 3 }, version: 'abc', platform: 'web', day: today() });
let caller = 0;
const send = (body: unknown, from = 'phone' + ++caller) => POST(new Request('https://x.test/api/report', {
  method: 'POST', headers: { 'x-forwarded-for': from }, body: typeof body === 'string' ? body : JSON.stringify(body),
}));
const writes = () => db.log.filter(q => q.text.includes('INSERT'));

it('takes emails, codes and address details out of an error', () => {
  const text = scrub('Failed https://a.test/api?token=abc#x for jo.doe+1@mail.example.com with eyJhbGciOi.abc.def and sess_2abCDefGHijKLmnOPqrSTuvWX', 300);
  expect(text).toBe('Failed https://a.test/api for [email] with [code] and [code]');
  // Function names and places in the code have to survive, or the report is no use.
  const stack = 'TypeError: a is undefined\n    at drawEverybodyInTheWholeRestaurant (https://a.test/assets/index-DRTKdNCu.js:12:3456)';
  expect(scrub(stack, 1500)).toBe(stack);
  expect(scrub('x'.repeat(9000), 300)).toHaveLength(300);
});

it('names the phone and its versions, and nothing else', () => {
  expect(describeDevice('Mozilla/5.0 (Linux; Android 14; SM-A146B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.58 Mobile Safari/537.36', 844, 390, 4))
    .toMatch(/^Android 14, SM-A146B, (Chrome|Safari) \d+, 844x390, 4 GB$/);
  expect(describeDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36', 1280, 720)).toBe('Windows, Chrome 140, 1280x720');
  expect(describeDevice('', 1, 2)).toBe('Unknown, 1x2');
});

it('groups the same fault from different phones', () => {
  const id = (over: object) => (cleanReport({ ...fault, ...over }) as { id: string }).id;
  expect(id({ message: 'Cannot read 12' })).toBe(id({ message: 'Cannot read 7', device: 'other', version: 'new' }));
  expect(id({})).not.toBe(id({ message: 'TypeError: y' }));
  expect(id({ kind: 'closed', where: 'map' })).not.toBe(id({ kind: 'closed', where: 'store' }));
});

it('drops made-up fields and limits every number', () => {
  const clean = cleanReport({ ...shift(), userId: 'me', values: { won: 99, score: -5, seconds: 1e99, email: 1, toString: 4, stars: 'x' } });
  expect(clean).toEqual({ type: 'stat', name: 'shift', key: 'hustle_hash_1', version: 'abc', platform: 'web', day: today(), values: { won: 1, score: 0, seconds: 7200 } });
  for (const bad of [null, 'x', { ...shift(), key: 'Jo Doe' }, { ...shift(), name: 'secret' }, { ...shift(), day: '2020-01-01' }, { ...shift(), day: '2999-01-01' }, { ...fault, kind: 'x' }, { ...fault, message: '' }, { ...fault, version: '<b>' }]) {
    expect(cleanReport(bad), JSON.stringify(bad)).toBeNull();
  }
});

it('stores what it can read and refuses the rest', async () => {
  const response = await send({ reports: [fault, shift(), { type: 'junk' }] });
  expect(await response.json()).toEqual({ kept: 2 });
  expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  expect(writes()).toHaveLength(2);
  expect((await send('{')).status).toBe(400);
  expect((await send({ reports: 'x' })).status).toBe(400);
  expect((await send('x'.repeat(200_000))).status).toBe(413);
  expect(writes()).toHaveLength(2);
});

it('never stores where a report came from', async () => {
  await send({ reports: [fault, shift()] }, '203.0.113.9');
  expect(JSON.stringify(db.log)).not.toContain('203.0.113.9');
});

it('stops a flood without filling the database', async () => {
  const codes = [];
  for (let i = 0; i < 32; i++) codes.push((await send({ reports: [shift()] }, 'flood')).status);
  expect(codes.slice(0, 30).every(code => code === 200)).toBe(true);
  expect(codes.slice(30)).toEqual([429, 429]);
  db.log = []; db.room = { errors: 200, stats: 20_000 };
  await send({ reports: [fault, shift()] });
  expect(writes()).toHaveLength(0);
});

it('shows reports to the owner only', async () => {
  const get = () => GET(new Request('https://x.test/api/report?days=7', { headers: { Authorization: 'Bearer t' } }));
  expect((await get()).status).toBe(401);
  db.subject = 'user_two';
  expect((await get()).status).toBe(403);
  vi.stubEnv('OWNER_USER_ID', 'user_one');
  expect(await (await get()).json()).toEqual({ error: 'Not the owner.', you: 'user_two' });
  expect(db.log).toHaveLength(0);
  db.subject = 'user_one';
  expect((await get()).status).toBe(200);
});

it('adds phones and the web together', () => {
  const row = (platform: string, times: number, won: number) => ({ name: 'shift', key: 'a', platform, times, totals: { won } });
  expect(addUp([row('web', 2, 1), row('android', 3, 3), { ...row('web', 9, 9), name: 'open' }], 'shift')).toEqual([{ key: 'a', times: 5, totals: { won: 4 } }]);
});
