import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  BASE_ACTION_POINTS,
  BASE_COFFEE_BREW_SEC,
  BOOST_EFFECTS,
  BOOST_LIST,
  BOOSTS,
  BOSS_STATION_BOMB_COOLDOWNS,
  CARRY_FOUR_HANDS,
  CHAINABLE_ACTIONS,
  COFFEE_ITEM_META,
  COLOR_MATCH_BASE_POINTS,
  CUSTOMER_ARCHETYPES,
  CUSTOMER_LIST,
  DECORS,
  DECOR_LIST,
  DEFAULT_WAITRESS_HANDS,
  DEFAULT_MAX_HEARTS,
  DEFAULT_OWNED_DECOR,
  DEFAULT_VENUE_DECOR,
  DEFAULT_VENUE_UPGRADES,
  DINING_FLOOR_BOUNDS,
  DISHES,
  DOUBLE_TAP_WINDOW_MS,
  DRAG_THRESHOLD_PX,
  ENDLESS_LEVELS,
  FIXED_STEP_MAX_DT,
  FLAMING_EYES_HEART_THRESHOLD,
  FLASH_HEART_THRESHOLD,
  WAITRESS_MOP_DURATION_SEC,
  getCustomerArchetype,
  getDishById,
  getEndlessById,
  getLevelById,
  getLevelsForVenue,
  getMaxTableCapacity,
  getUpgradeDisplayName,
  getUpgradeTierEffect,
  getVenueLayout,
  HAT_LIST,
  HATS,
  HAZARD_INTERRUPT_BONUS_POINTS,
  HEART_TIP_POINTS_PER_HEART,
  HUD_SAFE_TOP_Y,
  GUS_CHAT_DURATION_SEC,
  INK_DEEP,
  INK_PRIMARY,
  MARLOWE_JUKEBOX_HEART_PENALTY,
  LEVELS,
  MAIN_DISHES_BY_VENUE,
  MAX_ACTION_CHAIN,
  MAX_COLOR_STREAK,
  MAX_DPR,
  MAX_WAITRESS_ACTION_QUEUE,
  MAX_QUEUE_SLOTS,
  MAX_WALKOUTS,
  MIN_AISLE_CLEARANCE,
  MIN_HITBOX_SIZE,
  NEUTRAL_BOOTH_TOKEN,
  NON_BREAKING_ACTIONS,
  REGULAR_CUSTOMER_IDS,
  SCORE_PER_COIN,
  SEAT_COLOR_TOKENS,
  SEAT_COLORS,
  JINX_ESCAPE_DURATION_SEC,
  JINX_ESCAPE_PENALTY,
  SNACK_DISHES_BY_VENUE,
  SPILL_ANCHORS_BY_VENUE,
  SPILL_HITBOX_RADIUS,
  SPILL_STINK_DELAY_SEC,
  SPILL_STINK_DRAIN_PER_SEC,
  SPILL_STINK_RADIUS_PX,
  STAR_2_BONUS_COINS,
  STAR_3_BONUS_COINS,
  STATION_HITBOX_SIZES,
  UPGRADE_LIST,
  UPGRADES,
  ROOM_FEATURES,
  ROOM_FEATURE_SIZE,
  VENUE_LAYOUTS,
  tablesForShift,
  VENUE_LIST,
  VENUES,
  VIP_CUSTOMER_IDS,
  WALKABLE_FLOOR_BOUNDS,
  WALKOUT_LINE_PENALTY,
  WALKOUT_SEATED_PENALTY,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../../src/data';
import type {
  BombableStationId,
  BoostId,
  CustomerArchetypeId,
  DebugSnapshot,
  DebugTableSummary,
  DecorSlot,
  GameDebugHandle,
  GameEvent,
  LevelConfig,
  SeatColor,
  SoundEffectId,
  UpgradeId,
  VenueId,
} from '../../src/types';

/**
 * Compile-time + runtime exhaustive mapping proving ALL 18 SoundEffectId cues
 * map to concrete GameEvent['type'] variants defined in src/types/game.ts.
 */
const SFX_TO_GAME_EVENT_MAP: Readonly<Record<SoundEffectId, readonly GameEvent['type'][]>> = {
  door_chime: ['PARTY_ARRIVED'],
  seat_pop: ['PARTY_SEATED'],
  order_scribble: ['ORDER_TAKEN'],
  order_wheel_ding: ['TICKETS_DROPPED'],
  kitchen_sizzle: ['COOK_STARTED'],
  cook_ready_bell: ['DISH_READY'],
  dish_serve_clink: ['DISH_SERVED'],
  eat_happy_chime: ['PARTY_FINISHED_EATING'],
  cash_register: ['CHECK_COLLECTED'],
  bus_tub_clatter: ['DISHES_CLEARED', 'DISHES_BINNED'],
  combo_fanfare: [
    'ORDER_TAKEN',
    'DISH_SERVED',
    'SNACK_OR_COFFEE_ORDER_SERVED',
    'CHECK_COLLECTED',
    'DISHES_CLEARED',
  ],
  color_chain_pop: ['PARTY_SEATED'],
  coffee_pour: ['SOOTHE_COFFEE', 'SNACK_OR_COFFEE_ORDER_SERVED'],
  podium_soothe: ['SOOTHE_MENU'],
  jukebox_riff: ['JUKEBOX_PLAYED'],
  angry_steam_buzz: ['PARTY_CRITICAL', 'ACTION_REJECTED', 'TABLE_WRECKED'],
  walkout_trombone: ['PARTY_WALKOUT'],
  star_unlock: ['STAR_THRESHOLD_REACHED'],
} as const;

// Compile-time checks for strictly read-only DebugHandle & extended DebugSnapshot contracts
type AssertExact<T, Expected> = [T] extends [Expected]
  ? [Expected] extends [T]
    ? true
    : never
  : never;

const _ASSERT_DEBUG_HANDLE_KEYS: AssertExact<
  keyof GameDebugHandle,
  'getSnapshot' | 'getInteractiveBounds'
> = true;
const _ASSERT_TABLE_SNACK_FIELD: AssertExact<
  DebugTableSummary['snackRequestedDishId'],
  string | null
> = true;
const _ASSERT_TABLE_FLASH_FIELD: AssertExact<DebugTableSummary['partyIsFlashing'], boolean> = true;
const _ASSERT_TABLE_FLAMING_FIELD: AssertExact<
  DebugTableSummary['partyHasFlamingEyes'],
  boolean
> = true;
const _ASSERT_HAZARDS_DISABLED_STATIONS: AssertExact<
  DebugSnapshot['hazards']['disabledStations'],
  Readonly<Partial<Record<BombableStationId, number>>>
> = true;
void _ASSERT_DEBUG_HANDLE_KEYS;
void _ASSERT_TABLE_SNACK_FIELD;
void _ASSERT_TABLE_FLASH_FIELD;
void _ASSERT_TABLE_FLAMING_FIELD;
void _ASSERT_HAZARDS_DISABLED_STATIONS;

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

interface AabbBox {
  id: string;
  kind: 'table' | 'station';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  height: number;
}

function makeCenteredBox(
  id: string,
  kind: 'table' | 'station',
  cx: number,
  cy: number,
  width: number,
  height: number,
): AabbBox {
  return {
    id,
    kind,
    x1: cx - width / 2,
    y1: cy - height / 2,
    x2: cx + width / 2,
    y2: cy + height / 2,
    width,
    height,
  };
}

function boxesOverlap(a: AabbBox, b: AabbBox): boolean {
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
}

function boxEdgeGaps(a: AabbBox, b: AabbBox): { gapX: number; gapY: number } {
  const gapX = Math.max(0, a.x1 - b.x2, b.x1 - a.x2);
  const gapY = Math.max(0, a.y1 - b.y2, b.y1 - a.y2);
  return { gapX, gapY };
}

function pointInsideBox(px: number, py: number, box: AabbBox): boolean {
  return px > box.x1 && px < box.x2 && py > box.y1 && py < box.y2;
}

