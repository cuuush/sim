// The 2026 guide locates the three sets in Sherwood Forest. It does not
// supply construction plans. Dimensions and the extents of the dancing
// areas are estimates constrained by the paths. Local coordinates are
// metres along the stage face and metres out from that face, respectively.
import { M } from './map-scale.mjs';

function floor(name, x, y, width, depth, angle, height, vertices) {
  const roof = { name, kind: 'stage', x, y, width, depth, angle, height };
  const halfWidth = Math.max(...vertices.map(([side]) => Math.abs(side)));
  const start = Math.min(...vertices.map(([, back]) => back));
  const length = Math.max(...vertices.map(([, back]) => back)) - start;
  // The visible perimeter and audience use the same convex outline.
  // The vertices run clockwise in screen coordinates.
  const edges = vertices.map(([x, y], i) => {
    const [u, v] = vertices[(i + 1) % vertices.length];
    return { x, y, dx: u - x, dy: v - y };
  });
  function inside(side, back) {
    for (const { x, y, dx, dy } of edges) {
      if (dx * (back - y) < dy * (side - x)) return false;
    }
    return true;
  }
  return { roof, halfWidth, start, length, inside, vertices };
}

export const forestFloors = {
  // Leave room for the diagonal western approach at the rear corner.
  4: floor('The Observatory', 1253, 545, 15, 10, 7, 6,
    [[-19, 4.1], [23, 4.1], [23, 40], [-11, 40], [-19, 23]]),
  // In the round, including listeners behind the booth. The shared
  // structure check keeps the production deck and 4 m rail empty.
  5: floor('Honeycomb', 1305, 594, 12, 8, 18, 5,
    Array.from({ length: 12 }, (_, i) => {
      const a = Math.PI * i / 6;
      return [27 * Math.cos(a), 27 * Math.sin(a) - 4];
    })),
  // The stage sits between two timber wings. Leave the rear edge of the
  // courtyard open to both branches of the trail.
  6: floor('Grand Artique Trading Post', 1170, 562, 14, 8, -8, 5,
    [[-9, 4.1], [9, 4.1], [14, 20], [14, 28], [-14, 28], [-14, 20]]),
};

const forest = Object.values(forestFloors);
export const isForestStage = s => forest.some(f => f.roof === s);

// Only enclosed parts enter the RF and collision models. Platforms,
// strings of lights, overhead fabric and open rails are illustration.
// Trading Post gables, wood cladding and the central performance space:
// https://grandartique.com/gallery/
// https://www.electricforest.com/experiences-and-activities/
const post = forestFloors[6].roof;
const rooms = [
  { name: 'west shop', side: -11, back: -4, width: 8, depth: 8, height: 4.5 },
  { name: 'trading post', side: 11, back: -4, width: 8, depth: 8, height: 6 },
  { name: 'side room', side: 13.5, back: 5, width: 4, depth: 10, height: 3.2 },
];
export const forestStructures = rooms.map(({ name, side, back, width, depth, height }) => {
  const a = post.angle * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const offset = back + post.depth / 2;
  return {
    name: 'Grand Artique · ' + name, kind: 'building',
    x: post.x + (side * c - offset * s) / M,
    y: post.y + (side * s + offset * c) / M,
    width, depth, angle: post.angle, height,
  };
});

