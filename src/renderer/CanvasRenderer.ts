import { inView } from './camera';
import { DizzyMotion } from './dizzyMotion';
import { drawTrail, FloorTrail } from './styleArt';
import { TaskFeedback } from './taskFeedback';
import { drawRoomFeatureAir, drawRoomFeatureFloor, drawRoomFeatureStation } from './roomFeatureArt';
import type { DizzyReaction } from './dizzyFace';
import { MAX_DPR, ROOM_FEATURES, WORLD_HEIGHT, WORLD_WIDTH } from '../data';
import type {
  CustomerParty,
  GameCanvasRenderer,
  GameEvent,
  GameState,
  RendererOverlayState,
  SeatColor,
  ViewportTransform,
} from '../types';
import {
  drawWaitress,
  drawPaparazzi,
  drawSlingshotProjectiles,
  drawStandingParty,
  walkingMembers,
  drawVipBossAttack,
} from './characterRenderer';
import {
  createEffectsPool,
  drawEffectsPool,
  drawHeartMeters,
  drawPowerOutageVignette,
  drawSelectionAndDragOverlays,
  drawSpeechBubbles,
  type EffectsPool,
  type EffectsPoolCounts,
  getEffectsPoolCounts,
  getTableShakeOffset,
  ingestGameEvents,
  resetEffectsPool,
  stepEffectsPool,
} from './effectsRenderer';
import {
  drawBoothComposite,
  drawDinerBackLayer,
  extendRoom,
  hasPatternFloor,
  drawDisabledStationOverlays,
  drawDishBinStation,
  drawFloorSpills,
  drawCleanupProgress,
  drawHelperBot,
  drawJukeboxStation,
  drawPodiumStation,
  drawRocketWarnings,
  isPartySeatedAtBooth,
} from './layoutRenderer';
import {
  lerpSeatVisual,
  resolveVenuePalette,
  type SeatVisualToken,
} from './palette';
import { getBackingStoreSize, isValidViewport } from './viewport';

interface SeatFadeState {
  from: SeatColor | null;
  to: SeatColor | null;
  progress: number;
}

// World units around each anchor, well past the largest pose, prop and shake.
const BOOTH_REACH = { x: 230, up: 230, down: 180 };
const PARTY_REACH = { x: 230, up: 210, down: 260 };
const WALKER_REACH = { x: 140, up: 210, down: 80 };

interface YSortItem {
  sortY: number;
  subOrder: number;
  draw: () => void;
}

const BOOTH_COLOR_FADE_DURATION_SEC = 0.25;

function safeReadCompositeOp(
  ctx: CanvasRenderingContext2D,
): GlobalCompositeOperation | null {
  try {
    const val = (
      ctx as CanvasRenderingContext2D & { globalCompositeOperation?: unknown }
    ).globalCompositeOperation;
    return typeof val === 'string' ? (val as GlobalCompositeOperation) : null;
  } catch {
    return null;
  }
}

function safeWriteCompositeOp(
  ctx: CanvasRenderingContext2D,
  value: GlobalCompositeOperation,
): boolean {
  try {
    (
      ctx as CanvasRenderingContext2D & { globalCompositeOperation?: unknown }
    ).globalCompositeOperation = value;
    return true;
  } catch {
    // Hostile or read-only Canvas2D host: degrade gracefully without throwing
    return false;
  }
}

/**
 * Single-pass Shift 14 Monochrome desaturation over the full backing store.
 * Avoids per-draw-call ctx.filter (which triggers ~500+ Skia offscreen saveLayers
 * and >5s/frame stalls in software-rasterized Chromium) in favor of ONE unclipped,
 * integer-aligned 'saturation' composite blit (~1-2ms, 60 FPS).
 */
function applyPowerOutageMonochromePass(
  ctx: CanvasRenderingContext2D,
  backingWidth: number,
  backingHeight: number,
): void {
  const prevComposite = safeReadCompositeOp(ctx);
  if (prevComposite === null) {
    return;
  }

  let wroteComposite = false;
  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    wroteComposite = safeWriteCompositeOp(ctx, 'saturation');
    // Guard against legacy/hostile hosts that silently ignore 'saturation' (retaining 'source-over'),
    // which would otherwise paint a solid opaque gray rectangle over the entire frame.
    if (wroteComposite && safeReadCompositeOp(ctx) === 'saturation') {
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, backingWidth, backingHeight);
    }
  } finally {
    ctx.restore();
    if (wroteComposite) {
      safeWriteCompositeOp(ctx, prevComposite);
    }
  }
}

