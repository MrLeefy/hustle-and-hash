import {
  ENDLESS_BY_ID,
  SEAT_COLORS,
  SEAT_COLOR_TOKENS,
  VENUES,
  getLevelById,
} from '../../data';
import type { GameState } from '../../types';
import { formatClockDisplay, formatObjectiveDisplay } from '../helpers/shiftFlow';

export interface GameHUDProps {
  state: GameState;
  sfxMuted: boolean;
  bgmMuted: boolean;
  showPortraitBanner: boolean;
  onCleanFloor: (spillId: string) => void;
  onToggleSpeed: () => void;
  onPause: () => void;
  onToggleSfx: () => void;
  onToggleBgm: () => void;
  onDismissPortraitBanner: () => void;
}

// Keep the action and progress together even on short landscape screens.
function shortGoal(state: GameState, progress: string) {
  const goal = state.objective;
  switch (goal.type) {
    case 'serve_parties': return 'Serve ' + progress;
    case 'color_matches': return 'Match ' + progress;
    case 'serve_coffees': return 'Coffee ' + progress;
    case 'serve_snacks': return 'Snacks ' + progress;
    case 'clean_spills': return 'Clean ' + progress;
    case 'shield_rockets': return 'Shield ' + progress;
    case 'action_chain': return 'Chain ' + goal.current + '/' + goal.target;
    case 'satisfy_vip':
      if (goal.completed || goal.failed) return progress;
      return goal.current > 0 ? 'VIP ' + progress : 'VIP ≥ ' + goal.target + '♥';
    case 'survive_waves': return 'Wave ' + state.endlessWave;
    case 'no_walkouts': return progress;
  }
}

