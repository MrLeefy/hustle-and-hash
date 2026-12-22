import { createLayerCanvas, onLayerReset } from './canvasLayers';
import { diningPose, placeAt, servingSize, snackAt } from './dining';
import { drawBenches, drawDiningSurface, drawSeatBack, placeSetting } from './boothArt';
import { platePose } from './platePose';
import { counterLine, counterX } from './portraitRoom';
import { artwork, glint, roomPainting, sprite, streetScene, venuePiece } from './art';
import {
  INK_PRIMARY,
  SPILL_FLIGHT_SEC,
  SPILL_STINK_DELAY_SEC,
  WAITRESS_MOP_DURATION_SEC,
  BARON_CRUMB_WRECK_DURATION_SEC,
  VENUES,
  VENUE_LAYOUTS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../data';
import type {
  BombableStationId,
  CustomerParty,
  DishBinState,
  GameState,
  HelperBotState,
  JukeboxStationState,
  PartyState,
  PodiumStationState,
  RocketWarningHazard,
  SpillHazard,
  StoveSlotState,
  TableState,
  Vec2,
  RoomStage,
} from '../types';
import {
  drawChef,
  drawChefUpperBody,
  drawWaitress,
  drawSeatedPartyMembers,
  type PartyRenderOptions,
} from './characterRenderer';
import {
  clamp,
  clampAlpha,
  drawChromeBevel,
  drawCoffeeMug,
  drawDishIllustration,
  drawInkedRoundedRect,
  drawNeonGlow,
  drawRadialTimerRing,
  drawShadowEllipse,
  drawSteamWisps,
  posMod1,
  type ResolvedVenuePalette,
  safeNum,
  type SeatVisualToken,
  setLineDashSafe,
  traceEllipsePath,
  traceRoundedRectPath,
  traceStarPath,
} from './palette';

export type BoothSeatVisualMap = ReadonlyMap<string, readonly SeatVisualToken[]>;

const SEATED_PARTY_STATES: ReadonlySet<PartyState> = new Set<PartyState>([
  'READING_MENU',
  'READY_TO_ORDER',
  'WAITING_FOR_FOOD',
  'EATING',
  'READY_FOR_CHECK',
]);

export function isPartySeatedAtBooth(party: CustomerParty): boolean {
  return party.assignedTableId !== null && SEATED_PARTY_STATES.has(party.state);
}

// ============================================================================
// 1. Background Architecture, Kitchen Pass, Stove Burners & Counter Stations
// ============================================================================

function drawFloorTiles(
  ctx: CanvasRenderingContext2D,
  palette: ResolvedVenuePalette,
  left = 0,
  right = WORLD_WIDTH,
  bottom = WORLD_HEIGHT,
): void {
  const tile = palette.floor.tileSize;
  const startY = 185;
  const firstCol = Math.floor(left / tile);
  const cols = Math.ceil(right / tile);
  const rows = Math.ceil((bottom - startY) / tile);

  ctx.save();
  try {
    for (let r = 0; r < rows; r++) {
    for (let c = firstCol; c < cols; c++) {
      const tx = c * tile;
      const ty = startY + r * tile;
      const isAlt = Math.abs(r + c) % 2 === 1;
      ctx.fillStyle = isAlt ? palette.floor.tileB : palette.floor.tileA;
      ctx.fillRect(tx, ty, tile, tile);

      if (palette.floor.pattern === 'starlight_terrazzo' && isAlt) {
        // Sparkling Googie starbursts on alternate tiles
        const cx = tx + tile * 0.5;
        const cy = ty + tile * 0.5;
        traceStarPath(ctx, cx, cy, 5.5, 2, 4);
        ctx.fillStyle = (r + c - 1) % 4 === 0 ? '#FFD166' : '#FFFFFF';
        ctx.fill();
        ctx.fillStyle = 'rgba(155, 77, 202, 0.32)';
        ctx.fillRect(tx + 9, ty + 11, 2.5, 2.5);
        ctx.fillRect(tx + 34, ty + 32, 2.5, 2.5);
      }
    }
  }

  // Subtle tile grout lines
  ctx.strokeStyle = palette.floor.grout;
  ctx.lineWidth = 1.25;
  for (let c = firstCol; c <= cols; c++) {
    ctx.beginPath();
    ctx.moveTo(c * tile, startY);
    ctx.lineTo(c * tile, bottom);
    ctx.stroke();
  }
  for (let r = 0; r <= rows; r++) {
    ctx.beginPath();
    ctx.moveTo(left, startY + r * tile);
    ctx.lineTo(right, startY + r * tile);
    ctx.stroke();
  }

  // Cherry soda check diamond accents & glossy diagonal sheen
  if (palette.floor.pattern === 'cherry_diamond') {
    ctx.fillStyle = palette.floor.accent;
    for (let r = 1; r < rows; r++) {
      for (let c = 1; c < cols; c++) {
        const ix = c * tile;
        const iy = startY + r * tile;
        ctx.beginPath();
        ctx.moveTo(ix, iy - 4.5);
        ctx.lineTo(ix + 4.5, iy);
        ctx.lineTo(ix, iy + 4.5);
        ctx.lineTo(ix - 4.5, iy);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.beginPath();
    ctx.moveTo(190, startY);
    ctx.lineTo(270, startY);
    ctx.lineTo(90, WORLD_HEIGHT);
    ctx.lineTo(10, WORLD_HEIGHT);
    ctx.closePath();
    ctx.fill();
  }

  // Soft cast shadow under back counter & wall
  const wallGrad = ctx.createLinearGradient(0, startY, 0, startY + 26);
  wallGrad.addColorStop(0, 'rgba(31, 20, 16, 0.24)');
  wallGrad.addColorStop(1, 'rgba(31, 20, 16, 0)');
  ctx.fillStyle = wallGrad;
  ctx.fillRect(Math.min(0, left), startY, Math.max(WORLD_WIDTH, right), 26);

  } finally {
    ctx.restore();
  }
}

function drawEntranceRunnerAndDoor(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  palette: ResolvedVenuePalette,
  stage?: RoomStage,
): void {
  const { queueSlots, doorPos } = (VENUE_LAYOUTS[state.venueId] ?? VENUE_LAYOUTS.hustle_hash).stations;
  const carpet = stage?.carpet ?? { x: 6, bottom: 668 };
  const length = carpet.bottom - 211;
  const doorX = stage ? stage.door.x - doorPos.x : 0;
  const doorY = stage ? stage.door.y - doorPos.y : 0;

  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

  // Carpet runner behind 5 waiting slots
  drawInkedRoundedRect(ctx, carpet.x, 211, 170, length, 8, {
    fill: palette.runner.fill,
    shadow: palette.runner.fillDark,
    lineWidth: 2.2,
  });

  const velvet = ctx.createLinearGradient(carpet.x,0,carpet.x+170,0);
  velvet.addColorStop(0,'#350a2570');
  velvet.addColorStop(.18,'#ffe1a322');
  velvet.addColorStop(.36,'#ffb56922');
  velvet.addColorStop(1,'#2b092755');
  ctx.fillStyle = velvet;
  ctx.fillRect(carpet.x+2,215,166,length-10);
  // Inner runner decorative border
  traceRoundedRectPath(ctx, carpet.x + 7, 218, 156, length - 14, 5);
  ctx.strokeStyle = palette.runner.border;
  ctx.lineWidth = 2.4;
  if (palette.runner.style === 'pier_rope') {
    setLineDashSafe(ctx, [7, 5]);
  } else if (palette.runner.style === 'launch_stripe') {
    setLineDashSafe(ctx, [12, 5]);
  }
  ctx.stroke();
  setLineDashSafe(ctx, []);

  // Subtle waiting spot floor chevrons at queueSlots[0..4]
  ctx.strokeStyle = palette.runner.trim;
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.55;
  for (const slotPos of stage?.queue ?? queueSlots) {
    ctx.beginPath();
    ctx.moveTo(slotPos.x - 14, slotPos.y + 8);
    ctx.lineTo(slotPos.x, slotPos.y - 2);
    ctx.lineTo(slotPos.x + 14, slotPos.y + 8);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Welcome mat near doorway
  ctx.translate(doorX, doorY);
  if (!stage) {
    drawInkedRoundedRect(ctx, 59, 650, 74, 40, 6, {
      fill: '#8B5A2B',
      highlight: '#B07B46',
      shadow: '#633D1A',
      lineWidth: 2,
    });
    ctx.fillStyle = '#FFF3D1';
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('WELCOME', 97, 670);
  }

  // Check if any party is passing through the doorway for subtle open-swing highlight
  const doorActive = state.parties.some(
    (p) =>
      (p.state === 'ARRIVING' ||
        p.state === 'PAID_LEAVING' ||
        p.state === 'WALKOUT_ANGRY' ||
        p.state === 'WALKOUT_JINX') &&
      p.pos.x - doorX < 145 &&
      p.pos.y - doorY > 555,
  );

  if (venuePiece(ctx, state.venueId, 'door', 35, 640, 72, 103)) {
    if (doorActive) glint(ctx, 46, 613, 12);
    return;
  }
  // Retro glass diner door on left flank (anchored around doorPos = (45, 635))
  drawChromeBevel(ctx, 4, 588, 46, 104, 5, {
    base: '#C6D4DA',
    ribs: 0,
    lineWidth: 2.4,
  });
  // Sky-blue glass window pane
  drawInkedRoundedRect(ctx, 11, 597, 32, 56, 3, {
    fill: doorActive ? '#BAE6FD' : '#7DD3FC',
    highlight: '#E0F2FE',
    lineWidth: 1.8,
  });
  // White diagonal glass reflection
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(15, 638);
  ctx.lineTo(36, 608);
  ctx.stroke();
  // Chrome push-bar + tiny OPEN sign
  drawInkedRoundedRect(ctx, 10, 657, 34, 6, 2, {
    fill: '#E6EEF2',
    lineWidth: 1.5,
  });
  drawInkedRoundedRect(ctx, 14, 616, 26, 14, 2.5, {
    fill: '#E63946',
    lineWidth: 1.4,
  });
  ctx.fillStyle = '#FFFDF7';
  ctx.font = 'bold 8px sans-serif';
  ctx.fillText('OPEN', 27, 623.5);

  if (doorActive) {
    ctx.strokeStyle = '#FFE066';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(46, 640, 18, -Math.PI * 0.35, Math.PI * 0.35);
    ctx.stroke();
  }

  } finally {
    ctx.restore();
  }
}

function drawBackWallAndAmbientArt(
  ctx: CanvasRenderingContext2D,
  venueId: GameState['venueId'],
  palette: ResolvedVenuePalette,
  timeMs: number,
): void {
  const timeSec = timeMs / 1000;
  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

  // Upper wall + subtle retro stripes (y: 0..150, keeping HUD bar crisp)
  ctx.fillStyle = palette.wall.upper;
  ctx.fillRect(0, 0, WORLD_WIDTH, 150);
  ctx.fillStyle = palette.wall.upperStripe;
  for (let x = 0; x < WORLD_WIDTH; x += 36) {
    ctx.fillRect(x, 64, 14, 86);
  }

  // Lower wainscoting (y: 148..198)
  ctx.fillStyle = palette.wall.wainscot;
  ctx.fillRect(0, 148, WORLD_WIDTH, 50);
  ctx.fillStyle = palette.wall.wainscotDark;
  ctx.fillRect(0, 184, WORLD_WIDTH, 14);
  ctx.strokeStyle = palette.wall.wainscotLine;
  ctx.lineWidth = 1.4;
  for (let x = 24; x < WORLD_WIDTH; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 150);
    ctx.lineTo(x, 196);
    ctx.stroke();
  }

  // Chair rail / trim bar
  drawInkedRoundedRect(ctx, 0, 145, WORLD_WIDTH, 8, 2, {
    fill: palette.wall.trimBar,
    highlight: '#FFFFFF',
    lineWidth: 1.8,
  });

  // Cosmic & woodgrain wall accents
  if (palette.counter.style === 'cosmic') {
    ctx.fillStyle = '#FFD166';
    for (let x = 40; x < WORLD_WIDTH; x += 64) {
      ctx.beginPath();
      ctx.arc(x, 166, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (palette.counter.style === 'woodgrain') {
    ctx.strokeStyle = 'rgba(92, 50, 22, 0.35)';
    ctx.lineWidth = 1.2;
    for (let x = 18; x < WORLD_WIDTH; x += 96) {
      ctx.beginPath();
      ctx.moveTo(x, 155);
      ctx.quadraticCurveTo(x + 25, 168, x + 55, 157);
      ctx.stroke();
    }
  }

  // Venue-Specific Ambient Wall Art (Left flank x:24..275, Right flank x:1085..1258)
  if (venueId === 'hustle_hash') {
    // Left: Retro framed SPECIALS menu board
    drawInkedRoundedRect(ctx, 34, 80, 128, 60, 6, {
      fill: '#261C1A',
      stroke: '#D9E2E6',
      lineWidth: 3.5,
    });
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 1.8;
    traceRoundedRectPath(ctx, 34, 80, 128, 60, 6);
    ctx.stroke();
    ctx.fillStyle = '#FFE066';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('DAILY SPECIALS', 98, 94);
    ctx.fillStyle = '#FFFDF7';
    ctx.font = 'bold 9px sans-serif';
    ctx.fillText('BURGER & FRIES  $4', 98, 110);
    ctx.fillText('HOT PANCAKES    $3', 98, 124);

    // Right: Iconic 1950s Sunburst Chrome Wall Clock with sweeping hands
    const clockX = 1172;
    const clockY = 112;
    ctx.strokeStyle = '#FFB703';
    ctx.lineWidth = 2.6;
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      const len = i % 2 === 0 ? 31 : 24;
      ctx.beginPath();
      ctx.moveTo(clockX + Math.cos(a) * 16, clockY + Math.sin(a) * 16);
      ctx.lineTo(clockX + Math.cos(a) * len, clockY + Math.sin(a) * len);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(clockX, clockY, 17, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFDF7';
    ctx.fill();
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    const minAngle = timeSec * 0.4 - Math.PI / 2;
    const hrAngle = timeSec * 0.05 - Math.PI / 2;
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(clockX, clockY);
    ctx.lineTo(clockX + Math.cos(hrAngle) * 8, clockY + Math.sin(hrAngle) * 8);
    ctx.moveTo(clockX, clockY);
    ctx.lineTo(clockX + Math.cos(minAngle) * 12, clockY + Math.sin(minAngle) * 12);
    ctx.stroke();
  } else if (venueId === 'lagoon_luau') {
    // Left & Right Brass Portholes showing ocean & swimming cartoon fish
    for (const [px, fishDir] of [
      [104, 1],
      [1172, -1],
    ]) {
      const py = 112;
      ctx.beginPath();
      ctx.arc(px, py, 29, 0, Math.PI * 2);
      ctx.fillStyle = '#D49B38';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.save();
      try {
        ctx.beginPath();
        ctx.arc(px, py, 22, 0, Math.PI * 2);
        ctx.clip();
        ctx.fillStyle = '#1D6A8A';
        ctx.fillRect(px - 24, py - 24, 48, 48);
        ctx.fillStyle = '#2A9D8F';
        ctx.fillRect(px - 24, py + 2, 48, 22);
        // Swimming cartoon silhouette fish
        const fx = px + Math.sin(timeSec * 1.4) * 9 * fishDir;
        const fy = py - 2 + Math.cos(timeSec * 2.3) * 3;
        traceEllipsePath(ctx, fx, fy, 7, 4);
        ctx.fillStyle = '#FFB703';
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(fx - 6 * fishDir, fy);
        ctx.lineTo(fx - 11 * fishDir, fy - 4);
        ctx.lineTo(fx - 11 * fishDir, fy + 4);
        ctx.closePath();
        ctx.fill();
      } finally {
        ctx.restore();
      }

      // Brass rivets around porthole
      ctx.fillStyle = '#FFF3B0';
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        ctx.beginPath();
        ctx.arc(px + Math.cos(a) * 25.5, py + Math.sin(a) * 25.5, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    // Moonbase Malt Shop: Panoramic Googie Space Viewports with Saturn & Orbiting Rocket
    for (const [vx, isLeft] of [
      [104, true],
      [1172, false],
    ] as const) {
      ctx.save();
      try {
        ctx.beginPath();
        ctx.moveTo(vx - 54, 82);
        ctx.lineTo(vx + 54, 82);
        ctx.lineTo(vx + 44, 138);
        ctx.lineTo(vx - 44, 138);
        ctx.closePath();
        ctx.fillStyle = '#14112B';
        ctx.fill();
        ctx.strokeStyle = '#2EC4B6';
        ctx.lineWidth = 3;
        ctx.stroke();

        ctx.clip();
        // Twinkling stars
        ctx.fillStyle = '#FFF8E7';
        for (const [sx, sy] of [
          [-36, 94],
          [-14, 122],
          [18, 92],
          [34, 118],
          [0, 102],
        ]) {
          ctx.beginPath();
          ctx.arc(vx + sx, sy, 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
        if (isLeft) {
          // Ringed Saturn planet
          ctx.beginPath();
          ctx.arc(vx - 6, 110, 12, 0, Math.PI * 2);
          ctx.fillStyle = '#FF9F1C';
          ctx.fill();
          ctx.save();
          try {
            ctx.translate(vx - 6, 110);
            ctx.rotate(-0.32);
            traceEllipsePath(ctx, 0, 0, 22, 5);
            ctx.strokeStyle = '#FFD166';
            ctx.lineWidth = 2.6;
            ctx.stroke();
          } finally {
            ctx.restore();
          }
        } else {
          // Orbiting retro rocket
          const rx = vx + Math.sin(timeSec * 1.2) * 18;
          const ry = 108 + Math.cos(timeSec * 1.8) * 6;
          traceEllipsePath(ctx, rx, ry, 10, 4.5);
          ctx.fillStyle = '#E6EEF2';
          ctx.fill();
          ctx.fillStyle = '#E63946';
          ctx.beginPath();
          ctx.moveTo(rx + 8, ry - 3.5);
          ctx.lineTo(rx + 15, ry);
          ctx.lineTo(rx + 8, ry + 3.5);
          ctx.closePath();
          ctx.fill();
        }
      } finally {
        ctx.restore();
      }
    }
  }

  } finally {
    ctx.restore();
  }
}

function drawVenueMarqueeSign(
  ctx: CanvasRenderingContext2D,
  palette: ResolvedVenuePalette,
  timeMs: number,
  stage?: RoomStage,
): void {
  const pulse = 0.88 + 0.12 * Math.sin(timeMs * 0.005);
  const mx = 460;
  const my = 68;
  const mw = 360;
  const mh = 30;

  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    if (stage) ctx.translate((stage.left + stage.right) / 2 - (mx + mw / 2), 0);
    // Flanking side emblems depending on signage style
    if (palette.signage.style === 'gold_marquee') {
      // Route 66 Golden Wall Sconces flanking the marquee
      for (const sx of [424, 856]) {
        ctx.beginPath();
        ctx.arc(sx, 84, 11, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 224, 102, 0.35)';
        ctx.fill();
        drawInkedRoundedRect(ctx, sx - 6, 77, 12, 14, 4, {
          fill: '#FFB703',
          highlight: '#FFF3B0',
          lineWidth: 1.8,
        });
      }
    } else if (palette.signage.style === 'atomic_glow') {
      // Mid-century rotating 8-point atomic starbursts
      const rot = posMod1((timeMs * 0.0008) / (Math.PI * 2)) * Math.PI * 2;
      for (const sx of [430, 850]) {
        ctx.save();
        try {
          ctx.translate(sx, 83);
          ctx.rotate(rot);
          traceStarPath(ctx, 0, 0, 15, 5, 8);
          ctx.fillStyle = '#72F5E8';
          ctx.fill();
          ctx.strokeStyle = '#9B4DCA';
          ctx.lineWidth = 2;
          ctx.stroke();
        } finally {
          ctx.restore();
        }
      }
    } else {
      // Classic 50s chrome side wings
      for (const dir of [-1, 1]) {
        const baseX = dir < 0 ? mx : mx + mw;
        ctx.fillStyle = palette.signage.accentColor;
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(baseX, my + 5);
        ctx.lineTo(baseX + dir * 22, my + 9);
        ctx.lineTo(baseX + dir * 14, my + 24);
        ctx.lineTo(baseX, my + 25);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }

    // Outer marquee casing
    drawInkedRoundedRect(ctx, mx, my, mw, mh, 10, {
      fill: palette.signage.frameFill,
      shadow: palette.signage.frameShadow,
      lineWidth: 2.6,
    });
    // Dark enamel sign face
    drawInkedRoundedRect(ctx, mx + 5, my + 4, mw - 10, mh - 8, 6, {
      fill: palette.signage.faceFill,
      lineWidth: 1.6,
    });

    // Neon tube border glow
    drawNeonGlow(
      ctx,
      (c) => traceRoundedRectPath(c, mx + 5, my + 4, mw - 10, mh - 8, 6),
      {
        glowColor: palette.signage.neonGlow,
        coreColor: palette.signage.neonColor,
        outerWidth: 7,
        innerWidth: 2.2,
        pulseAlpha: 0.36 * pulse,
      },
    );

    // Chasing Route 66 incandescent bulbs on gold_marquee
    if (palette.signage.style === 'gold_marquee') {
      const chasePhase = Math.floor(Math.max(0, safeNum(timeMs)) / 160);
      for (let i = 0; i < 12; i++) {
        const bx = mx + 14 + i * 30;
        const litTop = (i + chasePhase) % 3 === 0;
        const litBot = (i + chasePhase + 1) % 3 === 0;
        ctx.fillStyle = litTop ? '#FFF3B0' : '#D97706';
        ctx.beginPath();
        ctx.arc(bx, my + 2.5, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = litBot ? '#FFF3B0' : '#D97706';
        ctx.beginPath();
        ctx.arc(bx, my + mh - 2.5, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Venue Sign Title Typography
    ctx.fillStyle = palette.signage.textColor;
    ctx.font = 'italic 900 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    glint(ctx, mx+46, my+15, 5 * pulse);
    glint(ctx, mx+mw-46, my+15, 5 * pulse);
    ctx.fillText(palette.signTitle, mx + mw / 2, my + mh / 2 + 1);
  } finally {
    ctx.restore();
  }
}

function drawCookTicket(ctx: CanvasRenderingContext2D, x: number, y: number, slot: StoveSlotState) {
  const progress = clamp(slot.progress, 0, 1);
  traceEllipsePath(ctx, x, y, 12, 12);
  ctx.fillStyle = '#33202b';
  ctx.fill();
  drawRadialTimerRing(ctx, x, y, 12, progress, {
    fillColor: progress > .75 ? '#FFB703' : '#4ADE80',
    lineWidth: 3,
  });
  ctx.fillStyle = '#FFFDF7';
  ctx.font = 'bold 10px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('#' + slot.tableNumber, x, y + .5);
}

/** Where a spot on the full-width counter is drawn. An upright phone squeezes it. */
type AlongCounter = (x: number) => number;

function drawKitchenInteriorAndGrills(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  palette: ResolvedVenuePalette,
  timeMs: number,
  at: AlongCounter,
): void {
  const timeSec = timeMs / 1000;
  const stoveTier = clamp(Math.floor(state.upgrades.stove_grill), 0, 3);

  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const painted = Boolean(artwork(roomPainting[state.venueId]));
    if (!painted) {
    // Recessed kitchen interior frame (x: 390..890, y: 100..158)
    drawInkedRoundedRect(ctx, at(390), 100, at(890) - at(390), 58, 6, {
      fill: palette.kitchen.backTile,
      stroke: INK_PRIMARY,
      lineWidth: 2.6,
    });

    // Subway backsplash tiles inside kitchen
    ctx.strokeStyle = 'rgba(43, 29, 23, 0.14)';
    ctx.lineWidth = 1;
    for (let y = 114; y < 156; y += 12) {
      ctx.beginPath();
      ctx.moveTo(at(392), y);
      ctx.lineTo(at(888), y);
      ctx.stroke();
    }

    }
    // Chef Bram rendered STRICTLY BEFORE overhead exhaust hood, heat lamps & grill deck!
    drawChef(ctx, state.kitchen, state.venueId, timeSec, at(392), at(888));

    // Stainless overhead exhaust hood (y: 100..113)
    if (!painted) drawChromeBevel(ctx, at(394), 100, at(886) - at(394), 13, 3, {
      base: palette.kitchen.backSteel,
      shadow: palette.kitchen.backSteelDark,
      ribs: 1,
      lineWidth: 1.8,
    });

    // Pass Heat Lamps (4, 5, or 6 matching state.kitchen.maxPassSlots)
    const activeLamps = clamp(state.kitchen.maxPassSlots, 4, 6);
    for (let i = 0; i < activeLamps; i++) {
      const slotPos = state.kitchen.passSlots[i]?.pos;
      if (!slotPos) continue;
      const lx = slotPos.x;
      // Soft trapezoidal warm light cone onto pass slot
      ctx.save();
      try {
        ctx.globalAlpha = 0.16;
        ctx.beginPath();
        ctx.moveTo(lx - 8, 114);
        ctx.lineTo(lx + 8, 114);
        ctx.lineTo(lx + 28, 178);
        ctx.lineTo(lx - 28, 178);
        ctx.closePath();
        ctx.fillStyle = palette.kitchen.heatLampGlow;
        ctx.fill();
      } finally {
        ctx.restore();
      }

      if (venuePiece(ctx, state.venueId, 'lamp', lx, 102, 32 + state.upgrades.pass_heat_lamp * 3)) continue;
      // Hanging chrome/brass lamp dome
      ctx.beginPath();
      ctx.arc(lx, 112, 8.5, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = state.upgrades.pass_heat_lamp >= 2 ? '#FFB703' : '#D9E2E6';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

  // Sizzling Grill / Stove Deck (tier 0..3 visual upgrade progression)
  const grillColor =
    stoveTier === 0
      ? palette.kitchen.grillIron
      : stoveTier === 1
        ? '#556068'
        : stoveTier === 2
          ? '#6E7D86'
          : '#8B5A3C'; // Master Chef copper-accented line!
  drawInkedRoundedRect(ctx, at(404), 147, at(848) - at(404), 10, 4, {
    fill: grillColor,
    highlight: stoveTier >= 2 ? '#D9E2E6' : '#585250',
    lineWidth: 2,
  });
  if (stoveTier >= 2) {
    // Commercial red stove control knobs
    ctx.fillStyle = '#E63946';
    for (let k = 0; k < 4; k++) {
      ctx.beginPath();
      ctx.arc(at(460 + k * 118), 152, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Stove Slots (2..4 burners) with live radial cook progress rings & holding_ready shimmer
  const slots = state.kitchen.stoveSlots;
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const burnerX = state.kitchen.passSlots[slot.slotIndex].pos.x;
    const burnerY = 149;

    // Cast-iron burner ring
    traceEllipsePath(ctx, burnerX, burnerY, 20, 5.8);
    ctx.fillStyle = '#252120';
    ctx.fill();
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    if (slot.status === 'empty') {
      // Subtle blue pilot light dot
      ctx.beginPath();
      ctx.arc(burnerX, burnerY, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = stoveTier >= 3 ? '#38BDF8' : '#60A5FA';
      ctx.fill();
    } else if (slot.status === 'cooking') {
      // Flickering flame halo
      const flamePulse = 0.8 + 0.2 * Math.sin(timeSec * 22 + i * 2);
      traceEllipsePath(ctx, burnerX, burnerY, 17 * flamePulse, 4.5);
      ctx.fillStyle = stoveTier >= 3 ? '#38BDF8' : palette.kitchen.flameGlow;
      ctx.fill();
      traceEllipsePath(ctx, burnerX, burnerY - 1, 11 * flamePulse, 3);
      ctx.fillStyle = '#FFE066';
      ctx.fill();

      // Miniature dish silhouette cooking in skillet + steam
      if (slot.dishId) {
        drawDishIllustration(ctx, slot.dishId, burnerX, burnerY - 5, 0.56, {
          steam: true,
          timeMs,
        });
      }

      // When the pad is occupied, keep the new ticket above the burner.
      if (state.kitchen.passSlots[i]?.dishId) drawCookTicket(ctx, burnerX, 126, slot);
    } else if (slot.status === 'holding_ready') {
      // original Zero-Burn Backpressure: warm golden shimmer + HOT pill!
      const glowAlpha = clampAlpha(0.45 + 0.28 * Math.sin(timeSec * 7 + i));
      ctx.save();
      try {
        ctx.globalAlpha = glowAlpha;
        ctx.beginPath();
        ctx.arc(burnerX, 134, 20, 0, Math.PI * 2);
        ctx.fillStyle = '#FFE082';
        ctx.fill();
      } finally {
        ctx.restore();
      }

      if (slot.dishId) {
        drawDishIllustration(ctx, slot.dishId, burnerX, burnerY - 6, 0.65, {
          withPlate: true,
          steam: true,
          timeMs,
        });
      }
      drawRadialTimerRing(ctx, burnerX, 131, 13, 1, {
        fillColor: '#FFB703',
        lineWidth: 3.4,
      });
      drawInkedRoundedRect(ctx, burnerX - 15, 116, 30, 12, 4, {
        fill: '#FFB703',
        highlight: '#FFE066',
        lineWidth: 1.4,
      });
      ctx.fillStyle = INK_PRIMARY;
      ctx.font = 'bold 8px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        slot.tableNumber !== null ? `#${slot.tableNumber}` : 'HOT',
        burnerX,
        122.5,
      );
    }
  }

  } finally {
    ctx.restore();
  }
}

// The front of the pass, between the ledge and the floor, in each restaurant's
// own material. Everything repeats from the left end, so it fits both layouts.
function paintCounterFront(ctx: CanvasRenderingContext2D, venue: GameState['venueId'], left: number, right: number) {
  const top = 177, bottom = 200, width = right - left;
  const row = (pitch: number, paint: (x: number, index: number) => void) => {
    const count = Math.max(1, Math.round(width / pitch));
    for (let i = 0; i < count; i++) paint(left + (i + .5) * width / count, i);
  };
  const line = (x: number, y: number, x1: number, y1: number, pen: number, color: string) => {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x1, y1);
    ctx.lineWidth = pen;
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  ctx.save();
  try {
    ctx.beginPath();
    ctx.rect(left, top, width, bottom - top);
    ctx.clip();
    switch (venue) {
      case 'lagoon_luau':
        row(13, (x, i) => {
          line(x, top, x, bottom, 12.4, '#5e3216');
          line(x, top, x, bottom, 10, i % 2 ? '#d99c48' : '#c98436');
          line(x - 2.6, top, x - 2.6, bottom, 2.4, '#ffdc92b0');
          line(x - 5, 184 + i * 5 % 11, x + 5, 184 + i * 5 % 11, 1.5, '#7a451c');
        });
        line(left, 180, right, 180, 3.4, '#5e3216');
        line(left, 179.6, right, 179.6, 1.8, '#ffe3a0');
        break;
      case 'moonbase_malt':
        row(84, x => line(x + 42, top, x + 42, bottom, 1.6, '#211b57'));
        line(left, 180, right, 180, 5, '#3ee6f966');
        line(left, 180, right, 180, 2.2, '#bdfcff');
        row(28, (x, i) => {
          traceEllipsePath(ctx, x, 190, 5.6, 5.6);
          ctx.fillStyle = i % 2 ? '#ff6fd533' : '#5ff3ff33';
          ctx.fill();
          traceEllipsePath(ctx, x, 190, 3, 3);
          ctx.fillStyle = i % 2 ? '#ff8fe0' : '#8ff8ff';
          ctx.fill();
        });
        break;
      case 'rusty_spur':
        row(78, x => {
          traceRoundedRectPath(ctx, x - 33, 181, 66, 14, 3);
          ctx.fillStyle = '#935027';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#3c180e';
          ctx.stroke();
          line(x - 30, 182.6, x + 30, 182.6, 1.4, '#e6a066a0');
          traceStarPath(ctx, x, 188, 5.4, 2.4, 5);
          ctx.fillStyle = '#ffce5c';
          ctx.fill();
        });
        break;
      case 'frostbite':
        for (const y of [184, 194.5]) {
          line(left, y, right, y, 11, '#472512');
          line(left, y, right, y, 8.6, '#a56b3d');
          line(left, y - 2.4, right, y - 2.4, 2, '#e3b27c');
        }
        row(97, (x, i) => line(x, 180 + i % 2 * 11, x, 188 + i % 2 * 11, 1.6, '#4f2b16'));
        // Snow has blown in under the ledge.
        ctx.beginPath();
        ctx.moveTo(left, top);
        ctx.lineTo(right, top);
        ctx.lineTo(right, 180);
        row(23, (_, i) => {
          const count = Math.max(1, Math.round(width / 23));
          const x = right - i * width / count, step = width / count;
          ctx.quadraticCurveTo(x - step / 2, 183 + i * 7 % 5, x - step, 179);
        });
        ctx.closePath();
        ctx.fillStyle = '#f7fdff';
        ctx.fill();
        break;
      case 'hollywood':
        row(38, x => {
          for (const [radius, color] of [[17, '#ffcf5e'], [12, '#17786a'], [7, '#ffcf5e']] as const) {
            ctx.beginPath();
            ctx.arc(x, bottom, radius, Math.PI, 0);
            ctx.fillStyle = color;
            ctx.fill();
          }
          for (const a of [-1.1, -.55, 0, .55, 1.1]) line(x + Math.sin(a) * 7, bottom - Math.cos(a) * 7,
            x + Math.sin(a) * 17, bottom - Math.cos(a) * 17, 1.5, '#ffcf5e');
        });
        line(left, 179, right, 179, 2.4, '#ffd976');
        break;
      default:
        // Black and white checks over red enamel, with ribbed chrome posts.
        row(5, (x, i) => {
          ctx.fillStyle = i % 2 ? '#fff9ea' : '#2c1a26';
          ctx.fillRect(x - 3, 178, 6, 4);
          ctx.fillStyle = i % 2 ? '#2c1a26' : '#fff9ea';
          ctx.fillRect(x - 3, 182, 6, 4);
        });
        row(128, x => {
          for (const dx of [-8, -4, 0, 4, 8]) {
            line(x + dx, 178, x + dx, bottom, 3.6, '#6f7f8b');
            line(x + dx - .6, 178, x + dx - .6, bottom, 1.7, '#f6fcff');
          }
        });
    }
  } finally { ctx.restore(); }
}

// The front has hundreds of small strokes and never moves. Paint it once.
let counterFront: { key: string; surface: HTMLCanvasElement } | undefined;
onLayerReset(() => { counterFront = undefined; });
function dressCounter(ctx: CanvasRenderingContext2D, venue: GameState['venueId'], left: number, right: number) {
  const width = right - left, density = 3;
  if (typeof document !== 'undefined' && typeof ctx.drawImage === 'function') {
    const key = [venue, left, right].join('/');
    if (counterFront?.key !== key) {
      const surface = counterFront?.surface ?? createLayerCanvas();
      surface.width = Math.ceil(width * density);
      surface.height = 23 * density;
      const brush = surface.getContext('2d');
      if (brush) {
        brush.lineJoin = brush.lineCap = 'round';
        brush.setTransform(surface.width / width, 0, 0, density, -left * surface.width / width, -177 * density);
        paintCounterFront(brush, venue, left, right);
        counterFront = { key, surface };
      }
    }
    if (counterFront?.key === key) {
      ctx.drawImage(counterFront.surface, left, 177, width, 23);
      return;
    }
  }
  paintCounterFront(ctx, venue, left, right);
}

function drawPassCounterAndBackStations(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  palette: ResolvedVenuePalette,
  timeMs: number,
  bellPulseTimer: number,
  at: AlongCounter,
  dock?: Readonly<Vec2>,
): void {
  const end = at(1068);
  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

  // Full Kitchen Pass Counter Body (x: 295..1068, y: 152..202)
  drawInkedRoundedRect(ctx, at(295), 174, end - at(295), 28, 6, {
    fill: palette.counter.frontFace,
    shadow: palette.counter.frontShadow,
    lineWidth: 2.5,
  });
  // Countertop ledge
  drawInkedRoundedRect(ctx, at(292), 152, end + 3 - at(292), 25, 6, {
    fill: palette.counter.topFill,
    highlight: palette.counter.topHighlight,
    lineWidth: 2.5,
  });

  // Counter style details (chrome ribs / woodgrain brass rails / cosmic cyan strip + rivets)
  if (palette.counter.style === 'chrome') {
    dressCounter(ctx, state.venueId, at(297), end - 3);
  } else if (palette.counter.style === 'woodgrain') {
    ctx.strokeStyle = '#6B3E1C';
    ctx.lineWidth = 1.5;
    for (let x = 320; x < 1050; x += 72) {
      ctx.beginPath();
      ctx.moveTo(x, 184);
      ctx.quadraticCurveTo(x + 28, 192, x + 56, 184);
      ctx.stroke();
    }
    ctx.fillStyle = '#E8B84B';
    ctx.fillRect(at(296), 175, end - 1 - at(296), 4.5);
  } else {
    // Cosmic enamel with golden rivets & glowing cyan edge strip
    ctx.fillStyle = '#48CAE4';
    ctx.fillRect(at(296), 175, end - 1 - at(296), 4);
    ctx.fillStyle = palette.counter.rivetColor;
    for (let x = 315; x < 1055; x += 48) {
      ctx.beginPath();
      ctx.arc(x, 190, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Reflected light along the counter lip.
  const chrome = ctx.createLinearGradient(0, 152, 0, 202);
  // A timber top keeps its own color. Chrome and marble shine.
  const timber = state.venueId === 'lagoon_luau' || state.venueId === 'rusty_spur' || state.venueId === 'frostbite';
  chrome.addColorStop(0, timber ? '#ffedca24' : '#ffedca99');
  chrome.addColorStop(.4, timber ? '#fff3d03c' : '#fdfff0aa');
  chrome.addColorStop(.53, '#31123270');
  chrome.addColorStop(.67, '#5d233840');
  chrome.addColorStop(.77, '#fff8c966');
  chrome.addColorStop(1, '#28092291');
  ctx.fillStyle = chrome;
  ctx.fillRect(at(297),154,end-3-at(297),46);
  for(let x=302; x<1050; x+=76) {
    ctx.fillStyle='#ffffff5c';
    ctx.beginPath();
    ctx.moveTo(x,175); ctx.lineTo(x+13,154); ctx.lineTo(x+31,154); ctx.lineTo(x+18,175);
    ctx.fill();
  }
  ctx.fillStyle = palette.counter.trimStripe;
  ctx.fillRect(at(299),197,end-4-at(299),3);

  // ---- Chrome Order Wheel at kitchen.orderWheelPos (340, 168) ----
  {
    const wx = safeNum(state.kitchen.orderWheelPos.x, 340);
    const wy = safeNum(state.kitchen.orderWheelPos.y, 168);

    if (!artwork('service')) {
      // Chrome pedestal stand
      drawInkedRoundedRect(ctx, wx - 4, wy, 8, 26, 2, {
        fill: '#D9E2E6',
        shadow: '#8E9DA6',
        lineWidth: 2,
      });
      traceEllipsePath(ctx, wx, wy + 25, 14, 4.5);
      ctx.fillStyle = '#B8C7CE';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
    // Rotating spoked chrome wheel
    const spinAngle = safeNum(state.kitchen.orderWheelSpinTimer) * 10;
    const wheelCy = wy - 10;
    ctx.save();
    try {
      ctx.translate(wx, wheelCy);
      if (!sprite(ctx, 'service', 0, 0, 4 + Math.sin(spinAngle) * 2, 70)) {
        ctx.rotate(spinAngle);
        ctx.beginPath();
        ctx.arc(0, 0, 21, 0, Math.PI * 2);
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 5.4;
        ctx.stroke();
        ctx.strokeStyle = '#E6EEF2';
        ctx.lineWidth = 2.6;
        ctx.stroke();
        for (let s = 0; s < 6; s++) {
          const a = (s * Math.PI) / 3;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(a) * 20, Math.sin(a) * 20);
          ctx.strokeStyle = '#9FB0B8';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#E63946';
        ctx.fill();
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    } finally {
      ctx.restore();
    }

    // Clipped paper order tickets fanned around wheel rim
    const tickets = state.kitchen.orderWheel.slice(0, 6);
    for (let i = 0; i < tickets.length; i++) {
      const ticket = tickets[i];
      const a = -Math.PI * 0.8 + i * 0.52 + spinAngle * 0.25;
      const tx = wx + Math.cos(a) * 19;
      const ty = wheelCy + Math.sin(a) * 16;
      drawInkedRoundedRect(ctx, tx - 6.5, ty - 8, 13, 16, 2, {
        fill: '#FFFDF7',
        lineWidth: 1.5,
      });
      ctx.fillStyle = '#E63946';
      ctx.fillRect(tx - 5, ty - 6.5, 10, 2.2);
      ctx.fillStyle = INK_PRIMARY;
      ctx.font = 'bold 8px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`#${ticket.tableNumber}`, tx, ty + 2);
    }
  }

  // ---- Chrome Service Bell at (392, 166) with DING! ripple ----
  {
    const bx = at(392);
    const by = 166;
    const bellTilt =
      bellPulseTimer > 0 ? Math.sin(bellPulseTimer * 40) * 0.14 : 0;

    if (bellPulseTimer > 0) {
      ctx.textBaseline='middle';
      ctx.textAlign='center';
      ctx.font='italic 1000 18px sans-serif';
      ctx.lineWidth=5;
      ctx.strokeStyle='#4b1327';
      ctx.fillStyle='#ffe759';
      ctx.strokeText('ORDER UP!',Math.max(bx-47,at(295)+58),109);
      ctx.fillText('ORDER UP!',Math.max(bx-47,at(295)+58),109);
      const p = 1 - clamp(bellPulseTimer / 0.55, 0, 1);
      ctx.save();
      try {
        ctx.strokeStyle = '#FFE066';
        ctx.lineWidth = 2.4;
        ctx.globalAlpha = clampAlpha(1 - p);
        ctx.beginPath();
        ctx.arc(bx, by - 4, 12 + p * 22, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(bx, by - 4, 6 + p * 14, 0, Math.PI * 2);
        ctx.stroke();
      } finally {
        ctx.restore();
      }
    }

    ctx.save();
    try {
      ctx.translate(bx, by);
      ctx.rotate(bellTilt);
      if (!sprite(ctx,'props',11,0,-3,28)) {
      ctx.beginPath();
      ctx.arc(0, 0, 8.5, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = '#E6EEF2';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = '#2B1D17';
      ctx.fillRect(-9.5, 0, 19, 3);
      ctx.beginPath();
      ctx.arc(0, -9.5, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = '#FFB703';
      ctx.fill();
      ctx.stroke();
      }
    } finally {
      ctx.restore();
    }
  }

  // ---- Kitchen Pass Slots (0..5) ----
  for (const slot of state.kitchen.passSlots) {
    const sx = safeNum(slot.pos.x);
    const sy = safeNum(slot.pos.y, 174);
    const active = slot.slotIndex < state.kitchen.maxPassSlots;

    if (!active) {
      // Riveted brushed-metal cover plate (unlocks via pass_heat_lamp upgrade!)
      drawChromeBevel(ctx, sx - 25, sy - 14, 50, 26, 4, {
        base: '#9AA8B0',
        shadow: '#6C7A82',
        ribs: 1,
        lineWidth: 1.8,
      });
      ctx.fillStyle = '#536068';
      for (const [rx, ry] of [
        [-20, -9],
        [20, -9],
        [-20, 7],
        [20, 7],
      ]) {
        ctx.beginPath();
        ctx.arc(sx + rx, sy + ry, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      continue;
    }

    // Active warming pad with subtle warm glow
    drawInkedRoundedRect(ctx, sx - 26, sy - 14, 52, 26, 5, {
      fill: '#3A3230',
      stroke: INK_PRIMARY,
      lineWidth: 1.8,
    });
    traceRoundedRectPath(ctx, sx - 23, sy - 11, 46, 20, 3);
    ctx.strokeStyle = 'rgba(255, 224, 130, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    if (slot.dishId === null) {
      for (let line = -2; line <= 2; line++) {
        ctx.fillStyle = '#dcc2a14d';
        ctx.fillRect(sx-17, sy+line*3, 34, 1);
      }
    }
    const burner = state.kitchen.stoveSlots[slot.slotIndex];
    if (slot.dishId === null && burner?.status === 'cooking') {
      drawCookTicket(ctx, sx, sy - 1, burner);
    }
    if (slot.dishId !== null) {
      const pending = state.parties.find(p => p.id === slot.partyId)?.members?.filter(m => m.meal === 'ordered');
      const meals = pending?.filter(m => m.cookUntilSec === undefined);
      if (slot.fromBurner === undefined) {
        if (meals && meals.length > 1) {
          const cols = Math.min(3, meals.length);
          meals.forEach((m, i) => drawDishIllustration(ctx, m.dishId!,
            sx + ((i % cols) - (cols - 1) / 2) * 15, sy - 7 + (i >= cols ? 9 : 0),
            .72, { withPlate: true, steam: i === 0, timeMs }));
        } else {
          drawDishIllustration(ctx, slot.dishId, sx, sy - 5, 1.25, {
            withPlate: true, steam: true, timeMs,
          });
        }
      }
      if (slot.tableNumber !== null) {
        // A gold count means more portions are cooking. The green check
        // means everything still needed for this table can be collected.
        const partial = meals && pending && meals.length < pending.length;
        const width = partial ? 51 : meals ? 40 : 30;
        drawInkedRoundedRect(ctx, sx - width / 2, sy + 10, width, 15, 5, {
          fill: partial ? '#ffda67' : meals ? '#99f6c7' : '#FFFDF7',
          highlight: '#FFE066',
          lineWidth: 1.8,
        });
        ctx.fillStyle = INK_PRIMARY;
        ctx.font = 'bold 10.5px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const count = partial ? ' ' + meals.length + '/' + pending.length : meals ? ' ✓' : '';
        ctx.fillText('#' + slot.tableNumber + count, sx, sy + 18);
      }
    }
  }

  // Moving plates cross the lip of the counter, in front of all warming pads.
  for (const slot of state.kitchen.passSlots) {
    if (!slot.dishId || slot.fromBurner === undefined) continue;
    const pose = platePose(state.kitchen, slot);
    drawDishIllustration(ctx, slot.dishId, pose.x, pose.y, pose.scale, {
      withPlate: true, steam: true, timeMs,
    });
  }

  // ---- Coffee Machine at stations.coffee.pos (920, 172), Tier 0..3 ----
  {
    const coffee = state.stations.coffee;
    const cx = safeNum(coffee.pos.x, 920);
    const cy = safeNum(coffee.pos.y, 172);
    const tier = clamp(Math.floor(coffee.tier), 0, 3);

    if (sprite(ctx, 'props', 0, cx, cy - 18, 76 + tier * 4)) {
      // Two or three carafes share a chrome warming shelf. The espresso
      // machine gets a brass pressure dial with a live needle.
      if (tier > 0) {
        const shelf = tier === 1 ? 51 : 69;
        drawChromeBevel(ctx, cx - shelf / 2, cy + 4, shelf, 8, 3, { ribs: 0, lineWidth: 1.6 });
      }
      if (tier === 3) {
        const needle = -1.4 + Math.cos(timeMs * .007) * .85;
        const x = cx + 17;
        const y = cy - 43;
        traceEllipsePath(ctx, x, y, 10, 10);
        ctx.fillStyle = '#fff3c2';
        ctx.fill();
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.strokeStyle = '#ffbd3c';
        ctx.lineWidth = 2.8;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x, y + 2);
        ctx.lineTo(x + Math.cos(needle) * 7, y + Math.sin(needle) * 7);
        ctx.strokeStyle = '#b62230';
        ctx.stroke();
        glint(ctx, x - 7, y - 6, 4 + Math.sin(timeMs * .005));
      }
    } else {
    // Brewer chassis scales in richness across tiers 0..3
    const bodyFill =
      tier === 3 ? '#B87333' : tier === 2 ? '#2D3748' : tier === 1 ? '#B8C7CE' : '#9AA8B0';
    drawInkedRoundedRect(ctx, cx - 28, cy - 30, 56, 38, 6, {
      fill: bodyFill,
      highlight: tier === 3 ? '#F4C07A' : '#E6EEF2',
      shadow: '#4A5568',
      lineWidth: 2.3,
    });
    // Top espresso header & brass pressure gauge at tier 3
    drawInkedRoundedRect(ctx, cx - 24, cy - 27, 48, 10, 3, {
      fill: tier >= 2 ? '#E63946' : '#1FA2A8',
      lineWidth: 1.6,
    });
    if (tier >= 3) {
      ctx.beginPath();
      ctx.arc(cx, cy - 22, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFDF7';
      ctx.fill();
      ctx.strokeStyle = '#FFB703';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    }
    // Carafes / Cups (1..3 matching coffee.maxCups)
    const maxCups = clamp(coffee.maxCups, 1, 3);
    for (let i = 0; i < maxCups; i++) {
      const mx = cx + (i - (maxCups - 1) / 2) * 16;
      const isReady = i < coffee.readyCups;
      drawCoffeeMug(ctx, mx, cy - 4, 0.78, {
        empty: !isReady,
        steam: isReady,
        timeMs,
      });
    }

    // Brew progress ring when brewing next cup
    if (
      coffee.readyCups < coffee.maxCups &&
      coffee.brewDuration > 0 &&
      coffee.disabledTimer <= 0 &&
      (state.hazards.disabledStations.coffee ?? 0) <= 0
    ) {
      const prog = clamp(coffee.brewTimer / coffee.brewDuration, 0, 1);
      drawRadialTimerRing(ctx, cx, cy + 16, 10, prog, {
        fillColor: '#C87D32',
        lineWidth: 3,
      });
    }
  }

  // ---- Snack Counter at stations.snack.pos (1020, 172) ----
  {
    const snack = state.stations.snack;
    const sx = safeNum(snack.pos.x, 1020);
    const sy = safeNum(snack.pos.y, 172);

    if (!snack.unlocked && venuePiece(ctx, state.venueId, 'centerpiece', sx, sy - 9, 42)) {
      glint(ctx,sx-8,sy-17,4*Math.sin(timeMs*.003));
    } else if (!snack.unlocked) {
      // Venue 1 Dizzys Diner: non-interactive retro diner condiments (napkin dispenser + ketchup/mustard)
      drawChromeBevel(ctx, sx - 20, sy - 18, 16, 22, 3, { ribs: 1, lineWidth: 1.8 });
      drawInkedRoundedRect(ctx, sx + 2, sy - 20, 10, 24, 3, {
        fill: '#E63946',
        highlight: '#FF7580',
        lineWidth: 1.8,
      });
      drawInkedRoundedRect(ctx, sx + 14, sy - 18, 10, 22, 3, {
        fill: '#FFB703',
        highlight: '#FFE066',
        lineWidth: 1.8,
      });
    } else {
      const tier = clamp(Math.floor(snack.tier), 0, 2);
      // Display pedestal
      drawInkedRoundedRect(ctx, sx - 28, sy - 4, 56, 14, 4, {
        fill: tier >= 2 ? '#FFB703' : '#D9E2E6',
        highlight: '#FFFFFF',
        lineWidth: 2,
      });
      // Show the actual stock through the glass, including an empty case
      // while the next dessert is being prepared.
      const width = 54 + 6 * tier;
      const glass = ctx.createLinearGradient(sx, sy - 42, sx, sy - 2);
      glass.addColorStop(0, '#fffde9');
      glass.addColorStop(.15, '#c3ffffdb');
      glass.addColorStop(.5, '#92b8d994');
      glass.addColorStop(1, '#386482');
      drawInkedRoundedRect(ctx, sx - width / 2, sy - 42, width, 40, tier ? 9 : 18, {
        fill: glass,
        lineWidth: 2.2,
      });
      if (tier === 0) {
        traceEllipsePath(ctx, sx, sy - 45, 6, 5);
        ctx.fillStyle = '#ffdc76';
        ctx.fill();
        ctx.strokeStyle = INK_PRIMARY;
        ctx.stroke();
      } else {
        drawChromeBevel(ctx, sx - width / 2, sy - 45, width, 9, 4, { ribs: 0 });
        if (tier === 2) {
          drawInkedRoundedRect(ctx, sx - 22, sy - 46, 44, 8, 3, {
            fill: '#9B4DCA', highlight: '#eda3ff', lineWidth: 1.5,
          });
        }
      }
      drawChromeBevel(ctx, sx - width / 2, sy - 9, width, 11, 4, { ribs: 0 });
      glint(ctx, sx + width / 2 - 9, sy - 31, 4 + Math.sin(timeMs * .004));
      // Ready snack dishes displayed inside case
      const maxSnacks = clamp(snack.maxSnacks, 1, 3);
      for (let i = 0; i < Math.min(snack.readySnacks, maxSnacks); i++) {
        const dx = sx + (i - (maxSnacks - 1) / 2) * 15;
        drawDishIllustration(
          ctx,
          snack.snackDishId ?? 'ds_key_lime_tart',
          dx,
          sy - 17,
          maxSnacks === 1 ? 1 : maxSnacks === 2 ? .86 : .71,
          { timeMs },
        );
      }
      if (
        snack.readySnacks < snack.maxSnacks &&
        snack.restockDuration > 0 &&
        snack.disabledTimer <= 0 &&
        (state.hazards.disabledStations.snack ?? 0) <= 0
      ) {
        const prog = clamp(snack.restockTimer / snack.restockDuration, 0, 1);
        drawRadialTimerRing(ctx, sx, sy + 17, 10, prog, {
          fillColor: '#FF758F',
          lineWidth: 3,
        });
      }
    }
  }

  // ---- Helper Dock Floor Pad at helperDockPos (1145, 585) ----
  {
    const { x: hx, y: hy } = dock ?? (VENUE_LAYOUTS[state.venueId] ?? VENUE_LAYOUTS.hustle_hash).stations.helperDockPos;
    const helperOwned = state.stations.helper?.owned === true;
    const helperName = (VENUES[state.venueId]?.helperName ?? 'HELPER').toUpperCase();

    const hasDock = sprite(ctx, 'service', 15, hx, hy + 5, 78);
    if (!hasDock) {
      drawInkedRoundedRect(ctx, hx - 32, hy - 26, 64, 52, 8, {
        fill: helperOwned ? '#B8C7CE' : '#9AA4AC',
        highlight: '#E6EEF2',
        shadow: '#6C7A82',
        lineWidth: 2.2,
      });
      // Hazard stripes along bottom edge
      ctx.fillStyle = '#FFB703';
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(hx - 24 + i * 13, hy + 16, 7, 5);
      }
    }
    // An empty dock is an invitation to hire. Only a purchased helper is
    // ever painted as a character, by the moving helper layer.
    const label = helperOwned ? helperName : 'NOT HIRED';
    const labelWidth = helperOwned ? 80 : 96;
    if (!helperOwned) {
      ctx.fillStyle = '#432c40';
      ctx.fillRect(hx - 10, hy - 5, 20, 16);
      ctx.beginPath();
      ctx.arc(hx, hy - 6, 7, Math.PI, 2 * Math.PI);
      ctx.strokeStyle = '#432c40';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = '#ffdc78';
      ctx.fillRect(hx - 2, hy, 4, 7);
    }
    drawInkedRoundedRect(ctx, hx - labelWidth / 2, hy + 17, labelWidth, 21, 7, {
      fill: helperOwned ? '#125453' : '#31233c', stroke: helperOwned ? '#75fada' : '#feca57', lineWidth: 2,
    });
    ctx.fillStyle = '#fff8d8';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, hx, hy + 28);
  }

  } finally {
    ctx.restore();
  }
}

/** Continue the painted walls and floor past the playable rectangle on
 * ultrawide phones and portrait Fit. Actors and hit testing keep one scale. */
// Horizontal edge between the wall and playable floor in each source painting,
// measured in rows of the original 941-row canvas.
const sillHeight: Record<GameState['venueId'], number> = {
  hustle_hash: 310, lagoon_luau: 310, moonbase_malt: 306, rusty_spur: 338, frostbite: 344, hollywood: 314,
};
/** Convert rows of the original painting to the size it is exported at. */
const plateRows = (plate: HTMLImageElement, rows: number) => Math.round(rows * plate.height / 941);

// Order rails above and below a portrait room, in each restaurant's own colors.
const railTints: Record<GameState['venueId'], string> = {
  hustle_hash: '#175166', lagoon_luau: '#135850', moonbase_malt: '#433263',
  rusty_spur: '#6a3520', frostbite: '#235a7d', hollywood: '#5b1f43',
};

/** The room darkens toward its walls. The mirrored sides continue the same light. */
function wallFalloff(ctx: CanvasRenderingContext2D) {
  const falloff = ctx.createRadialGradient(632, 435, 263, 632, 410, 743);
  falloff.addColorStop(0, '#34122a00');
  falloff.addColorStop(1, '#21082c79');
  return falloff;
}

/** Bought floors that are painted over the room's own floor. */
export function hasPatternFloor(state: GameState): boolean {
  return state.decor.floor === 'floor_cherry_check' || state.decor.floor === 'floor_starlight';
}

export function extendRoom(ctx: CanvasRenderingContext2D, venue: GameState['venueId'],
  x: number, y: number, w: number, h: number, width: number, height: number, boughtFloor?: ResolvedVenuePalette) {
  const plate = artwork(roomPainting[venue]);
  if (!plate || !ctx.drawImage) return;
  const sill = plateRows(plate, sillHeight[venue]);
  const floorY = y + h * 207 / WORLD_HEIGHT;
  // Mirror only the decorative edges of the background, never the playfield.
  for (const left of [true, false]) {
    const extent = left ? x : width - (x + w);
    if (extent <= 0) continue;
    const slice = Math.min(plate.width / 5, (extent + 1) * plate.width / w);
    const u = left ? 0 : plate.width - slice;
    ctx.save();
    try {
      ctx.translate(left ? x + 1 : width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(plate, u, 0, slice, sill, 0, y, extent + 1, floorY - y + 1);
      ctx.drawImage(plate, u, sill, slice, plate.height - sill, 0, floorY, extent + 1, y + h - floorY + 1);
    } finally { ctx.restore(); }
    ctx.save();
    try {
      ctx.translate(x, y);
      ctx.scale(w / WORLD_WIDTH, h / WORLD_HEIGHT);
      const side = extent * WORLD_WIDTH / w;
      const from = left ? -side : WORLD_WIDTH;
      if (boughtFloor) {
        ctx.save();
        try {
          ctx.beginPath();
          ctx.rect(from, 208, side, 512);
          ctx.clip();
          ctx.globalAlpha = .76;
          drawFloorTiles(ctx, boughtFloor, from, from + side);
        } finally { ctx.restore(); }
      }
      ctx.fillStyle = wallFalloff(ctx);
      ctx.fillRect(from, 0, side, WORLD_HEIGHT);
    } finally { ctx.restore(); }
  }
  if (height > width && (y > 0 || y + h < height)) {
    // A portrait overview has room for an order rail on either side. Do
    // not stretch another copy of the kitchen into these margins.
    ctx.save();
    try {
      for (const [edge, outer] of [[y, 0], [y + h, height]]) {
        if (Math.abs(edge - outer) < .5) continue;
        const rail = ctx.createLinearGradient(0, edge, 0, outer);
        rail.addColorStop(0, '#0f1e34');
        rail.addColorStop(1, railTints[venue]);
        ctx.fillStyle = rail;
        ctx.fillRect(0, outer, width, edge - outer);
        const step = width / 22;
        ctx.fillStyle = '#fff1cc17';
        for (let i = 0; i < 22; i++) {
          ctx.fillRect(i * step, outer + (i % 2) * (outer ? -step : step), step, outer ? -step : step);
        }
        ctx.fillStyle = '#f2b956';
        ctx.fillRect(0, edge, width, outer ? 3 : -3);
      }
    } finally { ctx.restore(); }
    return;
  }
  if (y > 0) ctx.drawImage(plate, 0, 0, plate.width, plateRows(plate, 115), 0, 0, width, y + 1);
  if (y + h < height) {
    ctx.drawImage(plate, 0, plate.height - plateRows(plate, 198), plate.width, plateRows(plate, 198), 0, y + h - 1, width, height - y - h + 1);
  }
}

// One full-resolution plate per live game. Never keep an atlas of all the floor
// variants. Decoding completes asynchronously, so don't cache the loading frame.
let rooms = new WeakMap<CanvasRenderingContext2D, {key: string; surface: HTMLCanvasElement}>();
// Keep the initial pixel grid across rebuilds. The pause overlay can change
// the portrait viewport, and the camera may have moved since the first draw.
const roomDensities = new WeakMap<CanvasRenderingContext2D, number>();
onLayerReset(() => { rooms = new WeakMap(); });

function drawRoom(
  ctx: CanvasRenderingContext2D, state: GameState, palette: ResolvedVenuePalette, timeMs: number,
) {
  const venue = state.venueId;
  const plate = artwork(roomPainting[venue]);
  if (!plate || typeof document === 'undefined' || !ctx.drawImage) {
    drawFloorTiles(ctx, palette);
    drawBackWallAndAmbientArt(ctx, venue, palette, timeMs);
    return;
  }
  const key = [venue, ...Object.values(state.decor), ...Object.values(state.upgrades)].join('/');
  let room = rooms.get(ctx);
  if (room?.key !== key) {
    const surface = room?.surface ?? createLayerCanvas();
    // Match the initial backing scale, so a phone copies the room pixel for
    // pixel. Retain at least world resolution if the phone is rotated.
    const density = roomDensities.get(ctx) ?? Math.min(2, Math.max(1, ctx.getTransform?.().a ?? 1));
    roomDensities.set(ctx, density);
    surface.width = Math.round(WORLD_WIDTH * density);
    surface.height = Math.round(WORLD_HEIGHT * density);
    const base = surface.getContext('2d', {alpha: false});
    if (!base) {
      ctx.drawImage(plate, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
      return;
    }
    base.scale(surface.width / WORLD_WIDTH, surface.height / WORLD_HEIGHT);
    // Align painted sills and floor with the fixed 202px edge of the pass.
    const sill = plateRows(plate, sillHeight[venue]);
    base.drawImage(plate, 0, 0, plate.width, sill, 0, 0, WORLD_WIDTH, 207);
    base.drawImage(plate, 0, sill, plate.width, plate.height - sill, 0, 207, WORLD_WIDTH, 513);
    if (hasPatternFloor(state)) {
      base.save();
      try {
        base.beginPath();
        base.rect(0, 208, WORLD_WIDTH, 512);
        base.clip();
        base.globalAlpha = .76;
        drawFloorTiles(base, palette);
      } finally { base.restore(); }
    }
    // Dappled light, hand-set flecks in the terrazzo and contact shadows.
    if (venue === 'hustle_hash') {
      for (let i = 1; i < 3400; i++) {
        const x = (i * 97.73 + 120 * Math.sin(i * .339)) % WORLD_WIDTH;
        const y = 211 + (i * 47.61 + 203 + Math.sin(i) * 200) % 508;
        base.fillStyle = i % 2 ? '#fffad437' : '#6121340e';
        base.fillRect(x, y, i % 3 + 1, i % 2 + 1);
      }
    }
    base.fillStyle = wallFalloff(base);
    base.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    for (const x of [181, 633, 1102]) {
      const lamp = base.createRadialGradient(x, 152, 0, x, 152, 177);
      lamp.addColorStop(0, '#ffdd8866');
      lamp.addColorStop(1, '#ffad4400');
      base.fillStyle = lamp;
      base.fillRect(x - 177, 0, 354, 330);
    }
    drawShadowEllipse(base, 683, 207, 397, 18, .29);
    drawShadowEllipse(base, 682, 203, 387, 10, .35);
    // Seating is painted by the booth layer. A second baked-in bench
    // would show behind small seats and stay put during a table shake.
    room = {key, surface};
    rooms.set(ctx, room);
  }
  // Keep the cached room on the backing pixel grid. A phone's letterbox
  // often starts between pixels, which would otherwise resample the entire
  // room each frame. Rescale normally after rotation or a window resize.
  const transform = ctx.getTransform?.();
  if (transform && room.surface.width === Math.round(WORLD_WIDTH * transform.a) &&
      room.surface.height === Math.round(WORLD_HEIGHT * transform.d)) {
    ctx.save();
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(room.surface, Math.round(transform.e), Math.round(transform.f));
    } finally {
      ctx.restore();
    }
  } else {
    ctx.drawImage(room.surface, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  }
  const sec = timeMs / 1000;
  if (venue === 'hustle_hash') {
    streetScene(ctx, 81, 150, 339, sec);
  } else if (venue === 'frostbite') {
    ctx.fillStyle = '#ffffffcd';
    for (let i = 0; i < 46; i++) {
      const x = 90 + (i * 87 % 312) + (i % 2) * 787 + 5 * Math.sin(sec + i);
      const y = 80 + ((i * 47 + sec * (9 + i % 8)) % 65);
      ctx.beginPath();
      ctx.arc(x, y, 0.7 + (i % 3) * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (venue === 'rusty_spur') {
    for (const x of [128, 388, 893, 1150]) glint(ctx, x, 48, 4 + 2 * Math.sin(sec * 2.5 + x));
  } else {
    for (let i = 0; i < 16; i++) {
      const x = 121 + ((i * 77) % 241) + (i % 2) * 783;
      const y = venue === 'lagoon_luau' ? 138 + (i * 7) % 22 : 87 + (i * 29) % 56;
      glint(ctx,x,y,5 * Math.sin(sec * 3 + i * 1.8));
    }
  }
  glint(ctx, 921, 60, 7 * Math.sin(sec * 4));
}

// The whole room rearranged for an upright phone. The painting supplies the
// wall and floor; the furniture is placed by portraitRoom.
let uprightRooms = new WeakMap<CanvasRenderingContext2D, {key: string; surface: HTMLCanvasElement}>();
onLayerReset(() => { uprightRooms = new WeakMap(); });

function drawUprightRoom(
  ctx: CanvasRenderingContext2D, state: GameState, palette: ResolvedVenuePalette, stage: RoomStage, timeMs: number,
) {
  const { left, right, top, bottom, carpet } = stage;
  const width = right - left, height = bottom - top;
  const plate = artwork(roomPainting[state.venueId]);
  if (!plate || typeof document === 'undefined' || !ctx.drawImage) {
    drawFloorTiles(ctx, palette, left, right, bottom);
    drawBackWallAndAmbientArt(ctx, state.venueId, palette, timeMs);
    return;
  }
  const density = Math.min(2, Math.max(1, ctx.getTransform?.().a ?? 1));
  const size = [Math.ceil(width * density), Math.ceil(height * density)];
  const key = [state.venueId, ...size, ...Object.values(state.decor)].join('/');
  let room = uprightRooms.get(ctx);
  if (room?.key !== key) {
    const surface = room?.surface ?? createLayerCanvas();
    [surface.width, surface.height] = size;
    const base = surface.getContext('2d', { alpha: false });
    if (!base) return;
    base.setTransform(size[0] / width, 0, 0, size[1] / height, -left * size[0] / width, -top * size[1] / height);
    const sill = plateRows(plate, sillHeight[state.venueId]);
    const pixel = plate.width / WORLD_WIDTH;
    // The painted wall is squeezed with the counter, so its hatch stays over the pass.
    const stops = [0, 295, 340, 430, 850, 920, 1071, WORLD_WIDTH];
    for (let i = 1; i < stops.length; i++) {
      const from = i === 1 ? Math.min(left, counterX(0)) : counterX(stops[i - 1]);
      const to = i === stops.length - 1 ? Math.max(right, counterX(WORLD_WIDTH)) : counterX(stops[i]);
      if (to <= left || from >= right) continue;
      base.drawImage(plate, stops[i - 1] * pixel, 0, (stops[i] - stops[i - 1]) * pixel, sill,
        from, 0, to - from + .6, 207);
    }
    const slice = Math.min(plate.width, width * pixel * 1.2);
    base.drawImage(plate, (plate.width - slice) / 2, sill, slice, plate.height - sill, left, 207, width, bottom - 207);
    if (hasPatternFloor(state)) {
      base.save();
      try {
        base.beginPath();
        base.rect(left, 208, width, bottom - 208);
        base.clip();
        base.globalAlpha = .76;
        drawFloorTiles(base, palette, left, right, bottom);
      } finally { base.restore(); }
    }
    const middle = (left + right) / 2;
    const falloff = base.createRadialGradient(middle, 470, 200, middle, 470, height * .8);
    falloff.addColorStop(0, '#34122a00');
    falloff.addColorStop(1, '#21082c79');
    base.fillStyle = falloff;
    base.fillRect(left, top, width, height);
    const lamp = base.createRadialGradient(middle, 152, 0, middle, 152, 177);
    lamp.addColorStop(0, '#ffdd8866');
    lamp.addColorStop(1, '#ffad4400');
    base.fillStyle = lamp;
    base.fillRect(middle - 177, top, 354, 330 - top);
    drawShadowEllipse(base, middle, 207, width * .54, 18, .29);
    // A mat under the row of stations, edged like the counter above.
    const mat = carpet.bottom + 4;
    const shade = base.createLinearGradient(0, mat, 0, bottom);
    shade.addColorStop(0, '#1c0a22a8');
    shade.addColorStop(1, '#1c0a2266');
    base.fillStyle = shade;
    base.fillRect(left, mat, width, bottom - mat);
    base.fillStyle = palette.counter.trimStripe;
    base.fillRect(left, mat, width, 3);
    room = { key, surface };
    uprightRooms.set(ctx, room);
  }
  ctx.drawImage(room.surface, left, top, width, height);
}

export function drawDinerBackLayer(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  palette: ResolvedVenuePalette,
  timeMs: number,
  bellPulseTimer: number,
  showSign = true,
  stage?: RoomStage,
): void {
  const at: AlongCounter = stage ? counterLine(state, stage.right) : x => x;
  if (stage) drawUprightRoom(ctx, state, palette, stage, timeMs);
  else drawRoom(ctx, state, palette, timeMs);
  drawEntranceRunnerAndDoor(ctx, state, palette, stage);

  if (showSign) drawVenueMarqueeSign(ctx, palette, timeMs, stage);
  drawKitchenInteriorAndGrills(ctx, state, palette, timeMs, at);
  drawPassCounterAndBackStations(ctx, state, palette, timeMs, bellPulseTimer, at, stage?.dock);
}

// ============================================================================
// 2. Floor Spills (Layer 1 — strictly below Y-sorted characters & booths)
// ============================================================================

export function drawCleanupProgress(ctx: CanvasRenderingContext2D, state: GameState, timeMs: number) {
  const dizzy = state.waitress;
  const bot = state.stations.helper;
  for (const spill of state.hazards.spills) {
    const left = spill.id === dizzy.moppingSpillId ? dizzy.taskTimer / WAITRESS_MOP_DURATION_SEC
      : bot?.state === 'working' && bot.targetHazardId === spill.id ? bot.workTimer / bot.workDuration : null;
    if (left === null) continue;
    const { x, y } = spill.pos;
    for (let i = 0; i < 8; i++) {
      const age = posMod1(timeMs * .0014 + i * .26);
      traceEllipsePath(ctx, x + (i % 2 ? 1 : -1) * (13 + age * 17), y + 14 - age * 26, 4 - age, 4 - age);
      ctx.fillStyle = '#9cfaffd9';
      ctx.fill();
      ctx.strokeStyle = '#fffef8';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    drawInkedRoundedRect(ctx, x - 31, y + 21, 62, 11, 5.5, { fill: '#351528', stroke: '#fff3c4', lineWidth: 2 });
    traceRoundedRectPath(ctx, x - 28, y + 23, Math.max(2, 56 * (1 - left)), 7, 3);
    ctx.fillStyle = '#39efd3';
    ctx.fill();
  }
}

// Two crumpled napkins in the diner's red-striped paper.
function drawNapkin(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, angle: number) {
  ctx.save();
  try {
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(size, size);
    ctx.beginPath();
    ctx.moveTo(-17, -6);
    ctx.lineTo(-9, -10);
    ctx.lineTo(-6, -16);
    ctx.lineTo(5, -13);
    ctx.lineTo(13, -14);
    ctx.lineTo(16, -4);
    ctx.lineTo(13, 5);
    ctx.lineTo(15, 10);
    ctx.lineTo(3, 12);
    ctx.lineTo(-4, 9);
    ctx.lineTo(-13, 10);
    ctx.closePath();
    ctx.fillStyle = '#fffbed';
    ctx.fill();
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 2.7;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-15, -6);
    ctx.lineTo(-6, 1);
    ctx.lineTo(0, -8);
    ctx.lineTo(0, 0);
    ctx.lineTo(14, -6);
    ctx.lineTo(6, 4);
    ctx.lineTo(13, 9);
    ctx.lineTo(4, 10);
    ctx.lineTo(-4, 7);
    ctx.lineTo(-12, 8);
    ctx.closePath();
    ctx.fillStyle = '#bbaec1';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-14, -2);
    ctx.lineTo(-6, 5);
    ctx.lineTo(0, 2);
    ctx.lineTo(5, 7);
    ctx.lineTo(12, 5);
    ctx.strokeStyle = '#d73342';
    ctx.lineWidth = 3;
    ctx.stroke();
  } finally {
    ctx.restore();
  }
}

function drawDroppedItem(ctx: CanvasRenderingContext2D, spill: SpillHazard, tables: readonly TableState[]) {
  const { x, y } = spill.pos;
  const t = clamp(spill.ageSec / SPILL_FLIGHT_SEC, 0, 1);
  const dir = t < 1 && (tables.find(table => table.id === spill.nearTableId)?.pos.x ?? x) > x ? -1 : 1;
  const bounce = Math.sin(Math.PI * clamp((spill.ageSec - SPILL_FLIGHT_SEC) / .18, 0, 1));
  const air = Math.sin(Math.PI * t);
  const dx = x - dir * (1 - t) * 57;
  drawShadowEllipse(ctx, dx, y + 9, 24 - 8 * air, 8 - 3 * air, .33 - .19 * air);
  ctx.save();
  try {
    ctx.translate(dx, y - air * 28 - (1 - t) * 30 - bounce * 6);
    ctx.rotate((t - 1) * dir * 4.4);
    ctx.scale(1 + bounce * .1, 1 - bounce * .1);
    if (spill.kind === 'food' && spill.dishId) {
      if (t === 1) {
        for (const [cx, cy, r] of [[-24, 3, 2.2], [20, 9, 3], [23, 2, 1.5], [-15, 13, 2.6], [4, 15, 1.3]]) {
          ctx.beginPath();
          ctx.moveTo(cx - r * 1.4, cy + r * .7);
          ctx.lineTo(cx, cy - r);
          ctx.lineTo(cx + r, cy);
          ctx.lineTo(cx + r * .8, cy + r);
          ctx.closePath();
          ctx.fillStyle = '#ffb43d';
          ctx.fill();
          ctx.lineWidth = 1.3;
          ctx.strokeStyle = '#681f27';
          ctx.stroke();
        }
      }
      ctx.rotate(-.48);
      drawDishIllustration(ctx, spill.dishId, 0, 2, 1.15, { steam: false });
    } else {
      drawNapkin(ctx, 16 * t, 5 * t, .59, -.55);
      drawNapkin(ctx, -7 * t, 0, 1, .26);
    }
  } finally {
    ctx.restore();
  }
}

function drawDrinkSpill(
  ctx: CanvasRenderingContext2D, spill: SpillHazard, tables: readonly TableState[],
  palette: ResolvedVenuePalette, sx: number, sy: number, r: number, timeSec: number,
) {
  // A short stream leaves the side of the booth that caused the spill.
  if (spill.ageSec < .62) {
    const origin = tables.find(t => t.id === spill.nearTableId)?.pos;
    if (origin) {
      const dx = Math.sign(sx - origin.x) * 54;
      for (let i = 0; i < 5; i++) {
        const t = (spill.ageSec - .052 * i) / SPILL_FLIGHT_SEC;
        if (t <= 0 || t >= 1) continue;
        const x = sx - dx * (1 - t);
        const y = sy - 22 * (1 - t) - 24 * Math.sin(Math.PI * t) + (i % 2) * 7;
        traceEllipsePath(ctx, x, y, 4.8 - .5 * i, 5.3 - .5 * i);
        ctx.fillStyle = palette.spill.fill;
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = INK_PRIMARY;
        ctx.stroke();
        traceEllipsePath(ctx, x - 1, y - 1.5, 1.6, 1.2);
        ctx.fillStyle = '#fff9c1';
        ctx.fill();
      }
    }
    const spread = Math.min(1, .15 + spill.ageSec * 2);
    ctx.translate(sx, sy);
    ctx.scale(spread, spread);
    ctx.translate(-sx, -sy);
  }
  if (!sprite(ctx, 'service', palette.venueId === 'moonbase_malt' ? 14 :
      palette.venueId === 'lagoon_luau' ? 13 : 12, sx, sy, r * 2.55)) {
    // Organic 3-lobe glossy puddle
    ctx.beginPath();
    ctx.moveTo(sx - r * 0.9, sy);
    ctx.bezierCurveTo(sx - r, sy - r * 0.72, sx - r * 0.1, sy - r * 0.85, sx + r * 0.25, sy - r * 0.55);
    ctx.bezierCurveTo(sx + r * 0.95, sy - r * 0.65, sx + r * 1.08, sy + r * 0.28, sx + r * 0.55, sy + r * 0.62);
    ctx.bezierCurveTo(sx + r * 0.1, sy + r * 0.88, sx - r * 0.82, sy + r * 0.68, sx - r * 0.9, sy);
    ctx.closePath();
    ctx.fillStyle = palette.spill.fill;
    ctx.fill();
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Glossy top-left crescent highlight
    traceEllipsePath(ctx, sx - r * 0.28, sy - r * 0.18, r * 0.34, r * 0.16, -0.3);
    ctx.fillStyle = palette.spill.highlight;
    ctx.fill();
  }
  // Animated bobbing micro-bubbles
  for (let i = 0; i < 3; i++) {
    const bx = sx + (i - 1) * r * 0.35;
    const by = sy + Math.sin(timeSec * 4 + i * 2) * 2.5;
    const br = 2.2 + ((((i + Math.floor(timeSec * 3)) % 2) + 2) % 2);
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fillStyle = palette.spill.bubble;
    ctx.fill();
  }

}

export function drawFloorSpills(
  ctx: CanvasRenderingContext2D,
  spills: readonly SpillHazard[],
  palette: ResolvedVenuePalette,
  timeMs: number,
  tables: readonly TableState[] = [],
): void {
  const timeSec = timeMs / 1000;
  for (const spill of spills) {
    const sx = safeNum(spill.pos.x);
    const sy = safeNum(spill.pos.y);
    const r = Math.max(18, safeNum(spill.radius, 28));
    const stinking = spill.isStinking || spill.ageSec >= SPILL_STINK_DELAY_SEC;

    ctx.save();
    try {
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      if (stinking) {
        const pulse = clampAlpha(0.14 + 0.08 * Math.sin(timeSec * 5));
        ctx.save();
        try {
          ctx.globalAlpha = pulse;
          traceEllipsePath(ctx, sx, sy, r * 1.45, r * 1.05);
          ctx.fillStyle = '#8AC926';
          ctx.fill();
        } finally {
          ctx.restore();
        }
      }

      if (spill.kind === 'trash' || spill.kind === 'food') {
        drawDroppedItem(ctx, spill, tables);
      } else {
        drawDrinkSpill(ctx, spill, tables, palette, sx, sy, r, timeSec);
      }

      // Sinuous rising olive-green stink fumes once >= 6.0s
      if (stinking) {
        ctx.strokeStyle = '#8AC926';
        ctx.lineWidth = 2.6;
        for (let i = 0; i < 3; i++) {
          const phase = posMod1(timeSec * 0.9 + i * 0.33);
          const fx = sx + (i - 1) * 14;
          const fy = sy - 6 - phase * 26;
          ctx.save();
          try {
            ctx.globalAlpha = clampAlpha(Math.sin(phase * Math.PI) * 0.92);
            ctx.beginPath();
            ctx.moveTo(fx, fy + 10);
            ctx.quadraticCurveTo(fx + Math.sin(timeSec * 5 + i) * 6, fy + 4, fx, fy - 5);
            ctx.stroke();
          } finally {
            ctx.restore();
          }
        }
      }
    } finally {
      ctx.restore();
    }
  }
}

// ============================================================================
// 3. Y-Sorted Stations & Helper Bots (Jukebox, Podium, Dish Bin, Helper)
// ============================================================================

export function drawJukeboxStation(
  ctx: CanvasRenderingContext2D,
  jukebox: JukeboxStationState,
  palette: ResolvedVenuePalette,
  timeMs: number,
): void {
  const jx = safeNum(jukebox.pos.x, 185);
  const jy = safeNum(jukebox.pos.y, 195);
  const tier = clamp(Math.floor(jukebox.tier), 0, 3);
  const timeSec = timeMs / 1000;

  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    drawShadowEllipse(ctx, jx, jy + 26, 28, 9, 0.25);

    if (!jukebox.unlocked) {
      ctx.globalAlpha = 0.52;
    }

    // Playing glow halo + leftward musical notes toward waiting queue!
    if (jukebox.playingTimer > 0) {
      ctx.save();
      try {
        ctx.globalAlpha = clampAlpha(0.32 + 0.15 * Math.sin(timeSec * 10));
        ctx.beginPath();
        ctx.arc(jx, jy, 38, 0, Math.PI * 2);
        ctx.fillStyle = '#FFD166';
        ctx.fill();
      } finally {
        ctx.restore();
      }

      for (let i = 0; i < 3; i++) {
        const p = posMod1(timeSec * 1.1 + i * 0.33);
        const nx = jx - 24 - p * 68; // Strictly leftward toward queue line!
        const ny = jy - 12 - Math.sin(p * Math.PI) * 18 + (i - 1) * 10;
        ctx.save();
        try {
          ctx.globalAlpha = clampAlpha(Math.sin(p * Math.PI));
          ctx.fillStyle = i % 2 === 0 ? '#FFE066' : '#4BCAD0';
          ctx.strokeStyle = INK_PRIMARY;
          ctx.lineWidth = 2.5;
          ctx.font = 'bold 16px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.strokeText(i % 2 === 0 ? '♪' : '♫', nx, ny);
          ctx.fillText(i % 2 === 0 ? '♪' : '♫', nx, ny);
        } finally {
          ctx.restore();
        }
      }
    }

  if (tier === 3) {
    for (const side of [-1, 1]) {
      const x = jx + side * 39;
      drawChromeBevel(ctx, x - 10, jy - 15, 20, 38, 6, { ribs: 1, lineWidth: 2 });
      for (const dy of [-6, 11]) {
        traceEllipsePath(ctx, x, jy + dy, 7, 7);
        ctx.fillStyle = '#2c163e';
        ctx.fill();
        traceEllipsePath(ctx, x, jy + dy, 3 + Math.sin(timeSec * 9), 3);
        ctx.fillStyle = '#ffdc68';
        ctx.fill();
      }
    }
  }
  if (venuePiece(ctx, palette.venueId, 'jukebox', jx, jy - 12, 85 + tier * 5)) {
    if (tier >= 2) {
      ctx.beginPath();
      ctx.arc(jx, jy - 24, 28, Math.PI, 0);
      ctx.strokeStyle = tier === 2 ? '#ff84dc' : '#54ffff';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    glint(ctx,jx-18,jy-35,6*Math.sin(timeSec*3));
    for(let i=0;i<tier;i++) sprite(ctx,'props',13,jx+(i-(tier-1)/2)*14,jy+18,15);
  } else if (tier === 0) {
    // Tier 0: Vintage Cathedral Radio on Diner Pedestal
    drawInkedRoundedRect(ctx, jx - 20, jy + 2, 40, 24, 4, {
      fill: '#7C4A24',
      shadow: '#523016',
      lineWidth: 2.2,
    });
    ctx.beginPath();
    ctx.arc(jx, jy - 8, 22, Math.PI, 0);
    ctx.lineTo(jx + 22, jy + 6);
    ctx.lineTo(jx - 22, jy + 6);
    ctx.closePath();
    ctx.fillStyle = '#A66838';
    ctx.fill();
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    // Cream speaker cloth + glowing amber dial
    drawInkedRoundedRect(ctx, jx - 13, jy - 16, 26, 13, 4, {
      fill: '#F6EAD5',
      lineWidth: 1.6,
    });
    drawInkedRoundedRect(ctx, jx - 10, jy - 1, 20, 6, 2, {
      fill: '#FFB703',
      lineWidth: 1.4,
    });
  } else {
    // Tiers 1..3: Iconic Arched Wurlitzer Jukebox -> Neon -> Super Hi-Fi Stereo
    const archColor =
      tier === 1 ? '#E63946' : tier === 2 ? '#2EC4B6' : '#9B4DCA';
    const tubeColor =
      tier === 1 ? '#FFB703' : tier === 2 ? '#FF6B9D' : '#72F5E8';

    // Wide chrome wing fins at tier 3
    if (tier >= 3) {
      drawChromeBevel(ctx, jx - 32, jy - 10, 64, 24, 6, { ribs: 2, lineWidth: 2 });
    }

    // Outer neon arch silhouette
    ctx.beginPath();
    ctx.arc(jx, jy - 6, 24, Math.PI, 0);
    ctx.lineTo(jx + 24, jy + 26);
    ctx.lineTo(jx - 24, jy + 26);
    ctx.closePath();
    ctx.fillStyle = archColor;
    ctx.fill();
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Glowing bubble-tube inner arch
    ctx.beginPath();
    ctx.arc(jx, jy - 5, 18.5, Math.PI, 0);
    ctx.strokeStyle = tubeColor;
    ctx.lineWidth = 4;
    ctx.stroke();

    // Chrome speaker grille & record window
    drawInkedRoundedRect(ctx, jx - 15, jy - 14, 30, 18, 4, {
      fill: '#1E1B24',
      lineWidth: 1.8,
    });
    if (tier >= 3) {
      // Spinning vinyl + 5-bar graphic EQ lights
      ctx.beginPath();
      ctx.arc(jx - 5, jy - 5, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = '#3B3442';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(jx - 5, jy - 5, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = '#E63946';
      ctx.fill();
      for (let b = 0; b < 4; b++) {
        const bh = 4 + Math.abs(Math.sin(timeSec * 8 + b * 1.4)) * 9;
        ctx.fillStyle = b % 2 === 0 ? '#4ADE80' : '#FFD166';
        ctx.fillRect(jx + 3 + b * 3, jy + 2 - bh, 2, bh);
      }
      // Golden crown crest
      traceStarPath(ctx, jx, jy - 30, 6, 2.6, 5);
      ctx.fillStyle = '#FFD166';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    } else {
      ctx.fillStyle = '#FFB703';
      ctx.fillRect(jx - 11, jy - 9, 22, 8);
    }

    drawChromeBevel(ctx, jx - 16, jy + 8, 32, 14, 3, { ribs: 2, lineWidth: 1.6 });
  }

  // Cooldown radial recharge ring
  if (
    jukebox.unlocked &&
    jukebox.playingTimer <= 0 &&
    jukebox.cooldownTimer > 0 &&
    jukebox.cooldownDuration > 0
  ) {
    const prog = clamp(1 - jukebox.cooldownTimer / jukebox.cooldownDuration, 0, 1);
    drawRadialTimerRing(ctx, jx, jy + 12, 11, prog, {
      fillColor: '#FFB703',
      lineWidth: 3.2,
    });
  }

  } finally {
    ctx.restore();
  }
}

export function drawPodiumStation(
  ctx: CanvasRenderingContext2D,
  podium: PodiumStationState,
  palette: ResolvedVenuePalette,
  _timeMs: number,
): void {
  const px = safeNum(podium.pos.x, 215);
  const py = safeNum(podium.pos.y, 330);

  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    drawShadowEllipse(ctx, px, py + 26, 24, 8, 0.24);

    // Menu upgrades affect stock and refill time. Keep the original wooden stand.
    if (!venuePiece(ctx, palette.venueId, 'podium', px, py - 10, 76)) {
      drawInkedRoundedRect(ctx, px - 18, py - 10, 36, 36, 4, {
        fill: '#A66838',
        highlight: '#C88D55',
        shadow: '#734420',
        lineWidth: 2.3,
      });
      drawInkedRoundedRect(ctx, px - 24, py - 22, 48, 16, 4, {
        fill: '#C88D55',
        highlight: '#FFFFFF',
        lineWidth: 2.2,
      });
    }

    // Only show a timer while Dizzy can't take another menu.
    if (podium.readyMenus === 0 && podium.restockDuration > 0 && podium.disabledTimer <= 0) {
      const progress = clamp(podium.restockTimer / podium.restockDuration, 0, 1);
      drawRadialTimerRing(ctx, px, py + 12, 10, progress, {
        fillColor: '#1FA2A8',
        lineWidth: 3,
      });
    }
  } finally {
    ctx.restore();
  }
}

export function drawDishBinStation(
  ctx: CanvasRenderingContext2D,
  dishBin: DishBinState,
  _palette: ResolvedVenuePalette,
  timeMs: number,
): void {
  const dx = safeNum(dishBin.pos.x, 1145);
  const dy = safeNum(dishBin.pos.y, 450);
  const tier = clamp(Math.floor(dishBin.tier), 0, 2);

  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

  drawShadowEllipse(ctx, dx, dy + 28, 28, 9, 0.25);

  if (tier === 0 && sprite(ctx,'props',7,dx,dy-5,78)) {
    glint(ctx,dx+11,dy-25,6*Math.sin(timeMs*.004));
  } else if (tier === 0) {
    // Basic Bus Tub on wooden bussing stand
    drawInkedRoundedRect(ctx, dx - 24, dy + 4, 48, 24, 4, {
      fill: '#A66838',
      shadow: '#734420',
      lineWidth: 2.2,
    });
    drawInkedRoundedRect(ctx, dx - 28, dy - 18, 56, 26, 6, {
      fill: '#475569',
      highlight: '#64748B',
      shadow: '#334155',
      lineWidth: 2.4,
    });
  } else if (tier === 1) {
    // Stainless Chute with hinged flap & bumper rail
    drawChromeBevel(ctx, dx - 28, dy - 22, 56, 50, 7, {
      ribs: 2,
      lineWidth: 2.4,
    });
    drawInkedRoundedRect(ctx, dx - 20, dy - 14, 40, 18, 4, {
      fill: '#334155',
      lineWidth: 1.8,
    });
  } else {
    // Turbo Conveyor Bin with animated rolling cylinders & green neon ready light
    drawChromeBevel(ctx, dx - 30, dy - 24, 60, 52, 8, {
      ribs: 1,
      lineWidth: 2.4,
    });
    drawInkedRoundedRect(ctx, dx - 24, dy - 14, 48, 20, 4, {
      fill: '#1E293B',
      lineWidth: 1.8,
    });
    const rollShift = posMod1((safeNum(timeMs) * 0.04) / 10) * 10;
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2;
    for (let x = dx - 20 + rollShift; x < dx + 22; x += 10) {
      ctx.beginPath();
      ctx.moveTo(x, dy - 12);
      ctx.lineTo(x, dy + 4);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(dx + 21, dy - 19, 3.8, 0, Math.PI * 2);
    ctx.fillStyle = '#4ADE80';
    ctx.fill();
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  if (tier > 0) {
    // Keep the blue tub and porcelain silhouette recognizable after
    // upgrading to the chute or the conveyor.
    sprite(ctx, 'props', 7, dx, dy - 33, 54);
    drawChromeBevel(ctx, dx - 32, dy + 6, 64, 16, 5, { ribs: 0, lineWidth: 1.9 });
    drawInkedRoundedRect(ctx, dx - 25, dy + 8, 50, 12, 4, {
      fill: tier === 1 ? '#086b94' : '#008276', lineWidth: 1.4,
    });
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff4c3';
    ctx.fillText('DISHES', dx, dy + 14.5);
    glint(ctx, dx - 24, dy + 8, Math.cos(timeMs * .004) * 5);
  }

  // Stacked dirty plates peeking out of bin
  const plates = clamp(dishBin.stackedCount, 0, 6);
  for (let i = 0; i < plates; i++) {
    const py = dy - 14 - i * 3.2;
    const tilt = i % 2 === 0 ? -2 : 2;
    traceEllipsePath(ctx, dx + tilt, py, 14, 5);
    ctx.fillStyle = i % 2 === 0 ? '#E5E0D5' : '#D4CEC0';
    ctx.fill();
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 1.7;
    ctx.stroke();
  }

  } finally {
    ctx.restore();
  }
}

export function drawHelperBot(
  ctx: CanvasRenderingContext2D,
  helper: HelperBotState,
  timeMs: number,
  scrubbing = false,
): void {
  if (!helper.owned) return;
  const hx = safeNum(helper.pos.x);
  const hy = safeNum(helper.pos.y);
  const timeSec = timeMs / 1000;
  const bob =
    helper.state === 'docked'
      ? Math.sin(timeSec * 2.5) * 1.2
      : Math.sin(timeSec * 12) * 2.5;

  ctx.save();
  try {
    ctx.translate(hx, hy + bob);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

  drawShadowEllipse(ctx, 0, 14 - bob, 18, 6.5, 0.25);

  const working = helper.state === 'working';
  const bot = helper.kind === 'moppo' ? 4 : helper.kind === 'swabbo' ? 5 : 6;
  const scrub = Math.sin(timeSec * (working ? 18 : 3));
  ctx.rotate(scrub * (working ? .16 : .038));
  if (sprite(ctx, 'service', bot, working ? scrub * 5 : 0, -10, 55)) {
    if (working && bot === 6 && !scrubbing) {
      ctx.beginPath();
      ctx.arc(0, -4, 36 + scrub * 3, Math.PI * 1.05, Math.PI * 1.95);
      ctx.strokeStyle = '#72F5E8';
      ctx.lineWidth = 4;
      ctx.stroke();
    } else if (working) {
      for (let i = 0; i < 7; i++) {
        const age = posMod1(timeSec * 1.8 + i / 7);
        traceEllipsePath(ctx, Math.sin(i * 2) * (18 + age * 20), 16 - age * 21, 4, 4);
        ctx.fillStyle = '#a3ecffbf';
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    return;
  }
  if (helper.kind === 'moppo') {
    // Moppo: Cute wheeled chrome-and-teal retro dome bot with swinging yarn mop
    drawInkedRoundedRect(ctx, -15, -14, 30, 26, 12, {
      fill: '#1FA2A8',
      highlight: '#4BCAD0',
      shadow: '#14757A',
      lineWidth: 2.3,
    });
    // Expressive eyes
    drawInkedRoundedRect(ctx, -11, -9, 22, 10, 4, {
      fill: '#1E1B24',
      lineWidth: 1.6,
    });
    ctx.fillStyle = '#FFE066';
    ctx.beginPath();
    ctx.arc(-4.5, -4, 2.3, 0, Math.PI * 2);
    ctx.arc(4.5, -4, 2.3, 0, Math.PI * 2);
    ctx.fill();
    // Red beacon antenna
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(0, -22);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -23.5, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = '#E63946';
    ctx.fill();
    ctx.stroke();

    // Swinging yarn mop & bubbles when working
    const sweep = helper.state === 'working' ? Math.sin(timeSec * 18) * 10 : 0;
    traceEllipsePath(ctx, sweep, 13, 14, 5.5);
    ctx.fillStyle = '#FFF8EB';
    ctx.fill();
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  } else if (helper.kind === 'swabbo') {
    // Swabbo: Aqua-and-brass nautical scrub-bot with sailor cap & sponge
    drawInkedRoundedRect(ctx, -15, -14, 30, 26, 11, {
      fill: '#206A82',
      highlight: '#56CFE1',
      shadow: '#134052',
      lineWidth: 2.3,
    });
    // Brass porthole eyes
    for (const ex of [-6, 6]) {
      ctx.beginPath();
      ctx.arc(ex, -4, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#D49B38';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ex, -4, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFDF7';
      ctx.fill();
    }
    // White sailor cap
    drawInkedRoundedRect(ctx, -10, -22, 20, 8, 3, {
      fill: '#FFFFFF',
      lineWidth: 1.8,
    });
    // Rotating yellow sea-sponge when working
    const spin = helper.state === 'working' ? Math.sin(timeSec * 16) * 8 : 0;
    drawInkedRoundedRect(ctx, -11 + spin, 8, 22, 9, 3, {
      fill: '#FFD166',
      lineWidth: 1.8,
    });
  } else {
    // Divert-O: Hovering Googie saucer-bot with glowing cyan plasma deflector shield
    traceEllipsePath(ctx, 0, 8, 17, 5.5);
    ctx.fillStyle = '#72F5E8';
    ctx.fill();
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    drawInkedRoundedRect(ctx, -16, -12, 32, 18, 9, {
      fill: '#B9BDD6',
      highlight: '#FFFFFF',
      shadow: '#717499',
      lineWidth: 2.2,
    });
    ctx.beginPath();
    ctx.arc(0, -10, 10, Math.PI, 0);
    ctx.closePath();
    ctx.fillStyle = '#2EC4B6';
    ctx.fill();
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 2;
    ctx.stroke();

    if (helper.state === 'working') {
      // Expanding energy deflector shield cone!
      ctx.beginPath();
      ctx.arc(0, -4, 26 + Math.sin(timeSec * 14) * 3, Math.PI * 1.1, Math.PI * 1.9);
      ctx.strokeStyle = '#72F5E8';
      ctx.lineWidth = 3.5;
      ctx.stroke();
    }
  }

  } finally {
    ctx.restore();
  }
}

// ============================================================================
// 4. Booth Composite (2/4/6-Top Cushions, Upgrades, Seated Party, Tabletop, Wrecked, Shield)
// ============================================================================

export function drawBoothComposite(
  ctx: CanvasRenderingContext2D,
  table: TableState,
  seatedParty: CustomerParty | null,
  palette: ResolvedVenuePalette,
  upgradeTier: number,
  interpolatedSeatColors: readonly SeatVisualToken[] | undefined,
  showColorBadges: boolean,
  powerOutage: boolean,
  shakeOffset: Vec2,
  timeMs: number,
): void {
  const tx = safeNum(table.pos.x) + safeNum(shakeOffset.x);
  const ty = safeNum(table.pos.y) + safeNum(shakeOffset.y);
  const w = safeNum(table.size.width, 108);
  const h = safeNum(table.size.height, 84);
  const tier = clamp(Math.floor(upgradeTier), 0, 3);
  const timeSec = timeMs / 1000;

  const tableW = table.capacity === 6 ? 64 : table.capacity === 4 ? 58 : 50;
  const tableH = table.capacity === 6 ? 76 : table.capacity === 4 ? 68 : 56;
  const seatCount = table.seatOffsets.length;

  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // 1. Grounded booth shadow ellipse
    const baseline = table.capacity === 2 ? 24 : table.capacity === 4 ? 42 : 52;
    drawShadowEllipse(ctx, tx + 3, ty + baseline, w * .61, h * .24, .23);

    // Color-match streak warm golden glow under cushions when colorStreak >= 2
    if (table.colorStreak >= 2) {
      ctx.save();
      try {
        ctx.globalAlpha = clampAlpha(0.28 + 0.1 * Math.sin(timeSec * 6));
        traceRoundedRectPath(ctx, tx - w / 2 - 4, ty - h / 2 - 4, w + 8, h + 8, 14);
        ctx.fillStyle = '#FFD166';
        ctx.fill();
      } finally {
        ctx.restore();
      }
    }

    // The guest and the empty place share a single upholstered seat.
    ctx.save();
    try {
      ctx.translate(tx, ty);
      const count = seatedParty && isPartySeatedAtBooth(seatedParty) ? seatedParty.size : 0;
      drawBenches(ctx, table, palette.venueId, tier, interpolatedSeatColors, count, showColorBadges, powerOutage);
    } finally { ctx.restore(); }

  const mealHands: NonNullable<PartyRenderOptions['mealHands']> = [];
  // 3. Seated Party Members (strictly between cushions and tabletop, locked to booth shake!)
  if (seatedParty && (isPartySeatedAtBooth(seatedParty) || seatedParty.walk?.boarding)) {
    ctx.save();
    try {
      ctx.translate(safeNum(shakeOffset.x), safeNum(shakeOffset.y));
      drawSeatedPartyMembers(ctx, seatedParty, table, timeSec, {
        mealHands,
        showColorBadges,
        monochrome: powerOutage,
        seatBack: (side, shoulder) => {
          ctx.save();
          try {
            ctx.translate(safeNum(table.pos.x), safeNum(table.pos.y));
            drawSeatBack(ctx, table, palette.venueId, tier, interpolatedSeatColors, side, shoulder);
          } finally { ctx.restore(); }
        },
      });
    } finally {
      ctx.restore();
    }
  }

  // 4. Central Tabletop Laminate, Skirt, Placard & Tabletop Items
  const isWrecked = table.wreckedTimer > 0;
  ctx.save();
  try {
    if (isWrecked) {
      ctx.translate(tx, ty);
      ctx.rotate(0.08);
      ctx.translate(-tx, -ty);
    }

  ctx.save();
  try {
    ctx.translate(tx, ty);
    drawDiningSurface(ctx, palette, tier, tableW, tableH);
  } finally { ctx.restore(); }

  // Keep place settings and meals aligned with the actual seat order, even
  // for a smaller party in a larger booth. Leave the number plaque clear.
  const settingX = (i: number) => placeAt(table, i, seatedParty).x;
  const settingY = (i: number) => ty + placeAt(table, i, seatedParty).y;
  if (!seatedParty && !isWrecked && table.dirtyDishCount === 0) {
    venuePiece(ctx, palette.venueId, 'centerpiece', tx, ty - tableH / 2 + (palette.venueId === 'hustle_hash' ? 3 : 1),
      (table.capacity === 2 ? 20 : 17) + (palette.venueId === 'hustle_hash' ? 0 : 5));
    for (let i = 0; i < seatCount; i++) {
      placeSetting(ctx, tx + settingX(i), settingY(i), palette.venueId);
    }
  }
  if (seatedParty && !isWrecked && (seatedParty.state === 'READING_MENU' ||
      seatedParty.state === 'READY_TO_ORDER' || seatedParty.state === 'WAITING_FOR_FOOD' ||
      seatedParty.walk?.boarding)) {
    const remaining = seatedParty.walk?.boarding ? seatedParty.stateDuration - seatedParty.stateTimer : 0;
    const laid = clamp(1 - remaining / .36, 0, 1);
    // Rolled napkins, forks and menus slide in from the service side.
    if (laid > 0) {
      for (let i = 0; i < Math.min(seatedParty.size, seatCount); i++) {
        if (seatedParty.members?.[i]?.meal === 'served') continue;
        const dx = settingX(i);
        const x = tx + dx * laid;
        const y = settingY(i) +
          Math.sign(table.servicePos.y - table.pos.y) * (1 - laid) * 16;
        ctx.save();
        try {
          ctx.globalAlpha *= laid;
          ctx.translate(x, y);
          ctx.rotate(Math.sign(dx) * .14);
          drawInkedRoundedRect(ctx, -5, -8, 10, 16, 2.5, {
            fill: '#41bcb4', shadow: '#217280', highlight: '#bdf5db', lineWidth: 1.15,
          });
          ctx.strokeStyle = '#453043';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(0, 5);
          ctx.lineTo(0, -4);
          ctx.stroke();
          ctx.lineWidth = 1.25;
          ctx.strokeStyle = '#fff6df';
          ctx.stroke();
          for (const dx of [-1.6, 0, 1.6]) {
            ctx.beginPath();
            ctx.moveTo(dx, -7);
            ctx.lineTo(dx, -4);
            ctx.lineTo(0, -3);
            ctx.stroke();
          }
        } finally { ctx.restore(); }
      }
      if (remaining > 0 && seatedParty.archetype !== 'fizz') {
        sprite(ctx, 'service', 9, tx, ty - 7, 22 * laid, 18 * laid);
      }
    }
  }
  // Tabletop State Content (Eating Plates / Check / Dirty Dishes / Wrecked)
  if (isWrecked) {
    // Jagged crack lines + splintered wood + yellow/black caution tape + repair timer
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(tx - 18, ty - 14);
    ctx.lineTo(tx - 4, ty - 2);
    ctx.lineTo(tx + 6, ty - 10);
    ctx.lineTo(tx + 18, ty + 10);
    ctx.moveTo(tx - 4, ty - 2);
    ctx.lineTo(tx - 12, ty + 15);
    ctx.stroke();

    // Diagonal caution tape
    ctx.strokeStyle = '#FFB703';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(tx - tableW * 0.42, ty - tableH * 0.32);
    ctx.lineTo(tx + tableW * 0.42, ty + tableH * 0.32);
    ctx.stroke();
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 2;
    setLineDashSafe(ctx, [5, 5]);
    ctx.stroke();
    setLineDashSafe(ctx, []);

    const repairProg = clamp(
      table.wreckedTimer / BARON_CRUMB_WRECK_DURATION_SEC,
      0,
      1,
    );
    drawRadialTimerRing(ctx, tx, ty, 12, repairProg, {
      fillColor: '#E63946',
      lineWidth: 3.2,
    });
  } else if (seatedParty && (seatedParty.state === 'EATING' ||
    (seatedParty.state === 'WAITING_FOR_FOOD' && seatedParty.members?.some(m => m.meal === 'served')))) {
    // Each Hard order gets its own plate, including partial deliveries.
    const dishId =
      seatedParty.archetype === 'fizz'
        ? 'diner_coffee'
        : seatedParty.orderedDishId ?? 'gs_cheeseburger';
    const mealScale = servingSize(table);
    for (let i = 0; i < Math.min(seatedParty.size, seatCount); i++) {
      const x = tx + settingX(i);
      const y = settingY(i);
      const guest = seatedParty.members?.[i];
      if (guest && guest.meal !== 'served') continue;
      const meal = guest?.dishId ?? dishId;
      const emptyCup = meal === 'diner_coffee' && seatedParty.orderedCoffeeOnTable === false;
      const motion = mealHands[i]?.motion ?? diningPose(table, seatedParty, i);
      if (motion?.style === 'cup' && mealHands[i]) continue;
      const inHand = motion?.style === 'both' && !!mealHands[i];
      const portion = motion?.snack ? 3 : motion?.stage ?? 0;
      drawDishIllustration(ctx, meal, x, y, mealScale, {
        withPlate: true,
        inHand, fries: motion?.food === 'cheeseburger' ? Math.sign(table.seatOffsets[i].x) : 0,
        biteStage: emptyCup ? 3 : portion,
        steam: !emptyCup && portion === 0 && (!inHand || motion.gather < .1),
        timeMs,
      });
    }
    const snackDish =
      table.snackRequestedDishId ?? seatedParty.snackRequestedDishId;
    if (seatedParty.snackServed && snackDish) {
      const first = mealHands[0]?.motion;
      const biteStage = first?.snack ? first.stage : seatedParty.eatProgress > .55 ? 1 : 0;
      drawDishIllustration(
        ctx,
        snackDish,
        tx,
        ty + snackAt(table).y,
        table.capacity === 2 ? .46 : table.capacity === 4 ? .37 : .32,
        { withPlate: true, biteStage, timeMs },
      );
    }
    if (mealHands.length) {
      ctx.save();
      try {
        // Replay only the part of each reach that crosses the tabletop.
        // The rest stays behind the heads of guests in the nearer row.
        ctx.beginPath();
        ctx.rect(tx - tableW / 2 - 1, ty - tableH / 2 - 1, tableW + 2, tableH + 11);
        ctx.clip();
        ctx.translate(safeNum(shakeOffset.x), safeNum(shakeOffset.y));
        ctx.lineCap = 'round';
        for (const hand of mealHands) hand?.paint();
      } finally { ctx.restore(); }
    }
  } else if (seatedParty && seatedParty.state === 'READY_FOR_CHECK') {
    if (!sprite(ctx, 'service', 2, tx, ty, 39)) {
      // Classic green-and-cream diner paper guest check + gleaming coin stack
      drawInkedRoundedRect(ctx, tx - 13, ty - 10, 16, 20, 2, {
        fill: '#E9F7EF',
        lineWidth: 1.8,
      });
      ctx.fillStyle = '#2EB85C';
      ctx.fillRect(tx - 11, ty - 8, 12, 3.5);
      ctx.fillStyle = INK_PRIMARY;
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('$', tx - 5, ty + 3);

      // Coin stack
      for (let c = 0; c < 3; c++) {
        traceEllipsePath(ctx, tx + 10, ty + 5 - c * 3.5, 6.5, 3);
        ctx.fillStyle = '#FFD166';
        ctx.fill();
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }
  } else if (table.cleanState === 'dirty' || table.dirtyDishCount > 0) {
    // Stacked crooked dirty dishes awaiting bussing
    const count = clamp(table.dirtyDishCount, 1, table.capacity);
    if (!sprite(ctx, 'service', 3, tx, ty - 2, 42, 33 + count * 3)) {
      for (let i = 0; i < count; i++) {
        const py = ty + 6 - i * 4.5;
        const dxOff = i % 2 === 0 ? -2.5 : 2.5;
        traceEllipsePath(ctx, tx + dxOff, py, 13.5, 6);
        ctx.fillStyle = i % 2 === 0 ? '#E0DCD3' : '#CFC9BC';
        ctx.fill();
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.fillStyle = '#8B6F47';
        ctx.beginPath();
        ctx.arc(tx + dxOff - 3, py, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
      // Crumpled napkin & askew fork
      ctx.strokeStyle = '#9FB0B8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tx + 5, ty - count * 2);
      ctx.lineTo(tx + 15, ty - count * 2 - 7);
      ctx.stroke();
    }
    // Subtle animated blue-teal bus-me sparkle/curl wisps above dirty plates
    ctx.save();
    try {
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 1.6;
      for (let wIdx = 0; wIdx < 2; wIdx++) {
        const wPhase = posMod1(timeSec * 1.15 + wIdx * 0.5);
        const wx = tx + (wIdx === 0 ? -7 : 7);
        const wy = ty - count * 4 - 2 - wPhase * 12;
        ctx.globalAlpha = clampAlpha(Math.sin(wPhase * Math.PI) * 0.78);
        ctx.beginPath();
        ctx.moveTo(wx, wy + 5);
        ctx.quadraticCurveTo(wx + (wIdx === 0 ? -3.5 : 3.5), wy, wx, wy - 4.5);
        ctx.stroke();
      }
    } finally {
      ctx.restore();
    }
  }

  // #tableNumber enamel front placard
  // Keep the aisle clear of number tags when Dizzy is at her home position.
  const plaqueY = ty + tableH / 2 - 5;
  drawInkedRoundedRect(ctx, tx - 15, plaqueY - 7, 30, 16, 5, {
    fill: tier >= 3 ? '#FFE066' : '#FFFDF7',
    stroke: INK_PRIMARY,
    lineWidth: 1.8,
  });
  ctx.fillStyle = INK_PRIMARY;
  ctx.font = '900 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('#' + table.tableNumber, tx, plaqueY + 2);

  // Color streak badge (x2..x5) at top-right of tabletop
  if (table.colorStreak >= 2) {
    drawInkedRoundedRect(ctx, tx + tableW / 2 - 14, ty - tableH / 2 - 8, 24, 15, 6, {
      fill: '#FFB703',
      highlight: '#FFE066',
      lineWidth: 1.8,
    });
    ctx.fillStyle = INK_PRIMARY;
    ctx.font = 'bold 9.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`x${table.colorStreak}`, tx + tableW / 2 - 2, ty - tableH / 2);
  }

  } finally {
    ctx.restore(); // end wrecked tilt
  }

  // 5. Translucent cyan energy shield dome when table.rocketShielded
  if (table.rocketShielded) {
    ctx.save();
    try {
      traceEllipsePath(ctx, tx, ty - 4, w * 0.56, h * 0.56);
      ctx.fillStyle = 'rgba(46, 196, 182, 0.26)';
      ctx.fill();
      ctx.strokeStyle = '#72F5E8';
      ctx.lineWidth = 3;
      ctx.stroke();
    } finally {
      ctx.restore();
    }
  }

  } finally {
    ctx.restore();
  }
}

// ============================================================================
// 5. Rocket Exhaust Warnings & Station Bomb Lockdown Overlays
// ============================================================================

export function drawRocketWarnings(
  ctx: CanvasRenderingContext2D,
  warnings: readonly RocketWarningHazard[],
  timeMs: number,
): void {
  const timeSec = timeMs / 1000;
  for (const rw of warnings) {
    const rx = safeNum(rw.pos.x);
    const ry = safeNum(rw.pos.y);
    const shielded = rw.shieldedBy !== 'none';
    const prog =
      rw.totalDuration > 0
        ? clamp(rw.timeRemaining / rw.totalDuration, 0, 1)
        : 0;

    ctx.save();
    try {
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      const pulse = 1 + 0.08 * Math.sin(timeSec * 14);
      const accent = shielded ? '#2EC4B6' : '#E63946';

      // Pulsing target reticle
      ctx.beginPath();
      ctx.arc(rx, ry, 44 * pulse, 0, Math.PI * 2);
      ctx.fillStyle = shielded
        ? 'rgba(46, 196, 182, 0.16)'
        : 'rgba(230, 57, 70, 0.18)';
      ctx.fill();

      // Rotating dashed outer warning ring
      ctx.save();
      try {
        ctx.translate(rx, ry);
        ctx.rotate(timeSec * 2.5);
        ctx.beginPath();
        ctx.arc(0, 0, 44, 0, Math.PI * 2);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 3.2;
        setLineDashSafe(ctx, [10, 8]);
        ctx.stroke();
        setLineDashSafe(ctx, []);
      } finally {
        ctx.restore();
      }

      // Radial countdown ring
      drawRadialTimerRing(ctx, rx, ry, 22, prog, {
        fillColor: shielded ? '#72F5E8' : '#FFB703',
        lineWidth: 4.5,
      });

      // Descending flame-cone icon at top
      if (!shielded) {
        ctx.beginPath();
        ctx.moveTo(rx - 9, ry - 48);
        ctx.lineTo(rx + 9, ry - 48);
        ctx.lineTo(rx, ry - 26);
        ctx.closePath();
        ctx.fillStyle = '#FF5722';
        ctx.fill();
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }

      // Comic SHIELD! / SHIELDED badge
      drawInkedRoundedRect(ctx, rx - 30, ry + 18, 60, 17, 6, {
        fill: shielded ? '#2EC4B6' : '#E63946',
        highlight: shielded ? '#72F5E8' : '#FF7580',
        lineWidth: 2,
      });
      ctx.fillStyle = '#FFFDF7';
      ctx.font = 'bold 9.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(shielded ? 'SHIELDED' : 'SHIELD!', rx, ry + 27);
    } finally {
      ctx.restore();
    }
  }
}

export function drawDisabledStationOverlays(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  timeMs: number,
): void {
  const timeSec = timeMs / 1000;
  const targets: Array<{
    id: BombableStationId;
    pos: Vec2;
    stationTimer: number;
    visible: boolean;
  }> = [
    {
      id: 'coffee',
      pos: state.stations.coffee.pos,
      stationTimer: state.stations.coffee.disabledTimer,
      visible: true,
    },
    {
      id: 'podium',
      pos: state.stations.podium.pos,
      stationTimer: state.stations.podium.disabledTimer,
      visible: true,
    },
    {
      id: 'jukebox',
      pos: state.stations.jukebox.pos,
      stationTimer: state.stations.jukebox.disabledTimer,
      visible: state.stations.jukebox.unlocked,
    },
    {
      id: 'snack',
      pos: state.stations.snack.pos,
      stationTimer: state.stations.snack.disabledTimer,
      visible: state.stations.snack.unlocked,
    },
  ];

  for (const t of targets) {
    if (!t.visible) continue;
    const remaining = Math.max(
      state.hazards.disabledStations[t.id] ?? 0,
      t.stationTimer,
    );
    if (remaining <= 0) continue;

    const sx = safeNum(t.pos.x);
    const sy = safeNum(t.pos.y);

    ctx.save();
    try {
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // Dark charred lockdown veil
      drawInkedRoundedRect(ctx, sx - 32, sy - 32, 64, 64, 8, {
        fill: 'rgba(31, 20, 16, 0.56)',
        stroke: '#E63946',
        lineWidth: 2.4,
      });

      // Crossed yellow/black hazard tape X
      ctx.strokeStyle = '#FFB703';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(sx - 24, sy - 22);
      ctx.lineTo(sx + 24, sy + 22);
      ctx.moveTo(sx + 24, sy - 22);
      ctx.lineTo(sx - 24, sy + 22);
      ctx.stroke();

      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2;
      setLineDashSafe(ctx, [6, 6]);
      ctx.stroke();
      setLineDashSafe(ctx, []);

      // Crackling electric spark
      const sparkX = sx + Math.sin(timeSec * 18) * 14;
      const sparkY = sy - 16 + Math.cos(timeSec * 14) * 6;
      traceStarPath(ctx, sparkX, sparkY, 6, 2.2, 5, timeSec * 10);
      ctx.fillStyle = '#72F5E8';
      ctx.fill();

      // Countdown pill
      drawInkedRoundedRect(ctx, sx - 20, sy - 9, 40, 18, 6, {
        fill: '#E63946',
        highlight: '#FF7580',
        lineWidth: 1.8,
      });
      ctx.fillStyle = '#FFFDF7';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${Math.ceil(remaining)}s`, sx, sy + 0.5);
    } finally {
      ctx.restore();
    }
  }
}

// ============================================================================
// 6. Storefront Backdrop Helper for M5 Title Screen (renderStorefrontBackdrop)
// ============================================================================

// A soft density stamp follows the air above the hot food. Reuse it across
// all plumes so the title never pays for a full-screen blur or particle pool.
let vaporStamp: HTMLCanvasElement | undefined;
onLayerReset(() => { vaporStamp = undefined; });
function drawTraySteam(ctx: CanvasRenderingContext2D, seconds: number) {
  if (typeof document === 'undefined' || !ctx.drawImage) return;
  if (!vaporStamp) {
    const tile = createLayerCanvas();
    tile.width = tile.height = 96;
    const pen = tile.getContext('2d');
    if (!pen) return;
    const vapor = pen.createRadialGradient(48, 48, 0, 48, 48, 48);
    vapor.addColorStop(0, '#fffced');
    vapor.addColorStop(.25, '#fff9e7ac');
    vapor.addColorStop(.62, '#fff3dd32');
    vapor.addColorStop(1, '#ffeed900');
    pen.fillStyle = vapor;
    pen.fillRect(0, 0, 96, 96);
    vaporStamp = tile;
  }
  ctx.save();
  try {
    for (const [x, y, rise, phase, density] of [
      [984, 480, 116, 1, .96], [1016, 468, 142, 4, 1], [1068, 466, 98, 6, .78],
      [1183, 474, 76, 2, .5], [1220, 465, 86, 5, .55],
    ]) {
      const time = seconds * (1.35 + phase * .062);
      for (let i = 0; i < 42; i++) {
        const t = i / 42;
        const air = time - 5.7 * t + phase;
        const eddy = 11 * Math.sin(air) + 6 * Math.sin(air * 1.9 + phase);
        const dx = t * (eddy * 1.65 - 17 + Math.sin(seconds * .63) * 12);
        const dy = t * (rise + 7 * Math.cos(air * 1.6));
        const r = 5 + t * (19 + 6 * Math.cos(air)) + 2 * Math.sin(air * 2);
        const pulse = .7 + .3 * Math.sin(air * 1.4);
        ctx.globalAlpha = density * pulse * .16 * Math.min(1, i / 5) * (1 - t) ** 1.75;
        ctx.drawImage(vaporStamp, x + dx - r, y - dy - r * 1.5, 2 * r, 3 * r);
      }
    }
  } finally { ctx.restore(); }
}

export function renderStorefrontBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeMs: number,
): void {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return;
  }

  const safeTimeMs = Number.isFinite(timeMs) ? Math.max(0, timeMs) : 0;
  const timeSec = safeTimeMs / 1000;
  const splash = artwork('splash');
  if (splash && ctx.drawImage) {
    const portrait = width / height < .95;
    const h = portrait ? Math.min(height * .79, width * 1.3) : Math.max(height,width * .55);
    const w = Math.max(h * 16 / 9, width);
    ctx.save();
    try {
      ctx.fillStyle = '#12203a';
      ctx.fillRect(0, 0, width, height);
      ctx.translate((width - w) * (portrait ? .978 : .89), 0);
      ctx.scale(w / 1280, h / 720);
      // Gently push in toward the tray, keeping the lights, street scenery
      // and steam registered with the painting. The UI stays still.
      const drift = .5 - .5 * Math.cos(timeSec * .48);
      const dolly = 1.008 + .022 * drift;
      ctx.translate(965 * (1 - dolly) + Math.sin(timeSec * .48) * 4,
        292 * (1 - dolly) + Math.sin(timeSec * .96) * 1.6);
      ctx.scale(dolly, dolly);
      ctx.drawImage(splash, 0, 0, 1280, 720);
      streetScene(ctx, 438, 352, 263, timeSec);
      for (const [x, y, phase] of [[506,100,0],[633,166,1],[709,209,2],[1224,65,3]]) {
        const light = ctx.createRadialGradient(x, y, 3, x, y, 115);
        light.addColorStop(0, phase === 3 ? '#ff3985' : '#ffda78');
        light.addColorStop(1, '#ffb43700');
        ctx.globalAlpha = .19 + .09 * Math.sin(phase + timeSec * 3);
        ctx.fillStyle = light;
        ctx.fillRect(x-115,y-115,230,230);
      }
      const glow = ctx.createRadialGradient(630, 262, 10, 630, 262, 299);
      glow.addColorStop(0, '#ffcd77');
      glow.addColorStop(1, '#ff894100');
      ctx.globalAlpha = .11 + .09 * drift;
      ctx.fillStyle = glow;
      ctx.fillRect(327, 0, 606, 566);
      ctx.globalAlpha = .55;
      drawTraySteam(ctx, timeSec);
      for (let i = 0; i < 24; i++) {
        const x = (i * 319.8 + 33 * Math.sin(timeSec * .45 + i)) % 1280;
        const y = 720 - ((timeSec * 14 + i * 131) % 720);
        ctx.beginPath();
        ctx.arc(x, y, 1 + i % 3, 0, Math.PI * 2);
        ctx.fillStyle = '#ffe796';
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      for (const [x,y] of [[908,619],[1118,595],[1267,562],[1041,397],[1136,305],[627,107]]) {
        glint(ctx,x,y,17 * Math.pow(Math.max(0,Math.cos(timeSec * 2.1 + x)), 10));
      }
    } finally { ctx.restore(); }
    return;
  }
  const scale = Math.max(width / WORLD_WIDTH, height / WORLD_HEIGHT);
  const offX = (width - WORLD_WIDTH * scale) / 2;
  const offY = (height - WORLD_HEIGHT * scale) / 2;

  ctx.save();
  try {
    ctx.translate(offX, offY);
    ctx.scale(scale, scale);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // 1. Golden-hour Hashville sunset sky
    const sky = ctx.createLinearGradient(0, 0, 0, 420);
    sky.addColorStop(0, '#FF9E64');
    sky.addColorStop(0.55, '#FFD28C');
    sky.addColorStop(1, '#FFF2C9');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, WORLD_WIDTH, 460);

    // Subtle twilight stars near top corners
    ctx.fillStyle = '#FFFDF7';
    for (const [sx, sy, sr] of [
      [90, 62, 4.5],
      [190, 96, 3.2],
      [1110, 74, 4.5],
      [1210, 112, 3.5],
    ]) {
      traceStarPath(ctx, sx, sy, sr, sr * 0.4, 4);
      ctx.fill();
    }

    // Soft illustrated clouds drifting gently
    const cloudShift = posMod1((timeSec * 12) / 1400) * 1400;
    ctx.fillStyle = 'rgba(255, 251, 240, 0.78)';
    for (const [cx0, cy0, sc] of [
      [180, 135, 1.0],
      [620, 105, 0.85],
      [1040, 145, 1.1],
    ]) {
      const cx = posMod1((cx0 + cloudShift) / 1420) * 1420 - 70;
      ctx.beginPath();
      ctx.arc(cx, cy0, 26 * sc, 0, Math.PI * 2);
      ctx.arc(cx + 26 * sc, cy0 - 8 * sc, 30 * sc, 0, Math.PI * 2);
      ctx.arc(cx + 54 * sc, cy0, 24 * sc, 0, Math.PI * 2);
      ctx.fill();
    }

    // Distant Hashville town roofline silhouettes
    ctx.fillStyle = '#E09A6B';
    ctx.fillRect(0, 315, 260, 150);
    ctx.fillRect(1020, 300, 260, 165);
    ctx.fillRect(110, 275, 110, 190);
    ctx.fillRect(1065, 262, 120, 200);

    // 2. Retro Stainless-Steel 1950s Dizzys Diner Exterior Facade
    drawChromeBevel(ctx, 130, 230, 1020, 360, 16, {
      base: '#D9E2E6',
      highlight: '#FFFFFF',
      shadow: '#8E9DA6',
      ribs: 5,
      lineWidth: 3,
    });
    // Teal enamel lower skirt
    drawInkedRoundedRect(ctx, 134, 492, 1012, 94, 4, {
      fill: '#1FA2A8',
      highlight: '#4BCAD0',
      shadow: '#14757A',
      lineWidth: 2.6,
    });
    // Checkered red/cream tile kickplate
    for (let x = 140; x < 1140; x += 28) {
      ctx.fillStyle = ((x / 28) | 0) % 2 === 0 ? '#E63946' : '#FFF8E7';
      ctx.fillRect(x, 560, 28, 24);
    }

    // 3. Panoramic Warm Golden Diner Windows
    for (const [wx, ww] of [
      [176, 360],
      [744, 360],
    ]) {
      drawInkedRoundedRect(ctx, wx, 325, ww, 162, 10, {
        fill: '#FFE599',
        highlight: '#FFF6D1',
        lineWidth: 3,
      });
      // Silhouetted cozy red booths inside windows
      drawInkedRoundedRect(ctx, wx + 28, 412, 90, 70, 8, {
        fill: '#C93B3B',
        lineWidth: 2,
      });
      drawInkedRoundedRect(ctx, wx + ww - 118, 412, 90, 70, 8, {
        fill: '#C93B3B',
        lineWidth: 2,
      });
      // Crisp diagonal white glass reflections
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(wx + 35, 468);
      ctx.lineTo(wx + 115, 355);
      ctx.moveTo(wx + 150, 468);
      ctx.lineTo(wx + 215, 375);
      ctx.stroke();
    }

    // original Chef Bram waving in his green beret inside right diner window!
    ctx.save();
    try {
      ctx.beginPath();
      ctx.rect(747, 328, 354, 156);
      ctx.clip();

      const cx = 925;
      const cy = 432;
      const wave = Math.sin(timeSec * 5) * 9;

      // Waving right arm (cuffed slate chef sleeve + warm peach hand) behind/beside coat
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(cx + 20, cy + 20);
      ctx.lineTo(cx + 42 + wave * 0.45, cy - 6 + wave * 0.25);
      ctx.stroke();
      ctx.strokeStyle = '#3E4A5E';
      ctx.lineWidth = 6.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx + 44 + wave * 0.45, cy - 9 + wave * 0.25, 5.2, 0, Math.PI * 2);
      ctx.fillStyle = '#F3C29F';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2;
      ctx.stroke();

      // original Chef Bram face, eyes+catchlights, cheeks, separate hair tufts, mustache,
      // smile, red neckerchief, slate double-breasted chef coat, and green beret!
      ctx.translate(cx, cy);
      ctx.scale(1.16, 1.16);
      drawChefUpperBody(ctx, '#E63946');
    } finally {
      ctx.restore();
    }

    // Center Double Glass Diner Doorway
    drawInkedRoundedRect(ctx, 566, 330, 148, 254, 8, {
      fill: '#7DD3FC',
      highlight: '#E0F2FE',
      lineWidth: 3,
    });
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(640, 330);
    ctx.lineTo(640, 584);
    ctx.stroke();

    // 4. Scalloped Cherry-Red-and-Cream Striped Canvas Awning
    const stripeW = 48;
    const awningLeft = 148;
    const awningTop = 278;
    const stripeCount = 20;
    for (let i = 0; i < stripeCount; i++) {
      const sx = awningLeft + i * stripeW;
      const isRed = i % 2 === 0;
      ctx.fillStyle = isRed ? '#E63946' : '#FFF8E7';
      ctx.fillRect(sx, awningTop, stripeW, 44);
      ctx.beginPath();
      ctx.arc(sx + stripeW / 2, awningTop + 44, stripeW / 2, 0, Math.PI);
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 2.6;
    ctx.strokeRect(awningLeft, awningTop, stripeCount * stripeW, 44);

    // 5. Roof-Mounted Animated Neon Marquee ("DIZZYS DINER")
    drawInkedRoundedRect(ctx, 355, 166, 570, 74, 16, {
      fill: '#1FA2A8',
      shadow: '#14757A',
      lineWidth: 3.4,
    });
    drawInkedRoundedRect(ctx, 368, 178, 544, 50, 10, {
      fill: '#261C1A',
      lineWidth: 2.2,
    });
    drawNeonGlow(
      ctx,
      (c) => traceRoundedRectPath(c, 368, 178, 544, 50, 10),
      {
        glowColor: '#FF7580',
        coreColor: '#E63946',
        outerWidth: 10,
        innerWidth: 3,
        pulseAlpha: 0.36 + 0.12 * Math.sin(timeSec * 4),
      },
    );
    const bulbTick = Math.floor(safeTimeMs / 180) % 2;
    for (let i = 0; i < 16; i++) {
      const bx = 376 + i * 35;
      const lit = (i + bulbTick) % 2 === 0;
      ctx.fillStyle = lit ? '#FFF3B0' : '#D97706';
      ctx.beginPath();
      ctx.arc(bx, 172, 3.6, 0, Math.PI * 2);
      ctx.arc(bx, 234, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#FFF8E7';
    ctx.font = 'bold 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('DIZZYS DINER', 640, 204);
    // Original ampersand medallions flanking the neon sign
    for (const badgeX of [436, 844]) {
      ctx.beginPath();
      ctx.arc(badgeX, 204, 17, 0, Math.PI * 2);
      ctx.fillStyle = '#FFB703';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.fillStyle = '#7B3FA0';
      ctx.font = 'bold 22px sans-serif';
      ctx.fillText('&', badgeX, 205);
    }

    // 6. Warm Terrazzo Sidewalk & Red Welcome Mat
    ctx.fillStyle = '#E8D9C5';
    ctx.fillRect(0, 586, WORLD_WIDTH, 134);
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(0, 586);
    ctx.lineTo(WORLD_WIDTH, 586);
    ctx.stroke();

    drawInkedRoundedRect(ctx, 560, 594, 160, 44, 8, {
      fill: '#C93B3B',
      highlight: '#E85D5D',
      lineWidth: 2.4,
    });

    // Dizzy smiling beside the open doorway holding a steaming cheeseburger plate!
    ctx.save();
    try {
      ctx.translate(505, 598);
      ctx.scale(1.45, 1.45);
      drawWaitress(
        ctx,
        {
          pos: { x: 0, y: 0 },
          vel: { x: 0, y: 0 },
          facing: 'right',
          speed: 240,
          maxHands: 2,
          hands: [{ kind: 'COOKED_DISH', tableId: 'table_1', dishId: 'gs_cheeseburger' }],
          queue: [],
          currentTask: null,
          waypoints: [],
          taskTimer: 0,
          isVaulting: false,
          vaultProgress: 0,
          animState: 'serve',
          animTimer: timeSec,
          shoeTier: 0,
          equippedHat: 'none',
        },
        timeSec,
      );
    } finally {
      ctx.restore();
    }
    drawSteamWisps(ctx, 536, 535, safeTimeMs, 2, 0.9);
  } finally {
    ctx.restore();
  }
}
