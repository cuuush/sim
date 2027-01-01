import { clearSpot, stages, movement } from './scene.mjs';
import { densityOf, normalAt, pathLoss, shadowSlots, txPower } from './rf.mjs';

// Fixed handhelds face no particular direction. Place the GA listener in
// Gigawatt's central aisle so changes in parking never put it under a roof.
export const listenerPoints = [
  ...stages.slice(0, 3).map(({ name, x, y }) => ({ name, x, y })),
  { name: 'Entrance', x: 904, y: 968 },
  { name: 'GA camping', x: 623.5, y: 1118 },
];

const festivalPoints = [...listenerPoints, ...stages.slice(3).map(({ name, x, y }) => ({ name, x, y }))];
// Extra listening positions for the live map, inside modeled camping
// interiors. They sample one spot each and are never mesh participants.
const mapPoints = [
  ...festivalPoints,
  { name: 'Higher Love', x: 765, y: 550 },
  { name: 'Good Life', x: 1489, y: 710 },
  { name: 'Camp AC', x: 226, y: 858 },
  { name: 'Back 40', x: 1440, y: 1234 },
  { name: 'Lucky Lake', x: 884, y: 1366 },
];
const losses = new WeakMap();
const intermediate = new WeakMap();

// A modem change can activate previously silent senders. Retain the
// changed cells relative to a minute grid, so these new paths don't require
// another 50,000-person walk. Store exact replacements, never rounded deltas.
function changes(reference, density, nodes, base) {
  const spans = [];
  let count = 0;
  for (let i = 0; i < density.length; i++) {
    if (density[i] === reference[i]) continue;
    const start = i;
    while (i < density.length && density[i] !== reference[i]) i++;
    count += i - start;
    spans.push(start, i);
    // Bound each optional patch to 128 KiB of grid data.
    if (count + spans.length > 32768) return null;
  }
  const values = new Float32Array(count);
  for (let i = 0, k = 0; i < spans.length; i += 2)
    for (let j = spans[i]; j < spans[i + 1]; j++) values[k++] = density[j];
  // movement() supplies new x, y and heading values only for walkers.
  const pose = new Float64Array(nodes.length * 4);
  nodes.forEach((node, i) => {
    if (node === base.nodes[i]) pose[i * 4] = NaN;
    else pose.set([node.x, node.y, node.fx, node.fy], i * 4);
  });
  return { spans: Uint32Array.from(spans), values, pose };
}

