import { createLayerCanvas, onLayerReset } from './canvasLayers';
import { evaluateSeatingPreview } from '../engine/customers';
import { checkSpecial } from '../engine/scoring';
import { boothFooterY, boothPrompts, complaintPosition, matchBadgeY, lineMember, lineOffset, lineWidth, seatAnchor } from './figureLayout';
import { drawBeachFind } from './beachArt';
import { drawTumbleweed } from './tumbleweedArt';
import { drawNapkin } from './layoutRenderer';
import { artwork, sprite } from './art';
import {
  GUS_CHAT_DURATION_SEC,
  HUD_SAFE_TOP_Y,
  INK_DEEP,
  INK_PRIMARY,
  SEAT_COLOR_TOKENS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../data';
import type {
  ActionRejectReason,
  GameEvent,
  GameState,
  PartyState,
  RendererOverlayState,
  TableState,
  Vec2,
} from '../types';
import {
  drawDragPartyGhost,
  resolvePartyMoodFlags,
} from './characterRenderer';
import {
  clamp,
  clampAlpha,
  drawCoffeeMug,
  drawDishIllustration,
  drawTicketSlip,
  drawInkedRoundedRect,
  safeNum,
  traceRoundedRectPath,
  traceStarPath,
} from './palette';

// ============================================================================
// Strictly Capped Pooled VFX System (Zero Unbounded Allocation)
// ============================================================================

export const MAX_PARTICLES = 96;
export const MAX_POPUPS = 24;
export const MAX_FLYING_COINS = 32;
export const MAX_SHOCKWAVES = 16;
export const MAX_BANNERS = 3;

const HUD_COIN_TARGET: Vec2 = { x: 180, y: 32 };

export type ParticleKind =
  | 'star'
  | 'heart'
  | 'spark'
  | 'smoke'
  | 'bubble'
  | 'note'
  | 'paper'
  | 'droplet'
  | 'splinter';

export interface PooledParticle {
  active: boolean;
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  rotation: number;
  vRot: number;
}

export interface PooledPopup {
  active: boolean;
  text: string;
  x: number;
  y: number;
  vy: number;
  color: string;
  bgColor: string | null;
  scale: number;
  life: number;
  maxLife: number;
}

export interface PooledFlyingCoin {
  active: boolean;
  startX: number;
  startY: number;
  ctrlX: number;
  ctrlY: number;
  endX: number;
  endY: number;
  elapsed: number;
  duration: number;
  delay: number;
}

export interface PooledShockwave {
  active: boolean;
  x: number;
  y: number;
  startRadius: number;
  endRadius: number;
  color: string;
  lineWidth: number;
  life: number;
  maxLife: number;
}

export interface PooledBanner {
  active: boolean;
  text: string;
  subtext: string;
  bgColor: string;
  borderColor: string;
  textColor: string;
  priority: number;
  life: number;
  maxLife: number;
}

export interface TableShakeEntry {
  remaining: number;
  duration: number;
  intensity: number;
}

export interface EffectsPool {
  particles: PooledParticle[];
  popups: PooledPopup[];
  flyingCoins: PooledFlyingCoin[];
  shockwaves: PooledShockwave[];
  banners: PooledBanner[];
  tableShakes: Map<string, TableShakeEntry>;
  bellPulseTimer: number;
  /** Deterministic visual-only PRNG cursor so VFX never touch Math.random or GameState.rngState. */
  visualSeq: number;
}

export interface EffectsPoolCounts {
  particles: number;
  popups: number;
  flyingCoins: number;
  shockwaves: number;
  banners: number;
  tableShakes: number;
}

function nextVisualUnit(pool: EffectsPool): number {
  pool.visualSeq = (pool.visualSeq * 1664525 + 1013904223) >>> 0;
  return pool.visualSeq / 0x100000000;
}

export function createEffectsPool(): EffectsPool {
  const particles: PooledParticle[] = Array.from({ length: MAX_PARTICLES }, () => ({
    active: false,
    kind: 'star',
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    gravity: 0,
    size: 5,
    color: '#FFE066',
    life: 0,
    maxLife: 1,
    rotation: 0,
    vRot: 0,
  }));

  const popups: PooledPopup[] = Array.from({ length: MAX_POPUPS }, () => ({
    active: false,
    text: '',
    x: 0,
    y: 0,
    vy: -40,
    color: '#FFE066',
    bgColor: null,
    scale: 1,
    life: 0,
    maxLife: 1,
  }));

  const flyingCoins: PooledFlyingCoin[] = Array.from(
    { length: MAX_FLYING_COINS },
    () => ({
      active: false,
      startX: 0,
      startY: 0,
      ctrlX: 0,
      ctrlY: 0,
      endX: HUD_COIN_TARGET.x,
      endY: HUD_COIN_TARGET.y,
      elapsed: 0,
      duration: 0.65,
      delay: 0,
    }),
  );

  const shockwaves: PooledShockwave[] = Array.from(
    { length: MAX_SHOCKWAVES },
    () => ({
      active: false,
      x: 0,
      y: 0,
      startRadius: 8,
      endRadius: 48,
      color: '#FFE066',
      lineWidth: 3,
      life: 0,
      maxLife: 0.45,
    }),
  );

  const banners: PooledBanner[] = Array.from({ length: MAX_BANNERS }, () => ({
    active: false,
    text: '',
    subtext: '',
    bgColor: '#FFB703',
    borderColor: '#FFFDF7',
    textColor: INK_PRIMARY,
    priority: 1,
    life: 0,
    maxLife: 1.4,
  }));

  return {
    particles,
    popups,
    flyingCoins,
    shockwaves,
    banners,
    tableShakes: new Map<string, TableShakeEntry>(),
    bellPulseTimer: 0,
    visualSeq: 0x51a7c3d9,
  };
}

export function resetEffectsPool(pool: EffectsPool): void {
  for (const p of pool.particles) p.active = false;
  for (const p of pool.popups) p.active = false;
  for (const c of pool.flyingCoins) c.active = false;
  for (const s of pool.shockwaves) s.active = false;
  for (const b of pool.banners) b.active = false;
  pool.tableShakes.clear();
  pool.bellPulseTimer = 0;
}

export function getEffectsPoolCounts(pool: EffectsPool): EffectsPoolCounts {
  let particles = 0;
  for (const p of pool.particles) if (p.active) particles++;
  let popups = 0;
  for (const p of pool.popups) if (p.active) popups++;
  let flyingCoins = 0;
  for (const c of pool.flyingCoins) if (c.active) flyingCoins++;
  let shockwaves = 0;
  for (const s of pool.shockwaves) if (s.active) shockwaves++;
  let banners = 0;
  for (const b of pool.banners) if (b.active) banners++;
  return {
    particles,
    popups,
    flyingCoins,
    shockwaves,
    banners,
    tableShakes: pool.tableShakes.size,
  };
}

function allocParticle(pool: EffectsPool): PooledParticle {
  let victim = pool.particles[0];
  let lowestRatio = Number.POSITIVE_INFINITY;
  for (const slot of pool.particles) {
    if (!slot.active) return slot;
    const ratio = slot.maxLife > 0 ? slot.life / slot.maxLife : 0;
    if (ratio < lowestRatio) {
      lowestRatio = ratio;
      victim = slot;
    }
  }
  return victim;
}

function spawnParticleBurst(
  pool: EffectsPool,
  x: number,
  y: number,
  count: number,
  kind: ParticleKind,
  colors: readonly string[],
  opts?: {
    speedMin?: number;
    speedMax?: number;
    gravity?: number;
    size?: number;
    life?: number;
    upwardBias?: number;
  },
): void {
  const sx = safeNum(x, WORLD_WIDTH / 2);
  const sy = safeNum(y, WORLD_HEIGHT / 2);
  const speedMin = opts?.speedMin ?? 32;
  const speedMax = opts?.speedMax ?? 105;
  const gravity = opts?.gravity ?? 120;
  const size = opts?.size ?? 5.5;
  const maxLife = opts?.life ?? 0.65;
  const upwardBias = opts?.upwardBias ?? -55;

  for (let i = 0; i < count; i++) {
    const slot = allocParticle(pool);
    const angle = (i / Math.max(1, count)) * Math.PI * 2 + nextVisualUnit(pool) * 0.7;
    const speed = speedMin + nextVisualUnit(pool) * (speedMax - speedMin);
    slot.active = true;
    slot.kind = kind;
    slot.x = sx + (nextVisualUnit(pool) - 0.5) * 14;
    slot.y = sy + (nextVisualUnit(pool) - 0.5) * 10;
    slot.vx = Math.cos(angle) * speed;
    slot.vy = Math.sin(angle) * speed + upwardBias;
    slot.gravity = gravity;
    slot.size = size * (0.8 + nextVisualUnit(pool) * 0.45);
    slot.color = colors[i % colors.length];
    slot.maxLife = maxLife * (0.8 + nextVisualUnit(pool) * 0.35);
    slot.life = slot.maxLife;
    slot.rotation = nextVisualUnit(pool) * Math.PI * 2;
    slot.vRot = (nextVisualUnit(pool) - 0.5) * 8;
  }
}

const HEART_GAIN = '+♥';
/** How far a popup swells as it appears. */
const POPUP_BOUNCE = .2;

export function popupWidth(text: string): number {
  return Math.max(66, text.length * 9.6 + 18);
}

function spawnPopup(
  pool: EffectsPool,
  text: string,
  x: number,
  y: number,
  color: string,
  opts?: { bgColor?: string | null; scale?: number; life?: number },
): void {
  let victim = pool.popups[0];
  let lowestLife = Number.POSITIVE_INFINITY;
  for (const slot of pool.popups) {
    if (!slot.active) {
      victim = slot;
      break;
    }
    if (slot.life < lowestLife) {
      lowestLife = slot.life;
      victim = slot;
    }
  }
  victim.active = true;
  victim.text = text;
  // A long message by the door needs more room than a short one.
  const reach = Math.max(68, popupWidth(text) / 2 * (opts?.scale ?? 1) * (1 + POPUP_BOUNCE) + 4);
  victim.x = clamp(safeNum(x, WORLD_WIDTH / 2), reach, WORLD_WIDTH - reach);
  victim.y = clamp(safeNum(y, WORLD_HEIGHT / 2), HUD_SAFE_TOP_Y + 24, WORLD_HEIGHT - 24);
  victim.vy = -44;
  victim.color = color;
  victim.bgColor = opts?.bgColor ?? null;
  victim.scale = opts?.scale ?? 1;
  victim.maxLife = opts?.life ?? 1.05;
  victim.life = victim.maxLife;
}

function spawnFlyingCoins(
  pool: EffectsPool,
  fromX: number,
  fromY: number,
  count: number,
): void {
  const sx = safeNum(fromX, WORLD_WIDTH / 2);
  const sy = safeNum(fromY, WORLD_HEIGHT / 2);
  const clampedCount = clamp(Math.round(count), 1, 8);
  for (let i = 0; i < clampedCount; i++) {
    let victim = pool.flyingCoins[0];
    let highestElapsed = -1;
    for (const slot of pool.flyingCoins) {
      if (!slot.active) {
        victim = slot;
        break;
      }
      if (slot.elapsed > highestElapsed) {
        highestElapsed = slot.elapsed;
        victim = slot;
      }
    }
    victim.active = true;
    victim.startX = sx + (i - (clampedCount - 1) / 2) * 8;
    victim.startY = sy;
    victim.ctrlX = (sx + HUD_COIN_TARGET.x) * 0.5 + (nextVisualUnit(pool) - 0.5) * 140;
    victim.ctrlY = Math.min(sy, HUD_COIN_TARGET.y) - 80 - nextVisualUnit(pool) * 60;
    victim.endX = HUD_COIN_TARGET.x;
    victim.endY = HUD_COIN_TARGET.y;
    victim.elapsed = 0;
    victim.duration = 0.62 + nextVisualUnit(pool) * 0.14;
    victim.delay = i * 0.055;
  }
}

export function spawnShockwave(
  pool: EffectsPool,
  x: number,
  y: number,
  color: string,
  opts?: { startRadius?: number; endRadius?: number; lineWidth?: number; life?: number },
): void {
  let victim = pool.shockwaves[0];
  let lowestLife = Number.POSITIVE_INFINITY;
  for (const slot of pool.shockwaves) {
    if (!slot.active) {
      victim = slot;
      break;
    }
    if (slot.life < lowestLife) {
      lowestLife = slot.life;
      victim = slot;
    }
  }
  victim.active = true;
  victim.x = safeNum(x, WORLD_WIDTH / 2);
  victim.y = safeNum(y, WORLD_HEIGHT / 2);
  victim.startRadius = opts?.startRadius ?? 10;
  victim.endRadius = opts?.endRadius ?? 54;
  victim.color = color;
  victim.lineWidth = opts?.lineWidth ?? 3.5;
  victim.maxLife = opts?.life ?? 0.42;
  victim.life = victim.maxLife;
}

function spawnBanner(
  pool: EffectsPool,
  text: string,
  subtext: string,
  bgColor: string,
  borderColor: string,
  textColor: string,
  priority = 1,
  life = 1.45,
): void {
  let victim = pool.banners[0];
  let worstScore = Number.POSITIVE_INFINITY;
  for (const slot of pool.banners) {
    if (!slot.active) {
      victim = slot;
      break;
    }
    const score = slot.priority * 10 + slot.life;
    if (score < worstScore) {
      worstScore = score;
      victim = slot;
    }
  }
  victim.active = true;
  victim.text = text;
  victim.subtext = subtext;
  victim.bgColor = bgColor;
  victim.borderColor = borderColor;
  victim.textColor = textColor;
  victim.priority = priority;
  victim.maxLife = life;
  victim.life = life;
}

function triggerTableShake(
  pool: EffectsPool,
  tableId: string,
  duration = 0.28,
  intensity = 6,
): void {
  if (!tableId) return;
  if (pool.tableShakes.size >= 12 && !pool.tableShakes.has(tableId)) {
    const firstKey = pool.tableShakes.keys().next().value;
    if (firstKey !== undefined) pool.tableShakes.delete(firstKey);
  }
  pool.tableShakes.set(tableId, { remaining: duration, duration, intensity });
}

/**
 * Exhaustive 34/34 GameEvent handler driving strictly capped pooled VFX.
 */
export function ingestGameEvents(
  pool: EffectsPool,
  events: readonly GameEvent[],
): void {
  for (const ev of events) {
    switch (ev.type) {
      case 'PARTY_ARRIVED': {
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 16, 4, 'star', [
          '#FFF8E7',
          '#FFE066',
        ], { speedMax: 55, gravity: 40, size: 4.5, life: 0.45 });
        break;
      }

      case 'PARTY_SEATED': {
        const tok = SEAT_COLOR_TOKENS[ev.color];
        if (ev.matchedSeats > 0) {
          spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 12, 10, 'star', [
            tok.fill,
            tok.highlight,
            '#FFE066',
          ], { speedMax: 130, gravity: 150, size: 6.5, life: 0.72 });
          for(let k=1;k<=7;k++) {
            spawnParticleBurst(pool, ev.pos.x - k * 17, ev.pos.y + 31 + Math.sin(k * .72) * 11,
              2, 'star', [tok.fill,'#fff8c9'], {speedMax:20, gravity:-12,size:6,life:.85});
          }
          spawnShockwave(pool, ev.pos.x, ev.pos.y, tok.fill, {
            endRadius: 72,
            lineWidth: 4.5,
          });
          spawnPopup(
            pool,
            ev.colorStreak === 1 ? `MATCH +${ev.colorBonus}` : `×${ev.colorStreak}  +${ev.colorBonus}`,
            ev.pos.x,
            ev.pos.y - 34,
            '#FFE066',
            { bgColor: tok.fill, scale: 1.05, life: 1.15 },
          );
          if (ev.colorStreak >= 3) {
            spawnBanner(
              pool,
              `COLOR CHAIN x${ev.colorStreak}!`,
              `+$${ev.colorBonus} BONUS`,
              tok.fill,
              '#FFE066',
              '#FFFDF7',
              2,
            );
          }
        } else {
          spawnParticleBurst(pool, ev.pos.x, ev.pos.y, 4, 'smoke', [
            '#FFF8E7',
            '#E8D9C5',
          ], { speedMax: 50, gravity: 20, size: 4.5, life: 0.4 });
        }
        break;
      }

      case 'ORDER_TAKEN': {
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 18, 4, 'paper', [
          '#FFFDF7',
          '#60A5FA',
        ], { speedMax: 70, gravity: 90, size: 4.5, life: 0.5 });
        spawnPopup(
          pool,
          `+$${ev.points}`,
          ev.pos.x,
          ev.pos.y - 26,
          ev.chainStreak >= 2 ? '#FFE066' : '#FFFDF7',
        );
        if (ev.chainStreak >= 2) {
          spawnBanner(
            pool,
            `ORDER CHAIN x${ev.chainStreak}!`,
            `+$${ev.points}`,
            '#2577E8',
            '#FFE066',
            '#FFFDF7',
            2,
          );
        }
        break;
      }

      case 'TICKETS_DROPPED': {
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 8, 5, 'paper', [
          '#FFFDF7',
          '#FFE066',
        ], { speedMax: 85, gravity: 110, size: 5, life: 0.52 });
        spawnShockwave(pool, ev.pos.x, ev.pos.y - 8, '#D9E2E6', {
          endRadius: 36,
          life: 0.35,
        });
        break;
      }

      case 'COOK_STARTED': {
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 8, 5, 'smoke', [
          '#FFFDF7',
          '#FF7043',
          '#FFE066',
        ], { speedMax: 55, gravity: -45, size: 5.2, life: 0.62 });
        break;
      }

      case 'DISH_READY': {
        pool.bellPulseTimer = 0.55;
        spawnShockwave(pool, 392, 164, '#FFE066', {
          startRadius: 8,
          endRadius: 44,
          life: 0.45,
        });
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 8, 4, 'star', [
          '#FFE066',
          '#FFFDF7',
        ], { speedMax: 65, gravity: -30, size: 5, life: 0.52 });
        break;
      }

      case 'SLINGSHOT_LAUNCH': {
        spawnShockwave(pool, ev.fromPos.x, ev.fromPos.y, '#FFB703', {
          endRadius: 48,
          life: 0.35,
        });
        spawnParticleBurst(pool, ev.fromPos.x, ev.fromPos.y, 6, 'star', [
          '#FFE066',
          '#E63946',
          '#FFFDF7',
        ], { speedMax: 115, gravity: 80, size: 5.5, life: 0.5 });
        break;
      }

      case 'DISH_SERVED': {
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 16, 6, 'star', [
          '#FFE066',
          '#FFFDF7',
          '#4ADE80',
        ], { speedMax: 90, gravity: 60, size: 5.5, life: 0.6 });
        spawnPopup(pool, `+$${ev.points}`, ev.pos.x, ev.pos.y - 26, '#FFE066');
        if (ev.chainStreak >= 2) {
          spawnBanner(
            pool,
            `SERVE COMBO x${ev.chainStreak}!`,
            `+$${ev.points}`,
            '#2EB85C',
            '#FFE066',
            '#FFFDF7',
            2,
          );
        }
        break;
      }

      case 'SNACK_OR_COFFEE_ORDER_SERVED': {
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 16, 6, 'heart', [
          '#FF758F',
          '#FFE066',
        ], { speedMax: 85, gravity: -20, size: 6, life: 0.65 });
        spawnPopup(pool, `+$${ev.points}`, ev.pos.x, ev.pos.y - 28, '#FFE066');
        if (ev.chainStreak >= 2) {
          spawnBanner(
            pool,
            `DRINK COMBO x${ev.chainStreak}!`,
            `+$${ev.points}`,
            '#9B4DCA',
            '#FFE066',
            '#FFFDF7',
            2,
          );
        }
        break;
      }

      case 'PARTY_FINISHED_EATING': {
        if (ev.nextState === 'JINX_ESCAPING') {
          spawnShockwave(pool, ev.pos.x, ev.pos.y, '#E63946', {
            endRadius: 68,
            lineWidth: 4.5,
          });
          spawnPopup(pool, 'CATCH JINX!', ev.pos.x, ev.pos.y - 34, '#FFFDF7', {
            bgColor: '#E63946',
            scale: 1.08,
            life: 1.1,
          });
        } else {
          spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 14, 4, 'star', [
            '#FFE066',
            '#4ADE80',
          ], { speedMax: 60, gravity: 40, size: 5, life: 0.5 });
        }
        break;
      }

      case 'CHECK_COLLECTED': {
        const coinCount = clamp(Math.ceil(ev.tipCoins / 4), 3, 6);
        spawnFlyingCoins(pool, ev.pos.x, ev.pos.y - 10, coinCount);
        spawnShockwave(pool, ev.pos.x, ev.pos.y, '#2EB85C', { endRadius: 56 });
        spawnPopup(
          pool,
          ev.extraTip ? `★ +$${ev.points}` : `+$${ev.points}`,
          ev.pos.x,
          ev.pos.y - 28,
          ev.extraTip ? '#FFE066' : '#4ADE80',
          { scale: 1.08, bgColor: ev.extraTip ? INK_PRIMARY : null },
        );
        if (ev.chainStreak >= 2) {
          spawnBanner(
            pool,
            `CHECK COMBO x${ev.chainStreak}!`,
            `+$${ev.points}`,
            '#FFB703',
            '#FFFDF7',
            INK_PRIMARY,
            2,
          );
        }
        break;
      }

      case 'DISHES_CLEARED': {
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 10, 5, 'star', [
          '#72F5E8',
          '#FFFDF7',
        ], { speedMax: 85, gravity: 40, size: 5.5, life: 0.58 });
        spawnPopup(pool, `+$${ev.points}`, ev.pos.x, ev.pos.y - 24, '#72F5E8');
        if (ev.chainStreak >= 2) {
          spawnBanner(
            pool,
            `BUS COMBO x${ev.chainStreak}!`,
            `+$${ev.points}`,
            '#1FA2A8',
            '#FFE066',
            '#FFFDF7',
            2,
          );
        }
        break;
      }

      case 'DISHES_BINNED': {
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 10, 5, 'spark', [
          '#E6EEF2',
          '#FFFDF7',
        ], { speedMax: 90, gravity: 150, size: 4.5, life: 0.45 });
        spawnShockwave(pool, ev.pos.x, ev.pos.y - 10, '#D9E2E6', {
          endRadius: 38,
          life: 0.32,
        });
        break;
      }

      case 'SOOTHE_COFFEE':
      case 'SOOTHE_MENU': {
        const menu = ev.type === 'SOOTHE_MENU';
        const cured = menu && ev.curedMopsy;
        if (cured) {
          spawnShockwave(pool, ev.pos.x, ev.pos.y - 14, '#60A5FA', { endRadius: 58 });
        }
        // The meter shows how much patience was restored. Keep the feedback
        // clear of faces and never print a fractional simulation value.
        if (ev.heartsRestored > 0 || cured) {
          spawnPopup(pool, HEART_GAIN, ev.pos.x + (menu ? 32 : 0),
            ev.pos.y - (menu ? 87 : 39), '#FF4267', { life: 0.85 });
        }
        if (menu) {
          spawnPopup(pool, 'Choosing early!', ev.pos.x, ev.pos.y - 108, '#FFE066', { bgColor: INK_PRIMARY, life: 1.3 });
        }
        break;
      }

      case 'JUKEBOX_PLAYED': {
        if (ev.singalong) spawnPopup(pool, 'Sing-along! +♥', ev.pos.x, ev.pos.y + 24, '#FFE066',
          { bgColor: INK_PRIMARY, life: 1.3 });
        spawnShockwave(pool, ev.pos.x, ev.pos.y, '#FFB703', {
          endRadius: 95,
          lineWidth: 4,
          life: 0.65,
        });
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 12, 8, 'note', [
          '#FFE066',
          '#4BCAD0',
          '#FF758F',
        ], { speedMax: 110, gravity: -20, size: 7, life: 0.82 });
        if (ev.annoyedPartyIds.length > 0) {
          spawnParticleBurst(pool, ev.pos.x - 45, ev.pos.y + 40, 4, 'spark', [
            '#9B4DCA',
            '#C98AF0',
          ], { speedMax: 65, gravity: 20, size: 5.5, life: 0.55 });
        }
        break;
      }

      case 'PARTY_CRITICAL': {
        spawnShockwave(pool, ev.pos.x, ev.pos.y - 12, '#E63946', {
          endRadius: ev.flamingEyes ? 58 : 42,
          lineWidth: 3.5,
        });
        if (ev.flamingEyes) {
          spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 24, 6, 'smoke', [
            '#FF5722',
            '#FFE066',
            '#FFFDF7',
          ], { speedMax: 85, gravity: -55, size: 6, life: 0.6 });
        }
        break;
      }

      case 'PARTY_WALKOUT': {
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 14, 8, 'smoke', [
          '#E63946',
          '#4A3B38',
          '#2B1D17',
        ], { speedMax: 95, gravity: 30, size: 7, life: 0.75 });
        spawnShockwave(pool, ev.pos.x, ev.pos.y - 10, '#E63946', {
          endRadius: 64,
          lineWidth: 4,
        });
        const label =
          ev.reason === 'jinx_escaped'
            ? `ESCAPED! -$${Math.abs(ev.penalty)}`
            : `WALKOUT! -$${Math.abs(ev.penalty)}`;
        spawnPopup(pool, label, ev.pos.x, ev.pos.y - 36, '#FFFDF7', {
          bgColor: '#E63946',
          scale: 1.06,
          life: 1.25,
        });
        break;
      }

      case 'JINX_CAUGHT': {
        spawnShockwave(pool, ev.pos.x, ev.pos.y, '#2EB85C', {
          endRadius: 68,
          lineWidth: 4.5,
        });
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 12, 8, 'star', [
          '#FFE066',
          '#2EB85C',
          '#FFFDF7',
        ], { speedMax: 120, gravity: 110, size: 6.5, life: 0.72 });
        spawnFlyingCoins(pool, ev.pos.x, ev.pos.y - 8, Math.max(3, Math.min(5, Math.ceil(ev.tipCoins / 3))));
        spawnPopup(pool, `CAUGHT! +$${ev.points}`, ev.pos.x, ev.pos.y - 34, '#FFFDF7', {
          bgColor: '#2EB85C',
          scale: 1.08,
          life: 1.15,
        });
        break;
      }

      case 'SPILL_SPAWNED': {
        if (ev.kind === 'trash' || ev.kind === 'food') break;
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y, 6, 'droplet', [
          '#8B5A2B',
          '#78D6C6',
          '#C39BFF',
        ], { speedMax: 85, gravity: 180, size: 5, life: 0.5 });
        break;
      }

      case 'SPILL_CLEANED': {
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 4, 7, 'bubble', [
          '#72F5E8',
          '#BAE6FD',
          '#FFFDF7',
        ], { speedMax: 90, gravity: -35, size: 5.5, life: 0.65 });
        spawnShockwave(pool, ev.pos.x, ev.pos.y, '#72F5E8', { endRadius: 48 });
        spawnPopup(
          pool,
          ev.points > 0 ? `+$${ev.points}` : 'CLEANED!',
          ev.pos.x,
          ev.pos.y - 20,
          '#72F5E8',
        );
        break;
      }

      case 'ROOM_FEATURE': {
        if (ev.phase === 'ready') break;
        if (ev.phase === 'bonus') {
          spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 10, 9, 'star', ['#FFE066', '#FF9FB6', '#FFFDF7'],
            { speedMax: 130, gravity: 50, size: 7, life: .8 });
          spawnPopup(pool, 'STAR SERVICE! +$' + ev.points, ev.pos.x, ev.pos.y - 52, '#FFE066', { bgColor: INK_PRIMARY, life: 1.3 });
        } else if (ev.feature === 'piano') {
          spawnPopup(pool, 'Hoedown! +♥', ev.pos.x - 30, ev.pos.y - 60, '#FFE066', { bgColor: INK_PRIMARY, life: 1.4 });
          spawnShockwave(pool, ev.pos.x, ev.pos.y, '#FFB703', { endRadius: 120, lineWidth: 4, life: .7 });
        } else if (ev.feature === 'fire') {
          spawnParticleBurst(pool, ev.pos.x, ev.pos.y + 20, 8, 'spark', ['#FFB703', '#FF7A2F', '#FFE066'],
            { speedMax: 90, gravity: -40, size: 5.5, life: .8 });
        }
        break;
      }

      case 'ROCKET_WARNING': {
        spawnShockwave(pool, ev.pos.x, ev.pos.y, '#FF5722', {
          startRadius: 16,
          endRadius: 72,
          lineWidth: 4.5,
          life: 0.55,
        });
        break;
      }

      case 'ROCKET_SHIELDED': {
        spawnShockwave(pool, ev.pos.x, ev.pos.y, '#72F5E8', {
          endRadius: 76,
          lineWidth: 4.5,
        });
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 10, 8, 'star', [
          '#72F5E8',
          '#2EC4B6',
          '#FFE066',
        ], { speedMax: 120, gravity: 60, size: 6, life: 0.65 });
        spawnPopup(
          pool,
          ev.points > 0 ? `SHIELDED! +$${ev.points}` : 'SHIELDED!',
          ev.pos.x,
          ev.pos.y - 32,
          '#FFFDF7',
          { bgColor: '#1FA2A8', life: 1.05 },
        );
        break;
      }

      case 'ROCKET_HIT': {
        triggerTableShake(pool, ev.tableId, 0.34, 8);
        spawnShockwave(pool, ev.pos.x, ev.pos.y, '#FF5722', {
          endRadius: 86,
          lineWidth: 5.5,
          life: 0.55,
        });
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 10, 12, 'smoke', [
          '#FF5722',
          '#FFB703',
          '#3A3533',
        ], { speedMax: 145, gravity: 40, size: 7.5, life: 0.78 });
        spawnPopup(pool, 'BLASTED!', ev.pos.x, ev.pos.y - 34, '#FFFDF7', {
          bgColor: '#E63946',
          scale: 1.1,
          life: 1.15,
        });
        break;
      }

      case 'PAPARAZZI_SPAWNED': {
        spawnShockwave(pool, ev.pos.x, ev.pos.y - 16, '#FFFDF7', {
          endRadius: 56,
          lineWidth: 4,
          life: 0.35,
        });
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 16, 5, 'star', [
          '#FFFFFF',
          '#FFE066',
        ], { speedMax: 95, gravity: 20, size: 6, life: 0.45 });
        break;
      }

      case 'PAPARAZZI_SHOOED': {
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 14, 7, 'smoke', [
          '#FFFDF7',
          '#FFE066',
          '#E2E8F0',
        ], { speedMax: 105, gravity: 35, size: 6.5, life: 0.6 });
        spawnPopup(pool, `SHOOED! +$${ev.points}`, ev.pos.x, ev.pos.y - 30, '#FFE066');
        break;
      }

      case 'BOSS_ATTACK_SPAWNED': {
        spawnShockwave(pool, ev.pos.x, ev.pos.y, '#9B4DCA', {
          endRadius: 54,
          lineWidth: 4,
        });
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y, 5, 'spark', [
          '#9B4DCA',
          '#E63946',
          '#FFE066',
        ], { speedMax: 90, gravity: 30, size: 5.5, life: 0.5 });
        break;
      }

      case 'BOSS_ATTACK_CANCELLED': {
        spawnShockwave(pool, ev.pos.x, ev.pos.y, '#72F5E8', {
          endRadius: 68,
          lineWidth: 4.5,
        });
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y, 8, 'star', [
          '#FFE066',
          '#72F5E8',
          '#FFFDF7',
        ], { speedMax: 130, gravity: 80, size: 6.5, life: 0.68 });
        spawnPopup(pool, `BLOCKED! +$${ev.points}`, ev.pos.x, ev.pos.y - 26, '#FFFDF7', {
          bgColor: '#2EB85C',
          scale: 1.05,
        });
        break;
      }

      case 'BOSS_ATTACK_HIT': {
        spawnShockwave(pool, ev.pos.x, ev.pos.y, '#E63946', {
          endRadius: 72,
          lineWidth: 5,
        });
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y, 10, 'spark', [
          '#E63946',
          '#9B4DCA',
          '#FFB703',
        ], { speedMax: 130, gravity: 90, size: 6, life: 0.68 });
        const hitText =
          ev.kind === 'station_bomb'
            ? 'BOMBED!'
            : ev.kind === 'character_transform'
              ? 'ZAPPED!'
              : 'HEARTBREAK!';
        spawnPopup(pool, hitText, ev.pos.x, ev.pos.y - 28, '#FFFDF7', {
          bgColor: '#9B4DCA',
          scale: 1.08,
        });
        break;
      }

      case 'TABLE_WRECKED': {
        triggerTableShake(pool, ev.tableId, 0.4, 9);
        spawnShockwave(pool, ev.pos.x, ev.pos.y, '#E63946', {
          endRadius: 76,
          lineWidth: 4.5,
        });
        spawnParticleBurst(pool, ev.pos.x, ev.pos.y - 6, 10, 'splinter', [
          '#A66838',
          '#D8B892',
          '#FFB703',
        ], { speedMax: 140, gravity: 240, size: 6, life: 0.72 });
        spawnPopup(pool, 'WRECKED!', ev.pos.x, ev.pos.y - 34, '#FFFDF7', {
          bgColor: '#E63946',
          scale: 1.1,
          life: 1.2,
        });
        break;
      }

      case 'STAR_THRESHOLD_REACHED': {
        spawnBanner(
          pool,
          `★ ${ev.star}-STAR REACHED!`,
          `SCORE $${ev.score}`,
          '#FFB703',
          '#FFFDF7',
          INK_PRIMARY,
          3,
          1.75,
        );
        spawnShockwave(pool, 210, 96, '#FFE066', {
          endRadius: 84,
          lineWidth: 5,
          life: 0.65,
        });
        spawnParticleBurst(pool, 210, 96, 14, 'star', [
          '#FFE066',
          '#FFB703',
          '#FFFDF7',
          '#E63946',
        ], { speedMax: 155, gravity: 110, size: 7, life: 0.85 });
        break;
      }

      case 'ACTION_REJECTED': {
        if (ev.targetId) {
          triggerTableShake(pool, ev.targetId, 0.24, 6);
        }
        spawnPopup(
          pool,
          ev.message || 'Cannot Do That!',
          ev.pos.x,
          ev.pos.y - 30,
          '#FFFDF7',
          { bgColor: '#E63946', scale: 0.96, life: 1.0 },
        );
        break;
      }

      case 'LAST_CALL_STARTED': {
        spawnBanner(
          pool,
          'LAST CALL!',
          'FINISH SERVING SEATED GUESTS!',
          '#E85D04',
          '#FFE066',
          '#FFFDF7',
          3,
          1.8,
        );
        spawnParticleBurst(pool, 640, 118, 8, 'star', [
          '#FFE066',
          '#FFB703',
        ], { speedMax: 120, gravity: 70, size: 6, life: 0.75 });
        break;
      }

      case 'SHIFT_ENDED': {
        if (ev.won) {
          spawnBanner(
            pool,
            'SHIFT COMPLETE!',
            `${'★'.repeat(ev.starsEarned)}${'☆'.repeat(3 - ev.starsEarned)}`,
            '#2EB85C',
            '#FFE066',
            '#FFFDF7',
            4,
            2.2,
          );
          spawnParticleBurst(pool, 640, 220, 18, 'star', [
            '#E63946',
            '#2577E8',
            '#2EB85C',
            '#FFE066',
            '#9B4DCA',
          ], { speedMax: 185, gravity: 140, size: 7.5, life: 1.1 });
        } else {
          spawnBanner(
            pool,
            'SHIFT OVER!',
            'TRY AGAIN!',
            '#E63946',
            '#FFFDF7',
            '#FFFDF7',
            4,
            2.0,
          );
        }
        break;
      }

      default: {
        const _exhaustive: never = ev;
        void _exhaustive;
        break;
      }
    }
  }
}

