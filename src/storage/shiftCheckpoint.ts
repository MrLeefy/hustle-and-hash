import { getEndlessById, getLevelById, BOOST_LIST, CUSTOMER_ARCHETYPES, SEAT_COLORS } from '../data';
import { buildDebugSnapshot, cloneGameState, dispatchAction, stepSimulation } from '../engine';
import type { RoomCamera } from '../renderer/camera';
import type { GameState, Vec2 } from '../types';

// A live shift belongs to this installation. It should never replace the
// player's career save or enter the cloud merge as a new purchase.
export const SHIFT_KEY = 'hustle_hash_shift_v1';

const UPDATE_KEY = 'hustle_hash_update_resume';

export function takeUpdateResume(session: Store | null, store = localStore()) {
  try {
    const marker = session?.getItem(UPDATE_KEY);
    if (!marker) return false;
    session?.removeItem(UPDATE_KEY);
    const raw = store?.getItem(SHIFT_KEY);
    return !!raw && JSON.parse(raw).writer === marker;
  } catch {
    return false;
  }
}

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

function validPoint(point: Vec2) {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

// One simulation tick doesn't visit every seat, queued stop or waiting
// diner. Check those references before a damaged checkpoint reaches play.
function validFloor(state: GameState) {
  const tables = new Set(state.tables.map(t => t.id));
  const parties = new Map(state.parties.map(p => [p.id, p]));
  const line = new Set(state.waitingQueueIds);
  return tables.size === state.tables.length && parties.size === state.parties.length &&
    line.size === state.waitingQueueIds.length && state.waitingQueueIds.every(id => parties.has(id)) &&
    state.tables.every(t => {
      const seated = t.occupiedByPartyId === null || parties.get(t.occupiedByPartyId)?.assignedTableId === t.id;
      return seated && [2, 4, 6].includes(t.capacity) && validPoint(t.pos) && validPoint(t.servicePos) &&
        t.seatOffsets.length === t.capacity && t.seatOffsets.every(validPoint) &&
        t.tableColors.length === t.capacity && t.tableColors.every(c => c === null || SEAT_COLORS.includes(c));
    }) &&
    state.parties.every(p => Object.hasOwn(CUSTOMER_ARCHETYPES, p.archetype) &&
      (!p.assignedTableId || tables.has(p.assignedTableId)) &&
      (!p.members || (p.members.length === p.size && p.members.every(m => Object.hasOwn(CUSTOMER_ARCHETYPES, m.archetype))))) &&
    validPoint(state.waitress.pos) && state.waitress.waypoints.every(validPoint) &&
    (!state.waitress.currentTask || validPoint(state.waitress.currentTask.targetPos)) &&
    state.waitress.queue.every(task => validPoint(task.targetPos));
}

export function loadShift(store = localStore()): ShiftCheckpoint | null {
  try {
    const raw = store?.getItem(SHIFT_KEY);
    if (!raw) return null;
    const { state, views }: ShiftCheckpoint = JSON.parse(raw);
    const config = state.mode === 'career' ? getLevelById(state.levelId) : getEndlessById(state.levelId);
    if (!config || config.venueId !== state.venueId || state.result ||
        (state.mode !== 'career' && state.mode !== 'endless') ||
        !['active', 'paused', 'last_call'].includes(state.status) ||
        !Number.isFinite(state.elapsedSec) || state.elapsedSec < 0 ||
        !Number.isFinite(state.score) || !Number.isInteger(state.rngState) ||
        state.tables.length < 4 || state.tables.length > 7 || !validFloor(state) ||
        state.activeBoosts.some(id => !BOOST_LIST.some(boost => boost.id === id)) ||
        state.waitress.maxHands !== (state.activeBoosts.includes('carry_four') ? 4 : 2)) return null;

    // Exercise the engine's nested state readers on a disposable copy. A bad
    // or incompatible checkpoint must never prevent booting the main menu.
    // Never let a corrupt multiplier stall the clock or make the fixed-step
    // loop unbounded. Keep the rest of the run, including purchased boosts.
    if (state.speedMultiplier !== 1 && state.speedMultiplier !== 1.5) state.speedMultiplier = 1;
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
  // Remember an empty slot as well as a saved one. Even if our initial
  // write fails, a later retry may only replace what we started with.
  let lastWrite: string | null | undefined;
  let finished = false;
  function ownsShift() {
    if (finished) return false;
    try {
      const current = store?.getItem(SHIFT_KEY);
      if (lastWrite === undefined) lastWrite = current;
      return current === lastWrite;
    } catch {
      return true;
    }
  }
  function write(state: GameState, views?: RoomViews) {
    if (!store || state.result || !ownsShift()) return false;
    try {
      const next = JSON.stringify({ writer, state, views });
      if (lastWrite !== next) store.setItem(SHIFT_KEY, next);
      lastWrite = next;
      return true;
    } catch {
      // Leave the previous valid checkpoint intact on quota errors.
      return false;
    }
  }
  // Never navigate away if storage is blocked, the checkpoint is invalid,
  // or a different tab has taken over. The marker belongs to this tab only.
  function prepareUpdate(state: GameState, views: RoomViews, session: Store | null) {
    if (!session || !write(state, views) || !ownsShift() || !loadShift(store)) return false;
    try {
      session.setItem(UPDATE_KEY, writer);
      return session.getItem(UPDATE_KEY) === writer;
    } catch {
      return false;
    }
  }
  function finish() {
    if (!ownsShift()) return false;
    finished = true;
    clearShift(store);
    return true;
  }
  write(initial.state, initial.views);
  return { initial, write, finish, ownsShift, prepareUpdate };
}

export type ShiftRun = ReturnType<typeof beginShift>;