// Refine the passive probes without a second full N² radio matrix. Keep
// only the last intermediate crowd grid in memory. Received-path losses
// survive a preset change but are invalidated by new motion geometry.
export const monitorSeconds = 15;
export function listeners(c, scans, threshold, routeTime = t => t, rolling = false) {
  if (scans.some((scan) => !('terrain' in scan))) return null;
  // Use one independent shadow draw per transmitter and listener. Matching
  // the matrix model, keep each pair's draw fixed across all waypoints.
  // Parking is fixed for the simulation. Keep the listener at a walkable
  // point even when a custom parking layout occupies the nominal location.
  const sites = !c.festivalLayout ? listenerPoints : c.campListeners ? mapPoints : festivalPoints;
  const points = sites.map((point) => {
    const free = clearSpot(scans[0].terrain, point);
    if (!free) throw Error('No open ground for the ' + point.name + ' listener');
    return free === point ? point : { ...point, ...free };
  });
  // Reserve the published 500-card layout's slots for existing radios.
  // Growing the crowd or inserting a mast must not redraw a fixed link.
  // Keep the original primary and forest shadow draws bit-for-bit stable.
  // Appending a map listener must never re-roll an existing RF path.
  const count = listenerPoints.length;
  const extra = festivalPoints.length - count;
  function shadowAt(slot, i) {
    if (i < count) return normalAt(c.seed + 97713, slot * count + i);
    if (i < festivalPoints.length) return normalAt(c.seed + 108009, slot * extra + i - count);
    return normalAt(c.seed + 118005 + i, slot);
  }
  const shadow = shadowSlots(scans[0].nodes).map(slot => points.map((_, i) => c.shadow * shadowAt(slot, i)));
  // Only trace links from actual transmitters, once per snapshot.
  const base = scans.length > 1 && scans[0].movementBase;
  const perMinute = base ? 60 / monitorSeconds : 1;
  const cache = Array.from({ length: (scans.length - 1) * perMinute + 1 }, () => []);
  let lastTick = -1,
    moving;
  function frame(tick) {
    if (tick % perMinute === 0) return scans[tick / perMinute];
    if (lastTick !== tick) {
      const reference = scans[Math.round(tick / perMinute)].terrain.density;
      const key = keys[tick];
      if (key.reference === reference && key.patch) {
        const { spans, values, pose } = key.patch;
        const density = moving?.terrain.density ?? new Float32Array(reference.length);
        density.set(reference);
        for (let i = 0, k = 0; i < spans.length; i += 2)
          for (let j = spans[i]; j < spans[i + 1]; j++) density[j] = values[k++];
        moving = { nodes: base.nodes, pose, terrain: { ...scans[0].terrain, density } };
      } else {
        const { nodes, people } = movement(base, c, tick * monitorSeconds);
        const density = densityOf(people);
        // A rolling run never seeks backwards or repeats an earlier
        // geometry. Avoid pinning every minute grid for a long walk.
        if (!rolling && !base.festivalProgram) {
          key.reference = reference;
          key.patch = changes(reference, density, nodes, base);
        }
        moving = { nodes, terrain: { ...scans[0].terrain, density } };
      }
      lastTick = tick;
    }
    return moving;
  }
  const keys = scans.map((scan) => scan);
  if (base) {
    const motion = JSON.stringify([
      c.flow,
      !!c.turnover,
      c.setMotion,
      c.moveShare,
      c.departShare,
      c.setStage,
      c.scene,
      c.split,
      c.crowdSeed,
      c.attendees,
      c.stage,
      c.camp,
      c.festivalLayout,
    ]);
    let saved = intermediate.get(scans[0]);
    if (saved?.motion !== motion || saved.base !== base || saved.extra.length !== cache.length) {
      saved = { motion, base, extra: cache.map(() => ({})) };
      intermediate.set(scans[0], saved);
    }
    // The Ranch check-in can change one route mid-run. Don't share
    // receiver losses or density patches with a different outcome.
    if (base.festivalProgram === 'friday-meet') {
      for (let k = 0; k < cache.length; k++) keys[k] = {};
    } else {
      const extra = saved.extra;
      for (let k = 0; k < cache.length; k++) keys[k] = k % perMinute ? extra[k] : scans[k / perMinute];
    }
  }
  // Reuse geometry on a modem sweep. Threshold, shadow and TX power
  // are applied per run. A new snapshot always invalidates these losses.
  const tag = JSON.stringify([
    points,
    c.handheld,
    c.cardGain,
    c.mast,
    c.beaconGain,
    c.wear,
    c.bodies,
    c.forest,
    !!c.structures,
    !!c.venue2026,
    c.carryMix,
    c.crowdSlope,
    c.crowdCap,
  ]);
  function reading(scan, from, time = scan * 60) {
    if (base) scan = Math.max(0, Math.min(cache.length - 1, Math.round(routeTime(time) / monitorSeconds)));
    if (!cache[scan][from]) {
      const sender = scans[0].nodes[from],
        power = txPower(c, sender);
      const current = keys[scan];
      if (losses.get(current)?.tag !== tag) losses.set(current, { tag, from: [] });
      const links = losses.get(current).from;
      if (!links[from]) {
        const { nodes, terrain, pose } = frame(scan);
        const k = from * 4;
        const radio =
          pose && !Number.isNaN(pose[k])
            ? { ...nodes[from], x: pose[k], y: pose[k + 1], fx: pose[k + 2], fy: pose[k + 3] }
            : nodes[from];
        links[from] = points.map((point) => pathLoss(terrain, c, radio, point));
      }
      const levels = links[from].map((loss, i) => power - loss - shadow[from][i]);
      cache[scan][from] = { levels, heard: levels.map(dbm => dbm >= threshold) };
    }
    return cache[scan][from];
  }
  return {
    points,
    heard: (scan, from, time) => reading(scan,from,time).heard,
    levels: (scan, from, time) => reading(scan,from,time).levels,
  };
}
