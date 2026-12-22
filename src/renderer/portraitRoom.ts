import { VENUE_LAYOUTS } from '../data';
import { MEETING_X, samplePath } from '../engine/guestWalk';
import type {
  CustomerParty, FacingDir, Footpath, GameEvent, GameState, GuestWalk, RoomStage, SpillHazard, TableState, Vec2,
  ViewportTransform,
} from '../types';

/**
 * Furniture plan for a phone held upright: the line down the carpet, with the
 * host stand at its head and the jukebox at its foot, booths two across, and a
 * strip by the door.
 *
 * Only the drawing and the touch targets move. The simulation keeps its own
 * floor plan, so walking times, patience, saves and scores match landscape and
 * the phone can be turned in the middle of a shift.
 */
const TOP = 58; // Crop the empty wall above the sign.
const FLOOR = 212;
const STRIP = 104;
const ROW = 178;
const MIN_FLOOR = 516; // Room for a full line of five groups.
const MIN_WIDTH = 516;
const CENTER = 546;
const CARPET = 170;

// The pass is squeezed until the wheel, six plates and the coffee machine fit.
const COUNTER: readonly (readonly [number, number])[] = [
  [295, 291], [340, 325], [430, 395], [850, 695], [920, 760], [1071, 911],
];

export function counterX(x: number, line = COUNTER): number {
  let i = 1;
  while (i < line.length - 1 && x > line[i][0]) i++;
  const [a, from] = line[i - 1];
  const [b, to] = line[i];
  return from + (x - a) * (to - from) / (b - a);
}

/** The pass keeps the same order as the wide room: wheel, plates, coffee, desserts.
 * The dessert case sits against the right edge with the coffee machine beside it.
 * Plates only move closer together once the heat lamp holds all six. */
export function counterLine(state: Pick<GameState, 'stations' | 'kitchen'>, right: number) {
  if (!state.stations.snack.unlocked) return (x: number) => counterX(x);
  const desserts = Math.min(right, 850) - 36;
  const coffee = desserts - 62;
  const first = 392;
  const pitch = Math.min(60, (coffee - 55 - first) / Math.max(1, state.kitchen.passSlots.length - 1));
  const line = [[295, 291], [340, 325], [430, first], [850, Math.min(coffee - 8, first + 5 * pitch)],
    [920, coffee], [1020, desserts], [1071, 911]] as const;
  return (x: number) => counterX(x, line);
}

/** Everything inside the box moves together, so seats, bubbles and trays stay attached. */
interface Anchor {
  x1: number; y1: number; x2: number; y2: number; dx: number; dy: number;
  /** Extra spacing down the box, for the line of waiting guests. */
  spread?: number;
}

function anchor(from: Vec2, to: Vec2, halfWidth = 0, up = 0, down = up): Anchor {
  return {
    x1: from.x - halfWidth, x2: from.x + halfWidth, y1: from.y - up, y2: from.y + down,
    dx: to.x - from.x, dy: to.y - from.y,
  };
}

function shift(anchors: readonly Anchor[], p: Vec2): Vec2 {
  let dx = 0, dy = 0, total = 0;
  for (const a of anchors) {
    const x = Math.max(a.x1 - p.x, 0, p.x - a.x2);
    const y = Math.max(a.y1 - p.y, 0, p.y - a.y2);
    const d = Math.hypot(x, y);
    const down = a.dy + (a.spread ?? 0) * (Math.min(a.y2, Math.max(a.y1, p.y)) - a.y1);
    if (d < 1e-3) return { x: p.x + a.dx, y: p.y + down };
    const weight = 1 / (d * d * d);
    dx += a.dx * weight;
    dy += down * weight;
    total += weight;
  }
  return { x: p.x + dx / total, y: p.y + dy / total };
}

export interface PortraitRoom {
  readonly viewport: ViewportTransform;
  /** Where a spot on the real floor appears. */
  place(p: Vec2): Vec2;
  /** The real floor under a spot on the screen. */
  find(p: Vec2): Vec2;
  project(state: GameState): GameState;
  events(events: readonly GameEvent[]): GameEvent[];
}

/** Dizzy's place on screen, kept when a tip or the address bar resizes the room mid-trip. */
export interface Trail {
  pos?: Vec2;
  goal?: { at: Vec2; spill?: SpillHazard };
  trip?: { key: string; room: PortraitRoom; length: number; track: Footpath };
}

