import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VENUE_DECOR,
  DEFAULT_VENUE_UPGRADES,
  HUD_SAFE_TOP_Y,
  MIN_HITBOX_SIZE,
  VENUE_LAYOUTS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../../src/data';
import {
  clientToWorld,
  computeViewport,
  getInteractiveBounds,
  getQueueBadgeWorldPos,
  getStaticAvoidCenters,
  getWorldInteractiveEntries,
  hitTestWorld,
  resolveQueueBadgePositions,
} from '../../src/renderer';
import type {
  CanvasRectLike,
  CustomerParty,
  GameState,
  InteractiveBoundKind,
  VenueId,
} from '../../src/types';

function createPartyFixture(overrides: Partial<CustomerParty> = {}): CustomerParty {
  return {
    id: 'party_1',
    archetype: 'poppy',
    isVip: false,
    size: 2,
    seatColors: ['red', 'red'],
    hearts: 3,
    maxHearts: 3,
    blueHearts: false,
    moodTier: 'happy',
    state: 'WAITING_IN_LINE',
    stateTimer: 1,
    stateDuration: 0,
    assignedTableId: null,
    queueSlot: 0,
    pos: { x: 95, y: 260 },
    targetPos: { x: 95, y: 260 },
    facing: 'right',
    coursesRemaining: 1,
    orderedDishId: null,
    snackRequested: false,
    snackRequestedDishId: null,
    snackServed: false,
    chatTimer: 0,
    isFlashing: false,
    hasFlamingEyes: false,
    escapeProgress: 0,
    eatProgress: 0,
    readProgress: 0,
    tableSizePenaltyActive: false,
    jukeboxAnnoyedTimer: 0,
    sootheSparkleTimer: 0,
    transformedFrom: null,
    colorMatchedOnSeat: false,
    spawnedAtSec: 0,
    ...overrides,
  };
}

