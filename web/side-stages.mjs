// Two smaller audiences drawn from the paths population. Coordinates are
// metres relative to the equipment centre, +y pointing toward the crowd.
// The public guides, photograph and NAIP constrain direction and available
// space. The floor edges, tent sizes and occupancy are estimates.
import { structures } from './structures.mjs';
import { M } from './map-scale.mjs';

const roof = name => structures.find(s => s.name === name);
function audience(name, structure, reverse, front, length, width) {
  const { x, y, angle } = roof(structure);
  const a = (angle + (reverse ? 180 : 0)) * Math.PI / 180;
  const c = Math.cos(a), s = Math.sin(a);
  return {
    x, y, a, front, length, width,
    sample(rng) {
      // Slightly denser at the equipment end, looser around the sides.
      const t = rng() ** 1.16, d = front + length * t;
      const u = width(t) * ((rng() - 0.5) * 1.65 + (rng() - 0.5) * 0.35);
      return { x: x + (u * c - d * s) / M, y: y + (u * s + d * c) / M, name };
    },
    contains(p) {
      const dx = M * (p.x - x), dy = M * (p.y - y);
      const t = (dy * c - dx * s - front) / length;
      return t >= 0 && t <= 1 && Math.abs(dx * c + dy * s) <= width(t);
    },
  };
}

// Headphone listeners under the trees between the Silent Disco booth
// and the rear of Grand Artique. Leave the public paths open on both sides.
const disco = audience('Silent Disco', 'Silent Disco · equipment', false, 5.4, 20.4,
  t => 8.5 + 2.5 * t + 5 * Math.sin(Math.PI * t));
// The Good Life aerial has the stage backing into the trees. Face the
// audience east into the lawn short of the camp lane and vehicle rows.
const village = audience('Good Life Stage', 'Good Life Stage', true, 9.8, 26,
  t => 10 + 6 * t + 3 * Math.sin(Math.PI * t));

export const silentVisitor = disco.sample;
export const goodLifeVisitor = village.sample;
export const silentFloorAt = disco.contains;
export const goodLifeFloorAt = village.contains;

// Artwork follows the aerial's pale, peaked Good Life roof and the
// illuminated blue headphones under trees in the official Disco photo.
// https://www.electricforest.com/experiences-and-activities/
// https://media.web.aegpresents.com/content/filtered_tile_images/860/cNYKjeTA3v5yfKnhl3VeA2ZZVTJJqcvhFCnEKZhy.jpg
// Decorations, lamps and the transparent ground tint create no extra RF
// screens. The two Disco tents and Good Life roof are in structures.mjs.
const ink = '#192234', silver = '#edf8ec', mint = '#81ffe5', amber = '#ffc569';
const stand = roof('Silent Disco · headphones');
function box(g, color, x, y, w, h) {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}
function line(g, color, width, points) {
  g.beginPath();
  for (const [x, y] of points) g.lineTo(x, y);
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke();
}
function sail(g, color, a, b, c) {
  g.fillStyle = color;
  g.beginPath();
  for (const [x, y] of [a, b, c]) g.lineTo(x, y);
  g.fill();
}
function light(g, x, y, color, radius) {
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, y, radius, 0, 2 * Math.PI);
  g.fill();
}
function headphones(g, x, y, r) {
  g.save();
  g.translate(x, y);
  g.scale(r, r);
  light(g, 0, 0, ink, 1.06);
  light(g, 0, 0, '#3878ca', 0.93);
  light(g, 0, 0, '#102456', 0.84);
  g.beginPath();
  g.arc(0, 0.05, 0.56, Math.PI, 2 * Math.PI);
  g.strokeStyle = mint;
  g.lineWidth = 0.13;
  g.stroke();
  for (const s of [-1, 1]) {
    box(g, '#91bafa', s * 0.5 - 0.14, 0, 0.28, 0.36);
    box(g, silver, s * 0.38 - 0.08, -0.05, 0.16, 0.51);
  }
  g.restore();
}

