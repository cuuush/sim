// Optional cache of expensive handheld paths. Never cache packet outcomes.
// Use a version tag and checksums of the actual numerical model inputs so a
// changed map, moved wearer or different radio budget invalidates the bundle.
import { structureRevision } from './structure-loss.mjs';
import { matrix, pathLoss, shadowNormal, shadowSlots, txPower } from './rf.mjs';
import { W, LOW, HIGH } from './scene.mjs';

function checksum(grid) {
  const words = new Uint32Array(grid.buffer, grid.byteOffset, grid.byteLength / 4);
  let value = 2166136261;
  for (let i = 0; i < words.length; i++) value = Math.imul(value ^ words[i], 16777619);
  return value >>> 0;
}
export function siteTag(site) {
  return [checksum(site.ground), checksum(site.canopy), checksum(site.cars)];
}

function pathSettings(c) {
  return [c.seed, c.shadow, c.handheld, c.cardGain, c.wear, c.crowdSlope, c.crowdCap, c.bodies, c.forest,
    ...(c.structures || c.venue2026 ? [structureRevision(c.venue2026, !!c.structures)] : [])];
}

export function geometryTag(terrain, c, nodes, density = checksum(terrain.density)) {
  const settings = [4, ...terrain.tag, density, c.users, ...pathSettings(c)];
  const slots = shadowSlots(nodes);
  const placements = new Float64Array(c.users * 8);
  for (let i = 0; i < c.users; i++) {
    const p = nodes[i];
    // Browser and Node trigonometry can differ by a few double-precision
    // ulps. Round only the key, far below the site grid's resolution.
    placements.set(
      [p.x, p.y, p.fx, p.fy, p.person, p.radioHeight, p.carry, slots[i]].map((value) =>
        Math.round((value ?? -100) * 1e8),
      ),
      8 * i,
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

// Moving audiences change the loss on a subset of the starting links.
// Store the exact changed Float32 bits, indexed against a validated base,
// without a source-specific coverage raster or any packet results.
export function packMotion(scan, start) {
  const { tag, users, loss } = scan;
  const header = new TextEncoder().encode(JSON.stringify({ tag, users, relativeTo: start.tag }));
  const offset = 4 + Math.ceil(header.byteLength / 4) * 4;
  const bytes = new Uint8Array(offset + 2 * users * (users - 1));
  new DataView(bytes.buffer).setUint32(0, header.length, true);
  bytes.set(header, 4);
  const delta = new Uint32Array(bytes.buffer, offset);
  const current = new Uint32Array(loss.buffer, loss.byteOffset, loss.length);
  const first = new Uint32Array(start.loss.buffer, start.loss.byteOffset, start.loss.length);
  const width = scan.nodes.length;
  for (let i = 1, k = 0; i < users; i++)
    for (let j = 0; j < i; j++) delta[k++] = current[i * width + j] ^ first[i * start.nodes.length + j];
  return bytes;
}

function readAsset(buffer) {
  if (!buffer) return null;
  try {
    const len = new DataView(buffer).getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, len)));
    const data = new Float32Array(buffer, 4 + Math.ceil(len / 4) * 4);
    if (!Number.isInteger(header.users) || header.users < 1 || header.users > 1000) return null;
    return { ...header, data };
  } catch {
    return null;
  }
}

export function unpackPaths(buffer, start) {
  const asset = readAsset(buffer);
  if (!asset || asset.from != null) return null;
  const { tag, users, power, heatSource = 0, data } = asset;
  const count = (users * (users - 1)) / 2;
  if (asset.relativeTo != null) {
    if (start?.tag !== asset.relativeTo || start?.users !== users || data.length !== count) return null;
    const first = new Uint32Array(start.loss.buffer, start.loss.byteOffset, start.loss.length);
    const delta = new Uint32Array(data.buffer, data.byteOffset, count);
    const bits = new Uint32Array(count);
    for (let i = 1, k = 0; i < users; i++)
      for (let j = 0; j < i; j++, k++) bits[k] = first[i * start.nodes.length + j] ^ delta[k];
    return { tag, loss: { users, triangle: new Float32Array(bits.buffer) } };
  }
  if (data.length !== count + 210 * 210) return null;
  // Keep a view into the file. Expanding all five minutes here would
  // retain a second square matrix per minute even after tracing the poles.
  const loss = { users, triangle: data.subarray(0, count) };
  return { tag, loss, power, heatSource, heat: data.subarray(count) };
}

