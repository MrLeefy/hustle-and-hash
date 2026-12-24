import type { Payout } from '../../data';
import { UpdateNotice } from './UpdateNotice';
import type { ShiftRun } from '../../storage/shiftCheckpoint';
import { useRoomCamera } from '../helpers/useRoomCamera';
import { stridePhase } from '../../renderer/figureLayout';
import { MAX_ZOOM } from '../../renderer/camera';
import { invalidateCanvasLayers } from '../../renderer/canvasLayers';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DOUBLE_TAP_WINDOW_MS, MAX_FRAME_DT, WORLD_HEIGHT, WORLD_WIDTH } from '../../data';
import {
  consumeEvents,
  dispatchAction,
  goalOutOfReach,
  stepSimulation,
} from '../../engine';
import {
  CanvasRenderer,
  clientToWorld,
  computeViewport,
  getBackingStoreSize,
  hitTestWorld,
} from '../../renderer';
import type {
  AudioController,
  BgmPhase,
  DragPreviewState,
  GameAction,
  GameEvent,
  GameState,
  HitTarget,
  RendererOverlayState,
  SaveData,
  ShiftResult,
  Vec2,
  ViewportTransform,
} from '../../types';
import { createReadOnlyDebugHandle } from '../helpers/debugBridge';
import {
  buildDragPreview,
  hasExceededDragThreshold,
  hasShortcutModifierKey,
  isPartyDraggable,
  mapGameplayKeyToAction,
  mapHitTargetToAction,
  mapRightClickToAction,
  resolvePartyDropAction,
  type DoubleTapTracker,
} from '../helpers/inputMapping';
import { computeBgmPhase, isDocumentHidden, type ShiftGains } from '../helpers/shiftFlow';
import {
  FIRST_SERVICE,
  firstServiceHint,
  extractTutorialToastsFromEvents,
  getShiftStartTutorials,
  tipSeconds,
  type TutorialToastItem,
} from '../helpers/tutorials';
import { isAndroidApp } from '../../native/platform';
import { GameHUD } from './GameHUD';
import { GoalLostCard } from './GoalLostCard';
import { PauseModal } from './PauseModal';
import { ShiftResultModal } from './ShiftResultModal';
import { TutorialToast } from './TutorialToast';

export interface GameCanvasProps {
  shiftInstanceId: number;
  levelId: string;
  run: ShiftRun;
  retrySave?: () => void;
  save: SaveData;
  gains?: ShiftGains | null;
  audio: AudioController;
  externalModalOpen: boolean;
  /** The phone is held upright, so the turn screen covers the room. */
  upright: boolean;
  onShiftEnded: (shiftInstanceId: number, result: ShiftResult) => void;
  payout?: Payout;
  onGet2x?: () => void;
  onDoubleCoins?: (coins: number) => Promise<boolean>;
  videoNote?: string | null;
  onOpenChest: () => void;
  onToggleSfx: () => void;
  onToggleBgm: () => void;
  onToggleAllAudio: () => void;
  onSeenTutorials: (keys: readonly string[]) => void;
  onRestartShift: () => void;
  onNextShift: (nextLevelId: string) => void;
  onOpenShopFromResult: () => void;
  onQuitToMap: () => void;
  onBgmPhaseChange: (phase: BgmPhase) => void;
}

interface PendingDragState {
  pointerId: number;
  partyId: string;
  hit: HitTarget;
  startClientX: number;
  startClientY: number;
  isDragging: boolean;
  client: { x: number; y: number };
}

function syncCanvasViewport(
  canvas: HTMLCanvasElement,
  project: (vp: ViewportTransform) => ViewportTransform,
): { rect: DOMRect; vp: ViewportTransform } | null {
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return null;
  const dpr = window.devicePixelRatio || 1;
  const vp = computeViewport(rect.width, rect.height, dpr);
  const backing = getBackingStoreSize(vp);
  if (canvas.width !== backing.width || canvas.height !== backing.height) {
    canvas.width = backing.width;
    canvas.height = backing.height;
  }
  return { rect, vp: project(vp) };
}

