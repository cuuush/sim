import { avenueWidth, avenues, trailWidth, venueGates } from './footways.mjs';
import { M } from './map-scale.mjs';
import { walkable } from './venue-crowd.mjs';

// Distances in the path graph use map units. Keep the centre of each walker
// inside the mapped edge even when the two path widths differ at a fork.
const avenueEdges = new Set();
for (const line of avenues) for (let i = 2; i < line.length; i += 2) {
  const a = line.slice(i - 2, i).join(','), b = line.slice(i, i + 2).join(',');
  avenueEdges.add(a + ',' + b);
  avenueEdges.add(b + ',' + a);
}

const widths = new WeakMap();
function pathWidths(points) {
  const n = points.length;
  const limits = new Float32Array(n * n);
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const gate = venueGates.some(([x, y]) => x === p.x && y === p.y);
    for (let j = 0; j < n; j++) {
      const q = points[j];
      const wide = avenueEdges.has([p.x, p.y, q.x, q.y].join(','));
      limits[i * n + j] = gate ? 0.7 : (wide ? avenueWidth : trailWidth) / 2 - 0.3;
    }
  }
  widths.set(points, limits);
  return limits;
}

// The map's y axis points down. Walk to the right of the centreline in
// both directions, using the bisector at corners. The caller still checks
// every resulting segment against walkable terrain, including the joins
// between these paths and an individual's approach across a stage.
export function walkingLane(path, points, lane) {
  if (!lane) return;
  const limits = widths.get(points) ?? pathWidths(points);
  const n = points.length;
  const fraction = Math.min(1, Math.max(0, 0.5 + lane / 0.8));
  for (let i = 1; i < path.length - 1; i++) {
    const vertex = path[i], id = vertex.junction;
    if (id == null) continue;
    const a = path[i - 1].junction, b = path[i + 1].junction;
    if (a == null && b == null) continue;
    const p = points[id];
    // A duplicate access point marks the exact end of a checked camp
    // aisle. Keep the aisle's join fixed, including on the return trip.
    if ((a == null && p.x === path[i - 1].x && p.y === path[i - 1].y) ||
        (b == null && p.x === path[i + 1].x && p.y === path[i + 1].y)) continue;
    let dx = 0, dy = 0, limit = Infinity;
    if (a != null) {
      const q = points[a], length = Math.hypot(p.x - q.x, p.y - q.y);
      dx += (p.x - q.x) / length;
      dy += (p.y - q.y) / length;
      limit = limits[id * n + a];
    }
    if (b != null) {
      const q = points[b], length = Math.hypot(q.x - p.x, q.y - p.y);
      dx += (q.x - p.x) / length;
      dy += (q.y - p.y) / length;
      limit = Math.min(limit, limits[id * n + b]);
    }
    const scale = (0.2 + (limit - 0.2) * fraction) / (Math.hypot(dx, dy) || 1);
    vertex.x = Math.fround(p.x - dy * scale);
    vertex.y = Math.fround(p.y + dx * scale);
  }
}

// Rebuild this local index for the requested simulation instant. No
// previous frame is needed, so seeking backwards and frozen walks agree.
// Linked buckets are reused across RF frames. Hash collisions only require
// an extra distance check. Exact coordinates always decide clearance.
const cache = new WeakMap();
const clearance = 0.4 / M;
const cell = (x, y) => Math.floor(x / clearance) + 8192 * Math.floor(y / clearance);
const slot = key => Math.imul(key, 2654435761) >>> 14;
const offsets = [-8193, -8192, -8191, -1, 0, 1, 8191, 8192, 8193];

// Try a short step sideways before dropping behind another walker. Each
// pair is a lateral and longitudinal offset in body widths.
const shifts = [
  [1, 0], [-1, 0], [0.7, -0.8], [-0.7, -0.8], [0, -1],
  [1, 0.6], [-1, 0.6], [1.6, 0], [-1.6, 0], [0, -1.6],
  [1.4, -1.4], [-1.4, -1.4], [2.2, 0], [-2.2, 0], [0, -2.2],
  [2, 1], [-2, 1], [1, -2.4], [-1, -2.4], [3, 0], [-3, 0], [0, -3],
];

// The vehicle height raster is anchored at (60,60) on the local grid.
// Sample a short detour at twice the raster's half-unit resolution.
export function clearOfCars(cars, x, y, px, py) {
  if (!cars) return true;
  const steps = Math.ceil(4 * Math.hypot(px - x, py - y));
  for (let i = 1; i <= steps; i++) {
    const col = Math.floor(2 * (x - 60 + (px - x) * i / steps));
    const row = Math.floor(2 * (y - 60 + (py - y) * i / steps));
    if (cars[row * 3360 + col]) return false;
  }
  return true;
}

// Both the minute RF snapshots and zoomed Live figures use the same
// neighbourhood search. The visible subset can reuse its own small grid.
export class WalkSpace {
  constructor(count, nodes) {
    this.nodes = nodes;
    this.radio = new Uint8Array(count);
    for (const p of nodes) if (!p.beacon) this.radio[p.person] = 1;
    this.heads = new Int32Array(1 << 18).fill(-1);
    this.used = new Uint32Array(1024);
    this.usedCount = 0;
    this.next = new Int32Array(count);
    this.moving = new Uint8Array(count);
  }

