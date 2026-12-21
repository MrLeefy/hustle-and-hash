import type { TutorialToastItem } from '../helpers/tutorials';

export interface TutorialToastProps {
  toast: TutorialToastItem | null;
  onDismiss: () => void;
}

/**
 * Non-blocking contextual tutorial toast anchored at bottom-center.
 * Outer container strictly uses `pointer-events: none` so gameplay clicks/drags
 * are NEVER blocked; only the tiny dismiss button accepts clicks.
 */
export function TutorialToast({ toast, onDismiss }: TutorialToastProps) {
  if (!toast) return null;

  return (
    <div className="tutorial-toast-wrap" role="status" aria-live="polite">
      <div className="tutorial-toast-card" data-guide={!toast.title}>
        <div className="tutorial-toast-text">
          {toast.title && <strong>{toast.title}</strong>}
          <span>{toast.body}</span>
        </div>
        <button
          type="button"
          className="tutorial-toast-dismiss"
          aria-label="Dismiss tip"
          onClick={onDismiss}
        >
          Hide
        </button>
      </div>
    </div>
  );
}
