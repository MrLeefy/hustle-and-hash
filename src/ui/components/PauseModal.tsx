import { dialogFocus } from '../helpers/dialogFocus';
import { useEffect, useRef, useState } from 'react';
import type { GameState } from '../../types';
import { getLevelById } from '../../data';
import { formatObjectiveDisplay, modeLabel } from '../helpers/shiftFlow';

export interface PauseModalProps {
  state: GameState;
  onResume: () => void;
  onRestartShift: () => void;
  onQuitToMap: () => void;
}

export function PauseModal({
  state,
  onResume,
  onRestartShift,
  onQuitToMap,
}: PauseModalProps) {
  const [showFloor, setShowFloor] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const resumeBtnRef = useRef<HTMLButtonElement | null>(null);
  const objDisplay = formatObjectiveDisplay(state.objective, state.endlessWave);
  const challenge = getLevelById(state.levelId)?.mastery;

  useEffect(() => {
    resumeBtnRef.current?.focus();
  }, [showFloor]);

  return (
    <div
      className="modal-backdrop pause-backdrop"
      data-testid="pause-backdrop"
      data-view-floor={showFloor}
      role="presentation"
      onClick={event => {
        if (event.target === event.currentTarget) setShowFloor(visible => !visible);
      }}
    >
      <div
        className="modal-panel pause-panel"
        ref={dialogFocus} role="dialog"
        aria-modal="true"
        aria-labelledby="pause-heading"
        data-testid="modal-pause"
      >
        <div className="modal-header">
          <h2 id="pause-heading" className="modal-title">
            Paused · {modeLabel(state.levelId)}{state.levelId.startsWith('weekly_') ? '' : ' Mode'}
          </h2>
          {showFloor && (
            <button
              type="button"
              data-testid="btn-pause-menu"
              className="btn-enamel btn-sm btn-teal"
              onClick={() => setShowFloor(false)}
            >
              Menu
            </button>
          )}
        </div>
        {!showFloor && (
          <div className="modal-body pause-goal" data-testid="pause-goal-reminder">
            {confirmRestart
              ? <div role="status">Start this shift over? Tips and progress from it will be lost.</div>
              : <>
                <div>{state.objective.label} <strong>{objDisplay.progressText}</strong></div>
                {challenge && <small>{challenge.rules}</small>}
              </>}
          </div>
        )}
        <div className="modal-footer">
          <button
            type="button"
            className="btn-enamel btn-wood btn-sm"
            data-testid="btn-quit-to-map"
            aria-label="Exit to Map"
            onClick={onQuitToMap}
          >
            Map
          </button>
          <button
            type="button"
            className={`btn-enamel btn-sm ${confirmRestart ? 'btn-cherry' : 'btn-gold'}`}
            data-testid="btn-restart-shift"
            data-confirm={confirmRestart}
            aria-label={confirmRestart ? 'Confirm Restart' : 'Restart Shift'}
            onClick={() => { if (confirmRestart) onRestartShift(); else setConfirmRestart(true); }}
          >
            {confirmRestart ? 'Start over' : 'Restart'}
          </button>
          <button
            ref={resumeBtnRef}
            type="button"
            className="btn-enamel btn-green"
            data-testid="btn-resume"
            aria-label="Resume Shift"
            onClick={onResume}
          >
            Resume
          </button>
        </div>
      </div>
    </div>
  );
}
