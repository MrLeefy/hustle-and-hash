import { afterEach, expect, it, vi } from 'vitest';
import { PUT } from '../../api/save';
import { mergeSaveData } from '../../src/cloud/mergeSave';
import { noteCoins, RECEIPT_COINS } from '../../src/data';
import { createDefaultSaveData } from '../../src/storage/persistence';
import type { SaveData } from '../../src/types';

const db = vi.hoisted(() => ({ profile: null as SaveData | null }));
vi.mock('@clerk/backend', () => ({ verifyToken: async () => ({ sub: 'test-player' }) }));
vi.mock('@neondatabase/serverless', () => ({
  neon: () => async (query: TemplateStringsArray, ...values: string[]) => {
    if (query[0].includes('SELECT')) return db.profile ? [{ save_json: db.profile }] : [];
    if (query[0].includes('INSERT')) db.profile = JSON.parse(values[1]);
    return [];
  },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  db.profile = null;
});

async function sync(save: SaveData) {
  const response = await PUT(new Request('https://example.invalid/api/save', {
    method: 'PUT', headers: { Authorization: 'Bearer test' }, body: JSON.stringify({ save }),
  }));
  expect(response.status).toBe(200);
  expect((await response.json()).save).toEqual(db.profile);
}

it('cloud writes preserve the strongest ranks, newest outfit and old app compatibility', async () => {
  vi.stubEnv('CLERK_SECRET_KEY', 'test');
  vi.stubEnv('DATABASE_URL', 'test');
  const first: SaveData = {
    ...createDefaultSaveData(), updatedAtIso: '2026-05-01T00:00:00.000Z',
    unlockedHats: ['none', 'diner_visor'], equippedHat: 'diner_visor',
    wardrobe: { look: { uniform: 'mint' }, ranks: { diner_visor: 2, mint: 5 } },
  };
  const second: SaveData = {
    ...first, updatedAtIso: '2026-05-02T00:00:00.000Z',
    wardrobe: { look: { cape: 'satin' }, ranks: { mint: 1, satin: 2, diner_visor: 3 } },
  };
  await sync(first);
  await sync(second);
  await sync(first);
  const expected = mergeSaveData(first, second).wardrobe;
  expect(expected).toEqual({ look: { cape: 'satin' }, ranks: { mint: 5, satin: 2, diner_visor: 3 } });
  expect(db.profile?.wardrobe).toEqual(expected);
  await sync({ ...first, updatedAtIso: '2026-05-03T00:00:00.000Z', wardrobe: undefined });
  expect(db.profile?.wardrobe).toEqual(expected);
});

it('the server adds up coins from two devices exactly like the game does', async () => {
  vi.stubEnv('CLERK_SECRET_KEY', 'test');
  vi.stubEnv('DATABASE_URL', 'test');
  const start: SaveData = { ...createDefaultSaveData(), coins: 500, updatedAtIso: '2026-05-01T00:00:00.000Z' };
  const phone = noteCoins(start, { ...start, coins: 350, updatedAtIso: '2026-05-04T00:00:00.000Z' }, 'dphone');
  const tablet = noteCoins(start, { ...start, coins: 900, updatedAtIso: '2026-05-02T00:00:00.000Z' }, 'dtablet');
  await sync(phone);
  await sync(tablet);
  await sync(phone);
  expect(db.profile?.coins).toBe(750);
  expect(db.profile?.purse).toEqual(mergeSaveData(phone, tablet).purse);
  expect(mergeSaveData(phone, tablet).coins).toBe(750);
});

it('the server keeps a receipt for every amount the game can sell, and merges the starter pack once', async () => {
  vi.stubEnv('CLERK_SECRET_KEY', 'test');
  vi.stubEnv('DATABASE_URL', 'test');
  const receipts = Object.fromEntries(RECEIPT_COINS.map((coins, i) => ['r' + i, coins]));
  const phone: SaveData = { ...createDefaultSaveData(), coins: 5, receipts, styles: { owned: ['wings_angel'], worn: {} },
    updatedAtIso: '2026-05-01T00:00:00.000Z' };
  const tablet: SaveData = { ...createDefaultSaveData(), coins: 40, receipts: {}, updatedAtIso: '2026-05-02T00:00:00.000Z' };
  await sync(phone);
  await sync(tablet);
  await sync(phone);
  const merged = mergeSaveData(phone, tablet);
  expect(db.profile).toMatchObject({ coins: merged.coins, receipts, styles: { owned: ['wings_angel'] } });
  expect(merged.coins).toBe(40 + RECEIPT_COINS.reduce((sum, coins) => sum + coins, 0));
});

it('the server keeps the newest week and its best score exactly like the game does', async () => {
  vi.stubEnv('CLERK_SECRET_KEY', 'test');
  vi.stubEnv('DATABASE_URL', 'test');
  const start: SaveData = { ...createDefaultSaveData(), coins: 500 };
  const phone = { ...start, updatedAtIso: '2026-12-22T00:00:00.000Z', weekly: { week: '2026-W52', best: 5000, prize: true } };
  const tablet = { ...start, updatedAtIso: '2026-12-23T00:00:00.000Z', weekly: { week: '2026-W52', best: 7000, prize: false } };
  await sync(phone);
  await sync(tablet);
  expect(db.profile?.weekly).toEqual({ week: '2026-W52', best: 7000, prize: true });
  expect(db.profile?.weekly).toEqual(mergeSaveData(phone, tablet).weekly);
  await sync({ ...phone, weekly: { week: '2026-W53', best: 10, prize: false } });
  expect(db.profile?.weekly).toEqual({ week: '2026-W53', best: 10, prize: false });
});
