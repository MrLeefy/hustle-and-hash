import { useEffect, useState } from 'react';

type Mode = 'auto' | 'portrait' | 'landscape';
type LockableScreen = ScreenOrientation & {
  lock?: (value: Exclude<Mode, 'auto'>) => Promise<void>;
};

// Orientation belongs to this device session, never to a player's cloud save.
let active: Mode = 'auto';
let enteredFullscreen = false;

export function OrientationPicker() {
  const [mode, setMode] = useState(active);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState('');

  useEffect(() => {
    function resetIfExited() {
      if (enteredFullscreen && !document.fullscreenElement) {
        enteredFullscreen = false;
        active = 'auto';
        setMode('auto');
      }
    }
    resetIfExited();
    document.addEventListener('fullscreenchange', resetIfExited);
    return () => document.removeEventListener('fullscreenchange', resetIfExited);
  }, []);

  async function choose(next: Mode) {
    const orientation = window.screen.orientation as LockableScreen | undefined;
    setHint('');
    setBusy(true);
    try {
      if (next === 'auto') {
        orientation?.unlock?.();
        if (enteredFullscreen && document.fullscreenElement) await document.exitFullscreen();
        enteredFullscreen = false;
      } else {
        if (!orientation?.lock) throw new Error('Orientation lock unavailable');
        try {
          await orientation.lock(next);
        } catch {
          if (!document.fullscreenEnabled || document.fullscreenElement) throw new Error('Cannot lock');
          await document.documentElement.requestFullscreen();
          enteredFullscreen = true;
          await orientation.lock(next);
        }
      }
      active = next;
      setMode(next);
    } catch {
      if (enteredFullscreen && document.fullscreenElement && mode === 'auto') {
        await document.exitFullscreen().catch(() => {});
        enteredFullscreen = false;
      }
      setHint('This browser controls rotation. Turn your device and the room will adjust.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="screen-picker" role="group" aria-label="Screen orientation">
      {(['auto', 'portrait', 'landscape'] as const).map(value => (
        <button key={value} type="button" aria-pressed={mode === value}
          data-testid={'btn-orientation-' + value} disabled={busy}
          className={'btn-enamel btn-sm ' + (mode === value ? 'btn-teal' : 'btn-chrome')}
          onClick={() => void choose(value)}>
          {value === 'auto' ? 'Auto' : value === 'portrait' ? 'Portrait' : 'Landscape'}
        </button>
      ))}
      <small role="status">{hint || 'Auto follows your device. Locking a view may open full screen.'}</small>
    </div>
  );
}
