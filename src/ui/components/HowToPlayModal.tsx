import { useEffect } from 'react';
import { hasShortcutModifierKey } from '../helpers/inputMapping';

export interface HowToPlayModalProps {
  onClose: () => void;
}

export function HowToPlayModal({ onClose }: HowToPlayModalProps) {
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (hasShortcutModifierKey(event)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop modal-backdrop-top" role="presentation" onClick={onClose}>
      <div
        className="modal-panel"
        style={{ ['--modal-max-w' as string]: '720px' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="htp-heading"
        data-testid="modal-how-to-play"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="htp-heading" className="modal-title">
            How to Run the Diner
          </h2>
          <span className="vip-tag">100% Table-Side Service</span>
        </div>

        <div className="modal-body">
          <div className="htp-grid">
            <article className="htp-panel">
              <div className="htp-step-head">
                <span className="htp-step-num">1</span>
                <h3>Seat &amp; Color-Match Booths</h3>
              </div>
              <div className="service-steps" aria-hidden="true">
                <i className="step-guest" /> → <i className="step-booth" />
              </div>
              <p>
                <strong>Drag-and-Drop</strong> waiting parties onto booths OR <strong>Tap party → Tap booth</strong>.
                Match outfit colors (◆ ● ▲ ★ ■) to booth seats to build huge <strong>Color Chains</strong> and restore +1 heart!
              </p>
            </article>

            <article className="htp-panel">
              <div className="htp-step-head">
                <span className="htp-step-num">2</span>
                <h3>Take Orders &amp; Spin Order Wheel</h3>
              </div>
              <div className="service-steps" aria-hidden="true">
                <i className="step-menu" /> → <i className="step-wheel" />
              </div>
              <p>
                Tap tables waving <strong>!</strong> to collect order tickets, then tap Chef Bram&apos;s{' '}
                <strong>Chrome Order Wheel</strong> (or tap any ready plate to auto-drop tickets). Chef Bram cooks behind the pass with zero burning!
              </p>
            </article>

            <article className="htp-panel">
              <div className="htp-step-head">
                <span className="htp-step-num">3</span>
                <h3>Bring Hot Plates Straight to Tables</h3>
              </div>
              <div className="service-steps" aria-hidden="true">
                <i className="step-burger" /> → <i className="step-pip" /> → <i className="step-booth" />
              </div>
              <p>
                When the service bell rings, tap the numbered plate on Chef Bram&apos;s pass and tap the matching booth — Pip carries hot dishes{' '}
                <strong>directly out to seated guests</strong>.
              </p>
            </article>

            <article className="htp-panel">
              <div className="htp-step-head">
                <span className="htp-step-num">4</span>
                <h3>Check, Double-Tap Bus &amp; Chain!</h3>
              </div>
              <div className="service-steps" aria-hidden="true">
                <i className="step-check" /> → <i className="step-stack" /> → <i className="step-bin" />
              </div>
              <p>
                <strong>Double-tap</strong> any <strong>$</strong> table to collect the check AND bus dishes in one trip! Repeat the same
                service step (Order, Serve, Check, Bus) in a row to chain up to <strong>×5</strong>. Don&apos;t lose 5 walkouts!
              </p>
            </article>
          </div>

          <div className="htp-tips-bar">
            <strong>Pro Shortcuts &amp; Helpers:</strong> Use <strong>Coffee</strong> for seated hearts (and Fizz Malone!),{' '}
            <strong>Podium Menus</strong> for waiting guests (cures gloomy Mopsy), <strong>Jukebox</strong> for the waiting line only
            (watch out for Marlowe!), and tap <strong>Jinx / Paparazzi / Boss Attacks</strong> immediately without breaking your queue.
            Pinch, scroll or tap Zoom for a closer view. Drag the floor or use arrow keys to pan. Tap Fit or press 0 for the whole room.{' '}
            Desktop keys: <code>1–5</code> select queue · <code>Space/Esc</code> pause · <code>Backspace</code> clear queue · <code>M</code> mute.
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="btn-enamel btn-cherry"
            data-testid="btn-close-how-to-play"
            onClick={onClose}
          >
            Got It — Let&apos;s Dash!
          </button>
        </div>
      </div>
    </div>
  );
}