export function stepEffectsPool(pool: EffectsPool, dtSec: number): void {
  const dt = clamp(dtSec, 0, 0.1);
  if (dt <= 0) return;

  if (pool.bellPulseTimer > 0) {
    pool.bellPulseTimer = Math.max(0, pool.bellPulseTimer - dt);
  }

  for (const p of pool.particles) {
    if (!p.active) continue;
    p.life -= dt;
    if (p.life <= 0) {
      p.active = false;
      continue;
    }
    p.vy += p.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rotation += p.vRot * dt;
  }

  for (const pop of pool.popups) {
    if (!pop.active) continue;
    pop.life -= dt;
    if (pop.life <= 0) {
      pop.active = false;
      continue;
    }
    pop.y += pop.vy * dt;
    pop.vy *= Math.pow(0.25, dt);
  }

  for (const coin of pool.flyingCoins) {
    if (!coin.active) continue;
    if (coin.delay > 0) {
      coin.delay = Math.max(0, coin.delay - dt);
      continue;
    }
    coin.elapsed += dt;
    if (coin.elapsed >= coin.duration) {
      coin.active = false;
    }
  }

  for (const sw of pool.shockwaves) {
    if (!sw.active) continue;
    sw.life -= dt;
    if (sw.life <= 0) {
      sw.active = false;
    }
  }

  for (const b of pool.banners) {
    if (!b.active) continue;
    b.life -= dt;
    if (b.life <= 0) {
      b.active = false;
    }
  }

  for (const [id, shake] of pool.tableShakes.entries()) {
    shake.remaining -= dt;
    if (shake.remaining <= 0) {
      pool.tableShakes.delete(id);
    }
  }
}

