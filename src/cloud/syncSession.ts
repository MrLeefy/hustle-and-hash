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
  let signingOut: Promise<void> | undefined;
  let erasing = false;

  function queue(save: SaveData, forceOverwrite = false) {
    if (!signal.aborted) pending = { save, forceOverwrite: forceOverwrite || !!pending?.forceOverwrite };
  }

  async function transfer() {
    // An open PWA can receive a newer profile from another tab without
    // queuing a write here. Reconcile before replaying any old edit,
    // especially a forced reset that failed while offline.
    if (pending && !areSavesEquivalent(pending.save, local())) pending = undefined;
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
    while (pending && !signal.aborted && !erasing) {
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
    if (signal.aborted || erasing) return Promise.resolve();
    running ??= transfer().finally(() => { running = undefined; });
    return running;
  }
  function signOut(endAccount: () => Promise<void>) {
    if (signal.aborted) return Promise.resolve();
    // Keep this account's queue usable if the identity provider rejects
    // sign-out. An actual account change still aborts via close().
    signingOut ??= endAccount()
      .then(() => controller.abort())
      .finally(() => { signingOut = undefined; });
    return signingOut;
  }
  // An upload still on its way could bring a career back after it was
  // deleted. Let it land first, and start no other until this is settled.
  async function erase(eraseAccount: () => Promise<void>) {
    if (signal.aborted || erasing) return;
    erasing = true;
    try {
      await running?.catch(() => {});
      await eraseAccount();
      controller.abort();
    } finally { erasing = false; }
  }
  const flush = () => pending || running ? sync() : Promise.resolve();
  return { queue, sync, flush, signOut, erase, close: () => controller.abort() };
}