// Local vector artwork. The low-zoom plates are cached independently so
// the three small stages don't add hundreds of calls to a mobile pinch.
const ink = '#241f30', brass = '#f7bd67', ivory = '#fff2be';
const turn = Math.PI * 2;
function box(g, color, x, y, w, h) {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}
function disk(g, color, x, y, r) {
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, y, r, 0, turn);
  g.fill();
}
function shape(g, fill, points, edge, width = 0.16) {
  g.beginPath();
  for (const [x, y] of points) g.lineTo(x, y);
  if (fill) {
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  }
  if (edge) {
    g.strokeStyle = edge;
    g.lineWidth = width;
    g.stroke();
  }
}
function rosette(g, fill, x, y, r, sides, waist = 1, edge) {
  const points = [];
  for (let i = 0; i < sides; i++) {
    const a = i * turn / sides, d = i % 2 ? waist * r : r;
    points.push([x + d * Math.cos(a), y + d * Math.sin(a)]);
  }
  shape(g, fill, points, edge);
}
function lamp(g, x, y, r) {
  disk(g, '#ffb5374a', x, y, r * 2.6);
  disk(g, brass, x, y, r * 1.4);
  disk(g, ivory, x, y, r);
}
function bulbs(g, x, y, end, sag) {
  const n = Math.ceil((end - x) / 1.3);
  const points = [];
  for (let j = 0; j <= n; j++) {
    const f = j / n;
    points.push([x + (end - x) * f, y + sag * 4 * f * (1 - f)]);
  }
  shape(g, null, points, '#32202dda', 0.11);
  for (const [x, y] of points) lamp(g, x, y, 0.11);
}
function speakers(g, x, y) {
  box(g, ink, x - 0.65, y - 1.62, 1.3, 3.24);
  for (let i = -1; i <= 1; i++) {
    box(g, '#474154', x - 0.53, y + i - 0.45, 1.06, 0.9);
    disk(g, '#14172b', x, y + i, 0.36);
    disk(g, '#565267', x, y + i, 0.16);
  }
}
function deck(g, x, y, w, h) {
  box(g, '#15151e70', x + 0.5, y + 0.7, w, h);
  box(g, ink, x, y, w, h);
  box(g, '#94634b', x + 0.2, y + 0.2, w - 0.4, h - 0.4);
  for (let j = 0.5; j < h - 0.2; j += 0.5) {
    box(g, '#5d3d3f', x + 0.2, y + j, w - 0.4, 0.07);
    box(g, '#f9c98367', x + 0.2, y + j - 0.09, w - 0.4, 0.08);
  }
}

// Raised viewing galleries are described in the 2022 review. The star
// dial and fabric colors are illustrative details from the guide motif.
// https://edmidentity.com/2022/07/09/electric-forest-2022-review/
function observatory(g) {
  // Keep the southwest approach and both ends of the east stands open.
  for (const [x, y, length, sign] of [[-19, 4, 14, -1], [23, 4, 14, 1], [23, 22, 16, 1]]) {
    g.save();
    g.translate(x, y);
    g.scale(sign, 1);
    deck(g, 0, 0, 3.7, length);
    for (let i = 0; i < 3; i++) {
      box(g, '#523a4a', 0.28 + i, 0.25, 0.96, length - 0.5);
      box(g, '#cd9768', 0.37 + i, 0.25, 0.7, length - 0.5);
    }
    for (let j = 0; j <= length; j += 2) {
      box(g, ink, 3.1, j - 0.24, 0.65, 0.48);
      lamp(g, 3.42, j, 0.18);
    }
    g.restore();
  }
  // Star-shaped apses flank the central astronomy dial.
  deck(g, -7.5, -10, 15, 10);
  shape(g, '#362a58', [[-7,-9.5],[7,-9.5],[7,-4],[5,-1],[-5,-1],[-7,-4]], ink, 0.28);
  for (const s of [-1, 1]) {
    shape(g, '#7165a7', [[s*7,-9.5],[s*5,-1],[0,-7]], '#c8a0df');
    rosette(g, '#1d3454', s * 5.65, -7.9, 1.5, 8, 1, brass);
    rosette(g, ivory, s * 5.65, -7.9, 1.2, 8, 0.26);
    speakers(g, 6.65 * s, -2.15);
  }
  disk(g, ink, 0, -5.25, 4.44);
  disk(g, brass, 0, -5.25, 4.18);
  disk(g, '#153650', 0, -5.25, 3.92);
  for (let j = 0; j < 24; j++) {
    const a = j * turn / 24;
    disk(g, ivory, 3.57 * Math.cos(a), -5.25 + 3.57 * Math.sin(a), j % 3 ? 0.08 : 0.16);
  }
  rosette(g, '#9bdcca', 0, -5.25, 3.29, 16, 0.42, '#5e86ad');
  disk(g, '#32486a', 0, -5.25, 1.93);
  disk(g, ivory, -0.16, -5.25, 1.54);
  disk(g, '#32486a', 0.43, -5.65, 1.3);
  rosette(g, brass, 0.83, -5.6, 0.72, 8, 0.3);
  bulbs(g, -6, -0.6, 6, 0.25);
  for (const s of [-1, 1]) {
    shape(g, '#3b275d', [[s*7.6,-7],[s*17,-4],[s*15,0],[s*7.6,1]], ink, 0.26);
    shape(g, '#8969ac', [[s*7.6,-7],[s*17,-4],[s*7.6,1]], '#d2bbe3');
    rosette(g, ivory, s * 10.25, -3.5, 1.25, 8, 0.28);
  }
}

