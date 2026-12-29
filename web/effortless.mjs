// Pre-set, walk-in pitches. The red-and-cream conical fly, packed rows and
// access aisles follow the supplied photo. These spacings are estimates.
import { camps } from './camping.mjs';
import { M } from './map-scale.mjs';

const [, l, t, r, b] = camps.find(([name]) => name === 'Effortless');
export const presetTents = [];
const pitch = 4.2, width = 3.4, height = 2.15;
const columns = 52, rows = 5;
for (let j = 0; j < rows; j++) {
  const y = (t + b) / 2 + ((j - 2) * 4.65 + (j < 2 ? -1.5 : 1.5)) / M;
  for (let i = 0; i < columns; i++) {
    const x = (l + r) / 2 + ((i - (columns - 1) / 2) * pitch + (Math.floor(i / 13) - 1.5) * 4) / M;
    presetTents.push({ x, y, width, depth: width, height, angle: 0, kind: 'tent',
      name: 'Effortless · pre-set tent', rfClass: 'fly', rowIndex: j });
  }
}

// Batch one path per fabric color for the entire camp, with an extra
// seam, vent and guy lines only when they are large enough to see.
let artwork;
function paths() {
  const layers = new Map();
  function paint(color, x, y, points) {
    if (!layers.has(color)) layers.set(color, new Path2D());
    const p = layers.get(color);
    p.moveTo(x + points[0], y + points[1]);
    for (let k = 2; k < points.length; k += 2) p.lineTo(x + points[k], y + points[k + 1]);
    p.closePath();
  }
  const cords = new Path2D(), stitching = new Path2D();
  for (const p of presetTents) {
    const { x, y } = p;
    const d = p.rowIndex < 2 ? 1 : -1;
    paint('#38201670', x,y, [-1,0.69,-0.78,1.09,0.8,1.11,1.38,0.43,0.97,-0.55,0,-0.86]);
    paint('#672331', x,y, [-1.14,0,-0.74,-0.88,0.72,-0.88,1.14,0,0.76,0.88,-0.76,0.88]);
    paint('#f7dfad', x,y, [-1.08,0,-0.69,-0.82,0.69,-0.82,1.08,0,0.71,0.8,-0.71,0.8]);
    paint('#c5243c', x,y, [-0.84,0,-0.55,-0.67,0.55,-0.67,0.84,0,0.55,0.44,-0.55,0.44]);
    paint('#fa4b50', x,y, [-0.84,0,-0.55,-0.67,0,-0.44,-0.54,0.42]);
    paint('#901a34', x,y, [0,-0.44,0.55,-0.66,0.84,0,0.55,0.44]);
    paint('#532138', x,y, [-0.17,0.79*d,0.17,0.79*d,0,0.23*d]);
    paint('#f46562', x,y, [-0.2,-0.38,0,-0.64,0.22,-0.4,0,-0.32]);
    for (const a of [-1, 1]) for (const v of [-1,1]) {
      cords.moveTo(x + a*0.69,y + v*0.79);
      cords.lineTo(x + a*1.25,y + v*1.26);
      stitching.moveTo(x,y-0.44);
      stitching.lineTo(x + a*0.69,y + v*0.79);
    }
    stitching.moveTo(x-0.76, y + 0.59*d);
    stitching.lineTo(x+0.76, y + 0.59*d);
  }
  return {layers, cords, stitching};
}

export function drawEffortless(ctx, {sx, sy, z, w, h}) {
  if (sx(l) > w || sy(t) > h || sx(r) < 0 || sy(b) < 0) return;
  artwork ??= paths();
  ctx.save();
  if (z >= 5) {
    ctx.strokeStyle = '#55352095';
    ctx.lineWidth = 0.045;
    ctx.stroke(artwork.cords);
  }
  for (const [color, path] of artwork.layers) {
    ctx.fillStyle = color;
    ctx.fill(path);
  }
  if (z >= 5) {
    ctx.strokeStyle = '#9d292f';
    ctx.lineWidth = 0.048;
    ctx.stroke(artwork.stitching);
  }
  ctx.restore();
}
