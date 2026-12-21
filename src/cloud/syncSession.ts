import type { SaveData } from '../types';
import { areSavesEquivalent, mergeSaveData } from './mergeSave';

export interface PendingSave {
  save: SaveData;
  forceOverwrite: boolean;
}

interface SyncOptions {
  local: () => SaveData;
  apply: (save: SaveData) => void;
  request: (signal: AbortSignal, write?: PendingSave) => Promise<{ save: SaveData | null; updatedAt?: string | null }>;
  synced: (updatedAt: string | null) => void;
}

// One session per signed-in account. A purchase or shift reward can land
// while a request is in flight. Never acknowledge a newer edit with an
// older response, or let a previous account write back after sign-out.
export function createSyncSession({ local, apply, request, synced }: SyncOptions) {
  const controller = new AbortController();
  const { signal } = controller;
  let pending: PendingSave | undefined;
  let running: Promise<void> | undefined;

  function queue(save: SaveData, forceOverwrite = false) {
    if (!signal.aborted) pending = { save, forceOverwrite: forceOverwrite || !!pending?.forceOverwrite };
  }

  async function transfer() {
    if (!pending) {
      const remote = await request(signal);
      if (signal.aborted) return;
      // A reset made during the read must supersede the remote profile.
      if (!pendingReset()) {
        const current = local();
        const merged = remote.save ? mergeSaveData(current, remote.save) : current;
        if (!areSavesEquivalent(current, merged)) apply(merged);
        if (remote.save && areSavesEquivalent(merged, remote.save)) {
          pending = undefined;
          synced(remote.updatedAt ?? null);
          return;
        }
        queue(merged);
      }
    }
    while (pending && !signal.aborted) {
      const write = pending;
      // Keep the pending write on failure. The next sync retries the latest
      // snapshot, including edits made while waiting for this response.
      const reply = await request(signal, write);
      if (signal.aborted) return;
      if (pending !== write) continue;
      pending = undefined;
      const current = local();
      if (reply.save && areSavesEquivalent(current, write.save) &&
          !areSavesEquivalent(current, reply.save)) apply(reply.save);
      synced(reply.updatedAt ?? null);
    }
  }

  function pendingReset() { return pending?.forceOverwrite; }

  function sync() {
    if (signal.aborted) return Promise.resolve();
    running ??= transfer().finally(() => { running = undefined; });
    return running;
  }
  return { queue, sync, close: () => controller.abort() };
}
