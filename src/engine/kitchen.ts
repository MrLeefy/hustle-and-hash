// 100% Table-Side Chef Bram Kitchen (Zero-Burn Stoves, Pass Backpressure, Slingshot) & Support Stations.

import type {
  BoostId,
  CustomerParty,
  PartyMember,
  EndlessVenueConfig,
  GameMode,
  GameState,
  HatId,
  ShiftOutfit,
  KitchenState,
  LevelConfig,
  PassSlotState,
  QueuedAction,
  StationStates,
  StoveSlotState,
  TableState,
  Vec2,
  VenueId,
  VenueUpgrades,
} from '../types';
import {
  BASE_COFFEE_BREW_SEC,
  CUSTOMER_ARCHETYPES,
  hatBonus,
  JUKEBOX_SOOTHE_HEART_RELIEF,
  MARLOWE_JUKEBOX_HEART_PENALTY,
  VENUES,
  VENUE_LAYOUTS,
  getDishById,
  getUpgradeTierEffect,
} from '../data';
import { TIMER_EPS, allocateId } from './rng';
import { createInitialHelperBot, isStationDisabled } from './hazards';

export const CHEF_GLIDE_SPEED_PX = 220;
export const SLINGSHOT_FLIGHT_DURATION_SEC = 0.65;
export const JUKEBOX_PLAYING_ANIM_SEC = 3.0;
export const SOOTHE_SPARKLE_SEC = 1.2;
export const MARLOWE_ANNOYED_SEC = 2.0;

export interface KitchenStepHooks {
  /** Called when an Order Slingshot projectile lands on an active WAITING_FOR_FOOD table. */
  onSlingshotDeliver: (
    state: GameState,
    table: TableState,
    party: CustomerParty,
    dishId: string,
  ) => void;
}

function createEmptyStoveSlot(slotIndex: number): StoveSlotState {
  return {
    slotIndex,
    ticketId: null,
    tableId: null,
    tableNumber: null,
    partyId: null,
    dishId: null,
    cookElapsed: 0,
    cookDuration: 0,
    progress: 0,
    status: 'empty',
  };
}

function clearStoveSlot(slot: StoveSlotState): void {
  slot.ticketId = null;
  slot.tableId = null;
  slot.tableNumber = null;
  slot.partyId = null;
  slot.dishId = null;
  slot.cookElapsed = 0;
  slot.cookDuration = 0;
  delete slot.nextPlateAtSec;
  slot.progress = 0;
  slot.status = 'empty';
}

function createEmptyPassSlot(slotIndex: number, pos: Vec2): PassSlotState {
  return {
    slotIndex,
    pos: { x: pos.x, y: pos.y },
    ticketId: null,
    tableId: null,
    tableNumber: null,
    partyId: null,
    dishId: null,
    readyAtSec: null,
  };
}

function clearPassSlot(slot: PassSlotState): void {
  slot.ticketId = null;
  slot.tableId = null;
  slot.tableNumber = null;
  slot.partyId = null;
  slot.dishId = null;
  slot.readyAtSec = null;
  delete slot.fromBurner;
  delete slot.handoff;
}

// ============================================================================
// Kitchen & Support Stations Initialization
// ============================================================================

export function createInitialKitchenState(
  venueId: VenueId,
  upgrades: VenueUpgrades,
  activeBoosts: readonly BoostId[],
  equippedHat: HatId,
  pairedHat?: HatId,
  outfit?: ShiftOutfit,
): KitchenState {
  const stationsLayout = VENUE_LAYOUTS[venueId].stations;
  const stoveDelta = getUpgradeTierEffect('stove_grill', upgrades.stove_grill).statDelta;
  const maxStoveSlots = stoveDelta.stoveSlots ?? 2;
  const baseCookSpeedMult = stoveDelta.cookSpeedMult ?? 1.0;
  const hatCookBonusPct = outfit?.perks.cookSpeedBonusPct ?? hatBonus(equippedHat, pairedHat, 'cookSpeedBonusPct');
  const cookSpeedMultiplier = baseCookSpeedMult * (1 + hatCookBonusPct / 100);

  const passDelta = getUpgradeTierEffect('pass_heat_lamp', upgrades.pass_heat_lamp).statDelta;
  const maxPassSlots = passDelta.passSlots ?? 4;

  const stoveSlots: StoveSlotState[] = [];
  for (let i = 0; i < maxStoveSlots; i++) {
    stoveSlots.push(createEmptyStoveSlot(i));
  }

  const passSlots: PassSlotState[] = [];
  for (let i = 0; i < maxPassSlots; i++) {
    const slotPos = stationsLayout.passSlotPositions[i] ?? stationsLayout.passSlotPositions[0];
    passSlots.push(createEmptyPassSlot(i, slotPos));
  }

  return {
    orderWheelPos: { x: stationsLayout.orderWheelPos.x, y: stationsLayout.orderWheelPos.y },
    orderWheel: [],
    orderWheelSpinTimer: 0,
    stoveSlots,
    passSlots,
    maxStoveSlots,
    maxPassSlots,
    cookSpeedMultiplier,
    chefPos: { x: stationsLayout.chefHomePos.x, y: stationsLayout.chefHomePos.y },
    chefTargetX: stationsLayout.chefHomePos.x,
    chefAnimState: 'idle',
    chefAnimTimer: 0,
    slingshotActive: activeBoosts.includes('order_slingshot'),
    slingshotProjectiles: [],
  };
}

