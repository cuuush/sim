import { M } from './map-scale.mjs';
import { structures } from './structures.mjs';

// Local landmarks on the 960×1200 2026 venue guide. Positions are
// registered relative to the existing production core, bars and paths.
// These details indicate amenities, not additional buildings or RF loss.
const court = structures.find(s => s.name === 'Sherwood Court');
const viewing = { kind: 'access', pixel: [688, 206], x: 1157.9, y: 345.3 };
const water = [
  { kind: 'water', pixel: [658, 187], x: 1153, y: 335.5 },
  { kind: 'water', pixel: [542, 238], x: 1137, y: 442 },
  { kind: 'water', pixel: [747, 292], x: 1294, y: 454 },
];
function service(name, kind, pixel) {
  const { x, y } = structures.find(s => s.name === name);
  return { kind, pixel, x, y };
}
export const sherwoodServices = [
  viewing, ...water,
  service('Sherwood Court · west bar', 'bar', [652, 226]),
  service('Sherwood Court · east bar', 'bar', [758, 208]),
  service('Sherwood Court · southwest bar', 'bar', [565, 237]),
  service('Wander Whirled · bar', 'bar', [523, 220]),
  service('Sherwood Court · east store', 'store', [757, 251]),
  { kind: 'id', pixel: [763, 231], x: 1316, y: 388 },
  { kind: 'cash', pixel: [745, 235], x: 1309, y: 399 },
];

const ink = '#0e2833', gold = '#ffda82', teal = '#42e8c8';
const paths = new Map();
function shape(g, d, fill, stroke, width) {
  let path = paths.get(d);
  if (!path) paths.set(d, path = new Path2D(d));
  if (fill) {
    g.fillStyle = fill;
    g.fill(path);
  }
  if (stroke) {
    g.strokeStyle = stroke;
    g.lineWidth = width;
    g.stroke(path);
  }
}

// A cutaway of the stage on its actual 36 × 19 m footprint. The two tall
// screen wings, illuminated crown and jewel borrow from the 2024 & 2025
// photos. Decoration changes between shows. No projection into the crowd.
function stage(g, z) {
  g.save();
  g.translate(court.x, court.y);
  g.rotate(court.angle * Math.PI / 180);
  g.scale(court.width / (36 * M), court.depth / (19 * M));
  g.translate(0, -9.5);
  g.fillStyle = '#17233d';
  g.fillRect(-18, 0, 36, 19);
  shape(g, 'M-12 10H12L14 17H-14Z', '#493554');
  shape(g, 'M-6 13H6L7 16H-7Z', '#181c34', '#cd78a8', 0.28);
  shape(g, 'M-17 0H17V5H-17Z', '#6b2847');
  shape(g, 'M-11 6Q-8 -2 0 2Q8 -2 11 6V8H-11Z', '#942f55', gold, 0.46);
  shape(g, 'M-17.5 17H17.5M-11 8H11', null, gold, 0.42);
  for (const sign of [-1, 1]) {
    g.save();
    g.scale(sign, 1);
    shape(g, 'M11 17V4Q14 -2 17.5 4V17Z', '#084857', gold, 0.55);
    shape(g, 'M11.8 5H16.7V16H11.8Z', '#341c42');
    shape(g, 'M11.8 6L14.25 3L16.7 6L14.25 9ZM11.8 13L14.25 10L16.7 13L14.25 16Z',
      '#bc5073', '#ecaa5a', 0.26);
    shape(g, 'M2 6Q5 2 10 3L7 6L3 7Z', teal);
    shape(g, 'M3 6Q6 4 9 4L6 5Z', ink);
    if (z >= 4) {
      shape(g, 'M10.4 8L8.75 13H10.3L10.9 8ZM12 10L14.25 7L16.6 10L14.25 13Z', ink);
      shape(g, 'M12.5 10L14.25 8.3L16 10L14.25 11.7Z', teal);
      shape(g, 'M11 8H3L1 12H9Z', '#68eff42e');
      for (let i = 0; i < 5; i++) {
        g.fillStyle = i % 2 ? gold : teal;
        g.fillRect(1.4 + 1.72 * i, 8.6, 0.6, 0.55);
        g.fillRect(0.3 + i, 13.75, 0.68, 0.38);
      }
    }
    g.restore();
  }
  shape(g, 'M0 .45L2.8 4.9L0 8.6L-2.8 4.9Z', '#2b3877', gold, 0.5);
  shape(g, 'M0 1.7L1.7 4.8L0 7.4L-1.7 4.8Z', '#66cce1');
  shape(g, 'M0 1.7L1.7 4.8L0 7.4Z', '#148aaf');
  if (z >= 10) {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'bold 1.35px Georgia, serif';
    g.fillStyle = '#fff4c2';
    g.fillText('SHERWOOD', -6.4, 6.8, 8.1);
    g.fillText('COURT', 6.4, 6.8, 7);
  }
  // The same 4 m front setback enforced by the pedestrian model.
  shape(g, 'M-20 20L-18 23H18L20 20', null, ink, 0.58);
  shape(g, 'M-20 20L-18 23H18L20 20', null, '#e2d9a5', 0.22);
  g.restore();
}

