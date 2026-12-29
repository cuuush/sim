// Run from the repository root. The changes below test assumptions about
// interactions. They do not predict delivery or alter simulator defaults.
import assert from 'node:assert/strict';
import { webDefaults, festivalScenarios, generate, movement, random, clamp } from '../web/scene.mjs';
import { densityOf, pathLoss, radioAtPose, crowdLoss, reflection, knife, wavelength } from '../web/rf.mjs';
import { siteData } from './radio_audit.mjs';
for (const d of [100, 500, 1000]) {
  const loss = (e, k = 1) => reflection(d, 1.22, 1.22, e, k);
  // Gaussian differential phase, one specular reflection, equal heights.
  const rmsPhase = Math.sqrt(-2 * Math.log(0.99));
  const rmsPath = (wavelength * rmsPhase) / (2 * Math.PI);
  const sinGrazing = 2.44 / Math.hypot(d, 2.44);
  console.log({
    metres: d,
    epsilon4: loss(4),
    epsilon15: loss(15),
    epsilon30: loss(30),
    coherence99: loss(15, 0.99),
    rmsPhase,
    rmsPath,
    rmsHeight: rmsPath / (2 * sinGrazing),
  });
}
const site = siteData();
const summary = (values) => {
  const sorted = values.slice().sort((a, b) => a - b);
  const stat = (q) => +sorted[Math.ceil(q * values.length) - 1]?.toFixed(4);
  return {
    n: values.length,
    median: stat(0.5),
    p95: stat(0.95),
    max: stat(1),
    above1: values.filter((x) => x > 1).length,
    above3: values.filter((x) => x > 3).length,
  };
};
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b);
const wood = (length) => 26.5 * (1 - Math.exp((-0.17 * length) / 26.5));
for (const scene of ['day', 'night']) {
  const c = { ...webDefaults, ...festivalScenarios[scene], scene, move: false };
  const { nodes, people } = generate(c, site);
  const terrain = { ...site, density: densityOf(people) };
  const rng = random(19101),
    pairs = new Set(),
    stats = {};
  const record = (key, v) => (stats[key] ??= []).push(v);
  let strongBoth = 0,
    integrated = 0,
    neitherEnd = 0;
  while (pairs.size < 1000) {
    const i = Math.floor(rng() * c.users),
      j = Math.floor(rng() * c.users);
    const key = Math.max(i, j) * c.users + Math.min(i, j);
    if (i === j || pairs.has(key)) continue;
    pairs.add(key);
    const profile = [];
    const exposure = {};
    const d = pathLoss(terrain, c, nodes[i], nodes[j], profile, exposure);
    const step = d.d / profile.length;
    let crowd = 0,
      under = 0,
      crowns = 0,
      shared = 0,
      groundOnly = 0,
      artificial = 0;
    for (const q of profile) {
      const h = q.path - q.earth;
      const density = q.density * step * clamp((2.05 - h) / 0.6, 0, 1);
      crowd += density;
      if (q.top && h < q.top) {
        crowns += step;
        under += density;
        if (density > 0) shared += step;
      }
      if (q.screen || q.car) artificial += density;
      // How much extra foliage would the 2D map suggest if the uplink
      // did not ever rise above a crown? Used only to bound sensitivity.
      if (q.top) groundOnly += step;
    }
    near(crowdLoss(c, crowd), d.crowd);
    near(under, exposure.sharedPeople);
    near(shared, exposure.sharedCanopy);
    near(wood(crowns) * c.forest, d.forest);
    record('crowd', d.crowd);
    record('wearers', d.body);
    record('wood', d.forest);
    if (d.forest > 10 && d.crowd > 10) strongBoth++;
    if (under > 0) integrated++;
    if (crowns && !profile[0].top && !profile.at(-1).top) neitherEnd++;
    const marginal = d.crowd - crowdLoss(c, crowd - under);
    const proportional = shared ? Math.min((d.crowd * under) / crowd, (d.forest * shared) / crowns) : 0;
    record('ifCrowdUnderTreesRemoved', marginal);
    record('proportionalRedundancy', proportional);
    record('proportionalMinusMarginal', proportional - marginal);
    record('ifCrowdAtRoofsOrCarsRemoved', d.crowd - crowdLoss(c, crowd - artificial));
    if (profile.some((q) => q.path > q.ray)) {
      record('heightFilteringOnRidge', c.forest * wood(groundOnly) - d.forest);
      record('groundPlusTerrainOnRidge', d.bounce + d.terrain);
      // P.526-16 equation 57 only. Apply the taper to both raw and
      // reference terms, retaining the simulator's effective heights.
      // This isolates the difference before any roofs or other screens.
      const flat = knife(-Math.sqrt((8 * d.ha * d.hb) / (wavelength * d.d)));
      const correction = (J) => (1 - Math.exp(-J / 6)) * (10 + (0.02 * d.d) / 1000);
      record('additionalTerrainIfBothEdgesTapered', correction(flat + d.terrain) - correction(flat));
    }
  }
  console.log({ scene, users: c.users, attendees: c.attendees, strongBoth, integrated, neitherEnd });
  for (const [key, values] of Object.entries(stats)) console.log(key, summary(values));
}

// 30 s is the largest offset between a pose and its nearest minute grid.
// Shape is held fixed. Only the subtraction of the radio owners changes.
const c = {
  ...webDefaults,
  ...festivalScenarios.day,
  scene: 'day',
  move: true,
  setMotion: 'change',
  setStage: 1,
  moveShare: 30,
  departShare: 80,
};
const base = generate(c, site);
const snapshot = movement(base, c, 300);
const { nodes } = movement(base, c, 270);
const positions = snapshot.nodes;
const walkers = nodes.flatMap((p, i) => (p.x !== positions[i].x || p.y !== positions[i].y ? [i] : []));
const poses = nodes.map((p, i) => radioAtPose(positions[i], p));
const terrain = { ...site, density: densityOf(snapshot.people) };
const diffs = [],
  rng = random(127);
while (walkers.length && diffs.length < 1000) {
  const i = walkers[Math.floor(rng() * walkers.length)],
    j = Math.floor(rng() * c.users);
  if (i === j) continue;
  const before = pathLoss(terrain, c, nodes[i], nodes[j]);
  const after = pathLoss(terrain, c, poses[i], poses[j]);
  diffs.push(after - before);
}
assert.ok(diffs.length);
console.log({
  walkers: walkers.length,
  absolute: summary(diffs.map(Math.abs)),
  changed: diffs.filter((x) => Math.abs(x) > 1e-6).length,
  lowered: diffs.filter((x) => x < -1e-6).length,
});
