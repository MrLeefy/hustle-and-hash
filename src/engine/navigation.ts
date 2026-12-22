import type { GameState, Rect, Vec2 } from '../types';
import { STATION_HITBOX_SIZES } from '../data';

export interface ObstacleRect {
  readonly id: string;
  readonly kind: 'table' | 'podium';
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

// Leave clearance for feet, the edge of the upholstery and the outer
// cushions on a six-top. The service lane beside the podium is narrower.
export const OBSTACLE_MARGIN_PX = 27;
export const CORNER_EPSILON_PX = 2;

export function clamp(val: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, val));
}

function clampToRect(pt: Vec2, rect: Rect): Vec2 {
  return {
    x: clamp(pt.x, rect.x, rect.x + rect.width),
    y: clamp(pt.y, rect.y, rect.y + rect.height),
  };
}

function pointInsideRectStrict(pt: Vec2, rect: ObstacleRect, eps = 1e-4): boolean {
  return (
    pt.x > rect.x1 + eps &&
    pt.x < rect.x2 - eps &&
    pt.y > rect.y1 + eps &&
    pt.y < rect.y2 - eps
  );
}

function pointInsideWalkable(pt: Vec2, bounds: Rect): boolean {
  return (
    pt.x >= bounds.x - 1e-6 &&
    pt.x <= bounds.x + bounds.width + 1e-6 &&
    pt.y >= bounds.y - 1e-6 &&
    pt.y <= bounds.y + bounds.height + 1e-6
  );
}

/**
 * Liang-Barsky segment vs AABB interior intersection test.
 * Returns true if segment (a -> b) strictly enters the interior of obstacle rect.
 */
function segmentIntersectsRect(a: Vec2, b: Vec2, rect: ObstacleRect): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let tMin = 0;
  let tMax = 1;

  const p = [-dx, dx, -dy, dy];
  const q = [a.x - rect.x1, rect.x2 - a.x, a.y - rect.y1, rect.y2 - a.y];

  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]) < 1e-9) {
      if (q[i] <= 1e-6) {
        return false;
      }
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > tMax) return false;
        if (t > tMin) tMin = t;
      } else {
        if (t < tMin) return false;
        if (t < tMax) tMax = t;
      }
    }
  }

  return tMin < tMax - 1e-6 && tMax > 1e-6 && tMin < 1 - 1e-6;
}

export function hasLineOfSight(
  a: Vec2,
  b: Vec2,
  obstacles: readonly ObstacleRect[],
): boolean {
  for (const obs of obstacles) {
    if (segmentIntersectsRect(a, b, obs)) {
      return false;
    }
  }
  return true;
}

