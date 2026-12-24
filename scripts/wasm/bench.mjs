// Standalone CPU experiment. All numerical comparisons are at Float64
// precision before shadow, conversion to the Float32 cache or packet logic.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { siteData } from '../radio_audit.mjs';
import {
  W,
  LOW,
  HIGH,
  M,
  clearSpot,
  distance,
  festivalDefaults,
  festivalScenarios,
  generate,
} from '../../web/scene.mjs';
import {
  antennaHeight,
  crowdLoss,
  densityOf,
  freeSpace,
  index,
  knife,
  pathLoss,
  reflection,
  wavelength,
} from '../../web/rf.mjs';

const bytes = readFileSync(process.argv[2]);
const quick = process.argv.includes('--quick');
const started = performance.now();
const { instance } = await WebAssembly.instantiate(bytes);
const wasm = instance.exports;
const buffer = wasm.memory.buffer;
const result = new Float64Array(buffer, wasm.result.value, 8);
assert.deepEqual([W, LOW, HIGH], [840, 60, 1740]);
console.log(
  `Node ${process.version} ${process.arch}, ${bytes.length} B binary, ${buffer.byteLength} B linear memory, ${(performance.now() - started).toFixed(1)} ms initialization`,
);

function copyGrids(site, keys) {
  const begin = performance.now();
  for (const key of keys) {
    const values = site[key];
    assert.equal(values.length, W * W * ({ canopy: 4, cars: 16 }[key] ?? 1));
    new values.constructor(buffer, wasm[key].value, values.length).set(values);
  }
  console.log(`${keys.join('/')} copy ${(performance.now() - begin).toFixed(1)} ms`);
}

const owner = (p) =>
  !p.beacon && Number.isInteger(p.person) && p.person >= 0 ? index(Math.fround(p.x), Math.fround(p.y)) : -1;
const wearable = (p, x, y) => (p.beacon ? 0 : 1 + 0.5 * (p.fx === undefined ? 0 : p.fx * x + p.fy * y));

// Recreate the inexpensive pathLoss wrapper so the experiment needs no hooks
// in production. A change in production is checked by the paired assertions.
function candidate(site, c, a, b, exposure) {
  const d = Math.max(1, distance(a, b)),
    dx = b.x - a.x,
    dy = b.y - a.y;
  const ha = antennaHeight(c, a),
    hb = antennaHeight(c, b);
  const za = site.ground[index(a.x, a.y)] + ha,
    zb = site.ground[index(b.x, b.y)] + hb;
  const parking = !(Math.min(a.x, b.x) > 918 && Math.max(a.x, b.x) < 1361 && Math.max(a.y, b.y) < 1040);
  wasm.trace(
    a.x,
    a.y,
    dx,
    dy,
    za,
    zb,
    d,
    (d * d) / (2 * (4 / 3) * 6371000),
    wavelength,
    Math.ceil(d / (parking ? 0.75 : 1.5)),
    parking,
    owner(a),
    a.person === b.person ? -1 : owner(b),
  );
  const v = result[4] ? Math.sqrt((2 * result[4] * result[5]) / (wavelength * d)) : result[2];
  const combined = result[6]
    ? Math.sqrt((2 * result[6] * result[7]) / (wavelength * d))
    : Math.max(v, result[3]);
  const flat = knife(-Math.sqrt((8 * ha * hb) / (wavelength * d)));
  const terrain = Math.max(0, knife(v) - flat);
  const vehicle = Math.max(0, knife(combined) - flat - terrain);
  const forest = 26.5 * (1 - Math.exp((-0.17 * result[0]) / 26.5)) * c.forest;
  const people = result[1];
  const ux = (dx * M) / d,
    uy = (dy * M) / d;
  const facing = (wearable(a, ux, uy) + wearable(b, -ux, -uy)) * c.bodies;
  if (exposure) Object.assign(exposure, { people, forest, vehicle, facing });
  const gain = (a.beacon ? c.beaconGain : c.cardGain) + (b.beacon ? c.beaconGain : c.cardGain);
  return (
    freeSpace(Math.hypot(d, za - zb)) +
    reflection(d, ha, hb) +
    terrain +
    vehicle +
    forest +
    crowdLoss(c, people) +
    c.wear * facing -
    gain
  );
}