function heading(dx: number, dy: number): FacingDir {
  return Math.abs(dx) >= Math.abs(dy) ? dx > 0 ? 'right' : 'left' : dy > 0 ? 'down' : 'up';
}

export function portraitRoom(state: GameState, base: ViewportTransform, trail: Trail = {}): PortraitRoom {
  const { cssWidth, cssHeight } = base;
  const rows = Math.ceil(state.tables.length / 2);
  // The third pair of cushions makes a six-top wider than the rest.
  const need = state.tables.some(t => t.capacity === 6) ? MIN_WIDTH + 14 : MIN_WIDTH;
  const scale = Math.min(cssWidth / need, cssHeight / (FLOOR - TOP + Math.max(MIN_FLOOR, rows * ROW) + STRIP));
  const width = cssWidth / scale;
  const left = CENTER - width / 2;
  const right = left + width;
  const bottom = TOP + cssHeight / scale;
  const stripTop = bottom - STRIP;
  const plan = VENUE_LAYOUTS[state.venueId].stations;

  const pitch = (stripTop - FLOOR) / rows;
  const carpet = left + 2;
  const aisle = carpet + CARPET;
  const columns = [.2625, .7235].map(f => aisle + (right - aisle) * f);
  const middle = (columns[0] + columns[1]) / 2; // The aisle between them
  const tables = new Map(state.tables.map((table, i) => {
    const alone = i === state.tables.length - 1 && i % 2 === 0;
    return [table.id, {
      x: alone ? middle : columns[i % 2],
      y: FLOOR + pitch * (Math.floor(i / 2) + .5) + 13,
    }];
  }));

  // The dish bin is used most, so it sits under a right thumb.
  const walkway = carpet + 48;
  const door = { x: walkway, y: bottom - 56 };
  const dishBin = { x: right - 48, y: bottom - 46 };
  const dock = { x: dishBin.x - 118, y: dishBin.y };
  // Both stand half on the carpet, clear of guests coming in, in the same order as
  // in the wide room. There is room to walk between the counter and the jukebox.
  // The menu stand fills the gap between two rows, with the aisle open behind it.
  const jukebox = { x: aisle - 14, y: FLOOR + 114 };
  const podium = { x: aisle - 12, y: FLOOR + pitch * Math.ceil(rows / 2) + 33 };
  // Below and beside the jukebox. It is taller than she is, so it would hide her.
  const jukeboxSpot = { x: aisle + 36, y: FLOOR + pitch - 12 };
  const hostStand = { x: aisle + 50, y: podium.y - 14 };
  const inFront = (p: Vec2) => ({ x: p.x, y: stripTop - 12 });

  const serviceY = FLOOR + 24;
  const along = counterLine(state, right);
  const anchors: Anchor[] = [
    {
      x1: 0, x2: 176, y1: 260, y2: 588, dx: carpet + 4, dy: 48,
      spread: Math.min(.25, (stripTop - 130 - 308) / 328 - 1),
    },
    anchor(plan.doorPos, door),
    ...state.tables.map(table => {
      const reach = table.servicePos.y - table.pos.y;
      return anchor(table.pos, tables.get(table.id)!, table.size.width / 2 + 20,
        Math.max(table.size.height / 2 + 24, -reach), Math.max(table.size.height / 2 + 24, reach));
    }),
    anchor(plan.orderWheelServicePos, { x: along(plan.orderWheelServicePos.x), y: serviceY }),
    ...plan.passSlotPositions.map(slot =>
      anchor({ x: slot.x, y: plan.passServiceY }, { x: along(slot.x), y: serviceY })),
    anchor(plan.coffeeServicePos, { x: along(plan.coffeeServicePos.x), y: serviceY }),
    ...(state.stations.snack.unlocked ? [anchor(plan.snackServicePos, { x: along(plan.snackServicePos.x), y: serviceY })] : []),
    anchor(plan.jukeboxServicePos, jukeboxSpot),
    anchor(plan.podiumServicePos, hostStand),
    anchor(plan.dishBinServicePos, inFront(dishBin)),
    anchor(plan.dishBinPos, dishBin, 34, 34),
    anchor(plan.helperDockPos, dock, 32, 32),
  ];

  const place = (p: Vec2): Vec2 => p.y < FLOOR ? { x: along(p.x), y: p.y } : shift(anchors, p);

  // Messes land beside a booth. Here the clear floor is in front of it, on
  // either side of the patience hearts.
  const messAt = (table: TableState, dir: number): Vec2 => {
    const pos = tables.get(table.id)!;
    return { x: pos.x + dir * 56, y: Math.min(stripTop - 16, pos.y + table.size.height / 2 + 27) };
  };
  const mess = (spill: SpillHazard): Vec2 => {
    const table = state.tables.find(t => t.id === spill.nearTableId);
    return table ? messAt(table, spill.pos.x < table.pos.x ? -1 : 1) : place(spill.pos);
  };

  let grid: { from: Vec2; to: Vec2 }[] | undefined;
  const find = (p: Vec2): Vec2 => {
    const floor = VENUE_LAYOUTS[state.venueId].walkableBounds;
    grid ??= Array.from({ length: 26 * 13 }, (_, i) => {
      const from = { x: floor.x + floor.width * (i % 26) / 25, y: floor.y + floor.height * Math.floor(i / 26) / 12 };
      return { from, to: place(from) };
    });
    const off = (to: Vec2) => Math.hypot(to.x - p.x, to.y - p.y);
    let best = grid.reduce((a, b) => off(b.to) < off(a.to) ? b : a);
    for (let step = 20; step > .5; step /= 2) {
      for (const [dx, dy] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
        const from = {
          x: Math.min(floor.x + floor.width, Math.max(floor.x, best.from.x + dx)),
          y: Math.min(floor.y + floor.height, Math.max(floor.y, best.from.y + dy)),
        };
        const to = place(from);
        if (off(to) < off(best.to)) best = { from, to };
      }
    }
    return best.from;
  };

  // Everyone walks the aisles: beside the carpet, between the columns, around
  // a booth that has a row to itself, and in front of every row.
  const aisles = {
    x: [walkway, aisle - 2, aisle + 66, middle, right - 44],
    y: [serviceY, ...Array.from({ length: rows }, (_, i) => FLOOR + pitch * (i + 1) - 12), stripTop - 12],
  };
  const solid = [
    ...state.tables.map(table => ({ ...tables.get(table.id)!, w: table.size.width / 2, h: 34 })),
    { x: podium.x, y: podium.y - 14, w: 38, h: 32 },
    { x: jukebox.x, y: jukebox.y - 12, w: 38, h: 32 },
  ];
  const holds = (box: typeof solid[number], p: Vec2) => Math.abs(p.x - box.x) < box.w && Math.abs(p.y - box.y) < box.h;
  /** The shortest way along the aisles, with as few turns as possible. */
  const legs = (from: Vec2, to: Vec2): Vec2[] => {
    // Guests leave from inside their own booth.
    const walls = solid.filter(box => !holds(box, from) && !holds(box, to));
    const clear = (a: Vec2, b: Vec2) => !walls.some(box =>
      Math.min(a.x, b.x) < box.x + box.w && Math.max(a.x, b.x) > box.x - box.w &&
      Math.min(a.y, b.y) < box.y + box.h && Math.max(a.y, b.y) > box.y - box.h);
    if ((from.x < aisle && to.x < aisle || Math.abs(from.y - to.y) < 14) && clear(from, to)) return [from, to];
    const order = (a: number, b: number) => a - b;
    const xs = [...new Set([...aisles.x, from.x, to.x])].sort(order);
    const ys = [...new Set([...aisles.y, from.y, to.y])].sort(order);
    // Each crossing is held twice: reached along a row, or along a column.
    const at = (i: number): Vec2 => ({ x: xs[(i >> 1) % xs.length], y: ys[Math.floor((i >> 1) / xs.length)] });
    const count = xs.length * ys.length * 2;
    const cost = new Array<number>(count).fill(Infinity), back = new Array<number>(count).fill(-1);
    const done = new Set<number>();
    const first = (ys.indexOf(from.y) * xs.length + xs.indexOf(from.x)) * 2;
    const goal = (ys.indexOf(to.y) * xs.length + xs.indexOf(to.x)) * 2;
    cost[first] = cost[first + 1] = 0;
    for (;;) {
      let here = -1;
      for (let i = 0; i < count; i++) if (!done.has(i) && cost[i] < (here < 0 ? Infinity : cost[here])) here = i;
      if (here < 0) return [from, to];
      if (here >> 1 === goal >> 1) {
        const path: Vec2[] = [];
        for (let i = here; i >= 0; i = back[i]) path.unshift(at(i));
        // Keep the corners only.
        return path.filter((p, i) => i === 0 || i === path.length - 1 ||
          !(path[i - 1].x === p.x && p.x === path[i + 1].x) && !(path[i - 1].y === p.y && p.y === path[i + 1].y));
      }
      done.add(here);
      const cell = here >> 1, column = cell % xs.length, row = Math.floor(cell / xs.length);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = column + dx, y = row + dy;
        if (x < 0 || y < 0 || x >= xs.length || y >= ys.length) continue;
        const next = (y * xs.length + x) * 2 + (dy ? 1 : 0);
        const a = at(here), b = at(next);
        const total = cost[here] + Math.hypot(b.x - a.x, b.y - a.y) + ((here & 1) === (dy ? 1 : 0) ? 0 : 14);
        if (total < cost[next] && clear(a, b)) {
          cost[next] = total;
          back[next] = here;
        }
      }
    }
  };

  type Stop = Vec2 & { at: number };
  /** Walk the aisles through each stop, reaching it at the same moment as on the real floor. */
  const through = (stops: readonly Stop[]): Stop[] => {
    const track: Stop[] = [stops[0]];
    for (let i = 1; i < stops.length; i++) {
      const start = stops[i - 1], end = stops[i];
      const points = legs(start, end);
      const lengths = points.slice(1).map((p, k) => Math.hypot(p.x - points[k].x, p.y - points[k].y));
      const total = lengths.reduce((sum, n) => sum + n, 0) || 1;
      let done = 0;
      lengths.forEach((n, k) => {
        done += n;
        track.push({ x: points[k + 1].x, y: points[k + 1].y, at: start.at + (end.at - start.at) * done / total });
      });
    }
    return track;
  };

  /** Puddles that the real route crosses, so a slip happens at the puddle on screen too. */
  const puddles = (path: Footpath, spills: readonly SpillHazard[]): Stop[] => spills.flatMap(spill => {
    if (spill.kind && spill.kind !== 'drink') return [];
    let best: Stop | undefined, near = 1;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      const dx = b.x - a.x, dy = b.y - a.y;
      const f = Math.min(1, Math.max(0, ((spill.pos.x - a.x) * dx + (spill.pos.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      const off = Math.hypot((a.x + dx * f - spill.pos.x) / spill.radius, (a.y + dy * f - spill.pos.y) / (spill.radius * .64));
      if (off <= near) {
        near = off;
        best = { ...mess(spill), at: a.at + (b.at - a.at) * f };
      }
    }
    return best ? [best] : [];
  });

  const route = (path: Footpath, spills: readonly SpillHazard[]): Footpath => {
    const first = path[0], last = path[path.length - 1];
    const end = place(last);
    const stops = puddles(path, spills);
    // A group meets Dizzy at the head of its own row before crossing to the booth.
    const met = path.find((p, i) => i > 0 && i < path.length - 1 && Math.abs(p.x - MEETING_X) < 1);
    if (met) {
      const spot = { x: aisle - 2, y: end.y };
      const taken = solid.find(box => holds(box, spot));
      stops.push({ x: spot.x, y: taken ? taken.y - taken.h - 1 : spot.y, at: met.at });
    }
    stops.sort((a, b) => a.at - b.at);
    return through([{ ...place(first), at: first.at }, ...stops, { ...end, at: last.at }]);
  };
  const walks = new WeakMap<GuestWalk, GuestWalk>();
  const walkOf = (party: CustomerParty, spills: readonly SpillHazard[]) => {
    if (!party.walk) return undefined;
    let walk = walks.get(party.walk);
    if (!walk) {
      const { tracks, guide } = party.walk;
      walk = { ...party.walk, tracks: tracks.map(t => route(t, spills)), guide: guide && route(guide, spills) };
      walks.set(party.walk, walk);
    }
    return walk;
  };

  /** Where Dizzy stands. Open floor in the wide room can lie under a booth here, so step out to the aisle. */
  const stand = (p: Vec2): Vec2 => {
    const at = place(p);
    const serving = state.tables.some(t =>
      Math.abs(p.x - t.pos.x) < t.size.width / 2 + 20 && Math.abs(p.y - t.pos.y) < t.size.height / 2 + 40);
    const inside = !serving && state.tables.some(t => {
      const booth = tables.get(t.id)!;
      return Math.abs(at.x - booth.x) < t.size.width / 2 + 20 && Math.abs(at.y - booth.y) < t.size.height / 2 + 20;
    });
    return inside ? { x: [aisle - 2, middle].reduce((a, b) => Math.abs(at.x - b) < Math.abs(at.x - a) ? b : a), y: at.y } : at;
  };

  /** Where a trip ends on screen. She mops at the mess, wherever it is drawn. */
  const goalOf = ({ at, spill }: NonNullable<Trail['goal']>) => spill ? mess(spill) : stand(at);

  /** Dizzy covers the same share of her trip on screen as on the real floor. */
  const stepsOf = (live: GameState): { pos: Vec2; dx: number; dy: number } => {
    const { pos, waypoints, isVaulting, currentTask } = live.waitress;
    if (!waypoints.length) {
      trail.trip = undefined;
      const { goal } = trail;
      const there = goal && Math.hypot(goal.at.x - pos.x, goal.at.y - pos.y) < 8;
      return { pos: trail.pos = there ? goalOf(goal) : stand(pos), dx: 0, dy: 0 };
    }
    const path: Stop[] = [{ x: pos.x, y: pos.y, at: 0 }];
    for (const p of waypoints) {
      const prev = path[path.length - 1];
      path.push({ x: p.x, y: p.y, at: prev.at + Math.hypot(p.x - prev.x, p.y - prev.y) });
    }
    const last = path[path.length - 1];
    const target = currentTask?.actionType === 'CLEAN_SPILL'
      ? live.hazards.spills.find(spill => spill.id === currentTask.targetId) : undefined;
    const key = [last.x, last.y, isVaulting, ...live.hazards.spills.map(s => s.id)].join();
    let { trip } = trail;
    if (!trip || trip.key !== key || trip.room !== room || last.at > trip.length + 1) {
      const start = { ...(trail.pos ?? stand(pos)), at: 0 };
      trail.goal = { at: { x: last.x, y: last.y }, spill: target };
      const end = { ...goalOf(trail.goal), at: last.at };
      const stops = [start, ...puddles(path, live.hazards.spills.filter(spill => spill !== target)).sort((a, b) => a.at - b.at), end];
      trip = trail.trip = { key, room, length: last.at, track: isVaulting ? [start, end] : through(stops) };
    }
    const { x, y, dx, dy } = samplePath(trip.track, trip.length - last.at);
    return { pos: trail.pos = { x, y }, dx, dy };
  };

  const tableOf = (table: TableState): TableState => {
    const pos = tables.get(table.id) ?? place(table.pos);
    return { ...table, pos, servicePos: {
      x: pos.x + table.servicePos.x - table.pos.x, y: pos.y + table.servicePos.y - table.pos.y,
    } };
  };

  // A burst of stars or a tip has to appear over the station that earned it.
  const stationSpots: readonly (readonly [Vec2, Vec2])[] = [
    [plan.jukeboxPos, jukebox], [plan.podiumPos, podium], [plan.dishBinPos, dishBin],
    ...state.tables.flatMap(table => [-1, 1].map(dir => [
      { x: table.pos.x + dir * (table.size.width / 2 + 43), y: table.pos.y + 23 }, messAt(table, dir),
    ] as const)),
  ];
  const eventSpot = (p: Vec2) => stationSpots.find(([from]) => Math.hypot(from.x - p.x, from.y - p.y) < 24)?.[1] ?? place(p);
  const events = (list: readonly GameEvent[]) => list.map(event => {
    const moved: Record<string, unknown> = { ...event };
    for (const key of ['pos', 'fromPos', 'toPos']) {
      const p = moved[key] as Vec2 | undefined;
      if (p) moved[key] = eventSpot(p);
    }
    return moved as unknown as GameEvent;
  });

  function project(live: GameState): GameState {
    const parties = live.parties.map(party => {
      const walk = walkOf(party, live.hazards.spills);
      const lead = walk?.tracks[0];
      const seat = party.assignedTableId ? live.tables.find(t => t.id === party.assignedTableId) : undefined;
      const at = seat && tables.get(seat.id);
      const seated = at && seat && Math.abs(party.pos.x - seat.pos.x) < 80 && Math.abs(party.pos.y - seat.pos.y) < 70;
      const pos = walk && lead ? samplePath(lead, party.stateTimer)
        : seated ? { x: at.x + party.pos.x - seat.pos.x, y: at.y + party.pos.y - seat.pos.y } : place(party.pos);
      return { ...party, pos: { x: pos.x, y: pos.y }, targetPos: place(party.targetPos), walk };
    });
    const dizzy = live.waitress;
    const escort = dizzy.escortId ? live.parties.find(p => p.id === dizzy.escortId) : undefined;
    const guide = escort && walkOf(escort, live.hazards.spills)?.guide;
    const guided = guide && escort.state === 'WALKING_TO_TABLE' ? samplePath(guide, escort.stateTimer) : undefined;
    const steps = guided ? { pos: trail.pos = { x: guided.x, y: guided.y }, dx: guided.dx, dy: guided.dy } : stepsOf(live);
    const { coffee, podium: menus, jukebox: music, snack: desserts, dishBin: bin, helper } = live.stations;
    return {
      ...live,
      parties,
      tables: live.tables.map(tableOf),
      waitress: {
        ...dizzy,
        pos: steps.pos,
        facing: steps.dx || steps.dy ? heading(steps.dx, steps.dy) : dizzy.facing,
        waypoints: dizzy.waypoints.map(place),
        queue: dizzy.queue.map(task => ({ ...task, targetPos: place(task.targetPos) })),
        currentTask: dizzy.currentTask && { ...dizzy.currentTask, targetPos: place(dizzy.currentTask.targetPos) },
      },
      pendingEvents: events(live.pendingEvents),
      kitchen: {
        ...live.kitchen,
        orderWheelPos: place(live.kitchen.orderWheelPos),
        passSlots: live.kitchen.passSlots.map(slot => ({ ...slot, pos: place(slot.pos) })),
        chefPos: place(live.kitchen.chefPos),
        chefTargetX: along(live.kitchen.chefTargetX),
        slingshotProjectiles: live.kitchen.slingshotProjectiles.map(plate => ({
          ...plate, fromPos: place(plate.fromPos), toPos: place(plate.toPos),
        })),
      },
      stations: {
        coffee: { ...coffee, pos: place(coffee.pos), servicePos: place(coffee.servicePos) },
        podium: { ...menus, pos: podium, servicePos: hostStand },
        jukebox: { ...music, pos: jukebox, servicePos: jukeboxSpot },
        snack: { ...desserts, pos: place(desserts.pos), servicePos: place(desserts.servicePos) },
        dishBin: { ...bin, pos: dishBin, servicePos: inFront(dishBin) },
        helper: helper && { ...helper, dockPos: dock, pos: place(helper.pos) },
      },
      hazards: {
        ...live.hazards,
        spills: live.hazards.spills.map(spill => ({ ...spill, pos: mess(spill) })),
        rocketWarnings: live.hazards.rocketWarnings.map(rocket => ({ ...rocket, pos: place(rocket.pos) })),
        paparazzi: live.hazards.paparazzi.map(p => ({ ...p, pos: place(p.pos) })),
        bossAttacks: live.hazards.bossAttacks.map(attack => {
          const startPos = eventSpot(attack.startPos), targetPos = eventSpot(attack.targetPos);
          const x = startPos.x + (targetPos.x - startPos.x) * attack.progress;
          const y = startPos.y + (targetPos.y - startPos.y) * attack.progress - Math.sin(attack.progress * Math.PI) * 48;
          return { ...attack, startPos, targetPos, pos: { x, y: Math.max(TOP + 38, y) } };
        }),
      },
    };
  }

  const stage: RoomStage = {
    left, right, top: TOP, bottom, door, dock,
    carpet: { x: carpet, bottom: stripTop - 4 },
    queue: plan.queueSlots.map(place),
    headLift: 14, // The first group's hearts go over the jukebox.
  };
  const room: PortraitRoom = {
    viewport: { ...base, scale, offsetX: -left * scale, offsetY: -TOP * scale, stage },
    place, find, project, events,
  };
  return room;
}
