import { useEffect } from 'react';
import { HAT_LIST } from '../../data';
import type { HatId, SaveData } from '../../types';
import { hasShortcutModifierKey } from '../helpers/inputMapping';

export interface HatWardrobeModalProps {
  save: SaveData;
  onBuyHat: (hatId: HatId) => void;
  onEquipHat: (hatId: HatId) => void;
  onClose: () => void;
}

function renderHatGlyph(hatId: HatId) {
  switch (hatId) {
    case 'diner_visor':
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <path d="M5 20 Q18 8 31 20 Z" fill="#1FA2A8" stroke="#2B1D17" strokeWidth="2.4" />
          <path d="M4 21 Q18 27 32 21" fill="#FFF8E7" stroke="#2B1D17" strokeWidth="2.4" />
        </svg>
      );
    case 'red_bandanna':
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <path d="M6 21 Q18 11 30 21 Q18 26 6 21 Z" fill="#E63946" stroke="#2B1D17" strokeWidth="2.4" />
          <circle cx="29" cy="18" r="3.5" fill="#E63946" stroke="#2B1D17" strokeWidth="2" />
        </svg>
      );
    case 'coffee_beanie':
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <path d="M8 23 C8 11, 28 11, 28 23 Z" fill="#8B5A2B" stroke="#2B1D17" strokeWidth="2.4" />
          <rect x="6" y="21" width="24" height="6" rx="3" fill="#FFF8E7" stroke="#2B1D17" strokeWidth="2.2" />
        </svg>
      );
    case 'sailor_cap':
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <ellipse cx="18" cy="18" rx="13" ry="8" fill="#FFFFFF" stroke="#2B1D17" strokeWidth="2.4" />
          <rect x="9" y="21" width="18" height="5" rx="2" fill="#2577E8" stroke="#2B1D17" strokeWidth="2" />
        </svg>
      );
    case 'astro_helmet':
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <circle cx="18" cy="19" r="11" fill="#A5E7F5" stroke="#2B1D17" strokeWidth="2.4" />
          <path d="M12 15 Q18 10 24 15" fill="none" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );
    case 'golden_crown':
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <path
            d="M6 25 L8 12 L15 18 L18 9 L21 18 L28 12 L30 25 Z"
            fill="#FFB703"
            stroke="#2B1D17"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
          <circle cx="18" cy="18" r="10" fill="#9C4221" stroke="#2B1D17" strokeWidth="2.4" />
          <circle cx="27" cy="13" r="4" fill="#E63946" stroke="#2B1D17" strokeWidth="2" />
        </svg>
      );
  }
}

export function HatWardrobeModal({
  save,
  onBuyHat,
  onEquipHat,
  onClose,
}: HatWardrobeModalProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (hasShortcutModifierKey(event)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="modal-backdrop modal-backdrop-top" role="presentation" onClick={onClose}>
      <div
        className="modal-panel catalog-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hats-heading"
        data-testid="modal-hat-wardrobe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="hats-heading" className="modal-title">
            Pip&apos;s Collectible Hat Wardrobe
          </h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <div className="bank-pill bank-pill-stars">★ {save.totalStars}/45</div>
            <div className="bank-pill">🪙 {save.coins.toLocaleString()}</div>
          </div>
        </div>

        <div className="modal-body">
          <div className="hat-grid">
            {HAT_LIST.map((hat) => {
              const isOwned = save.unlockedHats.includes(hat.id);
              const isEquipped = save.equippedHat === hat.id;
              const meetsStars = save.totalStars >= hat.requiredStars;
              const canAfford = save.coins >= hat.costCoins;

              let buttonLabel: string;
              let buttonDisabled = false;
              let buttonClass = 'btn-teal';
              let handleClick = () => {};

              if (isEquipped) {
                buttonLabel = 'Equipped';
                buttonDisabled = true;
                buttonClass = 'btn-gold';
              } else if (isOwned) {
                buttonLabel = 'Equip';
                buttonDisabled = false;
                buttonClass = 'btn-teal';
                handleClick = () => onEquipHat(hat.id);
              } else if (!meetsStars) {
                buttonLabel = `Need ${hat.requiredStars} ★`;
                buttonDisabled = true;
                buttonClass = 'btn-chrome';
              } else if (canAfford) {
                buttonLabel = `Buy (${hat.costCoins} 🪙)`;
                buttonDisabled = false;
                buttonClass = 'btn-green';
                handleClick = () => onBuyHat(hat.id);
              } else {
                buttonLabel = `${hat.costCoins} 🪙`;
                buttonDisabled = true;
                buttonClass = 'btn-chrome';
              }

              return (
                <article
                  key={hat.id}
                  className="hat-card"
                  data-testid={`hat-card-${hat.id}`}
                  data-owned={String(isOwned)}
                  data-equipped={String(isEquipped)}
                >
                  <div className="hat-card-top">
                    <span className="hat-icon-badge">{renderHatGlyph(hat.id)}</span>
                    <div>
                      <div className="upgrade-card-name">{hat.name}</div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: '#6b4b3b' }}>
                        {hat.requiredStars > 0 ? `Unlocks at ${hat.requiredStars} ★` : 'Starter'}
                      </div>
                    </div>
                  </div>

                  <span className="hat-perk-pill">{hat.perkLabel}</span>
                  <div className="upgrade-summary">{hat.description}</div>

                  <button
                    type="button"
                    style={{ marginTop: 'auto' }}
                    className={`btn-enamel btn-sm ${buttonClass}`}
                    data-testid={`btn-hat-action-${hat.id}`}
                    disabled={buttonDisabled}
                    onClick={handleClick}
                  >
                    {buttonLabel}
                  </button>
                </article>
              );
            })}
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="btn-enamel btn-cherry"
            data-testid="btn-close-hats"
            onClick={onClose}
          >
            Close Wardrobe
          </button>
        </div>
      </div>
    </div>
  );
}