// The open booth, raised yellow railings and suspended mirror balls:
// https://edmidentity.com/2024/06/28/electric-forest-2024-review/
// https://edmidentity.com/2026/08/02/costa-lowdown-interview/
function honeycomb(g) {
  g.save();
  g.translate(0, -4);
  for (const sign of [-1, 1]) {
    g.save();
    g.scale(sign, 1);
    for (const j of [-1, 1]) {
      g.save();
      g.rotate(j * 0.37);
      deck(g, 25.8, -5.4, 4.2, 10.8);
      box(g, '#719622', 26, -5.3, 0.76, 10.6);
      box(g, '#f0ba31', 26.1, -5.3, 0.38, 10.6);
      for (let k = -5; k <= 5; k++) {
        box(g, ink, 26.08, k - 0.13, 0.52, 0.26);
        box(g, ivory, 26.13, k - 0.13, 0.28, 0.21);
      }
      g.restore();
    }
    g.restore();
  }
  deck(g, -6, -4, 12, 8);
  rosette(g, '#e3a635', 0, 0, 5.42, 6, 1, ink);
  rosette(g, '#375142', 0, 0, 4.98, 6);
  for (let i = 0; i < 6; i++) {
    const a = (i + 0.5) * turn / 6;
    rosette(g, i % 2 ? '#f2b836' : '#c77629', 2.77 * Math.cos(a), 2.77 * Math.sin(a), 1.48, 6, 1, ivory);
  }
  rosette(g, '#28293d', 0, 0, 1.55, 6, 1, brass);
  for (const s of [-1, 1]) {
    speakers(g, 5.28 * s, 0);
    disk(g, '#e8cba8', s * 0.72, 0, 0.41);
    disk(g, ink, s * 0.72, 0, 0.28);
  }
  for (const sign of [-1, 1]) {
    shape(g, null, [[-25, sign * 8], [-7.76, sign * 2.68], [-3.21, sign * 6.47],
      [3.21, sign * 6.47], [7.76, sign * 2.68], [25, sign * 8]], '#352839a8', 0.1);
  }
  for (let i = 0; i < 8; i++) {
    const a = turn * (i + 0.5) / 8;
    const x = 8.4 * Math.cos(a), y = 7 * Math.sin(a), r = i % 2 ? 0.56 : 0.91;
    disk(g, '#16374976', x + r * 0.48, y + r, r);
    disk(g, '#543a76', x, y, r);
    disk(g, '#e668bd', x - r * 0.1, y - r * 0.08, r * 0.89);
    disk(g, '#6ee5d4', x - r * 0.2, y - r * 0.31, r * 0.64);
    disk(g, '#ffffff', x - r * 0.38, y - r * 0.52, r * 0.29);
  }
  g.restore();
}

