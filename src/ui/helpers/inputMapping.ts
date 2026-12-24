// Pure pointer/hit-test/keyboard -> GameAction mapping helpers (Node-testable, zero DOM globals).

import {
  DOUBLE_TAP_WINDOW_MS,
  DRAG_THRESHOLD_PX,
  HUD_SAFE_TOP_Y,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../../data';
import { evaluateSeatingPreview } from '../../engine';
import { matchBadgeAt, onBoothArtwork } from '../../renderer/hitTest';
import { getWorldInteractiveEntries } from '../../renderer';
import type {
  DragPreviewState,
  GameAction,
  GameState,
  HitTarget,
  InteractiveBoundKind,
  Vec2,
} from '../../types';

export interface DoubleTapTracker {
  readonly tableId: string;
  readonly timeMs: number;
  readonly wasReadyForCheck: boolean;
}

export interface HitMappingResult {
  readonly action: GameAction | null;
  readonly nextTableTap: DoubleTapTracker | null;
}

export type KeyMappingResult = GameAction | 'TOGGLE_MUTE' | null;

/**
 * Targets that fire immediately on pointerdown (all targets except draggable waiting parties).
 * Firing fast targets (boss_attack, paparazzi, jinx_escaping, rocket_warning) on
 * pointerdown prevents moving entities from escaping before pointerup.
 */
export function isImmediateHitKind(kind: InteractiveBoundKind): boolean {
  return kind !== 'waiting_party';
}

/**
 * Checks whether a waiting party is currently eligible for drag-to-seat (excludes ARRIVING).
 */
export function isPartyDraggable(state: GameState, partyId: string): boolean {
  const party = state.parties.find((p) => p.id === partyId);
  if (!party) return false;
  return party.state === 'WAITING_IN_LINE' || party.state === 'WAITING_BLUE_HEARTS';
}

// Give fingers the same room to drift on a guest as on a booth or station.
export const TOUCH_TARGET_SLOP = 15;

export function hasExceededDragThreshold(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  pointerType?: string,
): boolean {
  return Math.hypot(currentX - startX, currentY - startY) >
    (pointerType === 'touch' ? TOUCH_TARGET_SLOP : DRAG_THRESHOLD_PX);
}

/**
 * Hover and release accept the same painted cushions as tap-to-seat.
 * Intentionally bypasses `hitTestWorld` so higher-priority hazards (`spill`,
 * `rocket_warning`) never shadow a booth underneath a dragged party!
 */
export function findTableAtWorldPos(state: GameState, worldPos: Vec2, partyId = state.selectedPartyId): string | null {
  if (
    !Number.isFinite(worldPos.x) ||
    !Number.isFinite(worldPos.y) ||
    worldPos.x < 0 ||
    worldPos.x > WORLD_WIDTH ||
    worldPos.y < HUD_SAFE_TOP_Y ||
    worldPos.y > WORLD_HEIGHT
  ) {
    return null;
  }

  if (partyId) {
    const booth = matchBadgeAt(state, partyId, worldPos.x, worldPos.y);
    if (booth) return booth.id;
  }
  const entries = getWorldInteractiveEntries(state);
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (entry.kind !== 'table') continue;
    const r = entry.rect;
    if (
      worldPos.x >= r.x &&
      worldPos.x <= r.x + r.width &&
      worldPos.y >= r.y &&
      worldPos.y <= r.y + r.height
    ) {
      return entry.id;
    }
  }

  return state.tables.find(t => !t.occupiedByPartyId && t.cleanState === 'clean' &&
    onBoothArtwork(t, worldPos.x, worldPos.y))?.id ?? null;
}

/**
 * Builds the live `DragPreviewState` for the CanvasRenderer during waiting-party drag.
 */
export function buildDragPreview(
  state: GameState,
  partyId: string,
  pointerWorldPos: Vec2,
): DragPreviewState {
  const hoveredTableId = findTableAtWorldPos(state, pointerWorldPos, partyId);
  const preview = hoveredTableId ? evaluateSeatingPreview(state, partyId, hoveredTableId) : null;

  return {
    partyId,
    pointerWorldPos: { x: pointerWorldPos.x, y: pointerWorldPos.y },
    hoveredTableId,
    canSeatAtHovered: preview?.canSeat ?? false,
    matchedSeatsAtHovered: preview?.matchedSeats ?? 0,
    ...(preview?.rejectReason ? { rejectReason: preview.rejectReason } : {}),
  };
}

