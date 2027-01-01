// Use the same centre lines and widths as visitor() and the route graph.
// A person can be on a public footway even if their original allocation
// was a stage or camp. Conversely, "Paths & gates" includes shade and shows.
import { avenues, avenueWidth, trails, trailWidth } from './footways.mjs';

// Sixteen map units per cell. Include a small apron so ordinary clearance
// queries need a single lookup even when the lane crosses a cell boundary.
const cells = new Map(), segments = [];
const apron = 1;
const cell = x => Math.floor(x / 16);
for (const [lines, width] of [[avenues, avenueWidth], [trails, trailWidth]]) {
  for (const line of lines) for (let index = 0; index + 3 < line.length; index += 2) {
    const x = line[index], y = line[index + 1], ex = line[index + 2], ey = line[index + 3];
    const dx = ex - x, dy = ey - y, length = Math.hypot(dx, dy), radius = width / 2;
    const segment = { x, y, ex, ey, dx, dy, length, radius, line, index };
    segments.push(segment);
    const margin = radius + apron;
    for (let j = cell(Math.min(y, ey) - margin); j <= cell(Math.max(y, ey) + margin); j++) {
      for (let i = cell(Math.min(x, ex) - margin); i <= cell(Math.max(x, ex) + margin); i++) {
        const key = j * 128 + i;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(segment);
      }
    }
  }
}

// Coordinates and padding are in map units (1.5 m each). At junctions
// choose the closest centre line within its own width, with stable ties.
export function nearestWalkway(x, y, padding = 0) {
  const edges = padding > apron ? segments : cells.get(128 * cell(y) + cell(x));
  if (!edges) return;
  let best, distance = Infinity;
  for (const edge of edges) {
    const radius = edge.radius + padding;
    if (radius < 0) continue;
    const vx = x - edge.x, vy = y - edge.y;
    const t = Math.max(0, Math.min(1, (vx * edge.dx + vy * edge.dy) / (edge.dx ** 2 + edge.dy ** 2)));
    const d = (vx - t * edge.dx) ** 2 + (vy - t * edge.dy) ** 2;
    if (d <= radius * radius && d < distance) {
      best = edge;
      distance = d;
    }
  }
  return best;
}

export function onWalkway(x, y, padding = 0) {
  return nearestWalkway(x, y, padding) !== undefined;
}
