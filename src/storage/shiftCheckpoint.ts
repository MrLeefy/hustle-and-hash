import { getEndlessById, getLevelById, guestsThrough, BOOST_LIST, cleanTipLooks, CUSTOMER_ARCHETYPES, SEAT_COLORS, VENUE_LAYOUTS, VENUES } from '../data';
import { buildDebugSnapshot, cloneGameState, dispatchAction, stepSimulation, validRoomFeature } from '../engine';
import { forgetProfile, profileSuffix } from '../native/profiles';
import { SAVE_STORAGE_KEY } from './persistence';
import type { RoomCamera } from '../renderer/camera';
import type { GameState, PartyState, StyleId, Vec2, VenueId } from '../types';

// A live shift belongs to this installation. It should never replace the
// player's career save or enter the cloud merge as a new purchase.
export const SHIFT_KEY = 'hustle_hash_shift_v1' + profileSuffix;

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
}

export interface ShiftCheckpoint {
  state: GameState;
  views?: RoomViews;
  /** Worn pieces that add coins, as they were when the shift started. */
  tipLooks?: StyleId[];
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

// Closing time waits for every party to leave. A stranded diner can
// otherwise survive a test tick and keep the entire shift open forever.
const partyLocation: Record<PartyState, 'line' | 'table' | 'leaving'> = {
  ARRIVING: 'line', WAITING_IN_LINE: 'line', WAITING_BLUE_HEARTS: 'line',
  WALKING_TO_TABLE: 'table', READING_MENU: 'table', READY_TO_ORDER: 'table',
  WAITING_FOR_FOOD: 'table', EATING: 'table', READY_FOR_CHECK: 'table',
  JINX_ESCAPING: 'leaving', PAID_LEAVING: 'leaving', WALKOUT_ANGRY: 'leaving', WALKOUT_JINX: 'leaving',
};

function validKitchen({ stoveSlots, maxStoveSlots, passSlots, maxPassSlots }: GameState['kitchen']) {
  return maxStoveSlots > 0 && stoveSlots.length === maxStoveSlots &&
    stoveSlots.every((slot, i) => slot.slotIndex === i) &&
    maxPassSlots > 0 && passSlots.length === maxPassSlots &&
    passSlots.every((slot, i) => slot.slotIndex === i && validPoint(slot.pos));
}

// One simulation tick doesn't visit every seat, queued stop or waiting
// diner. Check those references before a damaged checkpoint reaches play.
function validFloor(state: GameState) {
  const tables = new Map(state.tables.map(t => [t.id, t]));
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
    state.parties.every(p => {
      if (!Object.hasOwn(CUSTOMER_ARCHETYPES, p.archetype) || !Object.hasOwn(partyLocation, p.state) ||
          !Number.isFinite(p.stateTimer) || !Number.isFinite(p.stateDuration) ||
          !Number.isFinite(p.hearts) || !validPoint(p.pos) || !validPoint(p.targetPos)) return false;
      const location = partyLocation[p.state];
      if (line.has(p.id) !== (location === 'line')) return false;
      if (location === 'table') {
        if (!p.assignedTableId || tables.get(p.assignedTableId)?.occupiedByPartyId !== p.id) return false;
      } else if (p.assignedTableId !== null) return false;
      return !p.members || (p.members.length === p.size &&
        p.members.every(m => Object.hasOwn(CUSTOMER_ARCHETYPES, m.archetype)));
    }) &&
    validPoint(state.waitress.pos) && state.waitress.waypoints.every(validPoint) &&
    (!state.waitress.currentTask || validPoint(state.waitress.currentTask.targetPos)) &&
    state.waitress.queue.every(task => validPoint(task.targetPos));
}

export function loadShift(store = localStore(), unlockedVenues?: readonly VenueId[]): ShiftCheckpoint | null {
  try {
    const raw = store?.getItem(SHIFT_KEY);
    if (!raw) return null;
    const { state, views, tipLooks, coffeeRounds }: ShiftCheckpoint & { coffeeRounds?: number } = JSON.parse(raw);
    const config = state.mode === 'career' ? getLevelById(state.levelId) : getEndlessById(state.levelId);
    if (!config || config.venueId !== state.venueId || state.result ||
        (state.mode !== 'career' && state.mode !== 'endless') ||
        !['active', 'paused', 'last_call'].includes(state.status) ||
        !Number.isFinite(state.elapsedSec) || state.elapsedSec < 0 ||
        !Number.isFinite(state.score) || !Number.isInteger(state.rngState) ||
        state.tables.length < 4 || state.tables.length > 7 || !validFloor(state) || !validKitchen(state.kitchen) ||
        !validRoomFeature(state) ||
        state.activeBoosts.some(id => !BOOST_LIST.some(boost => boost.id === id)) ||
        state.waitress.maxHands !== (state.activeBoosts.includes('carry_four') ? 4 : 2)) return null;

    // Previous builds started another conversation after Gus had paid.
    // Release only that hold, keeping any pending destinations and items.
    for (const p of state.parties) {
      if (p.archetype !== 'gus' || !p.chatTimer || partyLocation[p.state] !== 'leaving') continue;
      p.chatTimer = 0;
      if (state.waitress.animState === 'soothe') {
        state.waitress.taskTimer = 0;
        state.waitress.animState = 'idle';
      }
    }
    // Older shifts counted two cups. Credit cups already delivered and
    // never reopen a check that's already been requested or paid.
    if (!coffeeRounds) {
      for (const p of state.parties) {
        if (p.archetype !== 'fizz' || p.state === 'READY_FOR_CHECK' || partyLocation[p.state] === 'leaving') continue;
        p.coursesRemaining = Math.min(CUSTOMER_ARCHETYPES.fizz.defaultCourses, p.coursesRemaining + 1);
      }
    }
    // Older checkpoints predate guest unlocks. Preserve guests already in
    // the room and use the player's earned restaurants for future arrivals.
    const level = state.mode === 'career' ? getLevelById(state.levelId)! : {};
    const through = guestsThrough(level, state.venueId, unlockedVenues);
    if ('weekly' in level || !Number.isInteger(state.guestVenueIndex) || state.guestVenueIndex < VENUES[state.venueId].orderIndex ||
        (unlockedVenues && state.guestVenueIndex > through)) state.guestVenueIndex = through;

    // Legacy builds numbered floor taps like jobs. Retain a solo walk's
    // remaining path, but never resume a detour ahead of real work.
    const dizzy = state.waitress;
    const legacyWalk = (task: { actionType: string } | null) => task?.actionType === 'WALK_TO';
    dizzy.queue = dizzy.queue.filter(task => !legacyWalk(task));
    if (legacyWalk(dizzy.currentTask)) {
      dizzy.currentTask = null;
      if (dizzy.queue.length) dizzy.waypoints = [];
    }

    // Some of the stations have moved since older checkpoints were saved.
    const { podiumPos, podiumServicePos, jukeboxPos, jukeboxServicePos, dishBinPos, dishBinServicePos, helperDockPos } =
      VENUE_LAYOUTS[state.venueId].stations;
    const movedPodium = state.stations.podium.pos.y !== podiumPos.y;
    Object.assign(state.stations.podium, { pos: { ...podiumPos }, servicePos: { ...podiumServicePos } });
    Object.assign(state.stations.jukebox, { pos: { ...jukeboxPos }, servicePos: { ...jukeboxServicePos } });
    Object.assign(state.stations.dishBin, { pos: { ...dishBinPos }, servicePos: { ...dishBinServicePos } });
    const { helper } = state.stations;
    if (helper) {
      if (helper.state === 'docked') helper.pos = { ...helperDockPos };
      helper.dockPos = { ...helperDockPos };
    }
    if (movedPodium) state.waitress.waypoints = [];
    for (const task of [state.waitress.currentTask, ...state.waitress.queue]) {
      const moved = task?.actionType === 'DROP_DISH_BIN' ? dishBinServicePos
        : task?.actionType === 'PICK_UP_MENU' && movedPodium ? podiumServicePos
        : task?.actionType === 'ACTIVATE_JUKEBOX' ? jukeboxServicePos : null;
      if (!task || !moved) continue;
      task.targetPos = { ...moved };
      if (task === state.waitress.currentTask) state.waitress.waypoints = [];
    }

    // Exercise the engine's nested state readers on a disposable copy. A bad
    // or incompatible checkpoint must never prevent booting the main menu.
    // Never let a corrupt multiplier stall the clock or make the fixed-step
    // loop unbounded. Keep the rest of the run, including purchased boosts.
    if (state.speedMultiplier !== 1 && state.speedMultiplier !== 1.5) state.speedMultiplier = 1;
    if (state.arrivalPace !== undefined && !(state.arrivalPace >= 1 && state.arrivalPace <= 2)) delete state.arrivalPace;
    if (state.comeback !== undefined && !(state.comeback >= .4 && state.comeback <= 1)) delete state.comeback;
    const restored = cloneGameState(state);
    restored.pendingEvents = [];
    const ready = dispatchAction(restored, { type: 'SET_PAUSED', paused: false });
    buildDebugSnapshot(stepSimulation(ready, 1 / 60));
    return {
      state: ready,
      // Older checkpoints also hold a view for an upright phone.
      views: views && validView(views.landscape) ? { landscape: views.landscape } : undefined,
      tipLooks: cleanTipLooks(tipLooks),
    };
  } catch {
    return null;
  }
}

/** Part of deleting an account: nothing of that player stays on this device. */
export function eraseDeviceCareer(store = localStore()) {
  clearShift(store);
  try {
    store?.removeItem(SAVE_STORAGE_KEY);
    forgetProfile();
  } catch { /* Storage unavailable. */ }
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
      const next = JSON.stringify({ writer, state, views, tipLooks: initial.tipLooks, coffeeRounds: CUSTOMER_ARCHETYPES.fizz.defaultCourses });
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
  return { initial, write, finish, ownsShift, prepareUpdate, get finished() { return finished; } };
}

export type ShiftRun = ReturnType<typeof beginShift>;
