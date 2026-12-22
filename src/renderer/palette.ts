import { sprite } from './art';
import {
  DISHES,
  INK_DEEP,
  INK_PRIMARY,
  NEUTRAL_BOOTH_TOKEN,
  SEAT_COLOR_TOKENS,
} from '../data';
import type {
  SeatColor,
  Vec2,
  VenueDecorSelection,
  VenueId,
} from '../types';

// ============================================================================
// Venue & Cosmetic Decor Palette Resolution (3 Venues x 9 DecorIds)
// ============================================================================

export interface ResolvedVenuePalette {
  venueId: VenueId;
  themeTag: 'americana_1950s' | 'nautical_pier' | 'googie_space' | 'frontier' | 'alpine' | 'art_deco';
  signTitle: string;
  signSubtitle: string;
  backdropMatte: string;
  floor: {
    tileA: string;
    tileB: string;
    grout: string;
    accent: string;
    pattern: 'classic_check' | 'cherry_diamond' | 'starlight_terrazzo';
    tileSize: number;
  };
  runner: {
    fill: string;
    fillDark: string;
    border: string;
    trim: string;
    style: 'classic_red' | 'pier_rope' | 'launch_stripe';
  };
  wall: {
    upper: string;
    upperStripe: string;
    wainscot: string;
    wainscotDark: string;
    wainscotLine: string;
    trimBar: string;
  };
  kitchen: {
    backSteel: string;
    backSteelDark: string;
    backTile: string;
    grillIron: string;
    flameGlow: string;
    heatLampGlow: string;
  };
  counter: {
    topFill: string;
    topHighlight: string;
    frontFace: string;
    frontShadow: string;
    trimStripe: string;
    rivetColor: string;
    style: 'chrome' | 'woodgrain' | 'cosmic';
  };
  signage: {
    frameFill: string;
    frameShadow: string;
    faceFill: string;
    textColor: string;
    neonColor: string;
    neonGlow: string;
    bulbColor: string;
    accentColor: string;
    style: 'classic' | 'gold_marquee' | 'atomic_glow';
  };
  tableTop: {
    laminate: string;
    laminateHighlight: string;
    skirt: string;
    chromeTrim: string;
    runnerAccent: string;
  };
  spill: {
    fill: string;
    highlight: string;
    bubble: string;
  };
}

export interface SeatVisualToken {
  fill: string;
  highlight: string;
  shadow: string;
}

const originals: Record<'hustle_hash' | 'lagoon_luau' | 'moonbase_malt', ResolvedVenuePalette> = {
  hustle_hash: {
    venueId: 'hustle_hash',
    themeTag: 'americana_1950s',
    signTitle: 'DIZZYS DINER',
    signSubtitle: 'EST. 1954',
    backdropMatte: '#231712',
    floor: {
      tileA: '#F6EAD5',
      tileB: '#CBE5DF',
      grout: 'rgba(43, 29, 23, 0.22)',
      accent: '#A7CFC6',
      pattern: 'classic_check',
      tileSize: 48,
    },
    runner: {
      fill: '#C93B3B',
      fillDark: '#992424',
      border: '#E8B84B',
      trim: '#FFF3D1',
      style: 'classic_red',
    },
    wall: {
      upper: '#FBF1DC',
      upperStripe: '#F2E0BF',
      wainscot: '#A66838',
      wainscotDark: '#7C4A24',
      wainscotLine: '#5E3518',
      trimBar: '#D9E2E6',
    },
    kitchen: {
      backSteel: '#B8C7CE',
      backSteelDark: '#8D9FA8',
      backTile: '#F2ECE1',
      grillIron: '#3A3533',
      flameGlow: '#FF7043',
      heatLampGlow: '#FFE082',
    },
    counter: {
      topFill: '#f2f1ee',
      topHighlight: '#ffffff',
      frontFace: '#cf2f3c',
      frontShadow: '#861a2a',
      trimStripe: '#f6f0de',
      rivetColor: '#6E7D86',
      style: 'chrome',
    },
    signage: {
      frameFill: '#1FA2A8',
      frameShadow: '#14757A',
      faceFill: '#261C1A',
      textColor: '#FFF8E7',
      neonColor: '#E63946',
      neonGlow: '#FF7580',
      bulbColor: '#FFB703',
      accentColor: '#4BCAD0',
      style: 'classic',
    },
    tableTop: {
      laminate: '#FFF8EB',
      laminateHighlight: '#FFFFFF',
      skirt: '#C89B6E',
      chromeTrim: '#D9E2E6',
      runnerAccent: '#E63946',
    },
    spill: {
      fill: '#8B5A2B',
      highlight: '#C88D55',
      bubble: '#E6B88A',
    },
  },
  lagoon_luau: {
    venueId: 'lagoon_luau',
    themeTag: 'nautical_pier',
    signTitle: 'LAGOON LUAU LOUNGE',
    signSubtitle: 'PIER 9 SEAFOOD',
    backdropMatte: '#122630',
    floor: {
      tileA: '#DFF2F5',
      tileB: '#A7D5E2',
      grout: 'rgba(28, 62, 76, 0.24)',
      accent: '#78B6C8',
      pattern: 'classic_check',
      tileSize: 48,
    },
    runner: {
      fill: '#206A82',
      fillDark: '#154B5E',
      border: '#D49B38',
      trim: '#F5E6C4',
      style: 'pier_rope',
    },
    wall: {
      upper: '#E5F4F7',
      upperStripe: '#CDE8EE',
      wainscot: '#5A7C8C',
      wainscotDark: '#3E5A68',
      wainscotLine: '#2B424E',
      trimBar: '#D49B38',
    },
    kitchen: {
      backSteel: '#B0CAD4',
      backSteelDark: '#7E9EAA',
      backTile: '#E1F2F6',
      grillIron: '#343A40',
      flameGlow: '#FF7043',
      heatLampGlow: '#FFE082',
    },
    counter: {
      topFill: '#e8b45f',
      topHighlight: '#ffe6a8',
      frontFace: '#b8752f',
      frontShadow: '#6f3d18',
      trimStripe: '#2c8a74',
      rivetColor: '#7a451c',
      style: 'chrome',
    },
    signage: {
      frameFill: '#1E607A',
      frameShadow: '#134052',
      faceFill: '#162833',
      textColor: '#FFF8E7',
      neonColor: '#FF6F61',
      neonGlow: '#FFA49B',
      bulbColor: '#D49B38',
      accentColor: '#56CFE1',
      style: 'classic',
    },
    tableTop: {
      laminate: '#F5FBFC',
      laminateHighlight: '#FFFFFF',
      skirt: '#6A8D9E',
      chromeTrim: '#D49B38',
      runnerAccent: '#206A82',
    },
    spill: {
      fill: '#3A9A8E',
      highlight: '#78D6C6',
      bubble: '#C2F5EC',
    },
  },
  moonbase_malt: {
    venueId: 'moonbase_malt',
    themeTag: 'googie_space',
    signTitle: 'MOONBASE MALT SHOP',
    signSubtitle: 'ORBITAL EATS',
    backdropMatte: '#17132B',
    floor: {
      tileA: '#E4F0EE',
      tileB: '#B7D7D8',
      grout: 'rgba(43, 35, 72, 0.22)',
      accent: '#8CBCC2',
      pattern: 'classic_check',
      tileSize: 48,
    },
    runner: {
      fill: '#4A3F7A',
      fillDark: '#302754',
      border: '#2EC4B6',
      trim: '#FFD166',
      style: 'launch_stripe',
    },
    wall: {
      upper: '#2C2650',
      upperStripe: '#3B3466',
      wainscot: '#3B3466',
      wainscotDark: '#251F47',
      wainscotLine: '#1A1536',
      trimBar: '#2EC4B6',
    },
    kitchen: {
      backSteel: '#A5A8C7',
      backSteelDark: '#717499',
      backTile: '#332E59',
      grillIron: '#2D2A3E',
      flameGlow: '#FF6B4A',
      heatLampGlow: '#FFD166',
    },
    counter: {
      topFill: '#dfe2f6',
      topHighlight: '#ffffff',
      frontFace: '#4b43a0',
      frontShadow: '#2a2366',
      trimStripe: '#5ff3ff',
      rivetColor: '#8ff8ff',
      style: 'chrome',
    },
    signage: {
      frameFill: '#2B2556',
      frameShadow: '#1A1538',
      faceFill: '#14112B',
      textColor: '#FFFFFF',
      neonColor: '#2EC4B6',
      neonGlow: '#72F5E8',
      bulbColor: '#FFD166',
      accentColor: '#FF6B9D',
      style: 'classic',
    },
    tableTop: {
      laminate: '#F0EEFA',
      laminateHighlight: '#FFFFFF',
      skirt: '#4B437A',
      chromeTrim: '#2EC4B6',
      runnerAccent: '#9B4DCA',
    },
    spill: {
      fill: '#8A4FFF',
      highlight: '#C39BFF',
      bubble: '#72F5E8',
    },
  },
};

