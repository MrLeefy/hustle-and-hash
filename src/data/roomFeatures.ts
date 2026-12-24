import type { RoomFeatureKind, Vec2, VenueId } from '../types';

export interface RoomFeature {
  kind: RoomFeatureKind;
  /** The Story shift that introduces it. */
  fromShift: number;
  /** Something Dizzy or the player can tap, standing on the right-hand wall. */
  pos?: Vec2;
  servicePos?: Vec2;
}

// Each location after the first has one thing of its own. The Moonbase has its
// rockets, which are hazards.
export const ROOM_FEATURES: Partial<Record<VenueId, RoomFeature>> = {
  lagoon_luau: { kind: 'tide', fromShift: 1 },
  rusty_spur: { kind: 'piano', fromShift: 3, pos: { x: 1150, y: 318 } },
  frostbite: { kind: 'fire', fromShift: 3, pos: { x: 1150, y: 318 }, servicePos: { x: 1080, y: 330 } },
  hollywood: { kind: 'spotlight', fromShift: 4 },
};

export const ROOM_FEATURE_SIZE = { width: 92, height: 92 };

export const LITTER = { scoopSec: 1.25, scoopRadius: 136 } as const;
export const SALOON_WIND = { firstSec: 7, gapSec: [32, 40], cap: 8 } as const;

export const TIDE = {
  warnSec: 2.5, rollSec: 2.4, wetSec: 7, firstSec: 7, endlessPeriod: 22,
  /** The water stops at the carpet. */
  left: 216, laneTop: 428, laneBottom: 512, speed: .5,
} as const;
export const PIANO = { firstSec: 12, playSec: 8, restSec: 45, hearts: .4 } as const;
export const FIRE = { firstSec: 8, burnSec: 28, topUpSec: 10, x: 930, y: 420, radius: 280, decay: .75 } as const;
export const SPOTLIGHT = { firstSec: 18, litSec: 14, gapSec: [16, 26], retrySec: 2, points: 75 } as const;
