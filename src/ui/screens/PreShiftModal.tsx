import '../styles/goals.css';
import { TipsOn } from '../components/TipsOn';
import { Coin } from '../components/Coin';
import { dialogFocus } from '../helpers/dialogFocus';
import { patienceLossMultiplier } from '../../engine/patience';
import { partyRoles } from '../../engine/extreme';
import { DizzyPortrait } from '../components/WardrobePreview';
import { guestPortraitStyle, prepareShiftArtwork } from '../../renderer/art';
import { useEffect, useMemo, useState } from 'react';
import {
  BOOST_LIST,
  WEEKLY_COINS,
  CUSTOMER_ARCHETYPES,
  HATS,
  shiftOutfit,
  perkText,
  starGoals,
  comebackEase,
  comebackGoal,
  lossesOn,
  MAX_PRE_SHIFT_BOOSTS,
  VENUES,
  getEndlessById,
  getLevelById,
  guestSchedule,
  guestUnlocked,
  guestVenueIndex,
  locals,
} from '../../data';
import type { BoostId, CustomerArchetypeId, SaveData, VenueId } from '../../types';
import { hasShortcutModifierKey } from '../helpers/inputMapping';
import {
  canAffordAnyVenueUpgrade,
  computeBoostsCost,
  pruneAffordableBoosts,
  toggleBoostSelection,
  modeLabel,
} from '../helpers/shiftFlow';

export interface PreShiftModalProps {
  levelId: string;
  save: SaveData;
  replacingShift?: boolean;
  selectedBoosts: readonly BoostId[];
  /** Earned by watching a video. Covers the priciest boost picked. */
  freeBoost?: boolean;
  onWatchForBoost?: () => void;
  videoNote?: string | null;
  suppressEscape?: boolean;
  onChangeBoosts: (next: BoostId[], opts?: { silent?: boolean }) => void;
  onStartShift: () => void;
  onOpenShop: (venueId: VenueId) => void;
  onBack: () => void;
}

function PatiencePreview({ gear, tier, boosted }: { gear: number; tier: number; boosted: boolean }) {
  const loss = (boothTier: number) => {
    const pct = Math.round(1000 * (1 - patienceLossMultiplier(gear, boosted, boothTier))) / 10;
    return pct ? '−' + pct + '%' : 'Normal';
  };
  return (
    <div className="patience-preview" data-testid="patience-preview" aria-live="polite">
      <strong>♥ Heart loss</strong>
      <span>Line <b>{loss(0)}</b></span>
      <span>Booths <b>{loss(tier)}</b></span>
      <small>Includes your outfit, Plush Vinyl Booths and Patient People.</small>
    </div>
  );
}

