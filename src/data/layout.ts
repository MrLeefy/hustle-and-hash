import type {
  Rect,
  Size,
  StationLayoutConfig,
  TableCapacity,
  TableLayoutSlot,
  Vec2,
  VenueId,
  VenueLayoutConfig,
} from '../types';
import { HUD_SAFE_TOP_Y, WORLD_HEIGHT, WORLD_WIDTH } from './constants';

export const DINING_FLOOR_BOUNDS: Readonly<Rect> = {
  x: 260,
  y: 230,
  width: 780, // x: 260..1040
  height: 410, // y: 230..640
} as const;

/**
 * Walkable floor rectangle for Dizzy navigation:
 * - Left edge x=135 stays strictly right of queueSlots (x2=129) and opens a 50px corridor before podium (x1=185).
 * - Top edge y=228 stays strictly below back-wall stations and jukebox (y2=227) with zero perimeter overlap.
 * - Right edge x2=1105 stays strictly left of dishBin (x1=1111) and off-floor helperDock (x1=1113).
 */
export const WALKABLE_FLOOR_BOUNDS: Readonly<Rect> = {
  x: 135,
  y: 228,
  width: 970, // x: 135..1105
  height: 452, // y: 228..680
} as const;

/**
 * Single source of truth for interactive perimeter station & queue slot hitboxes.
 * Every hitbox satisfies width >= 56, height >= 56, and top >= HUD_SAFE_TOP_Y (68).
 */
export const STATION_HITBOX_SIZES = {
  orderWheel: { width: 64, height: 64 } satisfies Size,
  passSlot: { width: 60, height: 56 } satisfies Size,
  coffeeStation: { width: 64, height: 64 } satisfies Size,
  snackStation: { width: 64, height: 64 } satisfies Size,
  jukebox: { width: 64, height: 64 } satisfies Size,
  podium: { width: 60, height: 64 } satisfies Size,
  queueSlot: { width: 68, height: 60 } satisfies Size,
  dishBin: { width: 68, height: 68 } satisfies Size,
  helperDock: { width: 64, height: 64 } satisfies Size,
} as const;

const BOOTH_SIZE_2: Size = { width: 108, height: 84 };
const BOOTH_SIZE_4: Size = { width: 124, height: 88 };
const BOOTH_SIZE_6: Size = { width: 136, height: 92 };

const SEAT_OFFSETS_2: Vec2[] = [
  { x: -34, y: 0 },
  { x: 34, y: 0 },
];

const SEAT_OFFSETS_4: Vec2[] = [
  { x: -42, y: -18 },
  { x: -42, y: 18 },
  { x: 42, y: -18 },
  { x: 42, y: 18 },
];

const SEAT_OFFSETS_6: Vec2[] = [
  { x: -46, y: -24 },
  { x: -46, y: 0 },
  { x: -46, y: 24 },
  { x: 46, y: -24 },
  { x: 46, y: 0 },
  { x: 46, y: 24 },
];

function cloneOffsets(offsets: readonly Vec2[]): Vec2[] {
  return offsets.map((pt) => ({ x: pt.x, y: pt.y }));
}

// These two rooms keep the aisle to the upper right booth clear, so the dish
// bin and the helper's dock stand lower down.
const LOW_BIN: readonly VenueId[] = ['lagoon_luau', 'hollywood'];

function createStations(venueId: VenueId): StationLayoutConfig {
  const binY = LOW_BIN.includes(venueId) ? 546 : 450;
  return {
    orderWheelPos: { x: 340, y: 168 },
    orderWheelServicePos: { x: 340, y: 232 },
    passSlotPositions: [
      { x: 430, y: 174 },
      { x: 514, y: 174 },
      { x: 598, y: 174 },
      { x: 682, y: 174 },
      { x: 766, y: 174 },
      { x: 850, y: 174 },
    ],
    passServiceY: 232,
    chefHomePos: { x: 640, y: 122 },
    coffeePos: { x: 920, y: 172 },
    coffeeServicePos: { x: 920, y: 234 },
    snackPos: { x: 1020, y: 172 },
    snackServicePos: { x: 1020, y: 234 },
    // The jukebox stands against the back wall, between the line and the order wheel.
    jukeboxPos: { x: 250, y: 180 },
    jukeboxServicePos: { x: 250, y: 234 },
    // The menu stand is on the edge of the carpet, between the third and fourth places in
    // line, at the mouth of the aisle that runs between the two rows of booths.
    podiumPos: { x: 186, y: 482 },
    podiumServicePos: { x: 250, y: 464 },
    dishBinPos: { x: 1145, y: binY },
    dishBinServicePos: { x: 1076, y: binY },
    // Off-floor perimeter dock strictly right of WALKABLE_FLOOR_BOUNDS (x2=1105); helpers emerge onto the floor from here.
    helperDockPos: { x: 1145, y: binY === 450 ? 585 : 646 },
    doorPos: { x: 45, y: 635 },
    queueSlots: [
      { x: 95, y: 260 },
      { x: 95, y: 342 },
      { x: 95, y: 424 },
      { x: 95, y: 506 },
      { x: 95, y: 588 },
    ],
    // Beside the line (x2=129), level with each group and so between the jukebox and the menu stand.
    queueServiceX: 150,
    waitressStartPos: { x: 640, y: 464 },
  };
}