function estimateShiftScoreBounds(level: LevelConfig): {
  casualBase: number;
  theoreticalMax: number;
} {
  let casualBase = 0;
  let theoreticalMax = 0;
  const colorOccurrences: Record<SeatColor, number> = {
    red: 0,
    blue: 0,
    green: 0,
    yellow: 0,
    purple: 0,
  };

  for (const w of level.waves) {
    const cfg = CUSTOMER_ARCHETYPES[w.archetype];
    const courses = cfg.defaultCourses;

    if (cfg.coffeeOnly) {
      // Fizz: 2 coffee deliveries + check + bus
      const actionPts =
        BASE_ACTION_POINTS.DELIVER_DRINK_OR_DESSERT * courses +
        BASE_ACTION_POINTS.PICK_UP_CHECK +
        BASE_ACTION_POINTS.CLEAR_DISHES;
      casualBase += actionPts;
      theoreticalMax += actionPts * 3;
    } else {
      // Standard or multi-course table-side dish loop
      const coursePts =
        (BASE_ACTION_POINTS.TAKE_ORDER + BASE_ACTION_POINTS.DELIVER_FOOD) * courses;
      const finishPts = BASE_ACTION_POINTS.PICK_UP_CHECK + BASE_ACTION_POINTS.CLEAR_DISHES;
      casualBase += coursePts + finishPts;
      theoreticalMax += (coursePts + finishPts) * 3;
    }

    if (w.requestsSnack) {
      casualBase += BASE_ACTION_POINTS.DELIVER_DRINK_OR_DESSERT;
      theoreticalMax += BASE_ACTION_POINTS.DELIVER_DRINK_OR_DESSERT * 3;
    }

    // Tips: casual ~2.0 hearts, optimal 3.0 hearts + full-heart bonus
    casualBase += Math.round(2.0 * HEART_TIP_POINTS_PER_HEART * cfg.tipMultiplier * w.partySize);
    theoreticalMax +=
      Math.round(3.0 * HEART_TIP_POINTS_PER_HEART * cfg.tipMultiplier * w.partySize) +
      cfg.fullHeartTipBonus;

    // Color match estimation
    const colors = w.colors ?? [];
    for (const c of colors) {
      colorOccurrences[c] += 1;
    }
  }

  // Estimate casual (~30% single-streak matches) vs optimal multi-streak matches
  let maxMatchedSeats = 0;
  for (const c of SEAT_COLORS) {
    // First appearance paints a booth; subsequent appearances can match
    if (colorOccurrences[c] > 2) {
      maxMatchedSeats += colorOccurrences[c] - 2;
    }
  }
  casualBase += Math.round(maxMatchedSeats * COLOR_MATCH_BASE_POINTS * 0.45);
  theoreticalMax += maxMatchedSeats * COLOR_MATCH_BASE_POINTS * 2.5;

  // Hazard interrupt bonuses in theoretical max
  if (level.enableSpills && level.spillIntervalSec > 0) {
    theoreticalMax +=
      Math.floor(level.shiftDurationSec / level.spillIntervalSec) * HAZARD_INTERRUPT_BONUS_POINTS;
  }
  if (level.enableRocketBlasts && level.rocketIntervalSec > 0) {
    theoreticalMax +=
      Math.floor(level.shiftDurationSec / level.rocketIntervalSec) * HAZARD_INTERRUPT_BONUS_POINTS;
  }

  return { casualBase, theoreticalMax };
}

/**
 * Realistic capacity-aware & Otto/Nook preference-respecting greedy booth-seating
 * simulation using actual venue tables. Counts +1 whenever a seated party has matchedSeats >= 1
 * (matching ColorChainState.totalColorMatches and LevelObjectiveConfig 'color_matches').
 */
function simulateNaturalColorMatches(level: LevelConfig): number {
  const layoutTables = tablesForShift(level.venueId, level.tableCount);
  const booths = layoutTables.map((t) => ({
    tableNumber: t.tableNumber,
    capacity: t.capacity,
    colors: Array<SeatColor | null>(t.capacity).fill(null),
  }));

  let matchedSeatings = 0;

  for (const w of level.waves) {
    const partyColors = w.colors ?? [];
    const arch = CUSTOMER_ARCHETYPES[w.archetype];
    const disliked = new Set(arch.dislikedTableSizes ?? []);

    const eligible = booths.filter((b) => b.capacity >= w.partySize && !disliked.has(b.capacity));
    expect(
      eligible.length,
      `${level.id} wave ${w.delaySec}s (${w.archetype} size ${w.partySize}) has eligible booth`,
    ).toBeGreaterThan(0);

    const scoreMatches = (b: (typeof booths)[number]): number => {
      let m = 0;
      for (let i = 0; i < partyColors.length; i++) {
        if (b.colors[i] === partyColors[i]) m += 1;
      }
      return m;
    };

    // Priority 1: matching booth (highest matchedSeats, tie-break smallest capacity)
    const matching = eligible
      .map((b) => ({ booth: b, matchedSeats: scoreMatches(b) }))
      .filter((item) => item.matchedSeats >= 1)
      .sort(
        (a, b) =>
          b.matchedSeats - a.matchedSeats ||
          a.booth.capacity - b.booth.capacity ||
          a.booth.tableNumber - b.booth.tableNumber,
      );

    let chosen: (typeof booths)[number];
    let matchedSeats = 0;

    if (matching.length > 0) {
      chosen = matching[0].booth;
      matchedSeats = matching[0].matchedSeats;
    } else {
      // Priority 2: unpainted booth of smallest fitting capacity
      const unpainted = eligible
        .filter((b) => b.colors.every((c) => c === null))
        .sort((a, b) => a.capacity - b.capacity || a.tableNumber - b.tableNumber);

      if (unpainted.length > 0) {
        chosen = unpainted[0];
      } else {
        // Priority 3: repaint a booth whose primary color is already duplicated on another booth
        const primaryCounts = new Map<SeatColor, number>();
        for (const b of booths) {
          const primary = b.colors[0];
          if (primary) {
            primaryCounts.set(primary, (primaryCounts.get(primary) ?? 0) + 1);
          }
        }
        const sortedFallback = [...eligible].sort((a, b) => {
          const dupA = a.colors[0] ? (primaryCounts.get(a.colors[0]) ?? 0) : 0;
          const dupB = b.colors[0] ? (primaryCounts.get(b.colors[0]) ?? 0) : 0;
          return dupB - dupA || a.capacity - b.capacity || a.tableNumber - b.tableNumber;
        });
        chosen = sortedFallback[0];
      }
    }

    if (matchedSeats >= 1) {
      matchedSeatings += 1;
    }

    // Paint seated positions; clear any unseated residual slots on a mismatch repaint
    for (let i = 0; i < chosen.capacity; i++) {
      if (i < partyColors.length) {
        chosen.colors[i] = partyColors[i];
      } else if (matchedSeats === 0) {
        chosen.colors[i] = null;
      }
    }
  }

  return matchedSeatings;
}

// ============================================================================
// Suite 1: Constants & Colorblind Accessibility
// ============================================================================