/**
 * Original Dizzys Diner inked cel-shaded Canvas 2D renderer.
 * Implements frozen GameCanvasRenderer with zero GameState mutations and
 * strictly capped pooled VFX.
 */
export class CanvasRenderer implements GameCanvasRenderer {
  readonly taskFeedback = new TaskFeedback();
  private readonly faceMotion = new DizzyMotion();
  private readonly floorTrail = new FloorTrail();
  private reaction?: { kind: DizzyReaction; remaining: number };
  private readonly heartChanges = new Map<string, {units:number; start:number}>();
  private readonly effects: EffectsPool;
  private readonly tableColorFades = new Map<string, SeatFadeState[]>();
  private lastTimeMs: number | null = null;
  private lastSessionKey: string | null = null;

  constructor() {
    this.effects = createEffectsPool();
  }

  public pushEvents(events: readonly GameEvent[]): void {
    if (!events || events.length === 0) return;
    ingestGameEvents(this.effects, events);
    for (const event of events) {
      if (event.type === 'PARTY_WALKOUT') {
        this.reaction = { kind: 'walkout', remaining: 1.25 };
      } else if (event.type === 'CHECK_COLLECTED' && event.tipCoins > 0 && this.reaction?.kind !== 'walkout') {
        this.reaction = { kind: 'tip', remaining: .88 };
      }
    }
  }

  public resetEffects(): void {
    resetEffectsPool(this.effects);
    this.tableColorFades.clear();
    this.heartChanges.clear();
    this.taskFeedback.reset();
    this.reaction = undefined;
    this.faceMotion.reset();
    this.lastTimeMs = null;
    this.lastSessionKey = null;
  }

  /** Read-only diagnostic pool usage summary for verification and tests. */
  public getEffectsPoolCounts(): EffectsPoolCounts {
    return getEffectsPoolCounts(this.effects);
  }

  private updateBoothColorFades(
    state: GameState,
    dtSec: number,
  ): Map<string, SeatVisualToken[]> {
    const sessionKey = `${state.levelId}:${state.seed}`;
    if (this.lastSessionKey !== null && this.lastSessionKey !== sessionKey) {
      this.tableColorFades.clear();
      this.taskFeedback.reset();
      this.faceMotion.reset();
      this.reaction = undefined;
    }
    this.lastSessionKey = sessionKey;

    const resolved = new Map<string, SeatVisualToken[]>();
    const activeIds = new Set<string>();

    for (const table of state.tables) {
      activeIds.add(table.id);
      const seatCount = table.seatOffsets.length;
      let fades = this.tableColorFades.get(table.id);

      if (!fades || fades.length !== seatCount) {
        fades = Array.from({ length: seatCount }, (_, idx) => {
          const currentColor = table.tableColors[idx] ?? null;
          return { from: currentColor, to: currentColor, progress: 1 };
        });
        this.tableColorFades.set(table.id, fades);
      }

      const visuals: SeatVisualToken[] = [];
      for (let i = 0; i < seatCount; i++) {
        const targetColor = table.tableColors[i] ?? null;
        const entry = fades[i];
        if (entry.to !== targetColor) {
          entry.from = entry.to;
          entry.to = targetColor;
          entry.progress = 0;
        } else if (entry.progress < 1 && dtSec > 0) {
          entry.progress = Math.min(
            1,
            entry.progress + dtSec / BOOTH_COLOR_FADE_DURATION_SEC,
          );
        }
        visuals.push(lerpSeatVisual(entry.from, entry.to, entry.progress));
      }
      resolved.set(table.id, visuals);
    }

    for (const id of this.tableColorFades.keys()) {
      if (!activeIds.has(id)) {
        this.tableColorFades.delete(id);
      }
    }

    return resolved;
  }