export function createInitialStationsState(
  venueId: VenueId,
  upgrades: VenueUpgrades,
  mode: GameMode,
  levelOrEndless: LevelConfig | EndlessVenueConfig,
): StationStates {
  const layout = VENUE_LAYOUTS[venueId].stations;
  const venue = VENUES[venueId];

  const coffeeDelta = getUpgradeTierEffect('coffee_machine', upgrades.coffee_machine).statDelta;
  const maxCups = coffeeDelta.maxCups ?? 1;
  const brewDuration = coffeeDelta.brewSec ?? BASE_COFFEE_BREW_SEC;

  const podiumDelta = getUpgradeTierEffect('host_podium', upgrades.host_podium).statDelta;
  const maxMenus = podiumDelta.maxMenus ?? 1;
  const podiumRestock = podiumDelta.restockSec ?? 4.0;

  const jukeboxDelta = getUpgradeTierEffect('jukebox', upgrades.jukebox).statDelta;
  const jukeboxCooldown = jukeboxDelta.cooldownSec ?? 26;
  const jukeboxUnlocked =
    mode === 'endless'
      ? true
      : ('jukeboxUnlockedByDefault' in levelOrEndless && levelOrEndless.jukeboxUnlockedByDefault) ||
        upgrades.jukebox > 0;

  const snackDelta = getUpgradeTierEffect('snack_counter', upgrades.snack_counter).statDelta;
  const snackUnlocked = venue.hasSnackStation && levelOrEndless.enableSnackOrders;
  const maxSnacks = snackDelta.maxSnacks ?? 1;
  const snackRestock = snackDelta.restockSec ?? 8.0;

  const dishBinDelta = getUpgradeTierEffect('dish_bin', upgrades.dish_bin).statDelta;
  const clearBonusMultiplier = dishBinDelta.clearPtsMult ?? 1.0;

  return {
    coffee: {
      pos: { x: layout.coffeePos.x, y: layout.coffeePos.y },
      servicePos: { x: layout.coffeeServicePos.x, y: layout.coffeeServicePos.y },
      tier: upgrades.coffee_machine,
      readyCups: maxCups,
      maxCups,
      brewTimer: 0,
      brewDuration,
      disabledCooldowns: 0,
      disabledTimer: 0,
    },
    podium: {
      pos: { x: layout.podiumPos.x, y: layout.podiumPos.y },
      servicePos: { x: layout.podiumServicePos.x, y: layout.podiumServicePos.y },
      tier: upgrades.host_podium,
      readyMenus: maxMenus,
      maxMenus,
      restockTimer: 0,
      restockDuration: podiumRestock,
      disabledCooldowns: 0,
      disabledTimer: 0,
    },
    jukebox: {
      pos: { x: layout.jukeboxPos.x, y: layout.jukeboxPos.y },
      servicePos: { x: layout.jukeboxServicePos.x, y: layout.jukeboxServicePos.y },
      unlocked: jukeboxUnlocked,
      tier: upgrades.jukebox,
      cooldownTimer: 0,
      cooldownDuration: jukeboxCooldown,
      playingTimer: 0,
      disabledCooldowns: 0,
      disabledTimer: 0,
    },
    snack: {
      pos: { x: layout.snackPos.x, y: layout.snackPos.y },
      servicePos: { x: layout.snackServicePos.x, y: layout.snackServicePos.y },
      unlocked: snackUnlocked,
      tier: upgrades.snack_counter,
      snackDishId: venue.snackDishId,
      readySnacks: snackUnlocked ? maxSnacks : 0,
      maxSnacks,
      restockTimer: 0,
      restockDuration: snackRestock,
      disabledCooldowns: 0,
      disabledTimer: 0,
    },
    dishBin: {
      pos: { x: layout.dishBinPos.x, y: layout.dishBinPos.y },
      servicePos: { x: layout.dishBinServicePos.x, y: layout.dishBinServicePos.y },
      tier: upgrades.dish_bin,
      stackedCount: 0,
      clearBonusMultiplier,
    },
    helper: createInitialHelperBot(venueId, upgrades),
  };
}

// ============================================================================
// Chef Bram Kitchen Actions & Tick
// ============================================================================

function findActiveWaitingPartyForTable(
  state: GameState,
  tableId: string,
  expectedPartyId?: string | null,
): { table: TableState; party: CustomerParty } | null {
  const table = state.tables.find((t) => t.id === tableId);
  if (!table || !table.occupiedByPartyId) return null;
  const party = state.parties.find((p) => p.id === table.occupiedByPartyId);
  if (!party || party.state !== 'WAITING_FOR_FOOD') return null;
  if (expectedPartyId && party.id !== expectedPartyId) return null;
  return { table, party };
}

