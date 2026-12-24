import { matchBadgeY } from '../../src/renderer/figureLayout';
import { hitTestWorld } from '../../src/renderer/hitTest';
import { describe, expect, it } from 'vitest';
import {
  BOOSTS,
  DEFAULT_VENUE_DECOR,
  DEFAULT_VENUE_UPGRADES,
  DOUBLE_TAP_WINDOW_MS,
  DRAG_THRESHOLD_PX,
} from '../../src/data';
import { createInitialState, dispatchAction, stepSimulation } from '../../src/engine';
import { createDefaultSaveData, createPersistenceApi } from '../../src/storage';
import type {
  GameEvent,
  GameState,
  HitTarget,
  InteractiveBoundKind,
  SaveData,
  ShiftResult,
} from '../../src/types';
import { createReadOnlyDebugHandle } from '../../src/ui/helpers/debugBridge';
import {
  buildDragPreview,
  findTableAtWorldPos,
  hasExceededDragThreshold,
  hasShortcutModifierKey,
  isImmediateHitKind,
  isPartyDraggable,
  mapGameplayKeyToAction,
  mapHitTargetToAction,
  mapRightClickToAction,
  resolvePartyDropAction,
} from '../../src/ui/helpers/inputMapping';
import { parseSeedFromSearch, resolveShiftSeed } from '../../src/ui/helpers/seed';
import {
  canAffordAnyVenueUpgrade,
  computeBgmPhase,
  computeBoostsCost,
  computeReceiptRows,
  createPreShiftLaunchLatch,
  createShiftRecorder,
  formatClockDisplay,
  formatObjectiveDisplay,
  formatReceiptStatus,
  getVenueUnlockHint,
  isDocumentHidden,
  pruneAffordableBoosts,
  resolveNextCareerLevel,
  toggleBoostSelection,
} from '../../src/ui/helpers/shiftFlow';
import {
  extractTutorialToastsFromEvents,
  getShiftStartTutorials,
} from '../../src/ui/helpers/tutorials';

function makeFreshState(levelId = 'hustle_hash_1', seed = 12345): GameState {
  return createInitialState({
    levelId,
    seed,
    upgrades: { ...DEFAULT_VENUE_UPGRADES },
    decor: { ...DEFAULT_VENUE_DECOR.hustle_hash },
    activeBoosts: [],
    equippedHat: 'none',
  });
}

function advanceUntilWaitingParty(initial: GameState, maxSeconds = 12): GameState {
  let state = initial;
  const steps = Math.ceil(maxSeconds / 0.05);
  for (let i = 0; i < steps; i += 1) {
    state = stepSimulation(state, 0.05);
    const ready = state.parties.some(
      (p) => p.state === 'WAITING_IN_LINE' || p.state === 'WAITING_BLUE_HEARTS',
    );
    if (ready) break;
  }
  return state;
}

function makeSampleShiftResult(overrides: Partial<ShiftResult> = {}): ShiftResult {
  const breakdown = overrides.breakdown ?? {
    orderPoints: 100,
    deliveryPoints: 150,
    snackAndDrinkPoints: 50,
    checkAndTipPoints: 600,
    busPoints: 100,
    colorBonusPoints: 300,
    actionChainBonusPoints: 200,
    hazardBonusPoints: 50,
    walkoutPenalties: 200,
    totalScore: 1350,
  };
  return {
    levelId: 'hustle_hash_1',
    venueId: 'hustle_hash',
    mode: 'career',
    won: true,
    failReason: null,
    starsEarned: 2,
    score: breakdown.totalScore,
    breakdown,
    coinsFromTips: Math.floor(breakdown.totalScore / 20),
    coinsFromStarBonus: 50,
    totalCoinsEarned: Math.floor(breakdown.totalScore / 20) + 50,
    partiesServed: 8,
    walkouts: 1,
    colorMatches: 3,
    maxActionChain: 3,
    wavesCleared: 1,
    elapsedSec: 115,
    objectiveCompleted: true,
    objectiveLabel: 'Serve 6 Parties',
    ...overrides,
  };
}

