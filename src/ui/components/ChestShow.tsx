import { useEffect, useRef } from 'react';
import { drawOpening, drawReveal, drawWaiting, REVEAL_ENDS, type ChestPlace, type ChestTier } from '../../renderer/chestArt';

export type ChestPhase = 'closed' | 'opening' | 'open';

/** One see-through canvas over the whole room, so the chest can leave its platform and take the stage. */
export function ChestShow({ phase, tier, ready }: { phase: ChestPhase; tier: ChestTier; ready: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current, ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    const start = performance.now();
    let ticket = 0, last = -Infinity;
    const frame = (now: number) => {
      const t = Math.max(0, now - start) / 1000;
      // The idle chest and its last few lights need no more than 30 pictures a second.
      if (!document.hidden && (phase === 'opening' || now - last >= 32)) {
        last = now;
        const box = canvas.getBoundingClientRect(), stage = canvas.parentElement!.querySelector('.dress-platform')!.getBoundingClientRect();
        // The room itself may still be growing into place, so work from its own size.
        const width = canvas.offsetWidth, height = canvas.offsetHeight, zoom = box.width / width || 1;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
          canvas.width = Math.round(width * dpr);
          canvas.height = Math.round(height * dpr);
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, height);
        const wide = stage.width / zoom, tall = stage.height / zoom;
        const at: ChestPlace = {
          x: (stage.left - box.left) / zoom + wide / 2, y: (stage.top - box.top) / zoom + tall * .9,
          scale: Math.min(wide * .74 / 200, tall * .62 / 170),
        };
        if (phase === 'closed') drawWaiting(ctx, at, still.matches ? 1.4 : t, ready);
        else if (phase === 'opening') drawOpening(ctx, width, height, at, tier, t);
        else if (!still.matches) drawReveal(ctx, width, height, at, tier, t);
      }
      const lasting = tier === 'legendary' || tier === 'epic' || tier === 'rare';
      if (still.matches && t > .5) return;
      if (phase === 'closed' && !ready && t > .5) return;
      if (phase === 'open' && !lasting && t > REVEAL_ENDS) return;
      ticket = requestAnimationFrame(frame);
    };
    ticket = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(ticket);
  }, [phase, tier, ready]);
  return <canvas ref={ref} className="chest-show" aria-hidden="true" />;
}
