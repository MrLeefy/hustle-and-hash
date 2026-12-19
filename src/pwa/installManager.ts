// Captures the browser's `beforeinstallprompt` event as early as possible and exposes
// a tiny external store (useSyncExternalStore-friendly) for the install UI.

export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform?: string }>;
}

export interface InstallSnapshot {
  readonly canPrompt: boolean;
  readonly installed: boolean;
}

let deferred: BeforeInstallPromptEvent | null = null;
let snapshot: InstallSnapshot = { canPrompt: false, installed: false };
const listeners = new Set<() => void>();
let initialized = false;

function publish(next: InstallSnapshot): void {
  if (next.canPrompt === snapshot.canPrompt && next.installed === snapshot.installed) return;
  snapshot = next;
  for (const fn of Array.from(listeners)) fn();
}

export function initInstallCapture(win: Window = window): void {
  if (initialized) return;
  initialized = true;
  win.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    publish({ canPrompt: true, installed: snapshot.installed });
  });
  win.addEventListener('appinstalled', () => {
    deferred = null;
    publish({ canPrompt: false, installed: true });
  });
}

export function getInstallSnapshot(): InstallSnapshot {
  return snapshot;
}

export function subscribeInstall(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Shows the native install dialog. Resolves 'unavailable' when no prompt was captured. */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const evt = deferred;
  if (!evt) return 'unavailable';
  deferred = null;
  publish({ canPrompt: false, installed: snapshot.installed });
  try {
    await evt.prompt();
    const choice = await evt.userChoice;
    if (choice.outcome === 'accepted') {
      publish({ canPrompt: false, installed: true });
    }
    return choice.outcome;
  } catch {
    return 'dismissed';
  }
}