describe('M5 UI Integration — URL ?seed= Parsing', () => {
  it('parses valid finite numeric seeds and normalizes to uint32', () => {
    expect(parseSeedFromSearch('?seed=12345')).toEqual({ seed: 12345, isExplicit: true });
    expect(parseSeedFromSearch('?foo=bar&seed=0&baz=1')).toEqual({ seed: 0, isExplicit: true });
    expect(parseSeedFromSearch('?seed=  42.9 ')).toEqual({ seed: 42, isExplicit: true });
    expect(parseSeedFromSearch('?seed=-7')).toEqual({
      seed: (-7) >>> 0,
      isExplicit: true,
    });
  });

  it('falls back cleanly on missing, empty, or malformed seeds', () => {
    expect(parseSeedFromSearch('', () => 8888)).toEqual({ seed: 8888, isExplicit: false });
    expect(parseSeedFromSearch('?seed=', () => 8888)).toEqual({ seed: 8888, isExplicit: false });
    expect(parseSeedFromSearch('?seed=notanumber', () => 8888)).toEqual({
      seed: 8888,
      isExplicit: false,
    });
    expect(parseSeedFromSearch('?seed=Infinity', () => 8888)).toEqual({
      seed: 8888,
      isExplicit: false,
    });
  });

  it('preserves explicit URL seed across restarts and varies fresh fallback seeds', () => {
    expect(resolveShiftSeed('?seed=12345', 1, () => 1000)).toBe(12345);
    expect(resolveShiftSeed('?seed=12345', 2, () => 1000)).toBe(12345);
    const s1 = resolveShiftSeed('', 1, () => 1000);
    const s2 = resolveShiftSeed('', 2, () => 1000);
    expect(s1).not.toBe(s2);
  });
});

