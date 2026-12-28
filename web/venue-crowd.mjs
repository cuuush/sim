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

// The audience faces east at Ranch. Use an apron widening from the rail
// to the west tree line between the north and south paths. Sample the
// bounding rectangle uniformly before applying the normal floor weights.
const ranch = structures.find(s => s.name === 'Ranch Arena');
const a = ranch.angle * Math.PI / 180;
export function ranchPoint(rng) {
  const back = 4.1 + 148 * rng(), lateral = 132 * (rng() - 0.5);
  if (Math.abs(lateral) > Math.min(59, 27 + 0.73 * back)) return null;
  const depth = (back + ranch.depth / 2) / M;
  const x = ranch.x - depth * Math.sin(a) + lateral / M * Math.cos(a);
  const y = ranch.y + depth * Math.cos(a) + lateral / M * Math.sin(a);
  if (y > 807 + (1248 - x) * 0.06 || y < 751 + Math.max(0, 1160 - x) * 0.42) return null;
  return { x, y, name: ranch.name };
}
