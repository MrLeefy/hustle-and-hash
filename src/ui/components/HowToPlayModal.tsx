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
            How to Run the Diner (2014 Classic)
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
              <svg viewBox="0 0 220 68" width="100%" height="56" aria-hidden="true">
                <rect x="6" y="8" width="208" height="52" rx="10" fill="#F6EAD5" stroke="#2B1D17" strokeWidth="2.5" />
                <circle cx="42" cy="34" r="14" fill="#E63946" stroke="#2B1D17" strokeWidth="2.5" />
                <text x="42" y="39" textAnchor="middle" fill="#FFF" fontSize="12" fontWeight="900">◆</text>
                <path d="M64 34 L124 34" stroke="#2B1D17" strokeWidth="3" strokeDasharray="5 4" />
                <polygon points="124,28 136,34 124,40" fill="#2B1D17" />
                <rect x="142" y="16" width="58" height="36" rx="8" fill="#E63946" stroke="#2B1D17" strokeWidth="2.5" />
                <rect x="155" y="21" width="32" height="26" rx="4" fill="#FFF8E7" stroke="#2B1D17" strokeWidth="2" />
              </svg>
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
              <svg viewBox="0 0 220 68" width="100%" height="56" aria-hidden="true">
                <rect x="6" y="8" width="208" height="52" rx="10" fill="#E7F6F5" stroke="#2B1D17" strokeWidth="2.5" />
                <rect x="20" y="18" width="36" height="32" rx="6" fill="#FFFDF7" stroke="#2B1D17" strokeWidth="2.5" />
                <text x="38" y="40" textAnchor="middle" fill="#E63946" fontSize="20" fontWeight="900">!</text>
                <path d="M64 34 L104 34" stroke="#2B1D17" strokeWidth="3" />
                <polygon points="104,28 114,34 104,40" fill="#2B1D17" />
                <circle cx="146" cy="34" r="18" fill="#DCE4E8" stroke="#2B1D17" strokeWidth="2.5" />
                <circle cx="146" cy="34" r="5" fill="#1FA2A8" stroke="#2B1D17" strokeWidth="2" />
                <rect x="176" y="20" width="26" height="28" rx="5" fill="#FF7043" stroke="#2B1D17" strokeWidth="2.5" />
              </svg>
              <p>
                Tap tables waving <strong>!</strong> to collect order tickets, then tap Cookie&apos;s{' '}
                <strong>Chrome Order Wheel</strong> (or tap any ready plate to auto-drop tickets). Cookie cooks behind the pass with zero burning!
              </p>
            </article>

            <article className="htp-panel">
              <div className="htp-step-head">
                <span className="htp-step-num">3</span>
                <h3>Bring Hot Plates Straight to Tables</h3>
              </div>
              <svg viewBox="0 0 220 68" width="100%" height="56" aria-hidden="true">
                <rect x="6" y="8" width="208" height="52" rx="10" fill="#FFF5DC" stroke="#2B1D17" strokeWidth="2.5" />
                <circle cx="48" cy="36" r="16" fill="#FFFFFF" stroke="#2B1D17" strokeWidth="2.5" />
                <circle cx="48" cy="36" r="9" fill="#FFB703" stroke="#2B1D17" strokeWidth="2" />
                <text x="48" y="40" textAnchor="middle" fill="#2B1D17" fontSize="11" fontWeight="900">#1</text>
                <path d="M72 34 L126 34" stroke="#2B1D17" strokeWidth="3" />
                <polygon points="126,28 138,34 126,40" fill="#2B1D17" />
                <rect x="144" y="18" width="56" height="32" rx="7" fill="#2EB85C" stroke="#2B1D17" strokeWidth="2.5" />
                <text x="172" y="39" textAnchor="middle" fill="#FFF" fontSize="13" fontWeight="900">T#1</text>
              </svg>
              <p>
                When the service bell rings, tap the numbered plate on Cookie&apos;s pass and tap the matching booth — Flo carries hot dishes{' '}
                <strong>directly out to seated guests</strong>.
              </p>
            </article>

            <article className="htp-panel">
              <div className="htp-step-head">
                <span className="htp-step-num">4</span>
                <h3>Check, Double-Tap Bus &amp; Chain!</h3>
              </div>
              <svg viewBox="0 0 220 68" width="100%" height="56" aria-hidden="true">
                <rect x="6" y="8" width="208" height="52" rx="10" fill="#EAF9EE" stroke="#2B1D17" strokeWidth="2.5" />
                <rect x="20" y="18" width="44" height="32" rx="7" fill="#2EB85C" stroke="#2B1D17" strokeWidth="2.5" />
                <text x="42" y="40" textAnchor="middle" fill="#FFF" fontSize="18" fontWeight="900">$</text>
                <text x="86" y="40" textAnchor="middle" fill="#2B1D17" fontSize="16" fontWeight="900">×2</text>
                <rect x="108" y="16" width="92" height="36" rx="9" fill="#FFB703" stroke="#2B1D17" strokeWidth="2.5" />
                <text x="154" y="39" textAnchor="middle" fill="#2B1D17" fontSize="13" fontWeight="900">COMBO ×5!</text>
              </svg>
              <p>
                <strong>Double-tap</strong> any <strong>$</strong> table to collect the check AND bus dishes in one trip! Repeat the same
                service step (Order, Serve, Check, Bus) in a row to chain up to <strong>×5</strong>. Don&apos;t lose 5 walkouts!
              </p>
            </article>
          </div>

          <div className="htp-tips-bar">
            <strong>Pro Shortcuts &amp; Helpers:</strong> Use <strong>Coffee</strong> for seated hearts (and Shakes McGee!),{' '}
            <strong>Podium Menus</strong> for waiting guests (cures gloomy Hennui), <strong>Jukebox</strong> for the waiting line only
            (watch out for Kingston!), and tap <strong>Skip / Paparazzi / Boss Attacks</strong> immediately without breaking your queue.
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
