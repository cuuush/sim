// In a finite set scenario, people already on a footway are in transit at
// t=0. The set sliders govern the next departures from the audience floors.
import { maxCount, slowdown } from './audiences.mjs';
import { random } from './random.mjs';
import { vehicles } from './vehicles.mjs';
import { walkable } from './venue-crowd.mjs';
import { clearOfCars, walkingLane } from './walk-avoidance.mjs';
import { waitingGate } from './walk-queues.mjs';
import { walkwayGate } from './walkway-access.mjs';
import { onWalkway } from './walkway-membership.mjs';

function destination(weights, rng) {
  let ticket = weights.reduce((a, b) => a + b, 0) * rng();
  for (let i = 0; i < weights.length; i++) if ((ticket -= weights[i]) < 0) return i;
  return 0;
}

function floorGate(graph, first, to, end, rng) {
  let last, best = Infinity;
  for (const id of graph.access[to]) {
    const p = graph.points[id];
    const cost = graph.distance[first][id] + Math.hypot(p.x - end.x, p.y - end.y) + 12 * rng();
    if (cost < best && walkable(p.x, p.y, end.x, end.y)) { last = id; best = cost; }
  }
  return last;
}

function route(graph, origin, first, last, end, lane, cars, bend) {
  const xy = [origin];
  if (bend) xy.push(bend);
  for (;;) {
    const p = graph.points[first];
    xy.push({ x: p.x, y: p.y, junction: first });
    if (first === last) break;
    first = graph.next[first][last];
  }
  xy.push(end);
  walkingLane(xy, graph.points, lane);
  const path = new Float32Array(3 * xy.length);
  path[0] = origin.x;
  path[1] = origin.y;
  let cursor = 3, distance = 0;
  for (let i = 1; i < xy.length; i++) {
    const a = xy[i - 1], b = xy[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (!d) continue;
    if (!walkable(a.x, a.y, b.x, b.y) ||
        (cars && !clearOfCars(cars, a.x, a.y, b.x, b.y))) return;
    path[cursor++] = b.x;
    path[cursor++] = b.y;
    path[cursor++] = distance += d;
  }
  if (cursor > 3) return cursor === path.length ? path : path.slice(0, cursor);
}

export function addWalkwayTrips(base, c, graph, walks, selected, pinned, room, count, floor) {
  if (!c.venue2026 || !c.move || c.moveShare === 0 || base.departingStage != null) return;
  const { people, floorMask } = base;
  const available = p => !onWalkway(p.x, p.y, 0.3) && room.available(p.x, p.y, -Infinity);
  let parking;
  for (let person = 0; person < walks.length; person++) {
    const x = people[2 * person], y = people[2 * person + 1];
    if (walks[person] || pinned.has(person) || !onWalkway(x, y) || waitingGate(x, y) >= 0) continue;
    // Only the outer camp joins abut parking. A layout generated without
    // site grids can start right inside a hypothetical car, so leave those
    // stripped-down layouts on the ungridded model they were given.
    const cars = floorMask && (x < 700 || x >= 1383)
      ? parking ??= vehicles(c.occupancy, c.crowdSeed, false).heights : null;
    let first = walkwayGate(x, y, graph, undefined, cars), bend;
    if (first == null && x < 700) {
      // Join via the clear Camp Jimmy aisle if a car blocks the direct line.
      first = graph.points.findIndex(p => p.x === 711 && p.y === 996);
      bend = { x: 670, y: 995.5 };
    }
    if (first == null || first < 0) continue;
    const rng = random(c.crowdSeed ^ Math.imul(person + 1, 0x5df32291));
    const speed = 1.09 + rng() * 0.5, lane = (rng() - 0.5) * 0.8;
    const origin = { x, y };
    for (let attempt = 0; attempt < 12; attempt++) {
      const to = destination(c.split, rng);
      const end = floor(to, rng, floorMask, available, 0);
      if (!end) continue;
      const last = floorGate(graph, first, to, end, rng);
      if (last == null) continue;
      const from = bend ? first : walkwayGate(x, y, graph, last, cars);
      if (from == null) continue;
      const path = route(graph, origin, from, last, end, lane, cars, bend)
        ?? route(graph, origin, from, last, end, 0, cars, bend);
      if (!path) continue;
      const density = count[(x >> 3) + (y >> 3) * 256];
      const slow = slowdown[Math.min(maxCount, density)];
      walks[person] = { through: true, to, start: 0, speed, path, slow };
      selected.push(person);
      room.departures[person] = 0;
      room.reserve(end.x, end.y);
      break;
    }
  }
}