/**
 * Drops ALL ORDER_TICKET items held in Dizzy's hands onto Chef Bram's Order Wheel in one beat.
 * 100% chain-safe (DROP_ORDER_WHEEL is in NON_BREAKING_ACTIONS).
 */
export function dropTicketsOnOrderWheel(state: GameState): number {
  const kept: typeof state.waitress.hands = [];
  let droppedCount = 0;

  for (const item of state.waitress.hands) {
    if (item.kind !== 'ORDER_TICKET') {
      kept.push(item);
      continue;
    }
    const active = findActiveWaitingPartyForTable(state, item.tableId);
    if (!active) {
      // Discard orphaned ticket silently
      continue;
    }
    state.kitchen.orderWheel.push({
      id: allocateId(state, 'ticket'),
      tableId: active.table.id,
      tableNumber: active.table.tableNumber,
      partyId: active.party.id,
      dishId: item.dishId,
      placedAtSec: state.elapsedSec,
    });
    droppedCount += 1;
  }

  state.waitress.hands = kept;

  if (droppedCount > 0) {
    state.kitchen.orderWheelSpinTimer = 0.7;
    state.pendingEvents.push({
      type: 'TICKETS_DROPPED',
      count: droppedCount,
      pos: { x: state.kitchen.orderWheelPos.x, y: state.kitchen.orderWheelPos.y },
    });
  }

  return droppedCount;
}

/**
 * Picks up a ready cooked plate from the specified Kitchen Pass slot.
 * Auto-drops any held ORDER_TICKETs onto Chef Bram's Order Wheel first (chain-safe!).
 */
export function pickUpCookedDish(state: GameState, slotIndex: number): boolean {
  // Auto-drop held tickets before checking hand capacity
  if (state.waitress.hands.some((item) => item.kind === 'ORDER_TICKET')) {
    dropTicketsOnOrderWheel(state);
  }

  const slot = state.kitchen.passSlots[slotIndex];
  if (!slot || slot.dishId === null || slot.tableId === null) {
    const pos = slot
      ? { x: slot.pos.x, y: slot.pos.y }
      : { x: state.kitchen.orderWheelPos.x, y: state.kitchen.orderWheelPos.y };
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'station_not_ready',
      targetId: `pass_${slotIndex}`,
      pos,
      message: 'No dish ready on that pass slot!',
    });
    return false;
  }

  if (state.waitress.hands.length >= state.waitress.maxHands) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'hands_full',
      targetId: `pass_${slotIndex}`,
      pos: { x: slot.pos.x, y: slot.pos.y },
      message: 'Dizzy’s hands are full!',
    });
    return false;
  }

  const party = state.parties.find(p => p.id === slot.partyId);
  if (party?.members) {
    const waiting = party.members.filter(m => m.meal === 'ordered' && m.cookUntilSec === undefined);
    // Balance four plates as 2+2, five as 3+2, six as 3+3. One tap
    // takes as many full trays as Dizzy can carry. Keep the same pad lit.
    while (waiting.length && state.waitress.hands.length < state.waitress.maxHands) {
      const portion = waiting.splice(0, waiting.length === 4 ? 2 : 3);
      const tray = portion.map(m => m.dishId!);
      for (const guest of portion) guest.meal = 'carried';
      state.waitress.hands.push({
        kind: 'COOKED_DISH', tableId: slot.tableId, tableNumber: slot.tableNumber ?? undefined,
        dishId: tray[0], tray,
      });
    }
    if (waiting.length) slot.dishId = waiting[0].dishId;
    else clearPassSlot(slot);
    return true;
  }
  state.waitress.hands.push({
    kind: 'COOKED_DISH',
    tableId: slot.tableId,
    dishId: slot.dishId,
    tableNumber: slot.tableNumber ?? undefined,
  });

  clearPassSlot(slot);
  return true;
}

/**
 * Purges every orphaned order/dish for a table across ALL 6 locations so the kitchen & Dizzy never jam.
 * Called on seated angry walkout and unshielded Rocket Blast hits.
 */
export function cleanupOrphanedKitchenOrders(
  state: GameState,
  tableId: string,
  pruneWaitressQueueTarget?: (state: GameState, predicate: (task: QueuedAction) => boolean) => void,
): void {
  // 1. Order Wheel
  state.kitchen.orderWheel = state.kitchen.orderWheel.filter((t) => t.tableId !== tableId);

  // 2. Stove slots
  for (const stove of state.kitchen.stoveSlots) {
    if (stove.tableId === tableId) {
      clearStoveSlot(stove);
    }
  }

  // 3. Kitchen Pass slots
  const clearedPassSlots = new Set<number>();
  for (const pass of state.kitchen.passSlots) {
    if (pass.tableId === tableId) {
      clearedPassSlots.add(pass.slotIndex);
      clearPassSlot(pass);
    }
  }

  // 4. Airborne Slingshot projectiles
  state.kitchen.slingshotProjectiles = state.kitchen.slingshotProjectiles.filter(
    (p) => p.tableId !== tableId,
  );

  // 5. Dizzy's hands (only ORDER_TICKET / COOKED_DISH belonging to this table)
  state.waitress.hands = state.waitress.hands.filter(
    (item) =>
      !((item.kind === 'ORDER_TICKET' || item.kind === 'COOKED_DISH') && item.tableId === tableId),
  );

  // 6. Dizzy's queued PICK_UP_COOKED_DISH tasks targeting cleared pass slots
  if (clearedPassSlots.size > 0 && pruneWaitressQueueTarget) {
    pruneWaitressQueueTarget(
      state,
      (task) =>
        task.actionType === 'PICK_UP_COOKED_DISH' &&
        task.slotIndex !== undefined &&
        clearedPassSlots.has(task.slotIndex),
    );
  }
}

