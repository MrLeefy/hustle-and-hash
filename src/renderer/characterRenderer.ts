import { diningPose, type DiningPose } from './dining';
import type { DizzyMotion } from './dizzyMotion';
import type { DizzyReaction } from './dizzyFace';
import { computeMoodTier } from '../engine/customers';
import { samplePath, SIT_SECONDS } from '../engine/guestWalk';
import { FIGURE_SCALE, HEAD_SIZE, lineMember, seatAnchor } from './figureLayout';
import { costume, drawTorso } from './costumes';
import { benchReach } from './boothArt';
import { chefArm, chefChop, chefGrip, drawNeck, guestFigure, guestShadow, dizzyFigure, isBroad } from './figures';
import { artwork, drawDizzyHead, sprite, glint, guestPortrait } from './art';
import {
  FLAMING_EYES_HEART_THRESHOLD,
  FLASH_HEART_THRESHOLD,
  INK_DEEP,
  INK_PRIMARY,
  SEAT_COLOR_TOKENS,
} from '../data';
import type {
  CarryItem,
  CustomerArchetypeId,
  CustomerParty,
  FacingDir,
  WaitressState,
  HatId,
  KitchenState,
  PaparazziHazard,
  SeatColor,
  TableState,
  Vec2,
  VenueId,
  VipBossAttackHazard,
} from '../types';
import {
  clamp,
  clampAlpha,
  drawChromeBevel,
  drawSteamWisps,
  drawCoffeeMug,
  drawColorblindBadge,
  drawDishIllustration,
  drawTicketSlip,
  drawInkedRoundedRect,
  drawShadowEllipse,
  posMod1,
  safeNum,
  setLineDashSafe,
  traceEllipsePath,
  traceStarPath,
} from './palette';

export interface PartyRenderOptions {
  destination?: TableState;
  mealHands?: Array<{ motion: DiningPose; paint: () => void } | undefined>;
  /** Paints the bench in front of a seated guest, from the shoulders down. */
  seatBack?: (side: number, shoulder: number) => void;
  walker?: WalkingMember;
  showColorBadges: boolean;
  monochrome?: boolean;
}

// ============================================================================
// Helper: Mood Flags & Shared Mini-Visuals
// ============================================================================

export function resolvePartyMoodFlags(party: CustomerParty): {
  isFlashing: boolean;
  hasFlamingEyes: boolean;
} {
  const isFlashing =
    !party.blueHearts &&
    (party.isFlashing ||
      party.moodTier === 'critical' ||
      party.moodTier === 'flaming' ||
      (party.hearts > 0 && party.hearts <= FLASH_HEART_THRESHOLD));

  const hasFlamingEyes =
    !party.blueHearts &&
    (party.hasFlamingEyes ||
      party.moodTier === 'flaming' ||
      (party.hearts > 0 && party.hearts <= FLAMING_EYES_HEART_THRESHOLD));

  return { isFlashing, hasFlamingEyes };
}

function drawSparkleStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  fill: string,
): void {
  traceStarPath(ctx, cx, cy, r, r * 0.36, 4);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = INK_PRIMARY;
  ctx.lineWidth = 1.1;
  ctx.stroke();
}

// ============================================================================
// 1. WAITRESS CHARACTER RIG (9 AnimStates, 4 Facings, 4 Shoe Tiers, 7 Hats, 6 Items)
// ============================================================================

function drawWaitressShoes(
  ctx: CanvasRenderingContext2D,
  shoeTier: number,
  stride: number,
  isMoving: boolean,
  isVaulting: boolean,
  timeSec: number,
): void {
  const tier = clamp(Math.floor(shoeTier), 0, 3);
  const leftY = isVaulting ? -5 : Math.max(0, -stride * 4.5);
  const rightY = isVaulting ? -2 : Math.max(0, stride * 4.5);
  const leftX = -6.5 - (isVaulting ? 2 : stride * 3.5);
  const rightX = 6.5 + (isVaulting ? 2 : stride * 3.5);

  for (const [sx, sy] of [
    [leftX, -4 + leftY],
    [rightX, -4 + rightY],
  ]) {
    ctx.save();
    try {
      ctx.translate(sx, sy);

    // Leg calf
    ctx.fillStyle = '#FAD0B4';
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 2;
    ctx.fillRect(-2.6, -11, 5.2, 9);
    ctx.strokeRect(-2.6, -11, 5.2, 9);

    // White sock cuff
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-3.2, -5.2, 6.4, 3);
    ctx.strokeRect(-3.2, -5.2, 6.4, 3);

    if (tier === 0) {
      // Tier 0: Classic Red Sneakers
      drawInkedRoundedRect(ctx, -5.5, -2.5, 11.5, 6.2, 2.8, {
        fill: '#D9383A',
        highlight: '#FF6B6B',
        lineWidth: 2,
      });
      // Cream toe-cap & sole
      ctx.fillStyle = '#FFF8EB';
      ctx.fillRect(2.2, -1, 3.2, 3.5);
      ctx.fillRect(-5, 2.2, 10.5, 1.8);
    } else if (tier === 1) {
      // Tier 1: Striped Trainers with teal collar
      drawInkedRoundedRect(ctx, -6, -2.6, 12.2, 6.4, 3, {
        fill: '#E63946',
        highlight: '#FF7580',
        lineWidth: 2,
      });
      ctx.fillStyle = '#1FA2A8';
      ctx.fillRect(-5, -3.2, 5.5, 2.2);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-2, 2);
      ctx.lineTo(1, -1.5);
      ctx.moveTo(1, 2);
      ctx.lineTo(4, -1.5);
      ctx.stroke();
    } else if (tier === 2) {
      // Tier 2: Turbo Flats (crimson + gold + chrome heel wing fins)
      drawInkedRoundedRect(ctx, -6.2, -2.5, 12.6, 6.2, 3, {
        fill: '#E63946',
        highlight: '#FFB703',
        lineWidth: 2,
      });
      // Chrome heel wing
      ctx.beginPath();
      ctx.moveTo(-6, -1);
      ctx.lineTo(-11.5, -4.5);
      ctx.lineTo(-8.5, 0.5);
      ctx.lineTo(-11, 1.5);
      ctx.lineTo(-5.5, 2);
      ctx.closePath();
      ctx.fillStyle = '#E6EEF2';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    } else {
      // Tier 3: Retro 1950s White-and-Teal Roller Skates with spinning cherry wheels
      drawInkedRoundedRect(ctx, -6.2, -4.5, 12.5, 6.4, 2.6, {
        fill: '#FFFFFF',
        shadow: '#DCE6EA',
        lineWidth: 2,
      });
      ctx.fillStyle = '#1FA2A8';
      ctx.fillRect(-4.5, -2.5, 8.5, 2.1);
      // Silver chassis bar
      ctx.fillStyle = '#B8C7CE';
      ctx.fillRect(-5.5, 1.5, 11, 1.8);
      // Twin spinning cherry-red quad wheels
      const wheelSpin = isMoving ? timeSec * 18 : 0;
      for (const wx of [-3.5, 3.8]) {
        ctx.beginPath();
        ctx.arc(wx, 4.4, 2.7, 0, Math.PI * 2);
        ctx.fillStyle = '#E63946';
        ctx.fill();
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.strokeStyle = '#FFFDF7';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(wx + Math.cos(wheelSpin) * 1.8, 4.4 + Math.sin(wheelSpin) * 1.8);
        ctx.lineTo(wx - Math.cos(wheelSpin) * 1.8, 4.4 - Math.sin(wheelSpin) * 1.8);
        ctx.stroke();
      }
    }
    } finally {
      ctx.restore();
    }
  }
}

