import { HomeButton } from './HomeAccess';
import { OrientationPicker } from './OrientationPicker';
import { useEffect, useRef } from 'react';
import type { GameState } from '../../types';
import { formatObjectiveDisplay } from '../helpers/shiftFlow';

export interface PauseModalProps {
  state: GameState;
  sfxMuted: boolean;
  bgmMuted: boolean;
  colorblindPatterns: boolean;
  onResume: () => void;
  onRestartShift: () => void;
  onQuitToMap: () => void;
  onToggleSfx: () => void;
  onToggleBgm: () => void;
  onToggleColorblind: () => void;
}

export function PauseModal({
  state,
  sfxMuted,
  bgmMuted,
  colorblindPatterns,
  onResume,
  onRestartShift,
  onQuitToMap,
  onToggleSfx,
  onToggleBgm,
  onToggleColorblind,
}: PauseModalProps) {
  const resumeBtnRef = useRef<HTMLButtonElement | null>(null);
  const [star1, star2, star3] = state.starThresholds;
  const objDisplay = formatObjectiveDisplay(state.objective, state.endlessWave);

  useEffect(() => {
    resumeBtnRef.current?.focus();
  }, []);

  return (
    <div className="modal-backdrop" role="presentation">
      <div
        className="modal-panel pause-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pause-heading"
        data-testid="modal-pause"
      >
        <div className="modal-header">
          <h2 id="pause-heading" className="modal-title">
            Shift Paused
          </h2>
          <HomeButton />
        </div>

        <div className="modal-body">
          <div className="preshift-box" data-testid="pause-goal-reminder">
            <div className="preshift-box-label">Story Goal Reminder</div>
            <div className="preshift-goal-text">
              {state.objective.label} — {objDisplay.progressText}
            </div>
            <div className="preshift-stars-row" style={{ marginTop: 8 }}>
              <span>★1: ${star1.toLocaleString()}</span>
              <span>★2: ${star2.toLocaleString()}</span>
              <span>★3: ${star3.toLocaleString()}</span>
            </div>
            <div style={{ marginTop: 6, fontSize: 12, fontWeight: 700, color: '#5c4134' }}>
              Walkouts: {state.walkouts}/{state.maxWalkouts} (5 walkouts fails the shift!)
            </div>
          </div>

          <div className="preshift-box">
            <div className="preshift-box-label">Audio &amp; Visual Options</div>
            <div className="pause-toggles">
              <button
                type="button"
                className={`btn-enamel btn-sm ${sfxMuted ? 'btn-chrome' : 'btn-teal'}`}
                aria-pressed={sfxMuted}
                onClick={onToggleSfx}
              >
                {sfxMuted ? 'SFX: OFF' : 'SFX: ON'}
              </button>
              <button
                type="button"
                className={`btn-enamel btn-sm ${bgmMuted ? 'btn-chrome' : 'btn-teal'}`}
                aria-pressed={bgmMuted}
                onClick={onToggleBgm}
              >
                {bgmMuted ? 'Music: OFF' : 'Music: ON'}
              </button>
              <button
                type="button"
                className={`btn-enamel btn-sm ${colorblindPatterns ? 'btn-green' : 'btn-chrome'}`}
                aria-pressed={colorblindPatterns}
                onClick={onToggleColorblind}
              >
                {colorblindPatterns ? 'Seat shapes ◆●▲★■ ON' : 'Seat shapes OFF'}
              </button>
            </div>
            <p className="seat-hint">Shapes show seat colors. Match an outfit for bonus points and up to one heart.</p>
            <OrientationPicker />
          </div>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn-enamel btn-wood btn-sm"
            data-testid="btn-quit-to-map"
            onClick={onQuitToMap}
          >
            Exit to Map
          </button>
          <button
            type="button"
            className="btn-enamel btn-gold btn-sm"
            data-testid="btn-restart-shift"
            onClick={onRestartShift}
          >
            Restart Shift
          </button>
          <button
            ref={resumeBtnRef}
            type="button"
            className="btn-enamel btn-green"
            data-testid="btn-resume"
            onClick={onResume}
          >
            Resume Shift
          </button>
        </div>
      </div>
    </div>
  );
}