describe('M5 UI Integration — Complete 14-Kind HitTarget -> GameAction Mapping', () => {
  it('marks waiting_party as draggable and all other 14 kinds as immediate pointerdown targets', () => {
    const allKinds: InteractiveBoundKind[] = [
      'boss_attack',
      'paparazzi',
      'jinx_escaping',
      'rocket_warning',
      'spill',
      'pass_slot',
      'order_wheel',
      'coffee_station',
      'podium',
      'jukebox',
      'snack_station',
      'dish_bin',
      'waiting_party',
      'table',
    ];
    for (const kind of allKinds) {
      expect(isImmediateHitKind(kind)).toBe(kind !== 'waiting_party');
    }
  });

  it('exhaustively maps all 14 HitTarget kinds to exact GameAction variants', () => {
    const state = makeFreshState();
    const pos = { x: 400, y: 300 };

    const cases: Array<{ hit: HitTarget; expected: unknown }> = [
      {
        hit: { kind: 'boss_attack', id: 'atk_1', worldPos: pos },
        expected: { type: 'TAP_BOSS_ATTACK', attackId: 'atk_1' },
      },
      {
        hit: { kind: 'paparazzi', id: 'pap_1', worldPos: pos },
        expected: { type: 'TAP_PAPARAZZI', paparazziId: 'pap_1' },
      },
      {
        hit: { kind: 'jinx_escaping', id: 'party_9', worldPos: pos },
        expected: { type: 'TAP_JINX_ESCAPING', partyId: 'party_9' },
      },
      {
        hit: { kind: 'rocket_warning', id: 'rw_2', worldPos: pos },
        expected: { type: 'TAP_ROCKET_WARNING', rocketId: 'rw_2' },
      },
      {
        hit: { kind: 'spill', id: 'spill_3', worldPos: pos },
        expected: { type: 'TAP_SPILL', spillId: 'spill_3' },
      },
      {
        hit: { kind: 'pass_slot', id: 'pass_slot_2', slotIndex: 2, worldPos: pos },
        expected: { type: 'TAP_PASS_SLOT', slotIndex: 2 },
      },
      {
        hit: { kind: 'order_wheel', id: 'order_wheel', worldPos: pos },
        expected: { type: 'TAP_ORDER_WHEEL' },
      },
      {
        hit: { kind: 'coffee_station', id: 'coffee_station', worldPos: pos },
        expected: { type: 'TAP_COFFEE_STATION' },
      },
      {
        hit: { kind: 'podium', id: 'podium', worldPos: pos },
        expected: { type: 'TAP_PODIUM' },
      },
      {
        hit: { kind: 'jukebox', id: 'jukebox', worldPos: pos },
        expected: { type: 'TAP_JUKEBOX' },
      },
      {
        hit: { kind: 'snack_station', id: 'snack_station', worldPos: pos },
        expected: { type: 'TAP_SNACK_STATION' },
      },
      {
        hit: { kind: 'dish_bin', id: 'dish_bin', worldPos: pos },
        expected: { type: 'TAP_DISH_BIN' },
      },
      {
        hit: { kind: 'waiting_party', id: 'party_1', slotIndex: 0, worldPos: pos },
        expected: { type: 'TAP_WAITING_PARTY', partyId: 'party_1' },
      },
      {
        hit: { kind: 'table', id: 'table_1', worldPos: pos },
        expected: { type: 'TAP_TABLE', tableId: 'table_1', doubleTap: false },
      },
    ];

    for (const c of cases) {
      const res = mapHitTargetToAction(state, c.hit, 1000, null);
      expect(res.action).toEqual(c.expected);
    }

    // Missing slotIndex on pass_slot safely produces null
    expect(
      mapHitTargetToAction(state, { kind: 'pass_slot', id: 'pass_slot_x', worldPos: pos }, 1000, null)
        .action,
    ).toBeNull();
  });

  it('seats selectedPartyId on table tap and deselects on empty-floor tap', () => {
    const base = advanceUntilWaitingParty(makeFreshState());
    const waitingId = base.waitingQueueIds[0];
    const selected = dispatchAction(base, { type: 'SELECT_WAITING_PARTY', partyId: waitingId });
    expect(selected.selectedPartyId).toBe(waitingId);

    const seatMap = mapHitTargetToAction(
      selected,
      { kind: 'table', id: selected.tables[0].id, worldPos: selected.tables[0].pos },
      1000,
      null,
    );
    expect(seatMap.action).toEqual({
      type: 'SEAT_PARTY',
      partyId: waitingId,
      tableId: selected.tables[0].id,
    });
    expect(seatMap.nextTableTap).toBeNull();

    const emptyTap = mapHitTargetToAction(selected, null, 1100, null);
    expect(emptyTap.action).toEqual({ type: 'SELECT_WAITING_PARTY', partyId: null });

    const emptyWhenUnselected = mapHitTargetToAction(base, null, 1100, null);
    expect(emptyWhenUnselected.action).toBeNull();
  });

  it('detects original <= 320ms double-tap Check+Bus ONLY on READY_FOR_CHECK tables', () => {
    const base = advanceUntilWaitingParty(makeFreshState());
    const table = base.tables[0];
    const party = base.parties.find((p) => p.id === base.waitingQueueIds[0])!;
    // Construct a synthetic snapshot with party seated and READY_FOR_CHECK
    const checkState: GameState = {
      ...base,
      selectedPartyId: null,
      tables: base.tables.map((t) =>
        t.id === table.id ? { ...t, occupiedByPartyId: party.id } : t,
      ),
      parties: base.parties.map((p) =>
        p.id === party.id ? { ...p, state: 'READY_FOR_CHECK', assignedTableId: table.id } : p,
      ),
    };

    const hit: HitTarget = { kind: 'table', id: table.id, worldPos: table.pos };
    const tap1 = mapHitTargetToAction(checkState, hit, 2000, null);
    expect(tap1.action).toEqual({ type: 'TAP_TABLE', tableId: table.id, doubleTap: false });
    expect(tap1.nextTableTap?.wasReadyForCheck).toBe(true);

    // Within 320ms -> upgrades to doubleTap: true
    const tap2Fast = mapHitTargetToAction(
      checkState,
      hit,
      2000 + DOUBLE_TAP_WINDOW_MS,
      tap1.nextTableTap,
    );
    expect(tap2Fast.action).toEqual({ type: 'TAP_TABLE', tableId: table.id, doubleTap: true });
    expect(tap2Fast.nextTableTap).toBeNull();

    // Outside 320ms -> normal single tap
    const tap2Slow = mapHitTargetToAction(
      checkState,
      hit,
      2000 + DOUBLE_TAP_WINDOW_MS + 1,
      tap1.nextTableTap,
    );
    expect(tap2Slow.action).toEqual({ type: 'TAP_TABLE', tableId: table.id, doubleTap: false });

    // Non-READY_FOR_CHECK table -> never emits doubleTap: true even within 100ms
    const eatingState: GameState = {
      ...checkState,
      parties: checkState.parties.map((p) =>
        p.id === party.id ? { ...p, state: 'EATING' } : p,
      ),
    };
    const eatTap1 = mapHitTargetToAction(eatingState, hit, 3000, null);
    const eatTap2 = mapHitTargetToAction(eatingState, hit, 3100, eatTap1.nextTableTap);
    expect(eatTap2.action).toEqual({ type: 'TAP_TABLE', tableId: table.id, doubleTap: false });
  });

  it('maps right-click and desktop keyboard shortcuts cleanly', () => {
    const base = advanceUntilWaitingParty(makeFreshState());
    const waitingId = base.waitingQueueIds[0];

    const busy = dispatchAction(dispatchAction(dispatchAction(base, { type: 'TAP_COFFEE_STATION' }),
      { type: 'TAP_PODIUM' }), { type: 'TAP_WAITING_PARTY', partyId: waitingId });
    const podium = { kind: 'podium' as const, id: 'podium', worldPos: { x: 300, y: 300 } };
    expect(busy.waitress.queue[0]?.targetId).toBe('podium');
    expect(mapRightClickToAction(busy, podium)).toEqual({ type: 'CANCEL_QUEUE_INDEX', index: 0 });
    expect(mapHitTargetToAction(busy, podium, 1000, null).action).toEqual({ type: 'TAP_PODIUM' });

    // Right-click with selectedPartyId deselects when queue empty
    const selected = dispatchAction(base, { type: 'SELECT_WAITING_PARTY', partyId: waitingId });
    expect(mapRightClickToAction(selected, null)).toEqual({
      type: 'SELECT_WAITING_PARTY',
      partyId: null,
    });

    // Keyboard shortcuts
    expect(mapGameplayKeyToAction(base, ' ')).toEqual({ type: 'SET_PAUSED', paused: true });
    expect(mapGameplayKeyToAction(base, 'Escape')).toEqual({ type: 'SET_PAUSED', paused: true });
    const paused = dispatchAction(base, { type: 'SET_PAUSED', paused: true });
    expect(mapGameplayKeyToAction(paused, 'Escape')).toEqual({ type: 'SET_PAUSED', paused: false });
    expect(mapGameplayKeyToAction(base, 'Backspace')).toEqual({ type: 'CLEAR_QUEUE' });
    expect(mapGameplayKeyToAction(base, 'm')).toBe('TOGGLE_MUTE');
    expect(mapGameplayKeyToAction(base, 'M')).toBe('TOGGLE_MUTE');
    expect(mapGameplayKeyToAction(base, '1')).toEqual({
      type: 'SELECT_WAITING_PARTY',
      partyId: waitingId,
    });
    // Pressing '1' again toggles selection off
    expect(mapGameplayKeyToAction(selected, '1')).toEqual({
      type: 'SELECT_WAITING_PARTY',
      partyId: null,
    });

    // Terminal won/lost ignores Space/Esc/1-5
    const wonState: GameState = { ...base, status: 'won' };
    expect(mapGameplayKeyToAction(wonState, ' ')).toBeNull();
    expect(mapGameplayKeyToAction(wonState, '1')).toBeNull();
  });

  it('ignores ARRIVING parties for keys 1-5 even when present in waitingQueueIds', () => {
    const base = advanceUntilWaitingParty(makeFreshState());
    const waitingId = base.waitingQueueIds[0];
    const arrivingOnly: GameState = {
      ...base,
      selectedPartyId: null,
      waitingQueueIds: [waitingId],
      parties: base.parties.map((p) =>
        p.id === waitingId ? { ...p, state: 'ARRIVING', queueSlot: 0 } : p,
      ),
    };

    // Must NOT emit SELECT_WAITING_PARTY for an ARRIVING party
    expect(mapGameplayKeyToAction(arrivingOnly, '1')).toBeNull();

    // If another valid waiting party is selected, pressing slot 1 (ARRIVING) cleanly deselects
    const secondWaiting = {
      ...base.parties.find((p) => p.id === waitingId)!,
      id: 'party_slot_2_waiting',
      state: 'WAITING_IN_LINE' as const,
      queueSlot: 1,
    };
    const mixedQueue: GameState = {
      ...arrivingOnly,
      selectedPartyId: secondWaiting.id,
      waitingQueueIds: [waitingId, secondWaiting.id],
      parties: [...arrivingOnly.parties, secondWaiting],
    };

    expect(mapGameplayKeyToAction(mixedQueue, '1')).toEqual({
      type: 'SELECT_WAITING_PARTY',
      partyId: null,
    });
    // Slot 2 (valid WAITING_IN_LINE) toggles cleanly
    expect(mapGameplayKeyToAction({ ...mixedQueue, selectedPartyId: null }, '2')).toEqual({
      type: 'SELECT_WAITING_PARTY',
      partyId: secondWaiting.id,
    });
  });
});

