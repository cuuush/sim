// Optional cache of expensive handheld paths. Never cache packet outcomes.
// Use a version tag and checksums of the actual numerical model inputs so a
// changed map, moved wearer or different radio budget invalidates the bundle.
import { matrix, shadowSlots, txPower } from './rf.mjs';

function checksum(grid) {
  const words = new Uint32Array(grid.buffer, grid.byteOffset, grid.byteLength / 4);
  let value = 2166136261;
  for (let i = 0; i < words.length; i++) value = Math.imul(value ^ words[i], 16777619);
  return value >>> 0;
}
export function siteTag(site) {
  return [checksum(site.ground), checksum(site.canopy), checksum(site.cars)];
}

export function geometryTag(terrain, c, nodes) {
  const settings = [
    3,
    ...terrain.tag,
    checksum(terrain.density),
    c.users,
    c.seed,
    c.shadow,
    c.handheld,
    c.cardGain,
    c.wear,
    c.crowdSlope,
    c.crowdCap,
    c.bodies,
    c.forest,
  ];
  const slots = shadowSlots(nodes);
  const placements = new Float64Array(c.users * 7);
  for (let i = 0; i < c.users; i++) {
    const p = nodes[i];
    // Browser and Node trigonometry can differ by a few double-precision
    // ulps. Round only the key, far below the site grid's resolution.
    placements.set(
      [p.x, p.y, p.fx, p.fy, p.person, p.radioHeight, slots[i]].map((value) =>
        Math.round((value ?? -100) * 1e8),
      ),
      7 * i,
    );
  }
  return [...settings, checksum(placements)].join(',');
}

// Store the lower triangle and the original sender's median display field.
// Header length (bytes) is padded to a multiple of four for the Float32 view.
export function packPaths(tag, loss, users, heat, power, heatSource) {
  const header = new TextEncoder().encode(JSON.stringify({ tag, users, power, heatSource }));
  const start = 4 + Math.ceil(header.byteLength / 4) * 4;
  const count = (users * (users - 1)) / 2;
  const bytes = new Uint8Array(start + 4 * (count + heat.length));
  new DataView(bytes.buffer).setUint32(0, header.length, true);
  bytes.set(header, 4);
  const data = new Float32Array(bytes.buffer, start);
  const width = Math.sqrt(loss.length);
  for (let i = 1; i < users; i++) data.set(loss.subarray(i * width, i * width + i), (i * (i - 1)) / 2);
  data.set(heat, count);
  return bytes;
}

export function unpackPaths(buffer) {
  if (!buffer) return null;
  try {
    const len = new DataView(buffer).getUint32(0, true);
    const {
      tag,
      users,
      power,
      heatSource = 0,
    } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, len)));
    const data = new Float32Array(buffer, 4 + Math.ceil(len / 4) * 4);
    const count = (users * (users - 1)) / 2;
    if (!Number.isInteger(users) || users < 1 || users > 1000 || data.length !== count + 210 * 210)
      return null;
    const loss = new Float32Array(users * users);
    for (let i = 1; i < users; i++) {
      for (let j = 0; j < i; j++) loss[i * users + j] = loss[j * users + i] = data[(i * (i - 1)) / 2 + j];
    }
    return { tag, loss, power, heatSource, heat: data.slice(count) };
  } catch {
    return null;
  }
}

// Keep mast signatures outside the transferable snapshot. A planner often
// tests one additional pole at several heights. Capture numbers at trace
// time, since dragging a beacon can mutate its original object in place.
const mastKeys = new WeakMap();

export function snapshot(terrain, c, nodes, previous, bundle, collect) {
  const tag = geometryTag(terrain, c, nodes);
  let cached = previous?.tag === tag ? previous : bundle?.tag === tag ? bundle : null;
  // A fleet increase appends owners. The old square of links still has the
  // same IDs and shadow draws when its own signature is unchanged. Never
  // copy the old camp rows, which now belong to new handhelds.
  if (
    !cached &&
    previous?.users < c.users &&
    previous.tag === geometryTag(terrain, { ...c, users: previous.users }, nodes)
  ) {
    cached = previous;
  }
  const slots = shadowSlots(nodes);
  const keys = nodes
    .slice(c.users)
    .map((p, i) => JSON.stringify([slots[i + c.users], p.x, p.y, p.radioHeight ?? c.mast, c.beaconGain]));
  // A matched geometry tag covers all handhelds and the entire terrain.
  // Reuse a mast link only when both endpoints also retain their slots.
  const old = cached?.tag === tag ? mastKeys.get(cached) : null;
  const retained = old ? keys.map((key, i) => key === old[i]) : null;
  // Optional attribution for interactive sensitivity checks. Preserve the fast
  // path on a cache hit. Missing terms can be computed on demand.
  const terms = !cached && collect ? collect(nodes.length) : undefined;
  const loss = matrix(terrain, c, nodes, cached?.loss, terms?.record, cached?.users, retained);
  const scan = { tag, nodes, terrain, loss, terms, users: c.users };
  mastKeys.set(scan, keys);
  return scan;
}

export function rasterKey(scan, c, source) {
  const node = scan.nodes[source];
  return JSON.stringify([
    scan.tag,
    source,
    txPower(c, node),
    ...(node.beacon ? [node.x, node.y, node.radioHeight ?? c.mast, c.beaconGain] : []),
  ]);
}
