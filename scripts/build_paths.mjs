// Rebuild the optional starting path cache after changing the model or map.
// EF_STRUCTURES=1 writes the 2026 paths alongside the historical cache.
// Use --gradual-only to rebuild just the staggered set changes.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { festivalDefaults, webDefaults, festivalScenarios, generate, movement } from '../web/scene.mjs';
import { readSite, densityOf, field } from '../web/rf.mjs';
import { grow } from '../web/growth.mjs';
import { setup } from '../web/journeys.mjs';
import { vehicles } from '../web/vehicles.mjs';
import { siteTag, snapshot, packPaths, unpackPaths } from '../web/paths.mjs';
const defaults = process.env.EF_STRUCTURES === '1' ? { ...webDefaults, move: true, setMotion: 'all' } : festivalDefaults;
const root = new URL('../web/data/', import.meta.url);
const output = defaults.structures ? new URL('2026/', root) : root;
if (defaults.structures) mkdirSync(output, { recursive: true });
const asset = (name) => new URL(name + '.bin.gz', output);
function read(name) {
  const data = gunzipSync(readFileSync(new URL(name + '.bin.gz', root)));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
}
// Optional disjoint subsets can be computed by independent workers.
const filter = process.argv
  .find((arg) => arg.startsWith('--sets='))
  ?.slice(7)
  .split(',');
const include = (name) => !filter || filter.includes(name);
const gradualOnly = process.argv.includes('--gradual-only');
const site = readSite(read('site'), read('canopy'));
site.cars = vehicles(defaults.occupancy, defaults.crowdSeed, false).heights;
site.tag = siteTag(site);
// Cache only physical paths. The Back 40 scenario assigns two radios by
// location, so its geometry and the source of its signal field are distinct.
if (!gradualOnly && !process.argv.includes('--growth-only') && !process.argv.includes('--walk-only')) {
  const day = { ...defaults, ...festivalScenarios.day, scene: 'day' };
  for (const name of ['afternoon', 'back40']) {
    if (!include(name)) continue;
    const {
      config: c,
      base,
      source,
    } = name === 'back40'
      ? setup(defaults, 'back40', site)
      : { config: day, base: generate(day, site), source: 0 };
    const terrain = { ...site, density: densityOf(base.people) };
    const { tag, loss } = snapshot(terrain, c, base.nodes);
    const heat = field(terrain, c, base.nodes[source]);
    writeFileSync(asset(name), gzipSync(packPaths(tag, loss, c.users, heat, c.power, source), { level: 9 }));
  }
}
if (process.argv.includes('--day-only')) process.exit(0);

const staggered = ['daygradual', 'gradual'];
const sets = gradualOnly ? staggered
  : process.argv.includes('--growth-only') ? ['growth'] : ['walk', 'daywalk', 'exit', 'growth', ...staggered];
for (const kind of sets) {
  const gradual = staggered.includes(kind);
  const c = kind.startsWith('day')
    ? { ...defaults, ...festivalScenarios.day, scene: 'day' }
    : kind === 'growth' ? { ...defaults, users: 800 } : { ...defaults };
  if (gradual) Object.assign(c, { move: true, turnover: true });
  const base =
    kind === 'exit'
      ? setup(c, 'exit', site).base
      : kind === 'growth'
        ? grow(generate(defaults, site), defaults, site, c.users)
        : generate(c, site);
  const first = gradual || kind === 'exit' || kind === 'daywalk' ? 1 : 0;
  const last = gradual || kind.endsWith('walk') ? 10 : 4;
  for (let minute = first; minute <= last; minute++) {
    if (!minute && process.argv.includes('--walk-only')) continue;
    const name = minute || kind === 'growth' ? kind + '-' + minute : 'paths';
    if (!include(name) && !include(kind)) continue;
    const { people, nodes } = movement(base, c, minute * 60);
    const terrain = { ...site, density: densityOf(people) };
    const { tag, loss } = snapshot(terrain, c, nodes);
    const heat = field(terrain, c, nodes[0]);
    const compressed = gzipSync(packPaths(tag, loss, c.users, heat, c.power), { level: 9 });
    if (gradual) {
      // Verify the actual browser path, including the re-traced beacon rows,
      // against the complete unaccelerated matrix before writing the asset.
      const bytes = gunzipSync(compressed);
      const cache = unpackPaths(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      assert.equal(cache.tag, tag);
      assert.deepEqual(cache.heat, heat);
      assert.deepEqual(snapshot(terrain, c, nodes, null, cache).loss, loss);
      console.log(name, compressed.length);
    }
    writeFileSync(asset(name), compressed);
  }
}
