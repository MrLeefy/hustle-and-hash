import { WORLD_HEIGHT, WORLD_WIDTH } from '../data';
import type { GameState, QueuedAction, Vec2, ViewportTransform } from '../types';
import { glint } from './art';
import { boothFooterY, lineOffset } from './figureLayout';
import { drawInkedRoundedRect, traceRoundedRectPath } from './palette';

// Escorting and scrubbing occupy Dizzy without a currentTask. Keep their
// place at the front until she's actually free to take the next job.
type Stop = Pick<QueuedAction, 'targetId' | 'actionType'> & Partial<Pick<QueuedAction, 'targetPos' | 'slotIndex'>>;
export function plannedStops(state: GameState): readonly Stop[] {
  const { currentTask, queue, escortId, moppingSpillId } = state.waitress;
  if (currentTask) return [currentTask, ...queue];
  if (moppingSpillId) return [{targetId: moppingSpillId, actionType: 'CLEAN_SPILL'}, ...queue];
  if (escortId) {
    const table = state.parties.find(p => p.id === escortId)?.assignedTableId;
    if (table) return [{targetId: table, actionType: 'INTERACT_TABLE'}, ...queue];
  }
  return queue;
}

function target(state: GameState, stop: Stop, scale: number) {
  const { stations, kitchen, hazards } = state;
  const id = stop.targetId;
  const table = state.tables.find(t => t.id === id);
  if (table) {
    const party = state.parties.find(p => p.id === table.occupiedByPartyId);
    const hearts = party && !party.members ? Math.min(5, Math.ceil(party.maxHearts)) : 0;
    const offset = hearts ? hearts * 8.25 + 11 + 19 * scale : 0;
    return {pos: table.pos, x: table.pos.x + offset, y: boothFooterY(table), table};
  }
  const below = (pos: Vec2 | undefined, gap = 39) => pos && ({pos, x: pos.x, y: pos.y + gap});
  switch (stop.actionType) {
    case 'DROP_ORDER_WHEEL': return below(kitchen.orderWheelPos);
    case 'PICK_UP_COOKED_DISH': return below(kitchen.passSlots[stop.slotIndex ?? -1]?.pos, 33);
    case 'PICK_UP_COFFEE': return below(stations.coffee.pos);
    case 'PICK_UP_SNACK': return below(stations.snack.pos);
    case 'PICK_UP_MENU': return below(stations.podium.pos);
    case 'ACTIVATE_JUKEBOX': return below(stations.jukebox.pos, 48);
    case 'DROP_DISH_BIN': return below(stations.dishBin.pos);
    case 'CLEAN_SPILL': return below(hazards.spills.find(s => s.id === id)?.pos, 30);
    case 'SHIELD_ROCKET': return below(hazards.rocketWarnings.find(r => r.id === id)?.pos, -52);
    case 'DELIVER_MENU': {
      const p = state.parties.find(p => p.id === id);
      if (!p) return;
      const pos = { x: p.pos.x, y: p.pos.y + lineOffset(p.queueSlot) };
      return {pos, x: pos.x - 65, y: pos.y + 24};
    }
    default: return below(stop.targetPos, 23);
  }
}

function drawTab(ctx: CanvasRenderingContext2D, number: number, walking: boolean) {
  drawInkedRoundedRect(ctx, -19, -11, 38, 22, 6, {
    fill: walking ? '#593044' : '#064451', stroke: '#30162a', lineWidth: 2.5,
  });
  traceRoundedRectPath(ctx, -18, -10, 36, 20, 5);
  ctx.strokeStyle = number === 1 ? '#ffce62' : '#b1fff0';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.strokeStyle = walking ? '#ffde89' : '#70ffcb';
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-13, 0);
  ctx.lineTo(-9, 4);
  ctx.lineTo(-3, -4);
  ctx.stroke();
  ctx.fillStyle = '#fffce5';
  ctx.font = '900 17px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(number), 7, 0);
}

const FLASH_SEC = .34;

export class TaskFeedback {
  // Only the brief light is transient. The checks always read the live
  // route, even after a restore, a new pickup before the bin or a walkout.
  private readonly flashes = new Map<string, {pos: Vec2; remaining: number}>();

  reset() { this.flashes.clear(); }

