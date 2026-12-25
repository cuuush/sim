// Reproduce the Back 40 to GA scenario with background traffic and the same
// physical test site at each height. Each seed redraws the handheld owners,
// original five camp locations, pair shadowing and background timing.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { setup } from '../web/journeys.mjs';
import { simulate } from '../web/network.mjs';
import { snapshot, siteTag } from '../web/paths.mjs';
import { planStudy, siteCandidate } from '../web/planning.mjs';
import { densityOf, readSite } from '../web/rf.mjs';
import { festivalDefaults } from '../web/scene.mjs';
import { vehicles } from '../web/vehicles.mjs';

const grid = (name) =>
  gunzipSync(readFileSync(new URL('../web/data/' + name + '.bin.gz', import.meta.url))).buffer;
const site = readSite(grid('site'), grid('canopy'));
site.cars = vehicles(festivalDefaults.occupancy, festivalDefaults.crowdSeed, false).heights;
site.tag = siteTag(site);
const candidate = siteCandidate(site, { x: 1455, y: 1230 });
if (candidate?.name !== 'Back 40') throw Error('Invalid Back 40 camp test point');
console.log(
  'seed,handheld_count,beacon_count,added_height_m,preset,hops,received,confirmed,sends,tx_seconds_per_send',
);
for (let seed = 42; seed < 47; seed++) {
  const { config: c, base, source, friend, dm } = setup({ ...festivalDefaults, seed }, 'back40', site);
  if (base.nodes[source].name !== 'Back 40' || base.nodes[friend].name !== 'Kilowatt')
    throw Error('Check sender and recipient');
  const scans = [snapshot({ ...site, density: densityOf(base.people) }, c, base.nodes)];
  const baseline = simulate(c, scans, source, friend, dm, true);
  for (const extra of [null, candidate]) {
    for (const r of planStudy(
      { c, source, friend, dm, isolated: false, audience: [friend], candidate: extra },
      scans,
      baseline,
    )) {
      if (extra && r.current) continue;
      console.log(
        [
          seed,
          c.users,
          c.beacons + Number(!!extra),
          r.radioHeight ?? '',
          r.preset ?? c.preset,
          r.hops ?? c.hops,
          r.hits,
          r.confirmed,
          r.n,
          r.airtime.toFixed(4),
        ].join(','),
      );
    }
  }
}
