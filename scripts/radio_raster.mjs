// Run from the repository root with Node 20+, e.g. node scripts/radio_raster.mjs.
// This checks the display against the same median RF model. There are no
// shadow draws, packets, forwarding, collisions, or measured field strengths.
import assert from 'node:assert/strict';
import { campAt } from '../web/camping.mjs';
import { densityOf, field, modem, pathLoss, txPower } from '../web/rf.mjs';
import { clearSpot, festivalDefaults as c, generate, HIGH, LOW, M, parked } from '../web/scene.mjs';
import { siteData } from './radio_audit.mjs';
const site = siteData();
const { people, nodes } = generate(c, site);
site.density = densityOf(people);
const source = nodes[c.users + 2];
assert.equal(source.name, 'Higher Love');
const { threshold } = modem(c);
const exact = (p) => txPower(c, source) - pathLoss(site, c, source, p);
const side = 210;
const spacing = (HIGH - LOW) / side;
const actual = field(site, c, source, side);
const raw = actual.slice();
const clear = actual.slice();
const centers = {
  inCamp: 0,
  onVehicles: 0,
  unresolved: 0,
  rawVsClearOver3dB: 0,
  recovered: 0,
  lost: 0,
  fieldMatchesRaw: 0,
  fieldMatchesClear: 0,
  maxOffsetMetres: 0,
};
for (let k = 0; k < actual.length; k++) {
  const p = {
    x: LOW + ((k % side) + 0.5) * spacing,
    y: LOW + (Math.floor(k / side) + 0.5) * spacing,
  };
  if (!campAt(p.x, p.y)) continue;
  centers.inCamp++;
  if (!parked(site, p)) continue;
  centers.onVehicles++;
  const q = clearSpot(site, p, 3);
  if (!q) {
    centers.unresolved++;
    continue;
  }
  assert.equal(campAt(p.x, p.y), campAt(q.x, q.y));
  assert.ok(!parked(site, q));
  raw[k] = exact(p);
  clear[k] = exact(q);
  centers.maxOffsetMetres = Math.max(centers.maxOffsetMetres, M * Math.hypot(q.x - p.x, q.y - p.y));
  centers.fieldMatchesRaw += Number(actual[k] === raw[k]);
  centers.fieldMatchesClear += Number(actual[k] === clear[k]);
  centers.rawVsClearOver3dB += Number(Math.abs(raw[k] - clear[k]) >= 3);
  centers.recovered += Number(raw[k] < threshold && clear[k] >= threshold);
  centers.lost += Number(raw[k] >= threshold && clear[k] < threshold);
}

// A deterministic Halton sequence independent of the crowd, cars and radio
// seeds. Rejection gives roughly equal weight per square metre of open camp.
function radicalInverse(index, base) {
  let x = 0;
  for (let step = 1 / base; index; step /= base) {
    x += step * (index % base);
    index = Math.floor(index / base);
  }
  return x;
}
const samples = [];
for (let i = 1; samples.length < 2048; i++) {
  const x = LOW + radicalInverse(i, 2) * (HIGH - LOW);
  const y = LOW + radicalInverse(i, 3) * (HIGH - LOW);
  if (!campAt(x, y) || parked(site, { x, y })) continue;
  samples.push({ x, y, reference: exact({ x, y }) });
}
// Interpolate dBm between four adjacent samples, never extrapolate. This
// measures spatial sampling error without relying on browser color blending
// or the straight-line approximation inside each marching-squares cell.
function estimate(grid, { x, y }) {
  const u = (x - LOW) / spacing - 0.5;
  const v = (y - LOW) / spacing - 0.5;
  const i = Math.floor(u);
  const j = Math.floor(v);
  assert.ok(i >= 0 && j >= 0 && i + 1 < side && j + 1 < side);
  const k = j * side + i;
  const column = (a, b) => a + (v - j) * (b - a);
  const left = column(grid[k], grid[k + side]);
  const right = column(grid[k + 1], grid[k + side + 1]);
  return left + (u - i) * (right - left);
}
function compare(grid) {
  const absolute = [];
  let optimistic = 0,
    pessimistic = 0,
    bias = 0;
  for (const p of samples) {
    const value = estimate(grid, p);
    if (!Number.isFinite(value)) continue;
    absolute.push(Math.abs(value - p.reference));
    bias += value - p.reference;
    optimistic += Number(value >= threshold && p.reference < threshold);
    pessimistic += Number(value < threshold && p.reference >= threshold);
  }
  absolute.sort((a, b) => a - b);
  const n = absolute.length;
  assert.ok(n);
  const percentile = (p) => absolute[Math.ceil(n * p) - 1];
  return {
    sampled: n,
    missing: samples.length - n,
    biasDb: bias / n,
    medianAbsDb: percentile(0.5),
    p95AbsDb: percentile(0.95),
    maxAbsDb: percentile(1),
    optimistic,
    pessimistic,
    thresholdMismatches: optimistic + pessimistic,
  };
}
const result = {
  seed: c.seed,
  crowdSeed: c.crowdSeed,
  occupiedPercent: c.occupancy,
  handsetMetres: c.handheld,
  mastMetres: c.mast,
  sourceDbm: txPower(c, source),
  preset: c.preset,
  thresholdDbm: threshold,
  spacingMetres: M * spacing,
  centers,
  offGrid: { actualField: compare(actual), rawCenters: compare(raw), clearSpots: compare(clear) },
};
console.log(JSON.stringify(result, (k, v) => (typeof v === 'number' ? Number(v.toFixed(4)) : v), 2));
