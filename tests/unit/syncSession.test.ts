import { describe, expect, it, vi } from 'vitest';
import { createSyncSession, type PendingSave } from '../../src/cloud/syncSession';
import { createDefaultSaveData } from '../../src/storage';
import type { SaveData } from '../../src/types';

function fixture() {
  let current = createDefaultSaveData();
  const requests: Array<{ write?: PendingSave; reply: (save: SaveData | null) => void; fail: () => void }> = [];
  const apply = vi.fn((save: SaveData) => { current = save; });
  const synced = vi.fn();
  const session = createSyncSession({
    local: () => current,
    apply, synced,
    request: (_, write) => new Promise((resolve, reject) => {
      requests.push({ write, reply: save => resolve({ save }), fail: () => reject(new Error('offline')) });
    }),
  });
  function edit(coins: number, force = false) {
    current = { ...current, coins };
    session.queue(current, force);
    return current;
  }
  return { session, edit, requests, synced, apply };
}

describe('Cloud sync across interruptions', () => {
  it('serializes a second purchase and a reward behind a slow upload', async () => {
    const { session, edit, requests, synced, apply } = fixture();
    const first = edit(1400);
    const flush = session.sync();
    edit(1040);
    const last = edit(1215);
    expect(session.sync()).toBe(flush);
    expect(requests).toHaveLength(1);
    requests[0].reply(first);
    await Promise.resolve();
    expect(requests[1].write?.save).toBe(last);
    expect(apply).not.toHaveBeenCalled();
    requests[1].reply(last);
    await flush;
    expect(synced).toHaveBeenCalledTimes(1);
  });

  it('retries the latest edit after a failed upload', async () => {
    const { session, edit, requests } = fixture();
    edit(950);
    const first = session.sync();
    const latest = edit(800);
    requests[0].fail();
    await expect(first).rejects.toThrow('offline');
    const retry = session.sync();
    expect(requests[1].write?.save).toBe(latest);
    requests[1].reply(latest);
    await retry;
  });

  it('honors a reset followed by an edit during a pending cloud read', async () => {
    const { session, edit, requests, apply } = fixture();
    const sync = session.sync();
    edit(0, true);
    const latest = edit(50);
    requests[0].reply({ ...createDefaultSaveData(), coins: 8000 });
    await Promise.resolve();
    expect(requests[1].write).toEqual({ save: latest, forceOverwrite: true });
    requests[1].reply(latest);
    await sync;
    expect(apply).not.toHaveBeenCalled();
  });

  it.each(['read', 'write'])('ignores a late %s after sign-out', async operation => {
    const { session, edit, requests, apply, synced } = fixture();
    if (operation === 'write') edit(175);
    const sync = session.sync();
    session.close();
    requests[0].reply({ ...createDefaultSaveData(), coins: 9500 });
    await sync;
    expect(apply).not.toHaveBeenCalled();
    expect(synced).not.toHaveBeenCalled();
  });
});
