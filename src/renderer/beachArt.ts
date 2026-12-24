import type { BeachDebris } from '../types';
import { drawInkedRoundedRect, drawShadowEllipse, traceEllipsePath } from './palette';

const ink = '#39182c';

/** Same silhouettes for the swell, the floor and the guest's thought bubble. */
export function drawBeachFind(ctx: CanvasRenderingContext2D, kind: BeachDebris,
  x: number, y: number, clock: number, icon = false) {
  ctx.save();
  try {
    ctx.translate(x, y);
    ctx.lineCap = ctx.lineJoin = 'round';
    const fill = (color: string, line = 2.4) => {
      ctx.fillStyle = color;
      ctx.fill();
      if (line) { ctx.lineWidth = line; ctx.strokeStyle = ink; ctx.stroke(); }
    };
    const oval = (x: number, y: number, rx: number, ry: number, color: string, line = 0) => {
      traceEllipsePath(ctx, x, y, rx, ry);
      fill(color, line);
    };
    if (icon) ctx.scale(.63, .63);
    else drawShadowEllipse(ctx, 0, 10, 22, 6, .3);
    if (kind === 'fish') {
      // Two quick kicks and a rest. The tail flexes about the narrow tail stock.
      const phase = (clock + x * .013) % 2;
      const kick = !icon && phase < .68 ? Math.sin(phase * Math.PI / .34) : 0;
      ctx.translate(0, -Math.abs(kick) * 8);
      ctx.rotate(kick * .39 - .1);
      ctx.save();
      try {
        ctx.translate(-10, 0);
        ctx.rotate(kick * -.82);
        ctx.beginPath();
        ctx.moveTo(2, 0); ctx.quadraticCurveTo(-14, -17, -13, -7);
        ctx.lineTo(-11, 0); ctx.quadraticCurveTo(-16, 16, -7, 9); ctx.closePath();
        fill('#ff7741');
      } finally { ctx.restore(); }
      ctx.beginPath();
      ctx.moveTo(-6, -6); ctx.quadraticCurveTo(-5, -20, 9, -9); ctx.closePath();
      fill('#ef5631');
      oval(4, 0, 16, 11, '#ff8f29', 2.6);
      oval(5, 5, 11, 4, '#ffd86b');
      ctx.beginPath();
      ctx.moveTo(-3, -9); ctx.quadraticCurveTo(2, -2, -3, 9);
      ctx.lineTo(3, 10); ctx.quadraticCurveTo(7, 1, 3, -10); ctx.closePath();
      fill('#fff8e4', 1.4);
      oval(12, -2, 5.4, 6, '#fffceb', 1.6);
      oval(13, -2, 3.2, 4, ink);
      oval(14, -4, 1.3, 1.3, '#fff');
      oval(16, 5, 1.6, 1.8, ink);
      oval(-6, -4, 2, 1, '#fff4bd');
    } else if (kind === 'seaweed') {
      for (const [angle, h, color] of [[-1.02, 23, '#51b972'], [.86, 26, '#209278'], [-.25, 30, '#a5d442']] as const) {
        ctx.save();
        try {
          ctx.translate(0, 11);
          ctx.rotate(angle + .07 * Math.sin(clock * 3 + angle));
          ctx.beginPath();
          ctx.moveTo(0, 0); ctx.bezierCurveTo(-13, -10, -2, -13, -6, -h + 6);
          ctx.quadraticCurveTo(-9, -h - 5, 3, -h + 2);
          ctx.bezierCurveTo(11, -h + 7, 1, -15, 6, -10);
          ctx.quadraticCurveTo(9, -4, 0, 0);
          fill(color);
          ctx.beginPath(); ctx.moveTo(0, -4); ctx.quadraticCurveTo(-4, -11, 1, -h + 7);
          ctx.strokeStyle = '#e5fc8d'; ctx.lineWidth = 2; ctx.stroke();
        } finally { ctx.restore(); }
      }
      oval(-6, 9, 5, 4, '#f5a735', 1.8);
      oval(3, 11, 4, 3, '#ffcd4a', 1.8);
    } else {
      ctx.rotate(.99);
      drawInkedRoundedRect(ctx, -5, -21, 10, 17, 3, { fill: '#70e2e5', stroke: ink, lineWidth: 2.5 });
      drawInkedRoundedRect(ctx, -7, -20, 14, 6, 2, { fill: '#f77040', stroke: ink, lineWidth: 2 });
      drawInkedRoundedRect(ctx, -10, -8, 20, 28, 6, { fill: '#23b5c8', stroke: ink, lineWidth: 2.6 });
      drawInkedRoundedRect(ctx, -9, 0, 18, 12, 1, { fill: '#fff5bf', stroke: ink, lineWidth: 1.5 });
      oval(0, 6, 4, 4, '#fa5f36');
      oval(-5, -3, 2, 3, '#fff');
    }
  } finally { ctx.restore(); }
}
