import { HATS, LEVELS, outfitLabel } from '../../data';
import { drawWaitress } from '../../renderer/characterRenderer';
import { useEffect, useRef } from 'react';
import { HAT_LIST } from '../../data';
import type { HatId, SaveData } from '../../types';
import { hasShortcutModifierKey } from '../helpers/inputMapping';

export interface HatWardrobeModalProps {
  save: SaveData;
  onBuyHat: (hatId: HatId) => void;
  onEquipHat: (hatId: HatId) => void;
  onPairHat: (hatId: HatId) => void;
  onClose: () => void;
}

function HatPreview({hat}: {hat: HatId}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const opened = performance.now();
    let last = -1000;
    let id = 0;
    const frame = (ms: number) => {
      if (ms - last >= 50) {
        last = ms;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.setTransform(1.68, 0, 0, 1.68, 96, 148);
        // Show how the fitted cap wraps around the head, with a longer
        // front view so shoppers can compare the faces at a glance.
        const phase = motion.matches ? 0 : (Math.max(0, ms - opened) / 1000) % 10;
        const facing = phase < 5.5 ? 'down' : phase < 7 ? 'right' : phase < 8.5 ? 'up' : 'left';
        drawWaitress(ctx, {
          pos: {x: 0, y: 0}, vel: {x: 0, y: 0}, speed: 0, animState: 'idle',
          facing, maxHands: 2, hands: [], queue: [], currentTask: null,
          waypoints: [], taskTimer: 0, animTimer: 0, vaultProgress: 0,
          isVaulting: false, shoeTier: 0, equippedHat: hat,
        }, motion.matches ? 0 : ms / 1000);
      }
      id = requestAnimationFrame(frame);
    };
    frame(0);
    return () => cancelAnimationFrame(id);
  }, [hat]);
  return <canvas aria-hidden="true" ref={ref} width={192} height={192} />;
}

export function HatWardrobeModal({
  save,
  onBuyHat,
  onEquipHat,
  onPairHat,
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
            Pip&apos;s Wardrobe
          </h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <div className="bank-pill bank-pill-stars">★ {save.totalStars}/{LEVELS.length * 3}</div>
            <div className="bank-pill">🪙 {save.coins.toLocaleString()}</div>
          </div>
        </div>

        <div className="modal-body">
          <div className="hat-grid">
            {HAT_LIST.map((hat) => {
              const isOwned = save.unlockedHats.includes(hat.id);
              const isEquipped = save.equippedHat === hat.id;
              const isPaired = save.pairedHat === hat.id && hat.id !== 'none';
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
                buttonLabel = isPaired && save.equippedHat !== 'none' ? 'Swap' : 'Equip';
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
                  data-paired={String(isPaired)}
                >
                  <div className="hat-card-top">
                    <span className="hat-icon-badge"><HatPreview hat={hat.id} /></span>
                    <div>
                      <div className="upgrade-card-name">{hat.name}</div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: '#6b4b3b' }}>
                        {hat.requiredStars > 0 ? `Unlocks at ${hat.requiredStars} ★` : 'Starter'}
                      </div>
                    </div>
                  </div>

                  <span className="hat-perk-pill">{isPaired ? 'Paired · ' + outfitLabel('none', hat.id) : hat.perkLabel}</span>
                  <div className="upgrade-summary">{hat.description}</div>

                  <div className="hat-actions">
                    <button
                      type="button"
                      className={`btn-enamel btn-sm ${buttonClass}`}
                      data-testid={`btn-hat-action-${hat.id}`}
                      disabled={buttonDisabled}
                      onClick={handleClick}
                    >
                      {buttonLabel}
                    </button>
                    {isOwned && !isEquipped && hat.id !== 'none' &&
                      <button type="button" className="btn-enamel btn-sm btn-gold"
                        data-testid={'btn-pair-' + hat.id} aria-pressed={isPaired}
                        title={isPaired ? 'Remove this bonus' : 'Pair for ' + outfitLabel('none', hat.id)}
                        onClick={() => onPairHat(isPaired ? 'none' : hat.id)}>
                        {isPaired ? 'Unpair' : 'Pair'}
                      </button>}
                  </div>
                </article>
              );
            })}
          </div>
        </div>

        <div className="modal-footer wardrobe-footer">
          <div aria-live="polite" data-testid="wardrobe-bonus">
            <strong>{save.pairedHat && save.pairedHat !== 'none'
              ? HATS[save.equippedHat].name + ' + ' + HATS[save.pairedHat].name
              : 'Wear one hat. Pair another for half its perks.'}</strong>
            <span>{outfitLabel(save.equippedHat, save.pairedHat)}</span>
          </div>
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
