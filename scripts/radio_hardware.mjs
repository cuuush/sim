// Direct links only. Semtech LR2021 Rev. 1.1 Table 3-17 typical G13 rx_boost=7,
// SF9, CR4/5 sub-GHz sensitivity. Stress bracket, not an X1 board measurement.
// The X1 assignment here matches the simulator battery order by seed.
import { deviceOrder } from '../web/energy.mjs';
import { siteTag, snapshot, unpackPaths } from '../web/paths.mjs';
import { densityOf, modem, txPower } from '../web/rf.mjs';
import { festivalDefaults as c, generate } from '../web/scene.mjs';
import { grid, siteData } from './radio_audit.mjs';
const site = siteData();
site.tag = siteTag(site);
const { nodes, people } = generate(c, site);
const { loss } = snapshot(
  { ...site, density: densityOf(people) },
  c,
  nodes,
  null,
  unpackPaths(grid('paths')),
);
const x1 = new Set(deviceOrder(c.users, c.seed).slice(0, Math.round((c.users * c.x1Share) / 100)));
console.log('preset,baseline_dbm,g13_dbm,beacon,above_current,above_mixed,above_all_g13,return_current');
for (const [preset, g13] of [
  ['MediumFast', -130],
  ['MediumTurbo', -127.5],
]) {
  const { threshold } = modem({ ...c, preset });
  for (let b = c.users; b < nodes.length; b++) {
    let baseline = 0,
      mixed = 0,
      full = 0,
      back = 0;
    for (let i = 0; i < c.users; i++) {
      const p = txPower(c, nodes[b]) - loss[b * nodes.length + i];
      baseline += p >= threshold;
      mixed += p >= (x1.has(i) ? g13 : threshold);
      full += p >= g13;
      back += txPower(c, nodes[i]) - loss[i * nodes.length + b] >= threshold;
    }
    console.log([preset, threshold.toFixed(2), g13, b + 1 - c.users, baseline, mixed, full, back].join(','));
  }
}