export function stepKitchen(state: GameState, dt: number, hooks: KitchenStepHooks): void {
  const kitchen = state.kitchen;
  const stationsLayout = VENUE_LAYOUTS[state.venueId].stations;

  // Step A: Advance the wheel and chef timers.
  const nextSpin = kitchen.orderWheelSpinTimer - dt;
  kitchen.orderWheelSpinTimer = nextSpin <= TIMER_EPS ? 0 : nextSpin;
  kitchen.chefAnimTimer = Math.max(0, kitchen.chefAnimTimer - dt);

  // Step B: Pull Order Wheel tickets into empty Stove slots (FIFO)
  const burners = kitchen.orderWheel.length && !kitchen.slingshotActive
    ? [...kitchen.stoveSlots].sort((a, b) =>
      Number(!!kitchen.passSlots[a.slotIndex].dishId) - Number(!!kitchen.passSlots[b.slotIndex].dishId))
    : kitchen.stoveSlots;
  for (const stove of burners) {
    if (stove.status !== 'empty') continue;
    while (kitchen.orderWheel.length > 0) {
      const ticket = kitchen.orderWheel.shift()!;
      const active = findActiveWaitingPartyForTable(state, ticket.tableId, ticket.partyId);
      if (!active) {
        // Orphaned ticket — discard silently
        continue;
      }
      const dish = getDishById(ticket.dishId);
      let baseCook = dish?.cookTimeSec ?? VENUES[state.venueId].baseCookTimeSec;
      if (active.party.members) {
        const meals = active.party.members.filter(m => m.meal === 'ordered');
        // Finish the quickest recipes first. Duplicates share a pan. Keep the
        // original time for the whole ticket, including all additional portions.
        const recipes = [...new Set(meals.map(m => m.dishId!))].map(id => ({
          id, seconds: getDishById(id)?.cookTimeSec ?? baseCook,
        })).sort((a, b) => a.seconds - b.seconds);
        let extra = 0;
        for (const recipe of recipes) {
          const batch = meals.filter(m => m.dishId === recipe.id);
          extra += .5 * (batch.length - 1);
          baseCook = Math.max(baseCook, recipe.seconds + extra);
          if (!kitchen.slingshotActive && recipes.length > 1) {
            const ready = (recipe.seconds + extra) / Math.max(.1, kitchen.cookSpeedMultiplier);
            for (const member of batch) member.cookUntilSec = ready;
            stove.nextPlateAtSec ??= ready;
          }
          extra += 1.5;
        }
      }
      const cookDuration = Math.max(0.5, baseCook / Math.max(0.1, kitchen.cookSpeedMultiplier));

      stove.ticketId = ticket.id;
      stove.tableId = ticket.tableId;
      stove.tableNumber = ticket.tableNumber;
      stove.partyId = active.party.id;
      stove.dishId = ticket.dishId;
      stove.cookElapsed = 0;
      stove.cookDuration = cookDuration;
      stove.progress = 0;
      stove.status = 'cooking';

      const stoveX = kitchen.passSlots[stove.slotIndex].pos.x;
      kitchen.chefTargetX = chefWorkX(stoveX);
      kitchen.chefAnimState = 'cooking';
      kitchen.chefAnimTimer = 0.6;

      state.pendingEvents.push({
        type: 'COOK_STARTED',
        slotIndex: stove.slotIndex,
        dishId: ticket.dishId,
        tableId: ticket.tableId,
        pos: { x: stoveX, y: kitchen.chefPos.y },
      });
      break;
    }
  }

  // Step C: Advance cooking stove slots (ZERO food burning!)
  for (const stove of kitchen.stoveSlots) {
    if (stove.status !== 'cooking') continue;
    stove.cookElapsed += dt;
    stove.progress = Math.min(1, stove.cookElapsed / Math.max(0.1, stove.cookDuration));
    if (stove.cookElapsed + TIMER_EPS >= stove.cookDuration) {
      stove.cookElapsed = stove.cookDuration;
      stove.progress = 1;
      stove.status = 'holding_ready';
    }
  }

  // Step D: Plate holding_ready stove slots (Order Slingshot vs Kitchen Pass with zero-burn backpressure)
  for (const stove of kitchen.stoveSlots) {
    const finished = stove.status === 'holding_ready';
    if (!finished && (stove.nextPlateAtSec === undefined ||
        stove.cookElapsed + TIMER_EPS < stove.nextPlateAtSec)) continue;
    if (!stove.tableId || !stove.dishId) {
      clearStoveSlot(stove);
      continue;
    }

    const active = findActiveWaitingPartyForTable(state, stove.tableId, stove.partyId);
    if (!active) {
      // Guest walked out before plating — clear stove slot cleanly
      clearStoveSlot(stove);
      continue;
    }

    if (kitchen.slingshotActive) {
      const fromPos = {
        x: kitchen.chefPos.x,
        y: stationsLayout.passSlotPositions[0].y,
      };
      const toPos = { x: active.table.pos.x, y: active.table.pos.y };
      kitchen.slingshotProjectiles.push({
        id: allocateId(state, 'sling'),
        tableId: active.table.id,
        partyId: active.party.id,
        dishId: stove.dishId,
        fromPos,
        toPos,
        progress: 0,
      });
      kitchen.chefAnimState = 'slingshot';
      kitchen.chefAnimTimer = 0.6;

      state.pendingEvents.push({
        type: 'SLINGSHOT_LAUNCH',
        dishId: stove.dishId,
        tableId: active.table.id,
        fromPos: { x: fromPos.x, y: fromPos.y },
        toPos: { x: toPos.x, y: toPos.y },
      });

      clearStoveSlot(stove);
      continue;
    }

    // Standard Kitchen Pass plating
    // Every burner sits behind its own pad. Use a spare pad before taking
    // the one in front of a second meal that is still cooking.
    const homePad = kitchen.passSlots[stove.slotIndex];
    const existing = kitchen.passSlots.find(p => p.ticketId === stove.ticketId && p.dishId);
    const openPass = existing ?? (homePad.dishId === null ? homePad :
      kitchen.passSlots.find(p => p.dishId === null && p.slotIndex >= kitchen.maxStoveSlots) ??
      kitchen.passSlots.find(p => p.dishId === null));
    if (!openPass) {
      // Zero-burn backpressure: hold hot on stove until Dizzy clears a pass slot
      continue;
    }

    // Additional dishes join the same pad, even when all other pads are
    // occupied. A partial pickup never consumes a dish still on the stove.
    let plated = stove.dishId;
    if (active.party.members) {
      delete stove.nextPlateAtSec;
      for (const guest of active.party.members) {
        if (guest.meal !== 'ordered') continue;
        if (finished || (guest.cookUntilSec ?? 0) <= stove.cookElapsed + TIMER_EPS) {
          delete guest.cookUntilSec;
        } else {
          stove.nextPlateAtSec = Math.min(stove.nextPlateAtSec ?? Infinity, guest.cookUntilSec!);
        }
      }
      const ready = active.party.members.find(m => m.meal === 'ordered' && m.cookUntilSec === undefined);
      if (!ready?.dishId) {
        if (finished) clearStoveSlot(stove);
        continue;
      }
      plated = ready.dishId;
    }
    if (existing) {
      existing.dishId = plated;
      if (finished) clearStoveSlot(stove);
      continue;
    }
    openPass.ticketId = stove.ticketId;
    openPass.tableId = stove.tableId;
    openPass.tableNumber = stove.tableNumber ?? active.table.tableNumber;
    openPass.partyId = active.party.id;
    openPass.dishId = plated;
    openPass.readyAtSec = state.elapsedSec;

    openPass.fromBurner = stove.slotIndex;
    openPass.handoff = 0;

    state.pendingEvents.push({
      type: 'DISH_READY',
      slotIndex: openPass.slotIndex,
      dishId: plated,
      tableId: stove.tableId,
      tableNumber: openPass.tableNumber,
      pos: { x: openPass.pos.x, y: openPass.pos.y },
    });

    if (finished) clearStoveSlot(stove);
  }

  // Step E: Advance Slingshot projectiles & deliver straight to table
  for (let i = kitchen.slingshotProjectiles.length - 1; i >= 0; i--) {
    const proj = kitchen.slingshotProjectiles[i];
    proj.progress = Math.min(1, proj.progress + dt / SLINGSHOT_FLIGHT_DURATION_SEC);
    if (proj.progress >= 1 - TIMER_EPS) {
      proj.progress = 1;
      kitchen.slingshotProjectiles.splice(i, 1);
      const active = findActiveWaitingPartyForTable(state, proj.tableId, proj.partyId);
      if (active) {
        hooks.onSlingshotDeliver(state, active.table, active.party, proj.dishId);
      }
    }
  }

  stepChef(kitchen, dt);
}

