import { useEffect, useSyncExternalStore } from 'react';
import { AppUpdate } from '@capawesome/capacitor-app-update';
import { createPlayUpdates } from '../../native/playUpdates';

const updates = createPlayUpdates(AppUpdate);
void updates.listen();

/** Mounted only on an unobstructed Android menu with no unsaved progress. */
export default function PlayUpdateNotice() {
  const phase = useSyncExternalStore(updates.subscribe, updates.snapshot);

  useEffect(() => {
    const check = () => { if (!document.hidden) void updates.check(); };
    const visibility = () => {
      if (document.hidden) {
        // Play has already obtained consent. Finish without interrupting a shift.
        if (updates.snapshot() === 'ready') void updates.install();
      } else check();
    };
    check();
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('online', check);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('online', check);
    };
  }, []);

  // A relaunched process no longer has the original download listener.
  useEffect(() => {
    if (phase !== 'downloading') return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void updates.check();
    }, 20000);
    return () => window.clearInterval(timer);
  }, [phase]);

  if (phase === 'idle') return null;
  const action = phase === 'ready' ? updates.install :
    phase === 'available' ? updates.accept : phase === 'retry' ? updates.check : undefined;
  const labels = {
    available: 'Update via Google Play',
    asking: 'Opening Google Play…',
    downloading: 'Downloading update…',
    ready: 'Restart & update',
    installing: 'Installing update…',
    retry: 'Check update again',
  };
  return (
    <div className="update-tab" role="group" aria-label="Google Play update" data-testid="play-update">
      <button type="button" disabled={!action} onClick={action} aria-live="polite"
        data-testid="play-update-action">{labels[phase]}</button>
      {phase !== 'asking' && phase !== 'installing' && (
        <button type="button" onClick={updates.later} data-testid="play-update-later">Later</button>
      )}
    </div>
  );
}