export function getTableShakeOffset(
  pool: EffectsPool,
  tableId: string,
  timeSec: number,
): Vec2 {
  const shake = pool.tableShakes.get(tableId);
  if (!shake || shake.remaining <= 0 || shake.duration <= 0) {
    return { x: 0, y: 0 };
  }
  const damper = clamp(shake.remaining / shake.duration, 0, 1);
  return {
    x: Math.sin(timeSec * 58) * shake.intensity * damper,
    y: Math.cos(timeSec * 44) * shake.intensity * 0.25 * damper,
  };
}

// ============================================================================
// 3. Selection, Hover, Drag-to-Seat Outlines/Ghost & Tutorial Highlight
// ============================================================================

function formatRejectReason(reason?: ActionRejectReason): string {
  switch (reason) {
    case 'table_too_small':
      return 'Needs More Seats!';
    case 'table_dirty':
      return 'Clean First!';
    case 'table_occupied':
      return 'Occupied!';
    case 'table_wrecked':
      return 'Wrecked!';
    case 'mopsy_needs_menu':
      return 'Needs Menu!';
    case 'fizz_rejects_menu':
      return 'No Menu!';
    case 'hands_full':
      return 'Hands Full!';
    case 'station_disabled':
      return 'Bombed!';
    case 'station_not_ready':
      return 'Not Ready!';
    case 'queue_full':
      return 'Queue Full!';
    default:
      return 'Cannot Seat!';
  }
}

