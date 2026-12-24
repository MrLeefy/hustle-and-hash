import { diningPose, placeAt } from '../../src/renderer/dining';
import { dispatchAction } from '../../src/engine';
import { TaskFeedback, plannedStops } from '../../src/renderer/taskFeedback';
import * as art from '../../src/renderer/art';
import * as palette from '../../src/renderer/palette';
import { describe, expect, it, vi } from 'vitest';
import { createEffectsPool, ingestGameEvents, popupWidth } from '../../src/renderer/effectsRenderer';
import { drawBoothComposite, drawPodiumStation } from '../../src/renderer/layoutRenderer';
import {
  CUSTOMER_ARCHETYPES,
  DECORS,
  DEFAULT_VENUE_DECOR,
  DEFAULT_VENUE_UPGRADES,
  DISHES,
  HATS,
  UPGRADES,
  VENUE_LAYOUTS,
} from '../../src/data';
import {
  CanvasRenderer,
  computeViewport,
  drawCelShape,
  drawChef,
  drawDishIllustration,
  drawWaitress,
  drawHeartMeters,
  drawPowerOutageVignette,
  drawSpeechBubbles,
  drawStandingParty,
  getBackingStoreSize,
  MAX_BANNERS,
  MAX_FLYING_COINS,
  MAX_PARTICLES,
  MAX_POPUPS,
  MAX_SHOCKWAVES,
  renderStorefrontBackdrop,
  resolveVenuePalette,
} from '../../src/renderer';
import type {
  CarryItem,
  ChefAnimState,
  CustomerParty,
  DecorId,
  FacingDir,
  WaitressAnimState,
  GameEvent,
  GameState,
  HatId,
  HelperKind,
  MoodTier,
  PartyState,
  RendererOverlayState,
  SeatColor,
  UpgradeId,
  VenueId,
  VipBossAttackKind,
} from '../../src/types';

interface CanvasViolation {
  kind:
    | 'non_finite'
    | 'negative_radius'
    | 'invalid_color_stop'
    | 'invalid_global_alpha'
    | 'forbidden_roundRect';
  method: string;
  args: unknown[];
}

interface MockStateSnapshot {
  tx: number;
  ty: number;
  sx: number;
  sy: number;
  globalAlpha: number;
  filter: string;
  globalCompositeOperation: string;
}

interface CompositeFillRectRecord {
  drawIndex: number;
  composite: string;
  fillStyle: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface InstrumentedCanvasMock {
  ctx: CanvasRenderingContext2D;
  saveDepth: number;
  minSaveDepth: number;
  drawCallCount: number;
  invalidNumbers: Array<{ method: string; args: unknown[] }>;
  violations: CanvasViolation[];
  fillTexts: string[];
  textPositions: Array<{ text: string; x: number; y: number }>;
  clipRects: Array<{ x: number; y: number; w: number; h: number }>;
  fillHistory: string[];
  strokeHistory: string[];
  arcWorldYs: number[];
  filterWrites: string[];
  getFilter: () => string | undefined;
  compositeWrites: string[];
  compositeFillRects: CompositeFillRectRecord[];
  gradientColorStops: string[];
  getCompositeOp: () => string | undefined;
}

function createMockCanvasContext(opts?: {
  omitFilter?: boolean;
  initialFilter?: string;
  throwOnFilterGet?: boolean;
  throwOnFilterSet?: boolean;
  omitCompositeOp?: boolean;
  initialCompositeOp?: string;
  ignoreUnsupportedCompositeOp?: boolean;
  throwOnCompositeGet?: boolean;
  throwOnCompositeSet?: boolean;
  throwOnCompositeFill?: boolean;
  throwOnDrawCall?: number;
}): InstrumentedCanvasMock {
  let saveDepth = 0;
  let minSaveDepth = 0;
  let drawCallCount = 0;
  const invalidNumbers: Array<{ method: string; args: unknown[] }> = [];
  const violations: CanvasViolation[] = [];
  const fillTexts: string[] = [];
  const textPositions: Array<{ text: string; x: number; y: number }> = [];
  const clipRects: Array<{ x: number; y: number; w: number; h: number }> = [];
  const fillHistory: string[] = [];
  const strokeHistory: string[] = [];
  const arcWorldYs: number[] = [];
  const filterWrites: string[] = [];
  const compositeWrites: string[] = [];
  const compositeFillRects: CompositeFillRectRecord[] = [];
  const gradientColorStops: string[] = [];

  let filterVal = opts?.initialFilter ?? 'none';
  let compositeVal = opts?.initialCompositeOp ?? 'source-over';
  let globalAlphaVal = 1;
  let tx = 0;
  let ty = 0;
  let sx = 1;
  let sy = 1;
  let lastRect: { x: number; y: number; w: number; h: number } | null = null;
  const stateStack: MockStateSnapshot[] = [];

  const checkNums = (method: string, args: unknown[]): void => {
    for (const a of args) {
      if (typeof a === 'number' && !Number.isFinite(a)) {
        invalidNumbers.push({ method, args });
        violations.push({ kind: 'non_finite', method, args });
        break;
      }
    }
  };

  const countDraw = (method: string): void => {
    drawCallCount++;
    if (opts?.throwOnDrawCall !== undefined && drawCallCount === opts.throwOnDrawCall) {
      throw new Error(`Simulated mid-frame Canvas2D failure at ${method} (#${drawCallCount})`);
    }
  };

  const makeGradient = () => ({
    addColorStop: (offset: number, color: string) => {
      checkNums('addColorStop', [offset]);
      gradientColorStops.push(String(color));
      if (typeof offset === 'number' && (!Number.isFinite(offset) || offset < 0 || offset > 1)) {
        violations.push({ kind: 'invalid_color_stop', method: 'addColorStop', args: [offset] });
      }
    },
  });

  const raw: Record<string, unknown> = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineDashOffset: 0,

    save: () => {
      saveDepth++;
      stateStack.push({
        tx,
        ty,
        sx,
        sy,
        globalAlpha: globalAlphaVal,
        filter: filterVal,
        globalCompositeOperation: compositeVal,
      });
    },
    restore: () => {
      saveDepth--;
      if (saveDepth < minSaveDepth) minSaveDepth = saveDepth;
      const prev = stateStack.pop();
      if (prev) {
        tx = prev.tx;
        ty = prev.ty;
        sx = prev.sx;
        sy = prev.sy;
        globalAlphaVal = prev.globalAlpha;
        // Mirrors real HTML5 Canvas2D spec: restore() pops saved filter & composite op too!
        filterVal = prev.filter;
        compositeVal = prev.globalCompositeOperation;
      }
    },
    setTransform: (a: number, b: number, c: number, d: number, e: number, f: number) => {
      checkNums('setTransform', [a, b, c, d, e, f]);
      sx = a;
      sy = d;
      tx = e;
      ty = f;
    },
    translate: (x: number, y: number) => {
      checkNums('translate', [x, y]);
      tx += x * sx;
      ty += y * sy;
    },
    rotate: (angle: number) => {
      checkNums('rotate', [angle]);
    },
    scale: (x: number, y: number) => {
      checkNums('scale', [x, y]);
      sx *= x;
      sy *= y;
    },
    beginPath: () => {
      lastRect = null;
    },
    closePath: () => {},
    clip: () => {
      if (lastRect) {
        clipRects.push({ ...lastRect });
      }
    },
    moveTo: (x: number, y: number) => {
      checkNums('moveTo', [x, y]);
    },
    lineTo: (x: number, y: number) => {
      checkNums('lineTo', [x, y]);
    },
    quadraticCurveTo: (cpx: number, cpy: number, x: number, y: number) => {
      checkNums('quadraticCurveTo', [cpx, cpy, x, y]);
    },
    bezierCurveTo: (...args: number[]) => {
      checkNums('bezierCurveTo', args);
    },
    arc: (x: number, y: number, r: number, startAngle: number, endAngle: number) => {
      checkNums('arc', [x, y, r, startAngle, endAngle]);
      if (typeof r === 'number' && r < 0) {
        violations.push({ kind: 'negative_radius', method: 'arc', args: [x, y, r] });
      }
      arcWorldYs.push(ty + (y - r) * sy);
    },
    ellipse: (
      x: number,
      y: number,
      rx: number,
      ry: number,
      rot: number,
      startAngle: number,
      endAngle: number,
    ) => {
      checkNums('ellipse', [x, y, rx, ry, rot, startAngle, endAngle]);
      if ((typeof rx === 'number' && rx < 0) || (typeof ry === 'number' && ry < 0)) {
        violations.push({ kind: 'negative_radius', method: 'ellipse', args: [rx, ry] });
      }
    },
    rect: (x: number, y: number, w: number, h: number) => {
      checkNums('rect', [x, y, w, h]);
      lastRect = { x: tx + x * sx, y: ty + y * sy, w: w * sx, h: h * sy };
    },
    roundRect: (...args: unknown[]) => {
      violations.push({ kind: 'forbidden_roundRect', method: 'roundRect', args });
    },
    fillRect: (x: number, y: number, w: number, h: number) => {
      checkNums('fillRect', [x, y, w, h]);
      const activeComposite = opts?.omitCompositeOp
        ? String(raw.globalCompositeOperation ?? 'source-over')
        : compositeVal;
      const fillStr = String(raw.fillStyle);
      compositeFillRects.push({
        drawIndex: drawCallCount + 1,
        composite: activeComposite,
        fillStyle: fillStr,
        x,
        y,
        w,
        h,
      });
      if (opts?.throwOnCompositeFill && activeComposite === 'saturation') {
        throw new Error('Simulated composite pass failure');
      }
      fillHistory.push(fillStr);
      countDraw('fillRect');
    },
    strokeRect: (x: number, y: number, w: number, h: number) => {
      checkNums('strokeRect', [x, y, w, h]);
      strokeHistory.push(String(raw.strokeStyle));
      countDraw('strokeRect');
    },
    clearRect: (x: number, y: number, w: number, h: number) => {
      checkNums('clearRect', [x, y, w, h]);
    },
    fill: () => {
      fillHistory.push(String(raw.fillStyle));
      countDraw('fill');
    },
    stroke: () => {
      strokeHistory.push(String(raw.strokeStyle));
      countDraw('stroke');
    },
    fillText: (text: string, x: number, y: number) => {
      checkNums('fillText', [x, y]);
      fillTexts.push(String(text));
      textPositions.push({ text: String(text), x: tx + x * sx, y: ty + y * sy });
      countDraw('fillText');
    },
    strokeText: (text: string, x: number, y: number) => {
      checkNums('strokeText', [x, y]);
      fillTexts.push(String(text));
      countDraw('strokeText');
    },
    setLineDash: (segments: number[]) => {
      checkNums('setLineDash', segments);
    },
    createLinearGradient: (...args: number[]) => {
      checkNums('createLinearGradient', args);
      return makeGradient();
    },
    createRadialGradient: (x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) => {
      checkNums('createRadialGradient', [x0, y0, r0, x1, y1, r1]);
      if ((typeof r0 === 'number' && r0 < 0) || (typeof r1 === 'number' && r1 < 0)) {
        violations.push({ kind: 'negative_radius', method: 'createRadialGradient', args: [r0, r1] });
      }
      return makeGradient();
    },
  };

