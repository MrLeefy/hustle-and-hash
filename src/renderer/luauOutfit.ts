import { SEAT_COLOR_TOKENS } from '../data/constants';
import type { SeatColor } from '../types';

// Draw once per party color in the same 256-unit space as the dress rig.
// The lei, sash and shoulder garlands carry the booth color. The coconut
// shells and two rows of cut leaves keep their natural colors.
export function drawLuauOutfit(ctx: CanvasRenderingContext2D, color: SeatColor, skin: string) {
  const { fill, highlight, shadow } = SEAT_COLOR_TOKENS[color];
  const ink = '#321320';
  const paint = (d: string, tone: string, width = 0, edge = ink) => {
    const path = new Path2D(d);
    ctx.fillStyle = tone;
    ctx.fill(path);
    if (width) {
      ctx.lineWidth = width;
      ctx.strokeStyle = edge;
      ctx.stroke(path);
    }
  };
  function flower(x: number, y: number, scale: number) {
    ctx.save();
    try {
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      for (let i = 0; i < 5; i++) {
        ctx.rotate(2 * Math.PI / 5);
        paint('M0 3 Q-19 -16 -7 -22 Q7 -29 10 -17 Q11 -9 0 3', fill, 3.5);
        paint('M-6 -15 Q-3 -25 5 -19 Q1 -18 -6 -9', highlight);
        paint('M0 3 L-4 -10 L3 -5 L6 -12 L5 0', shadow);
      }
      paint('M-6 0 A7 7 0 1 0 8 0 A7 7 0 1 0 -6 0', '#ffcc45', 3);
      paint('M-3 0 Q-2 -7 4 -4 L2 -1', '#fff8ce');
    } finally { ctx.restore(); }
  }
  function shell(x: number, y: number, scale: number) {
    ctx.save();
    try {
      ctx.translate(x, y);
      ctx.scale(scale, 1);
      paint('M-28 -4 Q-24 -24 -5 -24 Q21 -25 27 -5 Q31 20 5 23 Q-24 26 -28 -4', '#633226', 6);
      paint('M-25 -4 Q-21 -21 -5 -21 Q13 -22 21 -9 Q11 17 -12 12 Q-23 8 -25 -4', '#ad6234');
      paint('M-19 -10 Q-10 -23 6 -18 Q-9 -16 -16 -2 M-9 -5 Q1 -17 15 -13 Q2 -11 -9 3', '#f3ac63');
      paint('M-21 6 Q-6 16 12 7 Q3 17 -14 14 M-3 20 Q15 16 22 1 Q19 17 -3 20', '#401c21');
    } finally { ctx.restore(); }
  }
  ctx.save();
  try {
    ctx.scale(ctx.canvas.width / 256, ctx.canvas.height / 256);
    ctx.lineJoin = 'round';
    // Shoulder caps end at the same articulated cuffs as the short dress.
    paint('M56 44 Q112 16 165 26 Q212 25 218 78 L182 92 Q172 110 181 139 L90 143 Q103 112 80 89 L53 80Z', skin, 7);
    paint('M90 92 L175 94 L174 111 Q111 105 108 135 L98 135Z', '#bf5c3e');
    paint('M116 111 Q141 117 172 110 L173 131 L116 132Z', '#ffb577');
    paint('M88 60 Q139 76 190 56 L185 98 Q140 112 90 96Z', shadow, 6);
    paint('M87 37 Q109 51 110 80 L98 84 Q96 56 80 47Z M169 32 Q163 49 164 67 L177 72 L180 39Z', fill, 5);
    for (const [x,y] of [[76,53],[61,71],[194,48],[206,66]]) flower(x,y,.82);
    shell(168, 77, .9);
    shell(117, 80, 1.09);

    // Fan the skirt toward the hips, alternating the strand lengths and
    // leaving a clear gap above the knees.
    paint('M91 130 Q48 160 21 227 Q135 266 239 221 Q216 168 175 126Z', '#18564a', 8);
    for (const short of [false, true]) {
      const leaves = short ? 8 : 11;
      for (let i = 0; i < leaves; i++) {
        const t = 2 * i / (leaves - 1) - 1;
        const x = 133 + t * 39;
        const tip = 132 + (short ? 85 : 110) * t;
        const y = (short ? 205 : 251) - t * t * 23 - i % 2 * 9;
        const mid = (x + tip) / 2;
        const leaf = short ? ['#80bc31', '#56a736'] : ['#318348', '#61a937'];
        paint(`M${x-8} 135 Q${mid-19} 165 ${tip-10} ${y-5} L${tip+6} ${y} Q${mid+16} 163 ${x+8} 135Z`,
          leaf[i % 2], 4, '#203632');
        paint(`M${x} 143 Q${mid-13} 170 ${tip-6} ${y-10} Q${mid} 164 ${x+5} 143`, short ? '#d3eb64' : '#93cc47');
      }
    }
    paint('M91 120 Q130 131 179 117 L190 145 Q143 165 80 146Z', shadow, 7);
    paint('M94 124 Q137 134 177 121 L182 134 Q132 151 88 137Z', fill);
    paint('M107 128 Q144 135 176 125 Q145 140 107 134Z', highlight);
    paint('M95 139 Q70 146 52 190 L76 183 L83 201 Q89 168 109 149Z', fill, 6);
    flower(92, 138, 1.16);
    flower(118, 146, .7);
  } finally { ctx.restore(); }
}
