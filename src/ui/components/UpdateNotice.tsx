import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { deferUpdate, subscribeUpdates, updateReady } from '../../pwa/updates';
import { CopyInstallLink } from './CopyInstallLink';

export function UpdateNotice({ prepare, retrySave }: { prepare?: () => boolean; retrySave?: () => void }) {
  const ready = useSyncExternalStore(subscribeUpdates, updateReady);
  const [seconds, setSeconds] = useState(12);
  const [failed, setFailed] = useState(false);
  const [copying, setCopying] = useState(false);
  const applying = useRef(false);
  const auto = ready && !!prepare && !failed && !retrySave && !copying;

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

  if (retrySave) {
    return (
      <div className="update-tab" role="alert">
        <button type="button" data-testid="retry-save" onClick={retrySave}>
          Device save failed · Retry
        </button>
      </div>
    );
  }
  if (!ready) return null;
  return (
    <div className="update-tab" data-testid="update-notice" role="group" aria-label="Game update ready">
      <button type="button" onClick={update} data-testid="update-now">
        {failed ? 'Save failed · Retry' : prepare ? 'Save & update · ' + seconds + 's' : 'Update ready'}
      </button>
      <button type="button" onClick={() => {
        deferUpdate();
        setSeconds(12);
        setFailed(false);
      }} data-testid="update-later">Later</button>
      <CopyInstallLink onCopying={setCopying} />
    </div>
  );
}