function booth(n: number, x: number, y: number, capacity: TableCapacity): TableLayoutSlot {
  const size = capacity === 2 ? BOOTH_SIZE_2 : capacity === 4 ? BOOTH_SIZE_4 : BOOTH_SIZE_6;
  const offsets = capacity === 2 ? SEAT_OFFSETS_2 : capacity === 4 ? SEAT_OFFSETS_4 : SEAT_OFFSETS_6;
  return {
    id: 'table_' + n, tableNumber: n, capacity, pos: { x, y }, size: { ...size },
    servicePos: { x, y: y < 440 ? y + 84 : y - 80 }, seatOffsets: cloneOffsets(offsets), initialColor: null,
  };
}

type Floor = readonly (readonly [x: number, y: number, seats: TableCapacity])[];

// Every restaurant arranges its booths its own way, with 4, 5, 6 and 7 booths.
// Each floor size seats the same groups everywhere, so only the walk differs.
// Any two booths leave an aisle of 110px between them, across or down.
const FLOORS: Readonly<Record<VenueId, readonly [Floor, Floor, Floor, Floor]>> = {
  // Straight rows.
  hustle_hash: [
    [[485, 360, 2], [755, 360, 2], [485, 558, 4], [755, 558, 4]],
    [[418, 360, 2], [660, 360, 2], [900, 360, 4], [530, 562, 4], [786, 562, 4]],
    [[418, 360, 2], [660, 360, 4], [900, 360, 2], [418, 562, 4], [660, 562, 4], [900, 562, 4]],
    [[426, 360, 4], [668, 360, 4], [910, 360, 4], [295, 560, 2], [513, 560, 2], [731, 560, 2], [949, 560, 2]],
  ],
  // Rows that rise and fall like a wave, with a clear run between them for the tide.
  lagoon_luau: [
    [[400, 356, 2], [655, 384, 4], [910, 356, 4], [655, 590, 6]],
    [[400, 356, 2], [655, 386, 4], [910, 356, 2], [410, 566, 4], [900, 566, 6]],
    [[400, 356, 2], [655, 388, 4], [910, 356, 2], [400, 566, 6], [655, 592, 4], [910, 566, 6]],
    [[344, 388, 2], [562, 356, 2], [780, 388, 2], [998, 356, 2], [416, 592, 4], [668, 592, 4], [920, 592, 6]],
  ],
  // Booths in orbit around the middle of the room.
  moonbase_malt: [
    [[530, 358, 2], [780, 358, 4], [400, 562, 4], [910, 562, 6]],
    [[400, 356, 2], [910, 356, 4], [655, 462, 6], [400, 566, 4], [910, 566, 2]],
    [[400, 356, 2], [655, 394, 4], [910, 356, 2], [400, 558, 6], [655, 596, 4], [910, 558, 6]],
    [[426, 358, 4], [668, 396, 6], [910, 358, 4], [295, 560, 2], [513, 598, 2], [731, 598, 2], [949, 560, 2]],
  ],
  // A trail that runs down across the room.
  rusty_spur: [
    [[380, 358, 2], [740, 358, 4], [560, 566, 4], [900, 576, 6]],
    [[400, 356, 2], [650, 372, 4], [900, 388, 4], [490, 578, 6], [755, 596, 2]],
    [[400, 356, 2], [650, 372, 4], [900, 388, 2], [400, 558, 6], [650, 574, 4], [900, 592, 6]],
    [[426, 356, 4], [668, 372, 6], [910, 388, 4], [295, 558, 2], [513, 572, 2], [731, 586, 2], [949, 598, 2]],
  ],
  // The trail climbs the other way, up to the fireplace.
  frostbite: [
    [[800, 360, 6], [400, 578, 4], [650, 578, 2], [900, 578, 4]],
    [[400, 394, 4], [650, 374, 2], [900, 358, 6], [525, 596, 2], [775, 578, 4]],
    [[400, 392, 2], [650, 374, 2], [900, 358, 4], [400, 592, 6], [650, 576, 4], [900, 560, 6]],
    [[404, 394, 4], [646, 376, 4], [894, 358, 6], [295, 598, 2], [513, 596, 2], [731, 578, 2], [949, 560, 2]],
  ],
  // Seats around a stage, with a broad aisle up the middle.
  hollywood: [
    [[400, 358, 2], [900, 358, 4], [400, 562, 4], [900, 562, 6]],
    [[400, 358, 2], [900, 358, 2], [400, 566, 4], [650, 592, 6], [900, 566, 4]],
    [[400, 358, 4], [650, 380, 2], [900, 358, 4], [400, 562, 6], [650, 592, 2], [900, 562, 6]],
    [[344, 356, 2], [562, 380, 2], [780, 380, 2], [998, 356, 2], [416, 580, 4], [668, 594, 6], [920, 580, 4]],
  ],
};

