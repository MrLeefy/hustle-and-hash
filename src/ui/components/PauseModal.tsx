import { dialogFocus } from '../helpers/dialogFocus';
import { useEffect, useRef, useState } from 'react';
import type { GameState } from '../../types';
import { CUSTOMER_ARCHETYPES, CUSTOMER_LIST, getLevelById, guestUnlocked } from '../../data';
import { guestPortraitStyle } from '../../renderer/art';
import { expectedGuests } from '../helpers/shiftGuests';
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
  const [guide, setGuide] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const resumeBtnRef = useRef<HTMLButtonElement | null>(null);
  const objDisplay = formatObjectiveDisplay(state.objective, state.endlessWave);
  const challenge = getLevelById(state.levelId)?.mastery;

  useEffect(() => {
    if (!guide) {
      resumeBtnRef.current?.focus();
      return;
    }
    // Android Back dispatches Escape. Close the guide before resuming play.
    const back = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' && event.key !== 'Backspace') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) setGuide(false);
    };
    window.addEventListener('keydown', back, true);
    return () => window.removeEventListener('keydown', back, true);
  }, [showFloor, guide]);

  if (guide) return <GuestGuide state={state} close={() => setGuide(false)} />;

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
          {!showFloor && !confirmRestart && (
            <button type="button" data-testid="btn-guest-guide" className="btn-enamel btn-teal btn-sm"
              aria-label="Guest personalities" onClick={() => setGuide(true)}>
              Guests
            </button>
          )}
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

function GuestGuide({ state, close }: { state: GameState; close: () => void }) {
  const here = new Set(state.parties.flatMap(p =>
    p.assignedTableId || state.waitingQueueIds.includes(p.id)
      ? p.members?.map(m => m.archetype) ?? [p.archetype] : []));
  const expected = new Set(expectedGuests(state.levelId, state.guestVenueIndex));
  const other = CUSTOMER_LIST.map(g => g.id).filter(id =>
    !here.has(id) && !expected.has(id) && guestUnlocked(id, state.guestVenueIndex));
  const groups = [
    { title: 'Here now', ids: [...here] },
    { title: 'This shift', ids: [...expected].filter(id => !here.has(id)) },
    { title: 'Other guests', ids: other },
  ];
  return (
    <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <div className="modal-panel guest-guide" ref={dialogFocus} role="dialog" aria-modal="true"
        aria-labelledby="guide-title" data-testid="modal-pause">
        <div className="modal-header">
          <h2 id="guide-title" className="modal-title">Guest personalities</h2>
          <button type="button" className="btn-enamel btn-sm btn-teal" data-testid="btn-guide-back"
            onClick={close}>Back to Pause</button>
        </div>
        <div className="modal-body" tabIndex={0} data-testid="guest-guide">
          {groups.map(({ title, ids }) => ids.length > 0 && (
            <section key={title}>
              <h3>{title}</h3>
              <div className="guide-cards">
                {ids.map(id => {
                  const guest = CUSTOMER_ARCHETYPES[id];
                  return (
                    <article key={id} data-guest={id}>
                      <div className="guide-portrait"><span className="guest-face" style={guestPortraitStyle(id)} /></div>
                      <div>
                        <h4>{guest.name}</h4>
                        <strong>{guest.subtitle}</strong>
                        <p>{guest.description}</p>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
