import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CAREER_LEVELS,
  CUSTOMER_ARCHETYPES,
  DEFAULT_VENUE_DECOR,
  DEFAULT_VENUE_UPGRADES,
  FIXED_STEP_MAX_DT,
  MAX_WAITRESS_ACTION_QUEUE,
  VENUE_LAYOUTS,
  VENUE_VIP_ARCHETYPE,
} from '../../src/data';
import type {
  CustomerArchetypeId,
  CustomerParty,
  GameAction,
  GameEvent,
  GameState,
  SeatColor,
  SoundEffectId,
  VenueId,
  VenueUpgrades,
} from '../../src/types';
import {
  applyPartyHeartDelta,
  applyStationBomb,
  buildDebugSnapshot,
  consumeEvents,
  countUncommittedMenusAtTail,
  createInitialState,
  dispatchAction,
  evaluateSeatingPreview,
  finalizeShift,
  insertPartyIntoWaitingQueue,
  spawnPaparazziForVip,
  spawnRocketWarning,
  spawnSpillAtAnchor,
  spawnVipBossAttack,
  stepSimulation,
} from '../../src/engine';
import { getWorldInteractiveEntries, hitTestWorld } from '../../src/renderer';

function makeState(
  levelId: string,
  opts?: {
    seed?: number;
    upgrades?: Partial<VenueUpgrades>;
    activeBoosts?: ('fast_waitress' | 'carry_four' | 'order_slingshot' | 'patient_people')[];
    equippedHat?:
      | 'none'
      | 'diner_visor'
      | 'red_bandanna'
      | 'sailor_cap'
      | 'astro_helmet'
      | 'coffee_beanie'
      | 'golden_crown';
  },
): GameState {
  const venueId: VenueId = levelId.includes('lagoon_luau')
    ? 'lagoon_luau'
    : levelId.includes('moonbase_malt')
      ? 'moonbase_malt'
      : 'hustle_hash';
  return createInitialState({
    levelId,
    seed: opts?.seed ?? 2014,
    upgrades: { ...DEFAULT_VENUE_UPGRADES, ...opts?.upgrades },
    decor: { ...DEFAULT_VENUE_DECOR[venueId] },
    activeBoosts: opts?.activeBoosts ?? [],
    equippedHat: opts?.equippedHat ?? 'none',
  });
}

// ============================================================================
// original Player-Input Bot (Drives dispatchAction + stepSimulation ONLY!)
// ============================================================================

function stepAuthenticBot(state: GameState, seating: 'plan' | 'first' = 'plan'): GameState {
  let s = state;

  // 1. Instant non-disruptive interrupts (Jinx, Paparazzi, Boss Attacks)
  for (const p of s.parties) {
    if (p.state === 'JINX_ESCAPING') {
      s = dispatchAction(s, { type: 'TAP_JINX_ESCAPING', partyId: p.id });
    }
  }
  for (const papa of [...s.hazards.paparazzi]) {
    s = dispatchAction(s, { type: 'TAP_PAPARAZZI', paparazziId: papa.id });
  }
  for (const atk of [...s.hazards.bossAttacks]) {
    s = dispatchAction(s, { type: 'TAP_BOSS_ATTACK', attackId: atk.id });
  }

  // 2. Instant hand-free booth seating (preferring Color Matches & Otto/Nook preferences)
  for (const waitingId of [...s.waitingQueueIds]) {
    const party = s.parties.find((p) => p.id === waitingId);
    if (!party || party.state !== 'WAITING_IN_LINE') continue;
    const arch = CUSTOMER_ARCHETYPES[party.archetype];
    const disliked = new Set(arch.dislikedTableSizes ?? []);

    const candidates = s.tables
      .map((table) => {
        const preview = evaluateSeatingPreview(s, party.id, table.id);
        return { table, preview };
      })
      .filter((c) => c.preview.canSeat)
      .sort((a, b) => {
        if (seating === 'first') return 0;
        const disA = disliked.has(a.table.capacity) ? 1 : 0;
        const disB = disliked.has(b.table.capacity) ? 1 : 0;
        if (disA !== disB) return disA - disB;
        if (b.preview.matchedSeats !== a.preview.matchedSeats) {
          return b.preview.matchedSeats - a.preview.matchedSeats;
        }
        const unpA = a.table.tableColors.every((c) => c === null) ? 0 : 1;
        const unpB = b.table.tableColors.every((c) => c === null) ? 0 : 1;
        if (unpA !== unpB) return unpA - unpB;
        return a.table.capacity - b.table.capacity;
      });

    if (candidates.length > 0) {
      s = dispatchAction(s, {
        type: 'SEAT_PARTY',
        partyId: party.id,
        tableId: candidates[0].table.id,
      });
    }
  }

  // Keep Dizzy's queue lean and responsive (1-2 active tasks at a time)
  if (s.waitress.currentTask !== null || s.waitress.queue.length > 0 || s.waitress.taskTimer > 0) {
    return s;
  }

  // 3. Shield unshielded Rocket Warnings urgently
  const urgentRocket = s.hazards.rocketWarnings.find((w) => w.shieldedBy === 'none');
  if (urgentRocket) {
    return dispatchAction(s, { type: 'TAP_ROCKET_WARNING', rocketId: urgentRocket.id });
  }

  // 4. Deliver any held items in Dizzy's hands FIRST
  const heldDish = s.waitress.hands.find((h) => h.kind === 'COOKED_DISH');
  if (heldDish && heldDish.kind === 'COOKED_DISH') {
    return dispatchAction(s, { type: 'TAP_TABLE', tableId: heldDish.tableId });
  }

  const heldTickets = s.waitress.hands.filter((h) => h.kind === 'ORDER_TICKET');
  if (heldTickets.length > 0) {
    // Also batch another ready order if hand free
    if (s.waitress.hands.length < s.waitress.maxHands) {
      const anotherOrderTable = s.tables.find((t) => {
        if (!t.occupiedByPartyId) return false;
        const p = s.parties.find((pt) => pt.id === t.occupiedByPartyId);
        return (
          p !== undefined &&
          p.state === 'READY_TO_ORDER' &&
          !CUSTOMER_ARCHETYPES[p.archetype].coffeeOnly
        );
      });
      if (anotherOrderTable) {
        return dispatchAction(s, { type: 'TAP_TABLE', tableId: anotherOrderTable.id });
      }
    }
    return dispatchAction(s, { type: 'TAP_ORDER_WHEEL' });
  }

  const heldMenu = s.waitress.hands.find((h) => h.kind === 'MENU');
  if (heldMenu) {
    const mopsy = s.parties.find((p) => p.state === 'WAITING_BLUE_HEARTS');
    if (mopsy) {
      return dispatchAction(s, { type: 'TAP_WAITING_PARTY', partyId: mopsy.id });
    }
    const waitingNonShakes = s.parties.find(
      (p) => p.state === 'WAITING_IN_LINE' && !CUSTOMER_ARCHETYPES[p.archetype].rejectsMenus,
    );
    if (waitingNonShakes) {
      return dispatchAction(s, { type: 'TAP_WAITING_PARTY', partyId: waitingNonShakes.id });
    }
    return dispatchAction(s, { type: 'TAP_DISH_BIN' });
  }

  const heldSnack = s.waitress.hands.find((h) => h.kind === 'SNACK_PLATE');
  if (heldSnack) {
    const snackTable = s.tables.find((t) => {
      if (!t.occupiedByPartyId) return false;
      const p = s.parties.find((pt) => pt.id === t.occupiedByPartyId);
      return p !== undefined && p.snackRequested && !p.snackServed;
    });
    if (snackTable) {
      return dispatchAction(s, { type: 'TAP_TABLE', tableId: snackTable.id });
    }
    return dispatchAction(s, { type: 'TAP_DISH_BIN' });
  }

  const heldCoffee = s.waitress.hands.find((h) => h.kind === 'COFFEE_CUP');
  if (heldCoffee) {
    const fizzTable = s.tables.find((t) => {
      if (!t.occupiedByPartyId) return false;
      const p = s.parties.find((pt) => pt.id === t.occupiedByPartyId);
      return (
        p !== undefined &&
        p.state === 'READY_TO_ORDER' &&
        CUSTOMER_ARCHETYPES[p.archetype].coffeeOnly
      );
    });
    if (fizzTable) {
      return dispatchAction(s, { type: 'TAP_TABLE', tableId: fizzTable.id });
    }
    // Otherwise soothe lowest-heart non-Fizz seated guest
    const seatedNonShakes = s.tables
      .map((t) => ({
        table: t,
        party: t.occupiedByPartyId
          ? s.parties.find((p) => p.id === t.occupiedByPartyId)
          : undefined,
      }))
      .filter(
        (x) =>
          x.party !== undefined &&
          !CUSTOMER_ARCHETYPES[x.party.archetype].coffeeOnly &&
          x.party.state !== 'WALKING_TO_TABLE' &&
          x.party.state !== 'READY_FOR_CHECK',
      )
      .sort((a, b) => a.party!.hearts - b.party!.hearts);
    if (seatedNonShakes.length > 0) {
      return dispatchAction(s, { type: 'TAP_TABLE', tableId: seatedNonShakes[0].table.id });
    }
    return dispatchAction(s, { type: 'TAP_DISH_BIN' });
  }

  // Dump dirty dishes when hands are full (or when no immediate busable table)
  if (s.waitress.hands.some((h) => h.kind === 'DIRTY_DISHES')) {
    if (s.waitress.hands.length >= s.waitress.maxHands) {
      return dispatchAction(s, { type: 'TAP_DISH_BIN' });
    }
    const moreDirty = s.tables.find(
      (t) => t.occupiedByPartyId === null && t.cleanState === 'dirty' && t.wreckedTimer <= 0,
    );
    if (moreDirty) {
      return dispatchAction(s, { type: 'TAP_TABLE', tableId: moreDirty.id });
    }
    return dispatchAction(s, { type: 'TAP_DISH_BIN' });
  }

  // 5. Cure Mopsy in waiting line with Podium Menu
  const waitingMopsy = s.parties.find((p) => p.state === 'WAITING_BLUE_HEARTS');
  if (
    waitingMopsy &&
    s.stations.podium.readyMenus > 0 &&
    s.stations.podium.disabledTimer <= 0 &&
    s.waitress.hands.length < s.waitress.maxHands
  ) {
    s = dispatchAction(s, { type: 'TAP_PODIUM' });
    s = dispatchAction(s, { type: 'TAP_WAITING_PARTY', partyId: waitingMopsy.id });
    return s;
  }

  // 6. Pick up ready cooked dish from Kitchen Pass
  const readySlot = s.kitchen.passSlots.find((slot) => slot.dishId !== null);
  if (readySlot && s.waitress.hands.length < s.waitress.maxHands) {
    return dispatchAction(s, { type: 'TAP_PASS_SLOT', slotIndex: readySlot.slotIndex });
  }

  // 7. Collect Checks (with double-tap Check+Bus!)
  const checkTable = s.tables.find((t) => {
    if (!t.occupiedByPartyId) return false;
    const p = s.parties.find((pt) => pt.id === t.occupiedByPartyId);
    return p !== undefined && p.state === 'READY_FOR_CHECK';
  });
  if (checkTable) {
    return dispatchAction(s, { type: 'TAP_TABLE', tableId: checkTable.id, doubleTap: true });
  }

  // 8. Serve Fizz Malone coffee orders
  const fizzTable = s.tables.find((t) => {
    if (!t.occupiedByPartyId) return false;
    const p = s.parties.find((pt) => pt.id === t.occupiedByPartyId);
    return (
      p !== undefined &&
      p.state === 'READY_TO_ORDER' &&
      CUSTOMER_ARCHETYPES[p.archetype].coffeeOnly
    );
  });
  if (
    fizzTable &&
    s.stations.coffee.readyCups > 0 &&
    s.stations.coffee.disabledTimer <= 0 &&
    s.waitress.hands.length < s.waitress.maxHands
  ) {
    s = dispatchAction(s, { type: 'TAP_COFFEE_STATION' });
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: fizzTable.id });
    return s;
  }

  // 9. Take orders from READY_TO_ORDER tables (prioritize VIPs & lowest hearts!)
  const orderTables = s.tables
    .map((t) => ({
      table: t,
      party: t.occupiedByPartyId ? s.parties.find((p) => p.id === t.occupiedByPartyId) : undefined,
    }))
    .filter(
      (x) =>
        x.party !== undefined &&
        x.party.state === 'READY_TO_ORDER' &&
        !CUSTOMER_ARCHETYPES[x.party.archetype].coffeeOnly,
    )
    .sort((a, b) => {
      if (a.party!.isVip !== b.party!.isVip) return a.party!.isVip ? -1 : 1;
      return a.party!.hearts - b.party!.hearts;
    });
  if (orderTables.length > 0 && s.waitress.hands.length < s.waitress.maxHands) {
    return dispatchAction(s, { type: 'TAP_TABLE', tableId: orderTables[0].table.id });
  }

  // 10. Serve Snack orders when unlocked & ready
  if (
    s.stations.snack.unlocked &&
    s.stations.snack.readySnacks > 0 &&
    s.stations.snack.disabledTimer <= 0 &&
    s.waitress.hands.length < s.waitress.maxHands
  ) {
    const snackTable = s.tables.find((t) => {
      if (!t.occupiedByPartyId) return false;
      const p = s.parties.find((pt) => pt.id === t.occupiedByPartyId);
      return p !== undefined && p.snackRequested && !p.snackServed;
    });
    if (snackTable) {
      s = dispatchAction(s, { type: 'TAP_SNACK_STATION' });
      s = dispatchAction(s, { type: 'TAP_TABLE', tableId: snackTable.id });
      return s;
    }
  }

  // 11. Bus unoccupied dirty tables
  const dirtyTable = s.tables.find(
    (t) => t.occupiedByPartyId === null && t.cleanState === 'dirty' && t.wreckedTimer <= 0,
  );
  if (dirtyTable && s.waitress.hands.length < s.waitress.maxHands) {
    return dispatchAction(s, { type: 'TAP_TABLE', tableId: dirtyTable.id });
  }

  // 12. Clean spills
  if (s.hazards.spills.length > 0) {
    return dispatchAction(s, { type: 'TAP_SPILL', spillId: s.hazards.spills[0].id });
  }

  // 13. Soothe low-heart seated VIP or regular guest with Coffee
  if (
    s.stations.coffee.readyCups > 0 &&
    s.stations.coffee.disabledTimer <= 0 &&
    s.waitress.hands.length < s.waitress.maxHands
  ) {
    const needsCoffee = s.tables
      .map((t) => ({
        table: t,
        party: t.occupiedByPartyId
          ? s.parties.find((p) => p.id === t.occupiedByPartyId)
          : undefined,
      }))
      .filter(
        (x) =>
          x.party !== undefined &&
          !CUSTOMER_ARCHETYPES[x.party.archetype].coffeeOnly &&
          x.party.state !== 'WALKING_TO_TABLE' &&
          x.party.state !== 'READY_FOR_CHECK' &&
          (x.party.hearts < 2.2 ||
            (s.objective.type === 'serve_coffees' && !s.objective.completed)),
      )
      .sort((a, b) => a.party!.hearts - b.party!.hearts);
    if (needsCoffee.length > 0) {
      s = dispatchAction(s, { type: 'TAP_COFFEE_STATION' });
      s = dispatchAction(s, { type: 'TAP_TABLE', tableId: needsCoffee[0].table.id });
      return s;
    }
  }

  return s;
}

