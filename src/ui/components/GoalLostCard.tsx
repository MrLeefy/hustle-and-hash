export interface GoalLostCardProps {
  onRestart: () => void;
  onKeepPlaying: () => void;
}

/** Offered once when the goal can't be met any more. The shift carries on behind it. */
export function GoalLostCard({ onRestart, onKeepPlaying }: GoalLostCardProps) {
  return (
    <div className="tutorial-toast-wrap" role="status" data-testid="goal-lost">
      <div className="tutorial-toast-card goal-lost-card">
        <div className="tutorial-toast-text">
          <strong>Goal missed.</strong>
          <span>Start over, or play on for tips.</span>
        </div>
        <button type="button" className="btn-enamel btn-gold btn-sm" data-testid="btn-goal-restart" onClick={onRestart}>
          Start over
        </button>
        <button type="button" className="btn-enamel btn-wood btn-sm" data-testid="btn-goal-keep" onClick={onKeepPlaying}>
          Play on
        </button>
      </div>
    </div>
  );
}