  reset(people, cars) {
    this.people = people;
    this.cars = cars;
    // Close-up Live often draws only a few dozen people. Clear their
    // buckets instead of writing 1 MiB each frame. Dense RF samples still
    // use a single contiguous clear, including when changing zoom levels.
    if (this.usedCount >= this.used.length) this.heads.fill(-1);
    else for (let i = 0; i < this.usedCount; i++) this.heads[this.used[i]] = -1;
    this.usedCount = 0;
  }

  insert(person) {
    const { people, heads, next } = this;
    const key = slot(cell(people[2 * person], people[2 * person + 1]));
    if (this.usedCount < this.used.length && heads[key] < 0) this.used[this.usedCount++] = key;
    next[person] = heads[key];
    heads[key] = person;
  }

  obstacle(x, y) {
    const { people, heads, next } = this;
    const key = cell(x, y);
    for (const offset of offsets) {
      for (let j = heads[slot(key + offset)]; j >= 0; j = next[j]) {
        const dx = people[2 * j] - x, dy = people[2 * j + 1] - y;
        if (dx * dx + dy * dy < clearance * clearance) return j;
      }
    }
    return -1;
  }

  sidestep(person, other, dx, dy) {
    const { people } = this;
    const index = 2 * person, x = people[index], y = people[index + 1];
    const length = Math.hypot(dx, dy) || 1;
    const fx = dx || dy ? dx / length : 1, fy = dy / length;
    const tryStep = (side, along) => {
      const px = Math.fround(x - fy * side + fx * along);
      const py = Math.fround(y + fx * side + fy * along);
      if (this.obstacle(px, py) >= 0 || !walkable(x, y, px, py) || !clearOfCars(this.cars, x, y, px, py))
        return false;
      people[index] = px;
      people[index + 1] = py;
      return true;
    };
    // Follow the nearer arc around this body first. This smoothly reduces
    // the sidestep on approach and departure, except in very tight crowds.
    const rx = x - people[other * 2], ry = y - people[other * 2 + 1];
    const lateral = ry * fx - rx * fy, forward = rx * fx + ry * fy;
    const radius = Math.sqrt(Math.max(0, clearance * clearance - forward * forward)) + 0.003;
    if (tryStep((lateral < 0 ? -radius : radius) - lateral, 0)) return;
    const stride = 0.44 / M;
    for (const [side, along] of shifts) if (tryStep(side * stride, along * stride)) return;
  }
}

// The festival cycle keeps home and both destinations reserved, even
// while a person is away. Use the same exact 40 cm check as sidestepping
// without allocating a Map entry and an array for each accepted spot.
export function festivalRoom(people) {
  let count = people.length / 2;
  // Home, two stops and at most one brief side trip per visitor.
  const space = new WalkSpace(count * 4, []);
  const spots = new Float64Array(people.length * 4);
  spots.set(people);
  space.reset(spots);
  for (let i = 0; i < count; i++) space.insert(i);
  return {
    available: (x, y) => space.obstacle(x, y) < 0,
    reserve(x, y) {
      spots[2 * count] = x;
      spots[2 * count + 1] = y;
      space.insert(count++);
    },
  };
}

export function avoidWalkers(people, plan, seconds, nodes, sample) {
  if (!seconds || !plan.selected.length) return;
  let space = cache.get(plan);
  if (space?.nodes !== nodes) {
    space = new WalkSpace(plan.tours.length, nodes);
    cache.set(plan, space);
  }
  const { moving, radio } = space;
  moving.fill(0);
  let walking = 0;
  const clock = seconds % (4 * 3600);
  for (const person of plan.selected) {
    // During a full RF update the position calculation already knows the
    // active leg. Standalone callers can supply pre-sampled positions.
    if (sample) {
      sample(plan.tours[person], seconds, people, 2 * person, moving);
      if (radio[person]) moving[person] = 0;
      else if (moving[person]) walking++;
      continue;
    }
    // Wearers keep the same continuous path as the packet, GPS and Live
    // calculations. Nearby walkers yield to those positions first.
    if (radio[person]) continue;
    const { period, starts, legs, breakaway } = plan.tours[person];
    if (breakaway && clock >= breakaway.start && clock < breakaway.end) {
      if (clock < breakaway.out || clock >= breakaway.back) {
        moving[person] = 4;
        walking++;
      }
      continue;
    }
    const phase = seconds % period;
    const leg = phase < starts[1] ? 0 : phase < starts[2] ? 1 : 2;
    const elapsed = phase - starts[leg];
    if (elapsed < 0 || elapsed >= legs[leg].duration) continue;
    moving[person] = leg + 1;
    walking++;
  }
  if (!walking) return;
  space.reset(people, plan.cars);
  for (let i = 0; i < moving.length; i++) if (!moving[i]) space.insert(i);
  for (const person of plan.selected) {
    if (!moving[person]) continue;
    const index = 2 * person, x = people[index], y = people[index + 1];
    const other = space.obstacle(x, y);
    if (other >= 0) {
      const { period, starts, legs, breakaway } = plan.tours[person];
      const leg = moving[person] - 1;
      const t = leg === 3 ? clock - breakaway.start : seconds % period - starts[leg];
      const { path } = leg === 3 ? breakaway : legs[leg];
      let i = 5;
      while (i < path.length - 1 && path[i] < t) i += 3;
      const dx = path[i - 2] - path[i - 5], dy = path[i - 1] - path[i - 4];
      space.sidestep(person, other, dx, dy);
    }
    space.insert(person);
  }
}