describe('M5 UI Integration — Drag-and-Drop Direct Booth Resolution', () => {
  it('bypasses overlapping spills & queued tasks when resolving table drop target', () => {
    const base = advanceUntilWaitingParty(makeFreshState());
    const table = base.tables[0];
    const waitingId = base.waitingQueueIds[0];

    // Place a spill directly on top of table.pos AND a queue task targeting table.pos
    const stateWithHazardOverTable: GameState = {
      ...base,
      hazards: {
        ...base.hazards,
        spills: [
          {
            id: 'spill_overlap',
            pos: { x: table.pos.x, y: table.pos.y },
            radius: 36,
            ageSec: 2,
            isStinking: false,
            nearTableId: table.id,
            claimedByHelper: false,
          },
        ],
      },
      waitress: {
        ...base.waitress,
        queue: [
          {
            id: 'q_1',
            actionType: 'INTERACT_TABLE',
            targetId: table.id,
            targetPos: { x: table.pos.x, y: table.pos.y },
          },
        ],
      },
    };

    expect(findTableAtWorldPos(stateWithHazardOverTable, table.pos)).toBe(table.id);
    const preview = buildDragPreview(stateWithHazardOverTable, waitingId, table.pos);
    expect(preview.hoveredTableId).toBe(table.id);
    expect(preview.canSeatAtHovered).toBe(true);

    const dropAction = resolvePartyDropAction(stateWithHazardOverTable, waitingId, table.pos);
    expect(dropAction).toEqual({ type: 'SEAT_PARTY', partyId: waitingId, tableId: table.id });

    // Dropping in HUD band or outside canvas cleanly returns null (spring-back)
    expect(resolvePartyDropAction(stateWithHazardOverTable, waitingId, { x: table.pos.x, y: 20 })).toBeNull();
    expect(resolvePartyDropAction(stateWithHazardOverTable, waitingId, { x: -50, y: 300 })).toBeNull();
  });

  it('accepts drops and taps on the same outer edge of a bench', () => {
    const state = advanceUntilWaitingParty(makeFreshState());
    const table = state.tables[0];
    const partyId = state.waitingQueueIds[0];
    const pos = { x: table.pos.x + table.size.width / 2 + 9, y: table.pos.y };
    expect(hitTestWorld(state, pos.x, pos.y, .6)?.id).toBe(table.id);
    expect(buildDragPreview(state, partyId, pos).hoveredTableId).toBe(table.id);
    expect(resolvePartyDropAction(state, partyId, pos)).toEqual({ type: 'SEAT_PARTY', partyId, tableId: table.id });
  });

  it('accepts taps and party drops on the color reward above the seat symbols', () => {
    const s = advanceUntilWaitingParty(makeFreshState());
    const p = s.parties[0];
    s.selectedPartyId = p.id;
    const t = s.tables.find(t => t.tableColors[0] === p.seatColors[0])!;
    const pos = { x: t.pos.x, y: matchBadgeY(t) - 10 };
    expect(hitTestWorld(s, pos.x, pos.y, 0.65)).toMatchObject({ kind: 'table', id: t.id });
    expect(buildDragPreview(s, p.id, pos).matchedSeatsAtHovered).toBe(p.size);
    expect(resolvePartyDropAction(s, p.id, pos)).toEqual({ type: 'SEAT_PARTY', partyId: p.id, tableId: t.id });
    t.cleanState = 'dirty';
    expect(findTableAtWorldPos(s, pos)).toBeNull();
  });

  it('rejects dragging ARRIVING parties and verifies 12px drag threshold', () => {
    const base = advanceUntilWaitingParty(makeFreshState());
    const waitingId = base.waitingQueueIds[0];
    expect(isPartyDraggable(base, waitingId)).toBe(true);

    const arrivingState: GameState = {
      ...base,
      parties: base.parties.map((p) => (p.id === waitingId ? { ...p, state: 'ARRIVING' } : p)),
    };
    expect(isPartyDraggable(arrivingState, waitingId)).toBe(false);

    expect(hasExceededDragThreshold(100, 100, 100 + DRAG_THRESHOLD_PX, 100)).toBe(false);
    expect(hasExceededDragThreshold(100, 100, 100 + DRAG_THRESHOLD_PX + 1, 100)).toBe(true);
    expect(hasExceededDragThreshold(100, 100, 114, 100, 'touch')).toBe(false);
    expect(hasExceededDragThreshold(100, 100, 116, 100, 'touch')).toBe(true);
  });
});