/**
 * Resolves a completed drag-and-drop release of a waiting party.
 * Returns `SEAT_PARTY` when dropped over a booth; returns `null` (safe spring-back)
 * when dropped over empty floor, HUD band, or letterbox margins.
 */
export function resolvePartyDropAction(
  state: GameState,
  partyId: string,
  dropWorldPos: Vec2,
): GameAction | null {
  if (!isPartyDraggable(state, partyId)) {
    return null;
  }
  const tableId = findTableAtWorldPos(state, dropWorldPos, partyId);
  if (!tableId) {
    return null;
  }
  return {
    type: 'SEAT_PARTY',
    partyId,
    tableId,
  };
}

/**
 * Exhaustively maps all 14 `HitTarget` kinds (plus `null` empty-floor clicks) to exact `GameAction`s.
 * Enforces:
 * - Tap-to-seat (`SEAT_PARTY`) when `state.selectedPartyId !== null` and a booth is tapped.
 * - original double-tap Check+Bus (`<= 320ms`) on `READY_FOR_CHECK` tables.
 * - Instant non-disruptive interrupts (`boss_attack`, `paparazzi`, `jinx_escaping`).
 */
export function mapHitTargetToAction(
  state: GameState,
  hit: HitTarget | null,
  nowMs: number,
  prevTableTap: DoubleTapTracker | null,
): HitMappingResult {
  if (!hit) {
    if (state.selectedPartyId !== null) {
      return {
        action: { type: 'SELECT_WAITING_PARTY', partyId: null },
        nextTableTap: null,
      };
    }
    return { action: null, nextTableTap: null };
  }

  switch (hit.kind) {
    case 'boss_attack':
      return {
        action: { type: 'TAP_BOSS_ATTACK', attackId: hit.id },
        nextTableTap: null,
      };

    case 'paparazzi':
      return {
        action: { type: 'TAP_PAPARAZZI', paparazziId: hit.id },
        nextTableTap: null,
      };

    case 'jinx_escaping':
      return {
        action: { type: 'TAP_JINX_ESCAPING', partyId: hit.id },
        nextTableTap: null,
      };

    case 'rocket_warning':
      return {
        action: { type: 'TAP_ROCKET_WARNING', rocketId: hit.id },
        nextTableTap: null,
      };

    case 'spill':
      return {
        action: { type: 'TAP_SPILL', spillId: hit.id },
        nextTableTap: null,
      };

    case 'pass_slot':
      if (typeof hit.slotIndex !== 'number' || hit.slotIndex < 0) {
        return { action: null, nextTableTap: null };
      }
      return {
        action: { type: 'TAP_PASS_SLOT', slotIndex: hit.slotIndex },
        nextTableTap: null,
      };

    case 'order_wheel':
      return {
        action: { type: 'TAP_ORDER_WHEEL' },
        nextTableTap: null,
      };

    case 'coffee_station':
      return {
        action: { type: 'TAP_COFFEE_STATION' },
        nextTableTap: null,
      };

    case 'podium':
      return {
        action: { type: 'TAP_PODIUM' },
        nextTableTap: null,
      };

    case 'jukebox':
      return {
        action: { type: 'TAP_JUKEBOX' },
        nextTableTap: null,
      };

    case 'room_feature':
      return {
        action: { type: 'TAP_ROOM_FEATURE' },
        nextTableTap: null,
      };

    case 'snack_station':
      return {
        action: { type: 'TAP_SNACK_STATION' },
        nextTableTap: null,
      };

    case 'dish_bin':
      return {
        action: { type: 'TAP_DISH_BIN' },
        nextTableTap: null,
      };

    case 'waiting_party':
      return {
        action: { type: 'TAP_WAITING_PARTY', partyId: hit.id },
        nextTableTap: null,
      };

    case 'table': {
      // Tap-party -> tap-table seating takes precedence and never primes double-tap.
      if (state.selectedPartyId !== null) {
        return {
          action: {
            type: 'SEAT_PARTY',
            partyId: state.selectedPartyId,
            tableId: hit.id,
          },
          nextTableTap: null,
        };
      }

      const table = state.tables.find((t) => t.id === hit.id);
      const seatedParty =
        table && table.occupiedByPartyId
          ? state.parties.find((p) => p.id === table.occupiedByPartyId)
          : undefined;
      const isReadyForCheck = seatedParty?.state === 'READY_FOR_CHECK';

      const isWithinDoubleTapWindow =
        prevTableTap !== null &&
        prevTableTap.tableId === hit.id &&
        nowMs - prevTableTap.timeMs >= 0 &&
        nowMs - prevTableTap.timeMs <= DOUBLE_TAP_WINDOW_MS;

      if (isWithinDoubleTapWindow && (isReadyForCheck || prevTableTap.wasReadyForCheck)) {
        return {
          action: {
            type: 'TAP_TABLE',
            tableId: hit.id,
            doubleTap: true,
          },
          nextTableTap: null,
        };
      }

      return {
        action: {
          type: 'TAP_TABLE',
          tableId: hit.id,
          doubleTap: false,
        },
        nextTableTap: {
          tableId: hit.id,
          timeMs: nowMs,
          wasReadyForCheck: isReadyForCheck,
        },
      };
    }

    default: {
      const _exhaustive: never = hit.kind;
      void _exhaustive;
      return { action: null, nextTableTap: null };
    }
  }
}

