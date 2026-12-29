import { M } from './map-scale.mjs';
import { structures } from './structures.mjs';
import { venueBarriers } from './perimeter.mjs';
import { forestFloors } from './forest-stages.mjs';

// Index rotated rectangles once, outside the person sampling loop. Grow
// stages to leave an empty rail along the entire facade. A circular
// exclusion at a single point still permits people on both ends of a stage.
const blocks = new Map();
const corners = [];
for (const s of [...structures, ...venueBarriers]) {
  if (s.walkThrough) continue;
  const angle = s.angle * Math.PI / 180;
  const margin = s.kind === 'stage' ? 4 : 0.25;
  const w = (s.width / 2 + margin) / M, h = (s.depth / 2 + margin) / M;
  const item = { x: s.x, y: s.y, c: Math.cos(angle), t: Math.sin(angle), w, h };
  // Candidate bends for people who cannot reach the trail in a straight
  // line, especially inside Wander Whirled. Keep clear of wall corners.
  for (const u of [-w - 0.3, w + 0.3]) for (const v of [-h - 0.3, h + 0.3])
    corners.push({ x: s.x + u * item.c - v * item.t, y: s.y + u * item.t + v * item.c });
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

export function nearbyCorners(stage) {
  return corners.filter(p => Math.abs(p.x - stage.x) < stage.rx + 26 &&
    Math.abs(p.y - stage.y) < stage.ry + 26 && !obstructed(p));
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
// Sherwood spectators stop at the public side of the long tent line.
// Beyond its last booth the lawn continues toward the two shade sails.
const stalls = structures.find(s => s.name === 'Sherwood Court · field stalls');
const axis = stalls.angle * Math.PI / 180;
const eastEnd = stalls.x + (Math.cos(axis) * stalls.width - Math.sin(axis) * stalls.depth) / (2 * M);
const courtEdge = y => Math.max(eastEnd, stalls.x +
  ((y - stalls.y) * Math.cos(axis) - stalls.depth / (2 * M)) / Math.sin(axis));
const floors = [
  // Stay on the stage side of the tree row bordering the southern path.
  ['Ranch Arena', 190, 68, (x, y) =>
    y >= 740 + Math.max(0, 1209 - x) * 0.4 && y <= 799 - Math.max(0, 1239 - x) * 0.075 &&
    x >= 1115 + Math.max(0, y - 779)],
  ['Sherwood Court', 226, 84, (x, y) =>
    x >= 1159 && x <= Math.min(1278, courtEdge(y)) && y >= 308 && y <= 459 - Math.max(0, 1180 - x) * 0.5],
  ['Tripolee', 184, 80, (x, y) =>
    x >= 926 && y <= 1027 && y >= 937 + Math.max(0, 980 - x) * 0.55 &&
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

// An assumed continuous preference for the rail and centre, before spacing
// and canopy exclusions. Thirds are useful for reporting, not density steps.
export function audienceWeight(i, p) {
  const f = floors[i], back = setback(f, p);
  const side = ((p.x - f.roof.x) * f.cos + (p.y - f.roof.y) * f.sin) * M;
  const depth = (back - rail) / f.length;
  const lateral = Math.abs(side / widthAt(f, back));
  // Tripolee is a broad, open field. Let the audience fan out more evenly
  // across its width and thin gradually at the edges and near the wheel.
  if (i === 2) return Math.exp(-2.1 * depth - 1.05 * lateral ** 3) *
    Math.min(1, (p.y - 931) / 24, (1030 - p.y) / 20, (p.x - 921) / 18);
  return Math.exp(-2.6 * depth) * (1 - 0.5 * lateral ** 2);
}

// Smaller venues have distinct plans. The maze surrounds an open
// forecourt, and the woodland stages use the actual shapes we render.
const garden = {
  roof: structures.find(s => s.name === 'Center Stage · Wander Whirled'),
  halfWidth: 44, start: rail, length: 94,
  inside: (side, back) => Math.abs(side) < Math.min(44, 16 + 0.64 * back) &&
    side ** 2 + (back - 45) ** 2 < 54 ** 2,
};
const clearings = [garden, forestFloors[4], forestFloors[5], forestFloors[6]].map(f => {
  const a = f.roof.angle * Math.PI / 180;
  return { ...f, cos: Math.cos(a), sin: Math.sin(a) };
});

export function clearingAt(i, p) {
  const f = clearings[i - 3], back = setback(f, p);
  if (back < f.start || back > f.start + f.length) return false;
  const side = ((p.x - f.roof.x) * f.cos + (p.y - f.roof.y) * f.sin) * M;
  return f.inside(side, back);
}

const roundStage = [forestFloors[5].roof.x, forestFloors[5].roof.y];
export const audienceTarget = (i, front) => i === 5 ? roundStage : front;

export function clearingPoint(i, rng) {
  const f = clearings[i - 3];
  const side = (2 * rng() - 1) * f.halfWidth;
  const back = f.start + rng() * f.length;
  if (!f.inside(side, back)) return null;
  const d = back + f.roof.depth / 2;
  // Honeycomb surrounds the booth. Weight the other three stages from
  // the front edge of their decks.
  const loss = i === 5 ? Math.max(0, Math.hypot(side, d) - 9) / 18 :
    (i === 3 ? 2.5 : 1.05) * (back - f.start) / f.length + 0.36 * (side / f.halfWidth) ** 2;
  if (i === 3 && rng() > Math.min((f.start + f.length - back) / 18, (44 - Math.abs(side)) / 10)) return null;
  if (rng() > Math.exp(-loss)) return null;
  return { x: f.roof.x + (side * f.cos - d * f.sin) / M,
    y: f.roof.y + (side * f.sin + d * f.cos) / M };
}

// Ranch photos show listeners under trees around the lawn. A canopy cell
// measures crown height, not a trunk at ground level. Allow the first
// ~4.5 m of shade if two adjacent open cells lead out to the lawn. This
// estimated edge depth changes crowd placement only. The RF canopy stays.
export function canopyBlocksFloor(canopy, stride, i, cell) {
  if (!canopy[cell]) return false;
  if (i !== 0) return true;
  for (const step of [1, -1, stride, -stride]) {
    if (!canopy[cell + 3 * step] && !canopy[cell + 4 * step]) return false;
  }
  return true;
}

// Only the three large floors exclude canopy. Carry one bit per map pixel
// across the worker boundary so the map and the radio model can reconstruct
// identical destinations without copying the full 2.8 MB canopy raster.
const floorBounds = [[1100, 725, 1260, 805], [1150, 300, 1280, 460], [915, 935, 1055, 1035]];
const masks = new WeakMap();
export function floorCanopy(canopy, origin, stride) {
  if (masks.has(canopy)) return masks.get(canopy);
  const mask = floorBounds.map(([left, top, right, bottom], i) => {
    const bits = new Uint8Array(Math.ceil((right - left) * (bottom - top) / 8));
    let cell = 0;
    for (let y = top; y < bottom; y++) {
      let index = (y - origin) * stride + left - origin;
      for (let x = left; x < right; x++, index++, cell++)
        if (canopyBlocksFloor(canopy, stride, i, index)) bits[cell >> 3] |= 1 << (cell & 7);
    }
    return bits;
  });
  masks.set(canopy, mask);
  return mask;
}

export function covered(mask, i, p) {
  if (!mask || i >= floorBounds.length) return false;
  const [left, top, right, bottom] = floorBounds[i];
  if (p.x < left || p.x >= right || p.y < top || p.y >= bottom) return true;
  const cell = (Math.floor(p.y) - top) * (right - left) + Math.floor(p.x) - left;
  return (mask[i][cell >> 3] & (1 << (cell & 7))) !== 0;
}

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

// Uniform rejection inside a widening fan before the density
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
