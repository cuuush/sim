// Rebuild the optional starting path cache after changing the model or map.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { festivalDefaults as c, generate, movement } from '../web/scene.mjs';
import { readSite, densityOf, field } from '../web/rf.mjs';
import { vehicles } from '../web/vehicles.mjs';
import { siteTag, snapshot, packPaths } from '../web/paths.mjs';
const asset = (name) => new URL('../web/data/' + name + '.bin.gz', import.meta.url);
function read(name) {
  const data = gunzipSync(readFileSync(asset(name)));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
}
const site = readSite(read('site'), read('canopy'));
site.cars = vehicles(c.occupancy, c.crowdSeed, false).heights;
site.tag = siteTag(site);
const base = generate(c, site);
for (let minute = 0; minute <= 4; minute++) {
  if (!minute && process.argv.includes('--walk-only')) continue;
  const { people, nodes } = movement(base, c, minute * 60);
  const terrain = { ...site, density: densityOf(people) };
  const { tag, loss } = snapshot(terrain, c, nodes);
  const heat = field(terrain, c, nodes[0]);
  const name = minute ? 'walk-' + minute : 'paths';
  writeFileSync(asset(name), gzipSync(packPaths(tag, loss, c.users, heat, c.power), { level: 9 }));
}
