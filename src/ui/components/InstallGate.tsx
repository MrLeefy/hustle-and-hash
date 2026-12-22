import { dialogFocus } from '../helpers/dialogFocus';
import { CopyInstallLink } from './CopyInstallLink';
import { useEffect, useSyncExternalStore } from 'react';
import {
  detectInstallPlatform,
  isStandaloneDisplay,
} from '../../pwa/installGate';
import {
  getInstallSnapshot,
  promptInstall,
  subscribeInstall,
} from '../../pwa/installManager';

export interface InstallGateProps {
  /** Called when the gate should go away (dismissed, installed or already standalone). */
  onContinue: (reason: 'dismissed' | 'installed') => void;
}

/** Full-screen first-launch "Install the app" screen. Always skippable. */
export function InstallGate({ onContinue }: InstallGateProps) {
  const install = useSyncExternalStore(subscribeInstall, getInstallSnapshot, getInstallSnapshot);
  const platform = detectInstallPlatform(
    navigator.userAgent,
    navigator.maxTouchPoints,
    install.canPrompt,
  );

  // Auto-continue once the app is installed or the page is running as an installed app.
  useEffect(() => {
    if (install.installed) {
      onContinue('installed');
      return;
    }
    const mql = window.matchMedia?.('(display-mode: standalone)');
    const onChange = () => {
      if (isStandaloneDisplay(window)) onContinue('installed');
    };
    mql?.addEventListener?.('change', onChange);
    return () => mql?.removeEventListener?.('change', onChange);
  }, [install.installed, onContinue]);

  return (
    <div className="install-gate" data-testid="install-gate" ref={dialogFocus} role="dialog" aria-modal="true" aria-label="Install Dizzys Diner">
      <div className="install-gate-card">
        <img className="install-gate-logo" src="/art/logo.webp" alt="" width={180} height={120} />
        <h1 className="install-gate-title">DIZZYS DINER</h1>
        <p className="install-gate-sub">
          Install the game for a full-screen experience that plays offline, right from your home screen.
        </p>

        {install.canPrompt ? (
          <button
            type="button"
            className="btn-enamel btn-cherry install-gate-cta"
            data-testid="btn-install-app"
            onClick={() => {
              void promptInstall();
            }}
          >
            ★ Install Dizzys Diner
          </button>
        ) : platform === 'ios' ? (
          <ol className="install-gate-steps" data-testid="install-steps-ios">
            <li>
              Tap the <strong>Share</strong> button <span aria-hidden="true">⬆️</span> in Safari
            </li>
            <li>
              Choose <strong>“Add to Home Screen”</strong>
            </li>
            <li>Open Dizzys Diner from your home screen</li>
          </ol>
        ) : (
          <ol className="install-gate-steps" data-testid="install-steps-generic">
            <li>
              Open your browser menu <span aria-hidden="true">⋮</span>
            </li>
            <li>
              Choose <strong>“Install app”</strong> (or <strong>“Install Dizzys Diner”</strong>)
            </li>
            <li>Launch it from your apps or home screen</li>
          </ol>
        )}

        <button
          type="button"
          className="btn-enamel btn-sm btn-chrome install-gate-skip"
          data-testid="btn-install-dismiss"
          onClick={() => onContinue('dismissed')}
        >
          Play in browser for now
        </button>
        <CopyInstallLink />
      </div>
    </div>
  );
}
