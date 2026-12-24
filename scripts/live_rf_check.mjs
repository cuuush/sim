// node scripts/live_rf_check.mjs > out/live-rf-check.csv
// Re-evaluate paths independently of the caches and the rendering layer.
// Vary one attenuation term at a time. These are stress tests, not fits.
import assert from 'node:assert/strict';
import { grid, siteData } from './radio_audit.mjs';
import { festivalDefaults as c, generate, movement, parked, random } from '../web/scene.mjs';
import { siteTag, snapshot, unpackPaths } from '../web/paths.mjs';
import { densityOf, modem, pathLoss, shadowNormal, shadowSlots, txPower, crowdLoss } from '../web/rf.mjs';

const site = siteData();
site.tag = siteTag(site);
const base = generate(c, site);
const n = base.nodes.length;
const draw = random(12345),
  seen = new Set(),
  pairs = [];
while (pairs.length < 4000) {
  const a = Math.floor(draw() * n),
    b = Math.floor(draw() * n);
  const key = Math.min(a, b) * n + Math.max(a, b);
  if (a === b || seen.has(key)) continue;
  seen.add(key);
  pairs.push([a, b]);
}
const threshold = modem(c).threshold;
const variations = {
  extra_noise_6: () => 6,
  forest_75: (p) => -0.25 * p.forest,
  forest_125: (p) => 0.25 * p.forest,
  crowd_cap_18: (p, x) => crowdLoss({ ...c, crowdCap: 18 }, x.people) - p.crowd,
  crowd_cap_30: (p, x) => crowdLoss({ ...c, crowdCap: 30 }, x.people) - p.crowd,
  blocked_ground_half: (p) => (p.blocked ? -0.5 * Math.max(0, p.bounce) : 0),
  roof_loss_half: (p) => -0.5 * p.vehicle,
  wearer_loss_half: (p) => -0.5 * p.body,
};
for (let t = 0; t <= 4; t++) {
  const { nodes, people } = movement(base, c, t * 60);
  assert.equal(nodes.length, n);
  for (const p of nodes) assert.ok(!parked(site, p));
  const density = densityOf(people);
  const population = 9 * density.reduce((s, v) => s + v, 0);
  assert.ok(Math.abs(population - c.attendees) < 0.01);
  const terrain = { ...site, density },
    cache = unpackPaths(grid(t ? 'walk-' + t : 'paths'));
  const scans = snapshot(terrain, c, nodes, null, cache);
  assert.equal(scans.tag, cache.tag);
  const slots = shadowSlots(nodes);
  const totals = {
    minute: t,
    population: +population.toFixed(4),
    pairs: pairs.length,
    near_crowd_cap: 0,
    blocked: 0,
    blocked_ground_gt10: 0,
    trees_gt10: 0,
    roofs_gt10: 0,
    directions: pairs.length * 2,
    baseline: 0,
  };
  for (const name of Object.keys(variations)) totals[name] = 0;
  for (const [i, j] of pairs) {
    const a = nodes[i],
      b = nodes[j],
      x = {};
    const p = pathLoss(terrain, c, a, b, [], x);
    const reverse = pathLoss(terrain, c, b, a);
    assert.ok(Math.abs(p.loss - reverse) < 1e-7, 'non-reciprocal path ' + [t, i, j, p.loss, reverse]);
    const loss = Math.fround(p.loss + c.shadow * shadowNormal(c.seed, slots[i], slots[j]));
    assert.equal(loss, scans.loss[i * n + j]);
    assert.equal(loss, scans.loss[j * n + i]);
    totals.near_crowd_cap += p.crowd >= c.crowdCap - 1;
    totals.blocked += p.blocked;
    totals.blocked_ground_gt10 += p.blocked && p.bounce > 10;
    totals.trees_gt10 += p.forest > 10;
    totals.roofs_gt10 += p.vehicle > 10;
    for (const from of [a, b]) {
      const margin = txPower(c, from) - loss - threshold;
      totals.baseline += margin >= 0;
      for (const [name, delta] of Object.entries(variations)) totals[name] += margin >= delta(p, x);
    }
  }
  if (!t) console.log(Object.keys(totals).join(','));
  console.log(Object.values(totals).join(','));
}