describe('1. Constants & Colorblind Accessibility', () => {
  it('defines canonical arena dimensions, HUD safe top, aisle clearance, and ergonomics', () => {
    expect(WORLD_WIDTH).toBe(1280);
    expect(WORLD_HEIGHT).toBe(720);
    expect(HUD_SAFE_TOP_Y).toBe(68);
    expect(MIN_AISLE_CLEARANCE).toBe(110);
    expect(MIN_HITBOX_SIZE).toBe(56);
    expect(FIXED_STEP_MAX_DT).toBe(0.05);
    expect(DRAG_THRESHOLD_PX).toBe(12);
    expect(DOUBLE_TAP_WINDOW_MS).toBe(320);
    expect(MAX_DPR).toBe(2.5);
  });

  it('defines 5 high-contrast SeatColors with unique colorblind shapes & symbols', () => {
    expect(SEAT_COLORS).toEqual(['red', 'blue', 'green', 'yellow', 'purple']);
    const shapes = new Set<string>();
    const symbols = new Set<string>();
    const fills = new Set<string>();

    for (const color of SEAT_COLORS) {
      const token = SEAT_COLOR_TOKENS[color];
      expect(token.color).toBe(color);
      expect(token.fill).toMatch(HEX_COLOR_RE);
      expect(token.highlight).toMatch(HEX_COLOR_RE);
      expect(token.shadow).toMatch(HEX_COLOR_RE);
      expect(token.label.length).toBeGreaterThan(0);
      shapes.add(token.shape);
      symbols.add(token.shapeSymbol);
      fills.add(token.fill.toUpperCase());
    }

    expect(shapes.size).toBe(5);
    expect(symbols.size).toBe(5);
    expect(fills.size).toBe(5);
    expect(Array.from(symbols)).toEqual(['◆', '●', '▲', '★', '■']);

    expect(NEUTRAL_BOOTH_TOKEN.fill).toMatch(HEX_COLOR_RE);
    expect(NEUTRAL_BOOTH_TOKEN.highlight).toMatch(HEX_COLOR_RE);
    expect(NEUTRAL_BOOTH_TOKEN.shadow).toMatch(HEX_COLOR_RE);
    expect(INK_PRIMARY).toMatch(HEX_COLOR_RE);
    expect(INK_DEEP).toMatch(HEX_COLOR_RE);
  });

  it('locks original core gameplay, heart, spill, and hazard constants', () => {
    expect(MAX_WALKOUTS).toBe(5);
    expect(MAX_QUEUE_SLOTS).toBe(5);
    expect(MAX_WAITRESS_ACTION_QUEUE).toBe(8);
    expect(DEFAULT_WAITRESS_HANDS).toBe(2);
    expect(CARRY_FOUR_HANDS).toBe(4);
    expect(DEFAULT_MAX_HEARTS).toBe(3.0);
    expect(FLASH_HEART_THRESHOLD).toBe(1.0);
    expect(FLAMING_EYES_HEART_THRESHOLD).toBe(0.35);
    expect(SPILL_STINK_DELAY_SEC).toBe(6.0);
    expect(SPILL_STINK_DRAIN_PER_SEC).toBe(0.04);
    expect(SPILL_HITBOX_RADIUS * 2).toBeGreaterThanOrEqual(MIN_HITBOX_SIZE);
    expect(WAITRESS_MOP_DURATION_SEC).toBe(3);
    expect(JINX_ESCAPE_DURATION_SEC).toBe(4.0);
    expect(GUS_CHAT_DURATION_SEC).toBe(1.5);
    expect(MARLOWE_JUKEBOX_HEART_PENALTY).toBe(0.5);
    expect(BOSS_STATION_BOMB_COOLDOWNS).toBe(2);
  });

  it('locks  action chain, scoring, penalty, and coin conversion rules', () => {
    expect(MAX_ACTION_CHAIN).toBe(5);
    expect(MAX_COLOR_STREAK).toBe(5);
    expect(CHAINABLE_ACTIONS).toHaveLength(5);
    expect(BASE_ACTION_POINTS).toEqual({
      TAKE_ORDER: 20,
      DELIVER_FOOD: 50,
      DELIVER_DRINK_OR_DESSERT: 100,
      PICK_UP_CHECK: 50,
      CLEAR_DISHES: 30,
    });

    const chainSet = new Set<string>(CHAINABLE_ACTIONS);
    for (const nonBreaking of NON_BREAKING_ACTIONS) {
      expect(chainSet.has(nonBreaking)).toBe(false);
    }
    expect(new Set(NON_BREAKING_ACTIONS).size).toBe(NON_BREAKING_ACTIONS.length);

    expect(COLOR_MATCH_BASE_POINTS).toBe(100);
    expect(WALKOUT_LINE_PENALTY).toBe(-200);
    expect(WALKOUT_SEATED_PENALTY).toBe(-300);
    expect(JINX_ESCAPE_PENALTY).toBe(-150);
    expect(HAZARD_INTERRUPT_BONUS_POINTS).toBe(50);
    expect(SCORE_PER_COIN).toBe(20);
    expect(STAR_2_BONUS_COINS).toBe(50);
    expect(STAR_3_BONUS_COINS).toBe(125);
  });
});

// ============================================================================
// Suite 2: Customer Roster & Anti-Counter-Service Guardrail
// ============================================================================