// Growth files contain only new handheld rows, omitting both the field
// and the prefix already present on the phone. The full-scene signature
// validates the actual owners, shadow IDs, geometry and density at this time.
function growthRows(buffer, tag, first, size) {
  const asset = readAsset(buffer);
  if (!asset || asset.tag !== tag || asset.from !== first || asset.users !== size) return;
  const offset = (first * (first - 1)) / 2;
  if (asset.data.length !== (size * (size - 1)) / 2 - offset) return;
  return (i, j) => (i < size && i >= first ? asset.data[(i * (i - 1)) / 2 - offset + j] : undefined);
}

// Keep mast signatures outside the transferable snapshot. A planner often
// tests one additional pole at several heights. Capture numbers at trace
// time, since dragging a beacon can mutate its original object in place.
const signatures = new WeakMap();

// A moved wearer changes the density grid near both endpoints of the move.
// Other radios may cross those cells even if neither endpoint has moved.
// Cover the exact changed cells with a few conservative discs. Each cell
// spans 2 map units. A centre within 8 units on each axis puts its farthest
// corner at most 9*sqrt(2) units away. Larger edits use the summed region grid below.
function affectedCells(before, after) {
  const discs = [];
  for (let i = 0; i < after.length; i++) {
    if (before[i] === after[i]) continue;
    const x = LOW + 2 * (i % W) + 1,
      y = LOW + 2 * Math.floor(i / W) + 1;
    if (discs.some((d) => Math.abs(x - d.x) <= 8 && Math.abs(y - d.y) <= 8)) continue;
    if (discs.length >= 4) return changedRegion(before, after);
    discs.push({ x, y });
  }
  return discs.length ? (a, b) => crosses(a, b, discs) : () => false;
}

// For a moving audience the changed density cells can cover many separate
// patches. Summed rectangles reject unchanged stretches of each radio ray.
// Split ambiguous rectangles until they touch only a few grid cells.
// A false positive costs a fresh trace. Unchanged rays retain exact Float32 loss.
function changedRegion(before, after) {
  const stride = W + 1;
  const prefix = new Uint32Array(stride * stride);
  for (let y = 0; y < W; y++) {
    let changed = 0;
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (before[i] !== after[i]) changed++;
      prefix[(y + 1) * stride + x + 1] = prefix[y * stride + x + 1] + changed;
    }
  }
  function touched(ax, ay, bx, by) {
    // Expand bounds by a tiny fraction of one cell to include points on
    // grid edges regardless of the direction used by the original RF trace.
    const left = Math.max(0, Math.floor(Math.min(ax, bx) - 1e-7));
    const right = Math.min(W, Math.floor(Math.max(ax, bx) + 1e-7) + 1);
    const top = Math.max(0, Math.floor(Math.min(ay, by) - 1e-7)) * stride;
    const bottom = Math.min(W, Math.floor(Math.max(ay, by) + 1e-7) + 1) * stride;
    if (prefix[bottom + right] - prefix[top + right] === prefix[bottom + left] - prefix[top + left])
      return false;
    if (Math.max(Math.abs(ax - bx), Math.abs(ay - by)) <= 3) return true;
    const mx = (ax + bx) / 2, my = (ay + by) / 2;
    return touched(ax, ay, mx, my) || touched(mx, my, bx, by);
  }
  return (a, b) => touched((a.x - LOW) / 2, (a.y - LOW) / 2, (b.x - LOW) / 2, (b.y - LOW) / 2);
}

function crosses(a, b, discs) {
  for (const p of discs) {
    if (
      p.x < Math.min(a.x, b.x) - 13 ||
      p.x > Math.max(a.x, b.x) + 13 ||
      p.y < Math.min(a.y, b.y) - 13 ||
      p.y > Math.max(a.y, b.y) + 13
    )
      continue;
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const cross = (p.x - a.x) * dy - (p.y - a.y) * dx;
    if (cross * cross <= 169 * (dx * dx + dy * dy)) return true;
  }
  return false;
}

// Reuse exact stored loss, including the original pair's shadow draw,
// when shrinking/reordering a fleet or moving a person. Pose keys capture
// primitive values at trace time, even if a caller edits nodes in place.
function linkLookup(previous, state, nodes) {
  const old = signatures.get(previous);
  if (!old || old.model !== state.model || old.hash !== checksum(old.density)) return;
  const changed = affectedCells(old.density, state.density);
  if (nodes.some((p) => p.x < LOW || p.y < LOW || p.x >= HIGH || p.y >= HIGH)) return;
  const ids = new Map(old.poses.map((key, i) => [key, i]));
  const rows = state.poses.map((key) => ids.get(key));
  const width = old.poses.length;
  return (i, j) => {
    if (rows[i] == null || rows[j] == null || changed(nodes[i], nodes[j])) return;
    return previous.loss[rows[i] * width + rows[j]];
  };
}

