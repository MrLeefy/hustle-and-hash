// Strictly read-only window.__DINER_DASH_DEBUG__ handle builder (ZERO mutators / cheat hooks).

import { buildDebugSnapshot } from '../../engine';
import { computeViewport, getInteractiveBounds } from '../../renderer';
import type {
  CanvasRectLike,
  DinerDashDebugHandle,
  GameState,
  InteractiveBound,
} from '../../types';

/**
 * Constructs a frozen, strictly read-only `DinerDashDebugHandle` exposing ONLY
 * `getSnapshot()` and `getInteractiveBounds()`.
 * Measuring `getCanvasRect()` live guarantees pixel-exact parity with `clientToWorld`
 * immediately after viewport resizes.
 */
export function createReadOnlyDebugHandle(
  getState: () => GameState,
  getCanvasRect: () => CanvasRectLike | null,
  getDpr: () => number,
): Readonly<DinerDashDebugHandle> {
  const handle: DinerDashDebugHandle = {
    getSnapshot() {
      return buildDebugSnapshot(getState());
    },
    getInteractiveBounds(): readonly InteractiveBound[] {
      const rect = getCanvasRect();
      if (!rect || rect.width < 1 || rect.height < 1) {
        return Object.freeze([]);
      }
      const dpr = getDpr();
      const vp = computeViewport(rect.width, rect.height, Number.isFinite(dpr) && dpr > 0 ? dpr : 1);
      const rawBounds = getInteractiveBounds(getState(), rect, vp);
      return Object.freeze(
        rawBounds.map((bound) =>
          Object.freeze({
            ...bound,
            ...(bound.meta ? { meta: Object.freeze({ ...bound.meta }) } : {}),
          }),
        ),
      );
    },
  };

  return Object.freeze(handle);
}