function drawWaitressHat(
  ctx: CanvasRenderingContext2D,
  hat: HatId,
  timeSec: number,
  layer: 'behind_face' | 'over_face',
): void {
  if (hat === 'none') return;

  if (hat === 'astro_helmet') {
    // Bubble glass helmet renders AFTER face so Dizzy's eyes stay crisp inside!
    if (layer !== 'over_face') return;
    ctx.save();
    try {
      // Brushed chrome neck collar
      drawInkedRoundedRect(ctx, -14, -36, 28, 5, 2.5, {
        fill: '#B8C7CE',
        highlight: '#FFFFFF',
        shadow: '#7E909A',
        lineWidth: 1.8,
      });
      // Translucent bubble dome
      ctx.beginPath();
      ctx.arc(0, -49, 17.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(175, 240, 255, 0.30)';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      // Curved white glass specular reflection
      ctx.beginPath();
      ctx.arc(-5, -54, 8.5, Math.PI * 1.05, Math.PI * 1.55);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      // Bouncing gold spring antenna
      const antSway = Math.sin(timeSec * 8) * 2.5;
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -66.5);
      ctx.quadraticCurveTo(antSway * 0.5, -71, antSway, -75);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(antSway, -76, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#FFD166';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } finally {
      ctx.restore();
    }
    return;
  }

  if (layer !== 'behind_face') return;

  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

  switch (hat) {
    case 'diner_visor': {
      // Soda-jerk striped visor band
      drawInkedRoundedRect(ctx, -13.5, -60, 27, 7, 3, {
        fill: '#1FA2A8',
        highlight: '#4BCAD0',
        lineWidth: 2,
      });
      ctx.fillStyle = '#FFFDF7';
      ctx.fillRect(-8, -59, 4, 5);
      ctx.fillRect(0, -59, 4, 5);
      ctx.fillRect(8, -59, 3.5, 5);
      // Curved glossy visor brim
      ctx.beginPath();
      ctx.moveTo(-13, -55);
      ctx.quadraticCurveTo(2, -59, 17, -53);
      ctx.quadraticCurveTo(2, -51, -13, -55);
      ctx.closePath();
      ctx.fillStyle = '#14757A';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2;
      ctx.stroke();
      break;
    }

    case 'red_bandanna': {
      // Cherry-red polka-dot headscarf across crown
      ctx.beginPath();
      ctx.arc(0, -52, 13.8, Math.PI * 1.05, Math.PI * 1.95);
      ctx.lineTo(13, -53);
      ctx.quadraticCurveTo(0, -57, -13, -53);
      ctx.closePath();
      ctx.fillStyle = '#E63946';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2;
      ctx.stroke();
      // White polka dots
      ctx.fillStyle = '#FFFFFF';
      for (const [dx, dy] of [
        [-7, -58],
        [-1, -61],
        [6, -58],
      ]) {
        ctx.beginPath();
        ctx.arc(dx, dy, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      // Perky double-loop knot at top-right
      traceEllipsePath(ctx, 10, -64, 4.5, 2.8, -0.5);
      ctx.fillStyle = '#E63946';
      ctx.fill();
      ctx.stroke();
      traceEllipsePath(ctx, 13.5, -60, 4, 2.5, 0.4);
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'coffee_beanie': {
      // Espresso knit dome
      ctx.beginPath();
      ctx.arc(0, -55, 13.8, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = '#6F3E28';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2.1;
      ctx.stroke();
      // Ribbed knit stitch lines
      ctx.strokeStyle = '#4B2818';
      ctx.lineWidth = 1.4;
      for (const rx of [-6, 0, 6]) {
        ctx.beginPath();
        ctx.moveTo(rx, -67.5 + Math.abs(rx) * 0.4);
        ctx.lineTo(rx, -56);
        ctx.stroke();
      }
      // Folded caramel cuff + tiny cream cup stitch
      drawInkedRoundedRect(ctx, -14.5, -58, 29, 6.5, 3, {
        fill: '#C48A5A',
        highlight: '#DEA87A',
        lineWidth: 2,
      });
      ctx.fillStyle = '#FFFDF7';
      ctx.fillRect(-2.5, -56.5, 5, 3.8);
      break;
    }

    case 'sailor_cap': {
      // Crisp white nautical cap
      ctx.beginPath();
      ctx.moveTo(-14, -56);
      ctx.quadraticCurveTo(-16, -68, 0, -69);
      ctx.quadraticCurveTo(16, -68, 14, -56);
      ctx.closePath();
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2.1;
      ctx.stroke();
      // Navy band + gold anchor emblem
      drawInkedRoundedRect(ctx, -13.5, -59, 27, 5, 2, {
        fill: '#1D3557',
        lineWidth: 1.8,
      });
      ctx.beginPath();
      ctx.arc(0, -56.5, 2, 0, Math.PI * 2);
      ctx.fillStyle = '#FFD166';
      ctx.fill();
      break;
    }

    case 'golden_crown': {
      // 3-peak Hashville gold crown
      ctx.beginPath();
      ctx.moveTo(-11, -57);
      ctx.lineTo(-12.5, -70);
      ctx.lineTo(-5.5, -63.5);
      ctx.lineTo(0, -73);
      ctx.lineTo(5.5, -63.5);
      ctx.lineTo(12.5, -70);
      ctx.lineTo(11, -57);
      ctx.closePath();
      ctx.fillStyle = '#FFB703';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2.1;
      ctx.stroke();
      // Highlight rim + gems
      ctx.fillStyle = '#FFE066';
      ctx.fillRect(-9.5, -60.5, 19, 2.2);
      ctx.beginPath();
      ctx.arc(0, -61.5, 2.3, 0, Math.PI * 2);
      ctx.fillStyle = '#E63946';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(-6.2, -60.8, 1.7, 0, Math.PI * 2);
      ctx.arc(6.2, -60.8, 1.7, 0, Math.PI * 2);
      ctx.fillStyle = '#1FA2A8';
      ctx.fill();
      if (Math.sin(timeSec * 6) > 0.25) {
        drawSparkleStar(ctx, 11, -72, 4.2, '#FFF8D6');
      }
      break;
    }
  }
  } finally {
    ctx.restore();
  }
}

function drawCarryItem(
  ctx: CanvasRenderingContext2D,
  item: CarryItem,
  x: number,
  y: number,
  timeMs: number,
): void {
  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

  switch (item.kind) {
    case 'ORDER_TICKET': {
      drawTicketSlip(ctx, x, y);
      if (item.tableNumber !== undefined) {
        ctx.fillStyle = INK_PRIMARY;
        ctx.font = 'bold 8px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`#${item.tableNumber}`, x, y + 13);
      }
      break;
    }

    case 'COOKED_DISH': {
      const dishes = item.tray ?? [item.dishId];
      dishes.forEach((id, i) => drawDishIllustration(ctx, id, x + (i - (dishes.length - 1) / 2) * 12,
        y + (i % 2) * 3, dishes.length === 1 ? .94 : .62,
        { withPlate: true, steam: i === 0, timeMs }));
      if (item.tableNumber !== undefined) {
        drawInkedRoundedRect(ctx, x - 10, y + 8, 20, 11, 4, {
          fill: '#FFE066',
          lineWidth: 1.5,
        });
        ctx.fillStyle = INK_PRIMARY;
        ctx.font = 'bold 8.5px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`#${item.tableNumber}`, x, y + 13.5);
      }
      break;
    }

    case 'COFFEE_CUP': {
      drawCoffeeMug(ctx, x, y, 0.92, { steam: true, timeMs });
      break;
    }

    case 'MENU': {
      if (sprite(ctx, 'props', 14, x, y, 24)) break;
      drawInkedRoundedRect(ctx, x - 7, y - 8.5, 14, 17, 2.5, {
        fill: '#C93B3B',
        highlight: '#E85D5D',
        lineWidth: 1.8,
      });
      ctx.strokeStyle = '#FFF3D1';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(x - 4.2, y - 7);
      ctx.lineTo(x - 4.2, y + 7);
      ctx.stroke();
      ctx.fillStyle = '#FFE066';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('M', x + 1.5, y + 0.5);
      break;
    }

    case 'SNACK_PLATE': {
      traceEllipsePath(ctx, x, y + 2, 12, 8.2);
      ctx.fillStyle = '#FFF5DC';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      drawDishIllustration(ctx, item.dishId, x, y - 1, 0.72, {
        withPlate: false,
        timeMs,
      });
      drawSparkleStar(ctx, x + 9, y - 7, 3.2, '#FFD166');
      break;
    }

    case 'DIRTY_DISHES': {
      const stack = Math.max(
        2,
        Math.min(6, Math.round(safeNum(item.dishCount ?? 2, 2))),
      );
      if (sprite(ctx, 'service', 3, x, y, 32, 24 + stack * 2)) break;
      for (let i = 0; i < stack; i++) {
        const py = y + 5 - i * 4.2;
        const tilt = i % 2 === 0 ? -1.5 : 1.5;
        traceEllipsePath(ctx, x + tilt, py, 11.5, 5.2);
        ctx.fillStyle = i % 2 === 0 ? '#E0DCD3' : '#CFC9BC';
        ctx.fill();
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 1.7;
        ctx.stroke();
        ctx.fillStyle = '#8B6F47';
        ctx.beginPath();
        ctx.arc(x + tilt - 2, py, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      // Protruding silver fork
      ctx.strokeStyle = '#9FB0B8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + 4, y - stack * 2);
      ctx.lineTo(x + 12, y - stack * 2 - 7);
      ctx.stroke();
      break;
    }
  }
  } finally {
    ctx.restore();
  }
}

function drawWaitressFreeArm(
  ctx: CanvasRenderingContext2D,
  side: -1 | 1,
  animState: WaitressState['animState'],
  isVaulting: boolean,
  stride: number,
): void {
  // Puffy violet waitress sleeve cap
  ctx.beginPath();
  ctx.arc(side * 10.5, -31.5, 4.2, 0, Math.PI * 2);
  ctx.fillStyle = side < 0 ? '#A56BC9' : '#7B3FA0';
  ctx.fill();
  ctx.strokeStyle = INK_PRIMARY;
  ctx.lineWidth = 2;
  ctx.stroke();

  let elbowX = side * 17.5;
  let elbowY = -24.5;
  let handX = side * 12.5;
  let handY = -18.5;

  if (isVaulting || animState === 'vault') {
    // Dynamic upward leap balance pose
    elbowX = side * 17.5;
    elbowY = -36;
    handX = side * 21.5;
    handY = -43;
  } else if (animState === 'walk' || animState === 'skate_dash') {
    // Crisp 10Hz opposite-phase arm swing synced to leg stride
    const swing = side * stride * 7.5;
    elbowX = side * 14.5;
    elbowY = -23 + swing * 0.4;
    handX = side * 16.5;
    handY = -16 + swing;
  } else {
    // Friendly original waitress hip-resting pose ('idle', 'serve', etc.)
    elbowX = side * 17.5;
    elbowY = -24.5;
    handX = side * 12.5;
    handY = -18.5;
  }

  // Inked outer arm contour + cel peach fill
  ctx.beginPath();
  ctx.moveTo(side * 10.5, -30.5);
  ctx.lineTo(elbowX, elbowY);
  ctx.lineTo(handX, handY);
  ctx.strokeStyle = INK_PRIMARY;
  ctx.lineWidth = 5.4;
  ctx.stroke();
  ctx.strokeStyle = '#FAD0B4';
  ctx.lineWidth = 2.8;
  ctx.stroke();

  // Rounded peach hand
  ctx.beginPath();
  ctx.arc(handX, handY, 2.7, 0, Math.PI * 2);
  ctx.fillStyle = '#FAD0B4';
  ctx.fill();
  ctx.strokeStyle = INK_PRIMARY;
  ctx.lineWidth = 1.6;
  ctx.stroke();
}

export function drawWaitress(
  ctx: CanvasRenderingContext2D,
  waitress: WaitressState,
  timeSec: number,
  reaction?: DizzyReaction,
  motion?: DizzyMotion,
): void {
  const fx = safeNum(waitress.pos.x);
  const dressed = Boolean(typeof ctx.drawImage === 'function' && artwork('dizzy') && artwork('outfits'));
  // The path coordinate marks Dizzy's standing point. Leave the pass and
  // booth placards visible behind the taller silhouette.
  const fy = safeNum(waitress.pos.y) + (dressed ? 16 : 0);
  const vx = safeNum(waitress.vel.x);
  const vy = safeNum(waitress.vel.y);
  const speedMag = Math.hypot(vx, vy);
  const isMoving =
    speedMag > 12 || waitress.animState === 'walk' || waitress.animState === 'skate_dash';
  const isVaulting = waitress.isVaulting || waitress.animState === 'vault';
  const vaultP = clamp(waitress.vaultProgress, 0, 1);
  const timeMs = timeSec * 1000;

  // Parabolic jump offset for Fast Dizzy table vaulting
  const jumpOffsetY = isVaulting ? -4 * vaultP * (1 - vaultP) * 56 : 0;
  const stride = isMoving ? Math.sin(timeSec * 20) : 0;

  let bobY = 0;
  let tiltRad = 0;
  switch (waitress.animState) {
    case 'idle':
      bobY = Math.sin(timeSec * 3.2) * 1.6;
      break;
    case 'walk':
      bobY = -Math.abs(stride) * 3.8;
      tiltRad = clamp(vx / 350, -0.1, 0.1);
      break;
    case 'skate_dash':
      bobY = Math.sin(timeSec * 14) * 1.8 - 1.5;
      tiltRad = vx !== 0 ? Math.sign(vx) * 0.15 : 0.12;
      break;
    case 'vault':
      tiltRad = (0.5 - vaultP) * 0.35;
      break;
    case 'scribble':
      bobY = Math.sin(timeSec * 18) * 1.2;
      break;
    case 'serve':
      bobY = 2.5;
      tiltRad = waitress.facing === 'left' ? -0.1 : 0.1;
      break;
    case 'mop_spill':
      tiltRad = Math.sin(timeSec * 14) * 0.14;
      bobY = Math.abs(Math.sin(timeSec * 14)) * 2.2;
      break;
    case 'soothe':
      bobY = Math.sin(timeSec * 6) * 2;
      break;
    case 'celebrate':
      bobY = -Math.abs(Math.sin(timeSec * 9)) * 13;
      break;
  }
  if (isVaulting && waitress.animState !== 'vault') {
    tiltRad = (0.5 - vaultP) * 0.35;
  }

  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Grounded floor shadow stays on floor even when vaulting over booths!
    const shadowScale = isVaulting ? 1 - 0.38 * Math.sin(vaultP * Math.PI) : 1;
    const shadowAlpha = isVaulting ? 0.24 * (1 - 0.4 * Math.sin(vaultP * Math.PI)) : 0.24;
    drawShadowEllipse(ctx, fx, fy + 2, 18 * shadowScale, 7.5 * shadowScale, shadowAlpha);

    // Speed lines / comic skate & vault trails behind Dizzy
    if (
      waitress.animState === 'skate_dash' ||
      (waitress.shoeTier >= 3 && isMoving) ||
      (waitress.shoeTier >= 2 && speedMag > 20) ||
      isVaulting
    ) {
      const dirX = speedMag > 5 ? -vx / speedMag : waitress.facing === 'left' ? 1 : -1;
      const dirY = speedMag > 5 ? -vy / speedMag : 0;
      ctx.save();
      try {
        for (let i = 0; i < 3; i++) {
          const spread = (i - 1) * 11;
          const len = isVaulting ? 26 : waitress.shoeTier >= 3 ? 28 : 16;
          ctx.strokeStyle = i === 1 ? '#A56BC9' : '#FFFFFF';
          ctx.globalAlpha = 0.72;
          ctx.lineWidth = i === 1 ? 2.6 : 1.8;
          ctx.beginPath();
          ctx.moveTo(fx + dirX * 12, fy - 24 + jumpOffsetY + spread);
          ctx.lineTo(fx + dirX * (12 + len), fy - 24 + jumpOffsetY + spread + dirY * len);
          ctx.stroke();
        }
      } finally {
        ctx.restore();
      }
    }

    if (isMoving && !isVaulting && speedMag > 0) {
      for (let i = 0; i < 4; i++) {
        const p = posMod1(timeSec * 3.8 + i / 4);
        traceEllipsePath(ctx, fx - vx / speedMag * 38 * p + (i % 2 ? -6 : 6),
          fy - vy / speedMag * 38 * p - p * p * 8, 6 * (1-p), 4 * (1-p));
        ctx.fillStyle = 'rgba(255,241,200,.64)';
        ctx.fill();
      }
    }
    if (dressed) {
      ctx.translate(fx, fy + jumpOffsetY + (waitress.animState === 'celebrate' ? bobY : 0));
      ctx.scale(FIGURE_SCALE, FIGURE_SCALE);
      dizzyFigure(ctx, waitress, timeSec, (i, x, y, scale = 1) => {
        ctx.save();
        try {
          ctx.translate(x, y);
          if (scale !== 1) ctx.scale(scale, scale);
          ctx.rotate(stride * .065);
          drawChromeBevel(ctx, -17, 5, 34, 4, 2, { ribs: 0, lineWidth: 1.4 });
          drawCarryItem(ctx, waitress.hands[i], 0, 0, timeMs);
        } finally { ctx.restore(); }
      }, reaction, motion);
      return;
    }
    // Body transform at ground anchor + bob + jump + lean
    ctx.save();
    try {
      ctx.translate(fx, fy + bobY + jumpOffsetY);
      ctx.rotate(tiltRad * 1.28);
      const spring = isMoving ? stride * .043 : Math.sin(timeSec * 3.2) * .012;
      ctx.scale(1.12 - spring, 1.12 + spring);

      const faceFlipX = waitress.facing === 'left' ? -1 : 1;
      const facingUp = waitress.facing === 'up';

      // Shoes & legs
      drawWaitressShoes(ctx, waitress.shoeTier, stride, isMoving, isVaulting, timeSec);

      // Side tail drawn behind head when facing down/left/right
      const ponySwing = isMoving ? -stride * 0.18 : Math.sin(timeSec * 3.2) * 0.06;
      if (!facingUp && !artwork('dizzy')) {
        ctx.save();
        try {
          ctx.scale(faceFlipX, 1);
          ctx.translate(-10, -52);
          ctx.rotate(ponySwing);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.bezierCurveTo(-14, -4, -18, 12, -8, 19);
          ctx.bezierCurveTo(-2, 13, -3, 6, 2, 4);
          ctx.closePath();
          ctx.fillStyle = '#2B2F77';
          ctx.fill();
          ctx.strokeStyle = INK_PRIMARY;
          ctx.lineWidth = 2.4;
          ctx.stroke();
          // Indigo cel highlight crescent
          ctx.beginPath();
          ctx.arc(-7, 5, 4.5, Math.PI * 0.8, Math.PI * 1.6);
          ctx.strokeStyle = '#5B6CE0';
          ctx.lineWidth = 2.2;
          ctx.stroke();
          // Violet hair scrunchie
          ctx.beginPath();
          ctx.arc(-1, 1.5, 3.2, 0, Math.PI * 2);
          ctx.fillStyle = '#7B3FA0';
          ctx.fill();
          ctx.strokeStyle = INK_PRIMARY;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        } finally {
          ctx.restore();
        }
      }

  // Violet waitress dress (A-line flared skirt + fitted bodice)
  ctx.beginPath();
  ctx.moveTo(-10, -35);
  ctx.lineTo(10, -35);
  ctx.lineTo(15.5, -10);
  ctx.quadraticCurveTo(0, -6.5, -15.5, -10);
  ctx.closePath();
  ctx.fillStyle = '#7B3FA0';
  ctx.fill();
  // Dress top-left highlight + right shadow
  ctx.fillStyle = '#A56BC9';
  ctx.beginPath();
  ctx.moveTo(-9, -34);
  ctx.lineTo(-2, -34);
  ctx.lineTo(-5, -11);
  ctx.lineTo(-13, -11);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#4F2370';
  ctx.beginPath();
  ctx.moveTo(5, -34);
  ctx.lineTo(9.5, -34);
  ctx.lineTo(14, -11);
  ctx.lineTo(7, -11);
  ctx.closePath();
  ctx.fill();
  // Dress outer ink
  ctx.beginPath();
  ctx.moveTo(-10, -35);
  ctx.lineTo(10, -35);
  ctx.lineTo(15.5, -10);
  ctx.quadraticCurveTo(0, -6.5, -15.5, -10);
  ctx.closePath();
  ctx.strokeStyle = INK_PRIMARY;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Coral neck bow (original look, no Peter-Pan collar)
  ctx.fillStyle = '#FF7A59';
  ctx.strokeStyle = INK_PRIMARY;
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.moveTo(-7.5, -35);
  ctx.quadraticCurveTo(-3, -29, 0, -32.5);
  ctx.quadraticCurveTo(3, -29, 7.5, -35);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.save();
  try {
    ctx.translate(stride*1.8,0);
    ctx.rotate(stride * .042);
  // Ruffled white waist apron (front pocket or rear bow if facingUp)
  if (facingUp) {
    ctx.fillStyle = '#fff0d7';
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 1.8;
    ctx.fillRect(-10, -25, 20, 4);
    ctx.strokeRect(-10, -25, 20, 4);
    // Cute rear apron bow tie
    traceEllipsePath(ctx, -5, -23, 5, 3.2, -0.35);
    ctx.fill();
    ctx.stroke();
    traceEllipsePath(ctx, 5, -23, 5, 3.2, 0.35);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(-10, -25);
    ctx.quadraticCurveTo(0,-23,10,-25);
    ctx.lineTo(12,-15);
    ctx.quadraticCurveTo(11,-10,6,-13);
    ctx.quadraticCurveTo(0,-9,-6,-13);
    ctx.quadraticCurveTo(-11,-10,-12,-15);
    ctx.closePath();
    ctx.fillStyle = '#fff9ed';
    ctx.fill();
    ctx.strokeStyle = '#5d2c44';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#efadc2';
    ctx.fillRect(-9,-23,18,2);
    ctx.beginPath();
    ctx.moveTo(-3,-19);
    ctx.quadraticCurveTo(0,-22,3,-19);
    ctx.lineTo(0,-15);
    ctx.closePath();
    ctx.fillStyle='#eb2944';
    ctx.fill();
  }

  } finally { ctx.restore(); }

  // Arms (animated per WaitressAnimState, including natural arms whenever empty-handed / free-sided)
  const isArmOverride =
    waitress.animState === 'celebrate' ||
    waitress.animState === 'mop_spill' ||
    waitress.animState === 'scribble' ||
    waitress.animState === 'soothe';

  ctx.strokeStyle = INK_PRIMARY;
  ctx.lineWidth = 2.2;
  ctx.fillStyle = '#FAD0B4';
  if (waitress.animState === 'celebrate') {
    // Both arms raised high in V-pose
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 10, -32);
      ctx.lineTo(side * 20, -49);
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 6.2;
      ctx.stroke();
      ctx.strokeStyle = '#FAD0B4';
      ctx.lineWidth = 3.2;
      ctx.stroke();
    }
    drawSparkleStar(ctx, -20, -56, 5.5, '#FFE066');
    drawSparkleStar(ctx, 21, -54, 4.8, '#FFE066');
  } else if (waitress.animState === 'mop_spill') {
    const mopSweep = Math.sin(timeSec * 14) * 14;
    // Wooden mop handle + shaggy cream/cyan mop head
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.moveTo(6, -30);
    ctx.lineTo(mopSweep, -2);
    ctx.stroke();
    ctx.strokeStyle = '#B87B46';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    // Both forearms gripping mop handle
    for (const [sx, sy, gx, gy] of [
      [-10, -30, 3 + mopSweep * 0.2, -22],
      [10, -30, 5 + mopSweep * 0.1, -26],
    ]) {
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(gx, gy);
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = '#FAD0B4';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    traceEllipsePath(ctx, mopSweep, -1, 11, 5.2);
    ctx.fillStyle = '#E8F7F7';
    ctx.fill();
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 2;
    ctx.stroke();
    // Rising iridescent soap bubbles
    for (let i = 0; i < 3; i++) {
      const bPhase = posMod1(timeSec * 1.8 + i * 0.35);
      ctx.beginPath();
      ctx.arc(mopSweep + (i - 1) * 7, -6 - bPhase * 22, 2.8 + (i % 2), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(180, 244, 255, 0.72)';
      ctx.fill();
      ctx.strokeStyle = '#A56BC9';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  } else if (waitress.animState === 'scribble') {
    // Mini notepad in left hand + rapid writing pencil in right hand
    drawInkedRoundedRect(ctx, -20, -34, 11, 13, 2, {
      fill: '#FFFDF7',
      lineWidth: 1.8,
    });
    const penOsc = Math.sin(timeSec * 28) * 3;
    ctx.strokeStyle = '#FFB703';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-12 + penOsc, -29);
    ctx.lineTo(-4 + penOsc, -36);
    ctx.stroke();
    // Animated ink scribble sparks
    ctx.strokeStyle = '#2577E8';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-18, -30);
    ctx.lineTo(-12, -30);
    ctx.moveTo(-18, -26);
    ctx.lineTo(-13 + penOsc * 0.4, -26);
    ctx.stroke();
  } else if (waitress.animState === 'soothe') {
    if (waitress.hands.length < 1) {
      drawWaitressFreeArm(ctx, -1, 'idle', false, 0);
    }
    const waveAngle = Math.sin(timeSec * 10) * 0.45;
    ctx.save();
    try {
      ctx.translate(11, -31);
      ctx.rotate(-0.9 + waveAngle);
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(14, -4);
      ctx.stroke();
      ctx.strokeStyle = '#FAD0B4';
      ctx.lineWidth = 3;
      ctx.stroke();
    } finally {
      ctx.restore();
    }
    // Friendly welcoming pink glow arc
    ctx.strokeStyle = '#FF758F';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(24, -44, 6, -Math.PI * 0.65, Math.PI * 0.15);
    ctx.stroke();
  } else if (!isArmOverride) {
    // Draw original inked cel-shaded waitress arm on every unoccupied side (left slot 0, right slot 1)
    if (waitress.hands.length < 1) {
      drawWaitressFreeArm(ctx, -1, waitress.animState, isVaulting, stride);
    }
    if (waitress.hands.length < 2) {
      drawWaitressFreeArm(ctx, 1, waitress.animState, isVaulting, stride);
    }
  }

  // Head
  ctx.save();
  try {
    ctx.scale(faceFlipX, 1);

    const blink = posMod1(timeSec / 4.2) > .96 || waitress.animState === 'celebrate';
    const face = facingUp ? 3 : blink ? 1 : waitress.facing === 'down' ? 2 : 0;
    const bounce = isMoving ? Math.sin(timeSec * 20 - .9) * 1.85 : .6 * Math.sin(timeSec * 3);
    ctx.translate(0, bounce);
    if (artwork('dizzy') && typeof ctx.drawImage === 'function') {
      if (face < 2) ctx.scale(-1, 1);
      ctx.translate(0, -51);
      drawDizzyHead(ctx, waitress.equippedHat, face, 43, timeSec);
      if (face < 2) ctx.scale(-1, 1);
      ctx.translate(0, -5);
      ctx.scale(1.08, 1);
    } else {
    // Head oval
    ctx.beginPath();
    ctx.arc(0, -48, 13.5, 0, Math.PI * 2);
    ctx.fillStyle = '#FAD0B4';
    ctx.fill();
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Indigo hair crown & original side-swept bangs (clean branch: zero double-ring on facingUp!)
    ctx.fillStyle = '#2B2F77';
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 2.3;
    if (facingUp) {
      ctx.beginPath();
      ctx.arc(0, -48.5, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(0, -50, 14, Math.PI * 0.92, Math.PI * 2.08);
      ctx.quadraticCurveTo(6, -54, -2, -55);
      ctx.quadraticCurveTo(-8, -51, -13.5, -47);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Hair cel highlight arc
    ctx.beginPath();
    ctx.arc(-2, -55, 8.5, Math.PI * 1.15, Math.PI * 1.75);
    ctx.strokeStyle = '#5B6CE0';
    ctx.lineWidth = 2.3;
    ctx.stroke();

    // Twin space-buns (original hairstyle) with coral scrunchies
    for (const bunX of [-10.5, 10.5]) {
      ctx.beginPath();
      ctx.arc(bunX, -60.5, 5.4, 0, Math.PI * 2);
      ctx.fillStyle = '#2B2F77';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2.1;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(bunX, -57, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = '#FF7A59';
      ctx.fill();
      ctx.stroke();
    }

    if (facingUp) {
      // Rear ponytail bobbing cleanly in back
      ctx.save();
      try {
        ctx.translate(0, -46);
        ctx.rotate(ponySwing);
        traceEllipsePath(ctx, 0, 8, 6.5, 9.5);
        ctx.fillStyle = '#2B2F77';
        ctx.fill();
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, -1, 3.6, 0, Math.PI * 2);
        ctx.fillStyle = '#7B3FA0';
        ctx.fill();
        ctx.stroke();
      } finally {
        ctx.restore();
      }
    } else {
      // Expressive  eyes (blink every 4.2s)
      const eyeBlink = posMod1(timeSec / 4.2) > 4.08 / 4.2;
      const eyeOffsetX = waitress.facing === 'down' ? 0 : 2.2;
      for (const ex of [-4.5 + eyeOffsetX, 4.5 + eyeOffsetX]) {
        if (eyeBlink) {
          ctx.strokeStyle = INK_DEEP;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(ex - 2.2, -47);
          ctx.lineTo(ex + 2.2, -47);
          ctx.stroke();
        } else {
          traceEllipsePath(ctx, ex, -47.2, 2.2, 3);
          ctx.fillStyle = INK_DEEP;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(ex - 0.7, -48.3, 0.9, 0, Math.PI * 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
        }
      }
      // Rosy cheeks
      ctx.fillStyle = 'rgba(244, 140, 140, 0.48)';
      traceEllipsePath(ctx, -7 + eyeOffsetX * 0.5, -43.5, 2.6, 1.6);
      ctx.fill();
      traceEllipsePath(ctx, 7 + eyeOffsetX * 0.5, -43.5, 2.6, 1.6);
      ctx.fill();

      // Cheerful diner smile
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      if (waitress.animState === 'celebrate') {
        ctx.arc(eyeOffsetX * 0.6, -42.5, 4.2, 0.1, Math.PI - 0.1);
        ctx.fillStyle = '#E63946';
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.arc(eyeOffsetX * 0.6, -43.2, 3.5, 0.2, Math.PI - 0.2);
        ctx.stroke();
      }
    }

    // Procedural headgear belongs only to the fallback character.
    drawWaitressHat(ctx, waitress.equippedHat, timeSec, 'behind_face');
    drawWaitressHat(ctx, waitress.equippedHat, timeSec, 'over_face');
    }
  } finally {
    ctx.restore(); // end faceFlipX
  }

  if (!isMoving && waitress.currentTask?.actionType === 'CLEAR_DISHES') {
    const wipe = Math.sin(timeSec * 21) * 11;
    drawInkedRoundedRect(ctx, wipe - 8, -20, 16, 9, 4, { fill:'#bcf8ff', shadow:'#55adca' });
    traceEllipsePath(ctx, wipe, -21, 5, 4);
    ctx.fillStyle='#ffc392'; ctx.fill(); ctx.stroke();
    glint(ctx, -wipe, -16, 4);
  }

  // Carried Items in 2-hand or 4-hand layout (unflipped so #N labels read cleanly!)
  const useFourHands = waitress.maxHands === 4 || waitress.hands.length > 2;
  const handAnchors: Vec2[] = useFourHands
    ? [
        { x: -25, y: -24 },
        { x: 25, y: -24 },
        { x: -29, y: -45 },
        { x: 29, y: -45 },
      ]
    : [
        { x: -23, y: -29 },
        { x: 23, y: -29 },
      ];

  for (let i = 0; i < Math.min(waitress.hands.length, handAnchors.length); i++) {
    const anchor = handAnchors[i];
    // Violet sleeve cap on carried-item lower sides
    if (i < 2) {
      const capSide = anchor.x < 0 ? -1 : 1;
      ctx.beginPath();
      ctx.arc(capSide * 10.5, -31.5, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = capSide < 0 ? '#A56BC9' : '#7B3FA0';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    // Forearm / upper-tray balance strut
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = i >= 2 ? 2.4 : 4.8;
    ctx.beginPath();
    ctx.moveTo(anchor.x < 0 ? -10 : 10, i >= 2 ? -33 : -29);
    ctx.lineTo(anchor.x, anchor.y + 4);
    ctx.stroke();
    if (i < 2) {
      ctx.strokeStyle = '#FAD0B4';
      ctx.lineWidth = 2.6;
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#D9E2E6';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    ctx.save();
    try {
      ctx.translate(anchor.x, anchor.y);
      ctx.rotate(-tiltRad + stride * .079);
      drawChromeBevel(ctx, -16, 4, 32, 4, 2, {ribs:0, lineWidth:1.2});
      drawCarryItem(ctx, waitress.hands[i], 0, 0, timeMs);
    } finally { ctx.restore(); }
  }

    } finally {
      ctx.restore(); // end body transform
    }
  } finally {
    ctx.restore(); // end outer drawWaitress
  }
}

// ============================================================================
// 2. CHEF RIG & ORDER SLINGSHOT PROJECTILES
// ============================================================================

/**
 * Shared original Chef Bram upper-body character rig (coat, buttons,
 * neckerchief, head, separate side hair tufts, eyes + catchlights, rosy cheeks,
 * curled mustache, warm smile, and 2-pass zero-seam slouchy green beret).
 * Used identically by in-kitchen drawChef() and Title Screen storefront Chef Bram!
 */
export function drawChefUpperBody(
  ctx: CanvasRenderingContext2D,
  neckerchiefColor: string,
  action = 'idle',
  timeSec = 0,
  handoff = 0,
): void {
  const suit = artwork('heads') && costume(15, 'red', false, 3);
  if (suit && typeof ctx.drawImage === 'function') {
    drawTorso(ctx, suit);
    const cooking = action === 'cooking';
    const raised = action === 'celebrate';
    const plating = action === 'plating';
    const lift = handoff <= .5 ? 2 * handoff : 2 - 2 * handoff;
    const reach = handoff <= .5 ? 23 - 10 * lift : 30 - 17 * lift;
    chefArm(ctx, suit, -1, cooking ? chefChop(timeSec) : plating ? reach : 30, cooking || plating);
    chefArm(ctx, suit, 1, raised ? 12 : 30, raised);
    ctx.save();
    try {
      ctx.translate(0, 73);
      drawNeck(ctx, '#fcad77', 10);
    } finally { ctx.restore(); }
    sprite(ctx, 'heads', 15, 0, -12.6, HEAD_SIZE);
    return;
  }
  // Slate-blue double-breasted chef coat torso
  drawInkedRoundedRect(ctx, -20, 7, 40, 36, 9, {
    fill: '#3E4A5E',
    shadow: '#2A3342',
    lineWidth: 2.5,
  });
  // Double-breasted buttons
  ctx.fillStyle = '#FFB703';
  for (const [bx, by] of [
    [-5, 18],
    [5, 18],
    [-5, 26],
    [5, 26],
  ]) {
    ctx.beginPath();
    ctx.arc(bx, by, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  // Venue-themed chef neckerchief
  ctx.beginPath();
  ctx.moveTo(-10, 8);
  ctx.lineTo(10, 8);
  ctx.lineTo(0, 16);
  ctx.closePath();
  ctx.fillStyle = neckerchiefColor;
  ctx.fill();
  ctx.strokeStyle = INK_PRIMARY;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  if (sprite(ctx, 'heads', 15, 0, -6, HEAD_SIZE)) return;
  // Head
  ctx.beginPath();
  ctx.arc(0, -4, 13.8, 0, Math.PI * 2);
  ctx.fillStyle = '#F3C29F';
  ctx.fill();
  ctx.strokeStyle = INK_PRIMARY;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Brown side hair tufts (separate beginPath per tuft -> zero horizontal ink slash!)
  ctx.fillStyle = '#C2410C';
  ctx.strokeStyle = INK_PRIMARY;
  ctx.lineWidth = 1.7;
  for (const hx of [-13.2, 13.2]) {
    ctx.beginPath();
    ctx.arc(hx, -5.5, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Friendly brown eyes + crisp white catchlights
  for (const ex of [-4.8, 4.8]) {
    traceEllipsePath(ctx, ex, -5.2, 2.3, 2.8);
    ctx.fillStyle = '#4A2C18';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ex - 0.7, -6.2, 0.9, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
  }
  // Rosy cheeks
  ctx.fillStyle = 'rgba(244, 140, 140, 0.45)';
  traceEllipsePath(ctx, -8.2, -1.2, 2.7, 1.5);
  ctx.fill();
  traceEllipsePath(ctx, 8.2, -1.2, 2.7, 1.5);
  ctx.fill();

  // Cheerful curled brown mustache + warm smile
  ctx.fillStyle = '#C2410C';
  ctx.strokeStyle = INK_PRIMARY;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, 0.2);
  ctx.quadraticCurveTo(-5, -2.5, -8.8, 1.2);
  ctx.quadraticCurveTo(-4.8, 3.6, 0, 1.8);
  ctx.quadraticCurveTo(4.8, 3.6, 8.8, 1.2);
  ctx.quadraticCurveTo(5, -2.5, 0, 0.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 3, 3.6, 0.15, Math.PI - 0.15);
  ctx.strokeStyle = INK_PRIMARY;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Original slouchy forest-green beret chef hat with gold band + stalk (no beret)
  ctx.strokeStyle = INK_PRIMARY;
  ctx.lineWidth = 2.4;
  // Stalk
  ctx.beginPath();
  ctx.moveTo(1, -26);
  ctx.quadraticCurveTo(3, -31, 7, -31.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(7.5, -31.5, 2.4, 0, Math.PI * 2);
  ctx.fillStyle = '#FFB703';
  ctx.fill();
  ctx.stroke();
  // Beret dome, tilted to one side
  ctx.beginPath();
  ctx.moveTo(-15, -13);
  ctx.bezierCurveTo(-19, -26, -6, -31, 6, -28);
  ctx.bezierCurveTo(19, -26, 22, -17, 15, -13);
  ctx.closePath();
  ctx.fillStyle = '#2F7D5B';
  ctx.fill();
  ctx.stroke();
  // Beret cel highlight
  ctx.beginPath();
  ctx.moveTo(-10, -20);
  ctx.quadraticCurveTo(-6, -26, 1, -26.5);
  ctx.strokeStyle = '#58B68A';
  ctx.lineWidth = 2.2;
  ctx.stroke();
  // Gold hatband with tiny spoon-and-whisk motif dots
  drawInkedRoundedRect(ctx, -15, -15, 30, 4.6, 2, {
    fill: '#FFB703',
    shadow: '#D98E00',
    lineWidth: 1.8,
  });
  ctx.fillStyle = INK_PRIMARY;
  for (const px of [-7, 0, 7]) {
    ctx.beginPath();
    ctx.arc(px, -12.7, 0.9, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawChef(
  ctx: CanvasRenderingContext2D,
  kitchen: KitchenState,
  venueId: VenueId,
  timeSec: number,
  left = 392,
  right = 888,
): void {
  const cx = clamp(safeNum(kitchen.chefPos.x, 640), left + 23, right - 23);
  const cy = safeNum(kitchen.chefPos.y, 122);
  const neckerchiefColor =
    venueId === 'lagoon_luau'
      ? '#1FA2A8'
      : venueId === 'moonbase_malt'
        ? '#9B4DCA'
        : '#E63946';

  ctx.save();
  try {
    // Clip strictly inside open Kitchen Pass window (y: 101..158) so Chef Bram NEVER overlaps marquee sign (y: 68..98)!
    ctx.beginPath();
    ctx.rect(left, 101, right - left, 57);
    ctx.clip();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Mounted Order Slingshot Y-bracket visible beside Chef Bram whenever slingshotActive
    if (kitchen.slingshotActive) {
      const bx = clamp(cx + 38, left + 38, right - 28);
      const by = cy + 16;
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 5.4;
      ctx.beginPath();
      ctx.moveTo(bx, by + 16);
      ctx.lineTo(bx, by + 2);
      ctx.lineTo(bx - 10, by - 10);
      ctx.moveTo(bx, by + 2);
      ctx.lineTo(bx + 10, by - 10);
      ctx.stroke();
      ctx.strokeStyle = '#D9E2E6';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      // Red elastic band
      const pull = kitchen.chefAnimState === 'slingshot' ? 9 : 2;
      ctx.strokeStyle = '#E63946';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(bx - 9, by - 9);
      ctx.quadraticCurveTo(bx, by - 9 + pull, bx + 9, by - 9);
      ctx.stroke();
    }

    const handoff = kitchen.passSlots.find(p => p.handoff && p.handoff > 0)?.handoff ?? 0;
    let bobY = Math.sin(timeSec * 2.8) * 1.2;
    let leanX = 0;
    if (kitchen.chefAnimState === 'cooking') {
      bobY = Math.sin(timeSec * 14) * 1.8;
    } else if (kitchen.chefAnimState === 'plating') {
      bobY = Math.abs(kitchen.chefTargetX - cx) > 1
        ? Math.sin(cx * .07) * 1.4
        : 2 * Math.cos(handoff * 2 * Math.PI);
    } else if (kitchen.chefAnimState === 'slingshot') {
      leanX = -3.5;
      bobY = -1.2;
    } else if (kitchen.chefAnimState === 'celebrate') {
      // Bounded celebrate bounce keeps top of beret cleanly at y >= 105 (well below marquee y <= 98!)
      bobY = -Math.abs(Math.sin(timeSec * 10)) * 3.5;
    }

    const chefScale = artwork('heads') ? FIGURE_SCALE : .72;
    ctx.translate(cx + leanX, cy + (artwork('heads') ? 6 : 13.5) + bobY);
    ctx.scale(chefScale, chefScale);

    drawChefUpperBody(ctx, neckerchiefColor, kitchen.chefAnimState, timeSec, handoff);
    if (kitchen.chefAnimState === 'cooking') {
      const chop = chefChop(timeSec) - 1;
      drawInkedRoundedRect(ctx, -41, chop - 2, 15, 10, 2, {fill:'#d6ecff',highlight:'#fff'});
      drawInkedRoundedRect(ctx, -29, chop - 1, 12, 4, 2, {fill:'#663427'});
      chefGrip(ctx, -24, chop + 1);
    }

    if (kitchen.chefAnimState === 'celebrate') {
      // Raised gleaming spatula + star glints (stays strictly inside y >= 105!)
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(24, 13);
      ctx.lineTo(25, -14);
      ctx.stroke();
      drawInkedRoundedRect(ctx, 21, -22, 9, 10, 2, {
        fill: '#D9E2E6',
        highlight: '#FFFFFF',
        lineWidth: 1.6,
      });
      chefGrip(ctx, 24, 12);
      drawSparkleStar(ctx, -20, -24, 4.5, '#FFE066');
      drawSparkleStar(ctx, 20, -25, 4.2, '#FFE066');
    }
  } finally {
    ctx.restore();
  }
}

export function drawSlingshotProjectiles(
  ctx: CanvasRenderingContext2D,
  kitchen: KitchenState,
  timeSec: number,
): void {
  const timeMs = timeSec * 1000;
  for (const proj of kitchen.slingshotProjectiles) {
    const p = clamp(proj.progress, 0, 1);
    const fx = safeNum(proj.fromPos.x);
    const fy = safeNum(proj.fromPos.y);
    const tx = safeNum(proj.toPos.x);
    const ty = safeNum(proj.toPos.y);
    const arcH = 120;

    const gx = fx + (tx - fx) * p;
    const gy = fy + (ty - fy) * p;
    const airY = gy - 4 * p * (1 - p) * arcH;

    // Ground shadow shrinking with altitude
    const heightRatio = 4 * p * (1 - p);
    drawShadowEllipse(
      ctx,
      gx,
      gy,
      14 * (1 - 0.35 * heightRatio),
      6 * (1 - 0.35 * heightRatio),
      0.24 * (1 - 0.4 * heightRatio),
    );

    // Cream-gold parabolic motion trail dots
    ctx.save();
    try {
      for (let k = 1; k <= 5; k++) {
        const pk = Math.max(0, p - k * 0.045);
        const kx = fx + (tx - fx) * pk;
        const ky = fy + (ty - fy) * pk - 4 * pk * (1 - pk) * arcH;
        ctx.globalAlpha = clampAlpha(Math.max(0.1, 0.78 - k * 0.13));
        ctx.beginPath();
        ctx.arc(kx, ky, Math.max(2, 5.2 - k * 0.7), 0, Math.PI * 2);
        ctx.fillStyle = k % 2 === 0 ? '#FFE066' : '#FFFDF7';
        ctx.fill();
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
    } finally {
      ctx.restore();
    }

    // Airborne steaming ceramic plate + dish icon
    ctx.save();
    try {
      ctx.translate(gx, airY);
      ctx.rotate((0.5 - p) * 0.32);
      drawDishIllustration(ctx, proj.dishId, 0, 0, 1.0, {
        withPlate: true,
        steam: true,
        timeMs,
      });
    } finally {
      ctx.restore();
    }
  }
}

// ============================================================================
// 3. ALL 15 CUSTOMER ARCHETYPES + 6 MOOD TIERS + 3Hz FLASH + FLAMING EYES
// ============================================================================

interface ArchetypeStyle {
  skin: string;
  hair: string;
  hairAccent?: string;
  broadness: number;
  heightScale: number;
}

const ARCHETYPE_STYLES: Readonly<Record<CustomerArchetypeId, ArchetypeStyle>> = {
  poppy: { skin: '#ffc298', hair: '#7A462B', broadness: 1.0, heightScale: 1.0 },
  tilly: { skin: '#F5C9AC', hair: '#45283C', broadness: 0.96, heightScale: 1.02 },
  bruno: { skin: '#F4C6A6', hair: '#6B4226', broadness: 1.02, heightScale: 0.98 },
  fizz: { skin: '#F8D4B8', hair: '#8D5524', broadness: 0.9, heightScale: 1.0 },
  jinx: { skin: '#F0BC99', hair: '#2E221E', broadness: 0.96, heightScale: 1.03 },
  odo: { skin: '#EFC0A0', hair: '#C8CED4', broadness: 1.04, heightScale: 0.9 },
  marlowe: { skin: '#ab5533', hair: '#262328', broadness: 0.94, heightScale: 0.94 },
  mopsy: { skin: '#f9dccf', hair: '#2D2936', hairAccent: '#7D78A8', broadness: 0.94, heightScale: 0.97 },
  dahlia: { skin: '#ffb17b', hair: '#D48C3B', broadness: 0.96, heightScale: 1.03 },
  gus: { skin: '#F2C3A3', hair: '#8F6A52', hairAccent: '#D1D5DB', broadness: 1.02, heightScale: 1.02 },
  otto: { skin: '#F6CCA9', hair: '#A6784E', broadness: 1.15, heightScale: 1.02 },
  nook: { skin: '#a75335', hair: '#6E473B', broadness: 0.88, heightScale: 0.92 },
  frankie: { skin: '#ffb178', hair: '#211635', broadness: 1, heightScale: 1.03 },
  leilani: { skin: '#ed9358', hair: '#522026', broadness: .98, heightScale: 1 },
  kai: { skin: '#e18b4b', hair: '#321827', broadness: 1.16, heightScale: 1.02 },
  nova: { skin: '#a75331', hair: '#54285b', broadness: 1, heightScale: 1 },
  wyatt: { skin: '#f5ac73', hair: '#86371e', broadness: 1.06, heightScale: 1.01 },
  freya: { skin: '#ffba87', hair: '#ba481e', broadness: .96, heightScale: 1 },
  roxie: { skin: '#a45532', hair: '#281625', broadness: .97, heightScale: 1.03 },
  hugo: { skin: '#ffbe8b', hair: '#2b1a29', broadness: 1, heightScale: .99 },
  vip_marguerite: { skin: '#F4C0A2', hair: '#8B6D5C', broadness: 1.18, heightScale: 1.04 },
  vip_lola: { skin: '#FAD6BE', hair: '#F5D27B', broadness: 0.96, heightScale: 1.05 },
  vip_baron_crumb: { skin: '#EBC2A8', hair: '#1E1B24', hairAccent: '#E63946', broadness: 1.05, heightScale: 1.08 },
};

function drawCustomerMember(
  ctx: CanvasRenderingContext2D,
  party: CustomerParty,
  memberX: number,
  memberY: number,
  scale: number,
  seatColor: SeatColor,
  facing: FacingDir,
  isSeated: boolean,
  timeSec: number,
  opts: PartyRenderOptions,
): void {
  const style = ARCHETYPE_STYLES[party.archetype] ?? ARCHETYPE_STYLES.poppy;
  const token = SEAT_COLOR_TOKENS[seatColor];
  const { isFlashing, hasFlamingEyes } = resolvePartyMoodFlags(party);
  const flashOn = isFlashing && Math.sin(timeSec * Math.PI * 6) > 0; // original 3Hz flash!

  // Archetype-specific motion offsets
  let jitterX = 0;
  let jitterY = 0;
  let leanRad = 0;

  if (party.archetype === 'fizz') {
    // original 14Hz continuous caffeine jitter
    jitterX += Math.sin(timeSec * 88) * 1.8;
    jitterY += Math.cos(timeSec * 107) * 0.9;
  }
  if (isFlashing) {
    jitterX += Math.sin(timeSec * 55) * 1.1;
  }
  if (party.state === 'JINX_ESCAPING') {
    leanRad = facing === 'left' ? -0.28 : 0.28;
    jitterY -= Math.abs(Math.sin(timeSec * 22)) * 4.5;
  } else if (
    party.state === 'ARRIVING' ||
    party.state === 'WALKING_TO_TABLE' ||
    party.state === 'PAID_LEAVING' ||
    party.state === 'WALKOUT_ANGRY' ||
    party.state === 'WALKOUT_JINX'
  ) {
    jitterY -= Math.abs(Math.sin(timeSec * 13)) * 2.5;
  } else {
    jitterY += Math.sin(timeSec * 3 + memberX * 0.05) * 1.1;
  }

  ctx.save();
  try {
    ctx.translate(safeNum(memberX) + jitterX, safeNum(memberY) + jitterY);
    ctx.scale(scale, scale);
    ctx.rotate(leanRad);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

  const flipX = facing === 'left' ? -1 : 1;
  const bw = 11.5 * style.broadness;
  const hs = style.heightScale;

  // VIP Aura behind figure
  if (party.isVip) {
    const auraColor =
      party.archetype === 'vip_baron_crumb'
        ? 'rgba(155, 77, 202, 0.30)'
        : 'rgba(255, 209, 102, 0.34)';
    traceEllipsePath(ctx, 0, -28 * hs, 20, 26);
    ctx.fillStyle = auraColor;
    ctx.fill();
  }

  // Standing shadow + legs (skipped when seated inside booth bench)
  if (!isSeated) {
    drawShadowEllipse(ctx, 0, 2, 13 * style.broadness, 5.2, 0.22);

    // Legs / stride
    const stride =
      party.state === 'JINX_ESCAPING'
        ? Math.sin(timeSec * 26) * 5
        : party.state === 'WALKING_TO_TABLE' ||
            party.state === 'ARRIVING' ||
            party.state === 'PAID_LEAVING'
          ? Math.sin(timeSec * 13) * 3
          : 0;
    ctx.fillStyle = '#3B3442';
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 2;
    ctx.fillRect(-5.5 - stride * 0.4, -12, 4.5, 11);
    ctx.strokeRect(-5.5 - stride * 0.4, -12, 4.5, 11);
    ctx.fillRect(1 + stride * 0.4, -12, 4.5, 11);
    ctx.strokeRect(1 + stride * 0.4, -12, 4.5, 11);
  }

  // Torso / Outfit Tint Zone (5 High-Contrast Seat Colors)
  const torsoTop = -31 * hs;
  const torsoH = isSeated ? 22 * hs : 21 * hs;
  const hunch =
    party.archetype === 'otto' && party.tableSizePenaltyActive ? 2.5 : 0;

  drawInkedRoundedRect(ctx, -bw, torsoTop + hunch, bw * 2, torsoH, 6, {
    fill: token.fill,
    highlight: token.highlight,
    shadow: token.shadow,
    lineWidth: 2.4,
  });

  // Archetype-specific outfit details on torso
  if (party.archetype === 'bruno') {
    // Ribbed turtleneck lines
    ctx.strokeStyle = token.shadow;
    ctx.lineWidth = 1.4;
    for (const rx of [-5, 0, 5]) {
      ctx.beginPath();
      ctx.moveTo(rx, torsoTop + 3);
      ctx.lineTo(rx, torsoTop + torsoH - 3);
      ctx.stroke();
    }
  } else if (party.archetype === 'jinx') {
    // Sporty cream racing stripe on track jacket
    ctx.fillStyle = '#FFFDF7';
    ctx.fillRect(-2.5, torsoTop + 2, 5, torsoH - 4);
  } else if (party.archetype === 'marlowe') {
    // Hoodie cream drawstrings
    ctx.strokeStyle = '#FFFDF7';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(-3.5, torsoTop + 3);
    ctx.lineTo(-4.5, torsoTop + 12);
    ctx.moveTo(3.5, torsoTop + 3);
    ctx.lineTo(4.5, torsoTop + 12);
    ctx.stroke();
  } else if (party.archetype === 'gus') {
    // Crisp white dress shirt V + oversized dapper bowtie
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(-4, torsoTop + 1);
    ctx.lineTo(4, torsoTop + 1);
    ctx.lineTo(0, torsoTop + 11);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = token.highlight;
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, torsoTop + 4);
    ctx.lineTo(-7, torsoTop + 1);
    ctx.lineTo(-7, torsoTop + 7.5);
    ctx.closePath();
    ctx.moveTo(0, torsoTop + 4);
    ctx.lineTo(7, torsoTop + 1);
    ctx.lineTo(7, torsoTop + 7.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (party.archetype === 'dahlia') {
    // Pearl necklace
    ctx.fillStyle = '#FFFDF7';
    for (const px of [-5, -2.5, 0, 2.5, 5]) {
      ctx.beginPath();
      ctx.arc(px, torsoTop + 4 + Math.abs(px) * 0.25, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (party.archetype === 'nook') {
    // Oversized striped knit scarf wrapped high around chin
    const scarfLift = party.tableSizePenaltyActive ? -4 : -1.5;
    drawInkedRoundedRect(ctx, -bw - 1, torsoTop + scarfLift, bw * 2 + 2, 8, 3.5, {
      fill: token.highlight,
      shadow: token.shadow,
      lineWidth: 1.8,
    });
    ctx.fillStyle = '#FFFDF7';
    ctx.fillRect(-5, torsoTop + scarfLift + 1.5, 3, 5);
    ctx.fillRect(3, torsoTop + scarfLift + 1.5, 3, 5);
  } else if (party.archetype === 'vip_marguerite') {
    // Gold trim vest + silk chef ascot bib
    ctx.fillStyle = '#FFFDF7';
    ctx.strokeStyle = '#FFB703';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-6, torsoTop + 1);
    ctx.lineTo(6, torsoTop + 1);
    ctx.lineTo(4, torsoTop + 12);
    ctx.lineTo(-4, torsoTop + 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (party.archetype === 'vip_lola') {
    // Fluffy glamour feather boa
    ctx.fillStyle = '#FFE5EC';
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 1.6;
    for (const bx of [-8, -3, 3, 8]) {
      ctx.beginPath();
      ctx.arc(bx, torsoTop + 3, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else if (party.archetype === 'vip_baron_crumb') {
    // Studded leather lapel + gold lightning bolt
    ctx.strokeStyle = '#FFD166';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(2, torsoTop + 2);
    ctx.lineTo(-3, torsoTop + 9);
    ctx.lineTo(1.5, torsoTop + 9);
    ctx.lineTo(-2, torsoTop + 17);
    ctx.stroke();
  }

  // Signature Side Props
  if (party.archetype === 'tilly' && !isSeated) {
    // Leather briefcase
    drawInkedRoundedRect(ctx, bw - 2, -16, 10, 9, 2, {
      fill: '#6B3F24',
      lineWidth: 1.6,
    });
  } else if (party.archetype === 'odo') {
    // Curved wooden walking cane
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(bw + 4, -22);
    ctx.lineTo(bw + 4, isSeated ? -4 : 1);
    ctx.stroke();
    ctx.strokeStyle = '#8B5A2B';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(bw + 7, -22, 3, Math.PI, 0);
    ctx.strokeStyle = '#8B5A2B';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  } else if (party.archetype === 'bruno' && party.state === 'READING_MENU') {
    // Open paperback book with animated turning page
    drawInkedRoundedRect(ctx, -11, -24, 22, 11, 2, {
      fill: '#FFFDF7',
      lineWidth: 1.7,
    });
    ctx.strokeStyle = token.fill;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(0, -13);
    ctx.stroke();
  }

  // Head & Face (facing-oriented)
  const headY = -43 * hs + hunch;
  ctx.save();
  try {
    ctx.scale(flipX, 1);

    const impatient = party.moodTier === 'annoyed' || isFlashing || hasFlamingEyes;
    const eating = party.state === 'EATING';
    const reading = party.state === 'READING_MENU';
    const wave = party.state === 'READY_TO_ORDER';
    const beat = timeSec * (impatient ? 12 : 5) + memberX * .3;
    const bite = (1 + Math.sin(beat)) / 2;
    const nod = reading ? 3 : eating ? 4 * bite : Math.sin(beat) * 1.1;
    const face = guestPortrait(party.archetype, impatient);
    if (sprite(ctx, face.sheet, face.cell,
      reading ? 2 : 0, headY + nod - 1, 37 * style.broadness, 36)) {
      if (impatient) {
        drawSteamWisps(ctx, -15, headY - 12, timeSec * 1000, 2, 1.3);
        ctx.strokeStyle = '#d22930';
        ctx.lineWidth = 2.5;
        for (const dir of [-1,1]) {
          ctx.beginPath();
          ctx.moveTo(-11+dir*5,headY-8);
          ctx.lineTo(-11+dir*2,headY-10);
          ctx.lineTo(-11+dir*3,headY-14);
          ctx.stroke();
        }
      } else if (party.moodTier === 'ecstatic') {
        glint(ctx,-18,headY-9,5 + 3 * Math.sin(beat));
      }
      if (isSeated) {
        const handX = wave ? -19 + Math.sin(beat * 2) * 4 : eating ? 13 : -14;
        const handY = wave ? -42 + Math.cos(beat)*4 : eating ? -15 - 14*bite : -16 + Math.sin(beat)*3;
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(handX < 0 ? -10 : 10, -23);
        ctx.lineTo(handX,handY);
        ctx.stroke();
        ctx.strokeStyle=token.fill; ctx.lineWidth=5; ctx.stroke();
        if (eating) {
          ctx.beginPath(); ctx.moveTo(handX, handY);
          ctx.lineTo(handX-6,handY-10); ctx.lineWidth=4; ctx.strokeStyle=INK_PRIMARY; ctx.stroke();
          ctx.lineWidth=2; ctx.strokeStyle='#fffcdd'; ctx.stroke();
          traceEllipsePath(ctx,handX-6,handY-10,3,3); ctx.fillStyle='#ffa339';ctx.fill();
        }
        if (reading) sprite(ctx,'props',14, -6, -23 + Math.cos(beat),20,22);
        traceEllipsePath(ctx,handX,handY,wave ? 5 : 4,4.4);
        ctx.fillStyle=style.skin; ctx.fill(); ctx.lineWidth=1.7; ctx.strokeStyle=INK_PRIMARY; ctx.stroke();
      }
    } else {
    // Back hair silhouettes for voluminous styles (Poppy, Dahlia, Lola, Mopsy)
    if (party.archetype === 'dahlia' || party.archetype === 'vip_lola') {
      ctx.fillStyle = style.hair;
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2.2;
      for (const bx of [-9, 9]) {
        ctx.beginPath();
        ctx.arc(bx, headY + 2, 7.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else if (party.archetype === 'poppy' || party.archetype === 'nook') {
      ctx.fillStyle = style.hair;
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2;
      traceEllipsePath(ctx, 0, headY + 2, 14.2, 11.5);
      ctx.fill();
      ctx.stroke();
    }

  // Head circle
  ctx.beginPath();
  ctx.arc(0, headY, 11.6, 0, Math.PI * 2);
  ctx.fillStyle = style.skin;
  ctx.fill();
  ctx.strokeStyle = INK_PRIMARY;
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Flaming-tier angry crimson facial flush
  if (hasFlamingEyes) {
    ctx.beginPath();
    ctx.arc(0, headY, 10.6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(230, 57, 70, 0.32)';
    ctx.fill();
  }

  // Archetype Hair & Headgear
  switch (party.archetype) {
    case 'poppy': {
      ctx.beginPath();
      ctx.arc(0, headY - 2, 12, Math.PI * 0.95, Math.PI * 2.05);
      ctx.closePath();
      ctx.fillStyle = style.hair;
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2;
      ctx.stroke();
      // Matching seat-color barrette
      drawInkedRoundedRect(ctx, 5, headY - 10, 6.5, 3.2, 1.5, {
        fill: token.fill,
        lineWidth: 1.3,
      });
      break;
    }

    case 'tilly': {
      ctx.beginPath();
      ctx.arc(0, headY - 2, 12.2, Math.PI * 0.85, Math.PI * 2.15);
      ctx.closePath();
      ctx.fillStyle = style.hair;
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2;
      ctx.stroke();
      // Matching headband
      ctx.strokeStyle = token.fill;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(0, headY - 1, 11.2, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      break;
    }

    case 'fizz': {
      // Baseball cap in seat color
      ctx.beginPath();
      ctx.arc(0, headY - 4, 12, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = token.fill;
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2;
      ctx.stroke();
      // Cap bill
      ctx.fillStyle = token.shadow;
      ctx.fillRect(2, headY - 6.5, 13, 3.2);
      ctx.strokeRect(2, headY - 6.5, 13, 3.2);
      break;
    }

    case 'jinx': {
      // Slick swept-back pompadour
      ctx.beginPath();
      ctx.moveTo(-12, headY - 3);
      ctx.quadraticCurveTo(-8, headY - 18, 12, headY - 13);
      ctx.quadraticCurveTo(15, headY - 6, 8, headY - 5);
      ctx.closePath();
      ctx.fillStyle = style.hair;
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2;
      ctx.stroke();
      break;
    }

    case 'odo': {
      // Dark reddish-brown fedora + matching hatband
      drawInkedRoundedRect(ctx, -15, headY - 9, 30, 3.8, 1.8, {
        fill: '#5C2C22',
        lineWidth: 1.8,
      });
      drawInkedRoundedRect(ctx, -10.5, headY - 19, 21, 11, 4, {
        fill: '#5C2C22',
        lineWidth: 1.9,
      });
      ctx.fillStyle = token.fill;
      ctx.fillRect(-10, headY - 11.5, 20, 2.8);
      // Silver senior mustache
      ctx.fillStyle = '#D1D5DB';
      traceEllipsePath(ctx, 1, headY + 4.5, 6.5, 2.4);
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      break;
    }

    case 'marlowe': {
      // Spiky charcoal hair
      ctx.beginPath();
      ctx.moveTo(-11, headY - 4);
      ctx.lineTo(-9, headY - 16);
      ctx.lineTo(-3, headY - 11);
      ctx.lineTo(1, headY - 18);
      ctx.lineTo(6, headY - 11);
      ctx.lineTo(11, headY - 15);
      ctx.lineTo(11, headY - 4);
      ctx.closePath();
      ctx.fillStyle = style.hair;
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2;
      ctx.stroke();
      // Oversized DJ Headphones with matching seat-color earcups
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(0, headY - 1, 13, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
      for (const hx of [-12.5, 12.5]) {
        drawInkedRoundedRect(ctx, hx - 3, headY - 4, 6, 9, 2.5, {
          fill: token.fill,
          lineWidth: 1.8,
        });
      }
      break;
    }

    case 'mopsy': {
      // Dark slouch cap over charcoal-to-lavender ombré hair
      ctx.fillStyle = style.hairAccent ?? '#7D78A8';
      for (const bx of [-8, 8]) {
        ctx.beginPath();
        ctx.arc(bx, headY + 2, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(-1, headY - 5, 12.5, Math.PI * 0.95, Math.PI * 2.05);
      ctx.closePath();
      ctx.fillStyle = '#2D2936';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2;
      ctx.stroke();
      break;
    }

    case 'vip_lola': {
      // Wide-brim chic movie-star disguise hat
      traceEllipsePath(ctx, 0, headY - 8.5, 18.5, 4.5);
      ctx.fillStyle = token.fill;
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, headY - 9, 10.5, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = token.highlight;
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'vip_baron_crumb': {
      // Tall spiky obsidian & crimson-tipped rockstar hair
      ctx.beginPath();
      ctx.moveTo(-11, headY - 4);
      ctx.lineTo(-14, headY - 19);
      ctx.lineTo(-4, headY - 12);
      ctx.lineTo(1, headY - 24);
      ctx.lineTo(7, headY - 12);
      ctx.lineTo(15, headY - 19);
      ctx.lineTo(11, headY - 4);
      ctx.closePath();
      ctx.fillStyle = '#1E1B24';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2;
      ctx.stroke();
      // Crimson tips
      ctx.fillStyle = '#E63946';
      ctx.beginPath();
      ctx.moveTo(-1, headY - 19);
      ctx.lineTo(1, headY - 24);
      ctx.lineTo(3.5, headY - 18.5);
      ctx.closePath();
      ctx.fill();
      break;
    }

    default: {
      // Bruno, Dahlia, Gus, Otto, Nook, VIP Marguerite neat rounded crown hair
      ctx.beginPath();
      ctx.arc(0, headY - 3, 12, Math.PI * 0.92, Math.PI * 2.08);
      ctx.closePath();
      ctx.fillStyle = style.hair;
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2;
      ctx.stroke();
      if (party.archetype === 'gus') {
        // Curled dapper mustache
        ctx.strokeStyle = '#6B4226';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-6, headY + 4.5);
        ctx.quadraticCurveTo(-2, headY + 2, 0, headY + 4);
        ctx.quadraticCurveTo(2, headY + 2, 6, headY + 4.5);
        ctx.stroke();
      }
      break;
    }
  }

  // Eyes, Glasses & Mood Expressions (All 6 MoodTiers + Flaming Eyes + Ear Steam!)
  const eyeY = headY - 1;
  const exL = -3.8;
  const exR = 4.6;

  if (hasFlamingEyes) {
    // original FLAMING EYES (multi-layer flickering flames from both sockets!)
    for (let idx = 0; idx < 2; idx++) {
      const ex = idx === 0 ? exL : exR;
      const flicker = Math.sin(timeSec * 26 + idx * 1.7) * 3;
      const flameH = 13 + flicker;
      // Outer crimson-orange teardrop flame
      ctx.beginPath();
      ctx.moveTo(ex - 3.6, eyeY + 1);
      ctx.quadraticCurveTo(ex - 4.5, eyeY - flameH * 0.6, ex, eyeY - flameH);
      ctx.quadraticCurveTo(ex + 4.5, eyeY - flameH * 0.6, ex + 3.6, eyeY + 1);
      ctx.closePath();
      ctx.fillStyle = '#FF5722';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      // Inner bright gold core
      ctx.beginPath();
      ctx.moveTo(ex - 2, eyeY + 0.5);
      ctx.quadraticCurveTo(ex, eyeY - flameH * 0.65, ex + 2, eyeY + 0.5);
      ctx.closePath();
      ctx.fillStyle = '#FFE066';
      ctx.fill();
    }

    // Animated Ear Steam Puffs jetting horizontally outward!
    const steamPhase = posMod1(timeSec * 2.2);
    for (const side of [-1, 1]) {
      const sx = side * (12 + steamPhase * 12);
      const sy = headY - 2 - steamPhase * 5;
      ctx.save();
      try {
        ctx.globalAlpha = clampAlpha(Math.sin(steamPhase * Math.PI) * 0.9);
        ctx.beginPath();
        ctx.arc(sx, sy, 3.6 + steamPhase * 2.2, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFDF7';
        ctx.fill();
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 1.3;
        ctx.stroke();
      } finally {
        ctx.restore();
      }
    }
  } else if (
    party.archetype === 'jinx' ||
    party.archetype === 'vip_lola' ||
    party.archetype === 'vip_baron_crumb'
  ) {
    // Signature dark sunglasses / angular rockstar shades
    const shadeFill =
      party.archetype === 'vip_baron_crumb' ? '#3B1E54' : '#1E1B24';
    drawInkedRoundedRect(ctx, -8.5, eyeY - 3, 7.2, 5.2, 1.5, {
      fill: shadeFill,
      lineWidth: 1.6,
    });
    drawInkedRoundedRect(ctx, 1.5, eyeY - 3, 7.2, 5.2, 1.5, {
      fill: shadeFill,
      lineWidth: 1.6,
    });
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-1.3, eyeY - 0.5);
    ctx.lineTo(1.5, eyeY - 0.5);
    ctx.stroke();
    // White specular lens glint
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-7, eyeY - 1.5);
    ctx.lineTo(-4.5, eyeY + 0.5);
    ctx.moveTo(3, eyeY - 1.5);
    ctx.lineTo(5.5, eyeY + 0.5);
    ctx.stroke();
  } else {
    // Expressive eyes
    for (const ex of [exL, exR]) {
      if (party.archetype === 'fizz' || party.archetype === 'otto') {
        // Wide caffeinated / anxious white sclera + pinpoint pupils
        ctx.beginPath();
        ctx.arc(ex, eyeY, 3.1, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(ex, eyeY, 1.1, 0, Math.PI * 2);
        ctx.fillStyle = INK_DEEP;
        ctx.fill();
      } else {
        traceEllipsePath(ctx, ex, eyeY, 1.9, 2.5);
        ctx.fillStyle = INK_DEEP;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(ex - 0.6, eyeY - 0.9, 0.8, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
      }
      if (party.archetype === 'mopsy') {
        // Droopy melancholic eyelids
        ctx.fillStyle = style.skin;
        ctx.fillRect(ex - 2.6, eyeY - 3, 5.2, 2.4);
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(ex - 2.6, eyeY - 0.7);
        ctx.lineTo(ex + 2.6, eyeY - 0.7);
        ctx.stroke();
      }
    }

    // Glasses frames for Tilly (cat-eye) & Bruno (thick round black-rimmed)
    if (party.archetype === 'bruno') {
      ctx.strokeStyle = INK_DEEP;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(exL, eyeY, 3.8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(exR, eyeY, 3.8, 0, Math.PI * 2);
      ctx.stroke();
    } else if (party.archetype === 'tilly') {
      ctx.strokeStyle = '#45283C';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(exL - 4.5, eyeY - 3.2);
      ctx.lineTo(exL + 3, eyeY - 1.5);
      ctx.lineTo(exL + 2.5, eyeY + 2.2);
      ctx.lineTo(exL - 3.5, eyeY + 1.8);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(exR + 4.5, eyeY - 3.2);
      ctx.lineTo(exR - 3, eyeY - 1.5);
      ctx.lineTo(exR - 2.5, eyeY + 2.2);
      ctx.lineTo(exR + 3.5, eyeY + 1.8);
      ctx.closePath();
      ctx.stroke();
    }
  }

  // Eyebrows & Mouth per MoodTier (ecstatic | happy | neutral | annoyed | critical | flaming)
  ctx.strokeStyle = INK_PRIMARY;
  ctx.lineWidth = 1.8;
  switch (party.moodTier) {
    case 'ecstatic': {
      ctx.beginPath();
      ctx.arc(0.5, headY + 4, 4.2, 0.1, Math.PI - 0.1);
      ctx.fillStyle = '#E63946';
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'happy': {
      ctx.beginPath();
      ctx.arc(0.5, headY + 3.5, 3.5, 0.2, Math.PI - 0.2);
      ctx.stroke();
      break;
    }
    case 'neutral': {
      ctx.beginPath();
      ctx.moveTo(-3, headY + 5.2);
      ctx.lineTo(3.5, headY + 5.2);
      ctx.stroke();
      break;
    }
    case 'annoyed': {
      // V-furrowed brows + frown + glossy sweat drop
      ctx.beginPath();
      ctx.moveTo(exL - 2.5, eyeY - 4.5);
      ctx.lineTo(exL + 2.5, eyeY - 2.5);
      ctx.moveTo(exR + 2.5, eyeY - 4.5);
      ctx.lineTo(exR - 2.5, eyeY - 2.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0.5, headY + 7.5, 3.4, Math.PI + 0.3, Math.PI * 2 - 0.3);
      ctx.stroke();
      // Animated light-blue temple sweat drop
      const dropY = headY - 7 + Math.sin(timeSec * 6) * 1.5;
      ctx.beginPath();
      ctx.moveTo(10, dropY - 4);
      ctx.quadraticCurveTo(12.5, dropY, 10, dropY + 2.2);
      ctx.quadraticCurveTo(7.5, dropY, 10, dropY - 4);
      ctx.closePath();
      ctx.fillStyle = '#7DD3FC';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      break;
    }
    case 'critical':
    case 'flaming': {
      // Steep angry brows + open shouting/gritted mouth
      ctx.beginPath();
      ctx.moveTo(exL - 3, eyeY - 5.5);
      ctx.lineTo(exL + 3, eyeY - 2.5);
      ctx.moveTo(exR + 3, eyeY - 5.5);
      ctx.lineTo(exR - 3, eyeY - 2.5);
      ctx.stroke();
      drawInkedRoundedRect(ctx, -4, headY + 3.2, 8.5, 4.6, 1.5, {
        fill: '#991B1B',
        lineWidth: 1.5,
      });
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-3, headY + 4, 6.5, 1.6);
      break;
    }
  }

    }
  } finally {
    ctx.restore(); // end flipX
  }

  // VIP Floating Gold Crown / Halo emblem above head
  if (party.isVip) {
    const crownBob = Math.sin(timeSec * 5) * 2;
    if (party.archetype === 'vip_marguerite') {
      ctx.beginPath();
      ctx.moveTo(-7, headY - 15 + crownBob);
      ctx.lineTo(-8, headY - 23 + crownBob);
      ctx.lineTo(-3, headY - 19 + crownBob);
      ctx.lineTo(0, headY - 25 + crownBob);
      ctx.lineTo(3, headY - 19 + crownBob);
      ctx.lineTo(8, headY - 23 + crownBob);
      ctx.lineTo(7, headY - 15 + crownBob);
      ctx.closePath();
      ctx.fillStyle = '#FFD166';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else {
      drawSparkleStar(ctx, 0, headY - 21 + crownBob, 5.5, '#FFD166');
    }
  }

  // Special Archetype Tells (Marlowe anti-jukebox, Mopsy gloom, Gus chat, Ecstatic/Transform sparkles)
  if (party.archetype === 'marlowe' && party.jukeboxAnnoyedTimer > 0) {
    ctx.strokeStyle = '#9B4DCA';
    ctx.lineWidth = 2.2;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 15, headY - 5);
      ctx.lineTo(side * 20, headY - 9);
      ctx.lineTo(side * 18, headY - 2);
      ctx.lineTo(side * 24, headY - 6);
      ctx.stroke();
    }
  }
  if (party.archetype === 'mopsy' && party.blueHearts) {
    ctx.save();
    try {
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = '#93C5FD';
      ctx.beginPath();
      ctx.arc(-5, headY - 18, 4.5, 0, Math.PI * 2);
      ctx.arc(0, headY - 20, 5.5, 0, Math.PI * 2);
      ctx.arc(6, headY - 18, 4.2, 0, Math.PI * 2);
      ctx.fill();
    } finally {
      ctx.restore();
    }
  }
  if (party.archetype === 'gus' && party.chatTimer > 0) {
    drawInkedRoundedRect(ctx, 10, headY - 14, 18, 11, 5, {
      fill: '#FFFDF7',
      lineWidth: 1.5,
    });
    ctx.fillStyle = INK_PRIMARY;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(15 + i * 4, headY - 8.5, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (party.moodTier === 'ecstatic' || party.sootheSparkleTimer > 0) {
    const orbit = timeSec * 4;
    drawSparkleStar(
      ctx,
      Math.cos(orbit) * 16,
      headY - 10 + Math.sin(orbit) * 4,
      4.2,
      '#FFE066',
    );
    drawSparkleStar(
      ctx,
      Math.cos(orbit + Math.PI) * 16,
      headY - 8 + Math.sin(orbit + Math.PI) * 4,
      3.8,
      '#FF758F',
    );
  }
  if (party.transformedFrom !== null) {
    drawSparkleStar(ctx, -15, headY - 12, 4.5, '#C98AF0');
    drawSparkleStar(ctx, 15, headY - 6, 3.8, '#2EC4B6');
  }

  // 3Hz Critical Warning Flash Overlay across entire member silhouette
  if (flashOn) {
    ctx.save();
    try {
      traceEllipsePath(ctx, 0, -28 * hs, bw + 4, 29 * hs);
      ctx.fillStyle = 'rgba(255, 92, 92, 0.34)';
      ctx.fill();
      ctx.strokeStyle = '#FFF0EC';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    } finally {
      ctx.restore();
    }
  }

  // Colorblind / Shift-14 Monochrome Chest Badge (unflipped!)
  if (opts.showColorBadges) {
    drawColorblindBadge(ctx, 0, torsoTop + torsoH * 0.60, seatColor, 6.5, {
      style: 'full',
      monochrome: opts.monochrome ?? false,
    });
  }

  } finally {
    ctx.restore();
  }
}

const STANDING_FEET_ANCHOR_OFFSET_Y = 22;

interface WalkingMember {
  index: number;
  x: number;
  y: number;
  left: boolean;
  sit: number;
}

export function walkingMembers(party: CustomerParty, table?: TableState): WalkingMember[] {
  const walk = party.walk!;
  const members: WalkingMember[] = [];
  for (let index = 0; index < walk.tracks.length; index++) {
    const track = walk.tracks[index];
    const t = party.stateTimer;
    const end = track.at(-1)!.at;
    if (!walk.boarding && t >= end) continue;
    const pos = samplePath(track, t);
    const seat = table && seatAnchor(table, table.seatOffsets[index], party);
    const transition = walk.boarding ? t - end : track[0].at - t;
    const f = seat ? clamp(transition / SIT_SECONDS, 0, 1) : 0;
    const sit = f * f * (3 - 2 * f);
    // The final bend onto the cushion stays on the guest’s side of the
    // booth. The shirt, face and shoes keep the same scale throughout.
    if (walk.boarding && sit >= 1) continue;
    const y = pos.y + 16;
    members.push({
      index, x: pos.x,
      y: table && seat ? y + (table.pos.y + seat.y + 47 * FIGURE_SCALE - y) * sit : y,
      left: seat && sit > 0 ? seat.x > 0 : pos.dx < 0,
      sit,
    });
  }
  return members;
}

function guestAt(party: CustomerParty, index: number): CustomerParty {
  const guest = party.members?.[index];
  if (!guest) return party;
  const blue = guest.archetype === 'mopsy' && party.blueHearts;
  const hatesMusic = guest.archetype === 'marlowe' && party.jukeboxAnnoyedTimer > 0;
  const moodTier = hatesMusic ? 'annoyed' : computeMoodTier(guest.hearts, blue, party.sootheSparkleTimer);
  return {
    ...party, archetype: guest.archetype, hearts: guest.hearts, maxHearts: guest.maxHearts,
    moodTier, blueHearts: blue, isFlashing: moodTier === 'critical',
    hasFlamingEyes: moodTier === 'flaming', tableSizePenaltyActive: guest.dislikesBooth,
  };
}

// Kai's board rides behind his outside shoulder and occupies the cushion
// opposite him. Its fixed turquoise stripe is distinct from the outfit badge.
function drawSurfboard(ctx: CanvasRenderingContext2D, x: number, y: number, tilt: number) {
  ctx.save();
  try {
    ctx.translate(x, y);
    ctx.rotate(tilt);
    ctx.beginPath();
    ctx.moveTo(0, -84);
    ctx.bezierCurveTo(14, -76, 15, -24, 7, 0);
    ctx.quadraticCurveTo(0, -3, -7, 0);
    ctx.bezierCurveTo(-15, -24, -14, -76, 0, -84);
    ctx.closePath();
    ctx.fillStyle = '#fffbce';
    ctx.fill();
    ctx.lineWidth = 3.6;
    ctx.strokeStyle = INK_PRIMARY;
    ctx.stroke();
    ctx.clip();
    ctx.fillStyle = '#079a9c';
    ctx.fillRect(-6, -83, 12, 84);
    ctx.fillStyle = '#71e5d6';
    ctx.fillRect(-5, -83, 4, 84);
    ctx.fillStyle = '#ffdd51';
    ctx.beginPath();
    ctx.arc(0, -55, 7.5, 0, 2 * Math.PI);
    ctx.fill();
    ctx.rotate(.36);
    ctx.fillStyle = '#ed4937';
    ctx.fillRect(-30, -40, 36, 7);
    ctx.fillRect(-28, -29, 36, 4);
  } finally { ctx.restore(); }
}

export function drawStandingParty(
  ctx: CanvasRenderingContext2D,
  party: CustomerParty,
  timeSec: number,
  opts: PartyRenderOptions,
): void {
  const count = Math.max(1, Math.min(6, Math.round(safeNum(party.size, 1))));
  const px = safeNum(party.pos.x);
  const py = safeNum(party.pos.y);
  const feetY = py + STANDING_FEET_ANCHOR_OFFSET_Y;

  // Jinx escape dust puffs behind feet
  if (party.state === 'JINX_ESCAPING') {
    ctx.save();
    try {
      for (let i = 0; i < 3; i++) {
        const dustPhase = posMod1(timeSec * 4 + i * 0.33);
        ctx.globalAlpha = clampAlpha((1 - dustPhase) * 0.65);
        ctx.beginPath();
        ctx.arc(px + 12 + dustPhase * 18, feetY - 2 - i * 3, 4 + dustPhase * 3, 0, Math.PI * 2);
        ctx.fillStyle = '#F2E7D3';
        ctx.fill();
      }
    } finally {
      ctx.restore();
    }
  }

  const inLine = party.state === 'WAITING_IN_LINE' || party.state === 'WAITING_BLUE_HEARTS';
  const distance = Math.hypot(party.targetPos.x - px, party.targetPos.y - py);
  const atDoor = party.state === 'ARRIVING' ? clamp(1 - party.stateTimer / .4, 0, 1)
    : inLine ? 0 : clamp(1 - distance / 125, 0, 1);
  const members = opts.walker ? [opts.walker] : party.walk ? walkingMembers(party, opts.destination)
    : Array.from({ length: count }, (_, index) => {
      const line = lineMember(count, party.queueSlot, index);
      return {
        index, x: Math.max(20, px + line.x * (1 - atDoor)),
        y: py + 41 + line.y + index * 33 * atDoor,
        left: inLine ? index % 2 === 1 : party.facing === 'left', sit: 0,
      };
    });
  members.sort((a, b) => a.y - b.y);
  const illustrated = typeof ctx.drawImage === 'function' && artwork('heads') && artwork('outfits');
  for (const {index, x, y, left, sit} of members) {
    const guest = guestAt(party, index);
    const { isFlashing, hasFlamingEyes } = resolvePartyMoodFlags(guest);
    const angry = hasFlamingEyes || isFlashing || guest.moodTier === 'annoyed';
    const color = party.seatColors[index] ?? party.seatColors[0] ?? 'red';
    if (!illustrated) {
      drawCustomerMember(ctx, guest, x, y, FIGURE_SCALE, color, party.facing, false, timeSec, opts);
      continue;
    }
    ctx.save();
    try {
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      guestShadow(ctx, x, y);
      ctx.translate(x, y);
      if (party.isVip && index === 0) {
        traceEllipsePath(ctx, 0, -36, 23, 39);
        ctx.fillStyle = '#ffd54465';
        ctx.fill();
        glint(ctx, -22, -60, 5 + 2 * Math.sin(timeSec * 4));
      }
      ctx.scale(left ? -FIGURE_SCALE : FIGURE_SCALE, FIGURE_SCALE);
      if (guest.archetype === 'kai' && sit < .66) {
        drawSurfboard(ctx, -21, -5, -.16 + .04 * Math.sin(timeSec * (inLine ? 3 : 10)));
      }
      guestFigure(ctx, guest, index, color, timeSec + index * (party.members ? .23 : .045), sit >= .66,
        ARCHETYPE_STYLES[guest.archetype].skin, angry);
      if (angry) drawSteamWisps(ctx, -13, -99, timeSec * 1000, 2, 1.1);
      if (isFlashing && Math.sin(timeSec * 18) > 0) {
        traceEllipsePath(ctx, 0, -56, 27, 46);
        ctx.fillStyle = '#ff302636';
        ctx.fill();
      }
    } finally { ctx.restore(); }
  }
  if (illustrated && inLine && opts.showColorBadges) {
    for (const {index, x, y} of members) {
      drawColorblindBadge(ctx, x - 11, y - 30, party.seatColors[index] ?? 'red', 7.5,
        { style: 'full', monochrome: opts.monochrome });
    }
  }
}

export function drawSeatedPartyMembers(
  ctx: CanvasRenderingContext2D,
  party: CustomerParty,
  table: TableState,
  timeSec: number,
  opts: PartyRenderOptions,
): void {
  if (table.seatOffsets.length === 0) return;
  const count = Math.max(
    1,
    Math.min(table.seatOffsets.length, Math.round(safeNum(party.size, 1))),
  );
  const indexed = Array.from({ length: count }, (_, i) => ({
    index: i,
    offset: table.seatOffsets[i % table.seatOffsets.length],
  }));
  // Draw back-row seats before front-row seats for clean 3/4 depth sorting
  indexed.sort((a, b) => safeNum(a.offset.y) - safeNum(b.offset.y));

  const memberScale = FIGURE_SCALE;
  for (const { index, offset } of indexed) {
    const track = party.walk?.tracks[index];
    if (track && party.stateTimer < track.at(-1)!.at + SIT_SECONDS) continue;
    if (party.archetype === 'kai' && index === 0) {
      const board = seatAnchor(table, { x: -offset.x, y: offset.y }, party);
      const bx = table.pos.x + board.x;
      const by = table.pos.y + board.y + 8;
      drawShadowEllipse(ctx, bx, by, 13, 4, .26);
      drawSurfboard(ctx, bx, by, .14);
    }
    const color = party.seatColors[index] ?? party.seatColors[0] ?? 'red';
    const facing: FacingDir = safeNum(offset.x) < 0 ? 'right' : 'left';
    if (typeof ctx.drawImage === 'function' && artwork('heads') && artwork('outfits')) {
      const guest = guestAt(party, index);
      const { isFlashing, hasFlamingEyes } = resolvePartyMoodFlags(guest);
      const angry = isFlashing || hasFlamingEyes || guest.moodTier === 'annoyed';
      const { x, y } = seatAnchor(table, offset, party);
      const dir = x < 0 ? 1 : -1;
      const shoulderX = table.pos.x + x;
      const seatY = table.pos.y + y;
      drawShadowEllipse(ctx, shoulderX, seatY + 19, 17, 4, .35);
      ctx.save();
      try {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (isBroad(guest, index) && guest.state !== 'READY_TO_ORDER') {
          // Keep a wide sleeve inside the seat back, unless the guest is waving.
          const back = table.pos.x - dir * benchReach(table);
          ctx.beginPath();
          ctx.rect(shoulderX - 90, seatY - 150, 180, 132);
          ctx.rect(Math.min(back, back + dir * 180), seatY - 18, 180, 90);
          ctx.clip();
        }
        ctx.translate(shoulderX, seatY + 47 * FIGURE_SCALE);
        ctx.scale(dir * FIGURE_SCALE, FIGURE_SCALE);
        const motion = diningPose(table, party, index);
        const grip = guestFigure(ctx, guest, index, color, timeSec + index * (party.members ? .23 : .045), true,
          ARCHETYPE_STYLES[guest.archetype].skin, angry, motion);
        if (motion && grip && opts.mealHands) {
          const paint = () => {
            ctx.save();
            try {
              ctx.translate(shoulderX, seatY + 47 * FIGURE_SCALE);
              ctx.scale(dir * FIGURE_SCALE, FIGURE_SCALE);
              grip();
            } finally { ctx.restore(); }
          };
          opts.mealHands[index] = { motion, paint };
        }
        if (angry) drawSteamWisps(ctx, -17, -90, timeSec * 1000, 2, 1.1);
      } finally { ctx.restore(); }
      opts.seatBack?.(Math.sign(x), y - 18);
      if (opts.showColorBadges) {
        const backRow = offset.y < 0;
        drawColorblindBadge(ctx, shoulderX - dir * (backRow ? 24 : 17), seatY + (backRow ? -22 : 4), color, 5.7,
          { style: 'full', monochrome: opts.monochrome ?? false });
      }
      continue;
    }
    drawCustomerMember(
      ctx,
      party,
      safeNum(table.pos.x) + safeNum(offset.x) * 1.12,
      safeNum(table.pos.y) + safeNum(offset.y) + 12,
      memberScale,
      color,
      facing,
      true,
      timeSec,
      opts,
    );
  }
}

export function drawDragPartyGhost(
  ctx: CanvasRenderingContext2D,
  party: CustomerParty,
  pointerWorldPos: Vec2,
  timeSec: number,
  showColorBadges: boolean,
  monochrome = false,
): void {
  const wx = safeNum(pointerWorldPos.x);
  const wy = safeNum(pointerWorldPos.y);
  drawShadowEllipse(ctx, wx, wy + 24, 20, 8, 0.28);

  ctx.save();
  try {
    ctx.globalAlpha = 0.82;
    const ghostParty: CustomerParty = {
      ...party,
      pos: { x: wx, y: wy - 4 },
      queueSlot: null,
      state: 'WAITING_IN_LINE',
    };
    drawStandingParty(ctx, ghostParty, timeSec, { showColorBadges, monochrome });
  } finally {
    ctx.restore();
  }
}

// ============================================================================
// 4. PAPARAZZI & VIP BOSS ATTACK ORBS
// ============================================================================

export function drawPaparazzi(
  ctx: CanvasRenderingContext2D,
  pap: PaparazziHazard,
  timeSec: number,
): void {
  const px = safeNum(pap.pos.x);
  const py = safeNum(pap.pos.y);

  ctx.save();
  try {
    ctx.translate(px, py);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    drawShadowEllipse(ctx, 0, 3, 17, 6.5, 0.26);

    // Pulsing cherry-gold tappable target ring
    const pulse = 1 + 0.08 * Math.sin(timeSec * 10);
    ctx.save();
    try {
      ctx.beginPath();
      ctx.arc(0, -18, 26 * pulse, 0, Math.PI * 2);
      ctx.strokeStyle = '#FFB703';
      ctx.lineWidth = 3;
      setLineDashSafe(ctx, [6, 5]);
      ctx.stroke();
      setLineDashSafe(ctx, []);
    } finally {
      ctx.restore();
    }

    // Crouching trench-coat body
    drawInkedRoundedRect(ctx, -13, -24, 26, 24, 6, {
      fill: '#5E5A52',
      highlight: '#7C776E',
      shadow: '#3E3B35',
      lineWidth: 2.3,
    });

    // Head + tilted gray press fedora
    ctx.beginPath();
    ctx.arc(0, -32, 9.5, 0, Math.PI * 2);
    ctx.fillStyle = '#F0C0A0';
    ctx.fill();
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.save();
    try {
      ctx.translate(0, -39);
      ctx.rotate(-0.12);
      drawInkedRoundedRect(ctx, -14, -2, 28, 3.8, 1.5, {
        fill: '#4B5563',
        lineWidth: 1.8,
      });
      drawInkedRoundedRect(ctx, -9.5, -10, 19, 9, 3, {
        fill: '#6B7280',
        lineWidth: 1.8,
      });
      // White PRESS card tucked into hatband
      drawInkedRoundedRect(ctx, 2, -9.5, 7, 5, 1, {
        fill: '#FFFDF7',
        lineWidth: 1.2,
      });
    } finally {
      ctx.restore();
    }

    // Boxy retro press camera + silver circular lens
    drawInkedRoundedRect(ctx, -10, -25, 20, 13, 2.5, {
      fill: '#2B2D42',
      highlight: '#4A4E69',
      lineWidth: 2,
    });
    ctx.beginPath();
    ctx.arc(0, -18.5, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#B8C7CE';
    ctx.fill();
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Camera Flash Starburst
    const flashActive =
      Math.sin(safeNum(pap.flashTimer) * 12) > 0.72 || safeNum(pap.flashTimer) < 0.18;
    if (flashActive) {
      traceStarPath(ctx, 10, -28, 14, 4.5, 8, timeSec * 4);
      ctx.fillStyle = '#FFFDE7';
      ctx.fill();
      ctx.strokeStyle = '#FFB703';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Crisp TAP badge
    const label = pap.tapsRemaining > 1 ? `TAP x${pap.tapsRemaining}` : 'TAP!';
    drawInkedRoundedRect(ctx, -22, 6, 44, 15, 6, {
      fill: '#E63946',
      highlight: '#FF7580',
      lineWidth: 1.8,
    });
    ctx.fillStyle = '#FFFDF7';
    ctx.font = 'bold 9.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 0, 14);
  } finally {
    ctx.restore();
  }
}

export function drawVipBossAttack(
  ctx: CanvasRenderingContext2D,
  attack: VipBossAttackHazard,
  timeSec: number,
): void {
  const ax = safeNum(attack.pos.x);
  const ay = safeNum(attack.pos.y);
  const tx = safeNum(attack.targetPos.x);
  const ty = safeNum(attack.targetPos.y);

  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Pulsing dashed danger trajectory preview toward target
    ctx.save();
    try {
      ctx.strokeStyle =
        attack.kind === 'character_transform'
          ? 'rgba(155, 77, 202, 0.75)'
          : 'rgba(230, 57, 70, 0.78)';
      ctx.lineWidth = 3;
      setLineDashSafe(ctx, [8, 6]);
      ctx.lineDashOffset = -(timeSec * 42);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      setLineDashSafe(ctx, []);
    } finally {
      ctx.restore();
    }

    // Outer glowing tappable crimson-gold target ring
    const pulse = 1 + 0.1 * Math.sin(timeSec * 12);
    ctx.beginPath();
    ctx.arc(ax, ay, 28 * pulse, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(230, 57, 70, 0.20)';
    ctx.fill();
    ctx.strokeStyle = '#FFB703';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.translate(ax, ay);

    switch (attack.kind) {
      case 'broken_heart': {
        // Cracked crimson-magenta heart split by jagged electric bolt
        ctx.beginPath();
        ctx.moveTo(0, 12);
        ctx.bezierCurveTo(-18, 2, -18, -14, -7, -14);
        ctx.bezierCurveTo(-2, -14, 0, -9, 0, -7);
        ctx.bezierCurveTo(0, -9, 2, -14, 7, -14);
        ctx.bezierCurveTo(18, -14, 18, 2, 0, 12);
        ctx.closePath();
        ctx.fillStyle = '#E63946';
        ctx.fill();
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 2.4;
        ctx.stroke();
        // Jagged lightning crack
        ctx.strokeStyle = '#FFE066';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(0, -10);
        ctx.lineTo(-4, -2);
        ctx.lineTo(3, 2);
        ctx.lineTo(-1, 10);
        ctx.stroke();
        break;
      }

      case 'station_bomb': {
        // Glossy cartoon round bomb with brass cap & crackling fuse
        ctx.beginPath();
        ctx.arc(0, 2, 13.5, 0, Math.PI * 2);
        ctx.fillStyle = '#232128';
        ctx.fill();
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 2.4;
        ctx.stroke();
        // Glossy white specular dot
        traceEllipsePath(ctx, -4.5, -2.5, 3.6, 2.2, -0.6);
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.fill();
        // Brass cap
        drawInkedRoundedRect(ctx, -4.5, -14, 9, 4.5, 1.5, {
          fill: '#D49B38',
          lineWidth: 1.6,
        });
        // Curved fuse + flickering orange-yellow spark
        ctx.strokeStyle = '#D8B892';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(0, -14);
        ctx.quadraticCurveTo(6, -22, 11, -18);
        ctx.stroke();
        traceStarPath(ctx, 12, -18, 6.5 + Math.sin(timeSec * 30) * 1.5, 2.5, 6, timeSec * 8);
        ctx.fillStyle = '#FFB703';
        ctx.fill();
        ctx.strokeStyle = '#FF5722';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        break;
      }

      case 'character_transform': {
        // Swirling violet-turquoise arcane vortex + comic mask/question emblem
        ctx.save();
        try {
          ctx.rotate(timeSec * 5);
          traceStarPath(ctx, 0, 0, 17, 10, 6);
          ctx.fillStyle = '#9B4DCA';
          ctx.fill();
          ctx.strokeStyle = '#2EC4B6';
          ctx.lineWidth = 2.4;
          ctx.stroke();
        } finally {
          ctx.restore();
        }

        ctx.beginPath();
        ctx.arc(0, 0, 10.5, 0, Math.PI * 2);
        ctx.fillStyle = '#1D1433';
        ctx.fill();
        ctx.strokeStyle = '#72F5E8';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = '#FFE066';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('?', 0, 1);
        break;
      }
    }

    // Crisp TAP! micro-pill
    drawInkedRoundedRect(ctx, -18, 17, 36, 14, 6, {
      fill: '#FFB703',
      highlight: '#FFE066',
      lineWidth: 1.8,
    });
    ctx.fillStyle = INK_PRIMARY;
    ctx.font = 'bold 9.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TAP!', 0, 24.5);
  } finally {
    ctx.restore();
  }
}