  Object.defineProperty(raw, 'globalAlpha', {
    configurable: true,
    enumerable: true,
    get: () => globalAlphaVal,
    set: (val: number) => {
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 1) {
        violations.push({ kind: 'invalid_global_alpha', method: 'globalAlpha', args: [val] });
      }
      globalAlphaVal = val;
    },
  });

  if (!opts?.omitFilter) {
    Object.defineProperty(raw, 'filter', {
      configurable: true,
      enumerable: true,
      get: () => {
        if (opts?.throwOnFilterGet) {
          throw new Error('Hostile ctx.filter getter threw');
        }
        return filterVal;
      },
      set: (val: string) => {
        if (opts?.throwOnFilterSet) {
          throw new Error(`Hostile ctx.filter setter threw for "${val}"`);
        }
        filterVal = String(val);
        filterWrites.push(filterVal);
      },
    });
  }

  if (!opts?.omitCompositeOp) {
    Object.defineProperty(raw, 'globalCompositeOperation', {
      configurable: true,
      enumerable: true,
      get: () => {
        if (opts?.throwOnCompositeGet) {
          throw new Error('Hostile ctx.globalCompositeOperation getter threw');
        }
        return compositeVal;
      },
      set: (val: string) => {
        if (opts?.throwOnCompositeSet) {
          throw new Error(`Hostile ctx.globalCompositeOperation setter threw for "${val}"`);
        }
        const nextVal = String(val);
        compositeWrites.push(nextVal);
        if (opts?.ignoreUnsupportedCompositeOp && nextVal === 'saturation') {
          return;
        }
        compositeVal = nextVal;
      },
    });
  }

  return {
    ctx: raw as unknown as CanvasRenderingContext2D,
    get saveDepth() {
      return saveDepth;
    },
    get minSaveDepth() {
      return minSaveDepth;
    },
    get drawCallCount() {
      return drawCallCount;
    },
    invalidNumbers,
    violations,
    fillTexts,
    textPositions,
    clipRects,
    fillHistory,
    strokeHistory,
    arcWorldYs,
    filterWrites,
    getFilter: () => (opts?.omitFilter ? undefined : filterVal),
    compositeWrites,
    compositeFillRects,
    gradientColorStops,
    getCompositeOp: () => (opts?.omitCompositeOp ? undefined : compositeVal),
  };
}

function assertCleanFrame(mock: InstrumentedCanvasMock, minDrawCalls = 50): void {
  expect(mock.invalidNumbers).toEqual([]);
  expect(mock.violations).toEqual([]);
  expect(mock.saveDepth).toBe(0);
  expect(mock.minSaveDepth).toBeGreaterThanOrEqual(0);
  expect(mock.drawCallCount).toBeGreaterThan(minDrawCalls);
}

const DEFAULT_OVERLAY: RendererOverlayState = {
  selectedPartyId: null,
  hoveredTarget: null,
  dragPreview: null,
  colorblindPatterns: false,
  tutorialHighlightTargetId: null,
};

function createPartyFixture(overrides: Partial<CustomerParty> = {}): CustomerParty {
  return {
    id: 'party_1',
    archetype: 'poppy',
    isVip: false,
    size: 2,
    seatColors: ['red', 'blue'],
    hearts: 2.5,
    maxHearts: 3,
    blueHearts: false,
    moodTier: 'happy',
    state: 'WAITING_IN_LINE',
    stateTimer: 1.5,
    stateDuration: 0,
    assignedTableId: null,
    queueSlot: 0,
    pos: { x: 95, y: 260 },
    targetPos: { x: 95, y: 260 },
    facing: 'right',
    coursesRemaining: 1,
    orderedDishId: 'gs_cheeseburger',
    snackRequested: false,
    snackRequestedDishId: null,
    snackServed: false,
    chatTimer: 0,
    isFlashing: false,
    hasFlamingEyes: false,
    escapeProgress: 0,
    eatProgress: 0.4,
    readProgress: 0.5,
    tableSizePenaltyActive: false,
    jukeboxAnnoyedTimer: 0,
    sootheSparkleTimer: 0,
    transformedFrom: null,
    colorMatchedOnSeat: false,
    spawnedAtSec: 0,
    ...overrides,
  };
}

function createFixtureGameState(venueId: VenueId = 'hustle_hash'): GameState {
  const layout = VENUE_LAYOUTS[venueId];
  const st = layout.stations;
  const snackUnlocked = venueId !== 'hustle_hash';

  return {
    levelId: `${venueId}_1`,
    venueId,
    guestVenueIndex: 0,
    mode: 'career',
    status: 'active',
    seed: 99,
    rngState: 99,
    nextEntitySeq: 1,
    elapsedSec: 15,
    shiftDurationSec: 120,
    speedMultiplier: 1,
    score: 450,
    breakdown: {
      orderPoints: 60,
      deliveryPoints: 100,
      snackAndDrinkPoints: 0,
      checkAndTipPoints: 150,
      busPoints: 40,
      colorBonusPoints: 100,
      actionChainBonusPoints: 0,
      hazardBonusPoints: 0,
      walkoutPenalties: 0,
      totalScore: 450,
    },
    starThresholds: [500, 1000, 1500],
    starsEarned: 0,
    walkouts: 0,
    maxWalkouts: 5,
    partiesServed: 2,
    totalPlannedParties: 10,
    partiesSpawned: 4,
    nextWaveIndex: 4,
    endlessWave: 0,
    endlessNextSpawnSec: 0,
    nextSpillAtSec: 25,
    nextRocketAtSec: 40,
    objective: {
      type: 'serve_parties',
      label: 'Serve 6 Parties',
      target: 6,
      current: 2,
      completed: false,
      failed: false,
    },
    selectedPartyId: null,
    waitress: {
      pos: { ...st.waitressStartPos },
      vel: { x: 120, y: 0 },
      facing: 'right',
      speed: 240,
      maxHands: 2,
      hands: [],
      queue: [],
      currentTask: null,
      waypoints: [],
      taskTimer: 0,
      isVaulting: false,
      vaultProgress: 0,
      animState: 'idle',
      animTimer: 0.5,
      shoeTier: 0,
      equippedHat: 'none',
    },
    tables: layout.tables.map((t) => ({
      id: t.id,
      tableNumber: t.tableNumber,
      capacity: t.capacity,
      pos: { ...t.pos },
      size: { ...t.size },
      servicePos: { ...t.servicePos },
      seatOffsets: t.seatOffsets.map((o) => ({ ...o })),
      tableColors: Array.from({ length: t.capacity }, () => null),
      colorStreak: 0,
      cleanState: 'clean',
      occupiedByPartyId: null,
      dirtyDishCount: 0,
      wreckedTimer: 0,
      rocketShielded: false,
      snackRequestedDishId: null,
    })),
    parties: [],
    waitingQueueIds: [],
    kitchen: {
      orderWheelPos: { ...st.orderWheelPos },
      orderWheel: [],
      orderWheelSpinTimer: 0,
      stoveSlots: [
        {
          slotIndex: 0,
          ticketId: null,
          tableId: null,
          tableNumber: null,
          partyId: null,
          dishId: null,
          cookElapsed: 0,
          cookDuration: 0,
          progress: 0,
          status: 'empty',
        },
        {
          slotIndex: 1,
          ticketId: null,
          tableId: null,
          tableNumber: null,
          partyId: null,
          dishId: null,
          cookElapsed: 0,
          cookDuration: 0,
          progress: 0,
          status: 'empty',
        },
      ],
      passSlots: st.passSlotPositions.map((pos, idx) => ({
        slotIndex: idx,
        pos: { ...pos },
        ticketId: null,
        tableId: null,
        tableNumber: null,
        partyId: null,
        dishId: null,
        readyAtSec: null,
      })),
      maxStoveSlots: 2,
      maxPassSlots: 4,
      cookSpeedMultiplier: 1,
      chefPos: { ...st.chefHomePos },
      chefTargetX: st.chefHomePos.x,
      chefAnimState: 'idle',
      chefAnimTimer: 0,
      slingshotActive: false,
      slingshotProjectiles: [],
    },
    stations: {
      coffee: {
        pos: { ...st.coffeePos },
        servicePos: { ...st.coffeeServicePos },
        tier: 0,
        readyCups: 1,
        maxCups: 1,
        brewTimer: 2,
        brewDuration: 4.5,
        disabledCooldowns: 0,
        disabledTimer: 0,
      },
      podium: {
        pos: { ...st.podiumPos },
        servicePos: { ...st.podiumServicePos },
        tier: 0,
        readyMenus: 1,
        maxMenus: 1,
        restockTimer: 1.5,
        restockDuration: 4,
        disabledCooldowns: 0,
        disabledTimer: 0,
      },
      jukebox: {
        pos: { ...st.jukeboxPos },
        servicePos: { ...st.jukeboxServicePos },
        unlocked: true,
        tier: 0,
        cooldownTimer: 0,
        cooldownDuration: 26,
        playingTimer: 0,
        disabledCooldowns: 0,
        disabledTimer: 0,
      },
      snack: {
        pos: { ...st.snackPos },
        servicePos: { ...st.snackServicePos },
        unlocked: snackUnlocked,
        tier: 0,
        snackDishId: snackUnlocked
          ? venueId === 'lagoon_luau'
            ? 'ds_key_lime_tart'
            : 'rd_starlight_parfait'
          : null,
        readySnacks: snackUnlocked ? 1 : 0,
        maxSnacks: 1,
        restockTimer: 3,
        restockDuration: 8,
        disabledCooldowns: 0,
        disabledTimer: 0,
      },
      dishBin: {
        pos: { ...st.dishBinPos },
        servicePos: { ...st.dishBinServicePos },
        tier: 0,
        stackedCount: 2,
        clearBonusMultiplier: 1,
      },
      helper: null,
    },
    hazards: {
      spills: [],
      rocketWarnings: [],
      paparazzi: [],
      bossAttacks: [],
      powerOutageActive: false,
      disabledStations: {},
    },
    actionChain: {
      lastAction: null,
      streak: 0,
      maxStreakAchieved: 0,
      totalChainBonusPoints: 0,
    },
    colorChain: {
      totalColorMatches: 0,
      totalColorBonusPoints: 0,
      highestTableStreak: 0,
      lastMatchedColor: null,
      colorWheelSegments: [],
    },
    upgrades: { ...DEFAULT_VENUE_UPGRADES },
    decor: { ...DEFAULT_VENUE_DECOR[venueId] },
    activeBoosts: [],
    equippedHat: 'none',
    isRushHour: false,
    result: null,
    pendingEvents: [],
  };
}