export function drawSelectionAndDragOverlays(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  overlay: RendererOverlayState,
  timeSec: number,
  showColorBadges: boolean,
): void {
  const powerOutage = state.hazards.powerOutageActive;
  const activePartyId = overlay.dragPreview?.partyId ?? overlay.selectedPartyId;
  const activeParty = activePartyId
    ? state.parties.find((p) => p.id === activePartyId) ?? null
    : null;

  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Highlight selected waiting party with rotating dashed gold halo
    if (activeParty) {
      if (!overlay.dragPreview) {
        ctx.save();
        try {
          const rowWidth = lineWidth(activeParty.size, activeParty.queueSlot);
          traceRoundedRectPath(ctx, activeParty.pos.x - 92,
            activeParty.pos.y + lineOffset(activeParty.queueSlot) - 52, rowWidth - 4, 97, 15);
          ctx.strokeStyle = '#FFB703';
          ctx.lineWidth = 3;
          ctx.stroke();
        } finally {
          ctx.restore();
        }
      }

      // Highlight valid candidate booths for seating
      for (const table of state.tables) {
        const preview = evaluateSeatingPreview(state, activeParty.id, table.id);
        const isValid = preview.canSeat;
        const isHoveredInDrag = overlay.dragPreview?.hoveredTableId === table.id;
        if (!isValid && !isHoveredInDrag) continue;

        const tx = safeNum(table.pos.x);
        const ty = safeNum(table.pos.y);
        const tw = Math.max(0, safeNum(table.size.width, 108));
        const th = Math.max(0, safeNum(table.size.height, 84));
        const x = tx - tw / 2 - 5;
        const y = ty - th / 2 - 5;
        const w = tw + 10;
        const h = th + 10;

        if (isHoveredInDrag && overlay.dragPreview) {
          const dp = overlay.dragPreview;
          if (dp.canSeatAtHovered && dp.matchedSeatsAtHovered > 0) {
            const seatColor = preview.firstMatchedColor ?? activeParty.seatColors[0] ?? 'yellow';
            const tok = SEAT_COLOR_TOKENS[seatColor];
            // Vibrant Color-Match Gold + SeatColor double border
            traceRoundedRectPath(ctx, x - 3, y - 3, w + 6, h + 6, 14);
            ctx.strokeStyle = '#FFE066';
            ctx.lineWidth = 5;
            ctx.stroke();
            traceRoundedRectPath(ctx, x, y, w, h, 12);
            ctx.strokeStyle = tok.fill;
            ctx.lineWidth = 3;
            ctx.stroke();

            drawInkedRoundedRect(ctx, tx - 48, y - 20, 96, 18, 8, {
              fill: '#FFB703',
              highlight: '#FFE066',
              lineWidth: 2,
            });
            ctx.fillStyle = INK_PRIMARY;
            ctx.font = 'bold 9.5px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(preview.colorBonus ? 'MATCH +' + preview.colorBonus : 'COLOR MATCH!', tx, y - 10.5);
          } else if (dp.canSeatAtHovered) {
            traceRoundedRectPath(ctx, x, y, w, h, 12);
            ctx.strokeStyle = '#2EB85C';
            ctx.lineWidth = 4;
            ctx.stroke();
            drawInkedRoundedRect(ctx, tx - 24, y - 19, 48, 17, 7, {
              fill: '#2EB85C',
              lineWidth: 1.8,
            });
            ctx.fillStyle = '#FFFDF7';
            ctx.font = 'bold 9.5px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('SEAT', tx, y - 10);
          } else {
            // Invalid drop target crimson outline + bold red X + reason pill
            traceRoundedRectPath(ctx, x, y, w, h, 12);
            ctx.strokeStyle = '#E63946';
            ctx.lineWidth = 4;
            ctx.stroke();

            ctx.strokeStyle = '#E63946';
            ctx.lineWidth = 4.5;
            ctx.beginPath();
            ctx.moveTo(tx - 14, ty - 14);
            ctx.lineTo(tx + 14, ty + 14);
            ctx.moveTo(tx + 14, ty - 14);
            ctx.lineTo(tx - 14, ty + 14);
            ctx.stroke();

            const reasonText = formatRejectReason(dp.rejectReason);
            drawInkedRoundedRect(ctx, tx - 54, y - 20, 108, 18, 8, {
              fill: '#E63946',
              lineWidth: 1.8,
            });
            ctx.fillStyle = '#FFFDF7';
            ctx.font = 'bold 9.5px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(reasonText, tx, y - 10.5);
          }
        } else if (preview.colorBonus) {
          const badgeY = matchBadgeY(table);
          const wide = preview.colorBonus >= 1000;
          const width = wide ? 90 : 80;
          drawInkedRoundedRect(ctx, tx - width / 2, badgeY - 15, width, 30, 11, {
            fill: '#006047', highlight: '#55cf94', shadow: '#003c32', lineWidth: 2.5,
          });
          const cx = tx - width / 2 + 15;
          ctx.beginPath();
          ctx.moveTo(cx - 7, badgeY);
          ctx.lineTo(cx - 2, badgeY + 5);
          ctx.lineTo(cx + 7, badgeY - 6);
          ctx.lineWidth = 4.5;
          ctx.strokeStyle = '#ffdf68';
          ctx.stroke();
          ctx.font = '900 18px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#fff9d7';
          ctx.fillText('+' + preview.colorBonus, tx + 11, badgeY + 1);
        }
      }
    }

    // Hovered target subtle warm highlight ring
    if (overlay.hoveredTarget && overlay.hoveredTarget.kind !== 'table' && !overlay.dragPreview) {
      const hx = safeNum(overlay.hoveredTarget.worldPos.x);
      const hy = safeNum(overlay.hoveredTarget.worldPos.y);
      ctx.save();
      try {
        ctx.globalAlpha = 0.72;
        ctx.beginPath();
        const group = overlay.hoveredTarget.kind === 'waiting_party'
          ? state.parties.find(p => p.id === overlay.hoveredTarget?.id) : undefined;
        if (group) {
          traceRoundedRectPath(ctx, group.pos.x - 92, group.pos.y + lineOffset(group.queueSlot) - 52,
            lineWidth(group.size, group.queueSlot) - 4, 97, 15);
        } else {
          ctx.arc(hx, hy, 31, 0, Math.PI * 2);
        }
        ctx.strokeStyle = '#FFF8E7';
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.strokeStyle = '#FFB703';
        ctx.lineWidth = 2;
        ctx.stroke();
      } finally {
        ctx.restore();
      }
    }

    // Floating translucent dragged party ghost
    if (overlay.dragPreview && activeParty) {
      drawDragPartyGhost(
        ctx,
        activeParty,
        overlay.dragPreview.pointerWorldPos,
        timeSec,
        showColorBadges,
        powerOutage,
      );
    }

    // Table requests already have a visible speech bubble. Only pulse stations
    // and the waiting party when the first-service tutorial is active.
    const targetId = overlay.tutorialHighlightTargetId;
    if (targetId) {
      // A group's outline fits the line only, so drop it once they are seated.
      const party = state.parties.find(p => p.id === targetId && p.queueSlot !== null && !p.assignedTableId);
      const stations: Record<string, Vec2> = {
        order_wheel: state.kitchen.orderWheelPos,
        coffee_station: state.stations.coffee.pos,
        podium: state.stations.podium.pos,
        jukebox: state.stations.jukebox.pos,
        snack_station: state.stations.snack.pos,
        dish_bin: state.stations.dishBin.pos,
      };
      const pos = stations[targetId] ??
        state.kitchen.passSlots.find(slot => 'pass_slot_' + slot.slotIndex === targetId)?.pos;
      if (party || pos) {
        ctx.beginPath();
        if (party) {
          traceRoundedRectPath(ctx, party.pos.x - 92, party.pos.y + lineOffset(party.queueSlot) - 52,
            lineWidth(party.size, party.queueSlot) - 4, 97, 15);
        } else if (pos) {
          ctx.arc(pos.x, pos.y, 36, 0, Math.PI * 2);
        }
        ctx.strokeStyle = '#FFE066';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    }
  } finally {
    ctx.restore();
  }
}

