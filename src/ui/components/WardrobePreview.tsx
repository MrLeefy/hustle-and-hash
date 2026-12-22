import { useEffect, useRef } from 'react';
import { gearItem } from '../../data';
import { hasFrontFit } from '../../renderer/frontHats';
import { artwork, dizzyPortraitStyle, drawDizzyHead } from '../../renderer/art';
import { drawWaitress } from '../../renderer/characterRenderer';
import { costume, drawTorso } from '../../renderer/costumes';
import { inkedParts } from '../../renderer/figures';
import { drawCape, shoeTrim } from '../../renderer/wardrobeArt';
import type { FacingDir, GearId, HatId, ShiftOutfit } from '../../types';

type Context = CanvasRenderingContext2D;

// Render a single view from the same art caches used during a shift.
function icon(ctx: Context, id: GearId | 'none') {
  const item = id === 'none' ? undefined : gearItem(id);
  ctx.setTransform(2, 0, 0, 2, 80, 80);
  ctx.clearRect(-40, -40, 80, 80);
  if (!item || !('slot' in item)) {
    if (!artwork(id === 'none' ? 'dizzy' : 'wardrobe')) return false;
    drawDizzyHead(ctx, id as HatId, 2, 64, 0);
  } else if (item.slot === 'uniform') {
    const suit = costume(15, 'red', true, 0, item.id);
    if (!suit) return false;
    ctx.scale(1.42, 1.42);
    ctx.translate(0, 42);
    drawTorso(ctx, suit);
    for (const sleeve of [suit.left, suit.right]) {
      if (sleeve) ctx.drawImage(sleeve.image, -suit.width / 2, suit.top, suit.width, suit.height);
    }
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

export function WardrobeIcon({id}: {id: GearId | 'none'}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    let retry = 0;
    function draw() {
      ctx!.save();
      try {
        // Art can take many seconds on a phone connection. Keep waiting while the card is open.
        if (!icon(ctx!, id)) retry = window.setTimeout(draw, 120);
      } finally { ctx!.restore(); }
    }
    draw();
    return () => window.clearTimeout(retry);
  }, [id]);
  return <canvas aria-hidden="true" ref={ref} width={160} height={160} />;
}

// The fitted hats need the same composed head in the small UI portraits.
export function DizzyPortrait({ hat, className }: { hat: HatId; className: string }) {
  const fitted = hasFrontFit(hat);
  return (
    <i className={className} data-speaker="waitress" aria-hidden="true"
      style={fitted ? { backgroundImage: 'none' } : dizzyPortraitStyle(hat)}>
      {fitted && <WardrobeIcon id={hat} />}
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