export function escapeFromObstacles(
  pt: Vec2,
  bounds: Rect,
  obstacles: readonly ObstacleRect[],
): Vec2 {
  let curr = clampToRect(pt, bounds);
  for (let iter = 0; iter < 4; iter++) {
    const inside = obstacles.find((obs) => pointInsideRectStrict(curr, obs));
    if (!inside) break;

    const candidates: Vec2[] = [
      clampToRect({ x: inside.x1 - CORNER_EPSILON_PX, y: curr.y }, bounds),
      clampToRect({ x: inside.x2 + CORNER_EPSILON_PX, y: curr.y }, bounds),
      clampToRect({ x: curr.x, y: inside.y1 - CORNER_EPSILON_PX }, bounds),
      clampToRect({ x: curr.x, y: inside.y2 + CORNER_EPSILON_PX }, bounds),
    ];

    let best = candidates[0];
    let bestDist = Infinity;
    for (const c of candidates) {
      const blocked = obstacles.some((obs) => pointInsideRectStrict(c, obs));
      const d = Math.hypot(c.x - curr.x, c.y - curr.y) + (blocked ? 10000 : 0);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    curr = best;
  }
  return curr;
}

/**
 * Builds inflated AABB interior obstacles (all active tables + Host Podium) for Dizzy pathfinding.
 */
export function buildVenueObstacles(state: GameState): ObstacleRect[] {
  const obstacles: ObstacleRect[] = [];
  for (const table of state.tables) {
    const halfW = table.size.width / 2 + OBSTACLE_MARGIN_PX + (table.capacity === 6 ? 14 : 5);
    const halfH = table.size.height / 2 + OBSTACLE_MARGIN_PX;
    obstacles.push({
      id: table.id,
      kind: 'table',
      x1: table.pos.x - halfW,
      y1: table.pos.y - halfH,
      x2: table.pos.x + halfW,
      y2: table.pos.y + halfH,
    });
  }

  const podiumPos = state.stations.podium.pos;
  const podiumHalfW = STATION_HITBOX_SIZES.podium.width / 2 + 20;
  const podiumHalfH = STATION_HITBOX_SIZES.podium.height / 2 + OBSTACLE_MARGIN_PX;
  obstacles.push({
    id: 'podium',
    kind: 'podium',
    x1: podiumPos.x - podiumHalfW,
    y1: podiumPos.y - podiumHalfH,
    x2: podiumPos.x + podiumHalfW,
    y2: podiumPos.y + podiumHalfH,
  });

  return obstacles;
}

/**
 * A* on the aisle visibility graph. The seats block both long sides.
 * Only the centers of the two open ends count as service destinations.
 * Distance to the nearer end is a lower bound even behind another booth.
 */
export function computePath(
  from: Vec2,
  to: Vec2,
  walkableBounds: Rect,
  obstacles: readonly ObstacleRect[],
  booth?: ObstacleRect,
): Vec2[] {

  const start = clampToRect(from, walkableBounds);
  const safeStart = escapeFromObstacles(start, walkableBounds, obstacles);
  const fixed = booth ? to : escapeFromObstacles(to, walkableBounds, obstacles);
  // From beside a booth neither end is directly visible. Reevaluate at
  // every turn so the shortest clear route wins, even in a crowded aisle.
  const nearest = (p: Vec2): Vec2 => booth ? {
    x: (booth.x1 + booth.x2) / 2,
    y: p.y <= (booth.y1 + booth.y2) / 2 ? booth.y1 : booth.y2,
  } : fixed;
  const safeGoal = nearest(safeStart);

  const prefix: Vec2[] =
    Math.hypot(safeStart.x - start.x, safeStart.y - start.y) > 0.5 ? [safeStart] : [];

  if (Math.hypot(safeGoal.x - safeStart.x, safeGoal.y - safeStart.y) < 0.5) {
    return [...prefix, { ...safeGoal }];
  }

  if (hasLineOfSight(safeStart, safeGoal, obstacles)) {
    return [...prefix, safeGoal];
  }

  // The best endpoint can change at each turn, so only corners are nodes.
  const nodes: Vec2[] = [safeStart];
  for (const obs of obstacles) {
    const corners: Vec2[] = [
      { x: obs.x1 - CORNER_EPSILON_PX, y: obs.y1 - CORNER_EPSILON_PX },
      { x: obs.x2 + CORNER_EPSILON_PX, y: obs.y1 - CORNER_EPSILON_PX },
      { x: obs.x1 - CORNER_EPSILON_PX, y: obs.y2 + CORNER_EPSILON_PX },
      { x: obs.x2 + CORNER_EPSILON_PX, y: obs.y2 + CORNER_EPSILON_PX },
    ];
    for (const c of corners) {
      if (!pointInsideWalkable(c, walkableBounds)) continue;
      if (obstacles.some((other) => pointInsideRectStrict(c, other))) continue;
      nodes.push(c);
    }
  }

  const n = nodes.length;
  const gScore = new Float64Array(n).fill(Infinity);
  const fScore = new Float64Array(n).fill(Infinity);
  const cameFrom = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const inOpen = new Uint8Array(n);

  gScore[0] = 0;
  fScore[0] = Math.hypot(safeGoal.x - safeStart.x, safeGoal.y - safeStart.y);
  inOpen[0] = 1;

  for (let step = 0; step < n; step++) {
    // Pick lowest fScore in open set (deterministic tie-break by smallest index)
    let current = -1;
    let bestF = Infinity;
    for (let i = 0; i < n; i++) {
      if (inOpen[i] === 1 && !closed[i] && fScore[i] < bestF - 1e-9) {
        bestF = fScore[i];
        current = i;
      }
    }
    if (current < 0) break;

    // A visible final leg realizes the minimum open fScore exactly.
    const end = nearest(nodes[current]);
    if (hasLineOfSight(nodes[current], end, obstacles)) {
      const reversed = [end];
      for (let i = current; i > 0; i = cameFrom[i]) reversed.push(nodes[i]);
      return [...prefix, ...reversed.reverse()];
    }

    inOpen[current] = 0;
    closed[current] = 1;

    for (let neighbor = 0; neighbor < n; neighbor++) {
      if (closed[neighbor] || neighbor === current) continue;
      if (!hasLineOfSight(nodes[current], nodes[neighbor], obstacles)) continue;

      const edgeDist = Math.hypot(
        nodes[neighbor].x - nodes[current].x,
        nodes[neighbor].y - nodes[current].y,
      );
      const tentativeG = gScore[current] + edgeDist;
      if (tentativeG < gScore[neighbor] - 1e-9) {
        cameFrom[neighbor] = current;
        gScore[neighbor] = tentativeG;
        const dest = nearest(nodes[neighbor]);
        fScore[neighbor] = tentativeG + Math.hypot(dest.x - nodes[neighbor].x, dest.y - nodes[neighbor].y);
        inOpen[neighbor] = 1;
      }
    }
  }

  // Never turn a disconnected goal into a straight line through a wall.
  return [];
}