// ============================================================================
// 4. Heart Meters (Waiting Line Overhead vs. Seated Table-Edge, Half-Hearts!)
// ============================================================================

function traceHeartPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(cx, cy + r * 0.85);
  ctx.bezierCurveTo(
    cx - r * 1.25,
    cy + r * 0.1,
    cx - r * 1.25,
    cy - r * 0.9,
    cx - r * 0.48,
    cy - r * 0.9,
  );
  ctx.bezierCurveTo(
    cx - r * 0.1,
    cy - r * 0.9,
    cx,
    cy - r * 0.45,
    cx,
    cy - r * 0.32,
  );
  ctx.bezierCurveTo(
    cx,
    cy - r * 0.45,
    cx + r * 0.1,
    cy - r * 0.9,
    cx + r * 0.48,
    cy - r * 0.9,
  );
  ctx.bezierCurveTo(
    cx + r * 1.25,
    cy - r * 0.9,
    cx + r * 1.25,
    cy + r * 0.1,
    cx,
    cy + r * 0.85,
  );
  ctx.closePath();
}

/** A fixed dining symbol, distinct from a request for a particular meal. */
function drawEatingUtensils(ctx: CanvasRenderingContext2D): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = INK_PRIMARY;
  ctx.fillStyle = INK_PRIMARY;
  // Three tines separated all the way down to the fork's shoulder.
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (const x of [-10, -6, -2]) {
    ctx.moveTo(x, -10);
    ctx.lineTo(x, -4);
  }
  ctx.moveTo(-10, -4);
  ctx.quadraticCurveTo(-6, 1, -2, -4);
  ctx.stroke();
  ctx.lineWidth = 3.6;
  ctx.beginPath();
  ctx.moveTo(-6, -2);
  ctx.lineTo(-6, 9);
  ctx.moveTo(8, 1);
  ctx.lineTo(8, 9);
  ctx.stroke();
  // Rounded table knife with a bright edge.
  ctx.beginPath();
  ctx.moveTo(9.8, 2);
  ctx.lineTo(9.8, -9);
  ctx.quadraticCurveTo(9, -13, 5, -8);
  ctx.quadraticCurveTo(2, -4, 2, 1);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#BDE6EB';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(7, -7);
  ctx.quadraticCurveTo(5, -4, 5, -1);
  ctx.stroke();
}

const HEART_VISIBLE_SEATED_STATES: ReadonlySet<PartyState> = new Set<PartyState>([
  'READING_MENU',
  'READY_TO_ORDER',
  'WAITING_FOR_FOOD',
  'EATING',
  'READY_FOR_CHECK',
]);

