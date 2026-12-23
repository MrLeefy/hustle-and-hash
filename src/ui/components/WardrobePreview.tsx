import { useCallback, useEffect, useRef } from 'react';
import { gearItem, styleItem } from '../../data';
import { hasFrontFit } from '../../renderer/frontHats';
import { artwork, dizzyPortraitStyle, drawDizzyHead } from '../../renderer/art';
import { drawWaitress } from '../../renderer/characterRenderer';
import { costume, drawTorso } from '../../renderer/costumes';
import { inkedParts } from '../../renderer/figures';
import { drawSkirt, hasFullSkirt } from '../../renderer/gownArt';
import { drawTrail, drawWings, sampleTrail } from '../../renderer/styleArt';
import { drawCape, shoeTrim } from '../../renderer/wardrobeArt';
import type { FacingDir, GearId, GownId, HairId, HatId, ShiftOutfit, StyleId, TrailId, WingsId } from '../../types';

type Context = CanvasRenderingContext2D;

function drawDress(ctx: Context, id: GownId | ShiftOutfit['uniform']) {
  const suit = costume(15, 'red', true, 0, id);
  if (!suit) return false;
  const full = hasFullSkirt(id as GownId);
  ctx.scale(full ? 1.24 : 1.42, full ? 1.24 : 1.42);
  ctx.translate(0, full ? 38.5 : 42);
  drawTorso(ctx, suit);
  for (const sleeve of [suit.left, suit.right]) {
    if (sleeve) ctx.drawImage(sleeve.image, -suit.width / 2, suit.top, suit.width, suit.height);
  }
  drawSkirt(ctx, id as GownId, 1.1, 0, false, 'front');
  return true;
}

const WIDE_WINGS = new Set<StyleId>(['wings_frost', 'wings_bat', 'wings_dragon', 'wings_butterfly', 'wings_headliner']);

function styleIcon(ctx: Context, id: StyleId) {
  const slot = styleItem(id)!.slot;
  if (slot === 'gown') return drawDress(ctx, id as GownId);
  if (slot === 'hair') {
    if (!artwork('dizzy')) return false;
    ctx.translate(0, 1);
    drawDizzyHead(ctx, 'none', 2, 64, .7, id as HairId);
  } else if (slot === 'wings') {
    const wide = WIDE_WINGS.has(id);
    ctx.scale(wide ? .7 : .84, wide ? .7 : .84);
    ctx.translate(0, wide ? 57 : 53);
    drawWings(ctx, id as WingsId, .5, false, false);
  } else {
    ctx.scale(1.12, 1.12);
    ctx.rotate(-.36);
    drawTrail(ctx, id as TrailId, sampleTrail(.4, 58, { x: 25, y: 7 }), .4);
  }
  return true;
}

// Render a single view from the same art caches used during a shift.
function icon(ctx: Context, id: GearId | StyleId | 'none') {
  ctx.setTransform(2, 0, 0, 2, 80, 80);
  ctx.clearRect(-40, -40, 80, 80);
  const style = styleItem(id);
  if (style) return styleIcon(ctx, style.id);
  const item = id === 'none' ? undefined : gearItem(id as GearId);
  if (!item || !('slot' in item)) {
    if (!artwork(id === 'none' ? 'dizzy' : 'wardrobe')) return false;
    drawDizzyHead(ctx, id as HatId, 2, 64, 0);
  } else if (item.slot === 'uniform') {
    return drawDress(ctx, item.id);
  } else if (item.slot === 'shoes') {
    const sheet = inkedParts(undefined, item.id);
    if (!sheet) return false;
    const n = sheet.height;
    ctx.rotate(-.24);
    ctx.scale(3.05, 3.05);
    for (const [x, y] of [[-5, -1], [-.6, 5]]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.drawImage(sheet, 2 * n, 0, n, n, -6.6, -6.85, 18, 11.4);
      shoeTrim(ctx, item.id, 2.4);
      ctx.restore();
    }
  } else {
    ctx.scale(1.17, 1.17);
    ctx.translate(0, 35);
    drawCape(ctx, item.id, 0, 0, false, false);
  }
  return true;
}

export function WardrobeIcon({id}: {id: GearId | StyleId | 'none'}) {
  return <ArtCanvas draw={useCallback((ctx: Context) => icon(ctx, id), [id])} />;
}

function ArtCanvas({ draw: paint }: { draw: (ctx: Context) => boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    let retry = 0;
    function draw() {
      ctx!.save();
      try {
        // Art can take many seconds on a phone connection. Keep waiting while the card is open.
        if (!paint(ctx!)) retry = window.setTimeout(draw, 120);
      } finally { ctx!.restore(); }
    }
    draw();
    return () => window.clearTimeout(retry);
  }, [paint]);
  return <canvas aria-hidden="true" ref={ref} width={160} height={160} />;
}

function HeadIcon({ hat, hair }: { hat: HatId; hair?: HairId }) {
  return <ArtCanvas draw={useCallback((ctx: Context) => {
    if (!artwork(hat === 'none' ? 'dizzy' : 'wardrobe')) return false;
    ctx.setTransform(2, 0, 0, 2, 80, 80);
    ctx.clearRect(-40, -40, 80, 80);
    drawDizzyHead(ctx, hat, 2, 64, 0, hair);
    return true;
  }, [hat, hair])} />;
}

// The fitted hats need the same composed head in the small UI portraits.
export function DizzyPortrait({ hat, hair, className }: { hat: HatId; hair?: HairId; className: string }) {
  const fitted = hasFrontFit(hat) || hair;
  return (
    <i className={className} data-speaker="waitress" aria-hidden="true"
      style={fitted ? { backgroundImage: 'none' } : dizzyPortraitStyle(hat)}>
      {fitted && <HeadIcon hat={hat} hair={hair} />}
    </i>
  );
}

export function WardrobePreview({hat, outfit, facing}: {
  hat: HatId; outfit: ShiftOutfit; facing: FacingDir;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let last = -Infinity;
    let ticket = 0;
    const frame = (ms: number) => {
      if (ms - last >= 33 && !document.hidden) {
        last = ms;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, 400, 500);
        ctx.setTransform(3.8, 0, 0, 3.8, 200, 394);
        // She stands still in the mirror, so a sample trail curls in behind her.
        const time = motion.matches ? .4 : ms / 1000;
        const trail = outfit.style?.trail;
        if (trail) {
          ctx.save();
          if (facing === 'left') ctx.scale(-1, 1);
          drawTrail(ctx, trail, sampleTrail(time, 62, { x: 8, y: 12 }), time);
          ctx.restore();
        }
        drawWaitress(ctx, {
          pos: {x: 0, y: 0}, vel: {x: 0, y: 0}, speed: 0, animState: 'idle',
          facing, maxHands: 2, hands: [], queue: [], currentTask: null,
          waypoints: [], taskTimer: 0, animTimer: 0, vaultProgress: 0,
          isVaulting: false, shoeTier: 0, equippedHat: hat, outfit,
        }, motion.matches ? 0 : ms / 1000, 'portrait');
      }
      ticket = requestAnimationFrame(frame);
    };
    frame(performance.now());
    return () => cancelAnimationFrame(ticket);
  }, [hat, outfit, facing]);
  return <canvas ref={ref} aria-hidden="true" width={400} height={500} />;
}