const classic = originals.hustle_hash;
const BASE_VENUE_PALETTES: Readonly<Record<VenueId, ResolvedVenuePalette>> = {
  ...originals,
  rusty_spur: {
    ...classic, venueId: 'rusty_spur', themeTag: 'frontier',
    signTitle: 'RUSTY SPUR SALOON', signSubtitle: 'COPPER CANYON',
    runner: { ...classic.runner, fill: '#8f4426', fillDark: '#532313', border: '#ffcb62' },
    floor: { ...classic.floor, tileA: '#f6cc84', tileB: '#d99856' },
    counter: {
      ...classic.counter, topFill: '#c98046', topHighlight: '#f4b878',
      frontFace: '#76391d', frontShadow: '#431c10', trimStripe: '#ffc850',
    },
    signage: { ...classic.signage, faceFill: '#74261a', frameFill: '#ffc868' },
  },
  frostbite: {
    ...classic, venueId: 'frostbite', themeTag: 'alpine',
    signTitle: 'FROSTBITE CAFÉ', signSubtitle: 'MOUNT FROST',
    runner: { ...classic.runner, fill: '#34508f', fillDark: '#1d2c56', border: '#d9efff' },
    floor: { ...classic.floor, tileA: '#fff1d5', tileB: '#abcadd' },
    counter: {
      ...classic.counter, topFill: '#f3dfbd', topHighlight: '#fffdf2',
      frontFace: '#8d5a34', frontShadow: '#4f2b16', trimStripe: '#e4f6ff',
    },
    signage: { ...classic.signage, faceFill: '#17455e', frameFill: '#ffc868' },
  },
  hollywood: {
    ...classic, venueId: 'hollywood', themeTag: 'art_deco',
    signTitle: 'HOLLYWOOD HIDEAWAY', signSubtitle: 'SILVER SCREEN',
    runner: { ...classic.runner, fill: '#87133a', fillDark: '#45112e' },
    floor: { ...classic.floor, tileA: '#fff2da', tileB: '#e8b6a4' },
    counter: {
      ...classic.counter, topFill: '#fbf0e2', topHighlight: '#ffffff',
      frontFace: '#0f5a50', frontShadow: '#08322f', trimStripe: '#ffc94f',
    },
    signage: { ...classic.signage, faceFill: '#0e4142', frameFill: '#ffc868' },
  },
};

export function resolveVenuePalette(
  venueId: VenueId,
  decor: VenueDecorSelection,
): ResolvedVenuePalette {
  const base = BASE_VENUE_PALETTES[venueId] ?? BASE_VENUE_PALETTES.hustle_hash;

  const floor = { ...base.floor };
  if (decor.floor === 'floor_cherry_check') {
    floor.tileA = '#FFF3E0';
    floor.tileB = '#F7D2D6';
    floor.accent = '#E63946';
    floor.grout = 'rgba(130, 38, 48, 0.22)';
    floor.pattern = 'cherry_diamond';
  } else if (decor.floor === 'floor_starlight') {
    floor.tileA = '#EAE6F5';
    floor.tileB = '#C2CEE8';
    floor.accent = '#FFD166';
    floor.grout = 'rgba(59, 52, 102, 0.24)';
    floor.pattern = 'starlight_terrazzo';
  }

  const signage = { ...base.signage };
  if (decor.signage === 'sign_gold_marquee') {
    signage.frameFill = '#FFB703';
    signage.frameShadow = '#C77700';
    signage.faceFill = '#2C1810';
    signage.textColor = '#FFF8D6';
    signage.neonColor = '#E85D04';
    signage.neonGlow = '#FFAA4C';
    signage.bulbColor = '#FFF3B0';
    signage.accentColor = '#FFD166';
    signage.style = 'gold_marquee';
  } else if (decor.signage === 'sign_atomic_glow') {
    signage.frameFill = '#2EC4B6';
    signage.frameShadow = '#18857B';
    signage.faceFill = '#1D1433';
    signage.textColor = '#FFFFFF';
    signage.neonColor = '#9B4DCA';
    signage.neonGlow = '#D99BFF';
    signage.bulbColor = '#72F5E8';
    signage.accentColor = '#2EC4B6';
    signage.style = 'atomic_glow';
  }

  const wall = { ...base.wall };
  const counter = { ...base.counter };
  if (decor.counter === 'counter_woodgrain') {
    counter.topFill = '#D8B892';
    counter.topHighlight = '#F2DEC2';
    counter.frontFace = '#A66838';
    counter.frontShadow = '#734420';
    counter.trimStripe = '#E8B84B';
    counter.rivetColor = '#C9963B';
    counter.style = 'woodgrain';
    wall.wainscot = '#A66838';
    wall.wainscotDark = '#7C4A24';
    wall.wainscotLine = '#5C3216';
    wall.trimBar = '#E8B84B';
  } else if (decor.counter === 'counter_cosmic') {
    counter.topFill = '#544B8A';
    counter.topHighlight = '#8379BD';
    counter.frontFace = '#3B3466';
    counter.frontShadow = '#221C42';
    counter.trimStripe = '#FFD166';
    counter.rivetColor = '#FFD166';
    counter.style = 'cosmic';
    wall.wainscot = '#3B3466';
    wall.wainscotDark = '#251F47';
    wall.wainscotLine = '#191435';
    wall.trimBar = '#48CAE4';
  }

  return {
    ...base,
    floor,
    runner: { ...base.runner },
    wall,
    kitchen: { ...base.kitchen },
    counter,
    signage,
    tableTop: { ...base.tableTop },
    spill: { ...base.spill },
  };
}