describe('Tap confirmation', () => {
  const vp = computeViewport(1280, 720, 2);

  it('numbers accepted stops in route order, including a new pickup before the dish bin', () => {
    const initial = createFixtureGameState();
    initial.waitress.pos = {x:285, y:551};
    for (const t of initial.tables.slice(2,4)) {
      t.cleanState = 'dirty';
      t.dirtyDishCount = 2;
    }
    const first = dispatchAction(initial, {type:'TAP_TABLE', tableId:'table_3'});
    const drop = dispatchAction(first, {type:'TAP_DISH_BIN'});
    const extra = dispatchAction(drop, {type:'TAP_TABLE', tableId:'table_4'});
    const feedback = new TaskFeedback();
    feedback.confirm(drop, extra);
    expect(plannedStops(extra).map(s => s.targetId)).toEqual(['table_3','table_4','dish_bin']);
    const mock = createMockCanvasContext();
    feedback.draw(mock.ctx, extra, vp, .016);
    expect(mock.fillTexts).toEqual(['1','2','3']);
    expect(mock.textPositions[2].x).toBeCloseTo(extra.stations.dishBin.pos.x);
    expect(mock.arcWorldYs).toHaveLength(6); // Rim and cream center for each stop.
    assertCleanFrame(mock, 0);

    // Once the first pickup finishes, its marker must disappear and all
    // subsequent stops must move up even without another input event.
    extra.waitress.currentTask = extra.waitress.queue.shift()!;
    const next = createMockCanvasContext();
    feedback.draw(next.ctx, extra, vp, .016);
    expect(next.fillTexts).toEqual(['1','2']);
    expect(next.textPositions[0].x).toEqual(mock.textPositions[1].x);
    expect(next.textPositions[1].x).toEqual(mock.textPositions[2].x);
    assertCleanFrame(next, 0);
  });

  it('leaves no light or circle on a rejected or ignored tap', () => {
    const initial = createFixtureGameState();
    initial.tables[1].wreckedTimer = 8;
    for (const tableId of ['table_1', 'table_2']) {
      const next = dispatchAction(initial, {type:'TAP_TABLE', tableId});
      const feedback = new TaskFeedback();
      feedback.confirm(initial, next);
      const mock = createMockCanvasContext();
      feedback.draw(mock.ctx, next, vp, .016);
      expect(mock.drawCallCount).toBe(0);
    }
  });

  it('keeps circles on screen near a cropped bench and separates neighboring spills', () => {
    const state = createFixtureGameState();
    const table = state.tables[2];
    const bottom = table.pos.y + 30;
    state.waitress.currentTask = {id:'bus', actionType:'INTERACT_TABLE', targetId:table.id, targetPos:table.servicePos};
    state.hazards.spills = [0, 1].map(i => ({
      id:'spill'+i, pos:{x:300+i, y:300}, radius:27, ageSec:1, isStinking:false, nearTableId:null, claimedByHelper:false,
    }));
    state.waitress.queue = state.hazards.spills.map(spill => ({
      id:'clean'+spill.id, actionType:'CLEAN_SPILL', targetId:spill.id, targetPos:spill.pos,
    }));
    const mock = createMockCanvasContext();
    new TaskFeedback().draw(mock.ctx, state, {...vp, cssHeight:bottom}, .016);
    expect(mock.fillTexts).toEqual(['1','2','3']);
    const [bench, spill, nearby] = mock.textPositions;
    expect(bench.y).toBeLessThan(bottom - 9);
    expect(Math.abs(bench.x - table.pos.x)).toBeGreaterThan(70);
    expect(Math.abs(spill.y - nearby.y)).toBeGreaterThan(18);
    assertCleanFrame(mock, 0);
  });

  it('holds first place during an escort or mopping and shows one circle per repeat destination', () => {
    const state = createFixtureGameState();
    const party = createPartyFixture({state:'WALKING_TO_TABLE', assignedTableId:'table_1'});
    state.parties.push(party);
    state.waitress.escortId = party.id;
    state.waitress.queue = ['a','b'].map(id => ({
      id, actionType:'PICK_UP_MENU', targetId:'podium', targetPos:state.stations.podium.servicePos,
    }));
    const feedback = new TaskFeedback();
    const mock = createMockCanvasContext();
    feedback.draw(mock.ctx, state, vp, .016);
    expect(mock.fillTexts).toEqual(['1','2']);
    state.waitress.escortId = undefined;
    state.waitress.moppingSpillId = 'spill';
    expect(plannedStops(state).map(s => s.targetId)).toEqual(['spill','podium','podium']);
    state.waitress.moppingSpillId = undefined;
    const after = createMockCanvasContext();
    feedback.draw(after.ctx, state, vp, .016);
    expect(after.fillTexts).toEqual(['1']);
  });
});