export function drawSherwood(g, { sx, sy, z, w, h }) {
  if (z < 1.6 || sx(1325) < 0 || sx(1120) > w || sy(476) < 0 || sy(290) > h) return;
  const visible = ({ x, y }, r) => sx(x + r) >= 0 && sy(y + r) >= 0 && sx(x - r) <= w && sy(y - r) <= h;
  g.save();
  g.lineJoin = g.lineCap = 'round';
  if (visible(court, 19)) stage(g, z);
  if (visible(viewing, 11)) {
    // Open viewing platform on the west flank, with a ramp to the trail.
    g.save();
    g.translate(viewing.x, viewing.y);
    shape(g, 'M-2.5 2.6L-0.5 2.6L1.2 10H-.8Z', '#d3ab74', ink, 0.22);
    g.rotate(-68 * Math.PI / 180);
    g.fillStyle = '#644435';
    g.fillRect(-3.4, -1.6, 6.8, 3.2);
    g.fillStyle = '#edc37b';
    g.fillRect(-3.1, -1.38, 6.2, 2.76);
    if (z > 6) {
      g.fillStyle = '#b78052';
      for (let i = -3; i <= 3; i++) g.fillRect(i * 0.8, -1.38, 0.09, 2.76);
    }
    g.restore();
  }
  for (const p of water) {
    if (!visible(p, 3)) continue;
    g.save();
    g.translate(p.x, p.y);
    g.fillStyle = ink;
    g.fillRect(-1.7, -0.65, 3.4, 1.3);
    g.fillStyle = '#4adce1';
    g.fillRect(-1.58, -0.52, 3.16, 0.95);
    g.fillStyle = '#fcf7dc';
    for (const x of [-1.2, -0.5, 0.2, 0.9]) g.fillRect(x, 0.06, 0.23, 0.45);
    g.restore();
  }
  g.restore();
}

const badges = {
  access: ['#26537d', 'M-2 -3L-1 1H3L4.5 4M-1 -1H2M-3 0A3 3 0 1 0 2 3M-3 -5a1 1 0 1 1 2 0a1 1 0 1 1 -2 0'],
  water: ['#007890', 'M0 -5Q-7 4 0 5Q7 4 0 -5ZM-1.5 1Q-1.5 2.5 0 2.5'],
  bar: ['#993579', 'M-4 -4H2V4H-4ZM2 -2H4V2H2M-1 -1V2'],
  store: ['#64532b', 'M-4 -2H4V4H-4ZM-5 -2L-3 -5H3L5 -2M-1 4V1H1V4'],
  id: ['#3f5c87', 'M-5 -3H5V3H-5ZM-3 -1V1M0 -1H3M0 1H2'],
  cash: ['#357044', 'M2 -3H-1Q-5 -2 -1 0H1Q5 2 1 3H-2M0 -5V5'],
};

export function drawSherwoodLabels(g, { sx, sy, z, free, reserve }) {
  if (z < 1.6 || z >= 11) return;
  g.save();
  g.lineJoin = g.lineCap = 'round';
  g.globalAlpha *= Math.min(1, (z - 1.6) * 3, 11 - z);
  for (const p of sherwoodServices) {
    if (z < 2.5 && p.kind !== 'access' && p.kind !== 'water') continue;
    const x = sx(p.x), y = sy(p.y), r = Math.min(9, 5.5 + z);
    if (!free(x, y, r, r)) continue;
    reserve(x, y, r, r);
    const [color, d] = badges[p.kind];
    g.save();
    g.translate(x, y);
    g.scale(r / 8, r / 8);
    g.beginPath();
    g.arc(0, 0, 8, 0, 2 * Math.PI);
    g.fillStyle = color;
    g.strokeStyle = ink;
    g.lineWidth = 1.3;
    g.fill();
    g.stroke();
    shape(g, d, null, '#fff5dc', 1.18);
    g.restore();
  }
  g.restore();
}