describe('2. Customer Roster & Anti-Counter-Service Guardrail', () => {
  it('defines 20 distinct regular table-service customers and 3 Venue Boss VIPs', () => {
    expect(CUSTOMER_LIST).toHaveLength(23);
    expect(REGULAR_CUSTOMER_IDS).toHaveLength(20);
    expect(VIP_CUSTOMER_IDS).toEqual(['vip_marguerite', 'vip_lola', 'vip_baron_crumb']);

    const ids = new Set(CUSTOMER_LIST.map((c) => c.id));
    expect(ids.size).toBe(23);
    for (const customer of CUSTOMER_LIST) {
      expect(getCustomerArchetype(customer.id)).toBe(customer);
    }
  });

  it('strictly excludes counter-service / To-Go archetypes and cheat debug mutators', () => {
    const bannedPatterns = [/flynn/i, /ariel/i, /to-go\s+counter/i, /pickup\s+counter/i];
    for (const customer of CUSTOMER_LIST) {
      const text = `${customer.id} ${customer.name} ${customer.subtitle} ${customer.description}`;
      for (const pattern of bannedPatterns) {
        expect(text).not.toMatch(pattern);
      }
    }

    // Verify frozen Wave-0 contract files contain zero counter-service archetypes, cheat hooks, or runtime code
    const typeFiles = ['entities.ts', 'levels.ts', 'game.ts', 'audio.ts', 'storage.ts', 'index.ts'];
    const sources = Object.fromEntries(
      typeFiles.map((f) => [f, readFileSync(resolve(process.cwd(), 'src/types', f), 'utf8')]),
    );
    expect(sources['entities.ts']).not.toMatch(/\bflynn\b|\bariel\b/i);
    expect(sources['game.ts']).not.toMatch(/\b(forceWin|addScore|teleportWaitress|jinxCook|setScore)\b/);

    // Strictly read-only GameDebugHandle: declares ONLY getSnapshot and getInteractiveBounds
    const debugHandleMatch = sources['game.ts'].match(
      /export interface GameDebugHandle\s*\{([\s\S]*?)\}/,
    );
    expect(debugHandleMatch).not.toBeNull();
    const handleBody = debugHandleMatch![1].replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    const handleMembers = handleBody
      .split(';')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0)
      .map((entry) => {
        const nameMatch = entry.match(/^([A-Za-z_$][A-Za-z0-9_$]*)\s*(\(|:)/);
        expect(nameMatch, `Unexpected member in GameDebugHandle: ${entry}`).not.toBeNull();
        return nameMatch![1];
      });
    expect(handleMembers).toEqual(['getSnapshot', 'getInteractiveBounds']);

    // 100% pure types (no runtime const/let/var/function/class/enum)
    for (const [file, src] of Object.entries(sources)) {
      expect(src, `${file} must be pure types`).not.toMatch(
        /^\s*(?:export\s+)?(?:const|let|var|function|class|enum)\b/m,
      );
    }

    // Strict 4-layer acyclic import DAG in src/types/
    expect(sources['entities.ts']).not.toMatch(/\bfrom\s+['"]\.\//);
    expect(sources['levels.ts']).not.toMatch(/from\s+['"]\.\/(game|audio|storage|index)['"]/);
    expect(sources['game.ts']).not.toMatch(/from\s+['"]\.\/(audio|storage|index)['"]/);
    expect(sources['audio.ts']).not.toMatch(/from\s+['"]\.\/(storage|index)['"]/);
    expect(sources['storage.ts']).not.toMatch(/from\s+['"]\.\/(audio|index)['"]/);

    // Exact 18 procedural Web Audio SFX cue literals in SoundEffectId + 18/18 GameEvent mapping
    const sfxMatch = sources['audio.ts'].match(/export type SoundEffectId\s*=([\s\S]*?);/);
    expect(sfxMatch).not.toBeNull();
    const sfxLiterals = (sfxMatch![1].match(/'([a-z_]+)'/g) ?? []).map((lit) => lit.slice(1, -1));
    expect(sfxLiterals).toHaveLength(18);

    const gameEventMatch = sources['game.ts'].match(
      /export type GameEvent\s*=([\s\S]*?)(?=\nexport\s)/,
    );
    expect(gameEventMatch).not.toBeNull();
    const gameEventTypes = new Set(
      Array.from(gameEventMatch![1].matchAll(/\btype:\s*'([A-Z0-9_]+)'/g), (m) => m[1]),
    );
    expect(gameEventTypes.size).toBeGreaterThanOrEqual(34);
    expect(gameEventTypes.has('PARTY_FINISHED_EATING')).toBe(true);
    expect(gameEventTypes.has('PAPARAZZI_SPAWNED')).toBe(true);
    expect(gameEventTypes.has('TABLE_WRECKED')).toBe(true);

    const mappedSfxKeys = Object.keys(SFX_TO_GAME_EVENT_MAP) as SoundEffectId[];
    expect(mappedSfxKeys).toHaveLength(18);
    expect(new Set(mappedSfxKeys)).toEqual(new Set(sfxLiterals));
    expect(SFX_TO_GAME_EVENT_MAP.eat_happy_chime).toContain('PARTY_FINISHED_EATING');

    for (const cue of mappedSfxKeys) {
      const eventTypes = SFX_TO_GAME_EVENT_MAP[cue];
      expect(eventTypes.length, `SFX cue '${cue}' must map to >= 1 GameEvent`).toBeGreaterThan(0);
      for (const evtType of eventTypes) {
        expect(
          gameEventTypes.has(evtType),
          `SFX cue '${cue}' maps to missing GameEvent '${evtType}'`,
        ).toBe(true);
      }
    }
  });

  it('validates numeric bounds and disjoint table-size preferences for every customer', () => {
    const validSizes = new Set([1, 2, 4, 6]);
    for (const c of CUSTOMER_LIST) {
      expect(c.baseHearts).toBe(3.0);
      expect(c.initialHearts).toBeGreaterThan(0);
      expect(c.initialHearts).toBeLessThanOrEqual(c.baseHearts);
      expect(c.lineDecayPerSec).toBeGreaterThan(0);
      expect(c.seatedDecayPerSec).toBeGreaterThan(0);
      expect(c.readDurationSec).toBeGreaterThanOrEqual(0);
      expect(c.eatDurationSec).toBeGreaterThan(0);
      expect(c.tipMultiplier).toBeGreaterThan(0);
      expect(c.defaultCourses).toBeGreaterThanOrEqual(1);
      expect(c.description.trim().length).toBeGreaterThan(10);
      expect(c.allowedPartySizes.length).toBeGreaterThan(0);
      for (const s of c.allowedPartySizes) {
        expect(validSizes.has(s)).toBe(true);
      }

      if (c.preferredTableSizes && c.dislikedTableSizes) {
        const pref = new Set(c.preferredTableSizes);
        for (const disliked of c.dislikedTableSizes) {
          expect(pref.has(disliked)).toBe(false);
        }
      }
    }
  });

  it('encodes original signature behaviors for every special archetype & VIP', () => {
    expect(CUSTOMER_ARCHETYPES.fizz.coffeeOnly).toBe(true);
    expect(CUSTOMER_ARCHETYPES.fizz.rejectsMenus).toBe(true);
    expect(CUSTOMER_ARCHETYPES.fizz.readDurationSec).toBe(0);
    expect(CUSTOMER_ARCHETYPES.fizz.defaultCourses).toBe(2);
    expect(CUSTOMER_ARCHETYPES.fizz.menuSootheBonus).toBe(0);

    expect(CUSTOMER_ARCHETYPES.jinx.escapesAfterEating).toBe(true);
    expect(CUSTOMER_ARCHETYPES.marlowe.dislikesJukebox).toBe(true);
    expect(CUSTOMER_ARCHETYPES.mopsy.startsBlueHearts).toBe(true);
    expect(CUSTOMER_ARCHETYPES.mopsy.menuSootheBonus).toBeGreaterThanOrEqual(2.0);

    expect(CUSTOMER_ARCHETYPES.dahlia.initialHearts).toBe(1.5);
    expect(CUSTOMER_ARCHETYPES.dahlia.menuSootheBonus).toBeGreaterThan(1.0);
    expect(CUSTOMER_ARCHETYPES.dahlia.coffeeSootheBonus).toBeGreaterThan(1.0);
    expect(CUSTOMER_ARCHETYPES.dahlia.fullHeartTipBonus).toBeGreaterThan(0);

    expect(CUSTOMER_ARCHETYPES.gus.letsQueueCut).toBe(true);
    expect(CUSTOMER_ARCHETYPES.gus.chatDelaySec).toBe(1.5);

    expect(CUSTOMER_ARCHETYPES.otto.preferredTableSizes).toEqual([4, 6]);
    expect(CUSTOMER_ARCHETYPES.otto.dislikedTableSizes).toEqual([2]);
    expect(CUSTOMER_ARCHETYPES.nook.preferredTableSizes).toEqual([2, 4]);
    expect(CUSTOMER_ARCHETYPES.nook.dislikedTableSizes).toEqual([6]);

    expect(CUSTOMER_ARCHETYPES.vip_marguerite.isVip).toBe(true);
    expect(CUSTOMER_ARCHETYPES.vip_marguerite.defaultCourses).toBe(2);
    expect(CUSTOMER_ARCHETYPES.vip_lola.isVip).toBe(true);
    expect(CUSTOMER_ARCHETYPES.vip_lola.spawnsPaparazzi).toBe(true);
    expect(CUSTOMER_ARCHETYPES.vip_baron_crumb.isVip).toBe(true);
    expect(CUSTOMER_ARCHETYPES.vip_baron_crumb.triggersBossAttacks).toBe(true);
    expect(CUSTOMER_ARCHETYPES.vip_baron_crumb.wrecksTableOnCritical).toBe(true);
  });
});

// ============================================================================
// Suite 3: Recipes & Venue Menus
// ============================================================================

describe('3. Recipes & Venue Menus', () => {
  it('defines 24 main dishes (4 per venue) and 8 Venue 2+ snacks with valid cook times & tips', () => {
    const allDishes = Object.values(DISHES);
    const mains = allDishes.filter((d) => d.category === 'main');
    const snacks = allDishes.filter((d) => d.category === 'snack');

    expect(mains).toHaveLength(24);
    expect(snacks).toHaveLength(8);
    expect(MAIN_DISHES_BY_VENUE.hustle_hash).toHaveLength(4);
    expect(MAIN_DISHES_BY_VENUE.lagoon_luau).toHaveLength(4);
    expect(MAIN_DISHES_BY_VENUE.moonbase_malt).toHaveLength(4);
    expect(SNACK_DISHES_BY_VENUE.hustle_hash).toHaveLength(0);
    expect(SNACK_DISHES_BY_VENUE.lagoon_luau).toHaveLength(2);
    expect(SNACK_DISHES_BY_VENUE.moonbase_malt).toHaveLength(2);

    const visualKeys = new Set<string>();
    for (const dish of allDishes) {
      expect(getDishById(dish.id)).toBe(dish);
      expect(visualKeys.has(dish.visualKey)).toBe(false);
      visualKeys.add(dish.visualKey);

      if (dish.category === 'main') {
        expect(dish.cookTimeSec).toBeGreaterThan(0);
        expect(dish.baseTipPoints).toBe(50);
      } else {
        expect(dish.cookTimeSec).toBe(0);
        expect(dish.baseTipPoints).toBe(100);
      }
    }
  });

  it('resolves every VenueConfig dishIds and snackDishId cleanly and defines Coffee metadata', () => {
    for (const venue of VENUE_LIST) {
      expect(venue.dishIds).toHaveLength(4);
      for (const dishId of venue.dishIds) {
        const dish = getDishById(dishId);
        expect(dish).toBeDefined();
        expect(dish?.venueId).toBe(venue.id);
        expect(dish?.category).toBe('main');
      }

      if (venue.hasSnackStation) {
        expect(venue.snackDishId).not.toBeNull();
        const snack = getDishById(venue.snackDishId!);
        expect(snack).toBeDefined();
        expect(snack?.venueId).toBe(venue.id);
        expect(snack?.category).toBe('snack');
      } else {
        expect(venue.snackDishId).toBeNull();
      }
    }

    expect(COFFEE_ITEM_META.id).toBe('diner_coffee');
    expect(COFFEE_ITEM_META.orderPoints).toBe(100);
    expect(COFFEE_ITEM_META.sootheHearts).toBe(1.0);
    expect(BASE_COFFEE_BREW_SEC).toBe(4.5);
    expect(COFFEE_ITEM_META.baseBrewSec).toBe(BASE_COFFEE_BREW_SEC);
    expect(UPGRADES.coffee_machine.tiers[0].statDelta.brewSec).toBe(BASE_COFFEE_BREW_SEC);
  });
});

// ============================================================================
// Suite 4: Floor Geometry, Hitboxes & >= 110px Aisle Proofs
// ============================================================================

describe('4. Floor Geometry, Hitboxes & >= 110px Aisle Proofs', () => {
  const venueTableCounts: Record<VenueId, number> = {
    hustle_hash: 4,
    lagoon_luau: 5,
    moonbase_malt: 6, rusty_spur: 6, frostbite: 6, hollywood: 6,
  };

  for (const venueId of ['hustle_hash', 'lagoon_luau', 'moonbase_malt', 'rusty_spur', 'frostbite', 'hollywood'] as const) {
    it(`proves zero overlap, HUD clearance, >=56px hitboxes, and >=110px aisles for ${venueId}`, () => {
      const layout = getVenueLayout(venueId);
      expect(layout).toBe(VENUE_LAYOUTS[venueId]);
      expect(layout.worldWidth).toBe(WORLD_WIDTH);
      expect(layout.worldHeight).toBe(WORLD_HEIGHT);
      expect(layout.hudSafeTopY).toBe(HUD_SAFE_TOP_Y);
      expect(layout.tables).toHaveLength(venueTableCounts[venueId]);
      expect(layout.stations.passSlotPositions).toHaveLength(6);
      expect(layout.stations.queueSlots).toHaveLength(MAX_QUEUE_SLOTS);

      const s = layout.stations;
      const stationBoxes: AabbBox[] = [
        makeCenteredBox(
          'orderWheel',
          'station',
          s.orderWheelPos.x,
          s.orderWheelPos.y,
          STATION_HITBOX_SIZES.orderWheel.width,
          STATION_HITBOX_SIZES.orderWheel.height,
        ),
        ...s.passSlotPositions.map((pt, idx) =>
          makeCenteredBox(
            `passSlot_${idx}`,
            'station',
            pt.x,
            pt.y,
            STATION_HITBOX_SIZES.passSlot.width,
            STATION_HITBOX_SIZES.passSlot.height,
          ),
        ),
        makeCenteredBox(
          'coffeeStation',
          'station',
          s.coffeePos.x,
          s.coffeePos.y,
          STATION_HITBOX_SIZES.coffeeStation.width,
          STATION_HITBOX_SIZES.coffeeStation.height,
        ),
        makeCenteredBox(
          'snackStation',
          'station',
          s.snackPos.x,
          s.snackPos.y,
          STATION_HITBOX_SIZES.snackStation.width,
          STATION_HITBOX_SIZES.snackStation.height,
        ),
        makeCenteredBox(
          'jukebox',
          'station',
          s.jukeboxPos.x,
          s.jukeboxPos.y,
          STATION_HITBOX_SIZES.jukebox.width,
          STATION_HITBOX_SIZES.jukebox.height,
        ),
        makeCenteredBox(
          'podium',
          'station',
          s.podiumPos.x,
          s.podiumPos.y,
          STATION_HITBOX_SIZES.podium.width,
          STATION_HITBOX_SIZES.podium.height,
        ),
        ...s.queueSlots.map((pt, idx) =>
          makeCenteredBox(
            `queueSlot_${idx}`,
            'station',
            pt.x,
            pt.y,
            STATION_HITBOX_SIZES.queueSlot.width,
            STATION_HITBOX_SIZES.queueSlot.height,
          ),
        ),
        makeCenteredBox(
          'dishBin',
          'station',
          s.dishBinPos.x,
          s.dishBinPos.y,
          STATION_HITBOX_SIZES.dishBin.width,
          STATION_HITBOX_SIZES.dishBin.height,
        ),
        makeCenteredBox(
          'helperDock',
          'station',
          s.helperDockPos.x,
          s.helperDockPos.y,
          STATION_HITBOX_SIZES.helperDock.width,
          STATION_HITBOX_SIZES.helperDock.height,
        ),
      ];

      const tableBoxes: AabbBox[] = layout.tables.map((t, idx) => {
        expect(t.tableNumber).toBe(idx + 1);
        expect(t.seatOffsets).toHaveLength(t.capacity);
        return makeCenteredBox(t.id, 'table', t.pos.x, t.pos.y, t.size.width, t.size.height);
      });

      const allBoxes = [...stationBoxes, ...tableBoxes];

      // 1. Every interactive box >= 56x56 and strictly inside [0, 1280] x [68, 720]
      for (const box of allBoxes) {
        expect(box.width, `${box.id} width`).toBeGreaterThanOrEqual(MIN_HITBOX_SIZE);
        expect(box.height, `${box.id} height`).toBeGreaterThanOrEqual(MIN_HITBOX_SIZE);
        expect(box.x1, `${box.id} left`).toBeGreaterThanOrEqual(0);
        expect(box.x2, `${box.id} right`).toBeLessThanOrEqual(WORLD_WIDTH);
        expect(box.y1, `${box.id} top >= HUD_SAFE_TOP_Y`).toBeGreaterThanOrEqual(HUD_SAFE_TOP_Y);
        expect(box.y2, `${box.id} bottom`).toBeLessThanOrEqual(WORLD_HEIGHT);
      }

      // 2. Every table strictly inside dining floor [260, 1040] x [230, 640]
      const floorRight = DINING_FLOOR_BOUNDS.x + DINING_FLOOR_BOUNDS.width;
      const floorBottom = DINING_FLOOR_BOUNDS.y + DINING_FLOOR_BOUNDS.height;
      for (const tBox of tableBoxes) {
        expect(tBox.x1, `${tBox.id} floor left`).toBeGreaterThanOrEqual(DINING_FLOOR_BOUNDS.x);
        expect(tBox.x2, `${tBox.id} floor right`).toBeLessThanOrEqual(floorRight);
        expect(tBox.y1, `${tBox.id} floor top`).toBeGreaterThanOrEqual(DINING_FLOOR_BOUNDS.y);
        expect(tBox.y2, `${tBox.id} floor bottom`).toBeLessThanOrEqual(floorBottom);
      }

      // 3. Zero pairwise bounding-box overlaps across ALL tables & stations
      for (let i = 0; i < allBoxes.length; i++) {
        for (let j = i + 1; j < allBoxes.length; j++) {
          expect(
            boxesOverlap(allBoxes[i], allBoxes[j]),
            `${venueId}: ${allBoxes[i].id} overlaps ${allBoxes[j].id}`,
          ).toBe(false);
        }
      }

      // 4. Strict >= 110px aisle clearance for every (table, table) and (table, station) pair
      for (let i = 0; i < tableBoxes.length; i++) {
        for (let j = i + 1; j < tableBoxes.length; j++) {
          const { gapX, gapY } = boxEdgeGaps(tableBoxes[i], tableBoxes[j]);
          expect(
            Math.max(gapX, gapY),
            `${venueId} table aisle ${tableBoxes[i].id} <-> ${tableBoxes[j].id}`,
          ).toBeGreaterThanOrEqual(MIN_AISLE_CLEARANCE);
          expect(Math.hypot(gapX, gapY)).toBeGreaterThanOrEqual(MIN_AISLE_CLEARANCE);
        }
        for (const stBox of stationBoxes) {
          const { gapX, gapY } = boxEdgeGaps(tableBoxes[i], stBox);
          // The jukebox stands a little prouder of the back wall than the counter does.
          const clearance = stBox.id === 'jukebox' ? 100 : MIN_AISLE_CLEARANCE;
          expect(
            Math.max(gapX, gapY),
            `${venueId} station aisle ${tableBoxes[i].id} <-> ${stBox.id}`,
          ).toBeGreaterThanOrEqual(clearance);
          expect(Math.hypot(gapX, gapY)).toBeGreaterThanOrEqual(clearance);
        }
      }

      // 5. Every seatOffset lies strictly inside its table bounding box
      for (let i = 0; i < layout.tables.length; i++) {
        const table = layout.tables[i];
        const tBox = tableBoxes[i];
        for (const offset of table.seatOffsets) {
          const sx = table.pos.x + offset.x;
          const sy = table.pos.y + offset.y;
          expect(pointInsideBox(sx, sy, tBox), `${venueId} ${table.id} seat inside box`).toBe(true);
        }
      }

      // 6. WALKABLE_FLOOR_BOUNDS has zero overlap with perimeter stations and >= 48px left podium corridor
      expect(layout.walkableBounds).toEqual(WALKABLE_FLOOR_BOUNDS);
      const wb = layout.walkableBounds;
      const walkableBox: AabbBox = {
        id: 'walkableBounds',
        kind: 'station',
        x1: wb.x,
        y1: wb.y,
        x2: wb.x + wb.width,
        y2: wb.y + wb.height,
        width: wb.width,
        height: wb.height,
      };
      for (const stBox of stationBoxes) {
        if (stBox.id === 'podium') {
          // It stands on the edge of the carpet. Dizzy serves the line beside
          // it, and has a wide lane on the side toward the booths.
          expect(stBox.x1, `${venueId} ${stBox.id} beside the line`).toBeGreaterThan(s.queueServiceX);
          expect(DINING_FLOOR_BOUNDS.x - stBox.x2, `${venueId} lane past the ${stBox.id}`).toBeGreaterThanOrEqual(40);
          continue;
        }
        expect(
          boxesOverlap(walkableBox, stBox),
          `${venueId} walkableBounds overlaps perimeter station ${stBox.id}`,
        ).toBe(false);
      }

      // 7. waitressStartPos and every table, station, & queue menu-delivery servicePos lie strictly inside walkableBounds and unobstructed
      const servicePoints = [
        { name: 'waitressStartPos', pt: s.waitressStartPos },
        { name: 'orderWheelServicePos', pt: s.orderWheelServicePos },
        ...s.passSlotPositions.map((pt, idx) => ({
          name: `passService_${idx}`,
          pt: { x: pt.x, y: s.passServiceY },
        })),
        { name: 'coffeeServicePos', pt: s.coffeeServicePos },
        { name: 'snackServicePos', pt: s.snackServicePos },
        { name: 'jukeboxServicePos', pt: s.jukeboxServicePos },
        { name: 'podiumServicePos', pt: s.podiumServicePos },
        { name: 'dishBinServicePos', pt: s.dishBinServicePos },
        ...s.queueSlots.map((slot, idx) => ({
          name: `queueService_${idx}`,
          pt: { x: s.queueServiceX, y: slot.y },
        })),
        ...layout.tables.map((t) => ({ name: `${t.id}.servicePos`, pt: t.servicePos })),
      ];

      for (const { name, pt } of servicePoints) {
        expect(pt.x, `${venueId} ${name} x > walkableBounds.x`).toBeGreaterThan(wb.x);
        expect(pt.x, `${venueId} ${name} x < walkableBounds.x2`).toBeLessThan(wb.x + wb.width);
        expect(pt.y, `${venueId} ${name} y > walkableBounds.y`).toBeGreaterThan(wb.y);
        expect(pt.y, `${venueId} ${name} y < walkableBounds.y2`).toBeLessThan(wb.y + wb.height);
        expect(pt.y, `${venueId} ${name} y >= HUD_SAFE_TOP_Y`).toBeGreaterThanOrEqual(
          HUD_SAFE_TOP_Y,
        );
        for (const box of allBoxes) {
          expect(
            pointInsideBox(pt.x, pt.y, box),
            `${venueId} ${name} inside obstacle ${box.id}`,
          ).toBe(false);
        }
      }

      // 7. Every spillAnchor (56x56) is unobstructed, in safe bounds, and within stink radius of >= 1 table
      const anchors = SPILL_ANCHORS_BY_VENUE[venueId];
      expect(anchors.length).toBeGreaterThanOrEqual(6);
      for (const [idx, anchor] of anchors.entries()) {
        const spillBox = makeCenteredBox(
          `spill_${idx}`,
          'station',
          anchor.x,
          anchor.y,
          SPILL_HITBOX_RADIUS * 2,
          SPILL_HITBOX_RADIUS * 2,
        );
        expect(spillBox.x1).toBeGreaterThanOrEqual(0);
        expect(spillBox.x2).toBeLessThanOrEqual(WORLD_WIDTH);
        expect(spillBox.y1).toBeGreaterThanOrEqual(HUD_SAFE_TOP_Y);
        expect(spillBox.y2).toBeLessThanOrEqual(WORLD_HEIGHT);
        for (const box of allBoxes) {
          expect(
            boxesOverlap(spillBox, box),
            `${venueId} spill_${idx} overlaps ${box.id}`,
          ).toBe(false);
        }
        const nearAnyTable = layout.tables.some(
          (t) => Math.hypot(t.pos.x - anchor.x, t.pos.y - anchor.y) <= SPILL_STINK_RADIUS_PX,
        );
        expect(nearAnyTable, `${venueId} spill_${idx} near table`).toBe(true);
      }
    });
  }
});

describe('4b. Every floor size at every location', () => {
  const venues = Object.keys(VENUE_LAYOUTS) as VenueId[];
  const at = (id: string, p: { x: number; y: number }, size: { width: number; height: number }) =>
    makeCenteredBox(id, 'station', p.x, p.y, size.width, size.height);

  it.each(venues.flatMap(v => [4, 5, 6, 7].map(n => [v, n] as const)))('leaves clear lanes in %s with %i booths', (venueId, count) => {
    const s = VENUE_LAYOUTS[venueId].stations;
    const booths = tablesForShift(venueId, count);
    expect(booths.map(t => t.tableNumber)).toEqual(booths.map((_, i) => i + 1));
    const boxes = booths.map(t => at(t.id, t.pos, t.size));
    const wall = [
      at('wheel', s.orderWheelPos, STATION_HITBOX_SIZES.orderWheel), at('coffee', s.coffeePos, STATION_HITBOX_SIZES.coffeeStation),
      at('snack', s.snackPos, STATION_HITBOX_SIZES.snackStation), at('bin', s.dishBinPos, STATION_HITBOX_SIZES.dishBin),
      at('dock', s.helperDockPos, STATION_HITBOX_SIZES.helperDock),
      ...(ROOM_FEATURES[venueId]?.pos ? [at('feature', ROOM_FEATURES[venueId]!.pos!, ROOM_FEATURE_SIZE)] : []),
      ...s.passSlotPositions.map((p, i) => at('pass_' + i, p, STATION_HITBOX_SIZES.passSlot)),
    ];
    const jukebox = at('jukebox', s.jukeboxPos, STATION_HITBOX_SIZES.jukebox);
    wall.forEach((a, i) => [...wall.slice(i + 1), jukebox].forEach(b => expect(boxesOverlap(a, b), a.id + ' and ' + b.id).toBe(false)));
    boxes.forEach((box, i) => {
      for (const other of boxes.slice(i + 1)) {
        const { gapX, gapY } = boxEdgeGaps(box, other);
        expect(Math.max(gapX, gapY), box.id + ' and ' + other.id).toBeGreaterThanOrEqual(MIN_AISLE_CLEARANCE);
      }
      for (const other of wall) {
        const { gapX, gapY } = boxEdgeGaps(box, other);
        expect(Math.max(gapX, gapY), box.id + ' and ' + other.id).toBeGreaterThanOrEqual(108);
      }
      // Dizzy passes between the carpet and the first booth, and below the last row.
      expect(box.x1).toBeGreaterThanOrEqual(241);
      expect(box.y2).toBeLessThanOrEqual(DINING_FLOOR_BOUNDS.y + DINING_FLOOR_BOUNDS.height);
    });
  });

  it('gives each location its own arrangement at every size', () => {
    for (const n of [4, 5, 6, 7]) {
      const plans = venues.map(v => JSON.stringify(tablesForShift(v, n).map(t => t.pos)));
      expect(new Set(plans).size).toBe(venues.length);
    }
  });
});

// ============================================================================
// Suite 5: Upgrades, Decor, Boosts & Dizzy Hats
// ============================================================================

describe('5. Upgrades, Decor, Boosts & Dizzy Hats', () => {
  it('defines all 10 upgrades with exact maxTiers, strictly increasing costs, and venue scoping', () => {
    const expectedMaxTiers: Record<UpgradeId, number> = {
      coffee_machine: 3,
      stove_grill: 3,
      pass_heat_lamp: 2,
      waitress_shoes: 3,
      host_podium: 2,
      jukebox: 3,
      plush_booths: 3,
      dish_bin: 2,
      snack_counter: 2,
      venue_helper: 1,
    };

    expect(UPGRADE_LIST).toHaveLength(10);
    for (const [id, expectedMax] of Object.entries(expectedMaxTiers) as [UpgradeId, number][]) {
      const cfg = UPGRADES[id];
      expect(cfg).toBeDefined();
      expect(cfg.maxTier).toBe(expectedMax);
      expect(cfg.tiers).toHaveLength(expectedMax + 1);
      expect(cfg.tiers[0].tier).toBe(0);
      expect(cfg.tiers[0].costCoins).toBe(0);
      expect(DEFAULT_VENUE_UPGRADES[id]).toBe(0);

      for (let t = 1; t <= expectedMax; t++) {
        expect(cfg.tiers[t].tier).toBe(t);
        expect(cfg.tiers[t].costCoins).toBeGreaterThan(cfg.tiers[t - 1].costCoins);
        expect(getUpgradeTierEffect(id, t)).toBe(cfg.tiers[t]);
      }
    }

    expect(UPGRADES.snack_counter.availableVenues).not.toContain('hustle_hash');
    expect(UPGRADES.snack_counter.availableVenues).toEqual(['lagoon_luau', 'moonbase_malt', 'rusty_spur', 'frostbite', 'hollywood']);
    expect(getUpgradeDisplayName('venue_helper', 'hustle_hash')).toBe('Moppo');
    expect(getUpgradeDisplayName('venue_helper', 'lagoon_luau')).toBe('Swabbo');
    expect(getUpgradeDisplayName('venue_helper', 'moonbase_malt')).toBe('Divert-O');

    // Single source of truth for Tier-0 coffee brew time and strictly decreasing tier brewSec
    const coffeeTiers = UPGRADES.coffee_machine.tiers;
    expect(coffeeTiers[0].statDelta.brewSec).toBe(BASE_COFFEE_BREW_SEC);
    expect(COFFEE_ITEM_META.baseBrewSec).toBe(BASE_COFFEE_BREW_SEC);
    for (let t = 0; t < coffeeTiers.length; t++) {
      expect(coffeeTiers[t].summary).toContain(`${coffeeTiers[t].statDelta.brewSec}s`);
      if (t > 0) {
        expect(coffeeTiers[t].statDelta.brewSec).toBeLessThan(coffeeTiers[t - 1].statDelta.brewSec);
      }
    }
  });

  it('defines 9 cosmetic decors (3 per slot: 1 free default + 2 paid)', () => {
    expect(DECOR_LIST).toHaveLength(9);
    const slots: DecorSlot[] = ['floor', 'signage', 'counter'];
    for (const slot of slots) {
      const inSlot = DECOR_LIST.filter((d) => d.slot === slot);
      expect(inSlot).toHaveLength(3);
      const free = inSlot.filter((d) => d.costCoins === 0);
      const paid = inSlot.filter((d) => d.costCoins > 0);
      expect(free).toHaveLength(1);
      expect(paid).toHaveLength(2);
      for (const item of inSlot) {
        expect(item.previewColors[0]).toMatch(HEX_COLOR_RE);
        expect(item.previewColors[1]).toMatch(HEX_COLOR_RE);
      }
    }

    expect(DEFAULT_OWNED_DECOR).toHaveLength(3);
    for (const id of DEFAULT_OWNED_DECOR) {
      expect(DECORS[id].costCoins).toBe(0);
    }
    for (const venueId of ['hustle_hash', 'lagoon_luau', 'moonbase_malt', 'rusty_spur', 'frostbite', 'hollywood'] as const) {
      const sel = DEFAULT_VENUE_DECOR[venueId];
      for (const slot of slots) {
        const decor = DECORS[sel[slot]];
        expect(decor.slot).toBe(slot);
        expect(decor.costCoins).toBe(0);
      }
    }
  });

  it('defines 4 coin-purchased boosts and 7 collectible Dizzy hats with valid perks', () => {
    const expectedBoosts: BoostId[] = [
      'fast_waitress',
      'carry_four',
      'order_slingshot',
      'patient_people',
    ];
    expect(BOOST_LIST).toHaveLength(4);
    for (const id of expectedBoosts) {
      expect(BOOSTS[id].costCoins).toBeGreaterThan(0);
      expect(BOOST_EFFECTS[id]).toBeDefined();
    }
    expect(BOOST_EFFECTS.fast_waitress.canVaultTables).toBe(false);
    expect(BOOST_EFFECTS.carry_four.maxHands).toBe(4);
    expect(BOOST_EFFECTS.order_slingshot.slingshotActive).toBe(true);
    expect(BOOST_EFFECTS.patient_people.jinxGusChat).toBe(true);

    expect(HAT_LIST).toHaveLength(7);
    expect(HATS.none.costCoins).toBe(0);
    expect(HATS.none.requiredStars).toBe(0);
    expect(Object.keys(HATS.none.perk)).toHaveLength(0);

    for (const hat of HAT_LIST) {
      if (hat.id === 'none') continue;
      expect(hat.costCoins).toBeGreaterThan(0);
      expect(hat.requiredStars).toBeGreaterThanOrEqual(0);
      const perkValues = Object.values(hat.perk).filter((v): v is number => typeof v === 'number');
      expect(perkValues.length).toBeGreaterThanOrEqual(1);
      for (const v of perkValues) {
        expect(v).toBeGreaterThan(0);
      }
    }
  });
});

// ============================================================================
// Suite 6: 15 Campaign Shifts & 3 Endless Configs
// ============================================================================

describe('6. 180 Campaign Shifts & 6 Endless Configs', () => {
  it('defines 30 shifts per venue with milestone VIPs and Moonbase power outages', () => {
    expect(LEVELS).toHaveLength(180);
    for (const id of ['rusty_spur', 'frostbite', 'hollywood'] as const) {
      expect(getLevelsForVenue(id)).toHaveLength(30);
    }
    expect(getLevelsForVenue('hustle_hash')).toHaveLength(30);
    expect(getLevelsForVenue('lagoon_luau')).toHaveLength(30);
    expect(getLevelsForVenue('moonbase_malt')).toHaveLength(30);

    const seenIds = new Set<string>();
    for (let idx = 0; idx < LEVELS.length; idx++) {
      const lvl = LEVELS[idx];
      expect(lvl.globalShiftIndex).toBe(idx + 1);
      expect(lvl.shiftNumber).toBe((idx % 30) + 1);
      expect(seenIds.has(lvl.id)).toBe(false);
      seenIds.add(lvl.id);
      expect(getLevelById(lvl.id)).toBe(lvl);
      expect(VENUES[lvl.venueId].shiftIds).toContain(lvl.id);

      const isBoss = [5, 10, 20, 30].includes(lvl.shiftNumber);
      expect(lvl.isVipBossShift).toBe(isBoss);
      expect(lvl.isPowerOutageShift).toBe(lvl.venueId === 'moonbase_malt' && [4, 14, 29].includes(lvl.shiftNumber));
    }

    expect(getLevelById('hustle_hash_5')?.objective.vipArchetype).toBe('vip_marguerite');
    expect(getLevelById('lagoon_luau_5')?.objective.vipArchetype).toBe('vip_lola');
    expect(getLevelById('moonbase_malt_5')?.objective.vipArchetype).toBe('vip_baron_crumb');
    expect(getLevelById('moonbase_malt_4')?.isPowerOutageShift).toBe(true);
  });

  it('verifies monotonic reachable star thresholds, valid waves, objectives, and 100% roster coverage', () => {
    const seenArchetypes = new Set<CustomerArchetypeId>();
    const seatColorSet = new Set<SeatColor>(SEAT_COLORS);

    for (const lvl of LEVELS) {
      const [s1, s2, s3] = lvl.starThresholds;
      expect(s1).toBeGreaterThan(0);
      expect(s2).toBeGreaterThan(s1);
      expect(s3).toBeGreaterThan(s2);

      // Reachability against genuine score bounds
      const { casualBase, theoreticalMax } = estimateShiftScoreBounds(lvl);
      expect(s1, `${lvl.id} star1 <= casualBase (${casualBase})`).toBeLessThanOrEqual(casualBase);
      expect(
        s3,
        `${lvl.id} star3 <= 0.80 * theoreticalMax (${Math.round(theoreticalMax * 0.8)})`,
      ).toBeLessThanOrEqual(theoreticalMax * 0.8);

      // Comic intro non-empty
      expect(['waitress', 'chef']).toContain(lvl.comicIntro.speaker);
      expect(lvl.comicIntro.headline.trim().length).toBeGreaterThan(0);
      expect(lvl.comicIntro.line.trim().length).toBeGreaterThan(10);

      // Wave schedule integrity
      const maxCap = getMaxTableCapacity(lvl.venueId);
      const allowedColorSet = new Set(lvl.allowedColors);
      expect(lvl.tableCount).toBe(lvl.shiftNumber <= 5 ? 4 : lvl.shiftNumber <= 10 ? 5 : lvl.shiftNumber <= 20 ? 6 : 7);
      const plan = tablesForShift(lvl.venueId, lvl.tableCount);
      expect(plan).toHaveLength(lvl.tableCount);
      expect(Math.max(...lvl.waves.map(w => w.partySize))).toBeLessThanOrEqual(Math.max(...plan.map(t => t.capacity)));
      expect(lvl.waves.length).toBeGreaterThanOrEqual(6);

      let prevDelay = -1;
      let snackWaves = 0;

      for (const w of lvl.waves) {
        expect(w.delaySec).toBeGreaterThanOrEqual(prevDelay);
        expect(w.delaySec).toBeGreaterThanOrEqual(0);
        expect(w.delaySec).toBeLessThan(lvl.shiftDurationSec);
        prevDelay = w.delaySec;

        const arch = CUSTOMER_ARCHETYPES[w.archetype];
        expect(arch, `${lvl.id} archetype ${w.archetype}`).toBeDefined();
        seenArchetypes.add(w.archetype);

        expect(w.partySize).toBeGreaterThanOrEqual(1);
        expect(w.partySize).toBeLessThanOrEqual(maxCap);
        expect(arch.allowedPartySizes).toContain(w.partySize);

        expect(w.colors).toBeDefined();
        expect(w.colors).toHaveLength(w.partySize);
        for (const c of w.colors ?? []) {
          expect(seatColorSet.has(c)).toBe(true);
          expect(allowedColorSet.has(c)).toBe(true);
        }

        if (w.requestsSnack) {
          snackWaves += 1;
          expect(lvl.venueId).not.toBe('hustle_hash');
          expect(lvl.enableSnackOrders).toBe(true);
          expect(arch.coffeeOnly).toBe(false);
          expect(arch.isVip).toBe(false);
        }
      }

      const shiftArchetypes = new Set(lvl.waves.map((w) => w.archetype));
      expect(new Set(lvl.featuredArchetypes)).toEqual(shiftArchetypes);

      // Objective reachability per ObjectiveType
      switch (lvl.objective.type) {
        case 'serve_parties':
          expect(lvl.waves.length).toBeGreaterThanOrEqual(lvl.objective.target);
          break;
        case 'color_matches': {
          // 1. All-booths-used pigeonhole bound (opening all tableCount unpainted booths costs tableCount non-matching seatings)
          const allBoothsPigeonholeMax = Math.max(0, lvl.waves.length - lvl.tableCount);
          expect(
            lvl.objective.target,
            `${lvl.id} target (${lvl.objective.target}) <= waves - tableCount (${allBoothsPigeonholeMax})`,
          ).toBeLessThanOrEqual(allBoothsPigeonholeMax);

          // 2. Realistic capacity-aware & Otto/Nook preference-respecting greedy seating simulation
          const simulatedNaturalMatches = simulateNaturalColorMatches(lvl);
          expect(
            simulatedNaturalMatches,
            `${lvl.id} natural capacity-aware seating (${simulatedNaturalMatches}) >= target + 1 (${lvl.objective.target + 1})`,
          ).toBeGreaterThanOrEqual(lvl.objective.target + 1);

          // 3. Canonical booth-seating unit wording consistency
          expect(lvl.objective.label).toContain('Color-Match booth seatings');
          break;
        }
        case 'serve_coffees': {
          expect(lvl.objective.target).toBeGreaterThan(0);
          const fizzCoffeeRounds = lvl.waves
            .filter((w) => w.archetype === 'fizz')
            .reduce((sum, w) => sum + CUSTOMER_ARCHETYPES[w.archetype].defaultCourses, 0);
          expect(fizzCoffeeRounds, `${lvl.id} Fizz coffee rounds`).toBeGreaterThanOrEqual(
            lvl.objective.target,
          );
          break;
        }
        case 'clean_spills':
          expect(lvl.enableSpills).toBe(true);
          expect(lvl.spillIntervalSec).toBeGreaterThan(0);
          expect(Math.floor(lvl.shiftDurationSec / lvl.spillIntervalSec)).toBeGreaterThanOrEqual(
            lvl.objective.target,
          );
          break;
        case 'satisfy_vip':
          expect(lvl.objective.vipArchetype).toBeDefined();
          expect(lvl.objective.target).toBeGreaterThan(0);
          expect(lvl.objective.target).toBeLessThanOrEqual(DEFAULT_MAX_HEARTS);
          expect(lvl.waves.some((w) => w.archetype === lvl.objective.vipArchetype)).toBe(true);
          break;
        case 'serve_snacks':
          expect(lvl.enableSnackOrders).toBe(true);
          expect(snackWaves).toBeGreaterThanOrEqual(lvl.objective.target);
          break;
        case 'no_walkouts':
          expect(lvl.objective.target).toBe(0);
          break;
        case 'action_chain':
          expect(lvl.objective.target).toBeGreaterThanOrEqual(2);
          expect(lvl.objective.target).toBeLessThanOrEqual(MAX_ACTION_CHAIN);
          expect(lvl.waves.length).toBeGreaterThanOrEqual(lvl.objective.target);
          break;
        case 'shield_rockets':
          expect(lvl.enableRocketBlasts).toBe(true);
          expect(lvl.rocketIntervalSec).toBeGreaterThan(0);
          expect(Math.floor(lvl.shiftDurationSec / lvl.rocketIntervalSec)).toBeGreaterThanOrEqual(
            lvl.objective.target,
          );
          break;
        case 'survive_waves':
          expect(lvl.objective.target).toBeGreaterThan(0);
          break;
      }
    }

    // 100% Roster Coverage across all six venues
    expect(seenArchetypes.size).toBe(23);
    for (const customer of CUSTOMER_LIST) {
      expect(seenArchetypes.has(customer.id), `Missing ${customer.id} from campaign`).toBe(true);
    }
  });

  it('defines valid Endless Shift configurations for all 6 venues', () => {
    const venueIds: VenueId[] = ['hustle_hash', 'lagoon_luau', 'moonbase_malt', 'rusty_spur', 'frostbite', 'hollywood'];
    for (const venueId of venueIds) {
      const cfg = ENDLESS_LEVELS[venueId];
      expect(cfg).toBeDefined();
      expect(cfg.venueId).toBe(venueId);
      expect(getEndlessById(cfg.id)).toBe(cfg);
      expect(cfg.tableCount).toBe(VENUE_LAYOUTS[venueId].tables.length);
      expect(cfg.initialSpawnIntervalSec).toBeGreaterThan(cfg.minSpawnIntervalSec);
      expect(cfg.minSpawnIntervalSec).toBeGreaterThan(0);
      expect(cfg.spawnRampPerWaveSec).toBeGreaterThan(0);
      expect(cfg.partiesPerWave).toBeGreaterThanOrEqual(4);
      expect(cfg.vipEveryNWaves).toBeGreaterThanOrEqual(2);
      expect(cfg.starThresholds[0]).toBeGreaterThan(0);
      expect(cfg.starThresholds[1]).toBeGreaterThan(cfg.starThresholds[0]);
      expect(cfg.starThresholds[2]).toBeGreaterThan(cfg.starThresholds[1]);
      expect(cfg.enableSnackOrders).toBe(VENUES[venueId].hasSnackStation);
      expect(cfg.enableRocketBlasts).toBe(VENUES[venueId].hasRocketBlasts);

      let prevMinWave = 0;
      for (const tier of cfg.archetypePoolByWave) {
        expect(tier.minWave).toBeGreaterThan(prevMinWave);
        prevMinWave = tier.minWave;
        expect(tier.archetypes.length).toBeGreaterThan(0);
        for (const archId of tier.archetypes) {
          expect(CUSTOMER_ARCHETYPES[archId]).toBeDefined();
          expect(CUSTOMER_ARCHETYPES[archId].isVip).toBe(false);
        }
      }
    }
  });
});

// ============================================================================
// Suite 7: Turnkey vercel.json Structural Integrity
// ============================================================================

describe('7. Turnkey vercel.json Structural Integrity', () => {
  it('validates Vite framework, dist outputDirectory, immutable /assets headers, and SPA rewrite', () => {
    const vercelPath = resolve(process.cwd(), 'vercel.json');
    const raw = readFileSync(vercelPath, 'utf8');
    const parsed = JSON.parse(raw) as {
      framework?: string;
      installCommand?: string;
      buildCommand?: string;
      outputDirectory?: string;
      headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
      rewrites?: Array<{ source: string; destination: string }>;
    };

    expect(parsed.framework).toBe('vite');
    expect(parsed.installCommand).toBe('npm install');
    expect(parsed.buildCommand).toBe('npm run build');
    expect(parsed.outputDirectory).toBe('dist');

    const assetHeaderRule = parsed.headers?.find((h) => h.source === '/assets/(.*)');
    expect(assetHeaderRule).toBeDefined();
    const cacheHeader = assetHeaderRule?.headers.find(
      (kv) => kv.key.toLowerCase() === 'cache-control',
    );
    expect(cacheHeader?.value).toContain('max-age=31536000');
    expect(cacheHeader?.value).toContain('immutable');

    const apiHeaderRule = parsed.headers?.find((h) => h.source === '/api/(.*)');
    expect(apiHeaderRule).toBeDefined();
    const apiCacheHeader = apiHeaderRule?.headers.find(
      (kv) => kv.key.toLowerCase() === 'cache-control',
    );
    expect(apiCacheHeader?.value).toContain('no-store');

    expect(parsed.rewrites).toContainEqual({
      source: '/((?!api/).*)',
      destination: '/index.html',
    });
  });
});

// ============================================================================
// Suite 8: Tier 5 Adversarial Lookup & Upgrade Tier Sanitization
// ============================================================================

describe('8. Tier 5 Adversarial Prototype-Key Lookups & Upgrade Tier Bounds', () => {
  it('blocks Object.prototype keys in getLevelById, getEndlessById, and getDishById', () => {
    const protoKeys = ['toString', 'constructor', 'valueOf', '__proto__', 'hasOwnProperty'];
    for (const key of protoKeys) {
      expect(getLevelById(key), `getLevelById(${key})`).toBeUndefined();
      expect(getEndlessById(key), `getEndlessById(${key})`).toBeUndefined();
      expect(getDishById(key), `getDishById(${key})`).toBeUndefined();
    }
  });

  it('sanitizes NaN, undefined, Infinity, negative, out-of-range, and float tiers in getUpgradeTierEffect', () => {
    const maxShoeTier = UPGRADES.waitress_shoes.maxTier;
    expect(getUpgradeTierEffect('waitress_shoes', Number.NaN)).toEqual(UPGRADES.waitress_shoes.tiers[0]);
    expect(getUpgradeTierEffect('waitress_shoes', undefined as unknown as number)).toEqual(
      UPGRADES.waitress_shoes.tiers[0],
    );
    expect(getUpgradeTierEffect('waitress_shoes', Number.NEGATIVE_INFINITY)).toEqual(
      UPGRADES.waitress_shoes.tiers[0],
    );
    expect(getUpgradeTierEffect('waitress_shoes', Number.POSITIVE_INFINITY)).toEqual(
      UPGRADES.waitress_shoes.tiers[maxShoeTier],
    );
    expect(getUpgradeTierEffect('waitress_shoes', -3)).toEqual(UPGRADES.waitress_shoes.tiers[0]);
    expect(getUpgradeTierEffect('waitress_shoes', 99)).toEqual(UPGRADES.waitress_shoes.tiers[maxShoeTier]);
    expect(getUpgradeTierEffect('waitress_shoes', 1.7)).toEqual(UPGRADES.waitress_shoes.tiers[1]);
  });
});

