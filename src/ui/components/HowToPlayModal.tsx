import { dialogFocus } from '../helpers/dialogFocus';
import { isAndroidApp, legalSite } from '../../native/platform';
import { CopyInstallLink } from './CopyInstallLink';
import { DizzyPortrait } from './WardrobePreview';
import type { HairId, HatId } from '../../types';
import { SEAT_COLOR_TOKENS } from '../../data';
import { useEffect } from 'react';
import { hasShortcutModifierKey } from '../helpers/inputMapping';

export interface HowToPlayModalProps {
  hat?: HatId;
  hair?: HairId;
  onClose: () => void;
}

export function HowToPlayModal({ onClose, hat = 'none', hair }: HowToPlayModalProps) {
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
        ref={dialogFocus} role="dialog"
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
                <h3>Seat your guests</h3>
              </div>
              <div className="service-steps" aria-hidden="true">
                <i className="step-guest" /> → <i className="step-booth" />
              </div>
              <p>
                <strong>Tap a guest, then an empty booth.</strong> One tap selects the whole group. Choose enough seats.
                Guests waiting? Tap the <strong>menu stand</strong>, then the group. They cheer up and order sooner once seated.
              </p>
            </article>

            <article className="htp-panel">
              <div className="htp-step-head">
                <span className="htp-step-num">2</span>
                <h3>Take the order</h3>
              </div>
              <div className="service-steps" aria-hidden="true">
                <i className="step-menu" /> → <i className="step-wheel" />
              </div>
              <p>
                Tap <strong>!</strong> to take an order. A paper ticket means Dizzy still has it. Tap the <strong>Order Wheel</strong> to send it to Bram. The ticket changes to food.
              </p>
            </article>

            <article className="htp-panel">
              <div className="htp-step-head">
                <span className="htp-step-num">3</span>
                <h3>Serve the food</h3>
              </div>
              <div className="service-steps" aria-hidden="true">
                <i className="step-burger" /> → <DizzyPortrait className="step-dizzy" hat={hat} hair={hair} /> → <i className="step-booth" />
              </div>
              <p>
                When the bell rings, tap the matching booth with empty hands. Dizzy picks up the plate and serves it. You can also tap plates directly.
              </p>
            </article>

            <article className="htp-panel">
              <div className="htp-step-head">
                <span className="htp-step-num">4</span>
                <h3>Collect and clear</h3>
              </div>
              <div className="service-steps" aria-hidden="true">
                <i className="step-check" /> → <i className="step-stack" /> → <i className="step-bin" />
              </div>
              <p>
                <strong>Double-tap $</strong> to collect the check and clear the plates. Tap the blue dish bin. The shift ends once all tables are clean and the last dishes are in the bin.
              </p>
            </article>
          </div>

          <div className="seat-legend">
            <strong>Match outfits to seats for bonus points and up to one heart.</strong>
            <span>Some booths start painted. Select a party to see bonus points. Reuse a matching booth to build up to 5×. Shapes stand for colors.</span>
            <div>
              {Object.values(SEAT_COLOR_TOKENS).map(token => (
                <span key={token.color}><b style={{color: token.fill}}>{token.shapeSymbol}</b> {token.color}</span>
              ))}
            </div>
          </div>
          <div className="htp-tips-bar">
            <strong>Tap the floor to walk when Dizzy is free.</strong> A job replaces the walk immediately.
            Tap Stop to clear her route and keep what she’s holding. Tap anywhere on a booth to serve from the nearer open end.
            Jobs wait their turn. On a trip to the bin or order wheel, tap another dirty booth or ready order to add it if Dizzy has room.
            Pinch to zoom, swipe to pan, or tap Fit to see the whole room.<br />
            Tap a mess or a guest’s complaint bubble to clean it. Nearby tables lose patience after 6 seconds, sooner when the floor gets cluttered.
            Only puddles cause a 3-second fall. Grip shoes help Dizzy recover. Lagoon tides halve her speed. One sweep clears nearby beach litter or saloon tumbleweeds.
            Hire a helper and upgrade it for faster cleanup. Clear the floor before closing.
          </div>
        </div>

        <div className="modal-footer help-footer">
          <button
            type="button"
            className="btn-enamel btn-cherry"
            data-testid="btn-close-how-to-play"
            onClick={onClose}
          >
            Got it. Let&apos;s serve!
          </button>
          {!isAndroidApp && <CopyInstallLink />}
          <span className="help-legal">
            <a href={legalSite + '/privacy.html'} target="_blank" rel="noreferrer">Privacy</a>
            <a href={legalSite + '/terms.html'} target="_blank" rel="noreferrer">Terms</a>
          </span>
        </div>
      </div>
    </div>
  );
}
