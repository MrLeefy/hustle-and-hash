import { Coin } from '../components/Coin';
import { useEffect, useState } from 'react';
import {
  comebackGoal,
  CUSTOMER_ARCHETYPES,
  ENDLESS_LEVELS,
  CAMPAIGNS,
  type Campaign,
  MASTERY_PRIZES,
  VENUE_LIST,
  VENUES,
  VENUE_VIP_ARCHETYPE,
  isoWeek,
  lossesOn,
  weeklyId,
  weeklyShift,
} from '../../data';
import type { SaveData, VenueId } from '../../types';
import { CloudAccountChip } from '../components/CloudAccountChip';
import { dialogFocus } from '../helpers/dialogFocus';
import { reportsOn, setReports } from '../../reports/reports';
import '../styles/wardrobe.css';
import {
  canAffordAnyVenueUpgrade,
  getVenueUnlockHint,
  isVenueUnlocked,
  nextShiftToPlay,
} from '../helpers/shiftFlow';

export interface VenueMapScreenProps {
  save: SaveData;
  campaign: Campaign;
  onModeChange: (campaign: Campaign) => void;
  selectedVenueId: VenueId;
  onSelectVenue: (venueId: VenueId) => void;
  onSelectLevel: (levelId: string) => void;
  onStartEndless: (venueId: VenueId) => void;
  onOpenShop: (venueId: VenueId) => void;
  onOpenHats: () => void;
  onBackToTitle: () => void;
  onToggleColorblind: () => void;
  onResetSave: () => void;
}