const reference = (site, c, a, b, terms) => pathLoss(site, c, a, b, null, terms);

function validate(site, c, a, b) {
  const actual = {},
    expected = {};
  const loss = reference(site, c, a, b, expected);
  assert.ok(Number.isFinite(loss));
  assert.equal(candidate(site, c, a, b, actual), loss);
  assert.deepEqual(actual, expected);
}

function run(site, c, from, to, label) {
  const block = quick ? 256 : 1024;
  const ratios = [];
  let js = 0,
    simd = 0;
  const output = new Float64Array(block);
  const expected = new Float64Array(block);
  function measure(fn, start, count, array) {
    const before = process.threadCpuUsage();
    for (let i = 0; i < count; i++) array[i] = fn(site, c, from[start + i], to[start + i]);
    const dt = process.threadCpuUsage(before);
    return dt.user + dt.system;
  }
  // Alternate order by block to reduce sensitivity to CPU frequency changes.
  // Compare each ray, including the warmup. The last short block is included
  // in the totals but excluded from the median of full-size paired blocks.
  for (let pass = -2; pass * block < from.length; pass++) {
    const start = Math.max(0, pass) * block;
    const count = Math.min(block, from.length - start);
    validate(site, c, from[start], to[start]);
    let x, y;
    if (pass % 2) {
      x = measure(reference, start, count, expected);
      y = measure(candidate, start, count, output);
    } else {
      y = measure(candidate, start, count, output);
      x = measure(reference, start, count, expected);
    }
    for (let i = 0; i < count; i++) {
      assert.ok(Number.isFinite(expected[i]));
      assert.equal(output[i], expected[i], `${label} ray ${start + i}`);
    }
    if (pass < 0) continue;
    js += x;
    simd += y;
    if (count === block && x > 0 && y > 0) ratios.push(x / y);
  }
  ratios.sort((a, b) => a - b);
  const median = ratios[Math.floor(ratios.length / 2)];
  console.log(
    `${label} ${from.length} exact rays | JS ${Math.round(js / 1000)} ms | Wasm ${Math.round(simd / 1000)} ms | total ${(js / simd).toFixed(2)}x | median block ${median?.toFixed(2)}x`,
  );
}

const site = siteData();
copyGrids(site, ['ground', 'canopy', 'cars']);
for (const scene of ['night', 'day']) {
  const c = { ...festivalDefaults, ...festivalScenarios[scene], scene };
  const { nodes, people } = generate(c, site);
  assert.equal(c.users, 500);
  const terrain = { ...site, density: densityOf(people) };
  copyGrids(terrain, ['density']);
  for (const p of nodes) assert.ok(p.x >= LOW && p.x < HIGH && p.y >= LOW && p.y < HIGH);
  // Coincident end points, edges and nearly tangent in-bound site diagonals.
  const edge = { x: LOW, y: LOW },
    far = { x: HIGH - 1e-5, y: HIGH - 1e-5 };
  validate(terrain, c, nodes[0], nodes[0]);
  validate(terrain, c, edge, far);
  validate(terrain, c, far, edge);
  const from = [],
    to = [];
  for (let i = 1; i < nodes.length; i++) {
    if (quick && i < c.users && i % 20) continue;
    for (let j = 0; j < i; j++) {
      from.push(nodes[i]);
      to.push(nodes[j]);
    }
  }
  run(terrain, c, from, to, scene + ' pairs');
  from.length = to.length = 0;
  const size = 210,
    delta = (HIGH - LOW) / size;
  for (let y = 0; y < size; y += quick ? 10 : 1) {
    for (let x = 0; x < size; x++) {
      const receiver = clearSpot(site, { x: LOW + (x + 0.5) * delta, y: LOW + (y + 0.5) * delta }, 3);
      if (!receiver) continue;
      from.push(nodes[0]);
      to.push(receiver);
    }
  }
  run(terrain, c, from, to, scene + ' field');
}
