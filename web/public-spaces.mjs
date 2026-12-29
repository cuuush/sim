// The 2026 venue guide identifies five hammock areas. Their extents,
// how many people use them and the time-of-day shares are estimates.
import { structures } from './structures.mjs';
import { clearingAt, obstructed, walkable } from './venue-crowd.mjs';
import { trails, avenues, trailWidth, avenueWidth, visitor } from './footways.mjs';
import { M } from './map-scale.mjs';

export const groves = [
  [1146, 619], [1222, 552], [1291, 561], [1271, 644], [1210, 672],
];
const stores = structures.filter(s => s.name.startsWith('Main Street · ') && s.kind !== 'truck');
const footpaths = [];
for (const [lines, width] of [[trails, trailWidth], [avenues, avenueWidth]]) {
  for (const line of lines) for (let i = 2; i < line.length; i += 2) {
    const x = line[i - 2], y = line[i - 1], dx = line[i] - x, dy = line[i + 1] - y;
    if (y > 755 || y < 431) continue;
    footpaths.push({ x, y, dx, dy, radius: width / 2, d: dx * dx + dy * dy });
  }
}
function onTrail(p, padding) {
  for (const line of footpaths) {
    const { x, y, dx, dy, radius, d } = line;
    const t = Math.min(1, Math.max(0, ((p.x - x) * dx + (p.y - y) * dy) / d));
    if ((p.x - x - t * dx) ** 2 + (p.y - y - t * dy) ** 2 < (radius + padding) ** 2) return true;
  }
  return false;
}

function shopping(rng) {
  const s = stores[Math.floor(rng() * stores.length)];
  const north = s.y < 998;
  const toward = north ? 1 : -1;
  // Some people queue perpendicular to a kitchen, others browse a stall.
  // Offset the lines from the canopy edges and leave through traffic room.
  const food = s.kind === 'food';
  const dx = (rng() - 0.5) * (food ? 1.4 : s.width) / M;
  const dy = (s.depth / 2 + 0.55 + (food ? 12 : 6) * rng() ** 1.35) / M;
  return { x: s.x + dx, y: s.y + toward * dy + 0.01745 * dx, name: 'Main Street' };
}

// A person using a hammock is drawn from the visitor population, never
// added to it. The grid is an efficient spacing check limited to hammocks.
export function publicSpaces(site, low, stride, afternoon) {
  const hammocks = new Map();
  function shade(rng, k, attempt) {
    const hanging = k % 50 === 0 && attempt < 90;
    const byGrove = hanging || (k % 25 === 10 && attempt < 44);
    let x, y;
    if (byGrove) {
      const [gx, gy] = groves[Math.floor(k / 25 + k / 50) % groves.length];
      const a = rng() * Math.PI * 2, r = 18 * Math.sqrt(rng());
      x = gx + r * Math.cos(a);
      y = gy + r * Math.sin(a);
    } else {
      // All sides of the forest, including the wooded fringe north of
      // Ranch. Avoid campground lanes, backstage and the open large lawns.
      x = 1115 + 215 * rng();
      y = 484 + 217 * rng();
      if (x < 1129 - (y - 484) * 0.07 || x > 1284 + Math.min(46, (y - 484) * 0.6)) return null;
    }
    const p = { x: Math.fround(x), y: Math.fround(y), name: 'Sherwood Forest' };
    if (site?.canopy && !site.canopy[(Math.floor(p.y) - low) * stride + Math.floor(p.x) - low]) return null;
    for (let i = 4; i <= 6; i++) if (clearingAt(i, p)) return null;
    if (obstructed(p) || onTrail(p, hanging ? 1.6 : 0.3)) return null;
    const cell = Math.floor(x / 3) + 1024 * Math.floor(y / 3);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const h = hammocks.get(cell + i + j * 1024);
      if (h && ((x - h.x) ** 2 + (y - h.y) ** 2 < (hanging ? 9 : 1.1) || (hanging && !i && !j))) return null;
    }
    if (hanging) {
      const angle = k / 50 * Math.PI * (3 - Math.sqrt(5));
      const dx = 1.52 * Math.cos(angle), dy = 1.52 * Math.sin(angle);
      if (!walkable(x - dx, y - dy, x + dx, y + dy, 0.48)) return null;
      p.hammock = true;
      p.angle = angle;
      p.cell = cell;
    }
    return p;
  }
  return {
    sample(rng, k, attempt) {
      const slot = k % 25;
      // Leave slots 1–4 for the four entrance queues. These cohorts do
      // not depend on the number of radios or the chosen network model.
      if (attempt < 160 && (slot % 5 === 0 || slot === 12 || (afternoon && (slot === 6 || slot === 18))))
        return shade(rng, k, attempt);
      if (attempt < 90 && (slot === 7 || slot === 13 || (afternoon && slot === 23))) return shopping(rng);
      return visitor(rng, attempt < 4 ? k : -1, afternoon);
    },
    placed(p) {
      if (p.hammock) {
        hammocks.set(p.cell, p);
        delete p.cell;
      }
    },
  };
}
