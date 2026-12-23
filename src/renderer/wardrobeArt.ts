import type { GownId, OutfitSlots } from '../types';

type Cape = NonNullable<OutfitSlots['cape']>;
type Uniform = NonNullable<OutfitSlots['uniform']> | GownId;
type Shoes = NonNullable<OutfitSlots['shoes']>;
type RGB = readonly [number, number, number];
type Context = CanvasRenderingContext2D;

// Reuse the rig's original ink, shadow boundaries and cutouts. These
// swatches are only applied while a garment or shoe atlas is first baked.
const fabric: Record<Uniform, [RGB, RGB]> = {
  cherry: [[214, 29, 58], [48, 39, 89]],
  mint: [[23, 165, 145], [233, 49, 85]],
  lemon: [[251, 164, 28], [39, 126, 153]],
  bluebell: [[49, 100, 210], [252, 160, 26]],
  luau: [[244, 80, 93], [0, 141, 124]],
  midnight: [[49, 48, 102], [255, 181, 45]],
  checkers: [[184, 24, 66], [63, 211, 192]],
  plumeria: [[7, 122, 121], [255, 113, 84]],
  stardust: [[91, 55, 179], [76, 224, 246]],
  rodeo: [[128, 53, 42], [255, 179, 58]],
  snowdrop: [[44, 138, 196], [169, 39, 86]],
  marquee: [[51, 32, 62], [255, 196, 66]],
  gown_emerald: [[4, 128, 82], [255, 196, 66]],
  gown_galaxy: [[8, 24, 86], [120, 232, 255]],
  gown_gold: [[255, 188, 34], [214, 28, 66]],
  gown_strawberry: [[222, 26, 48], [62, 158, 70]],
  gown_candy: [[255, 120, 168], [72, 200, 190]],
  gown_peacock: [[6, 112, 124], [255, 196, 66]],
  gown_moonlight: [[150, 170, 220], [92, 110, 178]],
  gown_sweetheart: [[224, 44, 92], [255, 246, 240]],
  gown_headliner: [[46, 36, 60], [255, 112, 62]],
};

const soles: Record<Shoes, RGB> = {
  sprinters: [240, 59, 161], rainboots: [248, 171, 18], gumdrops: [85, 187, 95],
  sundaes: [90, 52, 156], lagoon: [13, 155, 195], comets: [36, 48, 92],
};

function dye(d: Uint8ClampedArray, i: number, rgb: RGB, value: number) {
  for (let k = 0; k < 3; k++) {
    const bright = Math.max(0, value - 1);
    d[i+k] = rgb[k] * Math.min(1, value) + (255 - rgb[k]) * bright;
  }
}

