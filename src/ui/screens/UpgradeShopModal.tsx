import { Coin } from '../components/Coin';
import { dialogFocus } from '../helpers/dialogFocus';
import { useEffect, useState } from 'react';
import {
  DECOR_LIST,
  MAIN_DISHES_BY_VENUE,
  UPGRADE_LIST,
  VENUE_LIST,
  VENUES,
  getUpgradeDisplayName,
} from '../../data';
import type { DecorId, SaveData, UpgradeId, UpgradeTierEffect, VenueId } from '../../types';
import { hasShortcutModifierKey } from '../helpers/inputMapping';
import { isVenueUnlocked } from '../helpers/shiftFlow';

export interface UpgradeShopModalProps {
  save: SaveData;
  initialVenueId: VenueId;
  onBuyUpgrade: (venueId: VenueId, upgradeId: UpgradeId, displayedTier: number) => void;
  onSelectDecor: (venueId: VenueId, decorId: DecorId) => void;
  /** Only while the store has real prices to show. */
  onGetCoins?: (venueId: VenueId) => void;
  onClose: () => void;
}

const equipmentIcons = {
  coffee_machine: 0, stove_grill: 1, pass_heat_lamp: 2, waitress_shoes: 3, host_podium: 4,
  jukebox: 5, plush_booths: 6, dish_bin: 7, venue_helper: 8, snack_counter: 9,
};

// Show the actual menu range for this venue, independent of temporary hat bonuses.
function upgradeSummary(tier: UpgradeTierEffect, venueId: VenueId): string {
  const { cookSpeedMult, stoveSlots } = tier.statDelta;
  if (tier.statDelta.active === 1) return venueId === 'moonbase_malt'
    ? 'Permanent hire. Shields rockets first and mops between alerts.'
    : 'Permanent hire. Automatically scrubs each spill in 1 second.';
  if (!cookSpeedMult) return tier.summary;
  const times = MAIN_DISHES_BY_VENUE[venueId].map((dish) =>
    Math.round((dish.cookTimeSec / cookSpeedMult) * 10) / 10,
  );
  return `${stoveSlots} burners · ${Math.min(...times)}–${Math.max(...times)}s per dish`;
}