export function drawHeartMeters(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  timeSec: number,
  heartChanges = new Map<string, { units: number; start: number }>(),
): void {
  const tableById = new Map<string, TableState>();
  for (const t of state.tables) tableById.set(t.id, t);
  for (const id of heartChanges.keys()) {
    if (!state.parties.some(p => p.id === id)) heartChanges.delete(id);
  }
  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    for (const party of state.parties) {
      const inLine =
        party.state === 'WAITING_IN_LINE' || party.state === 'WAITING_BLUE_HEARTS';
      const seated =
        party.assignedTableId !== null && HEART_VISIBLE_SEATED_STATES.has(party.state);
      if (!inLine && !seated) continue;

      if (party.members) {
        const table = party.assignedTableId && tableById.get(party.assignedTableId);
        party.members.forEach((guest, index) => {
          const offset = table && table.seatOffsets[index];
          const seat = table && offset ? seatAnchor(table, offset, party) : null;
          const line = lineMember(party.size, party.queueSlot, index);
          // Put every bar outside the widest pair of shoulders, including
          // the middle row that fans out beyond the six-top's back seats.
          const x = seat && table ? table.pos.x + Math.sign(seat.x) *
            (table.capacity === 6 ? 106 : table.capacity === 4 ? 91 : 60)
            : Math.max(17, party.pos.x + line.x);
          const y = seat && table && offset ? table.pos.y + seat.y + (offset.y < 0 ? 3 : 18) : party.pos.y + line.y - 63;
          const value = clamp(guest.hearts / guest.maxHearts, 0, 1);
          const w = seat && table ? (table.capacity === 6 ? 24 : 28) : party.size > 4 ? 24 : 32;
          const menu = party.blueHearts && index === 0;
          const ink = menu ? '#5edfff' : value < .34 ? '#ff3559' : value < .63 ? '#ffbf42' : '#66efae';
          drawInkedRoundedRect(ctx, x - w / 2, y - 5, w, 10, 5, {
            fill: '#3c1828', stroke: value < .34 && Math.sin(timeSec * 9) > 0 ? '#ffda57' : '#fff3d3', lineWidth: 1,
          });
          ctx.fillStyle = ink;
          ctx.fillRect(x - w / 2 + 3, y - 2.7, (w - 6) * value, 5.4);
          const quiet = inLine && guest.archetype === 'marlowe';
          const size = guest.archetype === 'otto' ? '4+' : guest.archetype === 'nook' ? '≤4' : '';
          if (quiet || (inLine && size) || (seat && guest.dislikesBooth)) {
            const cy = y - 15;
            drawInkedRoundedRect(ctx, x - 11, cy - 10, 22, 20, 7, {
              fill: guest.dislikesBooth ? '#ffb797' : '#fff8de', lineWidth: 1.6,
            });
            ctx.fillStyle = '#321320';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = quiet ? 'bold 17px sans-serif' : 'bold 12px sans-serif';
            ctx.fillText(quiet ? '♪' : size, x, cy);
            if (quiet) {
              ctx.strokeStyle = '#da2844';
              ctx.lineWidth = 2.5;
              ctx.beginPath();
              ctx.moveTo(x - 7, cy - 7);
              ctx.lineTo(x + 7, cy + 7);
              ctx.stroke();
            }
          }
        });
        continue;
      }

      // Keep the patience meter beside the party, clear of the face.
      const sideTicket = inLine && !!artwork('outfits') && !!artwork('heads');
      const vertical = sideTicket && party.size > 2;
      let anchorX = safeNum(party.pos.x) + (vertical ? lineWidth(party.size, party.queueSlot) - 106 : sideTicket ? 36 : 0);
      let anchorY = Math.max(HUD_SAFE_TOP_Y + 14, safeNum(party.pos.y) + (sideTicket ? lineOffset(party.queueSlot) - (vertical ? 0 : 22) : -45));
      if (seated && party.assignedTableId) {
        const table = tableById.get(party.assignedTableId);
        if (table) {
          anchorX = safeNum(table.pos.x);
          // Keep the shared hearts below the shoes in the front row.
          anchorY = Math.min(WORLD_HEIGHT - 14, safeNum(boothFooterY(table)));
        }
      }

      const { isFlashing } = resolvePartyMoodFlags(party);
      const heartCount = clamp(Math.ceil(Math.max(1, safeNum(party.maxHearts, 3))), 1, 5);
      const spacing = sideTicket ? (heartCount > 3 ? 11 : 13) : 16.5;
      const totalW = heartCount * spacing + 10;
      const jitterX = isFlashing ? Math.sin(timeSec * 42) * 1.5 : 0;
      const units = Math.ceil(party.hearts * 2);
      let beat = heartChanges.get(party.id);
      if (beat?.units !== units) {
        beat = {units, start:timeSec};
        heartChanges.set(party.id, beat);
      }
      const bump = Math.sin(Math.PI * clamp((timeSec - beat.start) / .35,0,1));
      const pulseScale = isFlashing ? 1 + .14 * Math.sin(timeSec * 18) : 1 + .24 * bump;

      // Dark translucent backing pill for legibility across all floor decors
      drawInkedRoundedRect(
        ctx,
        anchorX - (vertical ? 9.5 : totalW / 2) + jitterX,
        anchorY - (vertical ? totalW / 2 : 9.5),
        vertical ? 19 : totalW,
        vertical ? totalW : 19,
        9,
        {
          fill: 'rgba(31, 20, 16, 0.56)',
          stroke: isFlashing ? '#FF5722' : INK_PRIMARY,
          lineWidth: 1.6,
        },
      );

      const heartColor = party.blueHearts ? '#4A90E2' : '#FF4D6D';
      const r = (sideTicket ? 5.8 : 6.8) * pulseScale;
      const heartsSafe = Math.max(0, safeNum(party.hearts, 0));

      for (let i = 0; i < heartCount; i++) {
        const offset = (i - (heartCount - 1) / 2) * spacing;
        const hx = anchorX + jitterX + (vertical ? 0 : offset);
        const hy = anchorY + 0.5 + (vertical ? offset : 0);
        const fill = clamp(heartsSafe - i, 0, 1);

        // Empty recessed heart base
        traceHeartPath(ctx, hx, hy, r);
        ctx.fillStyle = 'rgba(43, 29, 23, 0.42)';
        ctx.fill();
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        if (fill >= 0.75) {
          // Full glossy heart
          traceHeartPath(ctx, hx, hy, r);
          ctx.fillStyle = heartColor;
          ctx.fill();
          ctx.strokeStyle = INK_PRIMARY;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(hx - r * 0.34, hy - r * 0.34, r * 0.22, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
          ctx.fill();
        } else if (fill >= 0.25 || (i === 0 && heartsSafe > 0)) {
          // Clipped razor-sharp original HALF-HEART (including living 0 < hearts < 0.25 flaming-eyes range!)
          ctx.save();
          try {
            ctx.beginPath();
            ctx.rect(hx - r - 2, hy - r - 2, r + 2, r * 2 + 4);
            ctx.clip();
            traceHeartPath(ctx, hx, hy, r);
            ctx.fillStyle = heartColor;
            ctx.fill();
          } finally {
            ctx.restore();
          }

          traceHeartPath(ctx, hx, hy, r);
          ctx.strokeStyle = INK_PRIMARY;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      }
    }
  } finally {
    ctx.restore();
  }
}

// ============================================================================
// 5. Comic Speech Bubbles (ALL 13 PartyStates + Secondary Snack Bubble)
// ============================================================================

function springPop(stateTimer: number, duration = 0.18): number {
  const t = clamp(stateTimer / Math.max(0.01, duration), 0, 1);
  if (t >= 1) return 1;
  return 1 - Math.pow(1 - t, 3) + Math.sin(t * Math.PI) * 0.15;
}

function drawBubbleShell(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  opts?: { fill?: string; stroke?: string },
): void {
  const fill = opts?.fill ?? '#FFFDF7';
  const stroke = opts?.stroke ?? INK_PRIMARY;
  const x = cx - w / 2;
  const y = cy - h / 2;

  // Soft comic drop shadow
  ctx.save();
  try {
    ctx.globalAlpha = 0.2;
    traceRoundedRectPath(ctx, x + 2, y + 3, w, h, 10);
    ctx.fillStyle = INK_DEEP;
    ctx.fill();
  } finally {
    ctx.restore();
  }

  // Bubble body
  drawInkedRoundedRect(ctx, x, y, w, h, 10, {
    fill,
    highlight: '#fff',
    shadow: '#d5c0ac',
    stroke,
    lineWidth: 2.6,
  });

  // Downward pointer tail
  ctx.beginPath();
  ctx.moveTo(cx - 5, y + h - 1);
  ctx.lineTo(cx, y + h + 7);
  ctx.lineTo(cx + 5, y + h - 1);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2;
  ctx.stroke();
}

// The exchange follows simulation time so pause, speed and saved shifts all
// agree with the actual hold. Neither bubble participates in hit testing.
function drawConversation(ctx: CanvasRenderingContext2D, state: GameState, scale: number) {
  const dizzy = state.waitress;
  if (dizzy.taskTimer <= 0 || dizzy.animState !== 'soothe') return;
  const gus = state.parties.find(p => p.archetype === 'gus' && p.chatTimer > 0);
  if (!gus) return;
  const progress = 1 - Math.min(gus.chatTimer, dizzy.taskTimer) / GUS_CHAT_DURATION_SEC;
  const table = state.tables.find(t => t.id === gus.assignedTableId && t.occupiedByPartyId === gus.id);
  if (!table) return;
  const member = gus.members?.findIndex(m => m.archetype === 'gus') ?? 0;
  const offset = table.seatOffsets[member];
  if (!offset) return;
  const seat = seatAnchor(table, offset, gus);
  const guest = { x: table.pos.x + seat.x, y: table.pos.y + seat.y - 36 };
  const side = guest.x <= dizzy.pos.x ? -1 : 1;
  const size = clamp(.72 / scale, 1, 1.55);

  function say(pos: Vec2, dir: number, phase: number, reply: boolean) {
    if (phase < 0 || phase >= 1) return;
    const pop = clamp(Math.min(phase * 6 + .12, (1 - phase) * 6), 0, 1);
    const zoom = size * (.65 + .35 * pop + .06 * Math.sin(pop * Math.PI));
    const x = clamp(pos.x + dir * (27 + 22 * size), 26 * size, WORLD_WIDTH - 26 * size);
    const y = Math.max(HUD_SAFE_TOP_Y + 17 * size, pos.y - 22 - 3 * Math.sin(phase * Math.PI));
    ctx.save();
    try {
      ctx.translate(x, y);
      ctx.scale(zoom, zoom);
      ctx.globalAlpha *= pop;
      const fill = reply ? '#adfff1' : '#ffe18a';
      drawInkedRoundedRect(ctx, -23, -14, 46, 28, 13, {
        fill, highlight: '#fffdf2', shadow: reply ? '#4bbcae' : '#ec9e39', stroke: INK_DEEP, lineWidth: 3,
      });
      ctx.beginPath();
      ctx.moveTo(-dir * 7, 11);
      ctx.quadraticCurveTo(-dir * 12, 19, -dir * 24, 19);
      ctx.quadraticCurveTo(-dir * 19, 14, -dir * 18, 8);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = INK_DEEP;
      ctx.lineWidth = 2.8;
      ctx.stroke();
      for (let i = 0; i < 3; i++) {
        const beat = Math.max(0, Math.sin(phase * Math.PI * 4 - i * 1.2));
        ctx.beginPath();
        ctx.arc((i - 1) * 10, 1 - 4 * beat, 3 + .8 * beat, 0, Math.PI * 2);
        ctx.fillStyle = INK_DEEP;
        ctx.fill();
      }
    } finally { ctx.restore(); }
  }

  say(guest, side, progress / .68, false);
  // Below the booth the reply sits beside Dizzy, under the seat edge.
  const below = dizzy.pos.y > table.pos.y;
  say({ x: dizzy.pos.x - (below ? side * 15 : 0), y: dizzy.pos.y - (below ? 23 : 67) },
    -side, (progress - .34) / .66, true);
}

export function drawSpeechBubbles(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  timeSec: number,
  scale = 1,
): void {
  const timeMs = timeSec * 1000;
  const tableById = new Map<string, TableState>();
  for (const t of state.tables) tableById.set(t.id, t);

  const placedAnchors: Array<{ x: number; y: number }> = [];

  const deconflictAnchor = (x: number, y: number): Vec2 => {
    let bx = clamp(safeNum(x), 42, WORLD_WIDTH - 42);
    let by = Math.max(HUD_SAFE_TOP_Y + 22, safeNum(y));
    for (const prev of placedAnchors) {
      if (Math.abs(prev.x - bx) < 48 && Math.abs(prev.y - by) < 30) {
        by = Math.max(HUD_SAFE_TOP_Y + 22, prev.y - 24);
      }
    }
    placedAnchors.push({ x: bx, y: by });
    return { x: bx, y: by };
  };

  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    drawConversation(ctx, state, scale);
    for (const party of state.parties) {
      const table =
        party.assignedTableId !== null ? tableById.get(party.assignedTableId) ?? null : null;
      const px = safeNum(party.pos.x);
      const py = safeNum(party.pos.y);
      const prompts = table && HEART_VISIBLE_SEATED_STATES.has(party.state)
        ? boothPrompts(table, party) : undefined;
      const baseAnchorX = prompts?.x ?? px;
      const baseAnchorY = prompts?.y ?? py - 52;
      const bob = Math.sin(timeSec * 4.5 + baseAnchorX * 0.03) * 2.5;
      if (prompts && table && (party.complaintId || party.relievedSec)) {
        const mess = state.hazards.spills.find(s => s.id === party.complaintId);
        const { x, y } = complaintPosition(table);
        if (mess) {
          drawBubbleShell(ctx, x, y + bob, 39, 34, { fill: '#fff2c9', stroke: '#be3241' });
          if (mess.debris === 'tumbleweed') drawTumbleweed(ctx, x, y + bob, 0, 0, true);
          else if (mess.debris) drawBeachFind(ctx, mess.debris, x, y + bob, 0, true);
          else if (mess.kind === 'trash') drawNapkin(ctx, x, y + bob, .83, .25);
          else if (mess.kind === 'food' && mess.dishId) {
            drawDishIllustration(ctx, mess.dishId, x, y + bob, .76, { steam: false });
          } else drawCoffeeMug(ctx, x, y + bob, .8);
          for (let i = -1; i <= 1; i++) {
            const top = y + bob - 20 + Math.sin(timeSec * 5 + i) * 1.5;
            ctx.beginPath();
            ctx.moveTo(x + i * 8, top);
            ctx.bezierCurveTo(x + i * 8 - 6, top - 3, x + i * 8 + 5, top - 5, x + i * 8, top - 10);
            ctx.strokeStyle = '#507726'; ctx.lineWidth = 2.7; ctx.stroke();
          }
        } else if (party.relievedSec) {
          ctx.save();
          try {
            ctx.translate(x, y - (1.25 - party.relievedSec) * 16);
            ctx.globalAlpha *= Math.min(1, party.relievedSec * 3);
            ctx.beginPath();
            ctx.moveTo(0, 11);
            ctx.bezierCurveTo(-26, -5, -9, -20, 0, -8);
            ctx.bezierCurveTo(9, -20, 26, -5, 0, 11);
            ctx.fillStyle = '#ff4464'; ctx.fill();
            ctx.strokeStyle = INK_PRIMARY; ctx.lineWidth = 2.8; ctx.stroke();
          } finally { ctx.restore(); }
        }
      }
      const pop = springPop(party.stateTimer, 0.18);
      // A large group's hearts run down its side, so its request goes under them.
      const lineY = py + lineOffset(party.queueSlot) + (party.size > 2 && !party.members ? 28 : 0);
      const promptX = px + (party.size > 2 ? lineWidth(party.size, party.queueSlot) - 109 : 43);

      switch (party.state) {
        case 'ARRIVING':
        case 'WALKING_TO_TABLE':
        case 'PAID_LEAVING':
          // Clean by design (no speech bubble clutter)
          break;

        case 'WAITING_IN_LINE': {
          if (party.archetype === 'kai' || party.archetype === 'frankie') {
            const pos = deconflictAnchor(promptX, lineY + 11 + bob);
            const surfer = party.archetype === 'kai';
            drawBubbleShell(ctx, pos.x, pos.y, surfer ? 62 : 34, 28, { stroke: '#FFB703' });
            ctx.fillStyle = INK_PRIMARY;
            ctx.font = surfer ? 'bold 12px sans-serif' : 'bold 20px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(surfer ? '4+ seats' : '♫', pos.x, pos.y);
          } else if (party.archetype === 'fizz') {
            const pos = deconflictAnchor(promptX, lineY + 11 + bob);
            drawBubbleShell(ctx, pos.x, pos.y, 34, 28, { stroke: '#FFB703' });
            drawCoffeeMug(ctx, pos.x, pos.y, 0.78, { steam: true, timeMs });
          } else if (
            party.archetype === 'marlowe' &&
            party.jukeboxAnnoyedTimer > 0
          ) {
            const pos = deconflictAnchor(promptX, lineY + 11);
            drawBubbleShell(ctx, pos.x, pos.y, 34, 28, {
              fill: '#F3E8FF',
              stroke: '#9B4DCA',
            });
            ctx.fillStyle = '#9B4DCA';
            ctx.font = 'bold 14px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('♪', pos.x, pos.y);
            ctx.strokeStyle = '#E63946';
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.moveTo(pos.x - 9, pos.y - 8);
            ctx.lineTo(pos.x + 9, pos.y + 8);
            ctx.stroke();
          } else if (party.archetype === 'otto' || party.archetype === 'nook') {
            const tag = party.archetype === 'otto' ? '4/6' : '2/4';
            const tagCx = clamp(promptX, 42, WORLD_WIDTH - 42);
            const tagCy = Math.max(HUD_SAFE_TOP_Y + 12, lineY + 10);
            drawInkedRoundedRect(ctx, tagCx - 13, tagCy - 7.5, 26, 15, 5, {
              fill: '#FFFDF7',
              lineWidth: 1.5,
            });
            ctx.fillStyle = INK_PRIMARY;
            ctx.font = 'bold 8.5px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(tag, tagCx, tagCy + 0.5);
          }
          break;
        }

        case 'WAITING_BLUE_HEARTS': {
          const pos = deconflictAnchor(promptX, lineY + 12 + bob);
          ctx.save();
          try {
            ctx.translate(pos.x, pos.y);
            ctx.scale(pop, pop);
            drawBubbleShell(ctx, 0, 0, 54, 28, {
              fill: '#E6F2FF',
              stroke: '#1D4E89',
            });
            drawInkedRoundedRect(ctx, -19, -7.5, 11.5, 15, 2, {
              fill: '#C93B3B',
              lineWidth: 1.5,
            });
            ctx.fillStyle = '#1D4E89';
            ctx.font = 'bold 9px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('MENU', 10, 0.5);
          } finally {
            ctx.restore();
          }
          break;
        }

        case 'READING_MENU': {
          const pos = deconflictAnchor(baseAnchorX, baseAnchorY + bob);
          ctx.save();
          try {
            ctx.translate(pos.x, pos.y);
            ctx.scale(pop, pop);
            drawBubbleShell(ctx, 0, 0, 42, 32);
            if (!sprite(ctx, 'service', 9, 0, -3, 28, 21)) {
              // Open diner menu booklet icon
              drawInkedRoundedRect(ctx, -12, -10, 11, 15, 1.5, {
                fill: '#C93B3B',
                lineWidth: 1.4,
              });
              drawInkedRoundedRect(ctx, 1, -10, 11, 15, 1.5, {
                fill: '#FFF8E7',
                lineWidth: 1.4,
              });
            }
            // Thin readProgress bar at bottom
            const rp = clamp(party.readProgress, 0, 1);
            ctx.fillStyle = '#E5DDD0';
            ctx.fillRect(-14, 8, 28, 3.5);
            ctx.fillStyle = '#1FA2A8';
            ctx.fillRect(-14, 8, 28 * rp, 3.5);
          } finally {
            ctx.restore();
          }
          break;
        }

        case 'READY_TO_ORDER': {
          const pos = deconflictAnchor(baseAnchorX, baseAnchorY + bob * 1.4);
          ctx.save();
          try {
            ctx.translate(pos.x, pos.y);
            ctx.scale(pop, pop);
            if (party.archetype === 'fizz') {
              drawBubbleShell(ctx, 0, 0, 38, 34, { stroke: '#FFB703' });
              drawCoffeeMug(ctx, 0, 0, 0.88, { steam: true, timeMs });
            } else if (party.archetype === 'kai') {
              drawBubbleShell(ctx, 0, 0, 46, 34, { fill: '#FFF8D6', stroke: '#e34934' });
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillStyle = INK_PRIMARY;
              ctx.font = 'bold 15px sans-serif';
              ctx.fillText('! ' + (4 - party.coursesRemaining) + '/3', 0, 1);
            } else {
              const isSpecial = party.isVip || party.coursesRemaining > 1;
              drawBubbleShell(ctx, 0, 0, 36, 34, {
                fill: isSpecial ? '#FFF8D6' : '#FFFDF7',
                stroke: isSpecial ? '#FFB703' : '#E63946',
              });
              ctx.fillStyle = '#E63946';
              ctx.font = 'bold 21px sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText('!', 0, 1);
            }
          } finally {
            ctx.restore();
          }
          break;
        }

        case 'WAITING_FOR_FOOD': {
          const pos = deconflictAnchor(baseAnchorX, baseAnchorY + bob);
          ctx.save();
          try {
            ctx.translate(pos.x, pos.y);
            ctx.scale(pop, pop);
            // Taking an order starts the wait. Only posting it puts the
            // meal in Bram's queue. A slip for another table is unrelated.
            if (state.waitress.hands.some(h => h.kind === 'ORDER_TICKET' && h.tableId === party.assignedTableId)) {
              drawBubbleShell(ctx, 0, 0, 40, 36, { fill: '#ffdd83', stroke: INK_PRIMARY });
              ctx.rotate(-0.12);
              drawTicketSlip(ctx, 0, 0, 1.45);
              break;
            }
            const meals = party.members?.filter(m => m.meal === 'ordered' || m.meal === 'carried');
            if (meals?.length) {
              const cols = Math.min(3, meals.length);
              drawBubbleShell(ctx, 0, 0, Math.max(39, 8 + cols * 22), meals.length > 3 ? 44 : 33);
              meals.forEach((m, i) => drawDishIllustration(ctx, m.dishId!,
                (i % cols - (cols - 1) / 2) * 22, meals.length <= 3 ? 0 : i < cols ? -9 : 9,
                .68, { withPlate: false, timeMs }));
              break;
            }
            drawBubbleShell(ctx, 0, 0, 44, 34);
            if (party.archetype === 'fizz') {
              drawCoffeeMug(ctx, 0, 0, 0.85, { steam: true, timeMs });
            } else {
              drawDishIllustration(
                ctx,
                party.orderedDishId ?? 'gs_cheeseburger',
                0,
                1,
                0.82,
                { withPlate: false, timeMs },
              );
            }
          } finally {
            ctx.restore();
          }
          break;
        }

        case 'EATING': {
          const pos = deconflictAnchor(baseAnchorX, baseAnchorY + bob * 0.7);
          ctx.save();
          try {
            ctx.translate(pos.x, pos.y);
            ctx.scale(pop, pop);
            drawBubbleShell(ctx, 0, 0, 38, 32, { fill: '#FFFDF7' });
            drawEatingUtensils(ctx);
          } finally {
            ctx.restore();
          }
          break;
        }

        case 'READY_FOR_CHECK': {
          const pos = deconflictAnchor(baseAnchorX, baseAnchorY + bob * 1.4);
          ctx.save();
          try {
            ctx.translate(pos.x, pos.y);
            ctx.scale(
              pop * (1 + 0.05 * Math.sin(timeSec * 8)),
              pop * (1 + 0.05 * Math.sin(timeSec * 8)),
            );
            const bonus = checkSpecial(party, state.actionChain.lastAction === 'PICK_UP_CHECK'
              ? state.actionChain.streak + 1 : 1);
            drawBubbleShell(ctx, 0, 0, bonus ? 52 : 38, 34, {
              fill: bonus ? '#ffcd43' : '#2EB85C',
              stroke: INK_PRIMARY,
            });
            ctx.fillStyle = bonus ? INK_PRIMARY : '#FFE066';
            ctx.font = bonus ? 'bold 13px sans-serif' : 'bold 19px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(bonus ? '+$' + bonus : '$', 0, 1);
          } finally {
            ctx.restore();
          }
          break;
        }

        case 'JINX_ESCAPING': {
          const pos = deconflictAnchor(px, py - 52);
          const flash = Math.sin(timeSec * 18) > 0;
          drawBubbleShell(ctx, pos.x, pos.y, 68, 28, {
            fill: flash ? '#E63946' : '#FFB703',
            stroke: INK_PRIMARY,
          });
          ctx.fillStyle = flash ? '#FFFDF7' : INK_PRIMARY;
          ctx.font = 'bold 11px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('CATCH!', pos.x, pos.y + 0.5);
          break;
        }

        case 'WALKOUT_ANGRY': {
          const pos = deconflictAnchor(px, py - 50);
          drawBubbleShell(ctx, pos.x, pos.y, 46, 26, {
            fill: '#3A3230',
            stroke: '#E63946',
          });
          ctx.fillStyle = '#FFE066';
          ctx.font = 'bold 11px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('#@!', pos.x, pos.y + 0.5);
          break;
        }

        case 'WALKOUT_JINX': {
          const pos = deconflictAnchor(px, py - 48);
          drawBubbleShell(ctx, pos.x, pos.y, 62, 24, {
            fill: '#2B1D17',
            stroke: '#FFB703',
          });
          ctx.fillStyle = '#FFE066';
          ctx.font = 'bold 9.5px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('DASHED!', pos.x, pos.y + 0.5);
          break;
        }
      }

      if (prompts?.snackX != null && party.snackRequestedDishId) {
        const sx = clamp(prompts.snackX, 42, WORLD_WIDTH - 42);
        const sy = Math.max(HUD_SAFE_TOP_Y + 22, prompts.y + bob * 0.8);
        drawBubbleShell(ctx, sx, sy, 34, 28, {
          fill: '#FFF3D1',
          stroke: '#FFB703',
        });
        drawDishIllustration(ctx, party.snackRequestedDishId, sx, sy, 0.72, {
          withPlate: false,
          timeMs,
        });
      }
    }
  } finally {
    ctx.restore();
  }
}