export function GameHUD({
  state,
  sfxMuted,
  bgmMuted,
  showPortraitBanner,
  onCleanFloor,
  onToggleSpeed,
  onPause,
  onToggleSfx,
  onToggleBgm,
  onDismissPortraitBanner,
}: GameHUDProps) {
  const venue = VENUES[state.venueId];
  const careerLevel = state.mode === 'career' ? getLevelById(state.levelId) : undefined;
  const endlessCfg = state.mode === 'endless' ? ENDLESS_BY_ID[state.levelId] : undefined;

  const shiftLabel = careerLevel
    ? `${state.levelId.startsWith('extreme_') ? 'Extreme' : venue.name} · S${careerLevel.shiftNumber}`
    : endlessCfg
      ? `Endless · ${venue.name}`
      : venue.name;

  const shortShift = careerLevel
    ? (state.levelId.startsWith('extreme_') ? 'EX ' : 'S') + careerLevel.shiftNumber : '∞';

  const [star1, star2, star3] = state.starThresholds;
  const maxThreshold = Math.max(1, star3);
  const fillPct = Math.max(0, Math.min(100, (state.score / maxThreshold) * 100));
  const star1Pct = Math.min(96, Math.max(12, (star1 / maxThreshold) * 100));
  const star2Pct = Math.min(96, Math.max(star1Pct + 8, (star2 / maxThreshold) * 100));

  const objectiveDisp = formatObjectiveDisplay(state.objective, state.endlessWave);
  const closing = state.status === 'last_call' && state.parties.length === 0;
  const dirty = state.tables.some(table => table.cleanState === 'dirty');
  const dishes = dirty || state.waitress.hands.some(h => h.kind === 'DIRTY_DISHES');
  const floorOnly = closing && !dishes && state.hazards.spills.length > 0;
  const mopTarget = floorOnly && !state.waitress.moppingSpillId && state.waitress.currentTask?.actionType !== 'CLEAN_SPILL'
    ? state.hazards.spills.find(s => !s.claimedByHelper) : undefined;
  const closingHint = dirty && state.waitress.hands.length < state.waitress.maxHands
    ? 'Bus tables' : dishes ? 'Tap Dish Bin' : 'All clear!';
  const clockDisp = formatClockDisplay(state);
  const walkoutDanger = state.walkouts >= state.maxWalkouts - 1;
  const comboActive = state.actionChain.streak >= 2;
  const lastMatchedColor = state.colorChain.lastMatchedColor;

  return (
    <>
      <header className="game-hud" aria-label="Game status HUD">
        {/* Top-Left: original Green 3★ Goal & Score Bar + Color Wheel + Objective */}
        <div className="hud-group hud-left">
          <div
            className="hud-star-module"
            data-testid="hud-star-bar"
            data-stars={state.starsEarned}
          >
            <span
              className="hud-score-val"
              data-testid="hud-score"
              data-score={state.score}
            >
              ${state.score.toLocaleString()}
            </span>
            <div className="hud-star-track" aria-label={`Stars earned: ${state.starsEarned} of 3`}>
              <div className="hud-star-fill" style={{ width: `${fillPct}%` }} />
              <span
                className={`hud-star-pip ${state.starsEarned >= 1 ? 'star-lit' : 'star-empty'}`}
                style={{ left: `${star1Pct}%` }}
                aria-hidden="true"
              >
                ★
              </span>
              <span
                className={`hud-star-pip ${state.starsEarned >= 2 ? 'star-lit' : 'star-empty'}`}
                style={{ left: `${star2Pct}%` }}
                aria-hidden="true"
              >
                ★
              </span>
              <span
                className={`hud-star-pip ${state.starsEarned >= 3 ? 'star-lit' : 'star-empty'}`}
                style={{ left: '97%' }}
                aria-hidden="true"
              >
                ★
              </span>
            </div>
          </div>

          <div
            className="hud-color-wheel"
            data-testid="hud-color-wheel"
            data-matches={state.colorChain.totalColorMatches}
            data-last-color={lastMatchedColor ?? 'none'}
            title={`Color Matches: ${state.colorChain.totalColorMatches}`}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              {SEAT_COLORS.map((color, idx) => {
                const startAngle = (idx * 72 - 90) * (Math.PI / 180);
                const endAngle = ((idx + 1) * 72 - 90) * (Math.PI / 180);
                const x1 = 12 + 10 * Math.cos(startAngle);
                const y1 = 12 + 10 * Math.sin(startAngle);
                const x2 = 12 + 10 * Math.cos(endAngle);
                const y2 = 12 + 10 * Math.sin(endAngle);
                const isLit = lastMatchedColor === color;
                return (
                  <path
                    key={color}
                    d={`M12,12 L${x1.toFixed(2)},${y1.toFixed(2)} A10,10 0 0,1 ${x2.toFixed(2)},${y2.toFixed(2)} Z`}
                    fill={SEAT_COLOR_TOKENS[color].fill}
                    stroke={isLit ? '#FFF8E7' : '#2B1D17'}
                    strokeWidth={isLit ? '1.8' : '1.1'}
                  />
                );
              })}
              <circle cx="12" cy="12" r="3.5" fill="#FFF8E7" stroke="#2B1D17" strokeWidth="1.2" />
            </svg>
            <span>{state.colorChain.totalColorMatches}</span>
          </div>

          <div
            className="hud-pill hud-goal-pill"
            data-testid="hud-goal"
            data-completed={String(objectiveDisp.isComplete)}
            title={`${state.objective.label}: ${objectiveDisp.progressText}`}
          >
            <span className="hud-compact">{shortGoal(state, objectiveDisp.progressText)}</span>
            <span className="hud-full">{objectiveDisp.progressText}</span>
            <span className="hud-full" style={{ opacity: 0.78, fontWeight: 700 }}>{state.objective.label}</span>
          </div>
        </div>

        {/* Top-Center: Shift Label + Clock / Last Call */}
        <div className="hud-group hud-center" data-closing={closing}>
          <div className="hud-pill hud-shift-label" data-testid="hud-shift-label" title={shiftLabel}>
            <span className="hud-compact">{shortShift}</span>
            <span className="hud-full">{shiftLabel}</span>
          </div>
          {floorOnly ? (
            <button
              type="button" data-testid="hud-clock" className="hud-pill hud-clock hud-clean"
              disabled={!mopTarget}
              aria-label={mopTarget ? 'Send Pip to clean the next mess' : 'Cleaning the floor'}
              onClick={() => mopTarget && onCleanFloor(mopTarget.id)}
            >
              {mopTarget ? 'Clean' : 'Cleaning'} ×{state.hazards.spills.length}
            </button>
          ) : (
            <div
              className={`hud-pill hud-clock ${clockDisp.isLastCall ? 'hud-clock-lastcall' : ''}`}
              data-testid="hud-clock"
            >
              {closing ? closingHint : clockDisp.text}
            </div>
          )}
        </div>

        {/* Top-Right: Walkouts + Action Combo + Interactive Controls */}
        <div className="hud-group hud-right">
          <div
            className={`hud-pill hud-walkouts ${walkoutDanger ? 'hud-walkouts-danger' : ''}`}
            data-testid="hud-walkouts"
            data-walkouts={state.walkouts}
            title={`Walkouts: ${state.walkouts} of ${state.maxWalkouts} (5 walkouts ends shift)`}
          >
            <span aria-hidden="true">💔</span>
            <span>
              {state.walkouts}/{state.maxWalkouts}
            </span>
          </div>

          <div
            className="hud-pill hud-combo"
            data-testid="hud-combo"
            data-streak={state.actionChain.streak}
            data-active={String(comboActive)}
            title="Action Chain Multiplier"
          >
            {comboActive ? `🔥 ×${state.actionChain.streak}` : `×${Math.max(1, state.actionChain.streak)}`}
          </div>

          <div className="hud-controls">
            <button
              type="button"
              className={`hud-btn ${state.speedMultiplier === 1.5 ? 'hud-btn-active' : ''}`}
              data-testid="btn-speed-toggle"
              aria-pressed={state.speedMultiplier === 1.5}
              data-speed={state.speedMultiplier}
              title="Toggle 1x / 1.5x Diner Speed"
              onClick={onToggleSpeed}
            >
              {state.speedMultiplier === 1.5 ? '1.5×' : '1×'}
            </button>

            <button
              type="button"
              className={`hud-btn ${sfxMuted ? 'hud-btn-muted' : ''}`}
              data-testid="btn-hud-mute-sfx"
              aria-pressed={sfxMuted}
              data-muted={String(sfxMuted)}
              title={sfxMuted ? 'Unmute Sound Effects' : 'Mute Sound Effects'}
              onClick={onToggleSfx}
            >
              {sfxMuted ? 'SFX✕' : 'SFX'}
            </button>

            <button
              type="button"
              className={`hud-btn ${bgmMuted ? 'hud-btn-muted' : ''}`}
              data-testid="btn-hud-mute-bgm"
              aria-pressed={bgmMuted}
              data-muted={String(bgmMuted)}
              title={bgmMuted ? 'Unmute Diner Swing Music' : 'Mute Diner Swing Music'}
              onClick={onToggleBgm}
            >
              {bgmMuted ? '♫✕' : '♫'}
            </button>

            <button
              type="button"
              className="hud-btn hud-btn-pause"
              data-testid="btn-pause"
              title="Pause Shift (Space / Esc)"
              onClick={onPause}
            >
              ❚❚
            </button>
          </div>
        </div>
      </header>

      {showPortraitBanner && (
        <div className="portrait-rotate-banner" role="status" data-testid="portrait-rotate-banner">
          <span>Tap to walk. Swipe to pan. Pinch to zoom.</span>
          <button
            type="button"
            className="btn-enamel btn-gold btn-sm"
            data-testid="btn-dismiss-rotate"
            onClick={onDismissPortraitBanner}
          >
            Dismiss
          </button>
        </div>
      )}
    </>
  );
}
