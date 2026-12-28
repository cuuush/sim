import { M } from './map-scale.mjs';
import { structures } from './structures.mjs';

// Index rotated rectangles once, outside the person sampling loop. Grow
// stages to leave an empty rail along the entire facade. A circular
// exclusion at a single point still permits people on both ends of a stage.
const blocks = new Map();
for (const s of structures) {
  const angle = s.angle * Math.PI / 180;
  const margin = s.kind === 'stage' ? 4 : 0.25;
  const w = (s.width / 2 + margin) / M, h = (s.depth / 2 + margin) / M;
  const item = { x: s.x, y: s.y, c: Math.cos(angle), t: Math.sin(angle), w, h };
  const r = Math.hypot(w, h);
  for (let j = (s.y - r) >> 4; j <= (s.y + r) >> 4; j++)
    for (let i = (s.x - r) >> 4; i <= (s.x + r) >> 4; i++) {
      const key = 128 * j + i;
      if (!blocks.has(key)) blocks.set(key, []);
      blocks.get(key).push(item);
    }
}

export function obstructed(p) {
  const list = blocks.get(128 * (p.y >> 4) + (p.x >> 4));
  if (!list) return false;
  for (const { x, y, c, t, w, h } of list) {
    const dx = p.x - x, dy = p.y - y;
    if (Math.abs(dx * c + dy * t) <= w && Math.abs(dy * c - dx * t) <= h) return true;
  }
  return false;
}

// A clear point on the floor and a clear point on a path need not have a
// clear route between them. Test the line against the same rotated rectangles
// as obstructed(), on the two footprint axes and the line's normal.
export function walkable(x, y, ex, ey, margin = 0) {
  const mx = (x + ex) / 2, my = (y + ey) / 2;
  const dx = (ex - x) / 2, dy = (ey - y) / 2;
  const pad = Math.SQRT2 * margin; // Bounding box of a rotated square.
  const left = (Math.min(x, ex) - pad) >> 4, right = (Math.max(x, ex) + pad) >> 4;
  const last = (Math.max(y, ey) + pad) >> 4;
  for (let j = (Math.min(y, ey) - pad) >> 4; j <= last; j++) {
    for (let i = left; i <= right; i++) {
      const list = blocks.get(128 * j + i);
      if (!list) continue;
      for (const b of list) {
        const vx = mx - b.x, vy = my - b.y, w = b.w + margin, h = b.h + margin;
        const du = Math.abs(dx * b.c + dy * b.t);
        if (Math.abs(vx * b.c + vy * b.t) > w + du) continue;
        const dv = Math.abs(dy * b.c - dx * b.t);
        if (Math.abs(vy * b.c - vx * b.t) > h + dv) continue;
        if (Math.abs(vx * dy - vy * dx) <= w * dv + h * du) return false;
      }
    }
  }
  return true;
}

// The two illustrated guides put crowds west at Ranch, southwest at
// Sherwood and northwest at Tripolee. Project from each production core,
// measuring back from the *face*, not the centre of the roof. Tripolee's
// stored roof axis is reversed. The depths and flares are estimates from
// the open space between the paths on the orthophoto, in metres.
const floors = [
  ['Ranch Arena', 148, 59, (x, y) =>
    y <= 807 + (1248 - x) * 0.06 && y >= 751 + Math.max(0, 1160 - x) * 0.42],
  ['Sherwood Court', 226, 84, (x, y) =>
    x >= 1159 && x <= 1278 && y >= 308 && y <= 459 - Math.max(0, 1180 - x) * 0.5],
  ['Tripolee', 184, 77, (x, y) =>
    x >= 926 && y <= 1027 && y >= 943 + Math.max(0, 980 - x) * 0.45 &&
    x <= 1047 - Math.max(0, 1000 - y) * 0.36],
].map(([name, length, halfWidth, inside]) => {
  const roof = structures.find(s => s.name === name);
  const a = (roof.angle + (name === 'Tripolee' ? 180 : 0)) * Math.PI / 180;
  return { roof, length, halfWidth, inside, sin: Math.sin(a), cos: Math.cos(a) };
});

function setback(floor, p) {
  const { roof, cos, sin } = floor;
  return ((p.y - roof.y) * cos - (p.x - roof.x) * sin) * M - roof.depth / 2;
}

const rail = 4.1;
const widthAt = (floor, back) => Math.min(floor.halfWidth, 27 + 0.73 * back);

// Use the same facade axis when placing, weighting and identifying people.
// A rotated ellipse would shift the front third away from the rail.
export function audienceThird(i, p) {
  const f = floors[i];
  const fraction = (setback(f, p) - rail) / f.length;
  return fraction < 1 / 3 ? 0 : fraction < 2 / 3 ? 1 : 2;
}
export function mainFloorAt(p) {
  for (const f of floors) {
    if (!f.inside(p.x, p.y)) continue;
    const back = setback(f, p);
    if (back < rail || back > rail + f.length) continue;
    const lateral = ((p.x - f.roof.x) * f.cos + (p.y - f.roof.y) * f.sin) * M;
    if (Math.abs(lateral) <= widthAt(f, back)) return f.roof.name;
  }
}

// Uniform rejection inside a widening fan before the common front/mid/back
// weights, canopy, rail, building and personal-space checks in scene.mjs.
export function floorPoint(i, rng) {
  const { roof, length, halfWidth, inside, sin, cos } = floors[i];
  const back = rail + length * rng(), lateral = (2 * halfWidth + 14) * (rng() - 0.5);
  if (Math.abs(lateral) > widthAt(floors[i], back)) return null;
  const depth = (back + roof.depth / 2) / M;
  const x = roof.x - depth * sin + lateral / M * cos;
  const y = roof.y + depth * cos + lateral / M * sin;
  return inside(x, y) ? { x, y, name: roof.name } : null;
}
