import { afterEach, expect, it, vi } from 'vitest';
import { PUT } from '../../api/save';
import { mergeSaveData } from '../../src/cloud/mergeSave';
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
