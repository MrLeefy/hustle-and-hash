import type {
  Rect,
  Size,
  StationLayoutConfig,
  TableCapacity,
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
 * Walkable floor rectangle for Pip navigation:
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

function createSharedStations(): StationLayoutConfig {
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
    jukeboxPos: { x: 185, y: 195 },
    jukeboxServicePos: { x: 252, y: 232 },
    podiumPos: { x: 215, y: 330 },
    podiumServicePos: { x: 278, y: 330 },
    dishBinPos: { x: 1145, y: 450 },
    dishBinServicePos: { x: 1076, y: 450 },
    // Off-floor perimeter dock strictly right of WALKABLE_FLOOR_BOUNDS (x2=1105); helpers emerge onto the floor from here.
    helperDockPos: { x: 1145, y: 585 },
    doorPos: { x: 45, y: 635 },
    queueSlots: [
      { x: 95, y: 260 },
      { x: 95, y: 342 },
      { x: 95, y: 424 },
      { x: 95, y: 506 },
      { x: 95, y: 588 },
    ],
    // Centered in the 56px gap between queueSlots (x2=129) and podium (x1=185), strictly inside WALKABLE_FLOOR_BOUNDS.
    queueServiceX: 157,
    waitressStartPos: { x: 640, y: 464 },
  };
}

/**
 * Mathematically verified 1280x720 floor layouts for all 3 venues:
 * - Zero overlapping tables or stations
 * - >= 110px edge-to-edge walkable aisle clearance between every table pair and every (table, station) pair
 * - All tables strictly inside [260..1040, 230..640]
 * - All interactive hitboxes >= 56x56 and top >= 68
 */
