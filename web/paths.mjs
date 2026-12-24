// Optional cache of expensive handheld paths. Never cache packet outcomes.
// Use a version tag and checksums of the actual numerical model inputs so a
// changed map, moved wearer or different radio budget invalidates the bundle.
import { matrix, txPower } from './rf.mjs';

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
    1,
    ...terrain.tag,
    checksum(terrain.density),
    c.users,
    c.seed,
    c.shadow,
    c.handheld,
    c.cardGain,
    c.wear,
    c.crowdSlope,
    c.bodies,
    c.forest,
  ];
  const placements = new Float64Array(c.users * 4);
  for (let i = 0; i < c.users; i++) {
    const p = nodes[i];
    // Browser and Node trigonometry can differ by a few double-precision
    // ulps. Round only the key, far below the site grid's resolution.
    placements.set([p.x, p.y, p.fx, p.fy].map((value) => Math.round(value * 1e8)), 4 * i);
  }
  return [...settings, checksum(placements)].join(',');
}

// Store the lower triangle and the original sender's median display field.
// Header length (bytes) is padded to a multiple of four for the Float32 view.
export function packPaths(tag, loss, users, heat, power) {
  const header = new TextEncoder().encode(JSON.stringify({ tag, users, power }));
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
    const { tag, users, power } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, len)));
    const data = new Float32Array(buffer, 4 + Math.ceil(len / 4) * 4);
    const count = (users * (users - 1)) / 2;
    if (!Number.isInteger(users) || users < 1 || users > 1000 || data.length !== count + 210 * 210)
      return null;
    const loss = new Float32Array(users * users);
    for (let i = 1; i < users; i++) {
      for (let j = 0; j < i; j++) loss[i * users + j] = loss[j * users + i] = data[(i * (i - 1)) / 2 + j];
    }
    return { tag, loss, power, heat: data.subarray(count) };
  } catch {
    return null;
  }
}

export function snapshot(terrain, c, nodes, previous, bundle) {
  const tag = geometryTag(terrain, c, nodes);
  const cached = previous?.tag === tag ? previous : bundle?.tag === tag ? bundle : null;
  // Beacons always follow the handhelds, so their new shadow draws retain
  // their normal position in the seeded stream, even when some are removed.
  const loss = matrix(terrain, c, nodes, cached?.loss);
  return { tag, nodes, terrain, loss };
}

export function rasterKey(scan, c, source) {
  const node = scan.nodes[source];
  return JSON.stringify([
    scan.tag,
    source,
    txPower(c, node),
    ...(node.beacon ? [node.x, node.y, c.mast, c.beaconGain] : []),
  ]);
}