// ============================================================================
// 6. Render Pooled VFX (Shockwaves, Particles, Flying Coins, Popups, Banners)
// ============================================================================

export function drawEffectsPool(
  ctx: CanvasRenderingContext2D,
  pool: EffectsPool,
  timeSec: number,
): void {
  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // 1. Expanding concentric shockwaves
    for (const sw of pool.shockwaves) {
      if (!sw.active) continue;
      const p = 1 - clamp(sw.life / Math.max(0.01, sw.maxLife), 0, 1);
      const r = sw.startRadius + (sw.endRadius - sw.startRadius) * p;
      ctx.save();
      try {
        ctx.globalAlpha = clampAlpha(1 - p);
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, Math.max(1, r), 0, Math.PI * 2);
        ctx.strokeStyle = sw.color;
        ctx.lineWidth = Math.max(1, sw.lineWidth * (1 - p * 0.5));
        ctx.stroke();
      } finally {
        ctx.restore();
      }
    }

    // 2. Particles
    for (const pt of pool.particles) {
      if (!pt.active) continue;
      const alpha = clampAlpha(pt.life / Math.max(0.01, pt.maxLife));
      ctx.save();
      try {
        ctx.globalAlpha = alpha;
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.rotation);

        switch (pt.kind) {
          case 'star': {
            traceStarPath(ctx, 0, 0, pt.size, pt.size * 0.42, 4);
            ctx.fillStyle = pt.color;
            ctx.fill();
            ctx.strokeStyle = INK_PRIMARY;
            ctx.lineWidth = 1.2;
            ctx.stroke();
            break;
          }
          case 'heart': {
            traceHeartPath(ctx, 0, 0, pt.size);
            ctx.fillStyle = pt.color;
            ctx.fill();
            ctx.strokeStyle = INK_PRIMARY;
            ctx.lineWidth = 1.2;
            ctx.stroke();
            break;
          }
          case 'bubble': {
            ctx.beginPath();
            ctx.arc(0, 0, pt.size, 0, Math.PI * 2);
            ctx.fillStyle = pt.color;
            ctx.fill();
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = 1.3;
            ctx.stroke();
            break;
          }
          case 'note': {
            ctx.rotate(-pt.rotation);
            ctx.fillStyle = pt.color;
            ctx.strokeStyle = INK_PRIMARY;
            ctx.lineWidth = 2;
            ctx.font = `bold ${Math.round(pt.size * 2.2)}px sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.strokeText('♪', 0, 0);
            ctx.fillText('♪', 0, 0);
            break;
          }
          case 'paper':
          case 'splinter': {
            ctx.fillStyle = pt.color;
            ctx.strokeStyle = INK_PRIMARY;
            ctx.lineWidth = 1.2;
            ctx.fillRect(-pt.size, -pt.size * 0.55, pt.size * 2, pt.size * 1.1);
            ctx.strokeRect(-pt.size, -pt.size * 0.55, pt.size * 2, pt.size * 1.1);
            break;
          }
          default: {
            ctx.beginPath();
            ctx.arc(0, 0, pt.size, 0, Math.PI * 2);
            ctx.fillStyle = pt.color;
            ctx.fill();
            break;
          }
        }
      } finally {
        ctx.restore();
      }
    }

    // 3. Flying Gold Coins arcing along quadratic Bézier toward top-left HUD
    for (const coin of pool.flyingCoins) {
      if (!coin.active || coin.delay > 0) continue;
      const t = clamp(coin.elapsed / Math.max(0.01, coin.duration), 0, 1);
      const inv = 1 - t;
      const cx = inv * inv * coin.startX + 2 * inv * t * coin.ctrlX + t * t * coin.endX;
      const cy = inv * inv * coin.startY + 2 * inv * t * coin.ctrlY + t * t * coin.endY;
      const spinX = Math.max(0.3, Math.abs(Math.cos(timeSec * 16 + coin.startX)));

      ctx.save();
      try {
        ctx.translate(cx, cy);
        ctx.scale(spinX, 1);
        if (sprite(ctx,'props',12,0,0,26)) continue;
        ctx.beginPath();
        ctx.arc(0, 0, 8, 0, Math.PI * 2);
        ctx.fillStyle = '#FFD166';
        ctx.fill();
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#B87D00';
        ctx.font = 'bold 9px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('$', 0, 0.5);
      } finally {
        ctx.restore();
      }
    }

    // 4. Rising Score / Chain / Rejection Popups
    for (const pop of pool.popups) {
      if (!pop.active) continue;
      const alpha = clampAlpha(pop.life / Math.max(0.01, pop.maxLife * 0.35));
      ctx.save();
      try {
        ctx.globalAlpha = alpha;
        ctx.translate(pop.x, pop.y);
        const bounce = pop.scale * (1 + POPUP_BOUNCE * Math.sin(Math.min(1,(pop.maxLife-pop.life)/.23)*Math.PI));
        ctx.scale(bounce,bounce);
        ctx.font = 'italic 900 16px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        if (pop.text === HEART_GAIN) {
          // Ink the plus and heart at the same scale on every device.
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(-18, 0);
          ctx.lineTo(-6, 0);
          ctx.moveTo(-12, -6);
          ctx.lineTo(-12, 6);
          ctx.strokeStyle = INK_PRIMARY;
          ctx.lineWidth = 9;
          ctx.stroke();
          ctx.strokeStyle = '#FFF9D8';
          ctx.lineWidth = 4.5;
          ctx.stroke();
          traceHeartPath(ctx, 9, 0, 12);
          ctx.fillStyle = pop.color;
          ctx.fill();
          ctx.lineWidth = 2.7;
          ctx.strokeStyle = INK_PRIMARY;
          ctx.stroke();
          ctx.fillStyle = '#FFF5E7';
          ctx.beginPath();
          ctx.arc(4, -5.5, 2.1, 0, Math.PI * 2);
          ctx.fill();
        } else if (pop.bgColor) {
          const pillW = popupWidth(pop.text);
          drawInkedRoundedRect(ctx, -pillW / 2, -12, pillW, 24, 10, {
            fill: pop.bgColor,
            stroke: INK_PRIMARY,
            lineWidth: 2.2,
          });
          ctx.fillStyle = pop.color;
          ctx.fillText(pop.text, 0, 0.5);
        } else {
          ctx.strokeStyle = INK_PRIMARY;
          ctx.lineWidth = 4;
          ctx.strokeText(pop.text, 0, 0);
          ctx.fillStyle = pop.color;
          ctx.fillText(pop.text, 0, 0);
        }
      } finally {
        ctx.restore();
      }
    }

    // 5. Upper-Floor Comic Combo & Star Milestone Banners
    let bannerSlot = 0;
    for (const banner of pool.banners) {
      if (!banner.active) continue;
      const alpha = clampAlpha(banner.life / 0.35);
      const by = 114 + bannerSlot * 42;
      bannerSlot++;

      ctx.save();
      try {
        ctx.globalAlpha = alpha;
        const bw = Math.max(210, banner.text.length * 11.5 + 42);
        drawInkedRoundedRect(ctx, 640 - bw / 2, by - 18, bw, 36, 12, {
          fill: banner.bgColor,
          stroke: banner.borderColor,
          lineWidth: 3,
        });
        traceRoundedRectPath(ctx, 640 - bw / 2, by - 18, bw, 36, 12);
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = banner.textColor;
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(banner.text, 640, banner.subtext ? by - 5 : by);
        if (banner.subtext) {
          ctx.font = 'bold 10px sans-serif';
          ctx.fillText(banner.subtext, 640, by + 9);
        }
      } finally {
        ctx.restore();
      }
    }
  } finally {
    ctx.restore();
  }
}

// ============================================================================
// 7. Shift 14 Monochrome Power-Outage Atmospheric Vignette
// ============================================================================

interface LampMask {
  context: CanvasRenderingContext2D;
  x: number;
  y: number;
}

let lampMasks = new WeakMap<CanvasRenderingContext2D, LampMask>();
onLayerReset(() => { lampMasks = new WeakMap(); });

export function drawPowerOutageVignette(
  ctx: CanvasRenderingContext2D,
  waitressPos: Vec2,
): void {
  const fx = clamp(safeNum(waitressPos.x, WORLD_WIDTH / 2), 0, WORLD_WIDTH);
  const fy = clamp(safeNum(waitressPos.y, WORLD_HEIGHT / 2), 0, WORLD_HEIGHT);

  // Only the soft light falloff is sampled at quarter resolution. Every
  // outline, sprite and label stays at the full device pixel ratio.
  if (typeof document !== 'undefined' && ctx.drawImage) {
    let mask = lampMasks.get(ctx);
    if (!mask) {
      const surface = createLayerCanvas();
      surface.width = WORLD_WIDTH / 4;
      surface.height = WORLD_HEIGHT / 4;
      const context = surface.getContext('2d');
      if (context) {
        context.scale(.25, .25);
        mask = { context, x: -1, y: -1 };
        lampMasks.set(ctx, mask);
      }
    }
    if (mask) {
      if (mask.x !== fx || mask.y !== fy) {
        mask.context.clearRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
        paintFalloff(mask.context, fx, fy);
        mask.x = fx;
        mask.y = fy;
      }
      ctx.drawImage(mask.context.canvas, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
      return;
    }
  }
  paintFalloff(ctx, fx, fy);
}

function paintFalloff(ctx: CanvasRenderingContext2D, fx: number, fy: number): void {
  ctx.save();
  try {
    // A single off-centre radial fill spreads light toward the pass.
    const grad = ctx.createRadialGradient(
      fx, fy - 18, 47,
      fx * .55 + WORLD_WIDTH * .225, fy * .6 - 84, 790,
    );
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.10)');
    grad.addColorStop(.21, 'rgba(255, 255, 255, 0.01)');
    grad.addColorStop(0.55, 'rgba(16, 16, 16, 0.22)');
    grad.addColorStop(1, 'rgba(14, 14, 14, 0.50)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  } finally {
    ctx.restore();
  }
}
