// Strictly read-only window.__HUSTLE_DEBUG__ handle builder (ZERO mutators / cheat hooks).

import { buildDebugSnapshot } from '../../engine';
import { computeViewport, getInteractiveBounds } from '../../renderer';
import type {
  CanvasRectLike,
  GameDebugHandle,
  GameState,
  InteractiveBound,
  ViewportTransform,
} from '../../types';

/**
 * Constructs a frozen, strictly read-only `GameDebugHandle` exposing ONLY
 * `getSnapshot()` and `getInteractiveBounds()`.
 * Measuring `getCanvasRect()` live guarantees pixel-exact parity with `clientToWorld`
 * immediately after viewport resizes.
 */
export function createReadOnlyDebugHandle(
  getState: () => GameState,
  getCanvasRect: () => CanvasRectLike | null,
  getDpr: () => number,
  project: (vp: ViewportTransform) => ViewportTransform = vp => vp,
  shown: (state: GameState) => GameState = state => state,
): Readonly<GameDebugHandle> {
  const handle: GameDebugHandle = {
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
      const view = project(vp);
      const rawBounds = getInteractiveBounds(shown(getState()), rect, view);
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