function tradingPost(g) {
  deck(g, -7, -8, 14, 8);
  for (const [i, { side, back, width: w, depth: d }] of rooms.entries()) {
    const x = side - w / 2, y = back - d / 2;
    deck(g, x, y, w, d);
    const ridge = y + d * 0.39, front = y + d * 0.76;
    box(g, '#bd7143', x + 0.18, y + 0.16, w - 0.36, ridge - y);
    box(g, '#743f35', x + 0.18, ridge, w - 0.36, front - ridge);
    for (let j = x + 0.5; j < x + w - 0.2; j += 0.42)
      box(g, '#45252d65', j, y + 0.18, 0.08, front - y - 0.18);
    box(g, '#e8b071', x + 0.07, ridge, w - 0.14, 0.18);
    if (i === 2) continue;
    // Gabled false fronts, shuttered shop windows and porch lanterns.
    shape(g, '#914e32', [[x+0.5,front],[side,ridge],[x+w-0.5,front]], '#462b31', 0.22);
    shape(g, null, [[x+0.5,front],[side,ridge],[x+w-0.5,front]], '#f4bb6b');
    rosette(g, brass, side, front - 1.1, 0.64, 10, 0.5);
    for (const s of [-1, 1]) {
      const u = side + s * w * 0.3;
      box(g, ink, u - 0.86, front, 1.72, 1.36);
      box(g, '#cf8f48', u - 0.68, front + 0.21, 1.36, 0.78);
      box(g, '#714034', u - 0.07, front, 0.14, 1.21);
      lamp(g, u - s * 1.1, front + 0.76, 0.19);
    }
    box(g, '#47282b', side - 0.76, front - 0.16, 1.52, 1.95);
  }
  box(g, '#482137', -5.95, -7.65, 11.9, 6.52);
  for (const s of [-1, 1]) {
    speakers(g, s * 6.2, -2.4);
    shape(g, '#bf343c', [[0,-7.5],[s*5.8,-7.5],[s*5.8,-1.4],[s*4.1,-1.4],[s*4.8,-4],[s*2,-5]], '#761e30');
    shape(g, null, [[0,-7.1],[s*4.8,-4],[s*5.2,-1.6]], '#e68b59', 0.17);
    box(g, brass, s * 5.2 - 0.6, -4, 1.2, 0.23);
  }
  disk(g, ink, 0, -5.82, 1.72);
  disk(g, '#dd8443', 0, -5.82, 1.49);
  rosette(g, ink, 0, -5.82, 1.24, 12, 0.52);
  lamp(g, 0, -5.82, 0.24);
  bulbs(g, -6, -0.94, 6, 0.5);
  bulbs(g, -11, 0.32, 11, 1.86);
  bulbs(g, -11, 1.4, 11, 2.44);
}

function paintStage(g, f) {
  g.lineJoin = g.lineCap = 'round';
  // Let the terrain and surveyed trees show through the trampled ground.
  shape(g, '#c8a86666', f.vertices, '#46353d73', 0.38);
  if (f !== forestFloors[5]) {
    // The security apron runs from the production deck to the first
    // row. Both ends stay open, alongside the stairs onto the deck.
    const half = f.roof.width / 2;
    const left = f.vertices[0][0], right = f.vertices[1][0];
    shape(g, '#836044cb', [[-half-2,-1],[half+2,-1],[right,f.start],[left,f.start]]);
    for (const x of [-half, half - 1.6]) {
      for (let j = 0; j < 4; j++) {
        box(g, '#463237', x, j * 0.39, 1.6, 0.39);
        box(g, '#d6a476', x, j * 0.39, 1.6, 0.24);
      }
    }
    box(g, '#392935', -half-1, f.start - 0.43, 2 * half + 2, 0.35);
    for (let x = -half; x <= half; x += 1.5)
      box(g, '#c8bea5', x, f.start - 0.65, 0.17, 0.55);
  }
  if (f === forestFloors[4]) observatory(g);
  else if (f === forestFloors[5]) honeycomb(g);
  else tradingPost(g);
}

const plates = new Map();
function plate(f) {
  if (plates.has(f)) return plates.get(f);
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d');
  if (!g) return;
  canvas.width = canvas.height = 384;
  g.scale(6, 6);
  g.translate(32, f === forestFloors[5] ? 36 : 14);
  paintStage(g, f);
  plates.set(f, canvas);
  return canvas;
}
export function drawForestStages(ctx, z, viewport) {
  for (const f of forest) {
    const { x, y, depth, angle } = f.roof;
    if (viewport) {
      const { sx, sy, w, h } = viewport;
      if (sx(x + 44) < 0 || sy(y + 44) < 0 || sx(x - 44) > w || sy(y - 44) > h) continue;
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle * Math.PI / 180);
    ctx.scale(1 / M, 1 / M);
    ctx.translate(0, depth / 2);
    const image = z < 9 && typeof document !== 'undefined' && plate(f);
    if (image) ctx.drawImage(image, -32, f === forestFloors[5] ? -36 : -14, 64, 64);
    else paintStage(ctx, f);
    ctx.restore();
  }
}