function pathState(terrain, c, nodes, hash, slots) {
  return {
    hash,
    density: terrain.density,
    model: JSON.stringify([...terrain.tag, ...pathSettings(c)]),
    poses: nodes.map((p, i) =>
      JSON.stringify([
        slots[i],
        p.x,
        p.y,
        p.fx,
        p.fy,
        p.person,
        p.carry,
        p.beacon ? (p.radioHeight ?? c.mast) : p.radioHeight,
        p.beacon ? c.beaconGain : null,
      ]),
    ),
  };
}

// Live and long message replays only need loss for radios that transmit.
// Spare the worker an entire half-minute matrix when one sender keys up.
// Checked starting geometry can supply unchanged pairs. Changed endpoints
// and crowd ray intersections use the same trace and Float32 rounding as matrix().
export function lazyRows(terrain, c, nodes, start) {
  const n = nodes.length, slots = shadowSlots(nodes);
  const state = pathState(terrain, c, nodes, checksum(terrain.density), slots);
  const lookup = linkLookup(start, state, nodes);
  const rows = [];
  return from => {
    if (rows[from]) return rows[from];
    const row = new Float32Array(n);
    for (let j = 0; j < n; j++) {
      if (j === from) { row[j] = Infinity; continue; }
      const known = rows[j]?.[from] ?? lookup?.(from, j);
      if (known !== undefined) { row[j] = known; continue; }
      const first = slots[from] > slots[j] ? from : j, second = first === from ? j : from;
      row[j] = pathLoss(terrain, c, nodes[first], nodes[second]) + shadowNormal(c.seed, slots[from], slots[j]) * c.shadow;
    }
    return rows[from] = row;
  };
}

export function snapshot(terrain, c, nodes, previous, bundle, collect, extension) {
  const hash = checksum(terrain.density);
  const tag = geometryTag(terrain, c, nodes, hash);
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
  const state = pathState(terrain, c, nodes, hash, shadowSlots(nodes));
  // A matched geometry tag covers all handhelds and the entire terrain.
  // Reuse a mast link only when both endpoints also retain their slots.
  const old = cached?.tag === tag ? signatures.get(cached) : null;
  const retained = old ? state.poses.slice(c.users).map((key, i) => key === old.poses[i + c.users]) : null;
  // Optional attribution for interactive sensitivity checks. Preserve the fast
  // path on a cache hit. Missing terms can be computed on demand.
  const terms = !cached && collect ? collect(nodes.length) : undefined;
  const lookup =
    !cached && !terms && previous
      ? linkLookup(previous, state, nodes)
      : extension && cached === previous && previous
        ? growthRows(extension, tag, previous.users, c.users)
        : null;
  const loss = matrix(terrain, c, nodes, cached?.loss, terms?.record, cached?.users, retained, lookup);
  const scan = { tag, nodes, terrain, loss, terms, users: c.users };
  signatures.set(scan, state);
  return scan;
}

// Paired experiments keep the original walk plans and clock, including
// sub-minute GPS and RF samples, but use the study's actual radios. A long
// walk can outlast the experiment by many minutes. Trace only visited frames.
export function studyScans(scans, build) {
  const base = scans[0].movementBase;
  if (!base) return scans.map(build);
  const paths = scans.map((original, i) => {
    if (!i) return build(original, i);
    let scan;
    const get = () => (scan ??= build(original, i));
    return {
      get nodes() { return get().nodes; },
      get terrain() { return get().terrain; },
      get loss() { return get().loss; },
    };
  });
  paths[0].movementBase = { ...base, nodes: paths[0].nodes };
  return paths;
}

export function rasterKey(scan, c, source) {
  const node = scan.nodes[source];
  // The illustrated median field uses a generic receiver and no random
  // shadow. Resizing the fleet, reordering owners or changing the shadow
  // seed cannot alter it when this sender and the physical scene are fixed.
  return JSON.stringify([
    ...scan.terrain.tag,
    signatures.get(scan)?.hash ?? checksum(scan.terrain.density),
    c.handheld,
    c.cardGain,
    c.wear,
    c.crowdSlope,
    c.crowdCap,
    c.bodies,
    c.forest,
    ...(c.structures || c.venue2026 ? [structureRevision(c.venue2026, !!c.structures)] : []),
    node.x,
    node.y,
    node.fx,
    node.fy,
    node.person,
    node.carry,
    node.radioHeight,
    txPower(c, node),
    ...(node.beacon ? [node.radioHeight ?? c.mast, c.beaconGain] : []),
  ]);
}