export function GameCanvas({
  shiftInstanceId,
  levelId,
  run,
  retrySave,
  save,
  gains,
  audio,
  externalModalOpen,
  upright,
  onShiftEnded,
  payout,
  onGet2x,
  onDoubleCoins,
  videoNote,
  onOpenChest,
  onToggleSfx,
  onToggleBgm,
  onToggleAllAudio,
  onSeenTutorials,
  onRestartShift,
  onNextShift,
  onOpenShopFromResult,
  onQuitToMap,
  onBgmPhaseChange,
}: GameCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<CanvasRenderer | null>(null);
  if (!rendererRef.current) {
    rendererRef.current = new CanvasRenderer();
  }

  const stateRef = useRef(run.initial.state);
  const [hudState, setHudState] = useState<GameState>(() => stateRef.current!);
  const [playingOn, setPlayingOn] = useState(false);
  const [activeToast, setActiveToast] = useState<TutorialToastItem | null>(null);
  const [guiding, setGuiding] = useState(() => levelId === 'hustle_hash_1' &&
    !save.settings.seenTutorials.includes(FIRST_SERVICE));
  const guidingRef = useRef(guiding);
  const guide = guiding ? firstServiceHint(hudState) : null;
  const guideTarget = useRef<string | undefined>(undefined);
  guideTarget.current = guide?.highlightTargetId;

  const colorblindRef = useRef<boolean>(save.settings.colorblindPatterns);
  colorblindRef.current = save.settings.colorblindPatterns;

  const seenTutorialsRef = useRef<Set<string>>(new Set(save.settings.seenTutorials));
  useEffect(() => {
    for (const k of save.settings.seenTutorials) {
      seenTutorialsRef.current.add(k);
    }
  }, [save.settings.seenTutorials]);

  const toastQueueRef = useRef<TutorialToastItem[]>([]);
  const activeToastRef = useRef<TutorialToastItem | null>(null);
  activeToastRef.current = activeToast;

  const dragRef = useRef<PendingDragState | null>(null);
  const dragPreviewRef = useRef<DragPreviewState | null>(null);
  const hoveredTargetRef = useRef<HitTarget | null>(null);
  const playable = hudState.status === 'active' || hudState.status === 'last_call';
  const dizzy = hudState.waitress;
  const canStop = Boolean(dizzy.currentTask || dizzy.queue.length || dizzy.waypoints.length ||
    dizzy.moppingSpillId || dizzy.escortId || hudState.selectedPartyId);
  const deepBooths = run.initial.state.tables.some(t => t.capacity === 6 && t.pos.y > 500);
  const { zoom, controls: camera } = useRoomCamera(
    canvasRef, playable, dragRef, hoveredTargetRef, deepBooths, run.initial.views,
  );
  const doubleTapRef = useRef<DoubleTapTracker | null>(null);
  const partySelectedAt = useRef(-Infinity);
  const renderTimeMsRef = useRef(run.initial.state.elapsedSec * 1000);
  const nextCheckpointAt = useRef(0);
  const [checkpointFailed, setCheckpointFailed] = useState(false);
  const saveProgress = useCallback(() => {
    const saved = run.write(stateRef.current, camera.snapshot());
    setCheckpointFailed(!saved && !stateRef.current.result && run.ownsShift());
    nextCheckpointAt.current = performance.now() + 750;
  }, [run, camera]);
  const endedNotifiedRef = useRef<boolean>(false);
  const lastBgmPhaseRef = useRef<BgmPhase | null>(null);

  const externalModalOpenRef = useRef<boolean>(externalModalOpen);
  externalModalOpenRef.current = externalModalOpen || upright;

  const callbacksRef = useRef({
    onShiftEnded,
    onToggleAllAudio,
    onSeenTutorials,
    onBgmPhaseChange,
  });
  callbacksRef.current = {
    onShiftEnded,
    onToggleAllAudio,
    onSeenTutorials,
    onBgmPhaseChange,
  };

  const advanceToastQueue = useCallback(() => {
    const next = toastQueueRef.current.shift() ?? null;
    activeToastRef.current = next;
    setActiveToast(next);
  }, []);

  // Dedicated auto-dismiss timer per activeToast — cleanly re-arms across React 19 StrictMode remounts.
  useEffect(() => {
    if (!activeToast) return;
    const timerId = window.setTimeout(() => {
      advanceToastQueue();
    }, tipSeconds(activeToast) * 1000);
    return () => {
      window.clearTimeout(timerId);
    };
  }, [activeToast, advanceToastQueue]);

  const enqueueToasts = useCallback(
    (items: readonly TutorialToastItem[]) => {
      if (items.length === 0) return;
      const newKeys: string[] = [];
      for (const item of items) {
        if (seenTutorialsRef.current.has(item.key)) continue;
        seenTutorialsRef.current.add(item.key);
        newKeys.push(item.key);
        toastQueueRef.current.push(item);
      }
      if (newKeys.length > 0) {
        callbacksRef.current.onSeenTutorials(newKeys);
      }
      if (!activeToastRef.current && toastQueueRef.current.length > 0) {
        advanceToastQueue();
      }
    },
    [advanceToastQueue],
  );

  const finishGuide = useCallback(() => {
    guidingRef.current = false;
    setGuiding(false);
    if (!seenTutorialsRef.current.has(FIRST_SERVICE)) {
      seenTutorialsRef.current.add(FIRST_SERVICE);
      callbacksRef.current.onSeenTutorials([FIRST_SERVICE]);
    }
    enqueueToasts(getShiftStartTutorials(levelId, seenTutorialsRef.current));
  }, [enqueueToasts, levelId]);
  useEffect(() => {
    if (guiding && !guide) finishGuide();
  }, [guiding, guide, finishGuide]);

  const dismissCurrentToast = useCallback(() => {
    advanceToastQueue();
  }, [advanceToastQueue]);

  const syncBgmPhase = useCallback((state: GameState) => {
    const phase = computeBgmPhase('gameplay', state);
    if (lastBgmPhaseRef.current !== phase) {
      lastBgmPhaseRef.current = phase;
      callbacksRef.current.onBgmPhaseChange(phase);
    }
  }, []);

  const clearDragState = useCallback((pointerId?: number) => {
    const canvas = canvasRef.current;
    const pid = pointerId ?? dragRef.current?.pointerId;
    if (canvas && pid !== undefined) {
      try {
        if (canvas.hasPointerCapture(pid)) {
          canvas.releasePointerCapture(pid);
        }
      } catch {
        // Ignore synthetic/non-captured pointer release errors
      }
    }
    dragRef.current = null;
    dragPreviewRef.current = null;
  }, []);

  const notifyIfShiftEnded = useCallback(
    (state: GameState) => {
      if (
        !endedNotifiedRef.current &&
        (state.status === 'won' || state.status === 'lost') &&
        state.result !== null
      ) {
        endedNotifiedRef.current = true;
        clearDragState();
        hoveredTargetRef.current = null;
        if (run.finish()) callbacksRef.current.onShiftEnded(shiftInstanceId, state.result);
      }
    },
    [clearDragState, shiftInstanceId, run],
  );

  const processSimulationEvents = useCallback(
    (events: readonly GameEvent[], state: GameState) => {
      if (events.length > 0) {
        rendererRef.current?.pushEvents(events);
        audio.handleGameEvents(events);
      }
      const newToasts = extractTutorialToastsFromEvents(events, state, seenTutorialsRef.current, guidingRef.current);
      if (newToasts.length > 0) {
        enqueueToasts(newToasts);
      }
    },
    [audio, enqueueToasts],
  );

  const applyAction = useCallback(
    (action: GameAction, unlockAudio = true) => {
      if (action.type === 'CLEAR_QUEUE') {
        // A second finger lifting after Stop must not re-issue a canceled tap.
        camera.clear();
        clearDragState();
        hoveredTargetRef.current = null;
        doubleTapRef.current = null;
        rendererRef.current?.taskFeedback.reset();
      }
      if (unlockAudio) {
        audio.unlock();
      }
      const current = stateRef.current;
      if (!current) return;
      // Select on the first tap. A quick confirmation tap on that same
      // guest shouldn't undo it. Menu deliveries still accept repeated taps.
      const now = performance.now();
      if (action.type === 'TAP_WAITING_PARTY' && current.selectedPartyId === action.partyId &&
          now - partySelectedAt.current <= DOUBLE_TAP_WINDOW_MS) return;
      partySelectedAt.current = -Infinity;
      const next = dispatchAction(current, action);
      if (action.type === 'TAP_WAITING_PARTY' && next.selectedPartyId === action.partyId &&
          current.selectedPartyId !== action.partyId) partySelectedAt.current = now;
      rendererRef.current?.taskFeedback.confirm(current, next);
      const consumed = consumeEvents(next);
      stateRef.current = consumed.state;
      processSimulationEvents(consumed.events, consumed.state);
      notifyIfShiftEnded(consumed.state);
      if (next !== current) saveProgress();
      syncBgmPhase(consumed.state);
      setHudState(consumed.state);
    },
    [audio, camera, clearDragState, notifyIfShiftEnded, processSimulationEvents, saveProgress, syncBgmPhase],
  );

  // Click, tap and zoomed tap all resolve through the same world coordinate.
  const tapAt = useCallback((state: GameState, hit: HitTarget | null, point: Vec2) => {
    if (point.x < 0 || point.y < 0 || point.x > WORLD_WIDTH || point.y > WORLD_HEIGHT) return;
    const booth = hit?.kind === 'table' && !state.selectedPartyId
      ? state.tables.find(t => t.id === hit.id && !t.occupiedByPartyId && t.cleanState === 'clean' && !t.wreckedTimer)
      : undefined;
    const emptySlot = hit?.kind === 'pass_slot' && !state.kitchen.passSlots[hit.slotIndex ?? -1]?.dishId;
    const { currentTask, queue, hands } = state.waitress;
    // While busy, let the simulation handle the station as a future job.
    const free = !currentTask && !queue.length && !state.waitress.escortId;
    const idleWheel = free && hit?.kind === 'order_wheel' && !hands.some(i => i.kind === 'ORDER_TICKET');
    const idleBin = free && hit?.kind === 'dish_bin' && !hands.length;
    if (!hit || booth || emptySlot || idleWheel || idleBin) {
      doubleTapRef.current = null;
      applyAction({
        type: 'TAP_FLOOR', tableId: booth?.id,
        pos: booth?.servicePos ?? (idleBin ? state.stations.dishBin.servicePos : point),
      });
      return;
    }
    const mapped = mapHitTargetToAction(state, hit, performance.now(), doubleTapRef.current);
    doubleTapRef.current = mapped.nextTableTap;
    if (mapped.action) applyAction(mapped.action);
  }, [applyAction]);

  // Reset VFX on mount & trigger optional shift-start authored tutorial tip
  useEffect(() => {
    rendererRef.current?.resetEffects();
    const current = stateRef.current;
    if (current) {
      audio.setVenue?.(current.venueId);
      syncBgmPhase(current);
      if (!guidingRef.current) enqueueToasts(getShiftStartTutorials(levelId, seenTutorialsRef.current));
      if (current.hazards.powerOutageActive) {
        const blackoutToasts = extractTutorialToastsFromEvents([], current, seenTutorialsRef.current, guidingRef.current);
        enqueueToasts(blackoutToasts);
      }
    }
  }, [audio, enqueueToasts, levelId, syncBgmPhase]);

  // Mount strictly read-only window.__HUSTLE_DEBUG__ ONLY while screen-gameplay is active.
  useEffect(() => {
    const handle = createReadOnlyDebugHandle(
      () => stateRef.current!,
      () => canvasRef.current?.getBoundingClientRect() ?? null,
      () => window.devicePixelRatio || 1,
      camera.project,
    );
    window.__HUSTLE_DEBUG__ = handle;
    return () => {
      if (window.__HUSTLE_DEBUG__ === handle) {
        delete window.__HUSTLE_DEBUG__;
      }
    };
  }, [camera]);

  useEffect(() => {
    const handleViewportChange = () => {
      // A release after the window changes is not a drop on the booth
      // that happened to move under the finger.
      camera.clear();
      clearDragState();
      hoveredTargetRef.current = null;
      doubleTapRef.current = null;
    };
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('orientationchange', handleViewportChange);
    return () => {
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('orientationchange', handleViewportChange);
    };
  }, [camera, clearDragState]);

  // Auto-pause + suspend Web Audio on document visibilitychange, clear drag on blur.
  // NOTE: App.tsx owns audio.resume() when visible; suspending here too ensures immediate suspend
  // regardless of listener registration order.
  const pauseForInterruption = useCallback(() => {
    camera.clear();
    doubleTapRef.current = null;
    clearDragState();
    hoveredTargetRef.current = null;
    const cur = stateRef.current;
    if (cur && (cur.status === 'active' || cur.status === 'last_call')) {
      applyAction({ type: 'SET_PAUSED', paused: true }, false);
    }
  }, [applyAction, camera, clearDragState]);

  // The turn screen covers the room. The shift waits behind it, then stays on
  // the pause menu, so nobody comes back to a room that is already moving.
  useEffect(() => {
    if (upright) pauseForInterruption();
  }, [upright, pauseForInterruption]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const handleVisibility = () => {
      if (isDocumentHidden(document)) {
        audio.suspend();
        pauseForInterruption();
      }
    };

    const handleBlur = () => {
      saveProgress();
      // On a phone this is the notification shade or a call. Hold the shift.
      if (isAndroidApp) pauseForInterruption();
      clearDragState();
      hoveredTargetRef.current = null;
    };

    canvas?.addEventListener('contextlost', pauseForInterruption);
    canvas?.addEventListener('contextrestored', invalidateCanvasLayers);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('pagehide', saveProgress);
    return () => {
      canvas?.removeEventListener('contextlost', pauseForInterruption);
      canvas?.removeEventListener('contextrestored', invalidateCanvasLayers);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('pagehide', saveProgress);
    };
  }, [audio, clearDragState, pauseForInterruption, saveProgress]);

  // Desktop keyboard shortcuts (Space/Esc pause, Backspace clear queue, M mute, 1-5 queue slot)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (hasShortcutModifierKey(event)) return;
      if (externalModalOpenRef.current) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      const cur = stateRef.current;
      if (!cur) return;

      const isSpaceKey = event.key === ' ' || event.key === 'Spacebar';
      if (cur.status === 'paused' && isSpaceKey) {
        const activeEl = document.activeElement as HTMLElement | null;
        const interactiveInModal = activeEl?.closest(
          'button, a[href], input, select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])',
        );
        if (interactiveInModal && interactiveInModal.closest('[data-testid="modal-pause"]')) {
          return;
        }
      }

      const mapped = mapGameplayKeyToAction(cur, isSpaceKey ? ' ' : event.key);
      if (!mapped) return;

      if (isSpaceKey || event.key === 'Escape' || event.key === 'Backspace') {
        event.preventDefault();
      }

      if (mapped === 'TOGGLE_MUTE') {
        audio.unlock();
        callbacksRef.current.onToggleAllAudio();
        return;
      }

      if (mapped.type === 'SET_PAUSED' && mapped.paused) {
        clearDragState();
        hoveredTargetRef.current = null;
      }

      applyAction(mapped);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [applyAction, audio, clearDragState]);

  // Fixed-timestep RAF loop & Canvas 2D HiDPI rendering
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // The matte covers every backing pixel, including the letterbox.
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let rafId = 0;
    let lastPerfMs = performance.now();
    let lastHudSyncMs = lastPerfMs;
    let lastHudSignature = '';

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            syncCanvasViewport(canvas, camera.project);
          })
        : null;
    resizeObserver?.observe(canvas);
    syncCanvasViewport(canvas, camera.project);

    const tick = (nowMs: number) => {
      const rawDtSec = Math.max(0, (nowMs - lastPerfMs) / 1000);
      lastPerfMs = nowMs;
      // A suspended WebView can return with only a gap in animation frames.
      if (rawDtSec > 2) invalidateCanvasLayers();
      if (externalModalOpenRef.current || document.hidden || ctx.isContextLost?.()) {
        rafId = window.requestAnimationFrame(tick);
        return;
      }
      // Pass unscaled time: stepSimulation applies speedMultiplier and divides a long
      // frame into safe steps, so a slow phone drops frames instead of slowing the shift.
      const clampedDtSec = Math.min(MAX_FRAME_DT, rawDtSec);

      let state = stateRef.current!;
      if (state.status === 'active' || state.status === 'last_call') {
        renderTimeMsRef.current += clampedDtSec * 1000;
        const stepped = stepSimulation(state, clampedDtSec);
        const consumed = consumeEvents(stepped);
        const dizzy = consumed.state.waitress;
        if ((dizzy.animState === 'walk' || dizzy.animState === 'skate_dash') && !dizzy.isVaulting) {
          const step = Math.floor(stridePhase(dizzy) / Math.PI);
          if (step !== Math.floor(stridePhase(state.waitress) / Math.PI)) {
            audio.playFootfall?.(step % 2 === 1, dizzy.shoeTier === 3);
          }
        }
        state = consumed.state;
        stateRef.current = state;

        processSimulationEvents(consumed.events, state);
        notifyIfShiftEnded(state);
        if (performance.now() >= nextCheckpointAt.current) saveProgress();
        syncBgmPhase(state);

        // Cancel active drag cleanly if dragged party walked out mid-drag
        if (dragRef.current && !isPartyDraggable(state, dragRef.current.partyId)) {
          clearDragState(dragRef.current.pointerId);
        } else if (dragRef.current?.isDragging && dragPreviewRef.current) {
          const finger = dragRef.current.client;
          camera.scrollEdge(finger, clampedDtSec);
          const viewport = syncCanvasViewport(canvas, camera.project);
          if (viewport) {
            const point = clientToWorld(finger.x, finger.y, viewport.rect, viewport.vp);
            dragPreviewRef.current = buildDragPreview(state, dragRef.current.partyId, point);
          }
        }
      } else if (state.status !== 'paused') {
        // Keep gentle end-of-shift ambient VFX stepping while won/lost, freeze while paused!
        renderTimeMsRef.current += clampedDtSec * 1000;
      }

      const synced = syncCanvasViewport(canvas, camera.project);
      if (synced && rendererRef.current) {
        const overlay: RendererOverlayState = {
          selectedPartyId: state.selectedPartyId,
          hoveredTarget: dragPreviewRef.current ? null : hoveredTargetRef.current,
          dragPreview: dragPreviewRef.current,
          colorblindPatterns: colorblindRef.current,
          tutorialHighlightTargetId: guideTarget.current ?? activeToastRef.current?.highlightTargetId ?? null,
        };
        rendererRef.current.render(ctx, state, synced.vp, overlay, renderTimeMsRef.current);
      }

      // Sync React HUD immediately on state transitions or ~10Hz for clock ticks
      const hudSignature = `${state.status}|${state.score}|${state.starsEarned}|${state.walkouts}|${state.actionChain.streak}|${state.colorChain.totalColorMatches}|${state.objective.current}|${state.objective.completed}|${state.objective.failed}|${state.speedMultiplier}|${state.endlessWave}`;
      if (hudSignature !== lastHudSignature || nowMs - lastHudSyncMs >= 100) {
        lastHudSignature = hudSignature;
        lastHudSyncMs = nowMs;
        setHudState(state);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
    };
  }, [audio, camera, clearDragState, notifyIfShiftEnded, processSimulationEvents, saveProgress, syncBgmPhase]);

  // Unified Pointer Event Handlers
  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      const pending = dragRef.current;
      if (pending && pending.pointerId !== event.pointerId) {
        // A pinch can start on a guest, but never take over a seat drag.
        if (pending.isDragging || event.pointerType !== 'touch') return;
        dragRef.current = null;
        camera.down({
          pointerId: pending.pointerId,
          clientX: pending.client.x,
          clientY: pending.client.y,
        }, pending.hit);
      }
      audio.unlock();

      const cur = stateRef.current;
      const canvas = canvasRef.current;
      if (!cur || !canvas) return;
      if (cur.status !== 'active' && cur.status !== 'last_call') return;

      const synced = syncCanvasViewport(canvas, camera.project);
      if (!synced) return;

      const worldPos = clientToWorld(event.clientX, event.clientY, synced.rect, synced.vp);
      const hit = hitTestWorld(cur, worldPos.x, worldPos.y, synced.vp.scale);

      // Keep both targets until motion distinguishes a pinch from two taps.
      if (camera.hasContact()) {
        camera.down(event, hit);
        return;
      }
      if (hit?.kind === 'waiting_party' && isPartyDraggable(cur, hit.id)) {
        doubleTapRef.current = null;
        dragRef.current = {
          pointerId: event.pointerId,
          partyId: hit.id,
          hit,
          startClientX: event.clientX,
          startClientY: event.clientY,
          isDragging: false,
          client: { x: event.clientX, y: event.clientY },
        };
        dragPreviewRef.current = null;
        hoveredTargetRef.current = null;
        try {
          canvas.setPointerCapture(event.pointerId);
        } catch {
          // Ignore synthetic events without active pointer capture support
        }
        return;
      }

      // Resolve touch gestures on release. Capture the original target so
      // even a moving spill or VIP attack can still be tapped accurately.
      if (hit?.kind === 'table' || event.pointerType === 'touch' || zoom > 1) {
        camera.down(event, hit);
        return;
      }
      clearDragState();
      tapAt(cur, hit, worldPos);
    },
    [tapAt, audio, camera, clearDragState, zoom],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (camera.drag(event)) return;
      const drag = dragRef.current;
      if (drag && drag.pointerId !== event.pointerId) {
        return;
      }

      const cur = stateRef.current;
      const canvas = canvasRef.current;
      if (!cur || !canvas) return;

      const synced = syncCanvasViewport(canvas, camera.project);
      if (!synced) return;
      const worldPos = clientToWorld(event.clientX, event.clientY, synced.rect, synced.vp);

      if (drag && drag.pointerId === event.pointerId) {
        drag.client = { x: event.clientX, y: event.clientY };
        if (
          (cur.status !== 'active' && cur.status !== 'last_call') ||
          !isPartyDraggable(cur, drag.partyId)
        ) {
          clearDragState(event.pointerId);
          return;
        }

        if (
          !drag.isDragging &&
          hasExceededDragThreshold(drag.startClientX, drag.startClientY, event.clientX, event.clientY, event.pointerType)
        ) {
          drag.isDragging = true;
          if (cur.selectedPartyId !== null && cur.selectedPartyId !== drag.partyId) {
            applyAction({ type: 'SELECT_WAITING_PARTY', partyId: null });
          }
        }

        if (drag.isDragging) {
          dragPreviewRef.current = buildDragPreview(stateRef.current!, drag.partyId, worldPos);
        }
        return;
      }

      if (cur.status === 'active' || cur.status === 'last_call') {
        hoveredTargetRef.current = hitTestWorld(cur, worldPos.x, worldPos.y, synced.vp.scale);
      } else {
        hoveredTargetRef.current = null;
      }
    },
    [applyAction, camera, clearDragState],
  );

  const handlePointerUp = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      // A fast swipe can arrive as just down/up. Apply the same slop as
      // pointermove before deciding whether the original target was tapped.
      camera.drag(event);
      const taps = camera.finish(event);
      if (taps) {
        const element = canvasRef.current;
        if (!taps.length || !element) return;
        const synced = syncCanvasViewport(element, camera.project);
        if (!synced) return;
        for (const tap of taps) {
          const state = stateRef.current;
          if (!state || (state.status !== 'active' && state.status !== 'last_call')) return;
          const point = clientToWorld(tap.clientX, tap.clientY, synced.rect, synced.vp);
          // Lock the original target but allow a small slide onto its art.
          const hit = tap.hit ?? (event.pointerType === 'touch'
            ? hitTestWorld(state, point.x, point.y, synced.vp.scale) : null);
          tapAt(state, hit, point);
        }
        return;
      }
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;

      const canvas = canvasRef.current;
      const cur = stateRef.current;
      const wasDragging =
        drag.isDragging ||
        hasExceededDragThreshold(drag.startClientX, drag.startClientY, event.clientX, event.clientY, event.pointerType);
      const draggedPartyId = drag.partyId;

      clearDragState(event.pointerId);

      if (!canvas || !cur) return;
      if (cur.status !== 'active' && cur.status !== 'last_call') return;

      if (wasDragging) {
        const synced = syncCanvasViewport(canvas, camera.project);
        if (!synced) return;
        const worldPos = clientToWorld(event.clientX, event.clientY, synced.rect, synced.vp);
        const dropAction = resolvePartyDropAction(cur, draggedPartyId, worldPos);
        if (dropAction) {
          if (cur.selectedPartyId !== null && cur.selectedPartyId !== draggedPartyId) {
            applyAction({ type: 'SELECT_WAITING_PARTY', partyId: null });
          }
          applyAction(dropAction);
        }
      } else {
        // A short tap delivers a held menu or toggles selection.
        applyAction({ type: 'TAP_WAITING_PARTY', partyId: draggedPartyId });
      }
    },
    [applyAction, camera, clearDragState, tapAt],
  );

  const handlePointerCancel = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      camera.release(event.pointerId);
      if (dragRef.current?.pointerId === event.pointerId) {
        clearDragState(event.pointerId);
      }
      hoveredTargetRef.current = null;
    },
    [camera, clearDragState],
  );

  const handleLostPointerCapture = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      camera.release(event.pointerId);
      if (dragRef.current?.pointerId === event.pointerId) {
        clearDragState(event.pointerId);
        hoveredTargetRef.current = null;
      }
    },
    [camera, clearDragState],
  );

  const handlePointerLeave = useCallback(() => {
    if (!dragRef.current) {
      hoveredTargetRef.current = null;
    }
  }, []);

  const handleContextMenu = useCallback(
    (event: React.MouseEvent<HTMLCanvasElement>) => {
      event.preventDefault();
      // Mobile browsers can deliver contextmenu during a long press.
      if (camera.hasContact() || event.button !== 2 ||
          (event.nativeEvent as PointerEvent).pointerType === 'touch') return;
      camera.clear();
      if (dragRef.current !== null) {
        clearDragState();
        hoveredTargetRef.current = null;
        return;
      }
      const cur = stateRef.current;
      const canvas = canvasRef.current;
      if (!cur || !canvas) return;
      if (cur.status !== 'active' && cur.status !== 'last_call') return;

      const synced = syncCanvasViewport(canvas, camera.project);
      if (!synced) return;
      const worldPos = clientToWorld(event.clientX, event.clientY, synced.rect, synced.vp);
      const hit = hitTestWorld(cur, worldPos.x, worldPos.y);
      const action = mapRightClickToAction(cur, hit);
      if (action) {
        applyAction(action);
      }
    },
    [applyAction, camera, clearDragState],
  );

  const handleToggleSpeed = useCallback(() => {
    const cur = stateRef.current;
    if (!cur) return;
    applyAction({ type: 'SET_SPEED', speed: cur.speedMultiplier === 1 ? 1.5 : 1 });
  }, [applyAction]);

  const handlePause = useCallback(() => {
    clearDragState();
    applyAction({ type: 'SET_PAUSED', paused: true });
  }, [applyAction, clearDragState]);

  function prepareUpdate() {
    if (!stateRef.current || stateRef.current.result) return false;
    try {
      if (!run.prepareUpdate(stateRef.current, camera.snapshot(), window.sessionStorage)) return false;
    } catch {
      return false;
    }
    clearDragState();
    applyAction({ type: 'SET_PAUSED', paused: true }, false);
    return true;
  }

  const handleResume = useCallback(() => {
    applyAction({ type: 'SET_PAUSED', paused: false });
  }, [applyAction]);

  const isTerminal =
    (hudState.status === 'won' || hudState.status === 'lost') && hudState.result !== null;

  const offerRestart = playable && !playingOn && goalOutOfReach(hudState);

  return (
    <section className="gameplay-screen" data-outage={hudState.hazards.powerOutageActive} data-zoomed={zoom > 1} data-testid="screen-gameplay">
      <canvas
        ref={canvasRef}
        className="game-canvas"
        data-testid="game-canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onLostPointerCapture={handleLostPointerCapture}
        onPointerLeave={handlePointerLeave}
        onContextMenu={handleContextMenu}
      />

      {!isTerminal && <UpdateNotice prepare={prepareUpdate}
        retrySave={checkpointFailed || retrySave ? () => { retrySave?.(); saveProgress(); } : undefined} />}
      {playable && (
        <div className="room-camera" role="group" aria-label="Room controls">
          <button type="button" aria-label="Zoom in" data-testid="btn-zoom-in"
            disabled={zoom >= MAX_ZOOM} title="Zoom in (+) or pinch. Drag the floor to pan."
            onClick={() => camera.step(1)}>
            <svg aria-hidden="true" width="26" height="26" viewBox="0 0 26 26" fill="none"
              stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
              <circle cx="10.5" cy="10.5" r="8" /><path d="M16.5 16.5 23 23 M7 10.5h7 M10.5 7v7" />
            </svg>
            {zoom === 1 && <span>Zoom</span>}
          </button>
          {zoom > 1 && (
            <>
              <button type="button" aria-label="Zoom out" data-testid="btn-zoom-out"
                title="Zoom out (−)" onClick={() => camera.step(-1)}>−</button>
              <button type="button" aria-label="Fit whole room" data-testid="btn-zoom-fit"
                title="Fit whole room (0)" onClick={() => camera.step(0)}>
                <span>{Number(zoom.toFixed(2))}×</span>Fit
              </button>
            </>
          )}
          <button type="button" data-testid="btn-stop" className="room-stop"
            disabled={!canStop} aria-label="Stop Dizzy and clear all tasks"
            title="Stop walking and clear all tasks (Backspace). Keep held items."
            onClick={() => applyAction({ type: 'CLEAR_QUEUE' })}>
            <svg aria-hidden="true" width="19" height="19" viewBox="0 0 20 20" fill="currentColor">
              <rect x="2" y="2" width="16" height="16" rx="3" />
            </svg>
            <span>Stop</span>
          </button>
        </div>
      )}

      <GameHUD
        state={hudState}
        sfxMuted={save.settings.sfxMuted}
        bgmMuted={save.settings.bgmMuted}
        onCleanFloor={id => {
          const mess = stateRef.current?.hazards.spills.find(s => s.id === id && !s.claimedByHelper);
          if (!mess) return;
          if (zoom > 1) camera.focus(mess.pos.x, mess.pos.y, zoom);
          applyAction({ type: 'TAP_SPILL', spillId: id });
        }}
        onToggleSpeed={handleToggleSpeed}
        onPause={handlePause}
        onToggleSfx={onToggleSfx}
        onToggleBgm={onToggleBgm}
      />

      {offerRestart && <GoalLostCard onRestart={onRestartShift} onKeepPlaying={() => setPlayingOn(true)} />}
      {!isTerminal && hudState.status !== 'paused' && !offerRestart && (
        <TutorialToast toast={guide?.quiet ? null : guide ?? activeToast} onDismiss={guide ? finishGuide : dismissCurrentToast} />
      )}

      {hudState.status === 'paused' && (
        <PauseModal
          state={hudState}
          onResume={handleResume}
          onRestartShift={onRestartShift}
          onQuitToMap={onQuitToMap}
        />
      )}

      {isTerminal && hudState.result && (
        <ShiftResultModal
          result={hudState.result}
          save={save}
          goals={hudState.starThresholds}
          gains={gains}
          retrySave={retrySave}
          payout={payout}
          onGet2x={onGet2x}
          onDoubleCoins={onDoubleCoins}
          videoNote={videoNote}
          onOpenChest={onOpenChest}
          onNextShift={onNextShift}
          onReplayShift={onRestartShift}
          onOpenShop={onOpenShopFromResult}
          onReturnToMap={onQuitToMap}
        />
      )}
    </section>
  );
}
