import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ENDLESS_BY_ID,
  FIXED_STEP_MAX_DT,
  getLevelById,
} from '../../data';
import {
  consumeEvents,
  createInitialState,
  dispatchAction,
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
  BoostId,
  DragPreviewState,
  GameAction,
  GameEvent,
  GameState,
  HitTarget,
  RendererOverlayState,
  SaveData,
  ShiftResult,
  VenueId,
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
import { computeBgmPhase, isDocumentHidden } from '../helpers/shiftFlow';
import {
  extractTutorialToastsFromEvents,
  getShiftStartTutorial,
  type TutorialToastItem,
} from '../helpers/tutorials';
import { GameHUD } from './GameHUD';
import { PauseModal } from './PauseModal';
import { ShiftResultModal } from './ShiftResultModal';
import { TutorialToast } from './TutorialToast';

export interface GameCanvasProps {
  shiftInstanceId: number;
  levelId: string;
  seed: number;
  activeBoosts: readonly BoostId[];
  save: SaveData;
  audio: AudioController;
  externalModalOpen: boolean;
  onShiftEnded: (shiftInstanceId: number, result: ShiftResult) => void;
  onToggleSfx: () => void;
  onToggleBgm: () => void;
  onToggleAllAudio: () => void;
  onToggleColorblind: () => void;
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
  startClientX: number;
  startClientY: number;
  isDragging: boolean;
}

function resolveVenueForLevel(levelId: string): VenueId {
  const career = getLevelById(levelId);
  if (career) return career.venueId;
  const endless = ENDLESS_BY_ID[levelId];
  if (endless) return endless.venueId;
  return 'greasy_spoon';
}

function syncCanvasViewport(
  canvas: HTMLCanvasElement,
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
  return { rect, vp };
}

function checkIsPortraitNarrow(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth / Math.max(1, window.innerHeight) < 0.85;
}

export function GameCanvas({
  shiftInstanceId,
  levelId,
  seed,
  activeBoosts,
  save,
  audio,
  externalModalOpen,
  onShiftEnded,
  onToggleSfx,
  onToggleBgm,
  onToggleAllAudio,
  onToggleColorblind,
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

  // Construct fresh deterministic initial state once per mounted shiftInstanceId.
  const stateRef = useRef<GameState | null>(null);
  if (!stateRef.current) {
    const venueId = resolveVenueForLevel(levelId);
    const created = createInitialState({
      levelId,
      seed,
      upgrades: save.upgradesByVenue[venueId],
      decor: save.decorByVenue[venueId],
      activeBoosts: [...activeBoosts],
      equippedHat: save.equippedHat,
    });
    const drained = consumeEvents(created);
    stateRef.current = drained.state;
  }

  const [hudState, setHudState] = useState<GameState>(() => stateRef.current!);
  const [activeToast, setActiveToast] = useState<TutorialToastItem | null>(null);
  const [isPortraitNarrow, setIsPortraitNarrow] = useState<boolean>(checkIsPortraitNarrow);
  const [rotateBannerDismissed, setRotateBannerDismissed] = useState<boolean>(false);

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
  const doubleTapRef = useRef<DoubleTapTracker | null>(null);
  const renderTimeMsRef = useRef<number>(0);
  const endedNotifiedRef = useRef<boolean>(false);
  const lastBgmPhaseRef = useRef<BgmPhase | null>(null);

  const externalModalOpenRef = useRef<boolean>(externalModalOpen);
  externalModalOpenRef.current = externalModalOpen;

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
    }, 4500);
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
        callbacksRef.current.onShiftEnded(shiftInstanceId, state.result);
      }
    },
    [clearDragState, shiftInstanceId],
  );

  const processSimulationEvents = useCallback(
    (events: readonly GameEvent[], state: GameState) => {
      if (events.length > 0) {
        rendererRef.current?.pushEvents(events);
        audio.handleGameEvents(events);
      }
      const newToasts = extractTutorialToastsFromEvents(events, state, seenTutorialsRef.current);
      if (newToasts.length > 0) {
        enqueueToasts(newToasts);
      }
    },
    [audio, enqueueToasts],
  );

  const applyAction = useCallback(
    (action: GameAction, unlockAudio = true) => {
      if (unlockAudio) {
        audio.unlock();
      }
      const current = stateRef.current;
      if (!current) return;
      const next = dispatchAction(current, action);
      const consumed = consumeEvents(next);
      stateRef.current = consumed.state;
      processSimulationEvents(consumed.events, consumed.state);
      notifyIfShiftEnded(consumed.state);
      syncBgmPhase(consumed.state);
      setHudState(consumed.state);
    },
    [audio, notifyIfShiftEnded, processSimulationEvents, syncBgmPhase],
  );

  // Reset VFX on mount & trigger optional shift-start authored tutorial tip
  useEffect(() => {
    rendererRef.current?.resetEffects();
    const current = stateRef.current;
    if (current) {
      syncBgmPhase(current);
      const introToast = getShiftStartTutorial(levelId, seenTutorialsRef.current);
      if (introToast) {
        enqueueToasts([introToast]);
      }
      if (current.hazards.powerOutageActive) {
        const blackoutToasts = extractTutorialToastsFromEvents([], current, seenTutorialsRef.current);
        enqueueToasts(blackoutToasts);
      }
    }
  }, [enqueueToasts, levelId, syncBgmPhase]);

  // Mount strictly read-only window.__DINER_DASH_DEBUG__ ONLY while screen-gameplay is active.
  useEffect(() => {
    const handle = createReadOnlyDebugHandle(
      () => stateRef.current!,
      () => canvasRef.current?.getBoundingClientRect() ?? null,
      () => window.devicePixelRatio || 1,
    );
    window.__DINER_DASH_DEBUG__ = handle;
    return () => {
      if (window.__DINER_DASH_DEBUG__ === handle) {
        delete window.__DINER_DASH_DEBUG__;
      }
    };
  }, []);

  // Viewport portrait aspect listener
  useEffect(() => {
    const handleViewportChange = () => {
      setIsPortraitNarrow(checkIsPortraitNarrow());
    };
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('orientationchange', handleViewportChange);
    return () => {
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('orientationchange', handleViewportChange);
    };
  }, []);

  // Auto-pause + suspend Web Audio on document visibilitychange, clear drag on blur.
  // NOTE: App.tsx owns audio.resume() when visible; suspending here too ensures immediate suspend
  // regardless of listener registration order.
  useEffect(() => {
    const handleVisibility = () => {
      if (isDocumentHidden(document)) {
        audio.suspend();
        clearDragState();
        hoveredTargetRef.current = null;
        const cur = stateRef.current;
        if (cur && (cur.status === 'active' || cur.status === 'last_call')) {
          applyAction({ type: 'SET_PAUSED', paused: true }, false);
        }
      }
    };

    const handleBlur = () => {
      clearDragState();
      hoveredTargetRef.current = null;
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
    };
  }, [applyAction, audio, clearDragState]);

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
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastPerfMs = performance.now();
    let lastHudSyncMs = lastPerfMs;
    let lastHudSignature = '';

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            syncCanvasViewport(canvas);
          })
        : null;
    resizeObserver?.observe(canvas);
    syncCanvasViewport(canvas);

    const tick = (nowMs: number) => {
      const rawDtSec = Math.max(0, (nowMs - lastPerfMs) / 1000);
      lastPerfMs = nowMs;
      // CRITICAL: Pass raw clamped dt (<= 0.05s); stepSimulation already scales by speedMultiplier!
      const clampedDtSec = Math.min(FIXED_STEP_MAX_DT, rawDtSec);

      let state = stateRef.current!;
      if (state.status === 'active' || state.status === 'last_call') {
        renderTimeMsRef.current += clampedDtSec * 1000;
        const stepped = stepSimulation(state, clampedDtSec);
        const consumed = consumeEvents(stepped);
        state = consumed.state;
        stateRef.current = state;

        processSimulationEvents(consumed.events, state);
        notifyIfShiftEnded(state);
        syncBgmPhase(state);

        // Cancel active drag cleanly if dragged party walked out mid-drag
        if (dragRef.current && !isPartyDraggable(state, dragRef.current.partyId)) {
          clearDragState(dragRef.current.pointerId);
        } else if (dragRef.current?.isDragging && dragPreviewRef.current) {
          dragPreviewRef.current = buildDragPreview(
            state,
            dragRef.current.partyId,
            dragPreviewRef.current.pointerWorldPos,
          );
        }
      } else if (state.status !== 'paused') {
        // Keep gentle end-of-shift ambient VFX stepping while won/lost, freeze while paused!
        renderTimeMsRef.current += clampedDtSec * 1000;
      }

      const synced = syncCanvasViewport(canvas);
      if (synced && rendererRef.current) {
        const overlay: RendererOverlayState = {
          selectedPartyId: state.selectedPartyId,
          hoveredTarget: dragPreviewRef.current ? null : hoveredTargetRef.current,
          dragPreview: dragPreviewRef.current,
          colorblindPatterns: colorblindRef.current,
          tutorialHighlightTargetId: activeToastRef.current?.highlightTargetId ?? null,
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
  }, [clearDragState, notifyIfShiftEnded, processSimulationEvents, syncBgmPhase]);

  // Unified Pointer Event Handlers
  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (dragRef.current !== null && dragRef.current.pointerId !== event.pointerId) {
        return;
      }
      audio.unlock();

      const cur = stateRef.current;
      const canvas = canvasRef.current;
      if (!cur || !canvas) return;
      if (cur.status !== 'active' && cur.status !== 'last_call') return;

      const synced = syncCanvasViewport(canvas);
      if (!synced) return;

      const worldPos = clientToWorld(event.clientX, event.clientY, synced.rect, synced.vp);
      const hit = hitTestWorld(cur, worldPos.x, worldPos.y);

      if (hit?.kind === 'waiting_party' && isPartyDraggable(cur, hit.id)) {
        dragRef.current = {
          pointerId: event.pointerId,
          partyId: hit.id,
          startClientX: event.clientX,
          startClientY: event.clientY,
          isDragging: false,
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

      // All non-draggable targets fire immediately on pointerdown (fast targets never escape!)
      clearDragState();
      const mapped = mapHitTargetToAction(cur, hit, performance.now(), doubleTapRef.current);
      doubleTapRef.current = mapped.nextTableTap;
      if (mapped.action) {
        applyAction(mapped.action);
      }
    },
    [applyAction, audio, clearDragState],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      const drag = dragRef.current;
      if (drag && drag.pointerId !== event.pointerId) {
        return;
      }

      const cur = stateRef.current;
      const canvas = canvasRef.current;
      if (!cur || !canvas) return;

      const synced = syncCanvasViewport(canvas);
      if (!synced) return;
      const worldPos = clientToWorld(event.clientX, event.clientY, synced.rect, synced.vp);

      if (drag && drag.pointerId === event.pointerId) {
        if (
          (cur.status !== 'active' && cur.status !== 'last_call') ||
          !isPartyDraggable(cur, drag.partyId)
        ) {
          clearDragState(event.pointerId);
          return;
        }

        if (
          !drag.isDragging &&
          hasExceededDragThreshold(drag.startClientX, drag.startClientY, event.clientX, event.clientY)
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
        hoveredTargetRef.current = hitTestWorld(cur, worldPos.x, worldPos.y);
      } else {
        hoveredTargetRef.current = null;
      }
    },
    [applyAction, clearDragState],
  );

  const handlePointerUp = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;

      const canvas = canvasRef.current;
      const cur = stateRef.current;
      const wasDragging =
        drag.isDragging ||
        hasExceededDragThreshold(drag.startClientX, drag.startClientY, event.clientX, event.clientY);
      const draggedPartyId = drag.partyId;

      clearDragState(event.pointerId);

      if (!canvas || !cur) return;
      if (cur.status !== 'active' && cur.status !== 'last_call') return;

      if (wasDragging) {
        const synced = syncCanvasViewport(canvas);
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
        // Short tap (<= 12px): routes via TAP_WAITING_PARTY (delivers held menu OR toggles select)
        applyAction({ type: 'TAP_WAITING_PARTY', partyId: draggedPartyId });
      }
    },
    [applyAction, clearDragState],
  );

  const handlePointerCancel = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (dragRef.current?.pointerId === event.pointerId) {
        clearDragState(event.pointerId);
      }
      hoveredTargetRef.current = null;
    },
    [clearDragState],
  );

  const handleLostPointerCapture = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (dragRef.current?.pointerId === event.pointerId) {
        clearDragState(event.pointerId);
        hoveredTargetRef.current = null;
      }
    },
    [clearDragState],
  );

  const handlePointerLeave = useCallback(() => {
    if (!dragRef.current) {
      hoveredTargetRef.current = null;
    }
  }, []);

  const handleContextMenu = useCallback(
    (event: React.MouseEvent<HTMLCanvasElement>) => {
      event.preventDefault();
      if (dragRef.current !== null) {
        clearDragState();
        hoveredTargetRef.current = null;
        return;
      }
      const cur = stateRef.current;
      const canvas = canvasRef.current;
      if (!cur || !canvas) return;
      if (cur.status !== 'active' && cur.status !== 'last_call') return;

      const synced = syncCanvasViewport(canvas);
      if (!synced) return;
      const worldPos = clientToWorld(event.clientX, event.clientY, synced.rect, synced.vp);
      const hit = hitTestWorld(cur, worldPos.x, worldPos.y);
      const action = mapRightClickToAction(cur, hit);
      if (action) {
        applyAction(action);
      }
    },
    [applyAction, clearDragState],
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

  const handleResume = useCallback(() => {
    applyAction({ type: 'SET_PAUSED', paused: false });
  }, [applyAction]);

  const isTerminal =
    (hudState.status === 'won' || hudState.status === 'lost') && hudState.result !== null;

  return (
    <section className="gameplay-screen" data-testid="screen-gameplay">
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

      <GameHUD
        state={hudState}
        sfxMuted={save.settings.sfxMuted}
        bgmMuted={save.settings.bgmMuted}
        showPortraitBanner={isPortraitNarrow && !rotateBannerDismissed}
        onToggleSpeed={handleToggleSpeed}
        onPause={handlePause}
        onToggleSfx={onToggleSfx}
        onToggleBgm={onToggleBgm}
        onDismissPortraitBanner={() => setRotateBannerDismissed(true)}
      />

      {!isTerminal && hudState.status !== 'paused' && (
        <TutorialToast toast={activeToast} onDismiss={dismissCurrentToast} />
      )}

      {hudState.status === 'paused' && (
        <PauseModal
          state={hudState}
          sfxMuted={save.settings.sfxMuted}
          bgmMuted={save.settings.bgmMuted}
          colorblindPatterns={save.settings.colorblindPatterns}
          onResume={handleResume}
          onRestartShift={onRestartShift}
          onQuitToMap={onQuitToMap}
          onToggleSfx={onToggleSfx}
          onToggleBgm={onToggleBgm}
          onToggleColorblind={onToggleColorblind}
        />
      )}

      {isTerminal && hudState.result && (
        <ShiftResultModal
          result={hudState.result}
          save={save}
          onNextShift={onNextShift}
          onReplayShift={onRestartShift}
          onOpenShop={onOpenShopFromResult}
          onReturnToMap={onQuitToMap}
        />
      )}
    </section>
  );
}