export function PreShiftModal({
  levelId,
  save,
  replacingShift,
  selectedBoosts,
  freeBoost = false,
  onWatchForBoost,
  videoNote,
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
  const through = guestVenueIndex(venueId, save.unlockedVenues);

  useEffect(() => prepareShiftArtwork(venueId, save.equippedHat), [venueId, save.equippedHat]);

  const featuredArchetypes: CustomerArchetypeId[] = useMemo(() => {
    if (careerLevel) {
      const schedule = guestSchedule(careerLevel, through);
      if (!careerLevel.id.startsWith('extreme_')) return schedule.featuredArchetypes;
      return [...new Set([...schedule.featuredArchetypes, ...schedule.waves.flatMap((w, i) =>
        partyRoles({ archetype: w.archetype, size: w.partySize }, i, through))])];
    }
    if (endlessCfg) {
      const unique = new Set<CustomerArchetypeId>();
      for (const tier of endlessCfg.archetypePoolByWave) {
        for (const id of tier.archetypes) unique.add(id);
      }
      return Array.from(unique).filter(id => guestUnlocked(id, through));
    }
    return ['poppy', 'tilly', 'bruno'];
  }, [careerLevel, endlessCfg, through]);

  const weekly = careerLevel?.weekly;
  const featured = !careerLevel || weekly ? undefined : featuredArchetypes.find(id => Object.hasOwn(locals, id));
  // The card at the top already describes the featured guest, so open on another.
  const firstTip = featuredArchetypes.find(id => id !== featured) ?? featuredArchetypes[0] ?? 'poppy';
  const [inspectedArchetype, setInspectedArchetype] = useState<CustomerArchetypeId>(firstTip);

  useEffect(() => setInspectedArchetype(firstTip), [featuredArchetypes, firstTip]);

  // If the player opened Upgrade Shop and spent coins, prune unaffordable boosts cleanly (silently)
  useEffect(() => {
    const pruned = pruneAffordableBoosts(selectedBoosts, save.coins, freeBoost);
    if (pruned.length !== selectedBoosts.length) {
      onChangeBoosts(pruned, { silent: true });
    }
  }, [freeBoost, onChangeBoosts, save.coins, selectedBoosts]);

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

  const starThresholds = careerLevel ? starGoals(careerLevel, save.upgradesByVenue[venueId], shiftOutfit(save).perks)
    : endlessCfg?.starThresholds ?? [1200, 2600, 4200];
  const goalsRaised = careerLevel && starThresholds[2] > careerLevel.starThresholds[2];
  const losses = lossesOn(save.levels[levelId]);
  const goalText = careerLevel
    ? comebackGoal(careerLevel, losses).label
    : 'Survive escalating waves (5 walkout lives)';
  const comicIntro = careerLevel
    ? careerLevel.comicIntro
    : {
        speaker: 'waitress' as const,
        headline: `${venue.name} — Endless Rush!`,
        line: `Endless waves of guests are lining up at ${venue.name}! Keep hearts high, chain combos, and stay under 5 walkouts!`,
      };

  const projectedBoostCost = computeBoostsCost(selectedBoosts, freeBoost);
  const equippedHat = HATS[save.equippedHat];
  const outfit = shiftOutfit(save);
  const inspectedInfo = CUSTOMER_ARCHETYPES[inspectedArchetype] ?? CUSTOMER_ARCHETYPES.poppy;
  const spotlight = featured && CUSTOMER_ARCHETYPES[featured];
  const shopAffordable = canAffordAnyVenueUpgrade(save, venueId);

  const handleToggleBoost = (boostId: BoostId) => {
    const res = toggleBoostSelection(selectedBoosts, boostId, save.coins, freeBoost);
    if (res.changed) {
      onChangeBoosts(res.next);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation">
      <div
        className="modal-panel clipboard-panel"
        ref={dialogFocus} role="dialog"
        aria-modal="true"
        aria-labelledby="preshift-heading"
        data-testid="modal-pre-shift"
      >
        <div className="modal-header clipboard-header">
          <div>
            <h2 id="preshift-heading" className="modal-title">
              {careerLevel && weekly ? modeLabel(levelId) + ' · ' + careerLevel.title : careerLevel
                ? `${modeLabel(levelId)} Mode · Shift ${careerLevel.shiftNumber} · ${careerLevel.title}`
                : endlessCfg?.title ?? `${venue.name} Endless Shift`}
            </h2>
          </div>
          <TipsOn save={save} />
          <div className="bank-pill">
            <Coin />
            <span>{save.coins.toLocaleString()}</span>
          </div>
        </div>

        <div className="modal-body">
          {replacingShift && (
            <strong>Starting a new shift replaces your saved shift and its boosts.</strong>
          )}
          <div className="comic-intro-card">
            {spotlight
              ? <div className="comic-avatar" style={guestPortraitStyle(spotlight.id)} aria-hidden="true" />
              : comicIntro.speaker === 'waitress'
              ? <DizzyPortrait className="comic-avatar" hat={save.equippedHat} hair={save.styles?.worn.hair} />
              : <div className="comic-avatar" data-speaker={comicIntro.speaker} aria-hidden="true" />}
            <div className="comic-speech">
              <h3>
                {spotlight ? `${spotlight.name} · ${spotlight.subtitle}` :
                  `${comicIntro.speaker === 'chef' ? 'Chef Bram' : 'Dizzy'} · ${comicIntro.headline}`}
              </h3>
              <p>{spotlight?.description ?? comicIntro.line}</p>
            </div>
          </div>

          <div className="preshift-goals-grid">
            <div className="preshift-box" data-testid="pre-shift-goal">
              <div className="preshift-box-label">{venue.name} · Goal &amp; Hazards</div>
              <div className="preshift-goal-text">{goalText}</div>
              {careerLevel && comebackEase(careerLevel, losses) < 1 &&
                <p className="shift-advice" data-testid="comeback-note">Guests are more patient this time.</p>}
              {spotlight && <p className="shift-advice">{comicIntro.line}</p>}
              {weekly && !(save.weekly?.prize && levelId.includes(save.weekly.week)) &&
                <p className="shift-advice">Your first win this week brings {WEEKLY_COINS} coins.</p>}
              <div style={{ marginTop: 4, fontSize: 12, fontWeight: 700, color: '#5c4134' }}>
                Tables: {careerLevel?.tableCount ?? endlessCfg?.tableCount ?? 4} · Fail at 5 Walkouts
                {careerLevel?.isPowerOutageShift ? ' · ⚡ Blackout Monochrome' : ''}
                {(careerLevel?.enableSpills || endlessCfg?.enableSpills) ? ' · 🧹 Cleanup' : ''}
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
              {goalsRaised && <div className="goals-raised" data-testid="goals-raised">★2 and ★3 are higher with your upgrades and outfit.</div>}
              <div style={{ marginTop: 6, fontSize: 12, fontWeight: 800, color: '#137277' }}>
                🎩 {equippedHat.name}{save.pairedHat && save.pairedHat !== 'none' && ' + ' + HATS[save.pairedHat].name}
                <div data-testid="shift-outfit-perks">{perkText(outfit.perks)}</div>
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
                    <span className="guest-face" aria-hidden="true" style={guestPortraitStyle(archId)} />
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
                  ? <>Will spend {projectedBoostCost} <Coin /> on Start</>
                  : freeBoost ? selectedBoosts.length ? 'Covered by your free boost' : 'Your next boost is free' : 'Charged only when shift starts'}
              </span>
            </div>

            {onWatchForBoost && !freeBoost && (
              <button type="button" className="btn-enamel btn-gold btn-sm watch-boost" data-testid="btn-free-boost"
                onClick={onWatchForBoost}>▶ Watch a video for one free boost</button>
            )}
            {videoNote && !freeBoost && <p className="video-note" role="status">{videoNote}</p>}
            <div className="boost-grid">
              {BOOST_LIST.filter(boost => !weekly?.boosts.includes(boost.id)).map((boost) => {
                const isSelected = selectedBoosts.includes(boost.id);
                const cannotAdd = !toggleBoostSelection(selectedBoosts, boost.id, save.coins, freeBoost).changed;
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
                    <span className="boost-price">{boost.costCoins} <Coin /></span>
                  </button>
                );
              })}
            </div>
            {levelId.startsWith('extreme_') && (
              <PatiencePreview gear={outfit.perks.patienceDecayReductionPct ?? 0}
                tier={save.upgradesByVenue[venueId].plush_booths} boosted={selectedBoosts.includes('patient_people')} />
            )}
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
              ? <span>Open Diner! (-{projectedBoostCost}&nbsp;<Coin />)</span>
              : 'Open Diner! →'}
          </button>
        </div>
      </div>
    </div>
  );
}