// ============================================================================
// Color Math & Seat Color Helpers
// ============================================================================

export function parseHexRgb(hex: string): [number, number, number] {
  const cleaned = hex.startsWith('#') ? hex.slice(1) : hex;
  if (cleaned.length === 3) {
    const r = parseInt(cleaned[0] + cleaned[0], 16);
    const g = parseInt(cleaned[1] + cleaned[1], 16);
    const b = parseInt(cleaned[2] + cleaned[2], 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b];
    }
  } else if (cleaned.length >= 6) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b];
    }
  }
  return [216, 184, 146];
}

function toHexByte(n: number): string {
  const clamped = Math.max(0, Math.min(255, Math.round(Number.isFinite(n) ? n : 0)));
  return clamped.toString(16).padStart(2, '0');
}

export function lerpHexColor(hexA: string, hexB: string, t: number): string {
  const k = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 1;
  const [r1, g1, b1] = parseHexRgb(hexA);
  const [r2, g2, b2] = parseHexRgb(hexB);
  const r = r1 + (r2 - r1) * k;
  const g = g1 + (g2 - g1) * k;
  const b = b1 + (b2 - b1) * k;
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

export function getSeatColorVisual(color: SeatColor | null): SeatVisualToken {
  if (color === null) {
    return {
      fill: NEUTRAL_BOOTH_TOKEN.fill,
      highlight: NEUTRAL_BOOTH_TOKEN.highlight,
      shadow: NEUTRAL_BOOTH_TOKEN.shadow,
    };
  }
  const tok = SEAT_COLOR_TOKENS[color];
  return {
    fill: tok.fill,
    highlight: tok.highlight,
    shadow: tok.shadow,
  };
}

export function lerpSeatVisual(
  from: SeatColor | null,
  to: SeatColor | null,
  t: number,
): SeatVisualToken {
  const a = getSeatColorVisual(from);
  const b = getSeatColorVisual(to);
  if (t <= 0) return a;
  if (t >= 1) return b;
  // Ease-out cubic for snappy  vinyl repaint
  const eased = 1 - Math.pow(1 - t, 3);
  return {
    fill: lerpHexColor(a.fill, b.fill, eased),
    highlight: lerpHexColor(a.highlight, b.highlight, eased),
    shadow: lerpHexColor(a.shadow, b.shadow, eased),
  };
}

// ============================================================================
// Safe Geometry &  Inked Cel-Shading Primitives (Zero ctx.roundRect)
// ============================================================================

export function safeNum(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function posMod1(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return ((value % 1) + 1) % 1;
}

export function clampAlpha(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function withSavedContext(
  ctx: CanvasRenderingContext2D,
  fn: () => void,
): void {
  ctx.save();
  try {
    fn();
  } finally {
    ctx.restore();
  }
}

export function traceRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const sx = safeNum(x);
  const sy = safeNum(y);
  const sw = Math.max(0, safeNum(w));
  const sh = Math.max(0, safeNum(h));
  const r = Math.max(0, Math.min(safeNum(radius), sw / 2, sh / 2));

  ctx.beginPath();
  ctx.moveTo(sx + r, sy);
  ctx.lineTo(sx + sw - r, sy);
  ctx.quadraticCurveTo(sx + sw, sy, sx + sw, sy + r);
  ctx.lineTo(sx + sw, sy + sh - r);
  ctx.quadraticCurveTo(sx + sw, sy + sh, sx + sw - r, sy + sh);
  ctx.lineTo(sx + r, sy + sh);
  ctx.quadraticCurveTo(sx, sy + sh, sx, sy + sh - r);
  ctx.lineTo(sx, sy + r);
  ctx.quadraticCurveTo(sx, sy, sx + r, sy);
  ctx.closePath();
}

export function traceEllipsePath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rotation = 0,
): void {
  const sx = safeNum(cx);
  const sy = safeNum(cy);
  const srx = Math.max(0.1, safeNum(rx, 1));
  const sry = Math.max(0.1, safeNum(ry, 1));
  const rot = safeNum(rotation);

  ctx.beginPath();
  if (typeof ctx.ellipse === 'function') {
    ctx.ellipse(sx, sy, srx, sry, rot, 0, Math.PI * 2);
    return;
  }

  // Fallback cubic approximation for minimal Canvas2D mocks without ellipse()
  const k = 0.5522847498;
  const ox = srx * k;
  const oy = sry * k;
  ctx.moveTo(sx - srx, sy);
  ctx.bezierCurveTo(sx - srx, sy - oy, sx - ox, sy - sry, sx, sy - sry);
  ctx.bezierCurveTo(sx + ox, sy - sry, sx + srx, sy - oy, sx + srx, sy);
  ctx.bezierCurveTo(sx + srx, sy + oy, sx + ox, sy + sry, sx, sy + sry);
  ctx.bezierCurveTo(sx - ox, sy + sry, sx - srx, sy + oy, sx - srx, sy);
  ctx.closePath();
}

export function setLineDashSafe(
  ctx: CanvasRenderingContext2D,
  segments: number[],
): void {
  if (typeof ctx.setLineDash === 'function') {
    ctx.setLineDash(segments);
  }
}

export interface InkedRectOptions {
  fill: string | CanvasGradient;
  stroke?: string;
  lineWidth?: number;
  highlight?: string;
  shadow?: string;
  highlightHeight?: number;
  shadowHeight?: number;
}

/** The same paper slip rides on Dizzy's tray and marks an unposted order. */
export function drawTicketSlip(ctx: CanvasRenderingContext2D, x: number, y: number, scale = 1) {
  ctx.save();
  try {
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    drawInkedRoundedRect(ctx, -7, -9, 14, 18, 2, {
      fill: '#fffdf2', shadow: '#ead9c7', lineWidth: 1.55,
    });
    ctx.fillStyle = '#da2540';
    ctx.fillRect(-5.7, -7.7, 11.4, 3.4);
    ctx.fillStyle = '#36334a';
    ctx.fillRect(-4.7, -2.6, 9.4, 1.5);
    ctx.fillRect(-4.7, .5, 9.4, 1.5);
    ctx.fillRect(-4.7, 3.6, 5.5, 1.5);
  } finally {
    ctx.restore();
  }
}

export function drawInkedRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  opts: InkedRectOptions,
): void {
  const sw = Math.max(0, safeNum(w));
  const sh = Math.max(0, safeNum(h));
  if (sw <= 0 || sh <= 0) return;

  const sx = safeNum(x);
  const sy = safeNum(y);
  const lineWidth = opts.lineWidth ?? 2.5;
  const stroke = opts.stroke ?? INK_PRIMARY;

  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    traceRoundedRectPath(ctx, sx, sy, sw, sh, radius);
    ctx.fillStyle = opts.fill;
    ctx.fill();

    if (opts.highlight || opts.shadow) {
      ctx.save();
      try {
        traceRoundedRectPath(ctx, sx, sy, sw, sh, radius);
        ctx.clip();

        if (opts.highlight) {
          const hh = opts.highlightHeight ?? Math.min(8, sh * 0.25);
          ctx.fillStyle = opts.highlight;
          ctx.fillRect(sx, sy, sw, hh);
        }
        if (opts.shadow) {
          const shBand = opts.shadowHeight ?? Math.min(8, sh * 0.25);
          ctx.fillStyle = opts.shadow;
          ctx.fillRect(sx, sy + sh - shBand, sw, shBand);
        }
      } finally {
        ctx.restore();
      }
    }

    if (lineWidth > 0) {
      traceRoundedRectPath(ctx, sx, sy, sw, sh, radius);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  } finally {
    ctx.restore();
  }
}

