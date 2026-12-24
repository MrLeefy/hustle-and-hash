import { platePose } from './platePose';
import { evaluateSeatingPreview } from '../engine/customers';
import { fireLow, pianoReady } from '../engine/roomFeatures';
import { boothPrompts, complaintPosition, matchBadgeY, lineOffset, lineWidth } from './figureLayout';
import {
  HUD_SAFE_TOP_Y,
  MIN_HITBOX_SIZE,
  ROOM_FEATURES,
  ROOM_FEATURE_SIZE,
  SPILL_HITBOX_RADIUS,
  STATION_HITBOX_SIZES,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../data';
import type {
  BombableStationId,
  CanvasRectLike,
  CustomerParty,
  GameState,
  HitTarget,
  InteractiveBound,
  InteractiveBoundKind,
  Rect,
  TableState,
  Vec2,
  ViewportTransform,
} from '../types';
import { worldRectToClient } from './viewport';

/**
 * Single-Source-of-Truth (SSOT) world-space hit entry consumed identically by
 * hitTestWorld() and getInteractiveBounds().
 */
export interface WorldHitEntry {
  readonly id: string;
  readonly kind: InteractiveBoundKind;
  readonly rect: Rect;
  readonly worldPos: Vec2;
  readonly slotIndex?: number;
  readonly meta?: Record<string, string | number | boolean>;
}

function safeDesc(a: number, b: number): number {
  const fa = Number.isFinite(a);
  const fb = Number.isFinite(b);
  if (!fa && !fb) return 0;
  if (!fa) return 1;
  if (!fb) return -1;
  return b - a;
}

function safeAsc(a: number, b: number): number {
  const fa = Number.isFinite(a);
  const fb = Number.isFinite(b);
  if (!fa && !fb) return 0;
  if (!fa) return 1;
  if (!fb) return -1;
  return a - b;
}

function makeSafeCenteredRect(
  cx: number,
  cy: number,
  width: number,
  height: number,
): Rect {
  const safeCx = Number.isFinite(cx) ? cx : WORLD_WIDTH / 2;
  const safeCy = Number.isFinite(cy) ? cy : WORLD_HEIGHT / 2;
  const maxHeight = WORLD_HEIGHT - HUD_SAFE_TOP_Y;
  const rawW = Number.isFinite(width) ? width : MIN_HITBOX_SIZE;
  const rawH = Number.isFinite(height) ? height : MIN_HITBOX_SIZE;
  const w = Math.min(WORLD_WIDTH, Math.max(MIN_HITBOX_SIZE, rawW));
  const h = Math.min(maxHeight, Math.max(MIN_HITBOX_SIZE, rawH));
  const x = Math.max(0, Math.min(WORLD_WIDTH - w, safeCx - w / 2));
  const y = Math.max(HUD_SAFE_TOP_Y, Math.min(WORLD_HEIGHT - h, safeCy - h / 2));
  return { x, y, width: w, height: h };
}

function rectCenter(rect: Rect): Vec2 {
  return {
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height / 2,
  };
}

function isStationDisabled(
  state: GameState,
  stationId: BombableStationId,
  stationDisabledTimer: number,
): boolean {
  const hazardTimer = state.hazards.disabledStations[stationId] ?? 0;
  return stationDisabledTimer > 0 || hazardTimer > 0;
}

/**
 * Emits all currently active interactive targets in strict priority order (1 -> 14).
 * Every emitted entry is guaranteed width >= 56, height >= 56, and within [0..1280] x [68..720].
 */
export function getWorldInteractiveEntries(state: GameState): WorldHitEntry[] {
  const entries: WorldHitEntry[] = [];

  // 1. VIP Boss Attacks (highest progress = closest to impact first)
  const bossAttacks = [...state.hazards.bossAttacks].sort((a, b) =>
    safeDesc(a.progress, b.progress),
  );
  for (const atk of bossAttacks) {
    const rect = makeSafeCenteredRect(atk.pos.x, atk.pos.y, 108, 108);
    entries.push({
      id: atk.id,
      kind: 'boss_attack',
      rect,
      worldPos: rectCenter(rect),
      meta: {
        attackKind: atk.kind,
        targetId: atk.targetId,
        progress: atk.progress,
      },
    });
  }

  // 2. Paparazzi (tapsRemaining > 0; front-most pos.y first)
  const paparazzi = state.hazards.paparazzi
    .filter((p) => p.tapsRemaining > 0)
    .sort((a, b) => safeDesc(a.pos.y, b.pos.y));
  for (const pap of paparazzi) {
    const rect = makeSafeCenteredRect(pap.pos.x, pap.pos.y, 64, 68);
    entries.push({
      id: pap.id,
      kind: 'paparazzi',
      rect,
      worldPos: rectCenter(rect),
      meta: {
        targetTableId: pap.targetTableId,
        targetPartyId: pap.targetPartyId,
        tapsRemaining: pap.tapsRemaining,
      },
    });
  }

  // 3. Escaping Jinx (highest escapeProgress = closest to door first)
  const escaping = state.parties
    .filter((p) => p.state === 'JINX_ESCAPING')
    .sort((a, b) => safeDesc(a.escapeProgress, b.escapeProgress));
  for (const party of escaping) {
    const rect = makeSafeCenteredRect(party.pos.x, party.pos.y, 112, 112);
    entries.push({
      id: party.id,
      kind: 'jinx_escaping',
      rect,
      worldPos: rectCenter(rect),
      meta: {
        archetype: party.archetype,
        escapeProgress: party.escapeProgress,
      },
    });
  }

  // 4. Unshielded Rocket Warnings (lowest timeRemaining = most urgent first)
  const unshieldedRockets = state.hazards.rocketWarnings
    .filter((rw) => rw.shieldedBy === 'none')
    .sort((a, b) => safeAsc(a.timeRemaining, b.timeRemaining));
  for (const rw of unshieldedRockets) {
    const rect = makeSafeCenteredRect(rw.pos.x, rw.pos.y, 64, 64);
    entries.push({
      id: rw.id,
      kind: 'rocket_warning',
      rect,
      worldPos: rectCenter(rect),
      meta: {
        tableId: rw.tableId,
        timeRemaining: rw.timeRemaining,
        totalDuration: rw.totalDuration,
        shieldedBy: rw.shieldedBy,
      },
    });
  }

  // 5. Floor Spills (stinking spills first, then oldest ageSec)
  const spills = [...state.hazards.spills].sort((a, b) => {
    if (a.isStinking !== b.isStinking) return a.isStinking ? -1 : 1;
    return safeDesc(a.ageSec, b.ageSec);
  });
  for (const spill of spills) {
    const diameter = Math.max(
      MIN_HITBOX_SIZE,
      (Number.isFinite(spill.radius) && spill.radius > 0
        ? spill.radius
        : SPILL_HITBOX_RADIUS) * 2,
    );
    const rect = makeSafeCenteredRect(spill.pos.x, spill.pos.y, diameter, diameter);
    entries.push({
      id: spill.id,
      kind: 'spill',
      rect,
      worldPos: rectCenter(rect),
      meta: {
        isStinking: spill.isStinking,
        ageSec: spill.ageSec,
        claimedByHelper: spill.claimedByHelper,
        ...(spill.nearTableId !== null ? { nearTableId: spill.nearTableId } : {}),
      },
    });
  }

  // 6. Active Kitchen Pass Slots (0 <= slotIndex < maxPassSlots; ascending unique slotIndex)
  const seenPassSlotIndices = new Set<number>();
  const activePassSlots = state.kitchen.passSlots
    .filter(
      (slot) =>
        Number.isFinite(slot.slotIndex) &&
        slot.slotIndex >= 0 &&
        slot.slotIndex < state.kitchen.maxPassSlots,
    )
    .sort((a, b) => safeAsc(a.slotIndex, b.slotIndex))
    .filter((slot) => {
      if (seenPassSlotIndices.has(slot.slotIndex)) return false;
      seenPassSlotIndices.add(slot.slotIndex);
      return true;
    });
  for (const slot of activePassSlots) {
    const rect = makeSafeCenteredRect(
      slot.pos.x,
      slot.pos.y,
      STATION_HITBOX_SIZES.passSlot.width,
      STATION_HITBOX_SIZES.passSlot.height,
    );
    entries.push({
      id: `pass_slot_${slot.slotIndex}`,
      kind: 'pass_slot',
      slotIndex: slot.slotIndex,
      rect,
      worldPos: rectCenter(rect),
      meta: {
        slotIndex: slot.slotIndex,
        occupied: slot.dishId !== null,
        ...(slot.tableId !== null ? { tableId: slot.tableId } : {}),
        ...(slot.tableNumber !== null ? { tableNumber: slot.tableNumber } : {}),
        ...(slot.dishId !== null ? { dishId: slot.dishId } : {}),
      },
    });
  }

  // 7. Chrome Order Wheel
  {
    const rect = makeSafeCenteredRect(
      state.kitchen.orderWheelPos.x,
      state.kitchen.orderWheelPos.y,
      STATION_HITBOX_SIZES.orderWheel.width,
      STATION_HITBOX_SIZES.orderWheel.height,
    );
    entries.push({
      id: 'order_wheel',
      kind: 'order_wheel',
      rect,
      worldPos: rectCenter(rect),
      meta: {
        ticketCount: state.kitchen.orderWheel.length,
      },
    });
  }

  // 8. Coffee Station (always present; stays hittable when bombed for rejection feedback)
  {
    const coffee = state.stations.coffee;
    const rect = makeSafeCenteredRect(
      coffee.pos.x,
      coffee.pos.y,
      STATION_HITBOX_SIZES.coffeeStation.width,
      STATION_HITBOX_SIZES.coffeeStation.height,
    );
    entries.push({
      id: 'coffee_station',
      kind: 'coffee_station',
      rect,
      worldPos: rectCenter(rect),
      meta: {
        tier: coffee.tier,
        readyCups: coffee.readyCups,
        maxCups: coffee.maxCups,
        disabled: isStationDisabled(state, 'coffee', coffee.disabledTimer),
      },
    });
  }

  // 9. Host Podium (always present at tier 0+)
  {
    const podium = state.stations.podium;
    const rect = makeSafeCenteredRect(
      podium.pos.x,
      podium.pos.y,
      STATION_HITBOX_SIZES.podium.width,
      STATION_HITBOX_SIZES.podium.height,
    );
    entries.push({
      id: 'podium',
      kind: 'podium',
      rect,
      worldPos: rectCenter(rect),
      meta: {
        tier: podium.tier,
        readyMenus: podium.readyMenus,
        maxMenus: podium.maxMenus,
        disabled: isStationDisabled(state, 'podium', podium.disabledTimer),
      },
    });
  }

  // 10. Wurlitzer Jukebox (only when unlocked)
  if (state.stations.jukebox.unlocked) {
    const jukebox = state.stations.jukebox;
    const disabled = isStationDisabled(state, 'jukebox', jukebox.disabledTimer);
    const rect = makeSafeCenteredRect(
      jukebox.pos.x,
      jukebox.pos.y,
      STATION_HITBOX_SIZES.jukebox.width,
      STATION_HITBOX_SIZES.jukebox.height,
    );
    entries.push({
      id: 'jukebox',
      kind: 'jukebox',
      rect,
      worldPos: rectCenter(rect),
      meta: {
        tier: jukebox.tier,
        ready: !disabled && jukebox.cooldownTimer <= 0,
        cooldownTimer: jukebox.cooldownTimer,
        playing: jukebox.playingTimer > 0,
        disabled,
      },
    });
  }

  // 11. Snack Counter (Venue 2+ when unlocked)
  if (state.stations.snack.unlocked) {
    const snack = state.stations.snack;
    const rect = makeSafeCenteredRect(
      snack.pos.x,
      snack.pos.y,
      STATION_HITBOX_SIZES.snackStation.width,
      STATION_HITBOX_SIZES.snackStation.height,
    );
    entries.push({
      id: 'snack_station',
      kind: 'snack_station',
      rect,
      worldPos: rectCenter(rect),
      meta: {
        tier: snack.tier,
        readySnacks: snack.readySnacks,
        maxSnacks: snack.maxSnacks,
        disabled: isStationDisabled(state, 'snack', snack.disabledTimer),
        ...(snack.snackDishId !== null ? { snackDishId: snack.snackDishId } : {}),
      },
    });
  }

  // 12. Dish Bin (always present)
  {
    const dishBin = state.stations.dishBin;
    const rect = makeSafeCenteredRect(
      dishBin.pos.x,
      dishBin.pos.y,
      STATION_HITBOX_SIZES.dishBin.width,
      STATION_HITBOX_SIZES.dishBin.height,
    );
    entries.push({
      id: 'dish_bin',
      kind: 'dish_bin',
      rect,
      worldPos: rectCenter(rect),
      meta: {
        tier: dishBin.tier,
        stackedCount: dishBin.stackedCount,
      },
    });
  }

  // The piano or the fireplace, by the right-hand wall
  const feature = state.roomFeature && ROOM_FEATURES[state.venueId]?.pos;
  if (feature) {
    const rect = makeSafeCenteredRect(feature.x, feature.y, ROOM_FEATURE_SIZE.width, ROOM_FEATURE_SIZE.height);
    entries.push({
      id: 'room_feature',
      kind: 'room_feature',
      rect,
      worldPos: rectCenter(rect),
      meta: { feature: state.roomFeature!.kind, ready: pianoReady(state) || fireLow(state) },
    });
  }

  // 13. Waiting-Line Parties (strictly WAITING_IN_LINE or WAITING_BLUE_HEARTS)
  const waitingParties = state.parties
    .filter(
      (p) => p.state === 'WAITING_IN_LINE' || p.state === 'WAITING_BLUE_HEARTS',
    )
    .sort((a, b) =>
      safeAsc(
        a.queueSlot ?? Number.POSITIVE_INFINITY,
        b.queueSlot ?? Number.POSITIVE_INFINITY,
      ),
    );
  for (const party of waitingParties) {
    const rect = makeSafeCenteredRect(
      party.pos.x,
      party.pos.y,
      STATION_HITBOX_SIZES.queueSlot.width,
      STATION_HITBOX_SIZES.queueSlot.height,
    );
    const primaryColor = party.seatColors[0] ?? 'red';
    entries.push({
      id: party.id,
      kind: 'waiting_party',
      ...(party.queueSlot !== null ? { slotIndex: party.queueSlot } : {}),
      rect,
      worldPos: rectCenter(rect),
      meta: {
        archetype: party.archetype,
        size: party.size,
        state: party.state,
        blueHearts: party.blueHearts,
        primaryColor,
        isVip: party.isVip,
        ...(party.queueSlot !== null ? { queueSlot: party.queueSlot } : {}),
      },
    });
  }

  // 14. Dining Booths / Tables (ascending tableNumber)
  const partyById = new Map<string, CustomerParty>();
  for (const party of state.parties) {
    partyById.set(party.id, party);
  }
  const tables = [...state.tables].sort((a, b) =>
    safeAsc(a.tableNumber, b.tableNumber),
  );
  for (const table of tables) {
    const rect = makeSafeCenteredRect(
      table.pos.x,
      table.pos.y,
      table.size.width,
      table.size.height,
    );
    const seatedParty =
      table.occupiedByPartyId !== null
        ? partyById.get(table.occupiedByPartyId)
        : undefined;
    const primaryColor = table.tableColors.find((c) => c !== null) ?? null;

    entries.push({
      id: table.id,
      kind: 'table',
      rect,
      worldPos: rectCenter(rect),
      meta: {
        tableNumber: table.tableNumber,
        capacity: table.capacity,
        cleanState: table.cleanState,
        occupied: table.occupiedByPartyId !== null,
        colorStreak: table.colorStreak,
        wrecked: table.wreckedTimer > 0,
        rocketShielded: table.rocketShielded,
        ...(primaryColor !== null ? { primaryColor } : {}),
        ...(seatedParty
          ? {
              partyId: seatedParty.id,
              partyState: seatedParty.state,
              partyArchetype: seatedParty.archetype,
            }
          : {}),
        ...(table.snackRequestedDishId !== null
          ? { snackRequestedDishId: table.snackRequestedDishId }
          : {}),
      },
    });
  }

  return entries;
}

// A direct tap or drop on a visible reward is a tap on that booth.
export function matchBadgeAt(state: GameState, partyId: string, x: number, y: number) {
  return state.tables.find(t => Math.abs(x - t.pos.x) <= 46 &&
    Math.abs(y - matchBadgeY(t)) <= 17 && evaluateSeatingPreview(state, partyId, t.id).colorBonus);
}

// Include the painted vinyl, seated guests and their request in a tap. This
// does not enlarge collision obstacles or take priority over hazards.
export function onBoothArtwork(table: TableState, x: number, y: number): boolean {
  const dx = Math.abs(x - table.pos.x);
  const dy = y - table.pos.y;
  const halfWidth = table.size.width / 2;
  const halfHeight = table.size.height / 2;
  if (!table.occupiedByPartyId) {
    // Include the lower lip of the long benches without extending the aisle side.
    const lip = table.capacity === 6 ? 73 : table.capacity === 4 ? 61 : halfHeight + 10;
    const back = table.capacity === 6 ? 60 : halfHeight + 10;
    return dx <= halfWidth + (table.capacity === 6 ? 20 : 15) && dy >= -back && dy <= lip;
  }
  if (dx <= 32 && Math.abs(dy + halfHeight + 24) <= 27) return true;
  const width = table.capacity === 6 ? 100 : table.capacity === 4 ? 83 : 74;
  const height = table.capacity === 6 ? 87 : table.capacity === 4 ? 73 : 61;
  return dx <= width && Math.abs(dy) <= height;
}

/**
 * Pure priority-ordered hit-test in canonical 1280x720 world coordinates.
 * Returns null for non-finite or out-of-world (letterbox) coordinates.
 */
export function hitTestWorld(
  state: GameState,
  worldX: number,
  worldY: number,
  tapScale?: number,
): HitTarget | null {
  if (
    !Number.isFinite(worldX) ||
    !Number.isFinite(worldY) ||
    worldX < 0 ||
    worldX > WORLD_WIDTH ||
    worldY < 0 ||
    worldY > WORLD_HEIGHT
  ) {
    return null;
  }

  if (state.selectedPartyId) {
    const booth = matchBadgeAt(state, state.selectedPartyId, worldX, worldY);
    if (booth) return { kind: 'table', id: booth.id, worldPos: { ...booth.pos } };
  }

  // Tapping the actual plate while it is in Bram's hand targets its final pad.
  if (tapScale) {
    for (const slot of state.kitchen.passSlots) {
      if (!slot.dishId || slot.fromBurner === undefined) continue;
      const plate = platePose(state.kitchen, slot);
      if (Math.abs(worldX - plate.x) <= 20 * plate.scale && Math.abs(worldY - plate.y) <= 15 * plate.scale) {
        return { kind: 'pass_slot', id: 'pass_slot_' + slot.slotIndex, slotIndex: slot.slotIndex, worldPos: { ...slot.pos } };
      }
    }
  }
  const entries = getWorldInteractiveEntries(state);
  for (const entry of entries) {
    const r = entry.rect;
    if (tapScale && entry.kind === 'waiting_party' && Math.abs(worldY - entry.worldPos.y - lineOffset(entry.slotIndex)) > 47) continue;
    if (
      worldX >= r.x &&
      worldX <= r.x + r.width &&
      worldY >= r.y &&
      worldY <= r.y + r.height
    ) {
      return {
        kind: entry.kind,
        id: entry.id,
        ...(entry.slotIndex !== undefined ? { slotIndex: entry.slotIndex } : {}),
        worldPos: { x: entry.worldPos.x, y: entry.worldPos.y },
      };
    }
  }

  // Preserve exact hit priority. In the gaps, include the full group,
  // speech bubble and a thumb-sized margin around small station buttons.
  if (tapScale && tapScale > 0) {
    // Check visible requests first. On a six-top the top of an order bubble
    // can reach the padding around the row above it.
    for (const table of state.tables) {
      if (!table.occupiedByPartyId) continue;
      const party = state.parties.find(p => p.id === table.occupiedByPartyId);
      if (!party || party.state === 'WALKING_TO_TABLE') continue;
      if (party.complaintId && !state.selectedPartyId) {
        const bubble = complaintPosition(table);
        if (Math.abs(worldX - bubble.x) <= 24 && Math.abs(worldY - bubble.y) <= 23) {
          const mess = state.hazards.spills.find(s => s.id === party.complaintId);
          if (mess) return { kind: 'spill', id: mess.id, worldPos: { ...mess.pos } };
        }
      }
      const { x, y, half, snackX } = boothPrompts(table, party);
      if (Math.abs(worldY - y) <= 28 && worldX >= x - half - 8 &&
          worldX <= (snackX == null ? x + half : snackX + 17) + 8) {
        return { kind: 'table', id: table.id, worldPos: { ...table.pos } };
      }
    }
    const booth = state.tables.find(t => onBoothArtwork(t, worldX, worldY));
    if (booth) return { kind: 'table', id: booth.id, worldPos: { ...booth.pos } };

    // The tub and the stack above it are one destination. Extend onto
    // empty floor only, so a direct hit on a spill or booth still wins.
    const bin = state.stations.dishBin.pos;
    const binRadius = Math.max(60, Math.min(100, 42 / tapScale));
    if (Math.abs(worldX - bin.x) <= binRadius && Math.abs(worldY - bin.y + 6) <= binRadius) {
      return { kind: 'dish_bin', id: 'dish_bin', worldPos: { ...bin } };
    }

    const radius = Math.min(44, 22 / tapScale);
    let near: WorldHitEntry | undefined;
    let best = Infinity;
    for (const entry of entries) {
      const dx = Math.abs(worldX - entry.worldPos.x);
      const dy = worldY - entry.worldPos.y - (entry.kind === 'waiting_party' ? lineOffset(entry.slotIndex) : 0);
      let distance = Math.hypot(dx, dy);
      if (entry.kind === 'table' && entry.meta?.occupied) {
        const bubbleY = dy + entry.rect.height / 2 + 24;
        if (dx <= 32 && Math.abs(bubbleY) <= Math.max(24, radius * .75)) {
          distance = Math.hypot(dx, bubbleY);
        } else if (dx > entry.rect.width / 2 + 22 || Math.abs(dy) > entry.rect.height / 2 + 35) continue;
      } else if (entry.kind === 'waiting_party') {
        const width = lineWidth(Number(entry.meta?.size), entry.slotIndex);
        if (worldX < entry.worldPos.x - 95 || worldX > entry.worldPos.x - 95 + width ||
            Math.abs(dy) > 47) continue;
        distance = Math.abs(dy);
      } else if (entry.kind === 'jukebox' || entry.kind === 'podium') {
        // Both stand above their base. Include the crown of the jukebox
        // and the top of the lectern without taking taps from the line.
        const top = entry.kind === 'jukebox' ? 62 : 48;
        if (dx > Math.max(radius, entry.rect.width / 2 + 4) ||
            dy < -top || dy > Math.max(radius, entry.rect.height / 2)) continue;
      } else if (dx > Math.max(radius, entry.rect.width / 2) ||
          Math.abs(dy) > Math.max(radius, entry.rect.height / 2)) continue;
      if (distance < best) {
        best = distance;
        near = entry;
      }
    }
    if (near) {
      const { kind, id, slotIndex, worldPos } = near;
      return { kind, id, slotIndex, worldPos: { ...worldPos } };
    }
  }
  return null;
}

/**
 * Projects all active world interactive targets into viewport CSS bounding boxes.
 * Consumed directly by window.__HUSTLE_DEBUG__.getInteractiveBounds().
 */
export function getInteractiveBounds(
  state: GameState,
  canvasRect: CanvasRectLike,
  vp: ViewportTransform,
): InteractiveBound[] {
  const entries = getWorldInteractiveEntries(state);
  return entries.map((entry) => {
    const clientRect = worldRectToClient(entry.rect, canvasRect, vp);
    return {
      id: entry.id,
      kind: entry.kind,
      x: clientRect.x,
      y: clientRect.y,
      width: clientRect.width,
      height: clientRect.height,
      cx: clientRect.x + clientRect.width / 2,
      cy: clientRect.y + clientRect.height / 2,
      ...(entry.meta !== undefined ? { meta: entry.meta } : {}),
    };
  });
}
