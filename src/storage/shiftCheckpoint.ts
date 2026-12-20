import { getEndlessById, getLevelById, VENUE_LAYOUTS, BOOST_LIST } from '../data';
import { buildDebugSnapshot, cloneGameState, dispatchAction, stepSimulation } from '../engine';
import type { RoomCamera } from '../renderer/camera';
import type { GameState } from '../types';

// A live shift belongs to this installation. It should never replace the
// player's career save or enter the cloud merge as a new purchase.
export const SHIFT_KEY = 'hustle_hash_shift_v1';

export interface RoomViews {
  landscape: RoomCamera;
  portrait: RoomCamera;
}

export interface ShiftCheckpoint {
  state: GameState;
  views?: RoomViews;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function localStore(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function validView(view?: RoomCamera) {
  return view && Number.isFinite(view.x) && Number.isFinite(view.y) &&
    Number.isFinite(view.zoom) && view.zoom >= 1 && view.zoom <= 5;
}

export function loadShift(store = localStore()): ShiftCheckpoint | null {
  try {
    const raw = store?.getItem(SHIFT_KEY);
    if (!raw) return null;
    const { state, views }: ShiftCheckpoint = JSON.parse(raw);
    const config = state.mode === 'career' ? getLevelById(state.levelId) : getEndlessById(state.levelId);
    if (!config || config.venueId !== state.venueId || state.result ||
        !['active', 'paused', 'last_call'].includes(state.status) ||
        !Number.isFinite(state.elapsedSec) || state.elapsedSec < 0 ||
        !Number.isFinite(state.score) || !Number.isInteger(state.rngState) ||
        state.tables.length !== VENUE_LAYOUTS[state.venueId].tables.length ||
        state.activeBoosts.some(id => !BOOST_LIST.some(boost => boost.id === id)) ||
        state.waitress.maxHands !== (state.activeBoosts.includes('carry_four') ? 4 : 2)) return null;

    // Exercise the engine's nested state readers on a disposable copy. A bad
    // or incompatible checkpoint must never prevent booting the main menu.
    const restored = cloneGameState(state);
    restored.pendingEvents = [];
    const ready = dispatchAction(restored, { type: 'SET_PAUSED', paused: false });
    buildDebugSnapshot(stepSimulation(ready, 1 / 60));
    return {
      state: ready,
      views: validView(views?.portrait) && validView(views?.landscape) ? views : undefined,
    };
  } catch {
    return null;
  }
}

export function clearShift(store = localStore()) {
  try { store?.removeItem(SHIFT_KEY); } catch { /* Storage unavailable. */ }
}

export function beginShift(initial: ShiftCheckpoint, store = localStore()) {
  // Only the latest tab to start or resume this run may update it. In
  // particular, a pagehide from an old tab must not revive a finished run.
  const writer = Date.now() + '-' + Math.random().toString(36).slice(2);
  let lastWrite: string | undefined;
  let finished = false;
  function ownsShift() {
    if (finished) return false;
    try {
      return !lastWrite || store?.getItem(SHIFT_KEY) === lastWrite;
    } catch {
      return true;
    }
  }
  function write(state: GameState, views?: RoomViews) {
    if (!store || state.result || !ownsShift()) return;
    try {
      const next = JSON.stringify({ writer, state, views });
      if (lastWrite !== next) store.setItem(SHIFT_KEY, next);
      lastWrite = next;
    } catch {
      // Leave the previous valid checkpoint intact on quota errors.
    }
  }
  function finish() {
    if (!ownsShift()) return false;
    finished = true;
    clearShift(store);
    return true;
  }
  write(initial.state, initial.views);
  return { initial, write, finish, ownsShift };
}

export type ShiftRun = ReturnType<typeof beginShift>;
