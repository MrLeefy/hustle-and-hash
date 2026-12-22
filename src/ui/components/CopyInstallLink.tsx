import { useEffect, useState } from 'react';
import { installLink } from '../../pwa/installGate';

export function CopyInstallLink({ onCopying }: { onCopying?: (busy: boolean) => void }) {
  const link = installLink(window.location.origin);
  const [state, setState] = useState<'idle' | 'copying' | 'copied' | 'manual'>('idle');
  const compact = !!onCopying;

  // A save-retry warning can temporarily replace the whole update strip.
  useEffect(() => () => onCopying?.(false), [onCopying]);

  useEffect(() => {
    if (state !== 'copied') return;
    const timer = window.setTimeout(() => setState('idle'), 2500);
    return () => window.clearTimeout(timer);
  }, [state]);

  async function copy() {
    if (state === 'copying') return;
    onCopying?.(true);
    setState('copying');
    try {
      await navigator.clipboard.writeText(link);
      setState('copied');
      onCopying?.(false);
    } catch {
      // Some installed browsers disable the clipboard or deny permission.
      setState('manual');
    }
  }

  if (state === 'manual') {
    return (
      <div className="manual-install-link">
        <label>
          Press and hold to copy
          <input readOnly value={link} aria-label="Game install link" autoFocus
            onFocus={e => e.currentTarget.select()} onClick={e => e.currentTarget.select()} />
        </label>
        <button type="button" className={compact ? '' : 'btn-enamel btn-sm btn-teal'}
          onClick={() => { setState('idle'); onCopying?.(false); }}>Done</button>
      </div>
    );
  }

  return (
    <button type="button" className={compact ? 'copy-install' : 'copy-install btn-enamel btn-sm btn-teal'}
      data-testid="copy-install-link" onClick={copy} title={link} aria-live="polite">
      {state === 'copied' ? 'Copied!' : 'Copy install link'}
    </button>
  );
}
