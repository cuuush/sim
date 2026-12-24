// Restore every retained pair in a 500-to-800 growth experiment. Test the
// same moving crowd, including five masts, on the identical 25% text rush.
// node scripts/radio_growth.mjs > out/radio-growth.csv
import assert from 'node:assert/strict';
import { siteData, grid } from './radio_audit.mjs';
import { festivalDefaults, generate, movement, random } from '../web/scene.mjs';
import { grow } from '../web/growth.mjs';
import { siteTag, snapshot, unpackPaths } from '../web/paths.mjs';
import { densityOf, pathLoss } from '../web/rf.mjs';
import { profiles, measureLoad } from '../web/load-controls.mjs';
import { simulate } from '../web/network.mjs';
const c = { ...festivalDefaults, ...profiles.rush, omitProbes: true };
const site = siteData();
site.tag = siteTag(site);
const base = generate(c, site);
const more = { ...c, users: 800 };
const grown = grow(base, c, site, more.users);
const n = grown.nodes.length;
const rng = random(c.seed + 17031);
const shadow = new Float64Array(n * n);
for (let i = 1; i < n; i++)
  for (let j = 0; j < i; j++) {
    shadow[i * n + j] = shadow[j * n + i] =
      c.shadow * Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
  }
// Swap the shadow identities of the five shifted masts with the five new
// owners in their former rows. This permutation uses every original normal
// draw once. No repeated draw between a new card and an old beacon.
function stable(i) {
  if (i >= more.users) return c.users + i - more.users;
  if (i >= c.users && i < c.users + c.beacons) return more.users + i - c.users;
  return i;
}
assert.equal(new Set(grown.nodes.map((_, i) => stable(i))).size, n);
const small = [],
  original = [],
  paired = [];
function frame(layout, settings, t, key) {
  const { nodes, people } = movement(layout, settings, 60 * t);
  const terrain = { ...site, density: densityOf(people) };
  const bundle = unpackPaths(grid(key));
  const s = snapshot(terrain, settings, nodes, null, bundle);
  assert.equal(s.tag, bundle.tag);
  return s;
}
for (let t = 0; t < 5; t++) {
  const first = frame(base, c, t, t ? 'walk-' + t : 'paths');
  const second = frame(grown, more, t, 'growth-' + t);
  const { nodes, terrain } = second;
  const loss = second.loss.slice();
  for (let i = 1; i < n; i++)
    for (let j = 0; j < i; j++) {
      const u = stable(i),
        v = stable(j);
      if (u !== i || v !== j) {
        const median = pathLoss(terrain, c, nodes[i], nodes[j]);
        assert.equal(Math.fround(median + shadow[i * n + j]), loss[i * n + j]);
        loss[i * n + j] = loss[j * n + i] = median + shadow[u * n + v];
      }
      if (u < first.nodes.length && v < first.nodes.length)
        assert.equal(loss[i * n + j], first.loss[u * first.nodes.length + v]);
    }
  small.push(first);
  original.push(second);
  paired.push({ ...second, loss });
}
const seeds = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [42, 43, 44];
console.log('traffic_seed,users,shadows,attempted,started,reach_pct,wait95_s,busy95_pct,tx');
for (const seed of seeds)
  for (const [config, scans, name] of [
    [c, small, 'reference'],
    [more, original, 'index'],
    [more, paired, 'retained'],
  ]) {
    const settings = { ...config, seed };
    const run = simulate(settings, scans, 0, -1, false, true);
    const load = measureLoad(settings, run);
    assert.equal(load.attempted, settings.users / 4);
    console.log(
      [
        seed,
        settings.users,
        name,
        load.attempted,
        load.started,
        load.reach.toFixed(3),
        load.p95.toFixed(3),
        run.busy95.toFixed(3),
        run.attempts,
      ].join(','),
    );
  }