export interface CelShapeOptions {
  fill: string;
  highlight?: string;
  shadow?: string;
  stroke?: string;
  lineWidth?: number;
  lightOffset?: Vec2;
  shadowOffset?: Vec2;
}

export function drawCelShape(
  ctx: CanvasRenderingContext2D,
  tracePath: (c: CanvasRenderingContext2D) => void,
  opts: CelShapeOptions,
): void {
  const lineWidth = opts.lineWidth ?? 2.5;
  const stroke = opts.stroke ?? INK_PRIMARY;
  const lightOffset = opts.lightOffset ?? { x: -3, y: -3 };
  const shadowOffset = opts.shadowOffset ?? { x: 3, y: 3 };
  const lx = safeNum(lightOffset.x, -3);
  const ly = safeNum(lightOffset.y, -3);
  const sx = safeNum(shadowOffset.x, 3);
  const sy = safeNum(shadowOffset.y, 3);

  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    if (opts.shadow || opts.highlight) {
      // Exact 3-layer nested clip shading:
      // 1. Fill full clipped shape with opts.shadow (if provided), then narrow clip
      //    shifted by (-shadowOffset) leaving a crisp bottom-right shadow crescent.
      // 2. Fill remaining shape with opts.highlight (if provided), then narrow clip
      //    shifted by (-lightOffset) leaving a crisp top-left highlight crescent.
      // 3. Fill the main ~80-85% body interior cleanly with opts.fill.
      ctx.save();
      try {
        tracePath(ctx);
        ctx.clip();

        if (opts.shadow) {
          tracePath(ctx);
          ctx.fillStyle = opts.shadow;
          ctx.fill();

          ctx.translate(-sx, -sy);
          tracePath(ctx);
          ctx.clip();
          ctx.translate(sx, sy);
        }

        if (opts.highlight) {
          tracePath(ctx);
          ctx.fillStyle = opts.highlight;
          ctx.fill();

          ctx.translate(-lx, -ly);
          tracePath(ctx);
          ctx.clip();
          ctx.translate(lx, ly);
        }

        tracePath(ctx);
        ctx.fillStyle = opts.fill;
        ctx.fill();
      } finally {
        ctx.restore();
      }
    } else {
      tracePath(ctx);
      ctx.fillStyle = opts.fill;
      ctx.fill();
    }

    if (lineWidth > 0) {
      tracePath(ctx);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  } finally {
    ctx.restore();
  }
}

export function drawShadowEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  alpha = 0.24,
): void {
  ctx.save();
  try {
    ctx.globalAlpha = clampAlpha(alpha);
    traceEllipsePath(ctx, cx, cy, rx, ry);
    ctx.fillStyle = INK_DEEP;
    ctx.fill();
  } finally {
    ctx.restore();
  }
}

export function drawChromeBevel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  opts?: {
    base?: string;
    highlight?: string;
    shadow?: string;
    ribs?: number;
    lineWidth?: number;
  },
): void {
  const base = opts?.base ?? '#D9E2E6';
  const highlight = opts?.highlight ?? '#FFFFFF';
  const shadow = opts?.shadow ?? '#8E9DA6';
  const ribs = opts?.ribs ?? 2;
  const lineWidth = opts?.lineWidth ?? 2;

  drawInkedRoundedRect(ctx, x, y, w, h, radius, {
    fill: base,
    highlight,
    shadow,
    highlightHeight: Math.min(7, h * 0.28),
    shadowHeight: Math.min(7, h * 0.28),
    lineWidth,
  });

  if (ribs > 0 && h >= 10) {
    ctx.save();
    try {
      ctx.strokeStyle = shadow;
      ctx.lineWidth = 1.25;
      for (let i = 1; i <= ribs; i++) {
        const ry = y + (h * i) / (ribs + 1);
        ctx.beginPath();
        ctx.moveTo(x + Math.max(4, radius), ry);
        ctx.lineTo(x + w - Math.max(4, radius), ry);
        ctx.stroke();
      }
    } finally {
      ctx.restore();
    }
  }
}

export function drawNeonGlow(
  ctx: CanvasRenderingContext2D,
  tracePath: (c: CanvasRenderingContext2D) => void,
  opts: {
    glowColor: string;
    coreColor: string;
    outerWidth: number;
    innerWidth: number;
    pulseAlpha?: number;
  },
): void {
  const pulse = clamp(opts.pulseAlpha ?? 0.35, 0.05, 1);
  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Soft wide halo
    ctx.globalAlpha = clampAlpha(pulse);
    ctx.strokeStyle = opts.glowColor;
    ctx.lineWidth = Math.max(1, safeNum(opts.outerWidth, 8));
    tracePath(ctx);
    ctx.stroke();

    // Mid neon tube
    ctx.globalAlpha = clampAlpha(pulse + 0.45);
    ctx.strokeStyle = opts.coreColor;
    ctx.lineWidth = Math.max(1, safeNum(opts.innerWidth, 3) + 1.5);
    tracePath(ctx);
    ctx.stroke();

    // Hot white-tinted center filament
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = '#FFFDF7';
    ctx.lineWidth = Math.max(0.8, safeNum(opts.innerWidth, 3) * 0.45);
    tracePath(ctx);
    ctx.stroke();
  } finally {
    ctx.restore();
  }
}

