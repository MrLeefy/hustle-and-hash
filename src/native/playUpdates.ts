import {
  AppUpdateAvailability as Availability, AppUpdateResultCode as Result,
  FlexibleUpdateInstallStatus as Status, type AppUpdatePlugin,
} from '@capawesome/capacitor-app-update';

type Play = Pick<AppUpdatePlugin, 'getAppUpdateInfo' | 'startFlexibleUpdate' |
  'completeFlexibleUpdate' | 'addListener'>;
type Phase = 'idle' | 'available' | 'asking' | 'downloading' | 'ready' | 'installing' | 'retry';

// One coordinator for the whole WebView. Play owns the download, including
// across a process restart. Only the menu is allowed to request installation.
export function createPlayUpdates(play: Play) {
  let phase: Phase = 'idle';
  let deferred = false;
  let checking = false;
  let revision = 0;
  const listeners = new Set<() => void>();
  const publish = (next: Phase) => {
    revision++;
    phase = next;
    listeners.forEach(fn => fn());
  };

  function status(value?: Status) {
    switch (value) {
      case Status.PENDING:
      case Status.DOWNLOADING: return publish('downloading');
      case Status.DOWNLOADED: return publish('ready');
      case Status.INSTALLING: return publish('installing');
      case Status.INSTALLED: return publish('idle');
      case Status.FAILED: return publish('retry');
      case Status.CANCELED: return later();
    }
  }

  function later() {
    deferred = true;
    publish('idle');
  }

  async function check() {
    if (checking || deferred || phase === 'asking' || phase === 'installing' || phase === 'ready') return;
    checking = true;
    const at = revision;
    try {
      const info = await play.getAppUpdateInfo();
      if (at !== revision) return;
      if (info.installStatus === Status.DOWNLOADED || info.installStatus === Status.INSTALLING ||
          info.installStatus === Status.PENDING || info.installStatus === Status.DOWNLOADING) {
        status(info.installStatus);
      } else if (info.updateAvailability === Availability.UPDATE_AVAILABLE && info.flexibleUpdateAllowed) {
        publish('available');
      } else if (info.updateAvailability === Availability.UPDATE_IN_PROGRESS) {
        publish('downloading');
      } else {
        publish('idle');
      }
    } catch {
      // Offline, no Play Store or a sideloaded build. The game remains usable.
      if (at === revision && phase !== 'retry') publish('idle');
    } finally {
      checking = false;
    }
  }

  async function accept() {
    if (deferred || phase !== 'available') return;
    publish('asking');
    const at = revision;
    try {
      const { code } = await play.startFlexibleUpdate();
      // The download event can beat the activity result on a fast connection.
      if (at !== revision) return;
      if (code === Result.CANCELED) later();
      else if (code === Result.OK) publish('downloading');
      else if (code === Result.NOT_ALLOWED || code === Result.NOT_AVAILABLE) publish('idle');
      else publish('retry');
    } catch {
      if (at === revision) publish('retry');
    }
  }

  async function install() {
    if (deferred || phase !== 'ready') return;
    publish('installing');
    try {
      await play.completeFlexibleUpdate();
    } catch {
      // Ask Play for a fresh status before offering another attempt.
      publish('retry');
    }
  }

  return {
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    snapshot: () => deferred ? 'idle' as const : phase,
    async listen() {
      try {
        await play.addListener('onFlexibleUpdateStateChange', event => status(event.installStatus));
      } catch { /* A later foreground check can still discover a finished download. */ }
    },
    check, accept, install, later,
  };
}