// Stand beside the food so the progress dial and lamp never hide Bram's face.
function chefWorkX(x: number): number {
  return Math.min(865, x + 30);
}

function stepChef(kitchen: KitchenState, dt: number): void {
  // One pair of hands, even when several burners finish on the same tick.
  let plate: PassSlotState | undefined;
  for (const p of kitchen.passSlots) {
    if (p.fromBurner === undefined || !p.dishId) continue;
    if (!plate || (p.readyAtSec ?? 0) < (plate.readyAtSec ?? 0)) plate = p;
  }
  if (plate && plate.fromBurner !== undefined) {
    const from = kitchen.passSlots[plate.fromBurner].pos.x;
    kitchen.chefTargetX = chefWorkX((plate.handoff ?? 0) < .5 ? from : plate.pos.x);
    kitchen.chefAnimState = 'plating';
    kitchen.chefAnimTimer = .12;
  } else if (kitchen.chefAnimTimer <= TIMER_EPS) {
    let next: StoveSlotState | undefined;
    for (const s of kitchen.stoveSlots) {
      if (s.status !== 'cooking') continue;
      if (!next || s.cookDuration - s.cookElapsed < next.cookDuration - next.cookElapsed) next = s;
    }
    if (next) kitchen.chefTargetX = chefWorkX(kitchen.passSlots[next.slotIndex].pos.x);
    kitchen.chefAnimState = next ? 'cooking' : 'idle';
  }

  const dx = kitchen.chefTargetX - kitchen.chefPos.x;
  const travel = Math.min(dt, Math.abs(dx) / CHEF_GLIDE_SPEED_PX);
  if (Math.abs(dx) > CHEF_GLIDE_SPEED_PX * dt) {
    kitchen.chefPos.x += Math.sign(dx) * CHEF_GLIDE_SPEED_PX * dt;
    return;
  }
  kitchen.chefPos.x = kitchen.chefTargetX;
  if (!plate) return;
  const progress = plate.handoff ?? 0;
  const limit = progress < .5 ? .5 : 1;
  plate.handoff = Math.min(limit, progress + (dt - travel) / .58);
  if (plate.handoff === 1) {
    delete plate.handoff;
    delete plate.fromBurner;
  }
}