export function VenueMapScreen({
  save, campaign, onModeChange,
  selectedVenueId,
  onSelectVenue,
  onSelectLevel,
  onStartEndless,
  onOpenShop,
  onOpenHats,
  onBackToTitle,
  onToggleColorblind,
  onResetSave,
}: VenueMapScreenProps) {
  const [range, setRange] = useState<{ venue: VenueId; page: number } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [reporting, setReporting] = useState(reportsOn);

  useEffect(() => {
    if (!confirmReset) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setConfirmReset(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmReset]);

  const activeVenue = VENUES[selectedVenueId];
  const canPlayExtreme = save.levels.hustle_hash_5.completed;
  const thisWeek = weeklyId(save.unlockedVenues);
  const weekly = weeklyShift(thisWeek);
  const weeklyRecord = save.weekly?.week === isoWeek() ? save.weekly : undefined;
  const extreme = campaign === 'Hard';
  const mastery = campaign === 'Mastery';
  const ladder = CAMPAIGNS[campaign];
  const venueLevels = ladder.filter(l => l.venueId === selectedVenueId);
  const stars = (venueId?: VenueId) => ladder.reduce((sum, l) =>
    !venueId || l.venueId === venueId ? sum + (save.levels[l.id]?.bestStars ?? 0) : sum, 0);
  const completed = (id: VenueId) => ladder.filter(l => l.venueId === id && save.levels[l.id]?.completed).length;
  const total = campaign === 'Story' ? save.totalStars : stars();
  const switchMode = (nextMode: Campaign) => {
    setRange(null);
    onModeChange(nextMode);
  };
  const next = venueLevels.findIndex(level => !save.levels[level.id]?.completed);
  const suggestedPage = Math.floor((next === -1 ? venueLevels.length - 1 : next) / 5);
  const page = range?.venue === selectedVenueId ? range.page : suggestedPage;
  const first = page * 5;
  const venueUnlocked = isVenueUnlocked(save, selectedVenueId);
  const lockHint = getVenueUnlockHint(save, selectedVenueId);
  const endlessRecord = save.endlessRecords[selectedVenueId];
  const endlessCfg = ENDLESS_LEVELS[selectedVenueId];
  const vipArchetype = CUSTOMER_ARCHETYPES[VENUE_VIP_ARCHETYPE[selectedVenueId]];
  const canAffordUpgrade = canAffordAnyVenueUpgrade(save, selectedVenueId);

  const upNext = nextShiftToPlay(save, campaign, selectedVenueId);

  const handleReset = () => {
    setConfirmReset(false);
    setRange(null);
    onModeChange('Story');
    onResetSave();
  };

  return (
    <section className="screen-shell map-screen" data-testid="screen-venue-map">
      <header className="map-topbar">
        <div className="map-topbar-left">
          <button
            type="button"
            className="btn-enamel btn-wood btn-sm"
            data-testid="btn-back-title"
            onClick={onBackToTitle}
          >
            ← Title
          </button>
          <div className="map-title-group">
            <h1 className="map-title">Hashville</h1>
            <span className="map-subtitle">{campaign} Mode</span>
          </div>
        </div>

        <div className="map-topbar-right">
          <div
            className="bank-pill bank-pill-stars"
            data-testid="map-star-total"
            data-stars={total}
          >
            <span>★</span>
            <span>{total} / {ladder.length * 3}</span>
          </div>
          <div
            className="bank-pill"
            data-testid="map-coin-bank"
            data-coins={save.coins}
          >
            <Coin />
            <span>{save.coins.toLocaleString()}</span>
          </div>
          <button
            type="button"
            className="btn-enamel btn-teal btn-sm"
            data-testid="btn-open-shop"
            onClick={() => onOpenShop(venueUnlocked ? selectedVenueId : 'hustle_hash')}
          >
            {canAffordUpgrade && <span className="badge-dot" aria-hidden="true" />}
            <span><span className="map-upgrade-label">Upgrade </span>Shop</span>
          </button>
          <button
            type="button"
            className="btn-enamel btn-gold btn-sm"
            data-testid="btn-open-hats"
            onClick={onOpenHats}
          >
            Wardrobe
          </button>
        </div>
      </header>

      <div className="diner-checker-strip" aria-hidden="true" />

      <div className="map-body" data-extreme={extreme} data-mastery={mastery}>
        <nav className="career-switch" aria-label="Career mode">
          <button type="button" data-testid="btn-mode-story" aria-pressed={campaign === 'Story'}
            onClick={() => switchMode('Story')}>
            Story Mode <small>Shared orders</small>
          </button>
          <button type="button" data-testid="btn-mode-extreme" aria-pressed={extreme}
            disabled={!canPlayExtreme} onClick={() => switchMode('Hard')}>
            Hard Mode <small>{canPlayExtreme ? '1.5× tip coins' : 'Beat Diner Shift 5'}</small>
          </button>
          <button type="button" data-testid="btn-mode-mastery" aria-pressed={mastery}
            onClick={() => switchMode('Mastery')}>
            Mastery <small>Win uniforms</small>
          </button>
          <button type="button" className="weekly-entry" data-testid="btn-weekly" disabled={!canPlayExtreme}
            onClick={() => onSelectLevel(thisWeek)}>
            {weekly?.title} <small>{!canPlayExtreme ? 'Beat Diner Shift 5'
              : weeklyRecord ? 'Weekly · Best $' + weeklyRecord.best.toLocaleString() : 'Weekly special'}</small>
          </button>
        </nav>
        <div className="venue-tabs" role="tablist" aria-label="Hashville Venues">
          {VENUE_LIST.map((venue) => {
            const unlocked = isVenueUnlocked(save, venue.id);
            const active = venue.id === selectedVenueId;
            const wins = completed(venue.id);
            return (
              <button
                key={venue.id}
                type="button"
                role="tab"
                className={`venue-tab ${active ? 'venue-tab-active' : ''} ${!unlocked ? 'venue-tab-locked' : ''}`}
                data-testid={`venue-tab-${venue.id}`}
                aria-selected={active}
                data-unlocked={String(unlocked)}
                onClick={() => onSelectVenue(venue.id)}
              >
                <span className="venue-view" aria-hidden="true" />
                <span className="venue-tab-name">
                  {!unlocked && <span aria-hidden="true">🔒</span>}
                  {venue.name}
                </span>
                <span className="venue-tab-meta">
                  {wins}/{venue.shiftIds.length} {mastery ? 'challenges' : 'shifts'} · ★ {stars(venue.id)}/{venue.shiftIds.length * 3}
                </span>
              </button>
            );
          })}
        </div>

        <div className="map-venue-stage" data-theme={activeVenue.themeTag}>
          <div className="map-venue-banner">
            <div className="map-venue-heading">
              <h2>{activeVenue.name}</h2>
              <p>
                {mastery ? <><strong>{MASTERY_PRIZES[selectedVenueId].name}</strong> uniform · {next === -1
                  ? 'In your wardrobe' : 'Clear all 30 challenges'}</> :
                  <>{activeVenue.subtitle} · Venue Boss: <strong>{vipArchetype.name}</strong></>}
              </p>
            </div>
            <div className="venue-progress" data-testid="venue-progress">
              <span>{completed(selectedVenueId)}/{venueLevels.length} {mastery ? 'Challenges' : 'Shifts'}</span>
              <span>★ {stars(selectedVenueId)}/{venueLevels.length * 3} Stars</span>
            </div>
          </div>

          {lockHint && <div className="map-lock-notice">🔒 {lockHint}</div>}
          {mastery && venueUnlocked && !save.levels[venueLevels[0].id]?.unlocked &&
            <div className="map-lock-notice">Finish all 30 Story shifts here to open Mastery. Hard Mode is optional.</div>}

          <nav className="shift-ranges" aria-label="Shift groups">
            {venueLevels.filter((_, i) => i % 5 === 0).map((start, index) => (
              <button
                key={start.id}
                type="button"
                data-testid={'shift-range-' + start.shiftNumber}
                aria-current={page === index ? 'page' : undefined}
                data-next={suggestedPage === index && next !== -1}
                aria-label={'Shifts ' + start.shiftNumber + ' to ' + (start.shiftNumber + 4) + ', ' + start.tableCount + ' tables'}
                onClick={() => setRange({ venue: selectedVenueId, page: index })}
              >
                <b>{start.shiftNumber}–{start.shiftNumber + 4}</b>
                <span>{start.tableCount} tables</span>
              </button>
            ))}
          </nav>
          <div className="shift-grid">
            {venueLevels.slice(first, first + 5).map((lvl, offset) => {
              const idx = first + offset;
              const prog = save.levels[lvl.id] ?? {
                levelId: lvl.id,
                unlocked: false,
                completed: false,
                bestStars: 0,
                bestScore: 0,
                timesPlayed: 0,
              };
              const prevShiftLabel = mastery && !save.levels[venueLevels[0].id]?.unlocked
                ? 'Finish Story here' : extreme && !save.levels[lvl.id.slice(8)]?.completed
                ? 'Beat Story ' + lvl.shiftNumber
                : idx > 0 ? `Complete Shift ${idx}` : 'Unlock Venue';

              // The same goal the shift will ask for, eased after a few losses.
              const goal = comebackGoal(lvl, lossesOn(prog)).label;
              return (
                <button
                  key={lvl.id}
                  type="button"
                  className={`level-card ${lvl.isVipBossShift ? 'level-card-boss' : ''}`}
                  data-testid={`level-card-${lvl.id}`}
                  data-level-id={lvl.id}
                  data-unlocked={String(prog.unlocked)}
                  data-completed={String(prog.completed)}
                  data-stars={prog.bestStars}
                  disabled={!prog.unlocked}
                  title={prog.unlocked ? `${lvl.title} — ${goal}` : prevShiftLabel}
                  onClick={() => onSelectLevel(lvl.id)}
                >
                  <div className="level-card-head">
                    <span className="level-num-badge">Shift {lvl.shiftNumber}</span>
                    {lvl.isVipBossShift && <span className="vip-tag">VIP BOSS</span>}
                    {lvl.isPowerOutageShift && <span className="vip-tag">BLACKOUT</span>}
                  </div>

                  <div className="level-card-title">{lvl.title}</div>
                  <div className="level-card-goal">{goal}
                    {lvl.mastery && <small className="challenge-rule">{lvl.mastery.rules}</small>}
                  </div>

                  <div className="star-row" aria-label={`Best stars: ${prog.bestStars} of 3`}>
                    {[1, 2, 3].map((s) => (
                      <span key={s} className={prog.bestStars >= s ? 'star-lit' : 'star-empty'}>
                        ★
                      </span>
                    ))}
                  </div>

                  <div className="level-card-foot">
                    {prog.unlocked ? (
                      <>
                        <span>Best: ${prog.bestScore.toLocaleString()}</span>
                        <span>{prog.completed ? '✓' : 'Play →'}</span>
                      </>
                    ) : (
                      <span>🔒 {prevShiftLabel}</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="map-endless-bar">
            <div className="map-endless-info">
              <strong>{endlessCfg.title}</strong>
              <span>
                5 Walkout Lives · Best Score: ${endlessRecord.highScore.toLocaleString()} · Best
                Wave: {endlessRecord.bestWave} · Most Served: {endlessRecord.bestPartiesServed}
              </span>
            </div>
            <button
              type="button"
              className="btn-enamel btn-cherry btn-sm"
              data-testid="btn-start-endless"
              disabled={!venueUnlocked}
              onClick={() => onStartEndless(selectedVenueId)}
            >
              {venueUnlocked ? 'Play Endless Shift →' : '🔒 Venue Locked'}
            </button>
          </div>
        </div>

        <div className="map-settings-strip">
          <span>Settings</span>
          <div className="map-settings-actions">
            <CloudAccountChip variant="strip" />
            <button
              type="button"
              className={`btn-enamel btn-sm ${save.settings.colorblindPatterns ? 'btn-green' : 'btn-chrome'}`}
              aria-pressed={save.settings.colorblindPatterns}
              onClick={onToggleColorblind}
            >
              {save.settings.colorblindPatterns
                ? 'Colorblind Shapes ◆●▲★■: ON'
                : 'Colorblind Shapes: OFF'}
            </button>

            <button
              type="button"
              className={`btn-enamel btn-sm ${reporting ? 'btn-green' : 'btn-chrome'}`}
              data-testid="btn-reports"
              aria-pressed={reporting}
              title="Sends crashes and shift results, never who you are"
              onClick={() => { setReports(!reporting); setReporting(!reporting); }}
            >
              Crash &amp; Play Reports: {reporting ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              className="btn-enamel btn-sm btn-chrome"
              onClick={() => setConfirmReset(true)}
            >
              Reset Save
            </button>
          </div>
        </div>
      </div>

      {upNext && (
        <footer className="map-up-next">
          <span><small>{upNext.venueId === selectedVenueId ? 'Up next' : VENUES[upNext.venueId].name}</small>{upNext.title}</span>
          <button type="button" className="btn-enamel btn-green" data-testid="btn-up-next"
            onClick={() => onSelectLevel(upNext.id)}>Play Shift {upNext.shiftNumber} →</button>
        </footer>
      )}

      {confirmReset && (
        <div className="dress-dialog reset-dialog" onClick={() => setConfirmReset(false)}>
          <section ref={dialogFocus} role="dialog" aria-modal="true" aria-labelledby="reset-heading"
            data-testid="modal-reset" onClick={e => e.stopPropagation()}>
            <h3 id="reset-heading">Start all over?</h3>
            <p>This erases your {save.totalStars} ★, {save.coins.toLocaleString()} coins, upgrades and outfits.
              It cannot be undone. Anything you bought with real money stays.</p>
            <footer>
              <button type="button" className="btn-enamel btn-teal" data-testid="btn-keep-save"
                onClick={() => setConfirmReset(false)}>Keep my diner</button>
              <button type="button" className="btn-enamel btn-cherry" data-testid="btn-erase-save"
                onClick={handleReset}>Erase it all</button>
            </footer>
          </section>
        </div>
      )}
    </section>
  );
}