/**
 * Right-click convenience handler on the gameplay canvas:
 * undo the latest task at a station, fall back to the last task, or deselect a party.
 */
export function mapRightClickToAction(
  state: GameState,
  hit: HitTarget | null,
): GameAction | null {
  const queue = state.waitress.queue;
  if (queue.length) {
    // Desktop undo uses the real station or table. Ordinary taps always go to the floor plan.
    for (let i = queue.length - 1; hit && i >= 0; i--) {
      if (queue[i].targetId === hit.id) return { type: 'CANCEL_QUEUE_INDEX', index: i };
    }
    return { type: 'CANCEL_QUEUE_INDEX', index: queue.length - 1 };
  }
  if (state.selectedPartyId !== null) {
    return { type: 'SELECT_WAITING_PARTY', partyId: null };
  }
  return null;
}

export interface ModifierKeyLike {
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
}

/**
 * Returns true when an OS/browser modifier key (Ctrl, Meta/Cmd, Alt) is held,
 * indicating gameplay and modal shortcuts must yield to OS/browser bindings.
 */
export function hasShortcutModifierKey(event: ModifierKeyLike): boolean {
  return Boolean(event.ctrlKey || event.metaKey || event.altKey);
}

/**
 * Desktop keyboard shortcuts during gameplay:
 * - Space / Escape: toggle pause (ignored if shift already won/lost)
 * - Backspace: CLEAR_QUEUE (when active/last_call)
 * - M / m: toggle audio mute
 * - 1..5: select waiting queue slot 0..4 (toggles off if already selected)
 */
export function mapGameplayKeyToAction(
  state: GameState,
  key: string,
  modifiers?: ModifierKeyLike,
): KeyMappingResult {
  if (modifiers && hasShortcutModifierKey(modifiers)) {
    return null;
  }

  if (key === ' ' || key === 'Escape') {
    if (state.status === 'active' || state.status === 'last_call') {
      return { type: 'SET_PAUSED', paused: true };
    }
    if (state.status === 'paused') {
      return { type: 'SET_PAUSED', paused: false };
    }
    return null;
  }

  if (key === 'm' || key === 'M') {
    return 'TOGGLE_MUTE';
  }

  if (state.status !== 'active' && state.status !== 'last_call') {
    return null;
  }

  if (key === 'Backspace') {
    return { type: 'CLEAR_QUEUE' };
  }

  if (key >= '1' && key <= '5') {
    const slotIndex = Number(key) - 1;
    const partyAtSlot = state.parties.find(
      (p) =>
        p.queueSlot === slotIndex &&
        (p.state === 'WAITING_IN_LINE' || p.state === 'WAITING_BLUE_HEARTS'),
    );
    const rawFallbackId = state.waitingQueueIds[slotIndex] ?? null;
    const fallbackPartyId =
      rawFallbackId !== null && isPartyDraggable(state, rawFallbackId) ? rawFallbackId : null;
    const candidateId = partyAtSlot?.id ?? fallbackPartyId;
    if (!candidateId) {
      return state.selectedPartyId !== null
        ? { type: 'SELECT_WAITING_PARTY', partyId: null }
        : null;
    }
    if (state.selectedPartyId === candidateId) {
      return { type: 'SELECT_WAITING_PARTY', partyId: null };
    }
    return { type: 'SELECT_WAITING_PARTY', partyId: candidateId };
  }

  return null;
}