// ============================================================================
// Support Stations Tick & Actions (All 100% Chain-Safe)
// ============================================================================

export function stepStations(state: GameState, dt: number): void {
  const { coffee, podium, jukebox, snack } = state.stations;

  // Coffee Brewer replenishment
  if (!isStationDisabled(state, 'coffee') && coffee.readyCups < coffee.maxCups) {
    coffee.brewTimer += dt;
    while (coffee.brewTimer + TIMER_EPS >= coffee.brewDuration && coffee.readyCups < coffee.maxCups) {
      coffee.brewTimer = Math.max(0, coffee.brewTimer - coffee.brewDuration);
      coffee.readyCups += 1;
    }
    if (coffee.readyCups >= coffee.maxCups) {
      coffee.brewTimer = 0;
    }
  }

  // Host Podium replenishment
  if (!isStationDisabled(state, 'podium') && podium.readyMenus < podium.maxMenus) {
    podium.restockTimer += dt;
    while (
      podium.restockTimer + TIMER_EPS >= podium.restockDuration &&
      podium.readyMenus < podium.maxMenus
    ) {
      podium.restockTimer = Math.max(0, podium.restockTimer - podium.restockDuration);
      podium.readyMenus += 1;
    }
    if (podium.readyMenus >= podium.maxMenus) {
      podium.restockTimer = 0;
    }
  }

  // Wurlitzer Jukebox playback & cooldown
  const nextPlaying = jukebox.playingTimer - dt;
  jukebox.playingTimer = nextPlaying <= TIMER_EPS ? 0 : nextPlaying;
  if (!isStationDisabled(state, 'jukebox') && jukebox.cooldownTimer > 0) {
    const nextCooldown = jukebox.cooldownTimer - dt;
    jukebox.cooldownTimer = nextCooldown <= TIMER_EPS ? 0 : nextCooldown;
  }

  // Snack / Dessert Counter replenishment (Venue 2+)
  if (snack.unlocked && !isStationDisabled(state, 'snack') && snack.readySnacks < snack.maxSnacks) {
    snack.restockTimer += dt;
    while (
      snack.restockTimer + TIMER_EPS >= snack.restockDuration &&
      snack.readySnacks < snack.maxSnacks
    ) {
      snack.restockTimer = Math.max(0, snack.restockTimer - snack.restockDuration);
      snack.readySnacks += 1;
    }
    if (snack.readySnacks >= snack.maxSnacks) {
      snack.restockTimer = 0;
    }
  }
}

export function pickUpCoffee(state: GameState): boolean {
  const coffee = state.stations.coffee;
  if (isStationDisabled(state, 'coffee')) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'station_disabled',
      targetId: 'coffee',
      pos: { x: coffee.pos.x, y: coffee.pos.y },
      message: 'Coffee Brewer is temporarily bombed!',
    });
    return false;
  }
  if (coffee.readyCups <= 0) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'station_not_ready',
      targetId: 'coffee',
      pos: { x: coffee.pos.x, y: coffee.pos.y },
      message: 'Coffee is still brewing!',
    });
    return false;
  }
  if (state.waitress.hands.length >= state.waitress.maxHands) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'hands_full',
      targetId: 'coffee',
      pos: { x: coffee.pos.x, y: coffee.pos.y },
      message: 'Dizzy’s hands are full!',
    });
    return false;
  }
  coffee.readyCups -= 1;
  state.waitress.hands.push({ kind: 'COFFEE_CUP' });
  return true;
}

