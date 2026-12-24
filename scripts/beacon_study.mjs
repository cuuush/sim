// node scripts/beacon_study.mjs > out/beacons.csv
// Same five camp locations as the interactive seed 42. Vary wearer positions,
// shadowing, and contention across layouts, then hold the entire layout fixed
// across the four outage tests. No probe packets or movement.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { festivalDefaults, generate } from '../web/scene.mjs';
import { vehicles } from '../web/vehicles.mjs';
import { densityOf, readSite, matrix } from '../web/rf.mjs';
import { campStudy } from '../web/beacons.mjs';

const grid = (name) => {
  const bytes = gunzipSync(readFileSync(new URL('../web/data/' + name + '.bin.gz', import.meta.url)));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};
const site = readSite(grid('site'), grid('canopy'));
site.cars = vehicles(festivalDefaults.occupancy, festivalDefaults.crowdSeed, false).heights;
console.log(
  'seed,surge_pct,scenario,down,up,unique,any,texts,mean_reach_pct,median_busy_pct,fix_sources,heard_sources,heard_texts,forwarded_texts,first_decodes,tx_s',
);
for (let seed = 42; seed < 52; seed++) {
  const config = { ...festivalDefaults, beaconSeed: 42, seed };
  const { nodes, people } = generate(config, site);
  const terrain = { ...site, density: densityOf(people) };
  const scan = { nodes, terrain, loss: matrix(terrain, config, nodes) };
  const beacon = nodes.findIndex((p) => p.beacon && p.name === 'Higher Love');
  for (const burst of [0, 25]) {
    const c = { ...config, burst, burstWindow: 0 };
    const [{ coverage }, ...runs] = campStudy({ c, frame: 0, beacon }, [scan]);
    const { down, up } = coverage.rows[0];
    for (const r of runs) {
      const { received, forwarded, first, txSeconds } = r.stats;
      console.log(
        [
          seed,
          burst,
          r.label,
          down,
          up,
          coverage.unique,
          coverage.any,
          r.texts,
          r.text.toFixed(4),
          r.busy.toFixed(4),
          r.origins,
          r.positions,
          received,
          forwarded,
          first,
          txSeconds.toFixed(6),
        ].join(','),
      );
    }
  }
}