  confirm(before: GameState, after: GameState) {
    const previous = before.waitress;
    const prior = [previous.currentTask, ...previous.queue];
    const {currentTask, queue} = after.waitress;
    for (const task of [currentTask, ...queue]) {
      if (!task || prior.some(t => t?.id === task.id && t.doubleTapBus === task.doubleTapBus)) continue;
      const spot = target(after, task, 1);
      if (spot) this.flashes.set(task.id, {pos: spot.pos, remaining: FLASH_SEC});
    }
    for (const event of after.pendingEvents) {
      if (event.type === 'PARTY_SEATED') this.flashes.set(event.tableId, {pos: event.pos, remaining: FLASH_SEC});
    }
  }

  draw(ctx: CanvasRenderingContext2D, state: GameState, vp: ViewportTransform, dt: number) {
    const stops = plannedStops(state);
    if (!this.flashes.size && !stops.length) return;
    ctx.save();
    try {
      for (const [id, flash] of this.flashes) {
        const {x,y} = flash.pos;
        const strength = flash.remaining / FLASH_SEC;
        const r = 30 - 6 * strength;
        traceRoundedRectPath(ctx, x-r, y-r, r*2, r*2, 11);
        ctx.fillStyle = 'rgba(255,222,93,' + .38 * strength + ')';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,248,183,' + strength + ')';
        ctx.lineWidth = 3;
        ctx.stroke();
        glint(ctx, x+r, y-r, 14 * strength);
        glint(ctx, x-r, y+r, 9 * strength);
        flash.remaining -= dt;
        if (flash.remaining <= 0) this.flashes.delete(id);
      }
      const scale = Math.max(.77, Math.min(1.93, .79 / vp.scale));
      const left = Math.max(0, -vp.offsetX / vp.scale);
      const right = Math.min(WORLD_WIDTH, (vp.cssWidth - vp.offsetX) / vp.scale);
      const top = Math.max(0, -vp.offsetY / vp.scale);
      const bottom = Math.min(WORLD_HEIGHT, (vp.cssHeight - vp.offsetY) / vp.scale);
      const halfW = 21 * scale, halfH = 13 * scale;
      const placed: {x: number; y: number; pos: Vec2}[] = [];
      for (let i = 0; i < stops.length; i++) {
        const stop = stops[i];
        const spot = target(state, stop, scale);
        if (!spot) continue;
        const {pos} = spot;
        if (pos.x < left || pos.x > right || pos.y < top || pos.y > bottom) continue;
        // Show the earliest visit at a repeated destination. A later
        // visit inherits its tab as soon as the first one finishes.
        if (placed.some(p => p.pos.x === pos.x && p.pos.y === pos.y)) continue;
        let {x, y} = spot;
        if ('table' in spot) {
          // Flip the check to the free side of the hearts when panning.
          if (x + halfW > right) x = 2 * pos.x - x;
          if (y + halfH > bottom) {
            // Short landscape screens can cut through the front bench.
            const side = (spot.table.capacity === 6 ? 103 : 82) + halfW;
            x = pos.x + side + halfW <= right ? pos.x + side : pos.x - side;
            y = Math.min(y, pos.y + 40);
          }
        }
        x = Math.max(left + halfW, Math.min(right - halfW, x));
        y = Math.max(top + halfH, Math.min(bottom - halfH, y));
        // A spill or floor tap can be very close to another stop.
        const free = (a: number, b: number) => !placed.some(p =>
          Math.abs(p.x-a) < 41*scale && Math.abs(p.y-b) < 25*scale);
        if (!free(x, y)) {
          const other = [[x, y+2*halfH], [x, y-2*halfH], [x+2*halfW, y], [x-2*halfW, y]]
            .find(([a,b]) => a-halfW >= left && a+halfW <= right &&
              b-halfH >= top && b+halfH <= bottom && free(a, b));
          if (!other) continue;
          [x, y] = other;
        }
        placed.push({pos, x, y});
        ctx.save();
        try {
          ctx.translate(x, y);
          ctx.scale(scale, scale);
          drawTab(ctx, i + 1, stop.actionType === 'WALK_TO');
        } finally {
          ctx.restore();
        }
      }
    } finally {
      ctx.restore();
    }
  }
}