export function pickUpMenu(state: GameState): boolean {
  const podium = state.stations.podium;
  if (isStationDisabled(state, 'podium')) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'station_disabled',
      targetId: 'podium',
      pos: { x: podium.pos.x, y: podium.pos.y },
      message: 'Host Podium is temporarily bombed!',
    });
    return false;
  }
  if (podium.readyMenus <= 0) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'station_not_ready',
      targetId: 'podium',
      pos: { x: podium.pos.x, y: podium.pos.y },
      message: 'Menus are restocking!',
    });
    return false;
  }
  if (state.waitress.hands.length >= state.waitress.maxHands) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'hands_full',
      targetId: 'podium',
      pos: { x: podium.pos.x, y: podium.pos.y },
      message: 'Dizzy’s hands are full!',
    });
    return false;
  }
  podium.readyMenus -= 1;
  state.waitress.hands.push({ kind: 'MENU' });
  return true;
}

export function pickUpSnack(state: GameState): boolean {
  const snack = state.stations.snack;
  if (!snack.unlocked || !snack.snackDishId) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'station_not_ready',
      targetId: 'snack',
      pos: { x: snack.pos.x, y: snack.pos.y },
      message: 'Snack Counter is not available in this venue!',
    });
    return false;
  }
  if (isStationDisabled(state, 'snack')) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'station_disabled',
      targetId: 'snack',
      pos: { x: snack.pos.x, y: snack.pos.y },
      message: 'Snack Counter is temporarily bombed!',
    });
    return false;
  }
  if (snack.readySnacks <= 0) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'station_not_ready',
      targetId: 'snack',
      pos: { x: snack.pos.x, y: snack.pos.y },
      message: 'Snacks are still restocking!',
    });
    return false;
  }
  if (state.waitress.hands.length >= state.waitress.maxHands) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'hands_full',
      targetId: 'snack',
      pos: { x: snack.pos.x, y: snack.pos.y },
      message: 'Dizzy’s hands are full!',
    });
    return false;
  }
  snack.readySnacks -= 1;
  state.waitress.hands.push({ kind: 'SNACK_PLATE', dishId: snack.snackDishId });
  return true;
}

/**
 * Activates the Wurlitzer Jukebox (hand-free, waiting-line ONLY, chain-safe!).
 * Calms all waiting-line guests (+1.0 heart) while annoying Marlowe (-0.5 heart).
 */
export function activateJukebox(
  state: GameState,
  applyPartyHeartDelta: (state: GameState, party: CustomerParty, delta: number, memberDelta?: (guest: PartyMember) => number) => boolean,
): boolean {
  const jukebox = state.stations.jukebox;
  if (!jukebox.unlocked) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'station_not_ready',
      targetId: 'jukebox',
      pos: { x: jukebox.pos.x, y: jukebox.pos.y },
      message: 'Jukebox is locked!',
    });
    return false;
  }
  if (isStationDisabled(state, 'jukebox')) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'station_disabled',
      targetId: 'jukebox',
      pos: { x: jukebox.pos.x, y: jukebox.pos.y },
      message: 'Jukebox is temporarily bombed!',
    });
    return false;
  }
  if (jukebox.cooldownTimer > TIMER_EPS) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'station_not_ready',
      targetId: 'jukebox',
      pos: { x: jukebox.pos.x, y: jukebox.pos.y },
      message: 'Jukebox is cooling down!',
    });
    return false;
  }

  // Strictly eligible waiting-line guests ONLY (never seated tables, never uncured blue-heart Mopsy!)
  const lineParties = state.parties.filter(
    (p) => p.state === 'WAITING_IN_LINE' && !p.blueHearts,
  );
  if (lineParties.length === 0) {
    state.pendingEvents.push({
      type: 'ACTION_REJECTED',
      reason: 'jukebox_empty_line',
      targetId: 'jukebox',
      pos: { x: jukebox.pos.x, y: jukebox.pos.y },
      message: 'No guests waiting in line for the Jukebox!',
    });
    return false;
  }

  const calmedPartyIds: string[] = [];
  const annoyedPartyIds: string[] = [];
  const singalong = lineParties.some(p => p.archetype === 'frankie');
  const musicRelief = JUKEBOX_SOOTHE_HEART_RELIEF + (singalong ? 1 : 0);

  for (const party of lineParties) {
    const listeners = party.members ?? [party];
    if (listeners.some(m => CUSTOMER_ARCHETYPES[m.archetype].dislikesJukebox)) annoyedPartyIds.push(party.id);
    if (listeners.some(m => !CUSTOMER_ARCHETYPES[m.archetype].dislikesJukebox)) calmedPartyIds.push(party.id);
  }

  jukebox.cooldownTimer = jukebox.cooldownDuration;
  jukebox.playingTimer = JUKEBOX_PLAYING_ANIM_SEC;
  state.waitress.animState = 'soothe';
  state.waitress.taskTimer = Math.max(state.waitress.taskTimer, 0.25);

  state.pendingEvents.push({
    type: 'JUKEBOX_PLAYED',
    ...(singalong ? { singalong } : {}),
    pos: { x: jukebox.pos.x, y: jukebox.pos.y },
    calmedPartyIds,
    annoyedPartyIds,
  });

  for (const party of lineParties) {
    if (state.status !== 'active' && state.status !== 'last_call') {
      break;
    }
    const arch = CUSTOMER_ARCHETYPES[party.archetype];
    if (party.members) {
      if (annoyedPartyIds.includes(party.id)) party.jukeboxAnnoyedTimer = MARLOWE_ANNOYED_SEC;
      if (calmedPartyIds.includes(party.id)) party.sootheSparkleTimer = SOOTHE_SPARKLE_SEC;
      applyPartyHeartDelta(state, party, 0, m => CUSTOMER_ARCHETYPES[m.archetype].dislikesJukebox
        ? -MARLOWE_JUKEBOX_HEART_PENALTY : musicRelief);
    } else if (arch.dislikesJukebox) {
      party.jukeboxAnnoyedTimer = MARLOWE_ANNOYED_SEC;
      applyPartyHeartDelta(state, party, -MARLOWE_JUKEBOX_HEART_PENALTY);
    } else {
      party.sootheSparkleTimer = SOOTHE_SPARKLE_SEC;
      applyPartyHeartDelta(state, party, musicRelief);
    }
  }

  return true;
}