describe('M5 UI Integration — Pre-Shift Boosts, Single-Record Latch & Progression', () => {
  it('enforces max 3 boosts, affordability, pruning, and zero spend until Start Shift', () => {
    const p = createPersistenceApi({ storage: null });
    let save: SaveData = { ...createDefaultSaveData(), coins: 200 };

    // Fast Dizzy (75) + Carry Four (90) = 165 <= 200
    const t1 = toggleBoostSelection([], 'fast_waitress', save.coins);
    expect(t1.changed).toBe(true);
    expect(t1.next).toEqual(['fast_waitress']);

    const t2 = toggleBoostSelection(t1.next, 'carry_four', save.coins);
    expect(t2.changed).toBe(true);
    expect(computeBoostsCost(t2.next)).toBe(BOOSTS.fast_waitress.costCoins + BOOSTS.carry_four.costCoins);

    // Patient People (80) would push to 245 > 200 -> blocked
    const t3 = toggleBoostSelection(t2.next, 'patient_people', save.coins);
    expect(t3.changed).toBe(false);
    expect(t3.reason).toBe('insufficient_coins');

    // With 500 coins, 3 boosts allowed, 4th blocked by max_boosts
    const rich3 = toggleBoostSelection(t2.next, 'patient_people', 500);
    expect(rich3.changed).toBe(true);
    expect(rich3.next).toHaveLength(3);
    const rich4 = toggleBoostSelection(rich3.next, 'order_slingshot', 500);
    expect(rich4.changed).toBe(false);
    expect(rich4.reason).toBe('max_boosts');

    // Canceling spent 0 coins
    expect(save.coins).toBe(200);

    // Pruning after shop purchase drops coins from 200 -> 100 keeps only fast_waitress (75)
    expect(pruneAffordableBoosts(t2.next, 100)).toEqual(['fast_waitress']);

    // Atomic spend on Start Shift deducts exact cost
    save = p.spendCoinsForBoosts(save, t2.next);
    expect(save.coins).toBe(200 - 165);
  });

  it('guards recordShiftResult + saveSaveData to execute strictly ONCE per shiftInstanceId', () => {
    const p = createPersistenceApi({ storage: null });
    const recorder = createShiftRecorder();
    const initialSave = createDefaultSaveData();
    const result = makeSampleShiftResult();

    let saveCalls = 0;
    const mockSaveFn = () => {
      saveCalls += 1;
    };

    const first = recorder.recordOnce(1, initialSave, result, p.recordShiftResult, mockSaveFn);
    expect(first.recorded).toBe(true);
    expect(saveCalls).toBe(1);
    expect(first.nextSave.coins).toBe(result.totalCoinsEarned);
    expect(first.nextSave.levels.hustle_hash_1.timesPlayed).toBe(1);

    // StrictMode duplicate callback with same shiftInstanceId = 1 must be a strict no-op!
    const dup = recorder.recordOnce(1, first.nextSave, result, p.recordShiftResult, mockSaveFn);
    expect(dup.recorded).toBe(false);
    expect(saveCalls).toBe(1);
    expect(dup.nextSave.coins).toBe(result.totalCoinsEarned);
    expect(dup.nextSave.levels.hustle_hash_1.timesPlayed).toBe(1);

    // New shiftInstanceId = 2 records normally
    const secondRun = recorder.recordOnce(2, first.nextSave, result, p.recordShiftResult, mockSaveFn);
    expect(secondRun.recorded).toBe(true);
    expect(saveCalls).toBe(2);
    expect(secondRun.nextSave.coins).toBe(result.totalCoinsEarned * 2);
    expect(secondRun.nextSave.levels.hustle_hash_1.timesPlayed).toBe(2);
    expect(recorder.getLastRecordedInstanceId()).toBe(2);

    // Out-of-order replay of shiftInstanceId = 1 after 2 (1 -> 2 -> 1) MUST remain strictly idempotent!
    const outOfOrderReplay = recorder.recordOnce(
      1,
      secondRun.nextSave,
      result,
      p.recordShiftResult,
      mockSaveFn,
    );
    expect(outOfOrderReplay.recorded).toBe(false);
    expect(saveCalls).toBe(2);
    expect(outOfOrderReplay.nextSave).toBe(secondRun.nextSave);
    expect(outOfOrderReplay.nextSave.coins).toBe(result.totalCoinsEarned * 2);
    expect(outOfOrderReplay.nextSave.levels.hustle_hash_1.timesPlayed).toBe(2);
    expect(recorder.getLastRecordedInstanceId()).toBe(2);
  });

  it('resolves next career shift after Shift 5, across the Shift 30 venue boundary & Endless / final shift', () => {
    const p = createPersistenceApi({ storage: null });
    const base = createDefaultSaveData();

    // Winning Shift 5 unlocks lagoon_luau_1 via persistence.recordShiftResult
    const shift5Result = makeSampleShiftResult({
      levelId: 'hustle_hash_5',
      venueId: 'hustle_hash',
      starsEarned: 2,
    });
    const afterShift5 = p.recordShiftResult(base, shift5Result);
    const nextAfter5 = resolveNextCareerLevel(shift5Result, afterShift5);
    expect(nextAfter5.nextLevel?.id).toBe('hustle_hash_6');
    expect(afterShift5.levels.lagoon_luau_1.unlocked).toBe(true);
    const shift30Result = { ...shift5Result, levelId: 'hustle_hash_30' };
    expect(resolveNextCareerLevel(shift30Result, afterShift5).nextLevel?.id).toBe('lagoon_luau_1');
    expect(nextAfter5.isUnlocked).toBe(true);

    // If lagoon_luau_1 is still locked in save, reports lockedMessage cleanly
    const lockedCheck = resolveNextCareerLevel(shift30Result, base);
    expect(lockedCheck.nextLevel?.id).toBe('lagoon_luau_1');
    expect(lockedCheck.isUnlocked).toBe(false);
    expect(lockedCheck.lockedMessage).toContain('Lagoon Luau Lounge');

    for (const [id, next] of [['moonbase_malt', 'rusty_spur'], ['rusty_spur', 'frostbite'],
      ['frostbite', 'hollywood']] as const) {
      expect(resolveNextCareerLevel(makeSampleShiftResult({ levelId: id + '_30', venueId: id }), base)
        .nextLevel?.id).toBe(next + '_1');
    }
    // The new finale and Endless have no following shift.
    expect(
      resolveNextCareerLevel(makeSampleShiftResult({ levelId: 'hollywood_30', venueId: 'hollywood' }), base)
        .nextLevel,
    ).toBeNull();
    expect(
      resolveNextCareerLevel(
        makeSampleShiftResult({ levelId: 'endless_hustle_hash', mode: 'endless', won: false }),
        base,
      ).nextLevel,
    ).toBeNull();

    // Venue unlock hint and shop affordability check
    expect(getVenueUnlockHint(base, 'lagoon_luau')).toContain('10★');
    expect(canAffordAnyVenueUpgrade(base, 'hustle_hash')).toBe(false);
    expect(canAffordAnyVenueUpgrade({ ...base, coins: 299 }, 'hustle_hash')).toBe(false);
    expect(canAffordAnyVenueUpgrade({ ...base, coins: 300 }, 'hustle_hash')).toBe(true);
  });
});