function createFixtureState(venueId: VenueId = 'moonbase_malt'): GameState {
  const layout = VENUE_LAYOUTS[venueId];
  const st = layout.stations;
  const snackUnlocked = venueId !== 'hustle_hash';

  return {
    levelId: `${venueId}_1`,
    venueId,
    mode: 'career',
    status: 'active',
    seed: 12345,
    rngState: 12345,
    nextEntitySeq: 1,
    elapsedSec: 12,
    shiftDurationSec: 120,
    speedMultiplier: 1,
    score: 0,
    breakdown: {
      orderPoints: 0,
      deliveryPoints: 0,
      snackAndDrinkPoints: 0,
      checkAndTipPoints: 0,
      busPoints: 0,
      colorBonusPoints: 0,
      actionChainBonusPoints: 0,
      hazardBonusPoints: 0,
      walkoutPenalties: 0,
      totalScore: 0,
    },
    starThresholds: [500, 1000, 1500],
    starsEarned: 0,
    walkouts: 0,
    maxWalkouts: 5,
    partiesServed: 0,
    totalPlannedParties: 10,
    partiesSpawned: 1,
    nextWaveIndex: 1,
    endlessWave: 0,
    endlessNextSpawnSec: 0,
    nextSpillAtSec: 30,
    nextRocketAtSec: 40,
    objective: {
      type: 'serve_parties',
      label: 'Serve 5 Parties',
      target: 5,
      current: 0,
      completed: false,
      failed: false,
    },
    selectedPartyId: null,
    waitress: {
      pos: { ...st.waitressStartPos },
      vel: { x: 0, y: 0 },
      facing: 'down',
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
      animTimer: 0,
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
        brewTimer: 0,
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
        restockTimer: 0,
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
        snackDishId: snackUnlocked ? 'rd_starlight_parfait' : null,
        readySnacks: snackUnlocked ? 1 : 0,
        maxSnacks: 1,
        restockTimer: 0,
        restockDuration: 8,
        disabledCooldowns: 0,
        disabledTimer: 0,
      },
      dishBin: {
        pos: { ...st.dishBinPos },
        servicePos: { ...st.dishBinServicePos },
        tier: 0,
        stackedCount: 0,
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

describe('hitTest.ts — All 15 InteractiveBoundKinds, Priorities & SSOT Symmetry', () => {
  it('covers all 15 distinct InteractiveBoundKind targets with exact center hit-test symmetry', () => {
    const state = createFixtureState('moonbase_malt');
    state.parties.push(
      createPartyFixture({
        id: 'waiting_1',
        state: 'WAITING_IN_LINE',
        queueSlot: 0,
        pos: { x: 95, y: 260 },
      }),
      createPartyFixture({
        id: 'jinx_run_1',
        archetype: 'jinx',
        state: 'JINX_ESCAPING',
        queueSlot: null,
        pos: { x: 300, y: 520 },
        escapeProgress: 0.4,
      }),
    );
    state.waitress.queue.push({
      id: 'q1',
      actionType: 'TAKE_ORDER',
      targetId: 'table_1',
      targetPos: { ...state.tables[0].servicePos },
    });
    state.hazards.spills.push({
      id: 'spill_1',
      pos: { x: 540, y: 460 },
      radius: 28,
      ageSec: 2,
      isStinking: false,
      nearTableId: null,
      claimedByHelper: false,
    });
    state.hazards.rocketWarnings.push({
      id: 'rocket_1',
      tableId: 'table_2',
      pos: { x: 780, y: 460 },
      timeRemaining: 3.1,
      totalDuration: 4.5,
      shieldedBy: 'none',
    });
    state.hazards.paparazzi.push({
      id: 'pap_1',
      targetTableId: 'table_3',
      targetPartyId: 'vip_1',
      pos: { x: 1020, y: 360 },
      tapsRemaining: 2,
      flashTimer: 0.5,
    });
    state.hazards.bossAttacks.push({
      id: 'boss_1',
      kind: 'station_bomb',
      sourcePartyId: 'vip_van',
      pos: { x: 660, y: 280 },
      startPos: { x: 920, y: 568 },
      targetPos: { x: 920, y: 172 },
      targetId: 'coffee',
      progress: 0.5,
      duration: 4.5,
    });

    const vp = computeViewport(1280, 720, 1);
    const canvasRect: CanvasRectLike = { left: 0, top: 0, width: 1280, height: 720 };
    const bounds = getInteractiveBounds(state, canvasRect, vp);

    const expectedKinds: InteractiveBoundKind[] = [
      'boss_attack',
      'paparazzi',
      'jinx_escaping',
      'rocket_warning',
      'queue_badge',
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
    const seenKinds = new Set(bounds.map((b) => b.kind));
    for (const kind of expectedKinds) {
      expect(seenKinds.has(kind)).toBe(true);
    }

    // Verify every single bound center resolves via hitTestWorld to the exact same kind & id
    for (const b of bounds) {
      const worldPt = clientToWorld(b.cx, b.cy, canvasRect, vp);
      const hit = hitTestWorld(state, worldPt.x, worldPt.y);
      expect(hit).not.toBeNull();
      expect(hit?.kind).toBe(b.kind);
      expect(hit?.id).toBe(b.id);
    }
  });

  it('enforces >= 56x56 virtual hitboxes and HUD safe zone y >= 68 across all 3 venues and extreme hazard coordinates', () => {
    const venues: VenueId[] = ['hustle_hash', 'lagoon_luau', 'moonbase_malt'];
    for (const venueId of venues) {
      const state = createFixtureState(venueId);
      state.hazards.bossAttacks.push({
        id: 'extreme_boss',
        kind: 'broken_heart',
        sourcePartyId: 'v1',
        pos: { x: 5, y: 10 },
        startPos: { x: 5, y: 10 },
        targetPos: { x: 500, y: 500 },
        targetId: 'p1',
        progress: 0.2,
        duration: 4,
      });
      state.hazards.spills.push({
        id: 'extreme_spill',
        pos: { x: 1275, y: 715 },
        radius: 10,
        ageSec: 1,
        isStinking: false,
        nearTableId: null,
        claimedByHelper: false,
      });

      const entries = getWorldInteractiveEntries(state);
      for (const entry of entries) {
        expect(entry.rect.width).toBeGreaterThanOrEqual(MIN_HITBOX_SIZE);
        expect(entry.rect.height).toBeGreaterThanOrEqual(MIN_HITBOX_SIZE);
        expect(entry.rect.x).toBeGreaterThanOrEqual(0);
        expect(entry.rect.x + entry.rect.width).toBeLessThanOrEqual(WORLD_WIDTH);
        expect(entry.rect.y).toBeGreaterThanOrEqual(HUD_SAFE_TOP_Y);
        expect(entry.rect.y + entry.rect.height).toBeLessThanOrEqual(WORLD_HEIGHT);
      }
    }
  });

  it('enforces exact overlap priority order and same-kind tie-breakers', () => {
    const state = createFixtureState('hustle_hash');
    const pt = { ...state.tables[0].pos }; // (485, 360)

    state.hazards.bossAttacks.push({
      id: 'boss_top',
      kind: 'broken_heart',
      sourcePartyId: 'v',
      pos: { ...pt },
      startPos: { ...pt },
      targetPos: { ...pt },
      targetId: 'p',
      progress: 0.7,
      duration: 4,
    });
    state.hazards.paparazzi.push({
      id: 'pap_top',
      targetTableId: 'table_1',
      targetPartyId: 'p',
      pos: { ...pt },
      tapsRemaining: 2,
      flashTimer: 0,
    });
    state.parties.push(
      createPartyFixture({
        id: 'jinx_top',
        archetype: 'jinx',
        state: 'JINX_ESCAPING',
        pos: { ...pt },
        escapeProgress: 0.6,
      }),
    );
    state.hazards.rocketWarnings.push({
      id: 'rocket_top',
      tableId: 'table_1',
      pos: { ...pt },
      timeRemaining: 2,
      totalDuration: 4.5,
      shieldedBy: 'none',
    });
    state.waitress.queue.push({
      id: 'q_top',
      actionType: 'CLEAN_SPILL',
      targetId: 'spill_top',
      targetPos: { ...pt },
    });
    state.hazards.spills.push({
      id: 'spill_top',
      pos: { ...pt },
      radius: 28,
      ageSec: 8,
      isStinking: true,
      nearTableId: 'table_1',
      claimedByHelper: false,
    });

    // Progressively strip top layer and assert exact priority order:
    expect(hitTestWorld(state, pt.x, pt.y)?.kind).toBe('boss_attack');

    state.hazards.bossAttacks = [];
    expect(hitTestWorld(state, pt.x, pt.y)?.kind).toBe('paparazzi');

    state.hazards.paparazzi = [];
    expect(hitTestWorld(state, pt.x, pt.y)?.kind).toBe('jinx_escaping');

    state.parties = [];
    expect(hitTestWorld(state, pt.x, pt.y)?.kind).toBe('rocket_warning');

    state.hazards.rocketWarnings = [];
    expect(hitTestWorld(state, pt.x, pt.y)?.kind).toBe('queue_badge');

    state.waitress.queue = [];
    expect(hitTestWorld(state, pt.x, pt.y)?.kind).toBe('spill');

    state.hazards.spills = [];
    expect(hitTestWorld(state, pt.x, pt.y)?.kind).toBe('table');

    // Same-kind tie-breakers:
    state.hazards.bossAttacks.push(
      {
        id: 'boss_slow',
        kind: 'broken_heart',
        sourcePartyId: 'v',
        pos: { x: 640, y: 400 },
        startPos: { x: 640, y: 400 },
        targetPos: { x: 640, y: 400 },
        targetId: 'p',
        progress: 0.2,
        duration: 4,
      },
      {
        id: 'boss_urgent',
        kind: 'station_bomb',
        sourcePartyId: 'v',
        pos: { x: 640, y: 400 },
        startPos: { x: 640, y: 400 },
        targetPos: { x: 640, y: 400 },
        targetId: 'coffee',
        progress: 0.9,
        duration: 4,
      },
    );
    expect(hitTestWorld(state, 640, 400)?.id).toBe('boss_urgent');
    state.hazards.bossAttacks = [];

    state.hazards.rocketWarnings.push(
      {
        id: 'rw_late',
        tableId: 'table_1',
        pos: { x: 640, y: 400 },
        timeRemaining: 4.0,
        totalDuration: 4.5,
        shieldedBy: 'none',
      },
      {
        id: 'rw_soon',
        tableId: 'table_1',
        pos: { x: 640, y: 400 },
        timeRemaining: 0.8,
        totalDuration: 4.5,
        shieldedBy: 'none',
      },
    );
    expect(hitTestWorld(state, 640, 400)?.id).toBe('rw_soon');
    state.hazards.rocketWarnings = [];

    state.hazards.spills.push(
      {
        id: 'spill_fresh',
        pos: { x: 640, y: 400 },
        radius: 28,
        ageSec: 1,
        isStinking: false,
        nearTableId: null,
        claimedByHelper: false,
      },
      {
        id: 'spill_stink',
        pos: { x: 640, y: 400 },
        radius: 28,
        ageSec: 9,
        isStinking: true,
        nearTableId: null,
        claimedByHelper: false,
      },
    );
    expect(hitTestWorld(state, 640, 400)?.id).toBe('spill_stink');
    state.hazards.spills = [];

    // Two overlapping queue badges: highest index wins on overlap midpoint, while both fanned centers stay individually clickable!
    state.waitress.queue.push(
      { id: 'q0', actionType: 'TAKE_ORDER', targetId: 'table_1', targetPos: { x: 600, y: 460 } },
      { id: 'q1', actionType: 'DELIVER_FOOD', targetId: 'table_1', targetPos: { x: 600, y: 460 } },
    );
    const pos0 = getQueueBadgeWorldPos(state.waitress.queue, 0);
    const pos1 = getQueueBadgeWorldPos(state.waitress.queue, 1);
    expect(hitTestWorld(state, pos0.x, pos0.y)?.slotIndex).toBe(0);
    expect(hitTestWorld(state, pos1.x, pos1.y)?.slotIndex).toBe(1);
    expect(hitTestWorld(state, (pos0.x + pos1.x) / 2, pos0.y)?.slotIndex).toBe(1);
  });

  it('respects conditional visibility, passSlot caps, shielded rockets, waiting party predicates & queue badge non-occlusion', () => {
    const gs = createFixtureState('hustle_hash');
    const gsKinds = new Set(getWorldInteractiveEntries(gs).map((e) => e.kind));
    expect(gsKinds.has('snack_station')).toBe(false);
    expect(gsKinds.has('jukebox')).toBe(true);
    expect(gsKinds.has('podium')).toBe(true);

    // Disable jukebox
    gs.stations.jukebox.unlocked = false;
    expect(
      getWorldInteractiveEntries(gs).some((e) => e.kind === 'jukebox'),
    ).toBe(false);

    // Pass slot count tracks kitchen.maxPassSlots (4, 5, 6)
    gs.kitchen.maxPassSlots = 4;
    expect(
      getWorldInteractiveEntries(gs).filter((e) => e.kind === 'pass_slot'),
    ).toHaveLength(4);
    gs.kitchen.maxPassSlots = 6;
    expect(
      getWorldInteractiveEntries(gs).filter((e) => e.kind === 'pass_slot'),
    ).toHaveLength(6);

    // Shielded rocket warnings are omitted so they never block table taps
    gs.hazards.rocketWarnings.push({
      id: 'rw_shielded',
      tableId: 'table_1',
      pos: { ...gs.tables[0].pos },
      timeRemaining: 1.5,
      totalDuration: 4.5,
      shieldedBy: 'waitress',
    });
    expect(
      hitTestWorld(gs, gs.tables[0].pos.x, gs.tables[0].pos.y)?.kind,
    ).toBe('table');

    // Waiting party predicate strictly includes WAITING_IN_LINE and WAITING_BLUE_HEARTS only
    gs.parties.push(
      createPartyFixture({ id: 'p_wait', state: 'WAITING_IN_LINE', queueSlot: 0, pos: { x: 95, y: 260 } }),
      createPartyFixture({ id: 'p_blue', state: 'WAITING_BLUE_HEARTS', blueHearts: true, queueSlot: 1, pos: { x: 95, y: 342 } }),
      createPartyFixture({ id: 'p_arriving', state: 'ARRIVING', queueSlot: null, pos: { x: 95, y: 506 } }),
      createPartyFixture({ id: 'p_eating', state: 'EATING', assignedTableId: 'table_1', queueSlot: null, pos: { x: 485, y: 360 } }),
      createPartyFixture({ id: 'p_walkout', state: 'WALKOUT_ANGRY', queueSlot: null, pos: { x: 95, y: 588 } }),
    );
    const waitingIds = getWorldInteractiveEntries(gs)
      .filter((e) => e.kind === 'waiting_party')
      .map((e) => e.id);
    expect(waitingIds).toEqual(['p_wait', 'p_blue']);

    // Queue badge placed at table_1.servicePos does NOT occlude table_1 center
    gs.waitress.queue.push({
      id: 'q_t1',
      actionType: 'TAKE_ORDER',
      targetId: 'table_1',
      targetPos: { ...gs.tables[0].servicePos },
    });
    expect(
      hitTestWorld(gs, gs.tables[0].pos.x, gs.tables[0].pos.y)?.kind,
    ).toBe('table');
    const bPos = getQueueBadgeWorldPos(gs.waitress.queue, 0);
    expect(hitTestWorld(gs, bPos.x, bPos.y)?.kind).toBe('queue_badge');
  });

  it('maintains SSOT symmetry across desktop, mobile landscape, mobile portrait, ultrawide & offset canvasRect and rejects letterbox/NaN points', () => {
    const state = createFixtureState('lagoon_luau');
    const viewports: Array<{ vp: ReturnType<typeof computeViewport>; rect: CanvasRectLike }> = [
      { vp: computeViewport(1280, 720, 1), rect: { left: 0, top: 0, width: 1280, height: 720 } },
      { vp: computeViewport(844, 390, 3), rect: { left: 16, top: 8, width: 844, height: 390 } },
      { vp: computeViewport(390, 844, 3), rect: { left: 0, top: 40, width: 390, height: 844 } },
      { vp: computeViewport(2560, 1080, 2), rect: { left: 50, top: 20, width: 2560, height: 1080 } },
    ];

    for (const { vp, rect } of viewports) {
      const bounds = getInteractiveBounds(state, rect, vp);
      expect(bounds.length).toBeGreaterThan(0);
      for (const b of bounds) {
        const w = clientToWorld(b.cx, b.cy, rect, vp);
        const hit = hitTestWorld(state, w.x, w.y);
        expect(hit?.kind).toBe(b.kind);
        expect(hit?.id).toBe(b.id);
      }
    }

    // Out-of-bounds letterbox & non-finite coordinates cleanly return null
    expect(hitTestWorld(state, -5, 360)).toBeNull();
    expect(hitTestWorld(state, WORLD_WIDTH + 5, 360)).toBeNull();
    expect(hitTestWorld(state, 640, -1)).toBeNull();
    expect(hitTestWorld(state, 640, WORLD_HEIGHT + 1)).toBeNull();
    expect(hitTestWorld(state, Number.NaN, 360)).toBeNull();
    expect(hitTestWorld(state, 640, Number.POSITIVE_INFINITY)).toBeNull();
  });

  it('prevents badge-behind-badge and static station/table center occlusion across ALL 8-action duplicate, mixed, near-duplicate, and edge queues', () => {
    const assertQueueClean = (state: GameState, label: string): void => {
      const avoid = getStaticAvoidCenters(state);
      const badgePositions = resolveQueueBadgePositions(state.waitress.queue, avoid);
      expect(badgePositions, label).toHaveLength(state.waitress.queue.length);

      // Every badge center must resolve strictly to its exact queue_badge_i
      for (let i = 0; i < state.waitress.queue.length; i++) {
        const bp = badgePositions[i];
        expect(bp.x, `${label} badge ${i} x min`).toBeGreaterThanOrEqual(MIN_HITBOX_SIZE / 2);
        expect(bp.x, `${label} badge ${i} x max`).toBeLessThanOrEqual(WORLD_WIDTH - MIN_HITBOX_SIZE / 2);
        expect(bp.y, `${label} badge ${i} y min`).toBeGreaterThanOrEqual(HUD_SAFE_TOP_Y + MIN_HITBOX_SIZE / 2);
        expect(bp.y, `${label} badge ${i} y max`).toBeLessThanOrEqual(WORLD_HEIGHT - MIN_HITBOX_SIZE / 2);

        const single = getQueueBadgeWorldPos(state.waitress.queue, i, avoid);
        expect(single).toEqual(bp);

        const hit = hitTestWorld(state, bp.x, bp.y);
        expect(hit?.kind, `${label} badge ${i} kind`).toBe('queue_badge');
        expect(hit?.id, `${label} badge ${i} id`).toBe(`queue_badge_${i}`);
        expect(hit?.slotIndex, `${label} badge ${i} slotIndex`).toBe(i);
      }

      // Every static station, pass slot, waiting party & table center must remain 100% unoccluded
      const staticKinds = new Set<InteractiveBoundKind>([
        'pass_slot',
        'order_wheel',
        'coffee_station',
        'podium',
        'jukebox',
        'snack_station',
        'dish_bin',
        'waiting_party',
        'table',
      ]);
      const entries = getWorldInteractiveEntries(state).filter((e) =>
        staticKinds.has(e.kind),
      );
      for (const entry of entries) {
        const hit = hitTestWorld(state, entry.worldPos.x, entry.worldPos.y);
        expect(hit?.kind, `${label} static ${entry.id} kind`).toBe(entry.kind);
        expect(hit?.id, `${label} static ${entry.id} id`).toBe(entry.id);
      }
    };

    // 1. 8 queued actions on queue_slot_1 (157, 342) — must NEVER occlude podium or waiting parties!
    {
      const state = createFixtureState('hustle_hash');
      const slots = VENUE_LAYOUTS.hustle_hash.stations.queueSlots;
      slots.forEach((pos, idx) => {
        state.parties.push(
          createPartyFixture({
            id: `wait_${idx}`,
            state: 'WAITING_IN_LINE',
            queueSlot: idx,
            pos: { ...pos },
          }),
        );
      });
      state.waitress.queue = Array.from({ length: 8 }, (_, idx) => ({
        id: `q_slot1_${idx}`,
        actionType: 'DELIVER_MENU',
        targetId: 'wait_1',
        targetPos: { x: 157, y: 342 },
      }));
      assertQueueClean(state, 'queue_slot_1 x8');
    }

    // 2. 8 queued DROP_DISH_BIN actions across all 3 venues — must NEVER occlude dish_bin!
    for (const venueId of ['hustle_hash', 'lagoon_luau', 'moonbase_malt'] as VenueId[]) {
      const state = createFixtureState(venueId);
      state.waitress.queue = Array.from({ length: 8 }, (_, idx) => ({
        id: `q_bin_${idx}`,
        actionType: 'DROP_DISH_BIN',
        targetId: 'dish_bin',
        targetPos: { ...state.stations.dishBin.servicePos },
      }));
      assertQueueClean(state, `${venueId} dish_bin x8`);
    }

    // 3. 8 queued actions on Moonbase Malt Shop table_3 — must NEVER occlude dish_bin or tables!
    {
      const state = createFixtureState('moonbase_malt');
      const t3 = state.tables.find((t) => t.id === 'table_3')!;
      state.waitress.queue = Array.from({ length: 8 }, (_, idx) => ({
        id: `q_r3_${idx}`,
        actionType: 'TAKE_ORDER',
        targetId: t3.id,
        targetPos: { ...t3.servicePos },
      }));
      assertQueueClean(state, 'rocket table_3 x8');
    }

    // 4. Realistic mixed queues along top pass corridor
    const mixedScenarios: Array<{ name: string; points: Array<{ x: number; y: number }> }> = [
      {
        name: 'order_wheel x4 + pass_slot_0',
        points: [
          { x: 340, y: 232 },
          { x: 340, y: 232 },
          { x: 340, y: 232 },
          { x: 340, y: 232 },
          { x: 430, y: 232 },
        ],
      },
      {
        name: 'jukebox x3 + order_wheel',
        points: [
          { x: 252, y: 232 },
          { x: 252, y: 232 },
          { x: 252, y: 232 },
          { x: 340, y: 232 },
        ],
      },
      {
        name: 'pass_slot_0 x3 + pass_slot_1',
        points: [
          { x: 430, y: 232 },
          { x: 430, y: 232 },
          { x: 430, y: 232 },
          { x: 514, y: 232 },
        ],
      },
      {
        name: 'near-duplicate 25px apart',
        points: [
          { x: 600, y: 460 },
          { x: 625, y: 460 },
        ],
      },
      {
        name: 'left-edge x=20 x4',
        points: [
          { x: 20, y: 400 },
          { x: 20, y: 400 },
          { x: 20, y: 400 },
          { x: 20, y: 400 },
        ],
      },
      {
        name: 'right-edge x=1260 x4',
        points: [
          { x: 1260, y: 400 },
          { x: 1260, y: 400 },
          { x: 1260, y: 400 },
          { x: 1260, y: 400 },
        ],
      },
      {
        name: 'off-world x=-100 x4',
        points: [
          { x: -100, y: 400 },
          { x: -100, y: 400 },
          { x: -100, y: 400 },
          { x: -100, y: 400 },
        ],
      },
    ];
    for (const sc of mixedScenarios) {
      const state = createFixtureState('moonbase_malt');
      state.kitchen.maxPassSlots = 6;
      state.waitress.queue = sc.points.map((pt, idx) => ({
        id: `q_mix_${idx}`,
        actionType: 'TAKE_ORDER',
        targetId: 'table_1',
        targetPos: pt,
      }));
      assertQueueClean(state, sc.name);
    }

    // 5. Queue badge placed at EVERY station & table servicePos across all 3 venues never occludes its parent
    for (const venueId of ['hustle_hash', 'lagoon_luau', 'moonbase_malt'] as VenueId[]) {
      const state = createFixtureState(venueId);
      const st = VENUE_LAYOUTS[venueId].stations;
      const serviceTargets = [
        st.orderWheelServicePos,
        ...st.passSlotPositions.slice(0, state.kitchen.maxPassSlots).map((p) => ({
          x: p.x,
          y: st.passServiceY,
        })),
        st.coffeeServicePos,
        ...(state.stations.snack.unlocked ? [st.snackServicePos] : []),
        st.jukeboxServicePos,
        st.podiumServicePos,
        st.dishBinServicePos,
        ...state.tables.map((t) => t.servicePos),
      ];
      for (const targetPos of serviceTargets) {
        state.waitress.queue = [
          { id: 'q_s0', actionType: 'TAKE_ORDER', targetId: 'table_1', targetPos },
          { id: 'q_s1', actionType: 'TAKE_ORDER', targetId: 'table_1', targetPos },
        ];
        assertQueueClean(state, `${venueId} servicePos (${targetPos.x},${targetPos.y})`);
      }
    }
  });

  it('caps oversized spill hitboxes inside arena bounds, handles NaN tie-breakers safely, and deduplicates passSlots', () => {
    const state = createFixtureState('moonbase_malt');

    // Oversized spill radius = 1000 must clamp strictly inside [0..1280] x [68..720]
    state.hazards.spills.push({
      id: 'mega_spill',
      pos: { x: 640, y: 360 },
      radius: 1000,
      ageSec: 3,
      isStinking: false,
      nearTableId: null,
      claimedByHelper: false,
    });
    const spillEntry = getWorldInteractiveEntries(state).find((e) => e.id === 'mega_spill');
    expect(spillEntry).toBeDefined();
    expect(spillEntry!.rect.x).toBeGreaterThanOrEqual(0);
    expect(spillEntry!.rect.y).toBeGreaterThanOrEqual(HUD_SAFE_TOP_Y);
    expect(spillEntry!.rect.x + spillEntry!.rect.width).toBeLessThanOrEqual(WORLD_WIDTH);
    expect(spillEntry!.rect.y + spillEntry!.rect.height).toBeLessThanOrEqual(WORLD_HEIGHT);
    state.hazards.spills = [];

    // NaN sort keys must sort AFTER valid finite entries
    state.hazards.bossAttacks.push(
      {
        id: 'boss_nan',
        kind: 'broken_heart',
        sourcePartyId: 'v',
        pos: { x: 640, y: 400 },
        startPos: { x: 640, y: 400 },
        targetPos: { x: 640, y: 400 },
        targetId: 'p',
        progress: Number.NaN,
        duration: 4,
      },
      {
        id: 'boss_valid',
        kind: 'station_bomb',
        sourcePartyId: 'v',
        pos: { x: 640, y: 400 },
        startPos: { x: 640, y: 400 },
        targetPos: { x: 640, y: 400 },
        targetId: 'coffee',
        progress: 0.9,
        duration: 4,
      },
    );
    expect(hitTestWorld(state, 640, 400)?.id).toBe('boss_valid');
    state.hazards.bossAttacks = [];

    state.hazards.rocketWarnings.push(
      {
        id: 'rw_nan',
        tableId: 'table_1',
        pos: { x: 640, y: 400 },
        timeRemaining: Number.NaN,
        totalDuration: 4.5,
        shieldedBy: 'none',
      },
      {
        id: 'rw_finite',
        tableId: 'table_1',
        pos: { x: 640, y: 400 },
        timeRemaining: 2.0,
        totalDuration: 4.5,
        shieldedBy: 'none',
      },
    );
    expect(hitTestWorld(state, 640, 400)?.id).toBe('rw_finite');
    state.hazards.rocketWarnings = [];

    // Duplicate passSlots with identical slotIndex must emit only once
    state.kitchen.passSlots.push({
      ...state.kitchen.passSlots[0],
      slotIndex: 0,
    });
    const slot0Entries = getWorldInteractiveEntries(state).filter(
      (e) => e.kind === 'pass_slot' && e.slotIndex === 0,
    );
    expect(slot0Entries).toHaveLength(1);
  });

  it('widens fast-moving jinx_escaping (112x112) and boss_attack (108x108) hitboxes for +/-50px off-center taps without HUD intrusion or adjacent occlusion', () => {
    const state = createFixtureState('moonbase_malt');
    state.parties.push(
      createPartyFixture({
        id: 'jinx_fast',
        archetype: 'jinx',
        state: 'JINX_ESCAPING',
        queueSlot: null,
        pos: { x: 300, y: 520 },
        escapeProgress: 0.45,
      }),
    );
    state.hazards.bossAttacks.push({
      id: 'boss_fast',
      kind: 'character_transform',
      sourcePartyId: 'vip_van',
      pos: { x: 660, y: 280 },
      startPos: { x: 910, y: 360 },
      targetPos: { x: 418, y: 360 },
      targetId: 'party_target',
      progress: 0.5,
      duration: 4.5,
    });

    const entries = getWorldInteractiveEntries(state);
    const jinxEntry = entries.find((e) => e.id === 'jinx_fast')!;
    const bossEntry = entries.find((e) => e.id === 'boss_fast')!;
    expect(jinxEntry.rect.width).toBe(112);
    expect(jinxEntry.rect.height).toBe(112);
    expect(bossEntry.rect.width).toBe(108);
    expect(bossEntry.rect.height).toBe(108);

    // Ergonomic mobile-landscape CSS tap targets (>= 56 CSS px on 844x390)
    const mobileVp = computeViewport(844, 390, 2);
    const mobileRect: CanvasRectLike = { left: 0, top: 0, width: 844, height: 390 };
    const mobileBounds = getInteractiveBounds(state, mobileRect, mobileVp);
    const jinxMobile = mobileBounds.find((b) => b.id === 'jinx_fast')!;
    const bossMobile = mobileBounds.find((b) => b.id === 'boss_fast')!;
    expect(jinxMobile.width).toBeGreaterThanOrEqual(58);
    expect(bossMobile.width).toBeGreaterThanOrEqual(56);

    // +/-50px off-center taps resolve cleanly to both moving targets
    const offsets: Array<[number, number]> = [
      [-50, 0],
      [50, 0],
      [0, -50],
      [0, 50],
      [50, -50],
      [-50, 50],
    ];
    for (const [dx, dy] of offsets) {
      const jinxHit = hitTestWorld(state, 300 + dx, 520 + dy);
      expect(jinxHit?.kind).toBe('jinx_escaping');
      expect(jinxHit?.id).toBe('jinx_fast');

      const bossHit = hitTestWorld(state, 660 + dx, 280 + dy);
      expect(bossHit?.kind).toBe('boss_attack');
      expect(bossHit?.id).toBe('boss_fast');
    }

    // Zero occlusion of adjacent table & station centers
    const table2 = state.tables.find((t) => t.id === 'table_2')!; // (664, 360)
    const table4 = state.tables.find((t) => t.id === 'table_4')!; // (426, 568)
    const passSlot3 = state.kitchen.passSlots[3]; // (682, 174)
    const podium = state.stations.podium; // (215, 330)
    expect(hitTestWorld(state, table2.pos.x, table2.pos.y)?.id).toBe('table_2');
    expect(hitTestWorld(state, table4.pos.x, table4.pos.y)?.id).toBe('table_4');
    expect(hitTestWorld(state, passSlot3.pos.x, passSlot3.pos.y)?.id).toBe('pass_slot_3');
    expect(hitTestWorld(state, podium.pos.x, podium.pos.y)?.id).toBe('podium');

    // HUD-top safe clamping (y >= HUD_SAFE_TOP_Y = 68) even when moving near top boundary
    state.hazards.bossAttacks[0].pos = { x: 660, y: 80 };
    state.parties[0].pos = { x: 300, y: 80 };
    const clampedEntries = getWorldInteractiveEntries(state);
    const clampedBoss = clampedEntries.find((e) => e.id === 'boss_fast')!;
    const clampedSkip = clampedEntries.find((e) => e.id === 'jinx_fast')!;
    expect(clampedBoss.rect.y).toBe(HUD_SAFE_TOP_Y);
    expect(clampedBoss.rect.height).toBe(108);
    expect(clampedSkip.rect.y).toBe(HUD_SAFE_TOP_Y);
    expect(clampedSkip.rect.height).toBe(112);
  });
});
