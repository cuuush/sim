import { random, stages } from './scene.mjs';
import { pathLoss, txPower } from './rf.mjs';

// Fixed handhelds face no particular direction. Place the GA listener in
// Gigawatt's central aisle so changes in parking never put it under a roof.
export const listenerPoints = [
  ...stages.slice(0, 3).map(({ name, x, y }) => ({ name, x, y })),
  { name: 'Entrance', x: 904, y: 968 },
  { name: 'GA camping', x: 623.5, y: 1118 },
];

const festivalPoints = [...listenerPoints, ...stages.slice(3).map(({ name, x, y }) => ({ name, x, y }))];
const losses = new WeakMap();
export function listeners(c, scans, threshold) {
  if (scans.some((scan) => !scan.terrain)) return null;
  // Use one independent shadow draw per transmitter and listener. Matching
  // the matrix model, keep each pair's draw fixed across all waypoints.
  const points = c.festivalLayout ? festivalPoints : listenerPoints;
  const primary = random(c.seed + 97713),
    extra = random(c.seed + 108009);
  const shadow = scans[0].nodes.map(() =>
    points.map((point, i) => {
      const rng = i < listenerPoints.length ? primary : extra;
      return c.shadow * Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
    }),
  );
  // Only trace links from actual transmitters, once per snapshot.
  const cache = scans.map(() => []);
  // Reuse geometry on a modem sweep. Threshold, shadow and TX power
  // are applied per run. A new snapshot always invalidates these losses.
  const tag = JSON.stringify([
    points.length,
    c.handheld,
    c.cardGain,
    c.mast,
    c.beaconGain,
    c.wear,
    c.bodies,
    c.forest,
    c.crowdSlope,
    c.crowdCap,
  ]);
  function heard(scan, from) {
    if (!cache[scan][from]) {
      const { nodes, terrain } = scans[scan];
      const sender = nodes[from],
        power = txPower(c, sender);
      const current = scans[scan];
      if (losses.get(current)?.tag !== tag) losses.set(current, { tag, from: [] });
      const links = losses.get(current).from;
      links[from] ??= points.map((point) => pathLoss(terrain, c, sender, point));
      cache[scan][from] = links[from].map((loss, i) => power - loss - shadow[from][i] >= threshold);
    }
    return cache[scan][from];
  }
  return { points, heard };
}