describe('M5 UI Integration — Strictly Read-Only Debug Handle, Formatting & Tutorials', () => {
  it('exposes strictly read-only frozen debug handle with ONLY getSnapshot & getInteractiveBounds', () => {
    let currentState = advanceUntilWaitingParty(makeFreshState('hustle_hash_1', 4242));
    let rect = { left: 0, top: 0, width: 1280, height: 720 };

    const handle = createReadOnlyDebugHandle(
      () => currentState,
      () => rect,
      () => 2,
    );

    expect(Object.isFrozen(handle)).toBe(true);
    expect(Object.keys(handle).sort()).toEqual(['getInteractiveBounds', 'getSnapshot']);
    expect((handle as Record<string, unknown>).forceWin).toBeUndefined();
    expect((handle as Record<string, unknown>).addScore).toBeUndefined();

    const snap = handle.getSnapshot();
    expect(Object.isFrozen(snap)).toBe(true);
    expect(snap.seed).toBe(4242);
    expect(snap.waitingParties.length).toBeGreaterThan(0);

    const boundsDesktop = handle.getInteractiveBounds();
    expect(Object.isFrozen(boundsDesktop)).toBe(true);
    expect(boundsDesktop.length).toBeGreaterThan(0);
    expect(Object.isFrozen(boundsDesktop[0])).toBe(true);

    // Live rect resize immediately updates projected bounds without waiting for RAF
    rect = { left: 0, top: 0, width: 844, height: 390 };
    const boundsMobile = handle.getInteractiveBounds();
    const tableDesktop = boundsDesktop.find((b) => b.kind === 'table')!;
    const tableMobile = boundsMobile.find((b) => b.kind === 'table')!;
    expect(tableMobile.width).toBeLessThan(tableDesktop.width);
  });

  it('maps BGM phases, formats clock/objectives/receipts, and deduplicates tutorial toasts', () => {
    const state = makeFreshState();
    expect(computeBgmPhase('title', null)).toBe('menu');
    expect(computeBgmPhase('map', null)).toBe('menu');
    expect(computeBgmPhase('gameplay', state)).toBe('playing');
    expect(computeBgmPhase('gameplay', { ...state, isRushHour: true })).toBe('rush');
    expect(computeBgmPhase('gameplay', { ...state, status: 'paused' })).toBe('paused');
    expect(computeBgmPhase('gameplay', { ...state, status: 'won' })).toBe('menu');
    expect(computeBgmPhase('gameplay', { ...state, status: 'lost' })).toBe('menu');

    const inside = state.parties.length;
    expect(formatClockDisplay({ ...state, totalPlannedParties: 7, nextWaveIndex: 2 }))
      .toEqual({ text: 5 + inside + ' groups left', short: 5 + inside + ' left', isLastCall: false });
    expect(formatClockDisplay({ ...state, status: 'last_call', parties: [], totalPlannedParties: 7, nextWaveIndex: 6 }))
      .toEqual({ text: '1 group left', short: '1 left', isLastCall: true });
    expect(
      formatClockDisplay({ ...state, mode: 'endless', endlessWave: 3, elapsedSec: 65 }),
    ).toEqual({
      text: 'W3 · 1:05',
      isLastCall: false,
    });

    // Objective formatting avoids "0/0" for no_walkouts
    expect(
      formatObjectiveDisplay({
        type: 'no_walkouts',
        label: 'No Walkouts',
        target: 0,
        current: 0,
        completed: false,
        failed: false,
      }).progressText,
    ).toBe('✓ 0 Walkouts');

    // Receipt reconciliation
    const winRes = makeSampleShiftResult();
    const rows = computeReceiptRows(winRes);
    expect(
      Math.max(
        0,
        rows.mealTips + rows.colorBonuses + rows.comboBonuses + rows.hazardBonuses - rows.walkoutPenalties,
      ),
    ).toBe(rows.totalScore);
    expect(formatReceiptStatus(winRes).headline).toBe('SHIFT COMPLETE!');
    expect(
      formatReceiptStatus(
        makeSampleShiftResult({ won: false, failReason: 'too_many_walkouts', starsEarned: 0 }),
      ).headline,
    ).toContain('5 WALKOUTS');

    // Tutorial toast extraction & deduplication
    const seen = new Set<string>();
    const intro = getShiftStartTutorials('lagoon_luau_1', seen);
    expect(intro.map(tip => tip.key)).toEqual(['shift_intro_lagoon_luau_1', 'shift_intro_lagoon_luau_1_2']);
    seen.add(intro[0].key);
    expect(getShiftStartTutorials('lagoon_luau_1', seen)).toEqual([intro[1]]);

    const events: GameEvent[] = [
      { type: 'PARTY_ARRIVED', partyId: 'p1', archetype: 'fizz', pos: { x: 95, y: 260 } },
      { type: 'PARTY_ARRIVED', partyId: 'p2', archetype: 'fizz', pos: { x: 95, y: 320 } },
      { type: 'SPILL_SPAWNED', spillId: 'sp1', pos: { x: 500, y: 400 } },
    ];
    const toasts = extractTutorialToastsFromEvents(events, state, seen);
    expect(toasts.map((t) => t.key)).toEqual(['arch_fizz', 'mech_spill']);
    for (const t of toasts) seen.add(t.key);
    expect(extractTutorialToastsFromEvents(events, state, seen)).toEqual([]);
  });

  it('detects document hidden state across all hidden x visibilityState combinations', () => {
    expect(isDocumentHidden({ hidden: false, visibilityState: 'visible' })).toBe(false);
    expect(isDocumentHidden({ hidden: true, visibilityState: 'visible' })).toBe(true);
    expect(isDocumentHidden({ hidden: false, visibilityState: 'hidden' })).toBe(true);
    expect(isDocumentHidden({ hidden: true, visibilityState: 'hidden' })).toBe(true);
    expect(isDocumentHidden({ hidden: false, visibilityState: 'prerender' })).toBe(false);
    expect(isDocumentHidden({})).toBe(false);
  });

  it('prevents same-JS-turn double-click boost double-charging via createPreShiftLaunchLatch (G2-01)', () => {
    const api = createPersistenceApi({ storage: null });
    let currentSave: SaveData = { ...createDefaultSaveData(), coins: 200 };
    const latch = createPreShiftLaunchLatch();
    let launchCount = 0;

    const invokeStartShift = (boosts: readonly ('fast_waitress' | 'carry_four')[]): void => {
      if (!latch.tryAcquire()) return;
      const charged = api.spendCoinsForBoosts(currentSave, boosts);
      if (charged === currentSave) {
        latch.release();
        return;
      }
      currentSave = charged;
      launchCount += 1;
    };

    // Two synchronous invocations in the same JS turn before React re-renders
    invokeStartShift(['fast_waitress']);
    invokeStartShift(['fast_waitress']);
    expect(launchCount).toBe(1);
    expect(currentSave.coins).toBe(200 - BOOSTS.fast_waitress.costCoins); // 125, NOT 50!
    expect(latch.isLocked()).toBe(true);

    // Releasing on next pre-shift open re-arms cleanly; affordability failure also releases latch
    latch.release();
    expect(latch.isLocked()).toBe(false);
    currentSave = { ...currentSave, coins: 10 };
    invokeStartShift(['fast_waitress']);
    expect(launchCount).toBe(1);
    expect(latch.isLocked()).toBe(false);
  });

  it('rejects OS/browser modifier combos (Ctrl/Meta/Alt) while preserving unmodified gameplay shortcuts (G2-02)', () => {
    let state = makeFreshState('hustle_hash_1', 12345);
    state = advanceUntilWaitingParty(state);

    expect(hasShortcutModifierKey({})).toBe(false);
    expect(hasShortcutModifierKey({ ctrlKey: true })).toBe(true);
    expect(hasShortcutModifierKey({ metaKey: true })).toBe(true);
    expect(hasShortcutModifierKey({ altKey: true })).toBe(true);

    for (const key of [' ', 'Escape', 'm', 'M', 'Backspace', '1']) {
      expect(mapGameplayKeyToAction(state, key, { ctrlKey: true })).toBeNull();
      expect(mapGameplayKeyToAction(state, key, { metaKey: true })).toBeNull();
      expect(mapGameplayKeyToAction(state, key, { altKey: true })).toBeNull();
    }

    // Unmodified shortcuts continue to work cleanly
    expect(mapGameplayKeyToAction(state, ' ', {})).toEqual({ type: 'SET_PAUSED', paused: true });
    expect(mapGameplayKeyToAction(state, 'm', {})).toBe('TOGGLE_MUTE');
    expect(mapGameplayKeyToAction(state, 'Backspace', {})).toEqual({ type: 'CLEAR_QUEUE' });
    expect(mapGameplayKeyToAction(state, '1', {})).toEqual({
      type: 'SELECT_WAITING_PARTY',
      partyId: state.waitingQueueIds[0],
    });
  });
});