export function traceStarPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  points = 5,
  rotation = -Math.PI / 2,
): void {
  const sx = safeNum(cx);
  const sy = safeNum(cy);
  const outer = Math.max(0.5, safeNum(outerR, 6));
  const inner = Math.max(0.25, safeNum(innerR, outer * 0.45));
  const count = Math.max(3, Math.floor(points));

  ctx.beginPath();
  for (let i = 0; i < count * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const angle = rotation + (i * Math.PI) / count;
    const px = sx + Math.cos(angle) * r;
    const py = sy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/**
 * Draws the canonical 5-shape colorblind & Shift-14 monochrome geometric badge:
 * red ◆ diamond | blue ● circle | green ▲ triangle | yellow ★ star | purple ■ square
 */
export function drawColorblindBadge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  color: SeatColor,
  radius: number,
  opts?: {
    style?: 'full' | 'subtle' | 'stitched';
    monochrome?: boolean;
  },
): void {
  const style = opts?.style ?? 'full';
  const monochrome = opts?.monochrome ?? false;
  const r = Math.max(3, safeNum(radius, 7));
  const sx = safeNum(cx);
  const sy = safeNum(cy);
  const token = SEAT_COLOR_TOKENS[color];

  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    if (style === 'full') {
      // High-contrast cream disc ensures legibility both in full color & grayscale
      ctx.beginPath();
      ctx.arc(sx, sy, r + 2.5, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFDF7';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    const shapeR = style === 'full' ? r * 0.78 : r * 0.75;
    ctx.beginPath();
    switch (token.shape) {
      case 'diamond': {
        ctx.moveTo(sx, sy - shapeR);
        ctx.lineTo(sx + shapeR * 0.88, sy);
        ctx.lineTo(sx, sy + shapeR);
        ctx.lineTo(sx - shapeR * 0.88, sy);
        ctx.closePath();
        break;
      }
      case 'circle': {
        ctx.arc(sx, sy, shapeR * 0.82, 0, Math.PI * 2);
        break;
      }
      case 'triangle': {
        ctx.moveTo(sx, sy - shapeR * 0.92);
        ctx.lineTo(sx + shapeR * 0.92, sy + shapeR * 0.78);
        ctx.lineTo(sx - shapeR * 0.92, sy + shapeR * 0.78);
        ctx.closePath();
        break;
      }
      case 'star': {
        traceStarPath(ctx, sx, sy, shapeR * 1.02, shapeR * 0.45, 5);
        break;
      }
      case 'square': {
        const side = shapeR * 1.38;
        ctx.rect(sx - side / 2, sy - side / 2, side, side);
        break;
      }
    }

    if (style === 'stitched') {
      ctx.fillStyle = '#fffdf3';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.9;
      ctx.stroke();
    } else if (style === 'full') {
      ctx.fillStyle = monochrome ? INK_DEEP : token.fill;
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.25;
      ctx.stroke();
    } else {
      ctx.globalAlpha = 0.48;
      ctx.fillStyle = '#FFFDF7';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  } finally {
    ctx.restore();
  }
}

export function drawRadialTimerRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  progress: number,
  opts: {
    fillColor: string;
    trackColor?: string;
    strokeColor?: string;
    lineWidth?: number;
  },
): void {
  const sx = safeNum(cx);
  const sy = safeNum(cy);
  const r = Math.max(3, safeNum(radius, 12));
  const p = clamp(progress, 0, 1);
  const lineWidth = Math.max(1.5, safeNum(opts.lineWidth ?? 4, 4));
  const trackColor = opts.trackColor ?? 'rgba(31, 20, 16, 0.55)';
  const strokeColor = opts.strokeColor ?? INK_PRIMARY;

  ctx.save();
  try {
    ctx.lineCap = 'round';

    // Crisp outer ink backing
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = lineWidth + 2.5;
    ctx.stroke();

    // Recessed track
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.strokeStyle = trackColor;
    ctx.lineWidth = lineWidth;
    ctx.stroke();

    // Active sweep arc clockwise from 12 o'clock
    if (p > 0.005) {
      ctx.beginPath();
      ctx.arc(sx, sy, r, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2);
      ctx.strokeStyle = opts.fillColor;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  } finally {
    ctx.restore();
  }
}

export function drawSteamWisps(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  timeMs: number,
  count = 2,
  scale = 1,
): void {
  const t = safeNum(timeMs) * 0.003;
  ctx.save();
  try {
    ctx.strokeStyle = 'rgba(255, 253, 247, 0.78)';
    ctx.lineWidth = Math.max(1.2, 1.7 * scale);
    ctx.lineCap = 'round';
    for (let i = 0; i < count; i++) {
      const phase = posMod1(t + i * 0.55);
      const xOff = (i - (count - 1) / 2) * 7 * scale;
      const baseY = cy - phase * 10 * scale;
      ctx.globalAlpha = clampAlpha(Math.sin(phase * Math.PI) * 0.85);
      ctx.beginPath();
      ctx.moveTo(cx + xOff, baseY);
      ctx.quadraticCurveTo(
        cx + xOff + Math.sin(t * 4 + i * 2) * 3.5 * scale,
        baseY - 5 * scale,
        cx + xOff - Math.sin(t * 4 + i * 2) * 2.5 * scale,
        baseY - 10 * scale,
      );
      ctx.stroke();
    }
  } finally {
    ctx.restore();
  }
}

// ============================================================================
// Shared Coffee Mug & All 16 Frozen Venue Dishes (Layer 0 — Zero Cycles!)
// ============================================================================

export function drawCoffeeMug(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale = 1,
  opts?: { timeMs?: number; steam?: boolean; empty?: boolean },
): void {
  const sx = safeNum(cx);
  const sy = safeNum(cy);
  const s = Math.max(0.2, safeNum(scale, 1));
  const empty = opts?.empty ?? false;
  if (!empty && sprite(ctx, 'props', 10, sx, sy, s * 26)) {
    if (opts?.steam) drawSteamWisps(ctx, sx, sy - 9 * s, opts.timeMs ?? 0, 2, s * .85);
    return;
  }

  ctx.save();
  try {
    ctx.translate(sx, sy);
    ctx.scale(s, s);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // D-handle
    ctx.beginPath();
    ctx.arc(6.5, 0, 4.2, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 3.4;
    ctx.stroke();
    ctx.strokeStyle = '#FFFDF7';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Cream ceramic mug body
    drawInkedRoundedRect(ctx, -7, -6.5, 14, 14, 3, {
      fill: '#FFFDF7',
      highlight: '#FFFFFF',
      shadow: '#E2DDD5',
      lineWidth: 2,
    });

    // Classic teal diner stripe
    ctx.fillStyle = '#1FA2A8';
    ctx.fillRect(-5.6, 1.5, 11.2, 2.4);

    // Dark roast rim ellipse
    traceEllipsePath(ctx, 0, -5.8, 5.8, 2.3);
    ctx.fillStyle = empty ? '#D8D2C8' : '#4A2511';
    ctx.fill();
    ctx.strokeStyle = INK_PRIMARY;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    if (!empty) {
      // Crema glint
      ctx.beginPath();
      ctx.arc(-1.6, -6, 1.3, 0, Math.PI * 2);
      ctx.fillStyle = '#B87A4B';
      ctx.fill();
    }
  } finally {
    ctx.restore();
  }

  if (opts?.steam && !empty) {
    drawSteamWisps(ctx, sx, sy - 9 * s, opts.timeMs ?? 0, 2, s * 0.85);
  }
}

export interface DishIllustrationOptions {
  inHand?: boolean;
  /** Plate side nearest the guest, -1 on the left or 1 on the right. */
  fries?: number;
  withPlate?: boolean;
  biteStage?: 0 | 1 | 2 | 3;
  timeMs?: number;
  steam?: boolean;
}

/**
 * Draws unmistakable  inked cartoon food illustrations for ALL 16 frozen
 * recipes in src/data/recipes.ts + diner_coffee + silver cloche fallback.
 */
const dishCells = [
  'cheeseburger', 'pancakes', 'club_sandwich', 'cherry_pie',
  'clam_chowder', 'buttered_lobster', 'fish_and_chips', 'grilled_shrimp',
  'astro_burger', 'cosmic_ribs', 'saturn_rings', 'meteorite_sundae',
  'key_lime_tart', 'pretzel_bites', 'star_parfait', 'moon_donut',
];

const specialtyCells = [
  'trail_steak', 'fried_chicken', 'camp_chili', 'canyon_taco',
  'fondue', 'ski_dog', 'waffles', 'tomato_soup',
  'popcorn', 'star_slider', 'premiere_pizza', 'spaghetti',
  'apple_pie', 'forest_cake', 'pink_sundae', 'cookie',
];

export function drawFoodArt(ctx: CanvasRenderingContext2D, key: string, x: number, y: number, width: number) {
  const cell = specialtyCells.indexOf(key);
  return cell < 0 ? sprite(ctx, 'plates', dishCells.indexOf(key), x, y, width)
    : sprite(ctx, 'specialties', cell, x, y, width);
}

export function drawDishIllustration(
  ctx: CanvasRenderingContext2D,
  dishId: string,
  cx: number,
  cy: number,
  scale = 1,
  opts?: DishIllustrationOptions,
): void {
  const sx = safeNum(cx);
  const sy = safeNum(cy);
  const s = Math.max(0.2, safeNum(scale, 1));
  const biteStage = opts?.biteStage ?? 0;
  const withPlate = opts?.withPlate ?? false;

  if (dishId === 'diner_coffee' || dishId === 'coffee_cup') {
    drawCoffeeMug(ctx, sx, sy, s, {
      timeMs: opts?.timeMs,
      steam: opts?.steam,
      empty: biteStage === 3,
    });
    return;
  }

  const key = DISHES[dishId]?.visualKey ?? dishId;

  ctx.save();
  try {
    ctx.translate(sx, sy);
    ctx.scale(s, s);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    if (withPlate) {
      traceEllipsePath(ctx, 0, 2.5, 16.5, 11.2);
      ctx.fillStyle = '#FFFDF7';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      traceEllipsePath(ctx, 0, 2.2, 12.2, 7.6);
      ctx.strokeStyle = '#DCE4E8';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Stage 3 = crumbs & sauce smudges left on the plate
    if (biteStage === 3) {
      ctx.fillStyle = '#C99B63';
      for (const [dx, dy, r] of [
        [-5, 2, 1.8],
        [2, 4, 1.5],
        [6, 0, 1.3],
        [-1, -1, 1.2],
      ]) {
        ctx.beginPath();
        ctx.arc(dx, dy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = '#A86238';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-6, 3);
      ctx.quadraticCurveTo(0, 0, 5, 3);
      ctx.stroke();
      return;
    }

    if (opts?.fries) {
      for (let i = 0; i < 4 - biteStage; i++) {
        const x = (12 - i * 3) * opts.fries;
        const y = 4 + (i % 2) * 2;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (i * 2 - 3) * opts.fries, y - 10);
        ctx.lineWidth = 4.4;
        ctx.strokeStyle = '#7d361d';
        ctx.stroke();
        ctx.lineWidth = 2.55;
        ctx.strokeStyle = '#ffcf49';
        ctx.stroke();
      }
    }
    if (opts?.inHand) return;

    // Bite scaling for stages 1 (75%) and 2 (45%)
    const foodScale = biteStage === 1 ? 0.78 : biteStage === 2 ? 0.54 : 1;
    ctx.save();
    try {
      ctx.scale(foodScale, foodScale);

      if (!drawFoodArt(ctx, key, 0, -4, 35)) switch (key) {
    case 'cheeseburger': {
      // Golden fries peeking at right
      ctx.fillStyle = '#FFD166';
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.3;
      for (const [fx, fy, fh] of [
        [8, -5, 8],
        [10.5, -3.5, 7],
        [6, -2.5, 6.5],
      ]) {
        ctx.fillRect(fx, fy, 2.3, fh);
        ctx.strokeRect(fx, fy, 2.3, fh);
      }
      // Bottom bun
      drawInkedRoundedRect(ctx, -10, 1.5, 17, 5, 2.5, {
        fill: '#D98B32',
        lineWidth: 1.8,
      });
      // Patty
      drawInkedRoundedRect(ctx, -10.5, -1.5, 18, 4.5, 2, {
        fill: '#6D3B22',
        lineWidth: 1.8,
      });
      // Cheddar triangle
      ctx.beginPath();
      ctx.moveTo(-9, -1);
      ctx.lineTo(6, -1);
      ctx.lineTo(-1, 3.8);
      ctx.closePath();
      ctx.fillStyle = '#FFC107';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      // Green lettuce ruffle + tomato peek
      ctx.fillStyle = '#4CAF50';
      ctx.fillRect(-10, -3.5, 17, 2.3);
      ctx.fillStyle = '#E63946';
      ctx.fillRect(-6, -4.5, 9, 1.8);
      // Sesame top dome bun
      ctx.beginPath();
      ctx.arc(-1.5, -3, 8.8, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = '#E59A3A';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.9;
      ctx.stroke();
      ctx.fillStyle = '#FFF8DC';
      for (const [sx2, sy2] of [
        [-4.5, -7.2],
        [-1.2, -8.5],
        [2.2, -6.8],
      ]) {
        ctx.beginPath();
        ctx.arc(sx2, sy2, 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'pancakes': {
      for (let layer = 0; layer < 3; layer++) {
        const ly = 4 - layer * 3.8;
        traceEllipsePath(ctx, 0, ly, 11.2, 4.4);
        ctx.fillStyle = layer === 2 ? '#F5C77E' : '#DF9B47';
        ctx.fill();
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 1.7;
        ctx.stroke();
      }
      // Dripping maple syrup
      ctx.beginPath();
      ctx.moveTo(-5, -4);
      ctx.quadraticCurveTo(0, -6.5, 5, -3.5);
      ctx.lineTo(4.2, 3.5);
      ctx.quadraticCurveTo(2.5, 5.5, 1.5, 2.2);
      ctx.lineTo(-1, 4.5);
      ctx.quadraticCurveTo(-3, 5.5, -3.8, 1);
      ctx.closePath();
      ctx.fillStyle = '#9E4B14';
      ctx.fill();
      // Butter square
      drawInkedRoundedRect(ctx, -3, -7.8, 6, 4.2, 1, {
        fill: '#FFE066',
        lineWidth: 1.4,
      });
      break;
    }

    case 'club_sandwich': {
      // Back triangle half
      ctx.beginPath();
      ctx.moveTo(-10, 4);
      ctx.lineTo(4, -8);
      ctx.lineTo(10, 4);
      ctx.closePath();
      ctx.fillStyle = '#E8BE7D';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Front triangle half showing fillings
      ctx.beginPath();
      ctx.moveTo(-11, 5.5);
      ctx.lineTo(-1, -5.5);
      ctx.lineTo(7, 5.5);
      ctx.closePath();
      ctx.fillStyle = '#FFF5DE';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Tomato & lettuce stripe
      ctx.strokeStyle = '#E63946';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-7, 2.2);
      ctx.lineTo(3.5, 2.2);
      ctx.stroke();
      ctx.strokeStyle = '#4CAF50';
      ctx.beginPath();
      ctx.moveTo(-5.5, 0);
      ctx.lineTo(2, 0);
      ctx.stroke();

      // Toothpick & olive
      ctx.strokeStyle = '#D4A373';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-1, -5);
      ctx.lineTo(-1, -11);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-1, -10.2, 2.3, 0, Math.PI * 2);
      ctx.fillStyle = '#6A994E';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      break;
    }

    case 'cherry_pie': {
      // Ruby cherry filling wedge
      ctx.beginPath();
      ctx.moveTo(-10, 4);
      ctx.lineTo(10, 4);
      ctx.lineTo(8, -5.5);
      ctx.lineTo(-10, 0.5);
      ctx.closePath();
      ctx.fillStyle = '#C1121F';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      // Golden top crust
      ctx.beginPath();
      ctx.moveTo(-10.5, 0.5);
      ctx.lineTo(8.5, -6.5);
      ctx.lineTo(11, -1.5);
      ctx.lineTo(-9.5, 1.8);
      ctx.closePath();
      ctx.fillStyle = '#DFA355';
      ctx.fill();
      ctx.stroke();
      // Whipped cream & bright cherry
      ctx.beginPath();
      ctx.arc(1, -5.5, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFDF7';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(1.2, -8.3, 2, 0, Math.PI * 2);
      ctx.fillStyle = '#E63946';
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'clam_chowder': {
      // Ceramic soup bowl
      ctx.beginPath();
      ctx.arc(0, -1, 10.5, 0, Math.PI);
      ctx.closePath();
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.9;
      ctx.stroke();
      // Navy rim band
      ctx.strokeStyle = '#2A6F97';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-9, 2.5);
      ctx.quadraticCurveTo(0, 6.2, 9, 2.5);
      ctx.stroke();
      // Creamy chowder top
      traceEllipsePath(ctx, 0, -1.5, 10.5, 4.5);
      ctx.fillStyle = '#F8EDCE';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.7;
      ctx.stroke();
      // Herb flecks & crackers
      ctx.fillStyle = '#2EB85C';
      ctx.fillRect(-4, -2.5, 2, 1.5);
      ctx.fillRect(3, -1, 2, 1.5);
      ctx.fillStyle = '#E5B25D';
      ctx.beginPath();
      ctx.arc(-1, -1.2, 1.9, 0, Math.PI * 2);
      ctx.arc(4.2, -2.4, 1.7, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'buttered_lobster': {
      // Tail fan
      ctx.beginPath();
      ctx.moveTo(-11, 1);
      ctx.lineTo(-14.5, -3.5);
      ctx.lineTo(-13, 5);
      ctx.closePath();
      ctx.fillStyle = '#E64A2E';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      // Lobster body
      traceEllipsePath(ctx, -1, 0, 9.8, 4.6);
      ctx.fillStyle = '#E64A2E';
      ctx.fill();
      ctx.stroke();
      // Highlight stripe
      traceEllipsePath(ctx, -1.5, -1.3, 6.2, 1.6);
      ctx.fillStyle = '#FF7A59';
      ctx.fill();
      // Twin curved claws
      for (const cyOff of [-5.2, 5.2]) {
        traceEllipsePath(ctx, 8.2, cyOff * 0.72, 4.3, 2.5);
        ctx.fillStyle = '#E64A2E';
        ctx.fill();
        ctx.stroke();
      }
      // Lemon wedge
      ctx.beginPath();
      ctx.arc(-4, 5.5, 3.6, 0, Math.PI);
      ctx.closePath();
      ctx.fillStyle = '#FFE066';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      break;
    }

    case 'fish_and_chips': {
      // Red/white checkered paper corner
      drawInkedRoundedRect(ctx, -10.5, -4, 21, 10, 3, {
        fill: '#FFFDF7',
        lineWidth: 1.5,
      });
      ctx.fillStyle = '#E63946';
      ctx.fillRect(-9, 1, 4, 3.5);
      ctx.fillRect(-1, 1, 4, 3.5);
      ctx.fillRect(6, 1, 3.5, 3.5);
      // Crispy golden fish fillets
      for (const [fx, fy, rot] of [
        [-2.5, -1.5, -0.25],
        [2.5, 0.5, 0.2],
      ]) {
        ctx.save();
        try {
          ctx.translate(fx, fy);
          ctx.rotate(rot);
          traceEllipsePath(ctx, 0, 0, 8, 3.6);
          ctx.fillStyle = '#D98C34';
          ctx.fill();
          ctx.strokeStyle = INK_PRIMARY;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          traceEllipsePath(ctx, -1, -1, 4.5, 1.2);
          ctx.fillStyle = '#F2B857';
          ctx.fill();
        } finally {
          ctx.restore();
        }
      }
      // Tartar cup
      ctx.beginPath();
      ctx.arc(8, -4.5, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#E8F8F5';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      break;
    }

    case 'grilled_shrimp': {
      // Crisp lettuce bed
      traceEllipsePath(ctx, 0, 2, 10.5, 5.2);
      ctx.fillStyle = '#4CAF50';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      // 3 curved coral shrimp
      for (const [sx2, sy2] of [
        [-5.2, -0.5],
        [0, -2],
        [5.2, 0],
      ]) {
        ctx.beginPath();
        ctx.arc(sx2, sy2, 4.2, -Math.PI * 0.85, Math.PI * 0.45);
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 5.4;
        ctx.stroke();
        ctx.strokeStyle = '#FF7F66';
        ctx.lineWidth = 3.2;
        ctx.stroke();
      }
      // Lemon slice
      ctx.beginPath();
      ctx.arc(7.5, 4.5, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#FFE066';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      break;
    }

    case 'astro_burger': {
      // Double-decker cosmic burger
      drawInkedRoundedRect(ctx, -9.5, 2, 19, 4.5, 2, {
        fill: '#E59A3A',
        lineWidth: 1.7,
      });
      drawInkedRoundedRect(ctx, -10, -1, 20, 3.8, 1.5, {
        fill: '#5D2E1A',
        lineWidth: 1.6,
      });
      // Purple cosmic slaw
      ctx.fillStyle = '#9B4DCA';
      ctx.fillRect(-9.5, -3.5, 19, 2.8);
      // Second patty + gold cheese
      drawInkedRoundedRect(ctx, -10, -6, 20, 3.2, 1.5, {
        fill: '#6D3B22',
        lineWidth: 1.5,
      });
      // Domed bun
      ctx.beginPath();
      ctx.arc(0, -6, 9, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = '#F2B55A';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      // Cyan atomic-star skewer
      ctx.strokeStyle = '#2EC4B6';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0, -13.5);
      ctx.lineTo(0, -8.5);
      ctx.stroke();
      traceStarPath(ctx, 0, -14.2, 4.2, 1.8, 5);
      ctx.fillStyle = '#72F5E8';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      break;
    }

    case 'cosmic_ribs': {
      // Bone tips peeking out
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 3.5;
      for (const bx of [-7, -2.3, 2.3, 7]) {
        ctx.beginPath();
        ctx.moveTo(bx, 1);
        ctx.lineTo(bx + 1, 7.5);
        ctx.stroke();
        ctx.strokeStyle = '#FFF8EB';
        ctx.lineWidth = 1.9;
        ctx.stroke();
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 3.5;
      }
      // Mahogany glazed rib slab
      drawInkedRoundedRect(ctx, -11, -6.5, 22, 10, 4, {
        fill: '#7B2D26',
        highlight: '#B54434',
        lineWidth: 1.9,
      });
      // Gold star garnish
      traceStarPath(ctx, 7, -6.2, 3.5, 1.5, 5);
      ctx.fillStyle = '#FFD166';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.1;
      ctx.stroke();
      break;
    }

    case 'saturn_rings': {
      // Tilted planetary onion-ring stack
      for (let i = 0; i < 3; i++) {
        traceEllipsePath(ctx, -1, 3.5 - i * 3.4, 9.5 - i * 1.4, 3.6);
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 4.6;
        ctx.stroke();
        ctx.strokeStyle = i === 2 ? '#FAD074' : '#E39B38';
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }
      // Saturn planetary halo
      ctx.save();
      try {
        ctx.rotate(-0.35);
        traceEllipsePath(ctx, 0, -1, 13.2, 3.1);
        ctx.strokeStyle = '#FFD166';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      } finally {
        ctx.restore();
      }
      // Red dipping cup
      ctx.beginPath();
      ctx.arc(9.5, 4, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#E63946';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      break;
    }

    case 'meteorite_sundae': {
      // Soda fountain glass
      ctx.beginPath();
      ctx.moveTo(-6, -2);
      ctx.lineTo(6, -2);
      ctx.lineTo(3.5, 7.5);
      ctx.lineTo(-3.5, 7.5);
      ctx.closePath();
      ctx.fillStyle = '#DDF4FF';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.7;
      ctx.stroke();
      // Chocolate & berry scoops
      ctx.beginPath();
      ctx.arc(-3, -4, 4.4, 0, Math.PI * 2);
      ctx.fillStyle = '#5E3A28';
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(3, -4, 4.4, 0, Math.PI * 2);
      ctx.fillStyle = '#9B4DCA';
      ctx.fill();
      ctx.stroke();
      // Whipped cream & cherry
      ctx.beginPath();
      ctx.arc(0, -7.8, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFDF7';
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -11, 2, 0, Math.PI * 2);
      ctx.fillStyle = '#E63946';
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'key_lime_tart': {
      // Scalloped graham crust
      traceEllipsePath(ctx, 0, 2, 10.5, 5.8);
      ctx.fillStyle = '#D99B4E';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      // Bright key lime filling
      traceEllipsePath(ctx, 0, 0.5, 8.2, 4.2);
      ctx.fillStyle = '#8CE046';
      ctx.fill();
      ctx.strokeStyle = '#559E23';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      // Piped cream tufts
      ctx.fillStyle = '#FFFDF7';
      for (const [mx, my] of [
        [-4, -0.5],
        [0, -2],
        [4, -0.5],
      ]) {
        ctx.beginPath();
        ctx.arc(mx, my, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = INK_PRIMARY;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
      break;
    }

    case 'pretzel_bites': {
      // Twisted golden-chestnut pretzel knot
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 5.4;
      ctx.beginPath();
      ctx.arc(-4.2, -1.5, 4.8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(4.2, -1.5, 4.8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#B86A35';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(-4.2, -1.5, 4.8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(4.2, -1.5, 4.8, 0, Math.PI * 2);
      ctx.stroke();
      // Coarse salt dots
      ctx.fillStyle = '#FFFFFF';
      for (const [px, py] of [
        [-6, -4],
        [-2, 2],
        [4, -5],
        [6, 1],
      ]) {
        ctx.fillRect(px, py, 1.7, 1.7);
      }
      break;
    }

    case 'star_parfait': {
      // Layered hourglass parfait glass
      ctx.beginPath();
      ctx.moveTo(-6, -7);
      ctx.lineTo(6, -7);
      ctx.lineTo(3.5, 7);
      ctx.lineTo(-3.5, 7);
      ctx.closePath();
      ctx.fillStyle = '#9B4DCA';
      ctx.fill();
      ctx.fillStyle = '#72EFDD';
      ctx.fillRect(-4.6, -2.5, 9.2, 3.6);
      ctx.fillStyle = '#FFF8E7';
      ctx.fillRect(-4.1, 1.4, 8.2, 3.2);
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.7;
      ctx.stroke();
      // Gold 5-point star topper
      traceStarPath(ctx, 0, -10, 4.4, 1.9, 5);
      ctx.fillStyle = '#FFD166';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      break;
    }

    case 'moon_donut': {
      // Golden donut base
      ctx.beginPath();
      ctx.arc(0, 0, 9.2, 0, Math.PI * 2);
      ctx.fillStyle = '#F2B56B';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.9;
      ctx.stroke();
      // Cosmic violet glaze
      ctx.beginPath();
      ctx.arc(0, -0.8, 8.1, 0, Math.PI * 2);
      ctx.fillStyle = '#7B5EA7';
      ctx.fill();
      // Donut hole
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFDF7';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      // Moon craters & star sprinkles
      ctx.fillStyle = '#C98AF0';
      ctx.beginPath();
      ctx.arc(-4.8, -3.2, 1.6, 0, Math.PI * 2);
      ctx.arc(5, 2.2, 1.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFDF7';
      ctx.fillRect(3.2, -5.2, 1.6, 1.6);
      ctx.fillRect(-5.2, 3.2, 1.6, 1.6);
      break;
    }

    default: {
      // Gleaming silver diner cloche fallback (never throws on unknown dishId)
      ctx.beginPath();
      ctx.arc(0, 2, 9.5, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = '#D9E2E6';
      ctx.fill();
      ctx.strokeStyle = INK_PRIMARY;
      ctx.lineWidth = 1.9;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -8.5, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.stroke();
      break;
    }
  }

    } finally {
      ctx.restore();
    }
  } finally {
    ctx.restore();
  }

  if (opts?.steam && biteStage < 3) {
    drawSteamWisps(ctx, sx, sy - 9 * s, opts.timeMs ?? 0, 2, s * 0.8);
  }
}