describe('CanvasRenderer &  Art Modules — Exhaustive Mock-Canvas2D Verification', () => {
  const vp = computeViewport(1280, 720, 2);

  it('keeps the menu stand unchanged at every tier while menus are available', () => {
    const state = createFixtureGameState();
    const colors = resolveVenuePalette(state.venueId, state.decor);
    const stand = state.stations.podium;
    const draw = vi.spyOn(art, 'venuePiece').mockReturnValue(true);
    try {
      for (const tier of [0, 1, 2]) {
        for (let readyMenus = 1; readyMenus <= tier + 1; ++readyMenus) {
          const mock = createMockCanvasContext();
          draw.mockClear();
          drawPodiumStation(mock.ctx, { ...stand, tier, readyMenus, maxMenus: tier + 1 }, colors, 0);
          expect(draw).toHaveBeenCalledTimes(1);
          expect(draw).toHaveBeenCalledWith(mock.ctx, state.venueId, 'podium', stand.pos.x, stand.pos.y - 10, 76);
          expect(mock.fillTexts).toEqual([]);
          expect(mock.saveDepth).toBe(0);
        }
      }
    } finally {
      draw.mockRestore();
    }
  });

  it('alternates two-handed burger bites with individual fries and leaves a finished plate', () => {
    const table = createFixtureGameState().tables[0];
    const party = createPartyFixture({ state: 'EATING', stateDuration: 6, orderedDishId: 'gs_cheeseburger' });
    const at = (p: number) => diningPose(table, { ...party, eatProgress: p }, 0)!;
    expect(at(0)).toMatchObject({ style: 'both', stage: 0, lift: 0, gather: 0 });
    expect(at(.11)).toMatchObject({ style: 'both', lift: 1, gather: 1 });
    expect(at(.32)).toMatchObject({ style: 'fry', take: 1 });
    expect(at(.39)).toMatchObject({ style: 'fry', take: 0 });
    expect(at(.61)).toMatchObject({ style: 'both', lift: 1 });
    expect(at(.61).portion).toBeLessThan(at(.11).portion);
    expect(at(1)).toMatchObject({ stage: 3, lift: 0 });
  });

  it('uses the individual order and actual row for each served Hard guest', () => {
    const table = createFixtureGameState('moonbase_malt').tables.find(t => t.capacity === 6)!;
    const dishes = ['gs_cheeseburger', 'ds_clam_chowder', 'gs_pancakes', 'rd_saturn_rings', 'ds_grilled_shrimp', 'diner_coffee'];
    const party = createPartyFixture({
      size: 6, state: 'EATING', stateDuration: 6, eatProgress: .09,
      members: dishes.map(dishId => ({ archetype: 'poppy', hearts: 3, maxHearts: 3, dislikesBooth: false, meal: 'served', dishId })),
    });
    const poses = dishes.map((_, i) => diningPose(table, party, i)!);
    expect(poses.map(p => p.style)).toEqual(['both', 'spoon', 'fork', 'pinch', 'skewer', 'cup']);
    expect(new Set(poses.map(p => p.lift)).size).toBeGreaterThan(2);
    for (const [i, off] of table.seatOffsets.entries()) {
      const plate = placeAt(table, i);
      expect(Math.sign(plate.x)).toBe(Math.sign(off.x));
      expect(Math.sign(plate.y + 2)).toBe(Math.sign(off.y));
    }
    party.members![2].meal = 'ordered';
    expect(diningPose(table, party, 2)).toBeUndefined();
    expect(diningPose(table, { ...party, state: 'READY_FOR_CHECK' }, 0)).toBeUndefined();
  });

  it('keeps bites in sync through the full menu, including coffee and a shared snack', () => {
    const table = createFixtureGameState().tables[0];
    for (const dish of [...Object.keys(DISHES), 'diner_coffee']) {
      const guest = createPartyFixture({ state: 'EATING', stateDuration: 5, orderedDishId: dish });
      let previous = 0;
      for (let tick = 0; tick <= 120; tick++) {
        const pose = diningPose(table, { ...guest, eatProgress: tick / 120 }, 1)!;
        expect(pose.stage).toBeGreaterThanOrEqual(previous);
        expect(pose.lift).toBeGreaterThanOrEqual(0);
        expect(pose.lift).toBeLessThanOrEqual(1);
        previous = pose.stage;
      }
      expect(previous).toBe(3);
    }
    const group = createPartyFixture({ state: 'EATING', stateDuration: 6, eatProgress: .85,
      snackServed: true, snackRequestedDishId: 'rd_moon_donut' });
    expect(diningPose(table, group, 0)?.style).toBe('pinch');
    expect(diningPose(table, group, 1)?.food).toBe('cheeseburger');
  });

  it.each([2, 4, 6])('sets every place at a %i-seat booth and serves each diner', capacity => {
    const state = createFixtureGameState('moonbase_malt');
    const table = state.tables.find(t => t.capacity === capacity)!;
    const palette = resolveVenuePalette(state.venueId, state.decor);
    function draw(guest: CustomerParty | null) {
      const mock = createMockCanvasContext();
      const ellipses = vi.spyOn(mock.ctx, 'ellipse');
      drawBoothComposite(mock.ctx, table, guest, palette, 0, undefined, true, false, { x: 0, y: 0 }, 0);
      expect(mock.saveDepth).toBe(0);
      return ellipses.mock.calls;
    }
    const settings = draw(null).filter(([, , rx, ry]) => rx === 9 && ry === 6);
    expect(new Set(settings.map(([x, y]) => x + ',' + y)).size).toBe(capacity);
    for (const size of new Set([2, table.capacity])) {
      const party = createPartyFixture({ size, state: 'EATING', orderedDishId: 'gs_cheeseburger',
        seatColors: Array(size).fill('red'), assignedTableId: table.id });
      const meals = draw(party).filter(([, , rx, ry]) => rx === 16.5 && ry === 11.2);
      expect(meals).toHaveLength(size);
    }
  });

  it('renders all 6 venues x all 9 DecorIds x all 10 UpgradeIds (0..maxTier) + all 3 helper bots cleanly', () => {
    const renderer = new CanvasRenderer();
    const venues: VenueId[] = ['hustle_hash', 'lagoon_luau', 'moonbase_malt', 'rusty_spur', 'frostbite', 'hollywood'];
    const helperByVenue: Record<VenueId, HelperKind> = {
      hustle_hash: 'moppo',
      lagoon_luau: 'swabbo',
      moonbase_malt: 'divert_o', rusty_spur: 'moppo', frostbite: 'swabbo', hollywood: 'moppo',
    };
    const helperStates: Array<'docked' | 'moving_to_target' | 'working' | 'returning'> = [
      'docked',
      'moving_to_target',
      'working',
      'returning',
    ];

    // Verify all 3 venues produce distinct out-of-the-box palettes on default decor
    const p1 = resolveVenuePalette('hustle_hash', DEFAULT_VENUE_DECOR.hustle_hash);
    const p2 = resolveVenuePalette('lagoon_luau', DEFAULT_VENUE_DECOR.lagoon_luau);
    const p3 = resolveVenuePalette('moonbase_malt', DEFAULT_VENUE_DECOR.moonbase_malt);
    expect(p1.signTitle).toBe('DIZZYS DINER');
    expect(p2.signTitle).toBe('LAGOON LUAU LOUNGE');
    expect(p3.signTitle).toBe('MOONBASE MALT SHOP');
    expect(new Set([p1.floor.tileB, p2.floor.tileB, p3.floor.tileB]).size).toBe(3);

    // Exercise every venue & every decor option
    let timeMs = 1000;
    for (const venueId of venues) {
      for (const decorId of Object.keys(DECORS) as DecorId[]) {
        const cfg = DECORS[decorId];
        const state = createFixtureGameState(venueId);
        state.decor = { ...state.decor, [cfg.slot]: decorId };

        const mock = createMockCanvasContext();
        renderer.render(mock.ctx, state, vp, DEFAULT_OVERLAY, timeMs);
        timeMs += 32;
        assertCleanFrame(mock, 120);
        expect(mock.fillTexts).toContain(
          resolveVenuePalette(venueId, state.decor).signTitle,
        );
      }

      // Exercise every upgrade tier 0..maxTier + helper bot states
      for (const upgradeId of Object.keys(UPGRADES) as UpgradeId[]) {
        const uCfg = UPGRADES[upgradeId];
        for (let tier = 0; tier <= uCfg.maxTier; tier++) {
          const state = createFixtureGameState(venueId);
          state.upgrades = { ...state.upgrades, [upgradeId]: tier };
          state.stations.coffee.tier = state.upgrades.coffee_machine;
          state.stations.coffee.maxCups = Math.min(3, tier + 1);
          state.stations.coffee.readyCups = Math.min(state.stations.coffee.maxCups, tier);
          state.stations.podium.tier = state.upgrades.host_podium;
          state.stations.podium.maxMenus = Math.min(3, tier + 1);
          state.stations.podium.readyMenus = tier;
          state.stations.jukebox.tier = state.upgrades.jukebox;
          state.stations.jukebox.playingTimer = tier % 2 === 0 ? 3 : 0;
          state.stations.jukebox.cooldownTimer = tier % 2 === 1 ? 10 : 0;
          state.stations.dishBin.tier = state.upgrades.dish_bin;
          state.stations.dishBin.stackedCount = tier * 2;
          state.stations.snack.tier = state.upgrades.snack_counter;
          state.stations.snack.maxSnacks = Math.min(3, tier + 1);
          state.stations.snack.readySnacks = tier;
          state.kitchen.maxPassSlots = Math.min(6, 4 + state.upgrades.pass_heat_lamp);
          state.waitress.shoeTier = state.upgrades.waitress_shoes;
          state.stations.helper = {
            kind: helperByVenue[venueId],
            owned: state.upgrades.venue_helper > 0,
            dockPos: { x: 1145, y: 585 },
            pos: { x: 700, y: 450 },
            state: helperStates[tier % helperStates.length],
            targetHazardId: 'spill_1',
            workTimer: 0.4,
            workDuration: 1,
            speed: 190,
          };

          const mock = createMockCanvasContext();
          renderer.render(mock.ctx, state, vp, DEFAULT_OVERLAY, timeMs);
          timeMs += 16;
          assertCleanFrame(mock, 120);
        }
      }
    }
  });

  it('renders all 16 frozen recipes + diner_coffee + fallback across all 4 bite stages with zero NaN', () => {
    const allIds = [...Object.keys(DISHES), 'diner_coffee', 'unknown_dish_cloche'];
    for (const id of allIds) {
      for (const biteStage of [0, 1, 2, 3] as const) {
        const mock = createMockCanvasContext();
        drawDishIllustration(mock.ctx, id, 120, 120, 1.0, {
          withPlate: true,
          biteStage,
          steam: true,
          timeMs: 1200,
        });
        assertCleanFrame(mock, 2);
      }
    }
  });

  it('exercises Dizzy exhaustive rig: 9 animStates, 4 facings, 4 shoeTiers, 7 hats, 6 CarryItems in 2 & 4 hands, and vaulting', () => {
    const renderer = new CanvasRenderer();
    const animStates: WaitressAnimState[] = [
      'idle',
      'walk',
      'skate_dash',
      'vault',
      'scribble',
      'serve',
      'mop_spill',
      'soothe',
      'celebrate',
    ];
    const facings: FacingDir[] = ['left', 'right', 'up', 'down'];
    const hats = Object.keys(HATS) as HatId[];
    const carryItems: CarryItem[] = [
      { kind: 'ORDER_TICKET', tableId: 'table_1', dishId: 'gs_cheeseburger', tableNumber: 1 },
      { kind: 'COOKED_DISH', tableId: 'table_2', dishId: 'ds_buttered_lobster', tableNumber: 2 },
      { kind: 'COFFEE_CUP' },
      { kind: 'MENU' },
      { kind: 'SNACK_PLATE', dishId: 'rd_starlight_parfait' },
      { kind: 'DIRTY_DISHES', tableId: 'table_3', dishCount: 4 },
    ];

    let timeMs = 500;
    for (let i = 0; i < animStates.length; i++) {
      const state = createFixtureGameState('hustle_hash');
      state.waitress.animState = animStates[i];
      state.waitress.facing = facings[i % facings.length];
      state.waitress.shoeTier = i % 4;
      state.waitress.equippedHat = hats[i % hats.length];
      state.waitress.maxHands = i % 2 === 0 ? 4 : 2;
      state.waitress.hands =
        state.waitress.maxHands === 4
          ? [
              carryItems[i % carryItems.length],
              carryItems[(i + 1) % carryItems.length],
              carryItems[(i + 2) % carryItems.length],
              carryItems[(i + 3) % carryItems.length],
            ]
          : [carryItems[i % carryItems.length], carryItems[(i + 1) % carryItems.length]];
      state.waitress.isVaulting = animStates[i] === 'vault';
      state.waitress.vaultProgress = 0.5;

      const mock = createMockCanvasContext();
      renderer.render(mock.ctx, state, vp, DEFAULT_OVERLAY, timeMs);
      timeMs += 20;
      assertCleanFrame(mock, 140);
    }

    // Explicitly verify all 7 hats and vaultProgress 0, 0.5, 1.0
    for (const hat of hats) {
      for (const vpProg of [0, 0.5, 1]) {
        const state = createFixtureGameState('moonbase_malt');
        state.waitress.equippedHat = hat;
        state.waitress.isVaulting = true;
        state.waitress.vaultProgress = vpProg;
        const mock = createMockCanvasContext();
        renderer.render(mock.ctx, state, vp, DEFAULT_OVERLAY, timeMs);
        timeMs += 16;
        assertCleanFrame(mock, 140);
      }
    }
  });

  it('exercises Chef Bram & Kitchen: all 5 ChefAnimStates, cooking/holding_ready stoves, 6 pass slots, order wheel & slingshot', () => {
    const renderer = new CanvasRenderer();
    const chefStates: ChefAnimState[] = [
      'idle',
      'cooking',
      'plating',
      'slingshot',
      'celebrate',
    ];

    let timeMs = 100;
    for (let i = 0; i < chefStates.length; i++) {
      const state = createFixtureGameState('lagoon_luau');
      state.kitchen.chefAnimState = chefStates[i];
      state.kitchen.orderWheelSpinTimer = 0.4;
      state.kitchen.orderWheel = [
        { id: 't1', tableId: 'table_1', tableNumber: 1, partyId: 'p1', dishId: 'ds_clam_chowder', placedAtSec: 1 },
        { id: 't2', tableId: 'table_2', tableNumber: 2, partyId: 'p2', dishId: 'ds_buttered_lobster', placedAtSec: 2 },
      ];
      state.kitchen.maxStoveSlots = 4;
      state.kitchen.stoveSlots = [
        { slotIndex: 0, ticketId: null, tableId: null, tableNumber: null, partyId: null, dishId: null, cookElapsed: 0, cookDuration: 0, progress: 0, status: 'empty' },
        { slotIndex: 1, ticketId: 't1', tableId: 'table_1', tableNumber: 1, partyId: 'p1', dishId: 'ds_clam_chowder', cookElapsed: 3, cookDuration: 6, progress: 0.5, status: 'cooking' },
        { slotIndex: 2, ticketId: 't2', tableId: 'table_2', tableNumber: 2, partyId: 'p2', dishId: 'ds_buttered_lobster', cookElapsed: 6, cookDuration: 6, progress: 1, status: 'holding_ready' },
        { slotIndex: 3, ticketId: 't3', tableId: 'table_3', tableNumber: 3, partyId: 'p3', dishId: 'ds_fish_and_chips', cookElapsed: 4.8, cookDuration: 5.8, progress: 0.82, status: 'cooking' },
      ];
      state.kitchen.maxPassSlots = 6;
      state.kitchen.passSlots[0].dishId = 'ds_clam_chowder';
      state.kitchen.passSlots[0].tableNumber = 1;
      state.kitchen.passSlots[5].dishId = 'ds_grilled_shrimp';
      state.kitchen.passSlots[5].tableNumber = 5;
      state.kitchen.slingshotActive = true;
      state.kitchen.slingshotProjectiles = [
        {
          id: 'sling_1',
          tableId: 'table_1',
          partyId: 'p1',
          dishId: 'ds_buttered_lobster',
          fromPos: { x: 640, y: 150 },
          toPos: { x: 418, y: 360 },
          progress: i / (chefStates.length - 1),
        },
      ];

      const mock = createMockCanvasContext();
      renderer.render(mock.ctx, state, vp, DEFAULT_OVERLAY, timeMs);
      timeMs += 25;
      assertCleanFrame(mock, 150);
    }
  });

  it('renders all 23 customer archetypes x all 13 PartyStates x all 6 MoodTiers + 3Hz flash + flaming eyes + colorblind badges', () => {
    const renderer = new CanvasRenderer();
    const partyStates: PartyState[] = [
      'ARRIVING',
      'WAITING_IN_LINE',
      'WAITING_BLUE_HEARTS',
      'WALKING_TO_TABLE',
      'READING_MENU',
      'READY_TO_ORDER',
      'WAITING_FOR_FOOD',
      'EATING',
      'READY_FOR_CHECK',
      'JINX_ESCAPING',
      'PAID_LEAVING',
      'WALKOUT_ANGRY',
      'WALKOUT_JINX',
    ];
    const moodTiers: MoodTier[] = [
      'ecstatic',
      'happy',
      'neutral',
      'annoyed',
      'critical',
      'flaming',
    ];
    const mixedColors6: SeatColor[] = ['red', 'blue', 'green', 'yellow', 'purple', 'red'];

    // Exercise every archetype + mood + special tells across both flash-on & flash-off timestamps
    const allArchetypes = Object.values(CUSTOMER_ARCHETYPES);
    expect(allArchetypes).toHaveLength(23);
    for (let i = 0; i < allArchetypes.length; i++) {
      const arch = allArchetypes[i];
      const state = createFixtureGameState('moonbase_malt');
      const pState = partyStates[i % partyStates.length];
      const mood = moodTiers[i % moodTiers.length];
      const isSeatedState =
        pState === 'READING_MENU' ||
        pState === 'READY_TO_ORDER' ||
        pState === 'WAITING_FOR_FOOD' ||
        pState === 'EATING' ||
        pState === 'READY_FOR_CHECK';

      const table = state.tables[3]; // 6-top table
      table.tableColors = [...mixedColors6];
      table.colorStreak = 3;
      if (isSeatedState) {
        table.occupiedByPartyId = `arch_${arch.id}`;
        table.snackRequestedDishId = 'rd_moon_donut';
      }

      const party = createPartyFixture({
        id: `arch_${arch.id}`,
        archetype: arch.id,
        isVip: arch.isVip,
        size: isSeatedState ? 6 : 2,
        seatColors: isSeatedState ? mixedColors6 : ['purple', 'yellow'],
        hearts: mood === 'flaming' ? 0.25 : mood === 'critical' ? 0.85 : 2.5,
        moodTier: mood,
        state: pState,
        assignedTableId: isSeatedState ? table.id : null,
        blueHearts: arch.id === 'mopsy' || pState === 'WAITING_BLUE_HEARTS',
        isFlashing: mood === 'critical' || mood === 'flaming',
        hasFlamingEyes: mood === 'flaming',
        jukeboxAnnoyedTimer: arch.id === 'marlowe' ? 2.5 : 0,
        chatTimer: arch.id === 'gus' ? 1.2 : 0,
        tableSizePenaltyActive: arch.id === 'otto' || arch.id === 'nook',
        transformedFrom: arch.id === 'bruno' ? 'poppy' : null,
        snackRequested: true,
        snackRequestedDishId: 'rd_moon_donut',
        snackServed: pState === 'EATING',
        sootheSparkleTimer: mood === 'ecstatic' ? 1.0 : 0,
      });
      state.parties.push(party);

      // Test both flash-on (sin(t*6pi) > 0 -> t = 0.08s = 80ms) and flash-off (t = 0.25s = 250ms)
      for (const tMs of [80, 250]) {
        const mock = createMockCanvasContext();
        renderer.render(
          mock.ctx,
          state,
          vp,
          { ...DEFAULT_OVERLAY, colorblindPatterns: i % 2 === 0 },
          tMs,
        );
        assertCleanFrame(mock, 140);
      }
    }
  });

  it('renders hazards, VIP attacks, disabled stations, wrecked tables, drag previews, 8-item queue & doubleTapBus', () => {
    const renderer = new CanvasRenderer();
    const state = createFixtureGameState('moonbase_malt');

    state.tables[0].cleanState = 'dirty';
    state.tables[0].dirtyDishCount = 3;
    state.tables[1].wreckedTimer = 5.2;
    state.tables[2].rocketShielded = true;

    const dragParty = createPartyFixture({
      id: 'drag_p',
      size: 2,
      seatColors: ['red', 'red'],
      state: 'WAITING_IN_LINE',
      queueSlot: 0,
    });
    state.parties.push(dragParty);

    state.hazards.spills.push(
      { id: 'sp1', pos: { x: 485, y: 462 }, radius: 28, ageSec: 1.5, isStinking: false, nearTableId: null, claimedByHelper: false },
      { id: 'sp2', pos: { x: 820, y: 462 }, radius: 30, ageSec: 8.5, isStinking: true, nearTableId: 'table_2', claimedByHelper: true },
    );
    state.hazards.rocketWarnings.push(
      { id: 'rw1', tableId: 'table_1', pos: { ...state.tables[0].pos }, timeRemaining: 2.0, totalDuration: 4.5, shieldedBy: 'none' },
      { id: 'rw2', tableId: 'table_3', pos: { ...state.tables[2].pos }, timeRemaining: 1.2, totalDuration: 4.5, shieldedBy: 'divert_o' },
    );
    state.hazards.paparazzi.push(
      { id: 'pap1', targetTableId: 'table_1', targetPartyId: 'p1', pos: { x: 520, y: 390 }, tapsRemaining: 2, flashTimer: 0.1 },
      { id: 'pap2', targetTableId: 'table_2', targetPartyId: 'p2', pos: { x: 700, y: 390 }, tapsRemaining: 1, flashTimer: 1.2 },
    );
    const attackKinds: VipBossAttackKind[] = [
      'broken_heart',
      'station_bomb',
      'character_transform',
    ];
    attackKinds.forEach((kind, idx) => {
      state.hazards.bossAttacks.push({
        id: `atk_${idx}`,
        kind,
        sourcePartyId: 'vip',
        pos: { x: 520 + idx * 140, y: 310 },
        startPos: { x: 920, y: 568 },
        targetPos: { x: 920, y: 172 },
        targetId: 'coffee',
        progress: 0.4 + idx * 0.2,
        duration: 4.5,
      });
    });
    state.hazards.disabledStations = { coffee: 6, podium: 4, jukebox: 5, snack: 3 };

    state.waitress.currentTask = {
      id: 'cur_0',
      actionType: 'TAKE_ORDER',
      targetId: 'table_1',
      targetPos: { ...state.tables[0].servicePos },
    };
    state.waitress.waypoints = [{ x: 550, y: 460 }];
    state.waitress.queue = Array.from({ length: 8 }, (_, idx) => ({
      id: `q_${idx}`,
      actionType: idx === 0 ? 'PICK_UP_CHECK' : 'TAKE_ORDER',
      targetId: state.tables[idx % state.tables.length].id,
      targetPos: { ...state.tables[idx % state.tables.length].servicePos },
      ...(idx === 0 ? { doubleTapBus: true } : {}),
    }));

    const overlays: RendererOverlayState[] = [
      {
        selectedPartyId: dragParty.id,
        hoveredTarget: { kind: 'table', id: 'table_4', worldPos: { ...state.tables[3].pos } },
        dragPreview: null,
        colorblindPatterns: false,
        tutorialHighlightTargetId: 'table_4',
      },
      {
        selectedPartyId: dragParty.id,
        hoveredTarget: null,
        dragPreview: {
          partyId: dragParty.id,
          pointerWorldPos: { ...state.tables[3].pos },
          hoveredTableId: 'table_4',
          canSeatAtHovered: true,
          matchedSeatsAtHovered: 2,
        },
        colorblindPatterns: true,
      },
      {
        selectedPartyId: dragParty.id,
        hoveredTarget: null,
        dragPreview: {
          partyId: dragParty.id,
          pointerWorldPos: { ...state.tables[0].pos },
          hoveredTableId: 'table_1',
          canSeatAtHovered: false,
          matchedSeatsAtHovered: 0,
          rejectReason: 'table_dirty',
        },
        colorblindPatterns: false,
      },
    ];

    let t = 100;
    for (const ov of overlays) {
      const mock = createMockCanvasContext();
      renderer.render(mock.ctx, state, vp, ov, t);
      t += 32;
      assertCleanFrame(mock, 180);
    }
  });

  it('applies Shift 14 Monochrome Power-Outage via single-pass saturation composite with zero ctx.filter writes and safe host guards', () => {
    const renderer = new CanvasRenderer();
    const state = createFixtureGameState('moonbase_malt');
    state.hazards.powerOutageActive = true;
    state.tables[0].tableColors = ['red', 'red'];
    state.parties.push(
      createPartyFixture({
        id: 'p_outage_wait',
        archetype: 'poppy',
        seatColors: ['red', 'red'],
        state: 'WAITING_IN_LINE',
        queueSlot: 0,
        pos: { x: 95, y: 260 },
      }),
    );

    const backing = getBackingStoreSize(vp);
    const mock = createMockCanvasContext();
    renderer.render(mock.ctx, state, vp, DEFAULT_OVERLAY, 500);
    assertCleanFrame(mock, 140);

    // Permanent regression lock against per-draw-call ctx.filter Skia software stalls
    expect(mock.filterWrites).toEqual([]);
    expect(mock.getFilter()).toBe('none');

    // Single full-backing-store 'saturation' #808080 pass executed strictly as the LAST draw call
    const satOps = mock.compositeFillRects.filter((r) => r.composite === 'saturation');
    expect(satOps).toHaveLength(1);
    expect(satOps[0]).toEqual({
      drawIndex: mock.drawCallCount,
      composite: 'saturation',
      fillStyle: '#808080',
      x: 0,
      y: 0,
      w: backing.width,
      h: backing.height,
    });
    expect(mock.getCompositeOp()).toBe('source-over');

    // Forced monochrome geometric badges render even when colorblindPatterns is false
    expect(mock.fillHistory).toContain('#FFFDF7');
    expect(mock.fillHistory).toContain('#1F1410');

    // Toggling powerOutageActive back to false emits zero 'saturation' composite passes
    state.hazards.powerOutageActive = false;
    const normalMock = createMockCanvasContext();
    renderer.render(normalMock.ctx, state, vp, DEFAULT_OVERLAY, 516);
    assertCleanFrame(normalMock, 140);
    expect(normalMock.filterWrites).toEqual([]);
    expect(normalMock.compositeFillRects.filter((r) => r.composite === 'saturation')).toEqual([]);
    expect(normalMock.getCompositeOp()).toBe('source-over');

    // Environment omitting filter and globalCompositeOperation must not throw or paint solid gray
    state.hazards.powerOutageActive = true;
    const omitMock = createMockCanvasContext({ omitFilter: true, omitCompositeOp: true });
    expect(() =>
      renderer.render(omitMock.ctx, state, vp, DEFAULT_OVERLAY, 532),
    ).not.toThrow();
    assertCleanFrame(omitMock, 140);
    expect(
      omitMock.compositeFillRects.filter(
        (r) => r.fillStyle === '#808080' && r.w === backing.width && r.h === backing.height,
      ),
    ).toEqual([]);

    // Legacy host that silently ignores 'saturation' must NEVER paint solid #808080 over the canvas
    const legacyMock = createMockCanvasContext({ ignoreUnsupportedCompositeOp: true });
    expect(() =>
      renderer.render(legacyMock.ctx, state, vp, DEFAULT_OVERLAY, 548),
    ).not.toThrow();
    assertCleanFrame(legacyMock, 140);
    expect(legacyMock.getCompositeOp()).toBe('source-over');
    expect(
      legacyMock.compositeFillRects.filter(
        (r) => r.fillStyle === '#808080' && r.w === backing.width && r.h === backing.height,
      ),
    ).toEqual([]);
  });

  it('shows the paper slip only at its own table until the order is posted', () => {
    const mock = createMockCanvasContext();
    const state = createFixtureGameState('hustle_hash');
    const [a, b] = state.tables;
    state.parties = [a, b].map(t => {
      const party = createPartyFixture({
        id: 'party_' + t.tableNumber, state: 'WAITING_FOR_FOOD',
        assignedTableId: t.id, queueSlot: null, pos: { ...t.pos },
      });
      t.occupiedByPartyId = party.id;
      return party;
    });
    state.waitress.hands = [{ kind: 'ORDER_TICKET', tableId: a.id, dishId: 'gs_cheeseburger' }];
    const slip = vi.spyOn(palette, 'drawTicketSlip');
    const food = vi.spyOn(palette, 'drawDishIllustration');
    try {
      drawSpeechBubbles(mock.ctx, state, 1);
      expect(slip).toHaveBeenCalledTimes(1);
      expect(food).toHaveBeenCalledTimes(1);
      state.waitress.hands = [];
      slip.mockClear();
      food.mockClear();
      drawSpeechBubbles(mock.ctx, state, 1.5);
      expect(slip).not.toHaveBeenCalled();
      expect(food).toHaveBeenCalledTimes(2);
    } finally {
      slip.mockRestore();
      food.mockRestore();
    }
    assertCleanFrame(mock, 1);
  });

  it('shows one simple heart gain per menu or coffee, without fractional numbers or false gains', () => {
    const pool = createEffectsPool();
    const pos = { x: 95, y: 260 };
    const menu = { type: 'SOOTHE_MENU', partyId: 'p1', pos, curedMopsy: false } as const;
    const coffee = { type: 'SOOTHE_COFFEE', partyId: 'p2', tableId: 'table_2', pos } as const;
    ingestGameEvents(pool, [
      { ...menu, heartsRestored: 0.14987499999999976 },
      { ...coffee, heartsRestored: 1.1999999999999997 },
      { ...menu, heartsRestored: 0 },
      { ...coffee, heartsRestored: 0 },
    ]);
    expect(pool.popups.filter(p => p.active && p.text !== 'Choosing early!').map(p => p.text)).toEqual(['+♥', '+♥']);
    expect(pool.particles.some(p => p.active)).toBe(false);
  });

  it('keeps the whole walkout message on screen, at the door and at either edge', () => {
    const doors = Object.values(VENUE_LAYOUTS).map(layout => layout.stations.doorPos.x);
    for (const reason of ['jinx_escaped', 'angry'] as const) {
      for (const x of [...doors, 0, 1280]) {
        const pool = createEffectsPool();
        ingestGameEvents(pool, [{
          type: 'PARTY_WALKOUT', partyId: 'p1', archetype: 'jinx', reason, pos: { x, y: 635 }, penalty: -150, walkoutCount: 1,
        }]);
        const message = pool.popups.find(p => p.active && p.text.endsWith('-$150'))!;
        const half = popupWidth(message.text) / 2 * message.scale * 1.2; // At its largest, as it appears.
        expect(message.x - half, `${reason} at ${x}`).toBeGreaterThanOrEqual(0);
        expect(message.x + half, `${reason} at ${x}`).toBeLessThanOrEqual(1280);
      }
    }
  });

  it('handles ALL 34 GameEvent variants and enforces hard pool caps under 1,200-event burst stress', () => {
    const renderer = new CanvasRenderer();
    const state = createFixtureGameState('moonbase_malt');
    const p = { x: 640, y: 400 };

    const all34Events: GameEvent[] = [
      { type: 'PARTY_ARRIVED', partyId: 'p1', archetype: 'poppy', pos: p },
      { type: 'PARTY_SEATED', partyId: 'p1', tableId: 'table_1', pos: p, matchedSeats: 2, colorStreak: 3, colorBonus: 600, color: 'red' },
      { type: 'ORDER_TAKEN', partyId: 'p1', tableId: 'table_1', dishId: 'rd_astro_burger', pos: p, points: 40, chainStreak: 2 },
      { type: 'TICKETS_DROPPED', count: 2, pos: { x: 340, y: 168 } },
      { type: 'COOK_STARTED', slotIndex: 0, dishId: 'rd_astro_burger', tableId: 'table_1', pos: { x: 560, y: 148 } },
      { type: 'DISH_READY', slotIndex: 0, dishId: 'rd_astro_burger', tableId: 'table_1', tableNumber: 1, pos: { x: 430, y: 174 } },
      { type: 'SLINGSHOT_LAUNCH', dishId: 'rd_astro_burger', tableId: 'table_1', fromPos: { x: 640, y: 150 }, toPos: p },
      { type: 'DISH_SERVED', partyId: 'p1', tableId: 'table_1', dishId: 'rd_astro_burger', pos: p, points: 100, chainStreak: 2 },
      { type: 'SNACK_OR_COFFEE_ORDER_SERVED', partyId: 'p1', tableId: 'table_1', kind: 'snack', pos: p, points: 200, chainStreak: 2 },
      { type: 'PARTY_FINISHED_EATING', partyId: 'p1', tableId: 'table_1', pos: p, nextState: 'JINX_ESCAPING' },
      { type: 'CHECK_COLLECTED', partyId: 'p1', tableId: 'table_1', pos: p, points: 150, tipCoins: 16, chainStreak: 3 },
      { type: 'DISHES_CLEARED', tableId: 'table_1', pos: p, points: 60, chainStreak: 2 },
      { type: 'DISHES_BINNED', count: 2, pos: { x: 1145, y: 450 } },
      { type: 'SOOTHE_COFFEE', partyId: 'p1', tableId: 'table_1', pos: p, heartsRestored: 1 },
      { type: 'SOOTHE_MENU', partyId: 'p2', pos: { x: 95, y: 260 }, curedMopsy: true, heartsRestored: 2 },
      { type: 'JUKEBOX_PLAYED', pos: { x: 185, y: 195 }, calmedPartyIds: ['p1'], annoyedPartyIds: ['p_k'] },
      { type: 'PARTY_CRITICAL', partyId: 'p1', pos: p, flamingEyes: true },
      { type: 'PARTY_WALKOUT', partyId: 'p1', archetype: 'tilly', reason: 'angry', pos: p, penalty: -300, walkoutCount: 1 },
      { type: 'JINX_CAUGHT', partyId: 'p_jinx', pos: p, points: 150, tipCoins: 12 },
      { type: 'SPILL_SPAWNED', spillId: 'sp1', pos: p },
      { type: 'SPILL_CLEANED', spillId: 'sp1', pos: p, byHelper: false, points: 50 },
      { type: 'ROCKET_WARNING', rocketId: 'rw1', tableId: 'table_1', pos: p },
      { type: 'ROCKET_SHIELDED', rocketId: 'rw1', tableId: 'table_1', pos: p, byHelper: true, points: 50 },
      { type: 'ROCKET_HIT', rocketId: 'rw2', tableId: 'table_2', pos: p },
      { type: 'PAPARAZZI_SPAWNED', paparazziId: 'pap1', tableId: 'table_1', partyId: 'vip', pos: p },
      { type: 'PAPARAZZI_SHOOED', paparazziId: 'pap1', pos: p, points: 50 },
      { type: 'BOSS_ATTACK_SPAWNED', attackId: 'b1', kind: 'broken_heart', pos: p },
      { type: 'BOSS_ATTACK_CANCELLED', attackId: 'b1', kind: 'broken_heart', pos: p, points: 50 },
      { type: 'BOSS_ATTACK_HIT', attackId: 'b2', kind: 'station_bomb', targetId: 'coffee', pos: p },
      { type: 'TABLE_WRECKED', tableId: 'table_1', partyId: 'vip_van', pos: p, durationSec: 8 },
      { type: 'STAR_THRESHOLD_REACHED', star: 2, score: 1000 },
      { type: 'ACTION_REJECTED', reason: 'table_dirty', targetId: 'table_1', pos: p, message: 'Clean First!' },
      { type: 'LAST_CALL_STARTED' },
      { type: 'SHIFT_ENDED', won: true, starsEarned: 3, failReason: null },
    ];
    expect(all34Events).toHaveLength(34);

    renderer.pushEvents(all34Events);
    for (const tMs of [0, 16, 120, 450, 1500]) {
      const mock = createMockCanvasContext();
      renderer.render(mock.ctx, state, vp, DEFAULT_OVERLAY, tMs);
      assertCleanFrame(mock, 140);
    }

    // 1,200+ event burst stress test -> verify strictly capped pools!
    const burst: GameEvent[] = [];
    for (let i = 0; i < 36; i++) {
      burst.push(...all34Events);
    }
    expect(burst.length).toBeGreaterThanOrEqual(1200);
    renderer.pushEvents(burst);

    const counts = renderer.getEffectsPoolCounts();
    expect(counts.particles).toBeLessThanOrEqual(MAX_PARTICLES);
    expect(counts.popups).toBeLessThanOrEqual(MAX_POPUPS);
    expect(counts.flyingCoins).toBeLessThanOrEqual(MAX_FLYING_COINS);
    expect(counts.shockwaves).toBeLessThanOrEqual(MAX_SHOCKWAVES);
    expect(counts.banners).toBeLessThanOrEqual(MAX_BANNERS);

    const stressMock = createMockCanvasContext();
    renderer.render(stressMock.ctx, state, vp, DEFAULT_OVERLAY, 1550);
    assertCleanFrame(stressMock, 180);

    renderer.resetEffects();
    const afterReset = renderer.getEffectsPoolCounts();
    expect(afterReset.particles).toBe(0);
    expect(afterReset.popups).toBe(0);
    expect(afterReset.flyingCoins).toBe(0);
    expect(afterReset.shockwaves).toBe(0);
    expect(afterReset.banners).toBe(0);
  });

  it('is resilient to edge-case timestamps, degenerate viewports, booth color cross-fades & storefront backdrop', () => {
    const renderer = new CanvasRenderer();
    const state = createFixtureGameState('hustle_hash');

    // Degenerate viewport returns cleanly with zero draws and balanced save/restore
    const badMock = createMockCanvasContext();
    renderer.render(
      badMock.ctx,
      state,
      { cssWidth: 0, cssHeight: 720, dpr: 1, scale: 0, offsetX: 0, offsetY: 0 },
      DEFAULT_OVERLAY,
      100,
    );
    expect(badMock.drawCallCount).toBe(0);
    expect(badMock.saveDepth).toBe(0);

    // Smooth booth color cross-fade across 0 -> 125 -> 300ms + erratic timestamps
    state.tables[0].tableColors = ['red', 'red'];
    for (const ts of [100, 100, 50, 225, 400, 9999999, Number.NaN]) {
      if (ts === 225) {
        state.tables[0].tableColors = ['blue', 'green'];
      }
      const mock = createMockCanvasContext();
      renderer.render(mock.ctx, state, vp, DEFAULT_OVERLAY, ts);
      assertCleanFrame(mock, 120);
    }

    // Storefront backdrop (for M5 Title Screen)
    const storeMock = createMockCanvasContext();
    renderStorefrontBackdrop(storeMock.ctx, 1280, 720, 1500);
    assertCleanFrame(storeMock, 60);
    expect(storeMock.fillTexts).toContain('DIZZYS DINER');

    // Storefront backdrop zero-dimension guard
    const zeroMock = createMockCanvasContext();
    renderStorefrontBackdrop(zeroMock.ctx, 0, 720, 100);
    expect(zeroMock.drawCallCount).toBe(0);
    expect(zeroMock.saveDepth).toBe(0);
  });

  it('keeps Chef Bram strictly below the marquee sign (y >= 100) across all 5 ChefAnimStates including peak celebrate', () => {
    const chefStates: ChefAnimState[] = [
      'idle',
      'cooking',
      'plating',
      'slingshot',
      'celebrate',
    ];
    for (const animState of chefStates) {
      const state = createFixtureGameState('hustle_hash');
      state.kitchen.chefAnimState = animState;
      state.kitchen.slingshotActive = true;
      const mock = createMockCanvasContext();
      // Peak celebrate bounce happens at sin(timeSec * 10) = 1 -> timeSec = Math.PI / 20
      drawChef(mock.ctx, state.kitchen, state.venueId, Math.PI / 20);
      assertCleanFrame(mock, 15);
      // Clip rect starts strictly at y >= 101 (marquee sign occupies y: 68..98)
      expect(mock.clipRects.length).toBeGreaterThan(0);
      expect(mock.clipRects[0].y).toBeGreaterThanOrEqual(101);
      // Every arc top emitted by Chef Bram stays strictly below marquee sign (y >= 100)
      for (const topY of mock.arcWorldYs) {
        expect(topY).toBeGreaterThanOrEqual(100);
      }
    }
  });

  it('positions waiting-line hearts & bubbles strictly clear of customer faces and Podium, and draws half-heart for living <0.25 hearts', () => {
    const state = createFixtureGameState('hustle_hash');
    const mopsy = createPartyFixture({
      id: 'wait_mopsy',
      archetype: 'mopsy',
      size: 1,
      hearts: 0.1, // living flaming-eyes customer in (0, 0.25) range!
      maxHearts: 3,
      blueHearts: true,
      state: 'WAITING_BLUE_HEARTS',
      queueSlot: 0,
      pos: { x: 95, y: 260 },
      stateTimer: 2,
    });
    const fizz = createPartyFixture({
      id: 'wait_fizz',
      archetype: 'fizz',
      size: 1,
      hearts: 0.12,
      maxHearts: 3,
      blueHearts: false,
      moodTier: 'flaming',
      hasFlamingEyes: true,
      state: 'WAITING_IN_LINE',
      queueSlot: 1,
      pos: { x: 95, y: 342 },
      stateTimer: 2,
    });
    state.parties.push(mopsy, fizz);

    // 1. Standing party centered around party.pos.y (260): highest arc stays below heart pill bottom (260 - 35.5 = 224.5)
    const partyMock = createMockCanvasContext();
    drawStandingParty(partyMock.ctx, fizz, 1.0, { showColorBadges: false });
    assertCleanFrame(partyMock, 10);
    const minCustomerTopY = Math.min(...partyMock.arcWorldYs);
    expect(minCustomerTopY).toBeGreaterThanOrEqual(342 - 35); // strictly below heart pill bottom (342 - 35.5)

    // 2. Living 0.12 heart customer STILL draws half-heart clip & fill (#FF4D6D), unlike 0-heart walkout
    const aliveHeartMock = createMockCanvasContext();
    drawHeartMeters(aliveHeartMock.ctx, state, 1.0);
    assertCleanFrame(aliveHeartMock, 5);
    expect(aliveHeartMock.fillHistory).toContain('#FF4D6D');
    expect(aliveHeartMock.fillHistory).toContain('#4A90E2');
    expect(aliveHeartMock.clipRects.length).toBeGreaterThanOrEqual(2);
    // Heart clip rects sit strictly above customer head & below previous slot feet
    expect(aliveHeartMock.clipRects[0].y).toBeLessThan(260 - 34);
    expect(aliveHeartMock.clipRects[1].y).toBeLessThan(342 - 34);
    expect(aliveHeartMock.clipRects[1].y).toBeGreaterThan(260 + 20);

    // 0-heart customer draws NO filled pink/blue hearts
    mopsy.hearts = 0;
    fizz.hearts = 0;
    const deadHeartMock = createMockCanvasContext();
    drawHeartMeters(deadHeartMock.ctx, state, 1.0);
    expect(deadHeartMock.fillHistory).not.toContain('#FF4D6D');
    expect(deadHeartMock.fillHistory).not.toContain('#4A90E2');

    // 3. Waiting-line speech bubbles sit beside torso/shoulder (y near py - 10, right edge < 185 Podium, strictly below heart pill!)
    const bubbleMock = createMockCanvasContext();
    drawSpeechBubbles(bubbleMock.ctx, state, 1.0);
    assertCleanFrame(bubbleMock, 6);
    const menuText = bubbleMock.textPositions.find((t) => t.text === 'MENU');
    expect(menuText).toBeDefined();
    expect(menuText!.y).toBeGreaterThan(260 - 30); // well below heart pill (260 - 35.5)
    expect(menuText!.x).toBeGreaterThan(124); // clear of customer head
    expect(menuText!.x).toBeLessThan(175); // clear of Podium (x >= 185)
  });

  it('preserves opts.fill in drawCelShape and renders arms on empty-handed & 1-handed Dizzy', () => {
    const celMock = createMockCanvasContext();
    drawCelShape(
      celMock.ctx,
      (c) => {
        c.beginPath();
        c.arc(50, 50, 20, 0, Math.PI * 2);
      },
      {
        fill: '#1FA2A8',
        highlight: '#4BCAD0',
        shadow: '#14757A',
      },
    );
    assertCleanFrame(celMock, 3);
    // Shadow -> Highlight -> Primary Fill (final fill must be opts.fill so ~80-85% body preserves fill!)
    expect(celMock.fillHistory).toEqual(['#14757A', '#4BCAD0', '#1FA2A8']);

    // Empty-handed Dizzy across idle/walk/skate_dash/vault/serve draws peach arms (#FAD0B4) & sleeve caps
    const state = createFixtureGameState('hustle_hash');
    state.waitress.hands = [];
    for (const animState of ['idle', 'walk', 'skate_dash', 'vault', 'serve'] as WaitressAnimState[]) {
      state.waitress.animState = animState;
      state.waitress.isVaulting = animState === 'vault';
      const waitressMock = createMockCanvasContext();
      drawWaitress(waitressMock.ctx, state.waitress, 0.4);
      assertCleanFrame(waitressMock, 20);
      expect(waitressMock.strokeHistory.filter((s) => s === '#FAD0B4').length).toBeGreaterThanOrEqual(2);
    }
  });

  it('survives hostile filter & composite getters/setters, unwinds saveDepth & state on mid-frame/composite throws, uses neutral vignette stops, and never mutates GameState', () => {
    const renderer = new CanvasRenderer();
    const state = createFixtureGameState('moonbase_malt');
    state.hazards.powerOutageActive = true;
    const beforeSnapshot = JSON.stringify(state);
    const backing = getBackingStoreSize(vp);

    // 1. Throwing filter getter/setter (powerOutageActive true AND false) must NOT throw
    for (const outage of [false, true]) {
      state.hazards.powerOutageActive = outage;
      const getThrowMock = createMockCanvasContext({ throwOnFilterGet: true });
      expect(() =>
        renderer.render(getThrowMock.ctx, state, vp, DEFAULT_OVERLAY, 200),
      ).not.toThrow();
      assertCleanFrame(getThrowMock, 120);
    }

    state.hazards.powerOutageActive = true;
    const setThrowMock = createMockCanvasContext({ throwOnFilterSet: true });
    expect(() =>
      renderer.render(setThrowMock.ctx, state, vp, DEFAULT_OVERLAY, 240),
    ).not.toThrow();
    assertCleanFrame(setThrowMock, 120);

    // 2. Hostile globalCompositeOperation getter/setter must NOT throw and never paint solid #808080
    for (const outage of [false, true]) {
      state.hazards.powerOutageActive = outage;
      const compGetThrowMock = createMockCanvasContext({ throwOnCompositeGet: true });
      expect(() =>
        renderer.render(compGetThrowMock.ctx, state, vp, DEFAULT_OVERLAY, 250),
      ).not.toThrow();
      assertCleanFrame(compGetThrowMock, 120);
      expect(
        compGetThrowMock.compositeFillRects.filter(
          (r) => r.fillStyle === '#808080' && r.w === backing.width && r.h === backing.height,
        ),
      ).toEqual([]);
    }

    state.hazards.powerOutageActive = true;
    const compSetThrowMock = createMockCanvasContext({ throwOnCompositeSet: true });
    expect(() =>
      renderer.render(compSetThrowMock.ctx, state, vp, DEFAULT_OVERLAY, 260),
    ).not.toThrow();
    assertCleanFrame(compSetThrowMock, 120);
    expect(
      compSetThrowMock.compositeFillRects.filter(
        (r) => r.fillStyle === '#808080' && r.w === backing.width && r.h === backing.height,
      ),
    ).toEqual([]);

    // 3. Mid-frame draw failure during powerOutageActive MUST unwind saveDepth === 0
    // AND preserve pre-existing ctx.filter AND ctx.globalCompositeOperation!
    const midThrowMock = createMockCanvasContext({
      initialFilter: 'contrast(1.15)',
      initialCompositeOp: 'lighter',
      throwOnDrawCall: 45,
    });
    expect(() =>
      renderer.render(midThrowMock.ctx, state, vp, DEFAULT_OVERLAY, 280),
    ).toThrow(/Simulated mid-frame Canvas2D failure/);
    expect(midThrowMock.saveDepth).toBe(0);
    expect(midThrowMock.getFilter()).toBe('contrast(1.15)');
    expect(midThrowMock.getCompositeOp()).toBe('lighter');

    // 4. Failure inside the desaturation composite pass itself MUST unwind saveDepth === 0
    // AND restore caller's pre-existing globalCompositeOperation!
    const compFillThrowMock = createMockCanvasContext({
      initialCompositeOp: 'multiply',
      throwOnCompositeFill: true,
    });
    expect(() =>
      renderer.render(compFillThrowMock.ctx, state, vp, DEFAULT_OVERLAY, 296),
    ).toThrow(/Simulated composite pass failure/);
    expect(compFillThrowMock.saveDepth).toBe(0);
    expect(compFillThrowMock.getCompositeOp()).toBe('multiply');

    // 5. Direct drawPowerOutageVignette stop chroma check: every RGBA stop must be strictly neutral (r === g === b)
    const vignetteMock = createMockCanvasContext();
    drawPowerOutageVignette(vignetteMock.ctx, { x: 640, y: 360 });
    expect(vignetteMock.invalidNumbers).toEqual([]);
    expect(vignetteMock.violations).toEqual([]);
    expect(vignetteMock.saveDepth).toBe(0);
    expect(vignetteMock.drawCallCount).toBe(1);
    expect(vignetteMock.gradientColorStops.length).toBeGreaterThanOrEqual(3);
    for (const stop of vignetteMock.gradientColorStops) {
      const m = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*[\d.]+\s*\)$/.exec(stop);
      expect(m, `Expected neutral rgba() stop, got "${stop}"`).not.toBeNull();
      const [, r, g, b] = m!;
      expect(Number(r)).toBe(Number(g));
      expect(Number(g)).toBe(Number(b));
    }

    // 6. Zero GameState mutation across all renders
    expect(JSON.stringify(state)).toBe(beforeSnapshot);
  });

  it('produces zero globalAlpha violations on negative timeMs and survives empty seatOffsets, NaN dishCount & non-finite entity coords', () => {
    const renderer = new CanvasRenderer();
    const state = createFixtureGameState('moonbase_malt');

    // Populate all animated phase sites (stinking spill, active jukebox, flaming customer, escaping Jinx, mop Dizzy)
    state.waitress.animState = 'mop_spill';
    state.waitress.hands = [{ kind: 'DIRTY_DISHES', tableId: 'table_1', dishCount: Number.NaN }];
    state.stations.jukebox.playingTimer = 4;
    state.hazards.spills.push({
      id: 'stink_1',
      pos: { x: 540, y: 460 },
      radius: 28,
      ageSec: 9,
      isStinking: true,
      nearTableId: null,
      claimedByHelper: false,
    });
    state.parties.push(
      createPartyFixture({
        id: 'flaming_p',
        archetype: 'otto',
        state: 'WAITING_IN_LINE',
        hearts: 0.2,
        moodTier: 'flaming',
        hasFlamingEyes: true,
        pos: { x: Number.NaN, y: Number.POSITIVE_INFINITY },
      }),
      createPartyFixture({
        id: 'jinx_p',
        archetype: 'jinx',
        state: 'JINX_ESCAPING',
        pos: { x: 300, y: 480 },
      }),
      createPartyFixture({
        id: 'seated_empty_offsets',
        archetype: 'poppy',
        state: 'EATING',
        assignedTableId: 'table_1',
        snackRequested: true,
        snackRequestedDishId: 'rd_moon_donut',
        snackServed: false,
      }),
    );
    state.tables[0].occupiedByPartyId = 'seated_empty_offsets';
    state.tables[0].seatOffsets = []; // degenerate empty seatOffsets!
    state.tables[1].pos = { x: Number.NaN, y: Number.NEGATIVE_INFINITY };

    for (const negTime of [-500, -1234.5]) {
      const mock = createMockCanvasContext();
      renderer.render(
        mock.ctx,
        state,
        vp,
        {
          selectedPartyId: 'flaming_p',
          hoveredTarget: null,
          dragPreview: {
            partyId: 'flaming_p',
            pointerWorldPos: { x: 640, y: 360 },
            hoveredTableId: 'table_2',
            canSeatAtHovered: false,
            matchedSeatsAtHovered: 0,
            rejectReason: 'table_dirty',
          },
          colorblindPatterns: true,
        },
        negTime,
      );
      assertCleanFrame(mock, 120);

      // Direct renderStorefrontBackdrop with negative timeMs must also have zero globalAlpha violations
      const storeMock = createMockCanvasContext();
      renderStorefrontBackdrop(storeMock.ctx, 1280, 720, negTime);
      assertCleanFrame(storeMock, 60);
    }
  });
});
