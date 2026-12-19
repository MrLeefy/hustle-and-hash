import { useEffect, useMemo, useState } from 'react';
import {
  BOOST_LIST,
  CUSTOMER_ARCHETYPES,
  HATS,
  MAX_PRE_SHIFT_BOOSTS,
  VENUES,
  getEndlessById,
  getLevelById,
} from '../../data';
import type { BoostId, CustomerArchetypeId, SaveData, VenueId } from '../../types';
import { hasShortcutModifierKey } from '../helpers/inputMapping';
import {
  canAffordAnyVenueUpgrade,
  computeBoostsCost,
  pruneAffordableBoosts,
  toggleBoostSelection,
} from '../helpers/shiftFlow';

export interface PreShiftModalProps {
  levelId: string;
  save: SaveData;
  selectedBoosts: readonly BoostId[];
  suppressEscape?: boolean;
  onChangeBoosts: (next: BoostId[], opts?: { silent?: boolean }) => void;
  onStartShift: () => void;
  onOpenShop: (venueId: VenueId) => void;
  onBack: () => void;
}

export function PreShiftModal({
  levelId,
  save,
  selectedBoosts,
  suppressEscape = false,
  onChangeBoosts,
  onStartShift,
  onOpenShop,
  onBack,
}: PreShiftModalProps) {
  const careerLevel = getLevelById(levelId);
  const endlessCfg = getEndlessById(levelId);
  const venueId: VenueId = careerLevel?.venueId ?? endlessCfg?.venueId ?? 'hustle_hash';
  const venue = VENUES[venueId];

  const featuredArchetypes: CustomerArchetypeId[] = useMemo(() => {
    if (careerLevel) return careerLevel.featuredArchetypes;
    if (endlessCfg) {
      const unique = new Set<CustomerArchetypeId>();
      for (const tier of endlessCfg.archetypePoolByWave) {
        for (const id of tier.archetypes) unique.add(id);
      }
      return Array.from(unique);
    }
    return ['poppy', 'tilly', 'bruno'];
  }, [careerLevel, endlessCfg]);

  const [inspectedArchetype, setInspectedArchetype] = useState<CustomerArchetypeId>(
    featuredArchetypes[0] ?? 'poppy',
  );

  useEffect(() => {
    setInspectedArchetype(featuredArchetypes[0] ?? 'poppy');
  }, [featuredArchetypes]);

  // If the player opened Upgrade Shop and spent coins, prune unaffordable boosts cleanly (silently)
  useEffect(() => {
    const pruned = pruneAffordableBoosts(selectedBoosts, save.coins);
    if (pruned.length !== selectedBoosts.length) {
      onChangeBoosts(pruned, { silent: true });
    }
  }, [onChangeBoosts, save.coins, selectedBoosts]);

  useEffect(() => {
    if (suppressEscape) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (hasShortcutModifierKey(event)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBack, suppressEscape]);

  const starThresholds = careerLevel?.starThresholds ?? endlessCfg?.starThresholds ?? [1200, 2600, 4200];
  const goalText = careerLevel
    ? careerLevel.objective.label
    : 'Survive escalating waves (5 walkout lives)';
  const comicIntro = careerLevel
    ? careerLevel.comicIntro
    : {
        speaker: 'waitress' as const,
        headline: `${venue.name} — Endless Rush!`,
        line: `Endless waves of guests are lining up at ${venue.name}! Keep hearts high, chain combos, and stay under 5 walkouts!`,
      };

  const projectedBoostCost = computeBoostsCost(selectedBoosts);
  const equippedHat = HATS[save.equippedHat];
  const inspectedInfo = CUSTOMER_ARCHETYPES[inspectedArchetype] ?? CUSTOMER_ARCHETYPES.poppy;
  const shopAffordable = canAffordAnyVenueUpgrade(save, venueId);

  const handleToggleBoost = (boostId: BoostId) => {
    const res = toggleBoostSelection(selectedBoosts, boostId, save.coins);
    if (res.changed) {
      onChangeBoosts(res.next);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation">
      <div
        className="modal-panel clipboard-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="preshift-heading"
        data-testid="modal-pre-shift"
      >
        <div className="modal-header clipboard-header">
          <div>
            <h2 id="preshift-heading" className="modal-title">
              {careerLevel
                ? `${venue.name} — Shift ${careerLevel.shiftNumber}: ${careerLevel.title}`
                : endlessCfg?.title ?? `${venue.name} Endless Shift`}
            </h2>
          </div>
          <div className="bank-pill">
            <span>🪙</span>
            <span>{save.coins.toLocaleString()}</span>
          </div>
        </div>

        <div className="modal-body">
          <div className="comic-intro-card">
            <div className="comic-avatar" aria-hidden="true">
              {comicIntro.speaker === 'chef' ? (
                <svg viewBox="0 0 48 48" width="42" height="42">
                  <circle cx="24" cy="29" r="13" fill="#FAD0B4" stroke="#2B1D17" strokeWidth="2.5" />
                  <path
                    d="M12 20 C10 11, 18 7, 24 9 C30 7, 38 11, 36 20 Z"
                    fill="#FFFFFF"
                    stroke="#2B1D17"
                    strokeWidth="2.5"
                  />
                  <circle cx="19" cy="28" r="2" fill="#2B1D17" />
                  <circle cx="29" cy="28" r="2" fill="#2B1D17" />
                  <path d="M18 34 Q24 37 30 34" fill="none" stroke="#6B3A23" strokeWidth="2.5" strokeLinecap="round" />
                </svg>
              ) : (
                <svg viewBox="0 0 48 48" width="42" height="42">
                  <circle cx="35" cy="18" r="7" fill="#9C4221" stroke="#2B1D17" strokeWidth="2.2" />
                  <circle cx="23" cy="27" r="13" fill="#FAD0B4" stroke="#2B1D17" strokeWidth="2.5" />
                  <path d="M11 23 Q23 11 35 23" fill="#9C4221" stroke="#2B1D17" strokeWidth="2.2" />
                  <circle cx="18" cy="27" r="2" fill="#2B1D17" />
                  <circle cx="28" cy="27" r="2" fill="#2B1D17" />
                  <path d="M18 33 Q23 37 28 33" fill="none" stroke="#2B1D17" strokeWidth="2.2" strokeLinecap="round" />
                </svg>
              )}
            </div>
            <div className="comic-speech">
              <h3>
                {comicIntro.speaker === 'chef' ? 'Chef Bram' : 'Pip'}: {comicIntro.headline}
              </h3>
              <p>{comicIntro.line}</p>
            </div>
          </div>

          <div className="preshift-goals-grid">
            <div className="preshift-box" data-testid="pre-shift-goal">
              <div className="preshift-box-label">Story Goal &amp; Hazards</div>
              <div className="preshift-goal-text">{goalText}</div>
              <div style={{ marginTop: 4, fontSize: 11, fontWeight: 700, color: '#5c4134' }}>
                Tables: {careerLevel?.tableCount ?? endlessCfg?.tableCount ?? 4} · Fail at 5 Walkouts
                {careerLevel?.isPowerOutageShift ? ' · ⚡ Blackout Monochrome' : ''}
                {(careerLevel?.enableSpills || endlessCfg?.enableSpills) ? ' · 💧 Spills' : ''}
                {(careerLevel?.enableRocketBlasts || endlessCfg?.enableRocketBlasts) ? ' · 🚀 Blasts' : ''}
              </div>
            </div>

            <div className="preshift-box" data-testid="pre-shift-stars">
              <div className="preshift-box-label">Star Score Targets</div>
              <div className="preshift-stars-row">
                <span>★1: ${starThresholds[0].toLocaleString()}</span>
                <span>★2: ${starThresholds[1].toLocaleString()}</span>
                <span>★3: ${starThresholds[2].toLocaleString()}</span>
              </div>
              <div style={{ marginTop: 6, fontSize: 11, fontWeight: 800, color: '#137277' }}>
                🎩 Hat: {equippedHat.name} ({equippedHat.perkLabel})
              </div>
            </div>
          </div>

          <div className="preshift-box">
            <div className="preshift-box-label">Expected Guests (Tap for Tip)</div>
            <div className="customer-strip">
              {featuredArchetypes.map((archId) => {
                const cfg = CUSTOMER_ARCHETYPES[archId];
                const isInspected = archId === inspectedArchetype;
                return (
                  <button
                    key={archId}
                    type="button"
                    className={`customer-chip ${isInspected ? 'customer-chip-active' : ''} ${cfg.isVip ? 'customer-chip-vip' : ''}`}
                    onClick={() => setInspectedArchetype(archId)}
                  >
                    {cfg.isVip ? '👑 ' : ''}
                    {cfg.name}
                  </button>
                );
              })}
            </div>
            <div className="customer-tip-line">
              <strong>{inspectedInfo.name}</strong> ({inspectedInfo.subtitle}):{' '}
              {inspectedInfo.description}
            </div>
          </div>

          <div className="preshift-box">
            <div
              className="preshift-box-label"
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <span>
                Optional Single-Shift Boosts ({selectedBoosts.length}/{MAX_PRE_SHIFT_BOOSTS} active)
              </span>
              <span>
                {projectedBoostCost > 0
                  ? `Will spend ${projectedBoostCost} 🪙 on Start`
                  : 'Charged only when shift starts'}
              </span>
            </div>

            <div className="boost-grid">
              {BOOST_LIST.map((boost) => {
                const isSelected = selectedBoosts.includes(boost.id);
                const cannotAdd =
                  !isSelected &&
                  (selectedBoosts.length >= MAX_PRE_SHIFT_BOOSTS ||
                    projectedBoostCost + boost.costCoins > save.coins);
                return (
                  <button
                    key={boost.id}
                    type="button"
                    className="boost-btn"
                    data-testid={`boost-toggle-${boost.id}`}
                    aria-pressed={isSelected}
                    data-selected={String(isSelected)}
                    data-cost={boost.costCoins}
                    disabled={cannotAdd}
                    onClick={() => handleToggleBoost(boost.id)}
                  >
                    <div>
                      <span className="boost-name">
                        {isSelected ? '✓ ' : ''}
                        {boost.name}
                      </span>
                      <span className="boost-desc">{boost.description}</span>
                    </div>
                    <span className="boost-price">{boost.costCoins} 🪙</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn-enamel btn-wood btn-sm"
            data-testid="btn-pre-shift-back"
            onClick={onBack}
          >
            ← Back
          </button>

          <button
            type="button"
            className="btn-enamel btn-teal btn-sm"
            data-testid="btn-pre-shift-shop"
            onClick={() => onOpenShop(venueId)}
          >
            {shopAffordable && <span className="badge-dot" aria-hidden="true" />}
            Upgrade Shop
          </button>

          <button
            type="button"
            className="btn-enamel btn-green"
            data-testid="btn-start-shift"
            onClick={onStartShift}
          >
            {projectedBoostCost > 0
              ? `Open Diner! (-${projectedBoostCost} 🪙)`
              : 'Open Diner! →'}
          </button>
        </div>
      </div>
    </div>
  );
}