export function tailorUniform(paint: Context, id: Uniform) {
  const n = paint.canvas.width;
  const image = paint.getImageData(0, 0, n, n);
  const d = image.data;
  const [cloth, trim] = fabric[id];
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i+1], b = d[i+2];
    if (d[i+3] < 25 || r < 66 || r - g < 44) continue;
    if (b < r * .44 && g < r * .53) {
      dye(d, i, trim, r / 247);
    } else if (b > g * 1.8 && b > r * .45) {
      const x = i / 4 % n;
      const y = Math.floor(i / 4 / n);
      // Pattern repeats follow the flared hem. Keep the dark seam ink.
      const a = (x - n / 2) / (n * (.78 + y / n * .38));
      const v = y / n - .09 * Math.cos(a * 4);
      const dx = Math.abs(a * 9 - Math.round(a * 9));
      const dy = Math.abs(v * 9 - Math.round(v * 9));
      const motif = id === 'cherry' ? dx * dx + dy * dy < .022 :
        id === 'mint' ? dx < .052 && y > n * .53 :
        id === 'lemon' ? dx < .075 || dy < .075 :
        id === 'bluebell' ? dy < .16 && v > .68 :
        id === 'luau' ? (dx < .11 && dy < .31) || (dy < .11 && dx < .31) :
        id === 'checkers' ? (Math.floor(a * 12) + Math.floor(v * 12)) % 2 === 0 && v > .61 :
        id === 'plumeria' ? Math.abs(Math.hypot(dx, dy) - .17) < .07 :
        id === 'stardust' ? dx * dy < .016 && dx + dy < .39 :
        id === 'rodeo' ? Math.abs(dy - dx * .55) < .055 && v > .53 :
        id === 'snowdrop' ? (Math.min(dx, dy) < .05 || Math.abs(dx-dy) < .045) && dx + dy < .32 :
        id === 'marquee' ? Math.abs(dx + dy - .23) < .065 :
        id === 'gown_emerald' ? v > .6 && Math.abs(dx + dy - .3) < .05 :
        id === 'gown_gold' || id === 'gown_moonlight' ? Math.hypot(dx, dy) < .09 :
        id === 'gown_strawberry' ? Math.hypot(dx * 1.7, dy) < .17 :
        id === 'gown_candy' ? Math.abs(Math.sin(a * 24)) > .72 :
        id === 'gown_sweetheart' ? Math.hypot(dx, dy) < .13 :
        id === 'gown_headliner' ? Math.abs(dx - .25) < .045 :
        id === 'gown_peacock' ? Math.abs(Math.hypot(dx, dy) - .2) < .06 :
        id === 'gown_galaxy' ? (Math.sin(Math.floor(x / n * 96) * 12.9 + Math.floor(y / n * 96) * 78.2) * 43758.5 % 1 + 1) % 1 > .965 :
        dx + dy < .18;
      const light = .19 + (r * .96 - 36) / 118;
      // Nebula clouds drift from collar to hem on the galaxy gown.
      const cloud = id === 'gown_galaxy' ? .5 + .5 * Math.sin(a * 7 + Math.sin(v * 8) * 1.6) : 0;
      const dyed: RGB = cloud ? [cloth[0] + 218 * cloud ** 2, cloth[1] + 24 * cloud, cloth[2] + 82 * cloud] : cloth;
      const inTrim = id === 'midnight' || id === 'marquee' || id === 'stardust' || id === 'gown_emerald' || id === 'gown_peacock' || id === 'gown_headliner';
      dye(d, i, motif && r > 92 ? (inTrim ? trim : [255,241,189]) : dyed, light);
    }
  }
  paint.putImageData(image, 0, 0);
}

export function tailorShoes(paint: Context, id: Shoes, n: number) {
  const image = paint.getImageData(0, 0, n * 4, n);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i+1], b = d[i+2];
    if (!d[i+3]) continue;
    const roller = i / 4 % image.width >= 3 * n;
    if (roller ? g > r * 1.4 && b > r && g > 55 : r > 86 && g < r * .53 && b < r * .71) {
      dye(d, i, soles[id], roller ? g / 148 : r / 210);
    }
  }
  paint.putImageData(image, 0, 0);
}