/**
 * Dish Bin bulk dump & unwanted-item discard (100% chain-safe!).
 * - If holding >= 1 DIRTY_DISHES: dumps ALL DIRTY_DISHES in one beat (preserves other items).
 * - Else if holding >= 1 utility item (COFFEE_CUP / MENU / SNACK_PLATE): discards ALL utility
 *   items in one beat (preserving valid ORDER_TICKET & COOKED_DISH).
 * - Fallback: discards any orphaned ORDER_TICKET / COOKED_DISH whose table is no longer WAITING_FOR_FOOD.
 */
export function dumpAtDishBin(state: GameState): number {
  const dishBin = state.stations.dishBin;
  const dumpSec =
    getUpgradeTierEffect('dish_bin', dishBin.tier).statDelta.dumpSec ?? 0.25;

  const dirtyItems = state.waitress.hands.filter((h) => h.kind === 'DIRTY_DISHES');
  if (dirtyItems.length > 0) {
    state.waitress.hands = state.waitress.hands.filter((h) => h.kind !== 'DIRTY_DISHES');
    dishBin.stackedCount += dirtyItems.length;
    state.waitress.animState = 'serve';
    state.waitress.taskTimer = Math.max(state.waitress.taskTimer, dumpSec);
    state.waitress.vel = { x: 0, y: 0 };
    state.pendingEvents.push({
      type: 'DISHES_BINNED',
      count: dirtyItems.length,
      pos: { x: dishBin.pos.x, y: dishBin.pos.y },
    });
    return dirtyItems.length;
  }

  const isUtility = (kind: string): boolean =>
    kind === 'COFFEE_CUP' || kind === 'MENU' || kind === 'SNACK_PLATE';

  const utilityItems = state.waitress.hands.filter((h) => isUtility(h.kind));
  if (utilityItems.length > 0) {
    state.waitress.hands = state.waitress.hands.filter((h) => !isUtility(h.kind));
    state.waitress.animState = 'serve';
    state.waitress.taskTimer = Math.max(state.waitress.taskTimer, dumpSec);
    state.waitress.vel = { x: 0, y: 0 };
    state.pendingEvents.push({
      type: 'DISHES_BINNED',
      count: utilityItems.length,
      pos: { x: dishBin.pos.x, y: dishBin.pos.y },
    });
    return utilityItems.length;
  }

  // Safety net: discard any orphaned ORDER_TICKET / COOKED_DISH so Dizzy can never get stuck
  const kept: typeof state.waitress.hands = [];
  let discardedOrphans = 0;
  for (const item of state.waitress.hands) {
    if (
      (item.kind === 'ORDER_TICKET' || item.kind === 'COOKED_DISH') &&
      !findActiveWaitingPartyForTable(state, item.tableId)
    ) {
      discardedOrphans += 1;
    } else {
      kept.push(item);
    }
  }
  if (discardedOrphans > 0) {
    state.waitress.hands = kept;
    state.waitress.animState = 'serve';
    state.waitress.taskTimer = Math.max(state.waitress.taskTimer, dumpSec);
    state.waitress.vel = { x: 0, y: 0 };
    state.pendingEvents.push({
      type: 'DISHES_BINNED',
      count: discardedOrphans,
      pos: { x: dishBin.pos.x, y: dishBin.pos.y },
    });
  }

  return discardedOrphans;
}