export function UpgradeShopModal({
  save,
  initialVenueId,
  onBuyUpgrade,
  onSelectDecor,
  onGetCoins,
  onClose,
}: UpgradeShopModalProps) {
  const safeInitial = isVenueUnlocked(save, initialVenueId) ? initialVenueId : 'hustle_hash';
  const [shopVenueId, setShopVenueId] = useState<VenueId>(safeInitial);

  useEffect(() => {
    if (!isVenueUnlocked(save, shopVenueId)) {
      setShopVenueId('hustle_hash');
    }
  }, [save, shopVenueId]);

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

  const activeUpgrades = UPGRADE_LIST.filter((cfg) => cfg.availableVenues.includes(shopVenueId));
  const venueUpgradeTiers = save.upgradesByVenue[shopVenueId];
  const venueDecor = save.decorByVenue[shopVenueId];
  const outOfReach = activeUpgrades.some(cfg => save.coins < (cfg.tiers[(venueUpgradeTiers[cfg.id] ?? 0) + 1]?.costCoins ?? 0)) ||
    DECOR_LIST.some(decor => !save.ownedDecor.includes(decor.id) && save.coins < decor.costCoins);

  return (
    <div className="modal-backdrop modal-backdrop-top" role="presentation" onClick={onClose}>
      <div
        className="modal-panel catalog-panel"
        ref={dialogFocus} role="dialog"
        aria-modal="true"
        aria-labelledby="shop-heading"
        data-testid="modal-upgrade-shop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h2 id="shop-heading" className="modal-title">
              Diner Shop
            </h2>
          </div>
          <div
            className="bank-pill"
            data-testid="shop-coin-bank"
            data-coins={save.coins}
          >
            <Coin />
            <span>{save.coins.toLocaleString()}</span>
          </div>
          {onGetCoins && outOfReach && (
            <button type="button" className="btn-enamel btn-green btn-sm" data-testid="btn-shop-get-coins"
              onClick={() => onGetCoins(shopVenueId)}>Get coins</button>
          )}
        </div>

        <div className="modal-body">
          <div className="shop-venue-pills" role="tablist" aria-label="Shop venue selector">
            {VENUE_LIST.map((venue) => {
              const unlocked = isVenueUnlocked(save, venue.id);
              const selected = venue.id === shopVenueId;
              return (
                <button
                  key={venue.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  disabled={!unlocked}
                  className={`btn-enamel btn-sm ${selected ? 'btn-gold' : 'btn-chrome'}`}
                  onClick={() => setShopVenueId(venue.id)}
                >
                  {!unlocked ? '🔒 ' : ''}
                  {venue.name}
                </button>
              );
            })}
          </div>

          <h3 className="section-heading">
            <span>{VENUES[shopVenueId].name} Upgrades</span>
            <span style={{ fontSize: 12, color: '#5c4134' }}>
              You’ll see each one in the diner.
            </span>
          </h3>

          <div className="upgrade-grid">
            {activeUpgrades.map((cfg) => {
              const currentTier = venueUpgradeTiers[cfg.id] ?? 0;
              const isMaxed = currentTier >= cfg.maxTier;
              const curEffect = cfg.tiers[Math.min(currentTier, cfg.tiers.length - 1)];
              const nextEffect = !isMaxed ? cfg.tiers[currentTier + 1] : null;
              const canAfford = nextEffect ? save.coins >= nextEffect.costCoins : false;
              const displayName = getUpgradeDisplayName(cfg.id, shopVenueId);
              const isHelper = cfg.id === 'venue_helper';

              return (
                <article
                  key={cfg.id}
                  className="upgrade-card"
                  data-testid={`upgrade-card-${cfg.id}`}
                  data-tier={currentTier}
                  data-max-tier={cfg.maxTier}
                >
                  <div className="upgrade-card-head">
                    <span className="equipment-preview" aria-hidden="true" style={{
                      backgroundPosition: (equipmentIcons[cfg.id] % 4) * 100 / 3 + '% ' +
                        Math.floor(equipmentIcons[cfg.id] / 4) * 100 / 3 + '%',
                    }} />
                    <span className="upgrade-card-name">{displayName}</span>
                    <div className="tier-pips" aria-label={`Tier ${currentTier} of ${cfg.maxTier}`}>
                      {Array.from({ length: cfg.maxTier }, (_, idx) => (
                        <span
                          key={idx}
                          className={`tier-pip ${idx < currentTier ? 'tier-pip-filled' : ''}`}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="upgrade-summary">
                    <strong>Current:</strong> {curEffect.title} — {upgradeSummary(curEffect, shopVenueId)}
                  </div>

                  {nextEffect ? (
                    <div className="upgrade-next">
                      Next: {nextEffect.title} ({upgradeSummary(nextEffect, shopVenueId)})
                    </div>
                  ) : (
                    <div className="upgrade-next" style={{ color: '#1b7f3c' }}>
                      {isHelper ? 'Hired for every shift here' : '★ Best there is!'}
                    </div>
                  )}

                  <button
                    type="button"
                    style={{ marginTop: 'auto' }}
                    className={`btn-enamel btn-sm ${isMaxed ? 'btn-gold' : canAfford ? 'btn-green' : 'btn-chrome'}`}
                    data-testid={`btn-buy-upgrade-${cfg.id}`}
                    disabled={isMaxed || !canAfford}
                    onClick={() => onBuyUpgrade(shopVenueId, cfg.id, currentTier)}
                  >
                    {isMaxed
                      ? (isHelper ? 'Hired' : 'MAXED!')
                      : <span>{isHelper ? 'Hire' : 'Upgrade'} ({nextEffect?.costCoins ?? 0}&nbsp;<Coin />)</span>}
                  </button>
                </article>
              );
            })}
          </div>

          <h3 className="section-heading">
            <span>Decor</span>
            <span style={{ fontSize: 12, color: '#5c4134' }}>
              Just for looks. Buy it once, use it in every restaurant.
            </span>
          </h3>

          <div className="decor-grid">
            {DECOR_LIST.map((decor) => {
              const isOwned = save.ownedDecor.includes(decor.id) || decor.costCoins === 0;
              const isEquipped = venueDecor[decor.slot] === decor.id;
              const unaffordable = !isOwned && save.coins < decor.costCoins;

              const actionLabel = isEquipped
                ? '✓ In use'
                : isOwned
                  ? 'Use it'
                  : <span>Buy ({decor.costCoins}&nbsp;<Coin />)</span>;

              return (
                <button
                  key={decor.id}
                  type="button"
                  className="decor-card"
                  data-testid={`decor-card-${decor.id}`}
                  data-slot={decor.slot}
                  data-owned={String(isOwned)}
                  data-equipped={String(isEquipped)}
                  aria-pressed={isEquipped}
                  disabled={unaffordable}
                  onClick={() => {
                    if (isOwned && isEquipped) return;
                    onSelectDecor(shopVenueId, decor.id);
                  }}
                >
                  <div className="decor-swatch-row">
                    <span className="decor-swatch" aria-hidden="true">
                      <span style={{ backgroundColor: decor.previewColors[0] }} />
                      <span style={{ backgroundColor: decor.previewColors[1] }} />
                    </span>
                    <span className="decor-slot-tag">{decor.slot}</span>
                  </div>
                  <span className="decor-name">{decor.name}</span>
                  <span className="upgrade-summary">{decor.description}</span>
                  <span className="decor-action-label">{actionLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="btn-enamel btn-cherry"
            data-testid="btn-close-shop"
            onClick={onClose}
          >
            Done Shopping
          </button>
        </div>
      </div>
    </div>
  );
}