export function tablesForShift(venueId: VenueId, count: number): TableLayoutSlot[] {
  const floors = FLOORS[venueId];
  return floors[Math.max(0, Math.min(count - 4, floors.length - 1))].map(([x, y, seats], i) => booth(i + 1, x, y, seats));
}

function venueLayout(venueId: VenueId, tables: TableLayoutSlot[]): VenueLayoutConfig {
  return {
    venueId, worldWidth: WORLD_WIDTH, worldHeight: WORLD_HEIGHT, hudSafeTopY: HUD_SAFE_TOP_Y,
    walkableBounds: { ...WALKABLE_FLOOR_BOUNDS }, stations: createStations(venueId), tables,
  };
}

/** Each restaurant's own stations, and the floor its Endless shift uses. */
export const VENUE_LAYOUTS: Readonly<Record<VenueId, VenueLayoutConfig>> = {
  hustle_hash: venueLayout('hustle_hash', [
    booth(1, 485, 360, 2), booth(2, 835, 360, 2), booth(3, 485, 566, 4), booth(4, 835, 566, 4),
  ]),
  lagoon_luau: venueLayout('lagoon_luau', tablesForShift('lagoon_luau', 5)),
  moonbase_malt: venueLayout('moonbase_malt', tablesForShift('moonbase_malt', 6)),
  rusty_spur: venueLayout('rusty_spur', tablesForShift('rusty_spur', 6)),
  frostbite: venueLayout('frostbite', tablesForShift('frostbite', 6)),
  hollywood: venueLayout('hollywood', tablesForShift('hollywood', 6)),
};

/** Where Dizzy waits for the first guests: in the open, never against a booth. */
export function waitressStart(venueId: VenueId, count: number): Vec2 {
  const { waitressStartPos } = VENUE_LAYOUTS[venueId].stations;
  if (count < 5) return waitressStartPos;
  return venueId === 'moonbase_malt' && count === 5 ? { x: 520, y: 464 } : { ...waitressStartPos, x: 545 };
}

function besideBooths(venueId: VenueId): Vec2[] {
  return VENUE_LAYOUTS[venueId].tables.flatMap(({ pos, size }) =>
    [-1, 1].map(side => ({ x: pos.x + side * (size.width / 2 + 43), y: pos.y + 23 })));
}

export const SPILL_ANCHORS_BY_VENUE: Readonly<Record<VenueId, readonly Vec2[]>> = {
  hustle_hash: besideBooths('hustle_hash'), lagoon_luau: besideBooths('lagoon_luau'),
  moonbase_malt: besideBooths('moonbase_malt'), rusty_spur: besideBooths('rusty_spur'),
  frostbite: besideBooths('frostbite'), hollywood: besideBooths('hollywood'),
};

export function getVenueLayout(venueId: VenueId): VenueLayoutConfig {
  return VENUE_LAYOUTS[venueId];
}

export function getMaxTableCapacity(venueId: VenueId): TableCapacity {
  const layout = VENUE_LAYOUTS[venueId];
  let maxCap: TableCapacity = 2;
  for (const table of layout.tables) {
    if (table.capacity > maxCap) {
      maxCap = table.capacity;
    }
  }
  return maxCap;
}

/** Floor plans are selected per shift. Endless keeps the original venue table count. */
export function tableCountForShift(shift: number): number {
  return shift <= 5 ? 4 : shift <= 10 ? 5 : shift <= 20 ? 6 : 7;
}