function clearing(g, f, night) {
  // Use the audience edges directly to register paths and side lighting.
  const sides = [[], []];
  for (const [i, sign] of [-1, 1].entries()) {
    for (let j = 0; j <= 24; j++) {
      const t = j / 24;
      sides[i].push([sign * f.width(t), f.front + f.length * t]);
    }
  }
  g.beginPath();
  for (const [x, y] of [...sides[0], ...sides[1].slice().reverse()]) g.lineTo(x, y);
  g.fillStyle = f === disco ? '#87608a78' : '#ffdf872e';
  g.fill();
  const lamps = f === disco ? ['#65b7ff', mint, '#f6bcfa'] : [mint, silver, amber];
  for (const edge of sides) {
    line(g, '#261e37ca', 0.11, edge);
    for (let i = 0; i <= 24; i += 2) {
      const [x, y] = edge[i];
      if (!(i % 8)) light(g, x, y, ink, 0.32);
      if (night || f === disco) light(g, x, y, lamps[i % 3] + '66', 0.56);
      light(g, x, y, lamps[i % 3], 0.17);
    }
  }
}
function silentDisco(g) {
  // Two console positions and a string of low-output headphone lights.
  box(g, ink, -5, -3, 10, 6);
  const peak = [0, -1.1];
  for (const s of [-1, 1]) {
    sail(g, '#4d4999', [s * 4.8, -2.8], [s * 4.8, 1.3], peak);
    sail(g, '#8e7ece', [s * 4.8, -2.8], [0, -2.8], peak);
    sail(g, '#312865', [s * 4.8, 1.3], [0, 1.3], peak);
    line(g, '#bca8fe', 0.09, [[s * 4.8, 1.3], peak, [s * 4.8, -2.8]]);
    const x = s * 2.5;
    box(g, '#474360', x - 1.65, 1.55, 3.3, 0.99);
    for (const dx of [-1.03, 1.03]) {
      light(g, x + dx, 2.04, ink, 0.42);
      light(g, x + dx, 2.04, mint, 0.13);
    }
    for (let i = -1; i <= 1; i++) box(g, '#ffcfa6', x + 0.26 * i, 1.8, 0.1, 0.45);
    for (let i = 1; i <= 11; i++) light(g, i * 0.42 * s, 2.78, i % 3 ? mint : '#f7b7ff', 0.088);
  }
  headphones(g, 0, -0.75, 1.88);
  // Show collection/return at the small tent near the west entry.
  g.save();
  const dx = M * (stand.x - disco.x), dy = M * (stand.y - disco.y);
  const c = Math.cos(disco.a), s = Math.sin(disco.a);
  g.translate(dx * c + dy * s, dy * c - dx * s);
  g.rotate(stand.angle * Math.PI / 180 - disco.a);
  box(g, ink, -3, -1.5, 6, 3);
  box(g, silver, -2.85, -1.35, 5.7, 1.7);
  sail(g, '#9edbea', [-2.85, -1.35], [0, -0.45], [-2.85, 0.35]);
  sail(g, '#9edbea', [2.85, -1.35], [0, -0.45], [2.85, 0.35]);
  headphones(g, 0, -0.45, 0.84);
  for (let i = 0; i < 10; i++)
    box(g, i % 2 ? '#86cfff' : mint, i * 0.55 - 2.6, 0.78, 0.32, 0.39);
  g.restore();
}

function goodLifeStage(g, night) {
  box(g, ink, -9, -5.5, 18, 11);
  for (const s of [-1, 1]) {
    const peak = [0, -1], left = [s * 8.7, -5.2], right = [s * 8.7, 3.6];
    sail(g, s < 0 ? '#dbe3df' : '#fffbe5', [0, -5.2], left, peak);
    sail(g, s < 0 ? '#a9c3cd' : '#c5d5ce', left, right, peak);
    sail(g, s < 0 ? '#98adac' : '#c1bfb3', right, [0, 3.6], peak);
    line(g, silver, 0.11, [left, peak, right]);
    const x = s * 7.74;
    box(g, '#0e1529', x - 0.89, 2.9, 1.78, 2.44);
    for (const y of [3.55, 4.72]) {
      light(g, x, y, '#4d5463', 0.53);
      light(g, x, y, ink, 0.38);
    }
    box(g, '#a34335', s * 3.4 - 3.33, 3.8, 6.66, 1.45);
    for (let k = 1; k <= 7; k++) {
      const x = s * (k - 0.5) * 0.96;
      light(g, x, 4.5, night ? (k % 2 ? mint : amber) : '#f1c181', 0.14);
      if (night && k % 2) {
        sail(g, k % 4 === 1 ? '#8cebf04a' : '#f9b45e4a', [x, 5.5],
          [x * 1.7 - 2.3, 9.6], [x * 1.7 + 2.3, 9.6]);
      }
    }
  }
  const crest = [[0, -3.67], [2.29, -1], [0, 1.67], [-2.29, -1], [0, -3.67]];
  line(g, ink, 0.61, crest);
  line(g, '#e1a048', 0.27, crest);
  light(g, 0, -1, '#13635f', 1.53);
  for (const s of [-1, 1])
    sail(g, amber, [0, -2.2], [s * 0.9, -0.52], [0, -0.52]);
  box(g, amber, -0.11, -0.58, 0.22, 0.74);
}

function paint(g, f, night) {
  g.lineJoin = g.lineCap = 'round';
  clearing(g, f, night);
  if (f === disco) silentDisco(g);
  else goodLifeStage(g, night);
}

// Keep a single small image for each layout at overview zoom. Use the
// vector paths directly at walking scale, with offscreen venues culled.
const images = new Map();
function image(f, night) {
  const cached = images.get(f);
  if (cached?.night === night) return cached.canvas;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 320;
  const g = canvas.getContext('2d');
  if (!g) return;
  g.scale(6.4, 6.4);
  g.translate(25, 9);
  paint(g, f, night);
  images.set(f, { night, canvas });
  return canvas;
}
const floors = [disco, village];
export function drawSideStages(ctx, { sx, sy, z, w, h }, night = false) {
  for (const f of floors) {
    if (sx(f.x + 32) < 0 || sy(f.y + 32) < 0 || sx(f.x - 32) > w || sy(f.y - 32) > h) continue;
    ctx.save();
    ctx.translate(f.x, f.y);
    if (z < 1.6) {
      // Good Life already has a guide symbol in the main registry.
      if (f === disco && z >= 0.8) headphones(ctx, 0, 0, 5.8 / z);
    } else {
      ctx.rotate(f.a);
      ctx.scale(1 / M, 1 / M);
      const stamp = z < 9 && typeof document !== 'undefined' && image(f, night);
      if (stamp) ctx.drawImage(stamp, -25, -9, 50, 50);
      else paint(ctx, f, night);
    }
    ctx.restore();
  }
}