  public render(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    vp: ViewportTransform,
    uiOverlayState: RendererOverlayState,
    timeMs: number,
  ): void {
    if (!isValidViewport(vp)) {
      return;
    }

    const safeTimeMs = Number.isFinite(timeMs)
      ? Math.max(0, timeMs)
      : (this.lastTimeMs ?? 0);
    const rawDt =
      this.lastTimeMs === null ? 0 : (safeTimeMs - this.lastTimeMs) / 1000;
    const dtSec = rawDt <= 0 ? 0 : Math.min(rawDt, 0.1);
    this.lastTimeMs = safeTimeMs;
    const timeSec = safeTimeMs / 1000;

    // Step local visual-only caches (never mutating GameState)
    stepEffectsPool(this.effects, dtSec);
    if (this.reaction) {
      this.reaction.remaining -= dtSec;
      if (this.reaction.remaining <= 0) this.reaction = undefined;
    }
    const boothSeatVisuals = this.updateBoothColorFades(state, dtSec);

    const palette = resolveVenuePalette(state.venueId, state.decor);
    const powerOutage = state.hazards.powerOutageActive;
    const showColorBadges = uiOverlayState.colorblindPatterns || powerOutage;
    const effectiveDpr = Math.min(MAX_DPR, vp.dpr);
    const backing = getBackingStoreSize(vp);

    ctx.save();
    try {
      // Pass 0: Clear full backing store with venue letterbox matte
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = palette.backdropMatte;
      ctx.fillRect(0, 0, backing.width, backing.height);

      // Passes 1..8a: Clipped 1280x720 virtual diner stage
      ctx.save();
      try {
        // A subpixel letterbox edge forces antialiased clipping on every
        // draw. Snap only the outer scissor to backing pixels, leaving the
        // projection shared with hit testing unrounded.
        const x = effectiveDpr * vp.offsetX;
        const y = effectiveDpr * vp.offsetY;
        const scale = effectiveDpr * vp.scale;
        if (x > 0 || y > 0 || x + WORLD_WIDTH * scale < backing.width || y + WORLD_HEIGHT * scale < backing.height) {
          extendRoom(ctx, state.venueId, x, y, scale * WORLD_WIDTH, scale * WORLD_HEIGHT, backing.width, backing.height,
            hasPatternFloor(state) ? palette : undefined);
        }
        ctx.beginPath();
        ctx.rect(Math.floor(x), Math.floor(y),
          Math.ceil(x + scale * WORLD_WIDTH) - Math.floor(x),
          Math.ceil(y + scale * WORLD_HEIGHT) - Math.floor(y));
        ctx.clip();
        ctx.setTransform(scale, 0, 0, scale, x, y);

        // Pass 1 & 2: Architecture, Kitchen Pass, Stove Burners, Chef Bram, Pass Counter & Back Stations
        // On a phone held sideways the status bar cuts the sign's lettering in half.
        const signCovered = vp.cssWidth > vp.cssHeight && vp.cssHeight <= 480 &&
          vp.scale < .85 && vp.offsetY + 83 * vp.scale < 44;
        drawDinerBackLayer(
          ctx,
          state,
          palette,
          safeTimeMs,
          this.effects.bellPulseTimer,
          !signCovered,
        );

        // Pass 3: Floor Hazards (Spills strictly below feet/booths)
        drawRoomFeatureFloor(ctx, state, timeSec);
        drawFloorSpills(ctx, state.hazards.spills, palette, safeTimeMs, state.tables);

        // Pass 4: Y-Sorted Dynamic Entities (Zero Z-Fighting & Zero Clipping)
        const partyById = new Map<string, CustomerParty>();
        for (const party of state.parties) {
          partyById.set(party.id, party);
        }

        const drawList: YSortItem[] = [];

        // Jukebox
        drawList.push({
          sortY: state.stations.jukebox.pos.y + 28,
          subOrder: 10,
          draw: () =>
            drawJukeboxStation(ctx, state.stations.jukebox, palette, safeTimeMs),
        });

        // Host Podium
        drawList.push({
          sortY: state.stations.podium.pos.y + 26,
          subOrder: 10,
          draw: () =>
            drawPodiumStation(ctx, state.stations.podium, palette, safeTimeMs),
        });

        // Dish Bin
        drawList.push({
          sortY: state.stations.dishBin.pos.y + 28,
          subOrder: 10,
          draw: () =>
            drawDishBinStation(ctx, state.stations.dishBin, palette, safeTimeMs),
        });

        const featurePos = state.roomFeature && ROOM_FEATURES[state.venueId]?.pos;
        if (featurePos) {
          drawList.push({ sortY: featurePos.y + 40, subOrder: 10, draw: () => drawRoomFeatureStation(ctx, state, timeSec) });
        }

        // Dining Booths + Seated Parties + Tabletop Content
        for (const table of state.tables) {
          if (!inView(vp, table.pos, BOOTH_REACH)) continue;
          const seatedParty =
            table.occupiedByPartyId !== null
              ? partyById.get(table.occupiedByPartyId) ?? null
              : null;
          const shakeOffset = getTableShakeOffset(this.effects, table.id, timeSec);
          const seatColors = boothSeatVisuals.get(table.id);
          drawList.push({
            sortY: table.pos.y + table.size.height * 0.35,
            subOrder: 20,
            draw: () =>
              drawBoothComposite(
                ctx,
                table,
                seatedParty,
                palette,
                state.upgrades.plush_booths,
                seatColors,
                showColorBadges,
                powerOutage,
                shakeOffset,
                safeTimeMs,
              ),
          });
        }

        // Unseated / Queue / Walking / Escaping / Leaving Parties
        for (const party of state.parties) {
          if (isPartySeatedAtBooth(party)) continue;
          if (party.walk) {
            const tableId = party.assignedTableId ?? party.walk.departingFrom;
            const table = state.tables.find(t => t.id === tableId);
            for (const walker of walkingMembers(party, table)) {
              if (!inView(vp, walker, WALKER_REACH)) continue;
              drawList.push({
                sortY: walker.y, subOrder: 30,
                draw: () => drawStandingParty(ctx, party, timeSec, {
                  walker, showColorBadges, monochrome: powerOutage,
                }),
              });
            }
            continue;
          }
          if (!inView(vp, party.pos, PARTY_REACH)) continue;
          drawList.push({
            sortY: party.pos.y + 22,
            subOrder: 30,
            draw: () =>
              drawStandingParty(ctx, party, timeSec, {
                destination: party.assignedTableId ? state.tables.find(t => t.id === party.assignedTableId) : undefined,
                showColorBadges,
                monochrome: powerOutage,
              }),
          });
        }

        // Venue Helper Bot (Moppo / Swabbo / Divert-O)
        const helper = state.stations.helper;
        if (helper && helper.owned) {
          drawList.push({
            sortY: helper.pos.y + 16,
            subOrder: 35,
            draw: () => drawHelperBot(ctx, helper, safeTimeMs, state.hazards.spills.some(s => s.id === helper.targetHazardId)),
          });
        }

        // Trails lie on the floor, under every table and guest.
        const trail = state.waitress.outfit?.style?.trail;
        if (trail) {
          const steps = this.floorTrail.follow(state.waitress.pos, timeSec);
          drawList.push({ sortY: -Infinity, subOrder: 0, draw: () => drawTrail(ctx, trail, steps, timeSec) });
        }

        // Dizzy stands at the same floor depth as the guests.
        drawList.push({
          sortY:
            state.waitress.isVaulting || state.waitress.animState === 'vault'
              ? 9999
              : state.waitress.pos.y + 20,
          subOrder: 40,
          draw: () => drawWaitress(ctx, state.waitress, timeSec, this.reaction?.kind, this.faceMotion),
        });

        // Paparazzi photographers
        for (const pap of state.hazards.paparazzi) {
          if (pap.tapsRemaining <= 0) continue;
          drawList.push({
            sortY: pap.pos.y + 18,
            subOrder: 45,
            draw: () => drawPaparazzi(ctx, pap, timeSec),
          });
        }

        drawList.sort((a, b) => a.sortY - b.sortY || a.subOrder - b.subOrder);
        for (const item of drawList) {
          item.draw();
        }

        drawRoomFeatureAir(ctx, state);
        drawCleanupProgress(ctx, state, safeTimeMs);

        // Pass 5: Airborne Dishes, Rocket Warnings, VIP Boss Attacks & Bombed Station Lockdowns
        drawSlingshotProjectiles(ctx, state.kitchen, timeSec);
        drawRocketWarnings(ctx, state.hazards.rocketWarnings, safeTimeMs);
        for (const atk of state.hazards.bossAttacks) {
          drawVipBossAttack(ctx, atk, timeSec);
        }
        drawDisabledStationOverlays(ctx, state, safeTimeMs);

        // Pass 6: Diegetic Overlays (Selection/Drag Ghost, Heart Meters, Speech Bubbles)
        drawSelectionAndDragOverlays(
          ctx,
          state,
          uiOverlayState,
          timeSec,
          showColorBadges,
        );
        drawHeartMeters(ctx, state, timeSec, this.heartChanges);
        drawSpeechBubbles(ctx, state, timeSec, vp.scale);
        this.taskFeedback.draw(ctx, state, vp, dtSec);

        // Pass 7: Pooled Juice VFX (Shockwaves, Particles, Flying Coins, Popups, Banners)
        drawEffectsPool(ctx, this.effects, timeSec);

        // Pass 8a: Atmospheric Shift 14 power-outage lantern vignette (pre-desaturation)
        if (powerOutage) {
          drawPowerOutageVignette(ctx, state.waitress.pos);
        }
      } finally {
        ctx.restore();
      }

      // Pass 8b: Single-pass unclipped monochrome desaturation over full backing store
      if (powerOutage) {
        applyPowerOutageMonochromePass(ctx, backing.width, backing.height);
      }
    } finally {
      ctx.restore();
    }
  }
}
