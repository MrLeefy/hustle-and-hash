import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { subscribeUpdates, updateReady } from '../../pwa/updates';

export function UpdateNotice({ prepare }: { prepare?: () => boolean }) {
  const ready = useSyncExternalStore(subscribeUpdates, updateReady);
  const [deferred, defer] = useState(false);
  const [seconds, setSeconds] = useState(12);
  const [failed, setFailed] = useState(false);
  const applying = useRef(false);
  const visible = ready && !deferred;
  const auto = visible && !!prepare && !failed;

  useEffect(() => {
    if (!auto) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setSeconds(n => Math.max(0, n - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [auto]);

  function update() {
    if (applying.current) return;
    if (prepare && !prepare()) {
      setFailed(true);
      return;
    }
    applying.current = true;
    window.location.reload();
  }

  useEffect(() => {
    if (auto && seconds === 0) update();
  }, [auto, seconds]);

  if (!visible) return null;
  return (
    <div className="update-tab" data-testid="update-notice" role="group" aria-label="Game update ready">
      <button type="button" onClick={update} data-testid="update-now">
        {failed ? 'Save failed · Retry' : prepare ? 'Save & update · ' + seconds + 's' : 'Update ready'}
      </button>
      <button type="button" onClick={() => defer(true)} data-testid="update-later">Later</button>
    </div>
  );
}
