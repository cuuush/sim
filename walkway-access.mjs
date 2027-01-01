import { nearestWalkway } from './walkway-membership.mjs';
import { clearOfCars } from './walk-avoidance.mjs';
import { walkable } from './venue-crowd.mjs';

const junctions = new WeakMap();
function index(points) {
  let ids = junctions.get(points);
  if (!ids) {
    ids = new Map(points.map(({ x, y }, i) => [x + 4096 * y, i]));
    junctions.set(points, ids);
  }
  return ids;
}

// Start partway along the actual stroke. A nearest-vertex search across
// the whole graph would cut through a clearing or cross a parallel trail.
// Pick the end which minimizes the remaining accessible distance, not
// necessarily the nearer end (which could cause an immediate U-turn).
export function walkwayGate(x, y, graph, toId, cars) {
  const edge = nearestWalkway(x, y);
  if (!edge) return;
  const ids = index(graph.points);
  let best = Infinity, gate;
  for (let i = edge.index; i <= edge.index + 2; i += 2) {
    const px = edge.line[i], py = edge.line[i + 1];
    if (px === 670 && py === 998) continue; // Western endpoint in Camp Jimmy's parking row.
    const id = ids.get(px + 4096 * py);
    if (id == null) continue;
    const distance = Math.hypot(px - x, py - y) + (toId == null ? 0 : graph.distance[id][toId]);
    if (distance < best && walkable(x, y, px, py) &&
        ((x >= 700 && x < 1383 && px >= 700 && px < 1383) || clearOfCars(cars, x, y, px, py))) {
      best = distance;
      gate = id;
    }
  }
  return gate;
}
