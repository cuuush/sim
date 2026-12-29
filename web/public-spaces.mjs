import { structures } from './structures.mjs';
import { clearingAt, obstructed } from './venue-crowd.mjs';
import { trails, avenues, trailWidth, avenueWidth, visitor } from './footways.mjs';
import { M } from './map-scale.mjs';
import { audienceTent, sunShades } from './entrance.mjs';
import { insideVenue } from './perimeter.mjs';

import { silentFloorAt, silentVisitor, goodLifeVisitor } from './side-stages.mjs';

const stores = structures.filter(s => s.name.startsWith('Main Street · ') && s.kind !== 'truck');
const shadeSeats = sunShades.filter(s => s.name.startsWith('Main Street · '));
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
  // The workshop and shade seats use the same Main Street visitor pool.
  // These shares are illustrative, not measured occupancy or a capacity.
  const dwell = rng();
  if (dwell < 0.33) {
    const t = dwell < 0.10 ? audienceTent : shadeSeats[Math.floor(rng() * shadeSeats.length)];
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * 0.56 / M;
    return { x: t.x + r * t.width * Math.cos(a), y: t.y + r * t.depth * Math.sin(a), name: 'Main Street' };
  }
  const s = stores[Math.floor(rng() * stores.length)];
  const north = s.y < 998;
  const toward = north ? 1 : -1;
  // Some people queue perpendicular to a kitchen, others browse a stall.
  // Offset the lines from the canopy edges and leave through traffic room.
  const food = s.kind === 'food';
  const dx = (rng() - 0.5) * (food ? 1.8 : s.width) / M;
  const reach = food ? 6 + 7 * ((s.booth * 0.618034) % 1) : 9;
  const dy = (s.depth / 2 + 0.55 + reach * rng() ** 1.35) / M;
  return { x: s.x + dx, y: s.y + toward * dy + 0.01745 * dx, name: 'Main Street' };
}

// Use the same visitor pool for forest paths, queues and the two smaller
// performances. The audience shares are estimates. Each slot represents 4%
// of the visitors outside the seven scheduled audiences and camps.
export function publicSpaces(site, low, stride, afternoon) {
  function shade(rng) {
    const x = 1115 + 215 * rng(), y = 484 + 217 * rng();
    if (x < 1129 - (y - 484) * 0.07 || x > 1284 + Math.min(46, (y - 484) * 0.6)) return null;
    const p = { x: Math.fround(x), y: Math.fround(y), name: 'Sherwood Forest' };
    if (site?.canopy && !site.canopy[(Math.floor(p.y) - low) * stride + Math.floor(p.x) - low]) return null;
    for (let i = 4; i <= 6; i++) if (clearingAt(i, p)) return null;
    if (silentFloorAt(p) || obstructed(p) || onTrail(p, 0.3) || !insideVenue(p.x, p.y)) return null;
    return p;
  }
  return {
    sample(rng, k, attempt) {
      const slot = k % 25;
      // Slots 1–4 reach the entrance queues via visitor().
      if (attempt < 160) {
        if (slot === 8) return silentVisitor(rng);
        if (!afternoon && slot === 9) return goodLifeVisitor(rng);
        if (slot % 5 === 0 || slot === 12 || (afternoon && (slot === 6 || slot === 18))) return shade(rng);
      }
      if (attempt < 90 && (slot === 7 || slot === 13 || (afternoon && slot === 23))) return shopping(rng);
      return visitor(rng, attempt < 4 ? k : -1, afternoon);
    },
  };
}
