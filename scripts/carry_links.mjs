// Run with Node 24. Only the transmitting card changes placement.
// Count static sensitivity crossings independently of medium access.
import { siteData, grid } from './radio_audit.mjs';
import { webDefaults, festivalScenarios, generate, stages, M } from '../web/scene.mjs';
import { densityOf, txPower } from '../web/rf.mjs';
import { snapshot, siteTag, unpackPaths } from '../web/paths.mjs';
import { receivers } from '../web/receivers.mjs';

const site = siteData();
site.tag = siteTag(site);
console.log('scene,sender,distance_m,external,internal,external_outside_stage,internal_outside_stage');
for (const scene of ['day', 'night']) {
  const c = { ...webDefaults, ...festivalScenarios[scene], scene };
  const { nodes, people } = generate(c, site);
  const terrain = { ...site, density: densityOf(people) };
  const cache = unpackPaths(grid(scene === 'day' ? '2026/afternoon' : '2026/paths'));
  const base = snapshot(terrain, c, nodes, null, cache);
  const { levels } = receivers(c);
  const [x, y] = stages[1].front;
  for (let i = 0; i < c.users; i++) {
    const wearer = nodes[i];
    if (wearer.group !== 1) continue;
    const other = nodes.slice();
    other[i] = { ...wearer, carry: 1 - wearer.carry };
    const changed = snapshot(terrain, c, other, base);
    const all = [0, 0], distant = [0, 0];
    for (const scan of [base, changed]) {
      const sender = scan.nodes[i];
      for (let j = 0; j < c.users; j++) {
        const signal = txPower(c, sender) - scan.loss[i * nodes.length + j];
        if (i === j || signal < levels[j]) continue;
        all[sender.carry]++;
        if (nodes[j].group !== 1) distant[sender.carry]++;
      }
    }
    const distance = M * Math.hypot(wearer.x - x, wearer.y - y);
    console.log([scene, i+1, distance.toFixed(3), ...all, ...distant].join(','));
  }
}
