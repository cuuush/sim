// From repo root: node scripts/radio_forest.mjs > out/radio-forest.json
// One process, no downloads. Checks the bundled, co-registered products, not
// the real forest. See TREES.md and scripts/{build_site,vegetation}.py for
// USGS 3DEP MI_31Co_Oceana_2016 (Apr 2017), USDA NAIP (Sep 2022) and dates.
// Map units = 1.5 m. (LOW, LOW) is UTM 16N E549590 N4820110, EPSG:26916.
import assert from 'node:assert/strict';
import { siteData } from './radio_audit.mjs';
import { setup } from '../web/journeys.mjs';
import { siteCandidate } from '../web/planning.mjs';
import { densityOf, modem, pathLoss } from '../web/rf.mjs';
import { festivalDefaults as c, generate, LOW, HIGH, M, W, random } from '../web/scene.mjs';
import { canopyStats, shadeCanopy } from '../web/trees.mjs';
const site = siteData();
const { ground, trees, canopy } = site;
const N = HIGH - LOW;
assert.equal(N, 2 * W);
assert.equal(M, 1.5);
const coarse = (x, y) => Math.floor(y / 2) * W + Math.floor(x / 2);
const crown = (x, y) => canopy[y * N + x];
const q = (values, f) => values.slice().sort((a, b) => a - b)[Math.ceil(f * values.length) - 1];
const rounded = (v) => Number(v.toFixed(4));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7);

// The NAIP classifier may move crown edges up to 3 fine cells. Such cells
// inherit height from a nearest nonzero 3DEP support pixel. Accept ties.
function nearestHeight(x, y, h) {
  let best = 10,
    match = false;
  for (let dy = -3; dy <= 3; dy++)
    for (let dx = -3; dx <= 3; dx++) {
      if (x + dx < 0 || y + dy < 0 || x + dx >= N || y + dy >= N) continue;
      const d2 = dx * dx + dy * dy;
      if (d2 >= 10 || d2 > best) continue;
      const v = trees[coarse(x + dx, y + dy)];
      if (!v) continue;
      if (d2 < best) {
        best = d2;
        match = false;
      }
      if (v === h) match = true;
    }
  return match;
}
async function checkPixels() {
  const rgba = new Uint8ClampedArray(4 * N * N);
  await shadeCanopy(site, rgba);
  const out = {
    cells: N * N,
    crowns: 0,
    added: 0,
    removed: 0,
    invalidHeight: 0,
    overlayMismatch: 0,
    inspectionPlots: 0,
  };
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const h = crown(x, y),
        z = trees[coarse(x, y)];
      if (!!h !== !!rgba[4 * (y * N + x) + 3]) out.overlayMismatch++;
      if (!h) {
        if (z) out.removed++;
        continue;
      }
      out.crowns++;
      if (!z) out.added++;
      if (h < 4 || h > 45 || !(z ? h === z : nearestHeight(x, y, h))) out.invalidHeight++;
    }
  // Each 15 m inspection box covers 10 x 10 complete cells. Independent
  // enumeration of all 28,224 disjoint plots including the survey edges.
  for (let y = 0; y < N; y += 10)
    for (let x = 0; x < N; x += 10) {
      let count = 0,
        sum = 0;
      for (let j = y; j < y + 10; j++)
        for (let i = x; i < x + 10; i++) {
          const h = crown(i, j);
          if (h) count++;
          sum += h;
        }
      const stats = canopyStats(site, x + LOW + 5, y + LOW + 5);
      near(stats.cover, count / 100);
      near(stats.height, sum / Math.max(1, count));
      out.inspectionPlots++;
    }
  return out;
}