function runCareerShiftWithBot(
  levelId: string,
  opts?: {
    seed?: number;
    upgrades?: Partial<VenueUpgrades>;
    activeBoosts?: ('fast_waitress' | 'carry_four' | 'order_slingshot' | 'patient_people')[];
    equippedHat?:
      | 'none'
      | 'diner_visor'
      | 'red_bandanna'
      | 'sailor_cap'
      | 'astro_helmet'
      | 'coffee_beanie'
      | 'golden_crown';
  },
): { state: GameState; events: GameEvent[] } {
  let s = makeState(levelId, opts);
  const allEvents: GameEvent[] = [];

  for (let tick = 0; tick < 6000 && (s.status === 'active' || s.status === 'last_call'); tick++) {
    s = stepAuthenticBot(s);
    s = stepSimulation(s, 0.05);
    const consumed = consumeEvents(s);
    s = consumed.state;
    allEvents.push(...consumed.events);
  }

  return { state: s, events: allEvents };
}

// ============================================================================
// Suite 1: Static Purity Audit (Zero DOM / Canvas / Audio / Math.random / Counter Service)
// ============================================================================

describe('src/engine/simulation — Purity, Determinism, Frozen DebugSnapshot, 34 Events & Full Bot Wins', () => {
  it('passes static purity audit across all src/engine/*.ts files', () => {
    const engineDir = path.resolve(process.cwd(), 'src/engine');
    const files = fs.readdirSync(engineDir).filter((f) => f.endsWith('.ts'));
    expect(files.sort()).toEqual([
      'customers.ts',
      'extreme.ts',
      'goals.ts',
      'guestWalk.ts',
      'hazards.ts',
      'index.ts',
      'kitchen.ts',
      'navigation.ts',
      'pathfinding.ts',
      'patience.ts',
      'rng.ts',
      'roomFeatures.ts',
      'saloon.ts',
      'scoring.ts',
      'simulation.ts',
      'tide.ts',
    ]);

    const forbiddenPatterns: Array<{ label: string; regex: RegExp }> = [
      { label: 'window', regex: /\bwindow\b/ },
      { label: 'document', regex: /\bdocument\b/ },
      { label: 'CanvasRenderingContext2D', regex: /\bCanvasRenderingContext2D\b/ },
      { label: 'AudioContext', regex: /\bAudioContext\b/ },
      { label: 'localStorage', regex: /\blocalStorage\b/ },
      { label: 'Date.now', regex: /\bDate\.now\b/ },
      { label: 'Math.random', regex: /\bMath\.random\b/ },
      { label: 'flynn', regex: /\bflynn\b/i },
      { label: 'ariel', regex: /\bariel\b/i },
    ];

    for (const file of files) {
      const content = fs.readFileSync(path.join(engineDir, file), 'utf8');
      for (const { label, regex } of forbiddenPatterns) {
        expect(
          regex.test(content),
          `Forbidden token "${label}" found in src/engine/${file}`,
        ).toBe(false);
      }
    }
  });

  it('guarantees strict immutability, sub-step equivalence, deterministic replay, pause/speed controls, and event draining', () => {
    const s0 = makeState('hustle_hash_1', { seed: 98765 });
    const s0SnapshotBefore = JSON.stringify(buildDebugSnapshot(s0));

    // Step 1.0s in one call vs 20 * 0.05s calls
    const sOne = stepSimulation(s0, 1.0);
    let sMany = s0;
    for (let i = 0; i < 20; i++) {
      sMany = stepSimulation(sMany, FIXED_STEP_MAX_DT);
    }

    // Original s0 was NEVER mutated!
    expect(JSON.stringify(buildDebugSnapshot(s0))).toBe(s0SnapshotBefore);
    expect(sOne.elapsedSec).toBeCloseTo(sMany.elapsedSec, 6);
    expect(sOne.rngState).toBe(sMany.rngState);
    expect(sOne.parties.length).toBe(sMany.parties.length);

    // Deterministic replay with identical seed & action sequence
    const script: GameAction[] = [
      { type: 'TAP_COFFEE_STATION' },
      { type: 'TAP_PODIUM' },
      { type: 'SET_SPEED', speed: 1.5 },
    ];
    let runA = makeState('hustle_hash_1', { seed: 4242 });
    let runB = makeState('hustle_hash_1', { seed: 4242 });
    for (const act of script) {
      runA = dispatchAction(runA, act);
      runB = dispatchAction(runB, act);
    }
    runA = stepSimulation(runA, 4.0);
    runB = stepSimulation(runB, 4.0);
    expect(buildDebugSnapshot(runA)).toEqual(buildDebugSnapshot(runB));
    expect(runA.elapsedSec).toBeCloseTo(6.0, 5); // 4.0 * 1.5 speed!

    // SET_PAUSED freezes clock and restores 'last_call' cleanly without re-emitting LAST_CALL_STARTED
    let sPause = makeState('hustle_hash_1');
    sPause = stepSimulation(sPause, 75.0); // enters last_call
    const beforePauseEvents = consumeEvents(sPause);
    sPause = beforePauseEvents.state;
    expect(sPause.status).toBe('last_call');

    sPause = dispatchAction(sPause, { type: 'SET_PAUSED', paused: true });
    expect(sPause.status).toBe('paused');
    const pausedElapsed = sPause.elapsedSec;
    sPause = stepSimulation(sPause, 10.0);
    expect(sPause.elapsedSec).toBe(pausedElapsed);

    sPause = dispatchAction(sPause, { type: 'SET_PAUSED', paused: false });
    expect(sPause.status).toBe('last_call');
    expect(consumeEvents(sPause).events.some((e) => e.type === 'LAST_CALL_STARTED')).toBe(false);
  });

  it('builds a strictly read-only, deeply frozen DebugSnapshot with zero functions/mutators and detached from live GameState', () => {
    let s = makeState('moonbase_malt_5', { upgrades: { venue_helper: 1 } });
    s = stepSimulation(s, 3.0);
    spawnSpillAtAnchor(s);
    const snap = buildDebugSnapshot(s);

    // Recursive freeze + zero function check
    const verifyDeepFrozenAndPure = (node: unknown, keyPath: string): void => {
      expect(typeof node, `Function found in DebugSnapshot at ${keyPath}`).not.toBe('function');
      if (node !== null && typeof node === 'object') {
        expect(Object.isFrozen(node), `Unfrozen object at ${keyPath}`).toBe(true);
        for (const key of Object.keys(node as Record<string, unknown>)) {
          verifyDeepFrozenAndPure((node as Record<string, unknown>)[key], `${keyPath}.${key}`);
        }
      }
    };
    verifyDeepFrozenAndPure(snap, 'snapshot');

    // Attempted mutation throws TypeError in strict mode
    expect(() => {
      (snap as unknown as { score: number }).score = 999999;
    }).toThrow(TypeError);
    expect(() => {
      (snap.waitress.pos as unknown as { x: number }).x = 0;
    }).toThrow(TypeError);
    expect(() => {
      (snap.tables as unknown as unknown[]).push({});
    }).toThrow(TypeError);

    // Live state was NOT frozen!
    expect(Object.isFrozen(s)).toBe(false);
    expect(Object.isFrozen(s.waitress)).toBe(false);
    expect(Object.isFrozen(s.tables)).toBe(false);
    expect(snap.stars).toBe(s.starsEarned);
    expect(snap.stations.helperKind).toBe('divert_o');
  });

  it('genuinely emits ALL 34 GameEvent variants covering all 18 SoundEffectIds across simulation scenarios', () => {
    const observed = new Set<GameEvent['type']>();
    const collect = (s: GameState): GameState => {
      const res = consumeEvents(s);
      for (const e of res.events) observed.add(e.type);
      return res.state;
    };

    // Scenario A: Dizzys Diner Shift 5 win (covers ARRIVED, SEATED, ORDER_TAKEN, TICKETS_DROPPED, COOK_STARTED,
    // DISH_READY, DISH_SERVED, SNACK_OR_COFFEE_ORDER_SERVED, PARTY_FINISHED_EATING, CHECK_COLLECTED,
    // DISHES_CLEARED, DISHES_BINNED, SOOTHE_COFFEE, JINX_CAUGHT, SPILL_SPAWNED, SPILL_CLEANED,
    // STAR_THRESHOLD_REACHED, LAST_CALL_STARTED, SHIFT_ENDED)
    const gs5 = runCareerShiftWithBot('hustle_hash_5', {
      upgrades: { stove_grill: 2, waitress_shoes: 2, coffee_machine: 2 },
    });
    for (const e of gs5.events) observed.add(e.type);

    // Scenario B: Lagoon Luau Shift 5 (covers SOOTHE_MENU, PAPARAZZI_SPAWNED, PAPARAZZI_SHOOED, SNACK)
    const ds5 = runCareerShiftWithBot('lagoon_luau_5', {
      upgrades: { stove_grill: 2, waitress_shoes: 2, host_podium: 1, snack_counter: 1 },
    });
    for (const e of ds5.events) observed.add(e.type);

    // Scenario C: Moonbase Malt Shop Shift 5 (covers ROCKET_WARNING, ROCKET_SHIELDED, BOSS_ATTACK_SPAWNED, BOSS_ATTACK_CANCELLED)
    const rd5 = runCareerShiftWithBot('moonbase_malt_5', {
      upgrades: { stove_grill: 3, waitress_shoes: 3, venue_helper: 1 },
    });
    for (const e of rd5.events) observed.add(e.type);

    // Scenario D: Targeted events (SLINGSHOT_LAUNCH, JUKEBOX_PLAYED, PARTY_CRITICAL, PARTY_WALKOUT,
    // ROCKET_HIT, BOSS_ATTACK_HIT, TABLE_WRECKED, ACTION_REJECTED, SOOTHE_COFFEE)
    // Finish the launch before the first unshielded rocket can interrupt service.
    let sTgt = makeState('moonbase_malt_5', {
      activeBoosts: ['order_slingshot'],
      upgrades: { stove_grill: 3 },
    });
    sTgt = stepSimulation(sTgt, 3.0);
    sTgt = collect(sTgt);

    // ACTION_REJECTED (jukebox empty/table too small) & JUKEBOX_PLAYED
    sTgt = dispatchAction(sTgt, { type: 'TAP_JUKEBOX' });
    sTgt = stepSimulation(sTgt, 3.5);
    sTgt = collect(sTgt);

    // Seat party, take order, drop ticket -> SLINGSHOT_LAUNCH
    const p1Id = sTgt.waitingQueueIds[0];
    sTgt = dispatchAction(sTgt, { type: 'SEAT_PARTY', partyId: p1Id, tableId: 'table_1' });
    sTgt = stepSimulation(sTgt, 6.0);
    sTgt = dispatchAction(sTgt, { type: 'TAP_TABLE', tableId: 'table_1' });
    sTgt = dispatchAction(sTgt, { type: 'TAP_ORDER_WHEEL' });
    sTgt = stepSimulation(sTgt, 8.5);
    sTgt = collect(sTgt);

    // SOOTHE_COFFEE
    sTgt = dispatchAction(sTgt, { type: 'TAP_COFFEE_STATION' });
    sTgt = dispatchAction(sTgt, { type: 'TAP_TABLE', tableId: 'table_1' });
    sTgt = stepSimulation(sTgt, 4.0);
    sTgt = collect(sTgt);

    // ROCKET_HIT (unshielded)
    spawnRocketWarning(sTgt, 'table_1');
    sTgt = stepSimulation(sTgt, 5.0);
    sTgt = collect(sTgt);

    // BOSS_ATTACK_HIT + TABLE_WRECKED + PARTY_CRITICAL + PARTY_WALKOUT
    const t2 = sTgt.tables[1];
    const van: GameState['parties'][number] = {
      id: 'party_van_ev',
      archetype: 'vip_baron_crumb',
      isVip: true,
      size: 2,
      seatColors: ['purple', 'purple'],
      hearts: 3.0,
      maxHearts: 3.0,
      blueHearts: false,
      moodTier: 'ecstatic',
      state: 'READY_TO_ORDER',
      stateTimer: 0,
      stateDuration: 0,
      assignedTableId: t2.id,
      queueSlot: null,
      pos: { ...t2.pos },
      targetPos: { ...t2.pos },
      facing: 'down',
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
      readProgress: 1,
      tableSizePenaltyActive: false,
      jukeboxAnnoyedTimer: 0,
      sootheSparkleTimer: 0,
      transformedFrom: null,
      colorMatchedOnSeat: false,
      spawnedAtSec: 0,
    };
    t2.occupiedByPartyId = van.id;
    sTgt.parties.push(van);
    spawnVipBossAttack(sTgt, van, 'station_bomb');
    sTgt = stepSimulation(sTgt, 5.0);
    sTgt = collect(sTgt);

    // Ensure PAPARAZZI_SPAWNED + PAPARAZZI_SHOOED + ACTION_REJECTED
    const vanLive = sTgt.parties.find((p) => p.id === van.id)!;
    applyPartyHeartDelta(sTgt, vanLive, -2.4); // PARTY_CRITICAL + TABLE_WRECKED
    applyPartyHeartDelta(sTgt, vanLive, -1.0); // PARTY_WALKOUT
    sTgt = dispatchAction(sTgt, { type: 'TAP_COFFEE_STATION' }); // triggers ACTION_REJECTED if disabled/full
    sTgt = dispatchAction(sTgt, { type: 'TAP_PASS_SLOT', slotIndex: 0 }); // empty slot -> ACTION_REJECTED
    const lolaDummy = { ...van, id: 'party_lola_ev', archetype: 'vip_lola' as const, assignedTableId: 'table_3' };
    sTgt.tables[2].occupiedByPartyId = lolaDummy.id;
    sTgt.parties.push(lolaDummy);
    const papa = spawnPaparazziForVip(sTgt, lolaDummy)!;
    sTgt = dispatchAction(sTgt, { type: 'TAP_PAPARAZZI', paparazziId: papa.id });
    sTgt = dispatchAction(sTgt, { type: 'TAP_PAPARAZZI', paparazziId: papa.id });
    sTgt = collect(sTgt);

    const ALL_34_EVENTS: readonly GameEvent['type'][] = [
      'PARTY_ARRIVED',
      'PARTY_SEATED',
      'ORDER_TAKEN',
      'TICKETS_DROPPED',
      'COOK_STARTED',
      'DISH_READY',
      'SLINGSHOT_LAUNCH',
      'DISH_SERVED',
      'SNACK_OR_COFFEE_ORDER_SERVED',
      'PARTY_FINISHED_EATING',
      'CHECK_COLLECTED',
      'DISHES_CLEARED',
      'DISHES_BINNED',
      'SOOTHE_COFFEE',
      'SOOTHE_MENU',
      'JUKEBOX_PLAYED',
      'PARTY_CRITICAL',
      'PARTY_WALKOUT',
      'JINX_CAUGHT',
      'SPILL_SPAWNED',
      'SPILL_CLEANED',
      'ROCKET_WARNING',
      'ROCKET_SHIELDED',
      'ROCKET_HIT',
      'PAPARAZZI_SPAWNED',
      'PAPARAZZI_SHOOED',
      'BOSS_ATTACK_SPAWNED',
      'BOSS_ATTACK_CANCELLED',
      'BOSS_ATTACK_HIT',
      'TABLE_WRECKED',
      'STAR_THRESHOLD_REACHED',
      'ACTION_REJECTED',
      'LAST_CALL_STARTED',
      'SHIFT_ENDED',
    ];

    expect(ALL_34_EVENTS).toHaveLength(34);
    for (const evType of ALL_34_EVENTS) {
      expect(observed.has(evType), `Missing emitted GameEvent: ${evType}`).toBe(true);
    }

    // Verify mapping covers all 18 canonical SoundEffectIds
    const eventToSfx: Record<GameEvent['type'], SoundEffectId[]> = {
      PARTY_ARRIVED: ['door_chime'],
      PARTY_SEATED: ['seat_pop', 'color_chain_pop'],
      ORDER_TAKEN: ['order_scribble', 'combo_fanfare'],
      TICKETS_DROPPED: ['order_wheel_ding'],
      COOK_STARTED: ['kitchen_sizzle'],
      DISH_READY: ['cook_ready_bell'],
      SLINGSHOT_LAUNCH: ['cook_ready_bell'],
      DISH_SERVED: ['dish_serve_clink', 'combo_fanfare'],
      SNACK_OR_COFFEE_ORDER_SERVED: ['coffee_pour', 'dish_serve_clink'],
      PARTY_FINISHED_EATING: ['eat_happy_chime'],
      CHECK_COLLECTED: ['cash_register', 'combo_fanfare'],
      DISHES_CLEARED: ['bus_tub_clatter', 'combo_fanfare'],
      DISHES_BINNED: ['bus_tub_clatter'],
      SOOTHE_COFFEE: ['coffee_pour'],
      SOOTHE_MENU: ['podium_soothe'],
      JUKEBOX_PLAYED: ['jukebox_riff'],
      PARTY_CRITICAL: ['angry_steam_buzz'],
      PARTY_WALKOUT: ['walkout_trombone'],
      JINX_CAUGHT: ['cash_register'],
      SPILL_SPAWNED: [],
      SPILL_CLEANED: ['podium_soothe'],
      ROOM_FEATURE: [],
      ROCKET_WARNING: ['angry_steam_buzz'],
      ROCKET_SHIELDED: ['color_chain_pop'],
      ROCKET_HIT: ['walkout_trombone'],
      PAPARAZZI_SPAWNED: [],
      PAPARAZZI_SHOOED: ['seat_pop'],
      BOSS_ATTACK_SPAWNED: ['angry_steam_buzz'],
      BOSS_ATTACK_CANCELLED: ['color_chain_pop'],
      BOSS_ATTACK_HIT: ['angry_steam_buzz'],
      TABLE_WRECKED: ['angry_steam_buzz'],
      STAR_THRESHOLD_REACHED: ['star_unlock'],
      ACTION_REJECTED: ['angry_steam_buzz'],
      LAST_CALL_STARTED: ['door_chime'],
      SHIFT_ENDED: ['star_unlock', 'walkout_trombone'],
    };
    const drivenSfx = new Set<SoundEffectId>();
    for (const evType of observed) {
      for (const sfx of eventToSfx[evType]) drivenSfx.add(sfx);
    }
    expect(drivenSfx.size).toBe(18);
  });

  function playForColors(id: string, seating: 'first' | 'plan', seed = 1005): number {
    let s = makeState(id, { seed });
    for (let tick = 0; tick < 1700 && (s.status === 'active' || s.status === 'last_call'); tick++) {
      s = consumeEvents(stepSimulation(stepAuthenticBot(s, seating), 0.25)).state;
    }
    return s.colorChain.totalColorMatches;
  }

  it.each(['story', 'hard'])('requires deliberate booth choices for most %s color goals', mode => {
    const challenges = CAREER_LEVELS.filter(l => l.objective.type === 'color_matches' &&
      l.id.startsWith('extreme_') === (mode === 'hard'));
    const incidental = challenges.filter(l => playForColors(l.id, 'first') >= l.objective.target);
    expect(incidental.length).toBeLessThan(challenges.length / 2);
  }, 30_000); // Plays dozens of full shifts, which takes over 5 s on a busy machine.

  it.each(CAREER_LEVELS)('offers repeatable color bonuses during normal service on $id', level => {
    // Play the actual shift with no upgrades, including time spent cooking,
    // eating and clearing. A repeat in the lineup alone does not ensure a match.
    // Hard's guests come faster, so with no upgrades one bonus is enough unless matching is the goal.
    const required = level.objective.type === 'color_matches' ? level.objective.target : level.id.startsWith('extreme_') ? 1 : 2;
    // Every shift is dealt at random, so one unlucky run proves nothing.
    const best = [1005, 1006, 1007].reduce((most, seed) =>
      most >= required ? most : Math.max(most, playForColors(level.id, 'plan', seed)), 0);
    expect(best).toBeGreaterThanOrEqual(required);
  });

  it('wins Dizzys Diner Shift 1 and Boss Shift 5 authentically via bot-driven GameActions', () => {
    const gs1 = runCareerShiftWithBot('hustle_hash_1', { seed: 1001 });
    expect(gs1.state.status).toBe('won');
    expect(gs1.state.starsEarned).toBeGreaterThanOrEqual(1);
    expect(gs1.state.objective.completed).toBe(true);
    expect(gs1.state.walkouts).toBe(0);
    expect(gs1.state.result?.totalCoinsEarned).toBeGreaterThan(0);

    const gs5 = runCareerShiftWithBot('hustle_hash_5', {
      seed: 1005,
      upgrades: { stove_grill: 2, waitress_shoes: 2, coffee_machine: 2, plush_booths: 1 },
    });
    expect(gs5.state.status).toBe('won');
    expect(gs5.state.objective.completed).toBe(true);
    expect(gs5.state.starsEarned).toBeGreaterThanOrEqual(1);
  });

  it('keeps Shift 5 playable with four booths, no upgrades and two seconds between decisions', () => {
    let s = makeState('hustle_hash_5', { seed: 1005 });
    let peakLine = 0;
    for (let tick = 0; tick < 4800 && (s.status === 'active' || s.status === 'last_call'); tick++) {
      if (tick % 40 === 0) s = stepAuthenticBot(s);
      s = consumeEvents(stepSimulation(s, .05)).state;
      peakLine = Math.max(peakLine, s.waitingQueueIds.length);
    }
    expect(s.status).toBe('won');
    expect(s.objective.completed).toBe(true);
    expect(s.partiesServed).toBe(s.totalPlannedParties);
    expect(s.walkouts).toBe(0);
    expect(peakLine).toBeLessThanOrEqual(2);
  });

  it('wins Lagoon Luau Shift 1 and Boss Shift 10 (VIP Lola + Paparazzi + Mopsy + Snacks) authentically via bot', () => {
    const ds1 = runCareerShiftWithBot('lagoon_luau_1', {
      seed: 2001,
      upgrades: { stove_grill: 1, waitress_shoes: 1, snack_counter: 1 },
    });
    expect(ds1.state.status).toBe('won');
    expect(ds1.state.objective.completed).toBe(true);

    const ds5 = runCareerShiftWithBot('lagoon_luau_5', {
      seed: 2005,
      upgrades: { stove_grill: 2, waitress_shoes: 2, host_podium: 2, snack_counter: 1, plush_booths: 1 },
    });
    expect(ds5.state.status).toBe('won');
    expect(ds5.state.objective.completed).toBe(true);
    expect(ds5.state.starsEarned).toBeGreaterThanOrEqual(1);
  });

  it('wins Moonbase Malt Shop Shift 1, Shift 14 (Monochrome Power Outage), and Boss Shift 15 (VIP Baron Von Crumb) authentically via bot', () => {
    const rd1 = runCareerShiftWithBot('moonbase_malt_1', {
      seed: 3001,
      upgrades: { stove_grill: 2, waitress_shoes: 2, venue_helper: 1 },
    });
    expect(rd1.state.status).toBe('won');
    expect(rd1.state.objective.completed).toBe(true);

    const rd4 = runCareerShiftWithBot('moonbase_malt_4', {
      seed: 3004,
      upgrades: { stove_grill: 2, waitress_shoes: 2, host_podium: 2, venue_helper: 1 },
    });
    expect(rd4.state.hazards.powerOutageActive).toBe(true);
    expect(rd4.state.status).toBe('won');
    expect(rd4.state.objective.completed).toBe(true);
    expect(rd4.state.colorChain.totalColorMatches).toBeGreaterThanOrEqual(6);

    const rd5 = runCareerShiftWithBot('moonbase_malt_5', {
      seed: 3005,
      upgrades: {
        stove_grill: 3,
        waitress_shoes: 3,
        coffee_machine: 2,
        host_podium: 2,
        plush_booths: 2,
        venue_helper: 1,
      },
    });
    expect(rd5.state.status).toBe('won');
    expect(rd5.state.objective.completed).toBe(true);
    expect(rd5.state.starsEarned).toBeGreaterThanOrEqual(1);
  });

  it('runs Endless Shift across escalating waves (>= 4 with venue VIP spawn) and ends cleanly on 5th walkout', () => {
    for (const endlessId of ['endless_hustle_hash', 'endless_moonbase_malt'] as const) {
      let s = makeState(endlessId, {
        seed: 7777,
        upgrades: {
          stove_grill: 3,
          waitress_shoes: 3,
          coffee_machine: 2,
          host_podium: 2,
          snack_counter: 2,
          venue_helper: 1,
        },
      });
      const expectedVip = VENUE_VIP_ARCHETYPE[s.venueId];
      let sawVenueVip = false;

      // Phase 1: Bot actively serves until wave >= 4 AND VIP spawns
      for (let tick = 0; tick < 5500 && s.status === 'active'; tick++) {
        s = stepAuthenticBot(s);
        s = stepSimulation(s, 0.05);
        const res = consumeEvents(s);
        s = res.state;
        for (const e of res.events) {
          if (e.type === 'PARTY_ARRIVED' && e.archetype === expectedVip) {
            sawVenueVip = true;
          }
        }
        if (s.endlessWave >= 4 && sawVenueVip) {
          break;
        }
      }

      expect(s.endlessWave).toBeGreaterThanOrEqual(4);
      expect(sawVenueVip).toBe(true);
      expect(s.partiesServed).toBeGreaterThanOrEqual(6);

      // Phase 2: Stop serving -> 5 walkouts end Endless Shift cleanly
      for (let tick = 0; tick < 4000 && s.status === 'active'; tick++) {
        s = stepSimulation(s, 0.1);
      }
      expect(s.status).toBe('lost');
      expect(s.walkouts).toBe(5);
      expect(s.result?.failReason).toBe('endless_lives_depleted');
      expect(s.result?.wavesCleared).toBeGreaterThanOrEqual(1);
      expect(s.result?.totalCoinsEarned).toBeGreaterThan(0);
    }
  });

  it('handles START_SHIFT, SELECT_WAITING_PARTY (ignoring ARRIVING), exact Last Call boundary, phantom DROP_ORDER_WHEEL regressions, and bombed-while-cooling TAP_JUKEBOX', () => {
    // 1. START_SHIFT transitions 'intro' -> 'active' and is a no-op outside 'intro'
    const sIntro = makeState('hustle_hash_1');
    sIntro.status = 'intro';
    const sStarted = dispatchAction(sIntro, { type: 'START_SHIFT' });
    expect(sStarted.status).toBe('active');
    expect(sIntro.status).toBe('intro'); // input state unmutated

    const sPaused = dispatchAction(sStarted, { type: 'SET_PAUSED', paused: true });
    const sNoOp = dispatchAction(sPaused, { type: 'START_SHIFT' });
    expect(sNoOp).toBe(sPaused);
    expect(sNoOp.status).toBe('paused');

    // 2. SELECT_WAITING_PARTY ignores ARRIVING parties, selects WAITING_IN_LINE -> seats on TAP_TABLE, and deselects on null
    let sSel = makeState('hustle_hash_1');
    sSel = stepSimulation(sSel, 2.0); // Wave 1 spawns at exact delaySec=2.0 in 'ARRIVING'
    expect(sSel.parties).toHaveLength(1);
    const pArriving = sSel.parties[0];
    expect(pArriving.state).toBe('ARRIVING');

    // Selecting ARRIVING party must NOT stick selectedPartyId!
    sSel = dispatchAction(sSel, { type: 'SELECT_WAITING_PARTY', partyId: pArriving.id });
    expect(sSel.selectedPartyId).toBeNull();

    // Advance until party reaches WAITING_IN_LINE
    sSel = stepSimulation(sSel, 1.5);
    expect(sSel.parties[0].state).toBe('WAITING_IN_LINE');

    sSel = dispatchAction(sSel, { type: 'SELECT_WAITING_PARTY', partyId: pArriving.id });
    expect(sSel.selectedPartyId).toBe(pArriving.id);

    // Deselect via null
    sSel = dispatchAction(sSel, { type: 'SELECT_WAITING_PARTY', partyId: null });
    expect(sSel.selectedPartyId).toBeNull();

    // Select again and seat via TAP_TABLE
    sSel = dispatchAction(sSel, { type: 'SELECT_WAITING_PARTY', partyId: pArriving.id });
    expect(sSel.selectedPartyId).toBe(pArriving.id);
    sSel = dispatchAction(sSel, { type: 'TAP_TABLE', tableId: 'table_1' });
    expect(sSel.selectedPartyId).toBeNull();
    expect(sSel.tables[0].occupiedByPartyId).toBe(pArriving.id);
    expect(sSel.parties[0].state).toBe('WALKING_TO_TABLE');

    // 3. Phantom duplicate DROP_ORDER_WHEEL regression A:
    // [ORDER_TICKET in hand] -> TAP_ORDER_WHEEL -> TAP_COFFEE_STATION -> TAP_PASS_SLOT
    let sQueue = makeState('hustle_hash_1');
    sQueue.waitress.pos = { x: 485, y: 600 }; // far from wheel so DROP_ORDER_WHEEL stays currentTask
    sQueue.waitress.hands = [{ kind: 'ORDER_TICKET', tableId: 'table_1', dishId: 'gs_cheeseburger' }];
    sQueue.kitchen.passSlots[0].dishId = 'gs_cheeseburger';
    sQueue.kitchen.passSlots[0].tableId = 'table_2';
    sQueue.kitchen.passSlots[0].tableNumber = 2;

    sQueue = dispatchAction(sQueue, { type: 'TAP_ORDER_WHEEL' });
    sQueue = dispatchAction(sQueue, { type: 'TAP_COFFEE_STATION' });
    sQueue = dispatchAction(sQueue, { type: 'TAP_PASS_SLOT', slotIndex: 0 });
    expect(sQueue.waitress.currentTask?.actionType).toBe('DROP_ORDER_WHEEL');
    expect(sQueue.waitress.queue.map((q) => q.actionType)).toEqual([
      'PICK_UP_COFFEE',
      'PICK_UP_COOKED_DISH',
    ]);
    // Re-tapping Order Wheel also must NOT enqueue a duplicate DROP_ORDER_WHEEL
    sQueue = dispatchAction(sQueue, { type: 'TAP_ORDER_WHEEL' });
    expect(sQueue.waitress.queue.filter((q) => q.actionType === 'DROP_ORDER_WHEEL')).toHaveLength(0);

    // 4. Phantom duplicate DROP_ORDER_WHEEL regression B:
    // Holding 0 tickets and walking to bus dirty table_1 -> TAP_PASS_SLOT must NOT inject DROP_ORDER_WHEEL!
    let sBus = makeState('hustle_hash_1');
    sBus.waitress.pos = { x: 835, y: 560 };
    sBus.tables[0].cleanState = 'dirty';
    sBus.tables[0].dirtyDishCount = 2;
    sBus.kitchen.passSlots[0].dishId = 'gs_cheeseburger';
    sBus.kitchen.passSlots[0].tableId = 'table_2';
    sBus.kitchen.passSlots[0].tableNumber = 2;

    sBus = dispatchAction(sBus, { type: 'TAP_TABLE', tableId: 'table_1' });
    sBus = dispatchAction(sBus, { type: 'TAP_PASS_SLOT', slotIndex: 0 });
    expect(sBus.waitress.currentTask?.actionType).toBe('INTERACT_TABLE');
    expect(sBus.waitress.queue.map((q) => q.actionType)).toEqual(['PICK_UP_COOKED_DISH']);

    // 5. TAP_JUKEBOX when bombed AND cooling down rejects with 'station_disabled' (not 'station_not_ready')
    let sJukeBomb = makeState('moonbase_malt_5');
    sJukeBomb.stations.jukebox.cooldownTimer = 5.0;
    applyStationBomb(sJukeBomb, 'jukebox');
    sJukeBomb = dispatchAction(sJukeBomb, { type: 'TAP_JUKEBOX' });
    const jukeRej = consumeEvents(sJukeBomb).events.find((e) => e.type === 'ACTION_REJECTED');
    expect(jukeRej?.type).toBe('ACTION_REJECTED');
    if (jukeRej?.type === 'ACTION_REJECTED') {
      expect(jukeRej.reason).toBe('station_disabled');
    }

    // 6. Exact-duration Last Call boundary (shiftDurationSec = 74.0s on hustle_hash_1)
    let sLastCall = makeState('hustle_hash_1');
    // Keep one seated party so shift stays in 'last_call' instead of immediately finalizing
    sLastCall = stepSimulation(sLastCall, 3.5);
    sLastCall = dispatchAction(sLastCall, {
      type: 'SEAT_PARTY',
      partyId: sLastCall.waitingQueueIds[0],
      tableId: 'table_1',
    });
    // Freeze party hearts high and advance to exact shiftDurationSec (74.0s)
    sLastCall.parties[0].state = 'EATING';
    sLastCall.parties[0].stateDuration = 200;
    sLastCall.nextWaveIndex = sLastCall.totalPlannedParties;
    const dtToExact = sLastCall.shiftDurationSec - sLastCall.elapsedSec;
    sLastCall = stepSimulation(sLastCall, dtToExact);
    expect(sLastCall.status).toBe('last_call');
  });

  it('clears selectedPartyId on rejected tap-to-seat attempts (table_occupied, table_dirty, table_too_small, mopsy_needs_menu, missing target) so immediate follow-up TAP_TABLE interacts cleanly', () => {
    // 1. table_occupied: TAP_WAITING_PARTY -> SEAT_PARTY rejected clears selection & lets next TAP_TABLE take order
    let s = makeState('hustle_hash_1');
    s = stepSimulation(s, 3.5); // Wave 1 (p1) waiting in line
    const p1Id = s.waitingQueueIds[0];
    expect(p1Id).toBeDefined();
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: p1Id, tableId: 'table_1' });

    // Advance until p1 is READY_TO_ORDER at table_1 and Wave 2 (p2) has reached WAITING_IN_LINE
    for (let i = 0; i < 300; i++) {
      s = stepSimulation(s, 0.1);
      const p1 = s.parties.find((p) => p.id === p1Id);
      const p2 = s.parties.find((p) => p.id === s.waitingQueueIds[0]);
      if (p1?.state === 'READY_TO_ORDER' && p2?.state === 'WAITING_IN_LINE') {
        break;
      }
    }
    const p2Id = s.waitingQueueIds[0];
    expect(p2Id).toBeDefined();
    expect(s.parties.find((p) => p.id === p1Id)?.state).toBe('READY_TO_ORDER');
    expect(s.parties.find((p) => p.id === p2Id)?.state).toBe('WAITING_IN_LINE');
    s = consumeEvents(s).state;

    const p2BeforeOcc = s.parties.find((p) => p.id === p2Id)!;
    const p2HeartsBeforeOcc = p2BeforeOcc.hearts;
    const p2SlotBeforeOcc = p2BeforeOcc.queueSlot;

    // Select p2 via TAP_WAITING_PARTY then attempt rejected SEAT_PARTY onto occupied table_1
    s = dispatchAction(s, { type: 'TAP_WAITING_PARTY', partyId: p2Id });
    expect(s.selectedPartyId).toBe(p2Id);
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: p2Id, tableId: 'table_1' });

    const occConsumed = consumeEvents(s);
    s = occConsumed.state;
    const occRej = occConsumed.events.find((e) => e.type === 'ACTION_REJECTED');
    expect(occRej?.type).toBe('ACTION_REJECTED');
    if (occRej?.type === 'ACTION_REJECTED') {
      expect(occRej.reason).toBe('table_occupied');
      expect(occRej.targetId).toBe('table_1');
    }
    expect(s.selectedPartyId).toBeNull();

    const p2AfterOcc = s.parties.find((p) => p.id === p2Id)!;
    expect(p2AfterOcc.state).toBe('WAITING_IN_LINE');
    expect(p2AfterOcc.hearts).toBe(p2HeartsBeforeOcc);
    expect(p2AfterOcc.queueSlot).toBe(p2SlotBeforeOcc);
    expect(s.waitingQueueIds[0]).toBe(p2Id);

    // Also verify SELECT_WAITING_PARTY -> TAP_TABLE delegation path clears selection on table_occupied
    s = dispatchAction(s, { type: 'SELECT_WAITING_PARTY', partyId: p2Id });
    expect(s.selectedPartyId).toBe(p2Id);
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    const occTapConsumed = consumeEvents(s);
    s = occTapConsumed.state;
    const occTapRej = occTapConsumed.events.find((e) => e.type === 'ACTION_REJECTED');
    expect(occTapRej?.type).toBe('ACTION_REJECTED');
    if (occTapRej?.type === 'ACTION_REJECTED') {
      expect(occTapRej.reason).toBe('table_occupied');
    }
    expect(s.selectedPartyId).toBeNull();

    // Immediate follow-up TAP_TABLE on occupied table_1 MUST dispatch INTERACT_TABLE and take p1's order
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    expect(s.waitress.currentTask?.actionType).toBe('INTERACT_TABLE');
    expect(s.waitress.currentTask?.targetId).toBe('table_1');
    for (let i = 0; i < 120; i++) {
      s = stepSimulation(s, 0.1);
      if (s.parties.find((p) => p.id === p1Id)?.state === 'WAITING_FOR_FOOD') {
        break;
      }
    }
    expect(s.parties.find((p) => p.id === p1Id)?.state).toBe('WAITING_FOR_FOOD');
    expect(s.waitress.hands.some((h) => h.kind === 'ORDER_TICKET' && h.tableId === 'table_1')).toBe(true);

    // 2. table_dirty: rejected SEAT_PARTY clears selection & immediate follow-up TAP_TABLE buses dirty dishes
    s.tables[1].cleanState = 'dirty';
    s.tables[1].dirtyDishCount = 2;
    s.tables[1].occupiedByPartyId = null;
    s = consumeEvents(s).state;

    const p2BeforeDirty = s.parties.find((p) => p.id === p2Id)!;
    const p2HeartsBeforeDirty = p2BeforeDirty.hearts;
    const p2SlotBeforeDirty = p2BeforeDirty.queueSlot;

    s = dispatchAction(s, { type: 'TAP_WAITING_PARTY', partyId: p2Id });
    expect(s.selectedPartyId).toBe(p2Id);
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: p2Id, tableId: 'table_2' });

    const dirtyConsumed = consumeEvents(s);
    s = dirtyConsumed.state;
    const dirtyRej = dirtyConsumed.events.find((e) => e.type === 'ACTION_REJECTED');
    expect(dirtyRej?.type).toBe('ACTION_REJECTED');
    if (dirtyRej?.type === 'ACTION_REJECTED') {
      expect(dirtyRej.reason).toBe('table_dirty');
      expect(dirtyRej.targetId).toBe('table_2');
    }
    expect(s.selectedPartyId).toBeNull();
    const p2AfterDirty = s.parties.find((p) => p.id === p2Id)!;
    expect(p2AfterDirty.state).toBe('WAITING_IN_LINE');
    expect(p2AfterDirty.hearts).toBe(p2HeartsBeforeDirty);
    expect(p2AfterDirty.queueSlot).toBe(p2SlotBeforeDirty);

    // Immediate follow-up TAP_TABLE on dirty table_2 MUST dispatch INTERACT_TABLE and bus dishes cleanly
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_2' });
    const dirtyTask = s.waitress.currentTask ?? s.waitress.queue[0];
    expect(dirtyTask?.actionType).toBe('INTERACT_TABLE');
    expect(dirtyTask?.targetId).toBe('table_2');
    for (let i = 0; i < 120; i++) {
      s = stepSimulation(s, 0.1);
      if (s.tables[1].cleanState === 'clean') {
        break;
      }
    }
    expect(s.tables[1].cleanState).toBe('clean');
    expect(s.waitress.hands.some((h) => h.kind === 'DIRTY_DISHES' && h.tableId === 'table_2')).toBe(true);

    // Missing table target also clears selectedPartyId cleanly
    s = dispatchAction(s, { type: 'SELECT_WAITING_PARTY', partyId: p2Id });
    expect(s.selectedPartyId).toBe(p2Id);
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: p2Id, tableId: 'table_missing' });
    expect(s.selectedPartyId).toBeNull();

    // 3. table_too_small: 4-top Odo rejected at 2-top table_1 on lagoon_luau_1 clears selection
    let sSmall = makeState('lagoon_luau_1');
    for (let i = 0; i < 200; i++) {
      sSmall = stepSimulation(sSmall, 0.1);
      const fourTop = sSmall.parties.find((p) => p.size === 4 && p.state === 'WAITING_IN_LINE');
      if (fourTop) break;
    }
    const fourTop = sSmall.parties.find((p) => p.size === 4 && p.state === 'WAITING_IN_LINE')!;
    expect(fourTop).toBeDefined();
    expect(sSmall.tables[0].capacity).toBe(2);
    const smallHeartsBefore = fourTop.hearts;
    const smallSlotBefore = fourTop.queueSlot;
    sSmall = consumeEvents(sSmall).state;

    sSmall = dispatchAction(sSmall, { type: 'SELECT_WAITING_PARTY', partyId: fourTop.id });
    expect(sSmall.selectedPartyId).toBe(fourTop.id);
    sSmall = dispatchAction(sSmall, { type: 'TAP_TABLE', tableId: 'table_1' });

    const smallConsumed = consumeEvents(sSmall);
    sSmall = smallConsumed.state;
    const smallRej = smallConsumed.events.find((e) => e.type === 'ACTION_REJECTED');
    expect(smallRej?.type).toBe('ACTION_REJECTED');
    if (smallRej?.type === 'ACTION_REJECTED') {
      expect(smallRej.reason).toBe('table_too_small');
      expect(smallRej.targetId).toBe('table_1');
    }
    expect(sSmall.selectedPartyId).toBeNull();
    const fourTopAfter = sSmall.parties.find((p) => p.id === fourTop.id)!;
    expect(fourTopAfter.state).toBe('WAITING_IN_LINE');
    expect(fourTopAfter.hearts).toBe(smallHeartsBefore);
    expect(fourTopAfter.queueSlot).toBe(smallSlotBefore);

    // 4. mopsy_needs_menu: blue-heart Mopsy rejected at clean booth on lagoon_luau_2 clears selection
    let sMopsy = makeState('lagoon_luau_2');
    for (let i = 0; i < 200; i++) {
      sMopsy = stepSimulation(sMopsy, 0.1);
      const mopsy = sMopsy.parties.find(
        (p) => p.archetype === 'mopsy' && p.state === 'WAITING_BLUE_HEARTS',
      );
      if (mopsy) break;
    }
    const mopsy = sMopsy.parties.find(
      (p) => p.archetype === 'mopsy' && p.state === 'WAITING_BLUE_HEARTS',
    )!;
    expect(mopsy).toBeDefined();
    const mopsyHeartsBefore = mopsy.hearts;
    const mopsySlotBefore = mopsy.queueSlot;
    sMopsy = consumeEvents(sMopsy).state;

    sMopsy = dispatchAction(sMopsy, { type: 'TAP_WAITING_PARTY', partyId: mopsy.id });
    expect(sMopsy.selectedPartyId).toBe(mopsy.id);
    sMopsy = dispatchAction(sMopsy, {
      type: 'SEAT_PARTY',
      partyId: mopsy.id,
      tableId: 'table_1',
    });

    const mopsyConsumed = consumeEvents(sMopsy);
    sMopsy = mopsyConsumed.state;
    const mopsyRej = mopsyConsumed.events.find((e) => e.type === 'ACTION_REJECTED');
    expect(mopsyRej?.type).toBe('ACTION_REJECTED');
    if (mopsyRej?.type === 'ACTION_REJECTED') {
      expect(mopsyRej.reason).toBe('mopsy_needs_menu');
      expect(mopsyRej.targetId).toBe(mopsy.id);
    }
    expect(sMopsy.selectedPartyId).toBeNull();
    const mopsyAfter = sMopsy.parties.find((p) => p.id === mopsy.id)!;
    expect(mopsyAfter.state).toBe('WAITING_BLUE_HEARTS');
    expect(mopsyAfter.blueHearts).toBe(true);
    expect(mopsyAfter.hearts).toBe(mopsyHeartsBefore);
    expect(mopsyAfter.queueSlot).toBe(mopsySlotBefore);
  });

  it('snaps WAITING_IN_LINE and WAITING_BLUE_HEARTS parties immediately on queue reassignment while preserving smooth ARRIVING walk-in (BUG-3 hitbox race regression)', () => {
    // 1. ARRIVING walk-in animation preserved + WAITING_IN_LINE immediate Slot 0 snap on seating
    const gsLayout = VENUE_LAYOUTS.hustle_hash.stations;
    const gsDoor = gsLayout.doorPos;
    const gsSlot0 = gsLayout.queueSlots[0];
    const gsSlot1 = gsLayout.queueSlots[1];

    let s = makeState('hustle_hash_1', { seed: 1011 });
    // Spawn Wave 1 (delaySec = 2) -> ARRIVING near entrance door (NOT teleported to Slot 0)
    s = stepSimulation(s, 2.05);
    expect(s.waitingQueueIds).toHaveLength(1);
    const p1Id = s.waitingQueueIds[0];
    const p1Spawned = s.parties.find((p) => p.id === p1Id)!;
    expect(p1Spawned.state).toBe('ARRIVING');
    expect(p1Spawned.queueSlot).toBe(0);
    expect(p1Spawned.targetPos).toEqual({ x: gsSlot0.x, y: gsSlot0.y });
    // After 2.05s (2 substeps past delaySec=2.0 at 380 px/s = 38 px), Wave 1 is near the door (~378 px total walk)
    expect(Math.hypot(p1Spawned.pos.x - gsDoor.x, p1Spawned.pos.y - gsDoor.y)).toBeLessThan(50);
    expect(p1Spawned.pos.y).toBeGreaterThan(gsSlot0.y + 300);
    expect(hitTestWorld(s, gsSlot0.x, gsSlot0.y)).toBeNull();

    // Walks smoothly partway up the carpet while still ARRIVING
    s = stepSimulation(s, 0.25);
    const p1MidWalk = s.parties.find((p) => p.id === p1Id)!;
    expect(p1MidWalk.state).toBe('ARRIVING');
    expect(p1MidWalk.pos.y).toBeLessThan(p1Spawned.pos.y);
    expect(p1MidWalk.pos.y).toBeGreaterThan(gsSlot0.y + 50);

    // Enable 1.5x shift speed (where old 240 px/s slide became 360 px/s -> 83.3 ms hitbox escape window)
    s = dispatchAction(s, { type: 'SET_SPEED', speed: 1.5 });

    // Advance until Wave 1 (Slot 0) & Wave 2 (Slot 1) are WAITING_IN_LINE AND Wave 3 is ARRIVING mid-carpet
    for (let i = 0; i < 300; i++) {
      s = stepSimulation(s, 0.05);
      if (s.waitingQueueIds.length >= 3) {
        const q0 = s.parties.find((p) => p.id === s.waitingQueueIds[0]);
        const q1 = s.parties.find((p) => p.id === s.waitingQueueIds[1]);
        const q2 = s.parties.find((p) => p.id === s.waitingQueueIds[2]);
        if (
          q0?.state === 'WAITING_IN_LINE' &&
          q1?.state === 'WAITING_IN_LINE' &&
          q2?.state === 'ARRIVING'
        ) {
          break;
        }
      }
    }
    expect(s.waitingQueueIds).toHaveLength(3);
    const p2Id = s.waitingQueueIds[1];
    const p3Id = s.waitingQueueIds[2];
    const p2Before = s.parties.find((p) => p.id === p2Id)!;
    const p3Before = s.parties.find((p) => p.id === p3Id)!;
    expect(p2Before.state).toBe('WAITING_IN_LINE');
    expect(p2Before.queueSlot).toBe(1);
    expect(p2Before.pos).toEqual({ x: gsSlot1.x, y: gsSlot1.y });
    expect(p3Before.state).toBe('ARRIVING');
    const p3PosBeforeSeat = { x: p3Before.pos.x, y: p3Before.pos.y };
    expect(p3PosBeforeSeat.y).toBeGreaterThan(gsSlot1.y + 100);

    // Seat Slot 0 (p1) -> Slot 1 (p2) MUST snap immediately to Slot 0 on the exact same action
    s = dispatchAction(s, { type: 'SEAT_PARTY', partyId: p1Id, tableId: 'table_1' });

    const p2AfterSeat = s.parties.find((p) => p.id === p2Id)!;
    expect(p2AfterSeat.state).toBe('WAITING_IN_LINE');
    expect(p2AfterSeat.queueSlot).toBe(0);
    expect(p2AfterSeat.targetPos).toEqual({ x: gsSlot0.x, y: gsSlot0.y });
    expect(p2AfterSeat.pos).toEqual({ x: gsSlot0.x, y: gsSlot0.y });
    expect(p2AfterSeat.pos).not.toBe(p2AfterSeat.targetPos);
    expect(p2AfterSeat.pos).not.toBe(gsSlot0);

    // hitTestWorld & getWorldInteractiveEntries immediately agree on Slot 0 (0 ms race window!)
    const hitImmediate = hitTestWorld(s, gsSlot0.x, gsSlot0.y);
    expect(hitImmediate?.kind).toBe('waiting_party');
    expect(hitImmediate?.id).toBe(p2Id);
    expect(hitTestWorld(s, gsSlot1.x, gsSlot1.y)?.id).not.toBe(p2Id);
    const entryP2 = getWorldInteractiveEntries(s).find(
      (e) => e.kind === 'waiting_party' && e.id === p2Id,
    );
    expect(entryP2?.worldPos).toEqual({ x: gsSlot0.x, y: gsSlot0.y });

    // ARRIVING p3 was NOT teleported; its targetPos updated to Slot 1 while pos stayed mid-walk
    const p3AfterSeat = s.parties.find((p) => p.id === p3Id)!;
    expect(p3AfterSeat.state).toBe('ARRIVING');
    expect(p3AfterSeat.queueSlot).toBe(1);
    expect(p3AfterSeat.targetPos).toEqual({ x: gsSlot1.x, y: gsSlot1.y });
    expect(p3AfterSeat.pos).toEqual(p3PosBeforeSeat);

    // Across 5 subsequent 0.05s steps at 1.5x (250 ms real time >> old 83.3 ms escape window),
    // p2 stays rock-steady at Slot 0 while p3 smoothly walks closer to Slot 1
    let prevP3Y = p3AfterSeat.pos.y;
    for (let stepIdx = 0; stepIdx < 5; stepIdx++) {
      s = stepSimulation(s, 0.05);
      const p2Tick = s.parties.find((p) => p.id === p2Id)!;
      const p3Tick = s.parties.find((p) => p.id === p3Id)!;
      expect(p2Tick.pos).toEqual({ x: gsSlot0.x, y: gsSlot0.y });
      expect(hitTestWorld(s, gsSlot0.x, gsSlot0.y)?.id).toBe(p2Id);
      expect(p3Tick.pos.y).toBeLessThan(prevP3Y);
      prevP3Y = p3Tick.pos.y;
    }

    // 2. WAITING_BLUE_HEARTS (Mopsy on lagoon_luau_2) snaps cleanly when Slot 0 is seated,
    //    and BUG-1 rejection selection-clear remains intact right after snap
    const dsSlots = VENUE_LAYOUTS.lagoon_luau.stations.queueSlots;
    let sHen = makeState('lagoon_luau_2', { seed: 2022 });
    for (let i = 0; i < 300; i++) {
      sHen = stepSimulation(sHen, 0.05);
      const q0 = sHen.parties.find((p) => p.id === sHen.waitingQueueIds[0]);
      const q1 = sHen.parties.find((p) => p.id === sHen.waitingQueueIds[1]);
      if (q0?.state === 'WAITING_IN_LINE' && q1?.state === 'WAITING_BLUE_HEARTS') {
        break;
      }
    }
    const dsWave1Id = sHen.waitingQueueIds[0];
    const mopsyId = sHen.waitingQueueIds[1];
    const mopsyBefore = sHen.parties.find((p) => p.id === mopsyId)!;
    expect(mopsyBefore.archetype).toBe('mopsy');
    expect(mopsyBefore.state).toBe('WAITING_BLUE_HEARTS');
    expect(mopsyBefore.pos).toEqual({ x: dsSlots[1].x, y: dsSlots[1].y });

    sHen = dispatchAction(sHen, { type: 'SEAT_PARTY', partyId: dsWave1Id, tableId: 'table_1' });
    const mopsySnapped = sHen.parties.find((p) => p.id === mopsyId)!;
    expect(mopsySnapped.state).toBe('WAITING_BLUE_HEARTS');
    expect(mopsySnapped.blueHearts).toBe(true);
    expect(mopsySnapped.queueSlot).toBe(0);
    expect(mopsySnapped.targetPos).toEqual({ x: dsSlots[0].x, y: dsSlots[0].y });
    expect(mopsySnapped.pos).toEqual({ x: dsSlots[0].x, y: dsSlots[0].y });
    expect(hitTestWorld(sHen, dsSlots[0].x, dsSlots[0].y)?.id).toBe(mopsyId);

    sHen = stepSimulation(sHen, 0.05);
    expect(sHen.parties.find((p) => p.id === mopsyId)!.pos).toEqual({
      x: dsSlots[0].x,
      y: dsSlots[0].y,
    });

    // BUG-1 verification after snap: rejected seating of uncured Mopsy clears selectedPartyId
    sHen = dispatchAction(sHen, { type: 'TAP_WAITING_PARTY', partyId: mopsyId });
    expect(sHen.selectedPartyId).toBe(mopsyId);
    sHen = dispatchAction(sHen, { type: 'SEAT_PARTY', partyId: mopsyId, tableId: 'table_2' });
    expect(sHen.selectedPartyId).toBeNull();
    const henRej = consumeEvents(sHen).events.find((e) => e.type === 'ACTION_REJECTED');
    expect(henRej?.type === 'ACTION_REJECTED' && henRej.reason).toBe('mopsy_needs_menu');

    // 3. Gus Gobble line-cutting (moonbase_malt_1): newcomer cuts in while ARRIVING from door,
    //    and WAITING_IN_LINE Gus immediately snaps back to Slot 1 with zero hitbox drift
    const rdLayout = VENUE_LAYOUTS.moonbase_malt.stations;
    const rdSlot0 = rdLayout.queueSlots[0];
    const rdSlot1 = rdLayout.queueSlots[1];
    let sGus = makeState('moonbase_malt_1', { seed: 3033 });

    // Wait for Wave 1 (t=2, poppy) -> seat her at table_1 so Wave 2 (t=9, gus) takes Slot 0
    for (let i = 0; i < 120; i++) {
      sGus = stepSimulation(sGus, 0.05);
      if (sGus.parties.some((p) => p.state === 'WAITING_IN_LINE')) break;
    }
    sGus = dispatchAction(sGus, {
      type: 'SEAT_PARTY',
      partyId: sGus.waitingQueueIds[0],
      tableId: 'table_1',
    });

    // Advance until Wave 2 (gus) is WAITING_IN_LINE at Slot 0, just before Wave 3 (t=17, tilly)
    for (let i = 0; i < 300; i++) {
      sGus = stepSimulation(sGus, 0.05);
      const gus = sGus.parties.find((p) => p.archetype === 'gus');
      if (gus?.state === 'WAITING_IN_LINE' && sGus.elapsedSec >= 16.85) break;
    }
    const gusBefore = sGus.parties.find((p) => p.archetype === 'gus')!;
    expect(gusBefore.state).toBe('WAITING_IN_LINE');
    expect(gusBefore.queueSlot).toBe(0);
    expect(gusBefore.pos).toEqual({ x: rdSlot0.x, y: rdSlot0.y });
    expect(sGus.waitingQueueIds).toEqual([gusBefore.id]);

    // Step past t=17.0s so Wave 3 (tilly) spawns ARRIVING and cuts ahead of Gus!
    for (let i = 0; i < 10; i++) {
      sGus = stepSimulation(sGus, 0.05);
      if (sGus.waitingQueueIds.length >= 2) break;
    }
    expect(sGus.waitingQueueIds).toHaveLength(2);
    const cutterId = sGus.waitingQueueIds[0];
    expect(sGus.waitingQueueIds[1]).toBe(gusBefore.id);

    const cutter = sGus.parties.find((p) => p.id === cutterId)!;
    const gusAfterCut = sGus.parties.find((p) => p.id === gusBefore.id)!;

    // Newcomer cuts in at Slot 0 but continues walking smoothly from door (NOT teleported)
    expect(cutter.archetype).toBe('tilly');
    expect(cutter.state).toBe('ARRIVING');
    expect(cutter.queueSlot).toBe(0);
    expect(cutter.targetPos).toEqual({ x: rdSlot0.x, y: rdSlot0.y });
    expect(cutter.pos.y).toBeGreaterThan(rdSlot0.y + 200);

    // Gus immediately snapped to Slot 1 with rock-steady hitbox
    expect(gusAfterCut.state).toBe('WAITING_IN_LINE');
    expect(gusAfterCut.queueSlot).toBe(1);
    expect(gusAfterCut.targetPos).toEqual({ x: rdSlot1.x, y: rdSlot1.y });
    expect(gusAfterCut.pos).toEqual({ x: rdSlot1.x, y: rdSlot1.y });
    expect(hitTestWorld(sGus, rdSlot1.x, rdSlot1.y)?.id).toBe(gusAfterCut.id);

    // Subsequent step preserves Gus's exact Slot 1 hitbox while cutter walks toward Slot 0
    const cutterYBefore = cutter.pos.y;
    sGus = stepSimulation(sGus, 0.05);
    expect(sGus.parties.find((p) => p.id === gusAfterCut.id)!.pos).toEqual({
      x: rdSlot1.x,
      y: rdSlot1.y,
    });
    expect(hitTestWorld(sGus, rdSlot1.x, rdSlot1.y)?.id).toBe(gusAfterCut.id);
    expect(sGus.parties.find((p) => p.id === cutterId)!.pos.y).toBeLessThan(cutterYBefore);
  });

  it('TAP_WAITING_PARTY counts uncommitted menus so committing Mopsy menu never locks out Poppy/Fizz tap-to-seat, while upgraded 2-menu Podium queues two deliveries cleanly', () => {
    const injectWaiting = (
      state: GameState,
      archetype: CustomerArchetypeId,
      colors: SeatColor[],
    ): CustomerParty => {
      const arch = CUSTOMER_ARCHETYPES[archetype];
      const slotPos = VENUE_LAYOUTS[state.venueId].stations.queueSlots[0];
      const party: CustomerParty = {
        id: `party_${state.nextEntitySeq++}`,
        archetype,
        isVip: arch.isVip,
        size: colors.length,
        seatColors: [...colors],
        hearts: arch.initialHearts,
        maxHearts: arch.baseHearts,
        blueHearts: arch.startsBlueHearts,
        moodTier: arch.startsBlueHearts ? 'neutral' : 'happy',
        state: arch.startsBlueHearts ? 'WAITING_BLUE_HEARTS' : 'WAITING_IN_LINE',
        stateTimer: 0,
        stateDuration: 0,
        assignedTableId: null,
        queueSlot: null,
        pos: { ...slotPos },
        targetPos: { ...slotPos },
        facing: 'right',
        coursesRemaining: arch.defaultCourses,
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
        spawnedAtSec: state.elapsedSec,
      };
      state.parties.push(party);
      insertPartyIntoWaitingQueue(state, party);
      return party;
    };

    const base = makeState('lagoon_luau_2', { seed: 2022 });
    base.nextWaveIndex = base.totalPlannedParties;
    base.nextSpillAtSec = 0;
    base.waitress.pos = { x: 900, y: 500 }; // Far from podium so PICK_UP_MENU stays active
    const poppy = injectWaiting(base, 'poppy', ['red', 'red']);
    const mopsy = injectWaiting(base, 'mopsy', ['blue', 'blue']);
    const fizz = injectWaiting(base, 'fizz', ['green', 'green']);

    // Commit 1 menu from Podium -> Mopsy
    let committed = dispatchAction(base, { type: 'TAP_PODIUM' });
    committed = dispatchAction(committed, { type: 'TAP_WAITING_PARTY', partyId: mopsy.id });
    committed = consumeEvents(committed).state;

    expect(committed.waitress.currentTask?.actionType).toBe('PICK_UP_MENU');
    expect(committed.waitress.queue.map((q) => `${q.actionType}:${q.targetId}`)).toEqual([
      `DELIVER_MENU:${mopsy.id}`,
    ]);

    // Branch A: Tapping Poppy MUST select her for tap-to-seat (NOT queue phantom DELIVER_MENU(poppy))
    let branchRosie = dispatchAction(committed, { type: 'TAP_WAITING_PARTY', partyId: poppy.id });
    expect(branchRosie.selectedPartyId).toBe(poppy.id);
    expect(branchRosie.waitress.queue.map((q) => `${q.actionType}:${q.targetId}`)).toEqual([
      `DELIVER_MENU:${mopsy.id}`,
    ]);
    branchRosie = dispatchAction(branchRosie, { type: 'TAP_TABLE', tableId: 'table_1' });
    expect(branchRosie.tables.find((t) => t.id === 'table_1')!.occupiedByPartyId).toBe(poppy.id);

    // Step forward: Dizzy still finishes fetching menu and cures Mopsy!
    branchRosie = stepSimulation(branchRosie, 6.0);
    const mopsyCured = branchRosie.parties.find((p) => p.id === mopsy.id)!;
    expect(mopsyCured.blueHearts).toBe(false);
    expect(mopsyCured.state).toBe('WAITING_IN_LINE');

    // Branch B: Tapping Fizz while single menu is committed to Mopsy MUST select Fizz with ZERO fizz_rejects_menu rejection
    const branchShakes = dispatchAction(committed, {
      type: 'TAP_WAITING_PARTY',
      partyId: fizz.id,
    });
    expect(branchShakes.selectedPartyId).toBe(fizz.id);
    expect(consumeEvents(branchShakes).events.some((e) => e.type === 'ACTION_REJECTED')).toBe(
      false,
    );

    // Branch C: Upgraded host_podium: 2 with 2 PICK_UP_MENU tasks cleanly queues 2 DELIVER_MENU tasks
    const sUp = makeState('lagoon_luau_2', { seed: 2023, upgrades: { host_podium: 2 } });
    sUp.nextWaveIndex = sUp.totalPlannedParties;
    sUp.nextSpillAtSec = 0;
    sUp.waitress.pos = { x: 900, y: 500 };
    const uMopsy = injectWaiting(sUp, 'mopsy', ['blue', 'blue']);
    const uRosie = injectWaiting(sUp, 'poppy', ['red', 'red']);
    const uShakes = injectWaiting(sUp, 'fizz', ['green', 'green']);

    let sDual = dispatchAction(sUp, { type: 'TAP_PODIUM' });
    sDual = dispatchAction(sDual, { type: 'TAP_PODIUM' });
    sDual = dispatchAction(sDual, { type: 'TAP_WAITING_PARTY', partyId: uMopsy.id });
    sDual = dispatchAction(sDual, { type: 'TAP_WAITING_PARTY', partyId: uRosie.id });
    expect(sDual.waitress.currentTask?.actionType).toBe('PICK_UP_MENU');
    expect(sDual.waitress.queue.map((q) => `${q.actionType}:${q.targetId}`)).toEqual([
      'PICK_UP_MENU:podium',
      `DELIVER_MENU:${uMopsy.id}`,
      `DELIVER_MENU:${uRosie.id}`,
    ]);
    // Both menus now committed -> 3rd tap on Fizz selects Fizz cleanly without rejection
    sDual = consumeEvents(sDual).state;
    sDual = dispatchAction(sDual, { type: 'TAP_WAITING_PARTY', partyId: uShakes.id });
    expect(sDual.selectedPartyId).toBe(uShakes.id);
    expect(consumeEvents(sDual).events.some((e) => e.type === 'ACTION_REJECTED')).toBe(false);
  });

  it('TAP_TABLE on an empty clean booth with no selected party is a silent no-op while Dizzy is busy and at 8/8 queue cap', () => {
    let s = makeState('hustle_hash_1', {
      seed: 96001,
      upgrades: { coffee_machine: 2, host_podium: 2 },
    });
    s.nextWaveIndex = s.totalPlannedParties;
    s.waitress.pos = { x: 1000, y: 650 };

    // Busy Dizzy (1 currentTask, 0 queued)
    s = dispatchAction(s, { type: 'TAP_PODIUM' });
    s = consumeEvents(s).state;
    expect(s.waitress.currentTask?.actionType).toBe('PICK_UP_MENU');
    expect(s.waitress.queue).toHaveLength(0);

    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_1' });
    expect(s.waitress.queue).toHaveLength(0);
    expect(consumeEvents(s).events).toHaveLength(0);

    // Fill queue to exact MAX_WAITRESS_ACTION_QUEUE (8)
    for (let i = 0; i < MAX_WAITRESS_ACTION_QUEUE; i++) {
      s = dispatchAction(s, { type: i % 2 === 0 ? 'TAP_COFFEE_STATION' : 'TAP_PODIUM' });
    }
    s = consumeEvents(s).state;
    expect(s.waitress.queue).toHaveLength(MAX_WAITRESS_ACTION_QUEUE);

    // Tapping empty clean booth at 8/8 MUST NOT emit queue_full rejection
    s = dispatchAction(s, { type: 'TAP_TABLE', tableId: 'table_2' });
    expect(s.waitress.queue).toHaveLength(MAX_WAITRESS_ACTION_QUEUE);
    expect(consumeEvents(s).events).toHaveLength(0);
  });

  it('createInitialState rejects prototype levelIds and clamps NaN, negative, float, out-of-range, and venue-invalid upgrade tiers', () => {
    for (const protoId of ['toString', 'constructor', 'valueOf', '__proto__', 'hasOwnProperty']) {
      expect(() =>
        createInitialState({
          levelId: protoId,
          seed: 1,
          upgrades: { ...DEFAULT_VENUE_UPGRADES },
          decor: { ...DEFAULT_VENUE_DECOR.hustle_hash },
          activeBoosts: [],
          equippedHat: 'none',
        }),
      ).toThrow(/Unknown levelId/);
    }

    const sanitized = createInitialState({
      levelId: 'hustle_hash_1',
      seed: 42,
      upgrades: {
        ...DEFAULT_VENUE_UPGRADES,
        waitress_shoes: Number.NaN,
        coffee_machine: -5,
        dish_bin: 1.7,
        stove_grill: 99,
        snack_counter: 2, // invalid in hustle_hash -> forced to 0
      },
      decor: { ...DEFAULT_VENUE_DECOR.hustle_hash },
      activeBoosts: [],
      equippedHat: 'none',
    });

    expect(sanitized.upgrades.waitress_shoes).toBe(0);
    expect(sanitized.waitress.shoeTier).toBe(0);
    expect(Number.isFinite(sanitized.waitress.speed)).toBe(true);
    expect(sanitized.upgrades.coffee_machine).toBe(0);
    expect(sanitized.stations.coffee.tier).toBe(0);
    expect(sanitized.upgrades.dish_bin).toBe(1);
    expect(sanitized.stations.dishBin.tier).toBe(1);
    expect(sanitized.upgrades.stove_grill).toBe(3);
    expect(sanitized.upgrades.snack_counter).toBe(0);
    expect(sanitized.stations.snack.tier).toBe(0);
    expect(sanitized.stations.snack.unlocked).toBe(false);
  });

  it('handles invalid/extreme dtSec, invalid GameAction IDs, double-finalization idempotency, and post-ended no-ops safely', () => {
    const base = makeState('hustle_hash_1', { seed: 96009 });

    // 1. Non-positive / non-finite dtSec returns exact same state reference unchanged
    for (const badDt of [0, -1, -0.05, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(stepSimulation(base, badDt), `dt=${badDt}`).toBe(base);
    }

    // 2. Unknown / invalid GameAction IDs & slotIndices never throw or corrupt invariants
    let sBad = base;
    const badActions: GameAction[] = [
      { type: 'SELECT_WAITING_PARTY', partyId: 'ghost_party' },
      { type: 'SEAT_PARTY', partyId: 'ghost_party', tableId: 'ghost_table' },
      { type: 'TAP_TABLE', tableId: 'ghost_table' },
      { type: 'TAP_PASS_SLOT', slotIndex: -1 },
      { type: 'TAP_PASS_SLOT', slotIndex: 99 },
      { type: 'TAP_PASS_SLOT', slotIndex: Number.NaN },
      { type: 'TAP_PASS_SLOT', slotIndex: 1.5 },
      { type: 'TAP_WAITING_PARTY', partyId: 'ghost_party' },
      { type: 'TAP_SPILL', spillId: 'ghost_spill' },
      { type: 'TAP_JINX_ESCAPING', partyId: 'ghost_jinx' },
      { type: 'TAP_PAPARAZZI', paparazziId: 'ghost_pap' },
      { type: 'TAP_BOSS_ATTACK', attackId: 'ghost_atk' },
      { type: 'TAP_ROCKET_WARNING', rocketId: 'ghost_rocket' },
    ];
    for (const act of badActions) {
      expect(() => {
        sBad = dispatchAction(sBad, act);
      }).not.toThrow();
    }
    expect(sBad.status).toBe('active');
    expect(sBad.walkouts).toBe(0);
    expect(Number.isFinite(sBad.score)).toBe(true);

    // 3. Extreme finite dtSec = Number.MAX_VALUE at 1.5x terminates cleanly with valid ShiftResult
    let sExtreme = dispatchAction(base, { type: 'SET_SPEED', speed: 1.5 });
    sExtreme = stepSimulation(sExtreme, Number.MAX_VALUE);
    expect(['won', 'lost']).toContain(sExtreme.status);
    expect(sExtreme.result).not.toBeNull();
    expect(Number.isFinite(sExtreme.elapsedSec)).toBe(true);
    expect(Number.isFinite(sExtreme.score)).toBe(true);

    // 4. Double-finalization idempotency & post-ended no-ops
    const sFin = makeState('hustle_hash_1', { seed: 96010 });
    sFin.score = 4500;
    sFin.breakdown.orderPoints = 4500;
    sFin.breakdown.totalScore = 4500;
    sFin.partiesServed = sFin.objective.target;
    sFin.objective.current = sFin.objective.target;
    sFin.objective.completed = true;
    const res1 = finalizeShift(sFin, 'completed_all_parties');
    const shiftEndedCount1 = sFin.pendingEvents.filter((e) => e.type === 'SHIFT_ENDED').length;
    const res2 = finalizeShift(sFin, 'completed_all_parties');
    const shiftEndedCount2 = sFin.pendingEvents.filter((e) => e.type === 'SHIFT_ENDED').length;

    expect(res1).toEqual(res2);
    expect(shiftEndedCount1).toBe(1);
    expect(shiftEndedCount2).toBe(1);
    expect(sFin.status).toBe('won');

    // Post-won & post-lost stepSimulation and gameplay dispatchAction return exact state reference
    expect(stepSimulation(sFin, 1.0)).toBe(sFin);
    expect(dispatchAction(sFin, { type: 'TAP_PODIUM' })).toBe(sFin);
    expect(dispatchAction(sFin, { type: 'TAP_TABLE', tableId: 'table_1' })).toBe(sFin);

    expect(stepSimulation(sExtreme, 1.0)).toBe(sExtreme);
    expect(dispatchAction(sExtreme, { type: 'TAP_PODIUM' })).toBe(sExtreme);
  });

  it('tracks causal DROP_DISH_BIN menu discard vs dirty-dish preservation and prunes DELIVER_MENU immediately on SEAT_PARTY', () => {
    const injectWaiting = (
      state: GameState,
      archetype: CustomerArchetypeId,
      colors: SeatColor[],
    ): CustomerParty => {
      const arch = CUSTOMER_ARCHETYPES[archetype];
      const slotPos = VENUE_LAYOUTS[state.venueId].stations.queueSlots[0];
      const party: CustomerParty = {
        id: `party_${state.nextEntitySeq++}`,
        archetype,
        isVip: arch.isVip,
        size: colors.length,
        seatColors: [...colors],
        hearts: arch.initialHearts,
        maxHearts: arch.baseHearts,
        blueHearts: arch.startsBlueHearts,
        moodTier: arch.startsBlueHearts ? 'neutral' : 'happy',
        state: arch.startsBlueHearts ? 'WAITING_BLUE_HEARTS' : 'WAITING_IN_LINE',
        stateTimer: 0,
        stateDuration: 0,
        assignedTableId: null,
        queueSlot: null,
        pos: { ...slotPos },
        targetPos: { ...slotPos },
        facing: 'right',
        coursesRemaining: arch.defaultCourses,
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
        spawnedAtSec: state.elapsedSec,
      };
      state.parties.push(party);
      insertPartyIntoWaitingQueue(state, party);
      return party;
    };

    // Case 1: Dizzy holding [MENU] (0 dirty dishes) with currentTask = DROP_DISH_BIN
    const baseMenuOnly = makeState('lagoon_luau_2', { seed: 96020 });
    baseMenuOnly.nextWaveIndex = baseMenuOnly.totalPlannedParties;
    baseMenuOnly.nextSpillAtSec = 0;
    baseMenuOnly.waitress.pos = { x: 278, y: 330 }; // at Podium, >800px from Dish Bin
    baseMenuOnly.waitress.hands = [{ kind: 'MENU' }];
    const poppy = injectWaiting(baseMenuOnly, 'poppy', ['blue', 'blue']);
    const fizz = injectWaiting(baseMenuOnly, 'fizz', ['green', 'green']);

    const walkingToBin = dispatchAction(baseMenuOnly, { type: 'TAP_DISH_BIN' });
    expect(walkingToBin.waitress.currentTask?.actionType).toBe('DROP_DISH_BIN');
    expect(countUncommittedMenusAtTail(walkingToBin)).toBe(0);

    // Branch 1a: Tapping Poppy selects Poppy (0 phantom DELIVER_MENU) and TAP_TABLE seats table_1 cleanly
    let sRosie = dispatchAction(walkingToBin, { type: 'TAP_WAITING_PARTY', partyId: poppy.id });
    expect(sRosie.selectedPartyId).toBe(poppy.id);
    expect(sRosie.waitress.queue).toEqual([]);
    sRosie = dispatchAction(sRosie, { type: 'TAP_TABLE', tableId: 'table_1' });
    expect(sRosie.tables.find((t) => t.id === 'table_1')!.occupiedByPartyId).toBe(poppy.id);
    expect(sRosie.waitress.queue).toEqual([]);

    // Branch 1b: Tapping Fizz selects Fizz with ZERO fizz_rejects_menu rejection
    const sShakes = dispatchAction(consumeEvents(walkingToBin).state, {
      type: 'TAP_WAITING_PARTY',
      partyId: fizz.id,
    });
    expect(sShakes.selectedPartyId).toBe(fizz.id);
    expect(sShakes.waitress.queue).toEqual([]);
    expect(
      consumeEvents(sShakes).events.filter(
        (e) => e.type === 'ACTION_REJECTED' && e.reason === 'fizz_rejects_menu',
      ),
    ).toHaveLength(0);

    // Case 2 (Control): Dizzy holding [DIRTY_DISHES, MENU] with currentTask = DROP_DISH_BIN
    // Dish Bin dumps ONLY DIRTY_DISHES, preserving MENU -> tapping Mopsy queues DELIVER_MENU and cures Mopsy!
    const baseDirtyAndMenu = makeState('lagoon_luau_2', { seed: 96021 });
    baseDirtyAndMenu.nextWaveIndex = baseDirtyAndMenu.totalPlannedParties;
    baseDirtyAndMenu.nextSpillAtSec = 0;
    baseDirtyAndMenu.waitress.pos = { x: 750, y: 450 };
    baseDirtyAndMenu.waitress.hands = [
      { kind: 'DIRTY_DISHES', tableId: 'table_1', dishCount: 2 },
      { kind: 'MENU' },
    ];
    const mopsy = injectWaiting(baseDirtyAndMenu, 'mopsy', ['purple', 'purple']);

    let sControl = dispatchAction(baseDirtyAndMenu, { type: 'TAP_DISH_BIN' });
    expect(sControl.waitress.currentTask?.actionType).toBe('DROP_DISH_BIN');
    expect(countUncommittedMenusAtTail(sControl)).toBe(1);

    // Subcase: queuing a 2nd DROP_DISH_BIN WOULD discard the preserved MENU -> count drops to 0
    const sDoubleBin = dispatchAction(sControl, { type: 'TAP_DISH_BIN' });
    expect(countUncommittedMenusAtTail(sDoubleBin)).toBe(0);

    // With single DROP_DISH_BIN, tapping Mopsy queues DELIVER_MENU(mopsy) cleanly and cures Mopsy!
    sControl = dispatchAction(sControl, { type: 'TAP_WAITING_PARTY', partyId: mopsy.id });
    expect(sControl.selectedPartyId).toBeNull();
    expect(sControl.waitress.queue.map((q) => `${q.actionType}:${q.targetId}`)).toEqual([
      `DELIVER_MENU:${mopsy.id}`,
    ]);

    sControl = stepSimulation(sControl, 10.0);
    const mopsyCured = sControl.parties.find((p) => p.id === mopsy.id)!;
    expect(mopsyCured.blueHearts).toBe(false);
    expect(mopsyCured.state).toBe('WAITING_IN_LINE');
    expect(sControl.waitress.hands).toEqual([]);
    expect(sControl.stations.dishBin.stackedCount).toBe(1);

    // Case 3: Immediate pruning on SEAT_PARTY releases committed menu for same-tick redirection to Mopsy
    const baseRedirect = makeState('lagoon_luau_2', { seed: 96022 });
    baseRedirect.nextWaveIndex = baseRedirect.totalPlannedParties;
    baseRedirect.nextSpillAtSec = 0;
    baseRedirect.waitress.pos = { x: 900, y: 500 };
    const rRosie = injectWaiting(baseRedirect, 'poppy', ['blue', 'blue']);
    const rMopsy = injectWaiting(baseRedirect, 'mopsy', ['purple', 'purple']);

    let sRedirect = dispatchAction(baseRedirect, { type: 'TAP_PODIUM' });
    sRedirect = dispatchAction(sRedirect, { type: 'TAP_WAITING_PARTY', partyId: rRosie.id });
    expect(sRedirect.waitress.queue.map((q) => `${q.actionType}:${q.targetId}`)).toEqual([
      `DELIVER_MENU:${rRosie.id}`,
    ]);
    expect(countUncommittedMenusAtTail(sRedirect)).toBe(0);

    // Drag-seat Poppy -> DELIVER_MENU(poppy) pruned immediately on same tick, freeing menu for Mopsy!
    sRedirect = dispatchAction(sRedirect, {
      type: 'SEAT_PARTY',
      partyId: rRosie.id,
      tableId: 'table_1',
    });
    expect(sRedirect.waitress.queue).toEqual([]);
    expect(countUncommittedMenusAtTail(sRedirect)).toBe(1);

    sRedirect = dispatchAction(sRedirect, { type: 'TAP_WAITING_PARTY', partyId: rMopsy.id });
    expect(sRedirect.waitress.queue.map((q) => `${q.actionType}:${q.targetId}`)).toEqual([
      `DELIVER_MENU:${rMopsy.id}`,
    ]);
  });
});