export const VENUE_LAYOUTS: Readonly<Record<VenueId, VenueLayoutConfig>> = {
  hustle_hash: {
    venueId: 'hustle_hash',
    worldWidth: WORLD_WIDTH,
    worldHeight: WORLD_HEIGHT,
    hudSafeTopY: HUD_SAFE_TOP_Y,
    walkableBounds: { ...WALKABLE_FLOOR_BOUNDS },
    stations: createSharedStations(),
    tables: [
      {
        id: 'table_1',
        tableNumber: 1,
        capacity: 2,
        pos: { x: 485, y: 360 },
        size: { ...BOOTH_SIZE_2 },
        servicePos: { x: 485, y: 444 },
        seatOffsets: cloneOffsets(SEAT_OFFSETS_2),
        initialColor: null,
      },
      {
        id: 'table_2',
        tableNumber: 2,
        capacity: 2,
        pos: { x: 835, y: 360 },
        size: { ...BOOTH_SIZE_2 },
        servicePos: { x: 835, y: 444 },
        seatOffsets: cloneOffsets(SEAT_OFFSETS_2),
        initialColor: null,
      },
      {
        id: 'table_3',
        tableNumber: 3,
        capacity: 4,
        pos: { x: 485, y: 566 },
        size: { ...BOOTH_SIZE_4 },
        servicePos: { x: 485, y: 484 },
        seatOffsets: cloneOffsets(SEAT_OFFSETS_4),
        initialColor: null,
      },
      {
        id: 'table_4',
        tableNumber: 4,
        capacity: 4,
        pos: { x: 835, y: 566 },
        size: { ...BOOTH_SIZE_4 },
        servicePos: { x: 835, y: 484 },
        seatOffsets: cloneOffsets(SEAT_OFFSETS_4),
        initialColor: null,
      },
    ],
  },
  lagoon_luau: {
    venueId: 'lagoon_luau',
    worldWidth: WORLD_WIDTH,
    worldHeight: WORLD_HEIGHT,
    hudSafeTopY: HUD_SAFE_TOP_Y,
    walkableBounds: { ...WALKABLE_FLOOR_BOUNDS },
    stations: createSharedStations(),
    tables: [
      {
        id: 'table_1',
        tableNumber: 1,
        capacity: 2,
        pos: { x: 418, y: 360 },
        size: { ...BOOTH_SIZE_2 },
        servicePos: { x: 418, y: 444 },
        seatOffsets: cloneOffsets(SEAT_OFFSETS_2),
        initialColor: null,
      },
      {
        id: 'table_2',
        tableNumber: 2,
        capacity: 2,
        pos: { x: 660, y: 360 },
        size: { ...BOOTH_SIZE_2 },
        servicePos: { x: 660, y: 444 },
        seatOffsets: cloneOffsets(SEAT_OFFSETS_2),
        initialColor: null,
      },
      {
        id: 'table_3',
        tableNumber: 3,
        capacity: 4,
        pos: { x: 906, y: 360 },
        size: { ...BOOTH_SIZE_4 },
        servicePos: { x: 906, y: 444 },
        seatOffsets: cloneOffsets(SEAT_OFFSETS_4),
        initialColor: null,
      },
      {
        id: 'table_4',
        tableNumber: 4,
        capacity: 4,
        pos: { x: 510, y: 568 },
        size: { ...BOOTH_SIZE_4 },
        servicePos: { x: 510, y: 484 },
        seatOffsets: cloneOffsets(SEAT_OFFSETS_4),
        initialColor: null,
      },
      {
        id: 'table_5',
        tableNumber: 5,
        capacity: 6,
        pos: { x: 820, y: 568 },
        size: { ...BOOTH_SIZE_6 },
        servicePos: { x: 820, y: 484 },
        seatOffsets: cloneOffsets(SEAT_OFFSETS_6),
        initialColor: null,
      },
    ],
  },
  moonbase_malt: {
    venueId: 'moonbase_malt',
    worldWidth: WORLD_WIDTH,
    worldHeight: WORLD_HEIGHT,
    hudSafeTopY: HUD_SAFE_TOP_Y,
    walkableBounds: { ...WALKABLE_FLOOR_BOUNDS },
    stations: createSharedStations(),
    tables: [
      {
        id: 'table_1',
        tableNumber: 1,
        capacity: 2,
        pos: { x: 418, y: 360 },
        size: { ...BOOTH_SIZE_2 },
        servicePos: { x: 418, y: 444 },
        seatOffsets: cloneOffsets(SEAT_OFFSETS_2),
        initialColor: null,
      },
      {
        id: 'table_2',
        tableNumber: 2,
        capacity: 4,
        pos: { x: 664, y: 360 },
        size: { ...BOOTH_SIZE_4 },
        servicePos: { x: 664, y: 444 },
        seatOffsets: cloneOffsets(SEAT_OFFSETS_4),
        initialColor: null,
      },
      {
        id: 'table_3',
        tableNumber: 3,
        capacity: 2,
        pos: { x: 910, y: 360 },
        size: { ...BOOTH_SIZE_2 },
        servicePos: { x: 910, y: 444 },
        seatOffsets: cloneOffsets(SEAT_OFFSETS_2),
        initialColor: null,
      },
      {
        id: 'table_4',
        tableNumber: 4,
        capacity: 6,
        pos: { x: 426, y: 568 },
        size: { ...BOOTH_SIZE_6 },
        servicePos: { x: 426, y: 484 },
        seatOffsets: cloneOffsets(SEAT_OFFSETS_6),
        initialColor: null,
      },
      {
        id: 'table_5',
        tableNumber: 5,
        capacity: 4,
        pos: { x: 672, y: 568 },
        size: { ...BOOTH_SIZE_4 },
        servicePos: { x: 672, y: 484 },
        seatOffsets: cloneOffsets(SEAT_OFFSETS_4),
        initialColor: null,
      },
      {
        id: 'table_6',
        tableNumber: 6,
        capacity: 6,
        pos: { x: 920, y: 568 },
        size: { ...BOOTH_SIZE_6 },
        servicePos: { x: 920, y: 484 },
        seatOffsets: cloneOffsets(SEAT_OFFSETS_6),
        initialColor: null,
      },
    ],
  },
} as const;

export const SPILL_ANCHORS_BY_VENUE: Readonly<Record<VenueId, readonly Vec2[]>> = {
  hustle_hash: [
    { x: 485, y: 462 },
    { x: 835, y: 462 },
    { x: 660, y: 360 },
    { x: 660, y: 566 },
    { x: 660, y: 262 },
    { x: 340, y: 462 },
  ],
  lagoon_luau: [
    { x: 418, y: 462 },
    { x: 660, y: 462 },
    { x: 906, y: 462 },
    { x: 539, y: 360 },
    { x: 779, y: 360 },
    { x: 660, y: 568 },
  ],
  moonbase_malt: [
    { x: 418, y: 462 },
    { x: 664, y: 462 },
    { x: 910, y: 462 },
    { x: 537, y: 360 },
    { x: 791, y: 360 },
    { x: 552, y: 568 },
    { x: 793, y: 568 },
  ],
} as const;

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