export function shoeTrim(ctx: Context, id: Shoes, toe: number) {
  const boot = id === 'rainboots' || id === 'comets';
  const accent = boot ? '#ffdc57' : id === 'lagoon' ? '#84f9ee' : '#fff6d4';
  ctx.fillStyle = boot ? id === 'rainboots' ? '#eda21e' : '#252448' : accent;
  ctx.strokeStyle = '#381727';
  ctx.lineWidth = .9;
  if (boot) {
    ctx.beginPath();
    ctx.moveTo(-3.7, -4.6);
    ctx.quadraticCurveTo(-3.2, -7, -4.1, -10.4);
    ctx.quadraticCurveTo(0, -11.6, 4.1, -10.4);
    ctx.quadraticCurveTo(3.2, -7.3, 3.7, -4.6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = id === 'comets' ? '#fc6471' : '#fff2bd';
    ctx.beginPath();
    ctx.moveTo(-3.5, -10);
    ctx.quadraticCurveTo(0, -9.2, 3.5, -10);
    ctx.lineTo(3.3, -8.4);
    ctx.quadraticCurveTo(0, -7.6, -3.3, -8.4);
    ctx.fill();
    ctx.fillRect(-2.6, -7, 1.2, 1.9);
  }
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(toe - 2.3, -3.3);
  ctx.lineTo(toe, -2);
  ctx.lineTo(toe + 2.2, -4.3);
  ctx.stroke();
}

const silks: Record<Cape, [string,string,string,string]> = {
  picnic: ['#df3845','#8f193e','#ff8a67','#fff2c4'],
  rainbow: ['#954abf','#542861','#d486e8','#ffc758'],
  satin: ['#af153c','#63153b','#f34c53','#ffca44'],
  surf: ['#0da295','#08465d','#6befcf','#fff1c4'],
  eclipse: ['#283469','#261641','#5867af','#ffcc64'],
  aurora: ['#6242b4','#33215f','#af84fb','#52ffe9'],
};

// Cape coordinates are relative to the shoulder blades. The collar follows
// the rig while the hem trails its own phase, stretching out on a sprint.
export function drawCape(ctx: Context, id: Cape, time: number, stride: number, moving: boolean, side: boolean) {
  const [cloth, shade, light, trim] = silks[id];
  const sway = Math.sin(time * 2.7) * 1.8 + (moving ? Math.sin(stride - .8) * 4.2 : 0);
  const tail = side ? (moving ? -34 : -18) + sway : sway;
  const hem = (side && moving ? -24 : -13) + Math.cos(time * 3.2) * 1.5;
  const width = side ? 13 : 24;
  const left = tail - width, right = tail + width;
  const collar = side ? -6 : 0;
  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(collar - 9, -60);
    ctx.bezierCurveTo(collar - 19, -52, left + 7, hem - 9, left, hem - 2);
    ctx.quadraticCurveTo(left + 4, hem + 3, tail - width * .42, hem);
    ctx.quadraticCurveTo(tail, hem + 5, tail + width * .42, hem);
    ctx.quadraticCurveTo(right - 4, hem + 2, right, hem - 4);
    ctx.bezierCurveTo(right - 6, hem - 15, collar + 16, -48, collar + 9, -60);
    ctx.closePath();
    ctx.fillStyle = cloth;
    ctx.fill();
    ctx.lineWidth = 2.3;
    ctx.strokeStyle = '#321320';
    ctx.stroke();
    ctx.clip();
    for (const sign of [-1, 1]) {
      const edge = tail + sign * width;
      ctx.beginPath();
      ctx.moveTo(collar + sign * 6, -57);
      ctx.quadraticCurveTo(tail * .57 + sign * 11, -36, edge, hem - 3);
      ctx.lineTo(tail + sign * width * .5, hem + 5);
      ctx.closePath();
      ctx.fillStyle = sign === 1 ? shade : light;
      ctx.fill();
    }
    // Fold highlights taper towards the gathered neckline.
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.moveTo(collar - 3, -56);
    ctx.quadraticCurveTo(tail * .6 - 6, -39, tail - width * .35, hem + 2);
    ctx.lineTo(tail - width * .14, hem + 2);
    ctx.fill();
    ctx.strokeStyle = shade;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(collar - 13, -58);
    ctx.quadraticCurveTo(collar, -48, collar + 13, -58);
    ctx.stroke();
    ctx.strokeStyle = trim;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(collar - 13, -59.5);
    ctx.quadraticCurveTo(collar, -49.5, collar + 13, -59.5);
    ctx.stroke();
    const bands = id === 'rainbow' ? ['#ff4d79', '#ffcc35', '#59edb2', '#66c4ff'] :
      id === 'surf' ? ['#51e2df', '#fffbce'] : [trim];
    bands.forEach((color, i) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(left, hem - 5 - i * 3);
      ctx.quadraticCurveTo(tail, hem + 1 - i * 3, right, hem - 7 - i * 3);
      ctx.stroke();
    });
    ctx.lineWidth = .85;
    ctx.strokeStyle = trim;
    ctx.beginPath();
    ctx.moveTo(left, hem - 2);
    ctx.quadraticCurveTo(tail, hem + 4, right, hem - 4);
    ctx.stroke();
    ctx.translate(collar * .45 + tail * .55, (-60 + hem) / 2);
    ctx.rotate(-tail * .018);
    ctx.fillStyle = trim;
    ctx.strokeStyle = shade;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    if (id === 'satin' || id === 'picnic') {
      ctx.moveTo(0, 6);
      ctx.bezierCurveTo(-16, -5, -3, -11, 0, -5);
      ctx.bezierCurveTo(3, -11, 16, -5, 0, 6);
    } else {
      const points = id === 'aurora' ? 4 : 5;
      for (let i = 0; i < 2 * points; i++) {
        const r = i % 2 ? 3.4 : 8;
        ctx.lineTo(Math.sin(i * Math.PI / points) * r, -Math.cos(i * Math.PI / points) * r);
      }
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } finally { ctx.restore(); }
}