// Exact horizontal cell chords at the production terrain horizon. Split
// where the two horizon lines meet and at every fine grid boundary. Within
// each interval, Earth curvature makes clearance a convex quadratic. Clip
// its negative (below crown) interval to the cell. This isolates numerical
// integration of canopy length from changes in diffraction or ground data.
function exactLength(a, b, d, left, right, curvature) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const ridge = left + right === 0 ? 0 : right / (left + right);
  const cuts = [0, ridge, 1];
  function cross(start, end) {
    for (let i = Math.floor(Math.min(start, end)) + 1; i < Math.max(start, end); i++)
      cuts.push((i - start) / (end - start));
  }
  cross(a.x, b.x);
  cross(a.y, b.y);
  cuts.sort((a, b) => a - b);
  let length = 0;
  for (let i = 1; i < cuts.length; i++) {
    const lo = cuts[i - 1],
      hi = cuts[i],
      u = (lo + hi) / 2;
    if (hi <= lo) continue;
    const x = Math.floor(a.x + dx * u - LOW),
      y = Math.floor(a.y + dy * u - LOW);
    const top = crown(x, y);
    if (!top) continue;
    const A = curvature,
      B = d.zb - d.za + (u < ridge ? left : -right) - A;
    const C = d.za + (u < ridge ? 0 : right) - ground[coarse(x, y)] - top;
    const discriminant = B * B - 4 * A * C;
    if (discriminant <= 0) continue;
    const v = -0.5 * (B + (B >= 0 ? 1 : -1) * Math.sqrt(discriminant));
    const r = v / A,
      s = C / v;
    length += d.d * Math.max(0, Math.min(hi, Math.max(r, s)) - Math.max(lo, Math.min(r, s)));
  }
  return length;
}

const loss = (length) => 26.5 * (1 - Math.exp((-0.17 * length) / 26.5)) * c.forest;
const covered = (p, h) => crown(Math.floor(p.x - LOW), Math.floor(p.y - LOW)) > h;
// Direction names identify which neighboring pixel is sampled at each location.
const shifts = ['west', 'east', 'north', 'south'];
function variants(a, b, d, profile) {
  const curvature = d.d ** 2 / (2 * (4 / 3) * 6371000),
    step = d.d / profile.length;
  const lengths = {
    west: 0,
    east: 0,
    north: 0,
    south: 0,
    coarse3m: 0,
    dropAddedEdges: 0,
    flat13m: 0,
    noHeightLimit: 0,
    shorter1m: 0,
    taller1m: 0,
  };
  let left = 0,
    right = 0,
    coveredSamples = 0,
    runs = 0,
    prev = -Infinity;
  const patches = [];
  for (const [i, p] of profile.entries()) {
    const u = (i + 0.5) / profile.length;
    const x = Math.floor(a.x + (b.x - a.x) * u - LOW),
      y = Math.floor(a.y + (b.y - a.y) * u - LOW);
    assert.ok(x > 0 && x < N - 1 && y > 0 && y < N - 1);
    const id = coarse(x, y),
      top = crown(x, y);
    assert.equal(p.top, top);
    near(p.earth, ground[id] + curvature * u * (1 - u));
    left = Math.max(left, (p.earth - p.ray) / u);
    right = Math.max(right, (p.earth - p.ray) / (1 - u));
    const h = p.path - p.earth;
    assert.ok(h >= -1e-7);
    const below = (z) => z > 0 && h < z;
    if (below(crown(x - 1, y))) lengths.west += step;
    if (below(crown(x + 1, y))) lengths.east += step;
    if (below(crown(x, y - 1))) lengths.north += step;
    if (below(crown(x, y + 1))) lengths.south += step;
    if (below(trees[id])) lengths.coarse3m += step;
    if (!top) continue;
    lengths.noHeightLimit += step;
    if (h < 13) lengths.flat13m += step;
    if (h < top - 1) lengths.shorter1m += step;
    if (h < top + 1) lengths.taller1m += step;
    if (!below(top)) continue;
    if (trees[id]) lengths.dropAddedEdges += step;
    coveredSamples++;
    if (i > prev + 1) runs++;
    // Group samples for a fragmentation stress test. Gaps shorter than
    // 15 m stay within the patch but never contribute to exposure length.
    if ((i - prev - 1) * step >= 15) patches.push(0);
    patches[patches.length - 1] += step;
    prev = i;
  }
  for (const p of profile) near(p.path, p.ray + Math.min(left * p.u, right * (1 - p.u)));
  near(coveredSamples * step, d.canopy);
  near(loss(d.canopy), d.forest);
  lengths.cellChords = exactLength(a, b, d, left, right, curvature);
  const cases = Object.fromEntries(Object.entries(lengths).map(([k, v]) => [k, loss(v)]));
  // P.833-10 §2.1 eq. 1 is for a terminal inside woodland. §3.1 warns
  // about isolated obstacles. Neither patch treatment below is an ITU
  // prediction. They probe how the assumed pooling affects the result.
  cases.noTrees = 0;
  cases.longestPatch = loss(Math.max(0, ...patches));
  cases.sumPatchLoss = patches.reduce((sum, v) => sum + loss(v), 0);
  const endpoints = Number(covered(a, d.ha)) + Number(covered(b, d.hb));
  return { cases, runs, patches: patches.length, endpoints, exposure: d.canopy, forest: d.forest };
}

// Matrix stores one float32 path per pair. Skip prior rows of its seeded
// normal stream. All cases keep the same terminals, shadow and other losses.
// Output counts are one-way direct threshold tests, not packets or relays.
function audit(base, sourceId, targetId) {
  const a = base.nodes[sourceId];
  const terrain = { ...site, density: densityOf(base.people) };
  const { threshold } = modem(c);
  const rng = random(c.seed + 17031);
  for (let i = 0; i < sourceId * (sourceId - 1); i++) rng();
  let target;
  const rows = base.nodes.slice(0, c.users).map((b, j) => {
    const profile = [];
    const d = pathLoss(terrain, c, a, b, profile);
    const shadow = c.shadow * (Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng()));
    const regular = Math.fround(d.loss + shadow);
    const direct = (budget) => c.beaconPower - budget >= threshold;
    const r = variants(a, b, d, profile);
    const budget = (key) => Math.fround(d.loss + shadow - d.forest + r.cases[key]);
    const change = (key) => Number(direct(budget(key))) - Number(direct(regular));
    if (j === targetId) {
      const margin = (v) => rounded(c.beaconPower - v - threshold);
      target = {
        name: b.name,
        index: j,
        distanceM: rounded(d.d),
        exposedM: rounded(d.canopy),
        forestDb: rounded(d.forest),
        underCrownEnds: r.endpoints,
        runs: r.runs,
        patches: r.patches,
        medianMarginDb: margin(d.loss),
        pairShadowLossDb: rounded(shadow),
        seededMarginDb: margin(regular),
        seededReplyMarginDb: rounded(c.power - regular - threshold),
        seededMarginByCaseDb: Object.fromEntries(
          Object.keys(r.cases).map((key) => [key, margin(budget(key))]),
        ),
      };
    }

    return { ...r, change, direct: direct(regular), samples: profile.length };
  });
  const count = (fn) => rows.filter(fn).length;
  const results = {};
  for (const k of Object.keys(rows[0].cases)) {
    const deltas = rows.map((r) => Math.abs(r.cases[k] - r.forest));
    results[k] = {
      gained: count((r) => r.change(k) > 0),
      lost: count((r) => r.change(k) < 0),
      absP95dB: rounded(q(deltas, 0.95)),
      absMaxdB: rounded(Math.max(...deltas)),
      atLeast3dB: deltas.filter((v) => v >= 3).length,
    };
  }
  return {
    source: { name: a.name, x: a.x, y: a.y, index: sourceId },
    links: rows.length,
    samples: rows.reduce((n, r) => n + r.samples, 0),
    baselineDirect: count((r) => r.direct),
    medianExposedM: rounded(
      q(
        rows.map((r) => r.exposure),
        0.5,
      ),
    ),
    medianForestdB: rounded(
      q(
        rows.map((r) => r.forest),
        0.5,
      ),
    ),
    noExposure: count((r) => !r.runs),
    oneEndUnderCrown: count((r) => r.endpoints === 1),
    bothEndsUnderCrown: count((r) => r.endpoints === 2),
    outsideOneRun: count((r) => !r.endpoints && r.runs === 1),
    outsideMultipleRuns: count((r) => !r.endpoints && r.runs > 1),
    outsideMultiplePatches: count((r) => !r.endpoints && r.patches > 1),
    anyShiftChanged: count((r) => shifts.some((k) => r.change(k))),
    results,
    target,
  };
}
const pixels = await checkPixels();
const normal = generate(c, site);
assert.equal(normal.nodes[c.users + 2].name, 'Higher Love');
const { base, friend } = setup(c, 'back40', site);
assert.equal(base.nodes[friend].name, 'Kilowatt');
const candidate = siteCandidate(site, { x: 1455, y: 1230 });
assert.equal(candidate.name, 'Back 40');
base.nodes.push(candidate);
console.log(
  JSON.stringify(
    {
      pixels,
      settings: {
        seed: c.seed,
        crowdSeed: c.crowdSeed,
        shadowSD: c.shadow,
        preset: c.preset,
        beaconPower: c.beaconPower,
        mast: c.mast,
        handheld: c.handheld,
        threshold: rounded(modem(c).threshold),
      },
      higherLoveNight: audit(normal, c.users + 2),
      back40Afternoon: audit(base, base.nodes.length - 1, friend),
    },
    null,
    2,
  ),
);
