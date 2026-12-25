// Hold each published physical layout fixed. Change only pair shadows OR only
// the simulation's packet RNG seed. Repeat the height comparison, with the
// same draw for every height in each comparison.
// node scripts/radio_repeats.mjs > out/radio-repeats.csv
import { siteData, topLeft } from './radio_audit.mjs';
import { setup } from '../web/journeys.mjs';
import { simulate } from '../web/network.mjs';
import { densityOf, modem, pathLoss, txPower } from '../web/rf.mjs';
import { siteCandidate, scorePlan } from '../web/planning.mjs';
import { festivalDefaults, random } from '../web/scene.mjs';
import assert from 'node:assert/strict';

const site = siteData();
const candidate = siteCandidate(site, { x: 1455, y: 1230 });
const seeds = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [42, 43, 44, 45, 46];
let header;
for (const seed of seeds) {
  const { config: c, base, source, friend } = setup({ ...festivalDefaults, seed }, 'back40', site);
  assert.equal(c.relay, 100);
  const terrain = { ...site, density: densityOf(base.people) };
  const n = base.nodes.length + 1;
  const full = base.nodes.concat({ ...candidate, radioHeight: 3 });
  const alt = { ...candidate, radioHeight: 5 };
  const med = new Float64Array(n * n).fill(Infinity);
  const higher = new Float64Array(n - 1);
  for (let i = 1; i < n; i++)
    for (let j = 0; j < i; j++) {
      med[i * n + j] = pathLoss(terrain, c, full[i], full[j]);
      if (i === n - 1) higher[j] = pathLoss(terrain, c, alt, full[j]);
    }
  function draw(id) {
    const rng = random(id + 17031);
    const low = new Float32Array(n * n).fill(Infinity),
      high = new Float32Array(n * n).fill(Infinity);
    for (let i = 1; i < n; i++)
      for (let j = 0; j < i; j++) {
        const delta = c.shadow * Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
        low[i * n + j] = low[j * n + i] = med[i * n + j] + delta;
        high[i * n + j] = high[j * n + i] = (i === n - 1 ? higher[j] : med[i * n + j]) + delta;
      }
    return [
      { nodes: base.nodes, loss: topLeft(low, n, n - 1), height: 0 },
      { nodes: full, loss: low, height: 3 },
      { nodes: base.nodes.concat(alt), loss: high, height: 5 },
    ];
  }
  const original = draw(seed);
  for (const axis of ['reference', 'shadow', 'traffic']) {
    for (let rep = 1; rep <= (axis === 'reference' ? 1 : 6); rep++) {
      const newSeed = seed + rep * 12347;
      const networkSeed = axis === 'traffic' ? newSeed : seed;
      const shadowSeed = axis === 'shadow' ? newSeed : seed;
      for (const scan of axis === 'shadow' ? draw(shadowSeed) : original) {
        const { nodes, loss, height } = scan;
        const config = { ...c, seed: networkSeed, beacons: nodes.length - c.users };
        const sim = simulate(config, [scan], source, friend, true);
        const score = scorePlan(sim, [friend]);
        const margin = (i, j) =>
          txPower(config, nodes[i]) - loss[i * nodes.length + j] - modem(config).threshold;
        const row = {
          seed,
          axis,
          rep,
          network_seed: networkSeed,
          shadow_seed: shadowSeed,
          extra_m: height,
          sends: score.n,
          heard: score.hits,
          ack: score.confirmed,
          source_to_extra: height ? +margin(source, n - 1).toFixed(3) : '',
          extra_to_friend: height ? +margin(n - 1, friend).toFixed(3) : '',
          via_extra: sim.trials.filter((t) => t.route.some((leg) => leg.from === n - 1)).length,
          direct_bridge: sim.trials.filter((t) => t.route.length === 2 && t.route[0].to === n - 1).length,
          tx_sec_per_send: +score.airtime.toFixed(4),
        };
        if (!header) {
          header = Object.keys(row);
          console.log(header.join(','));
        }
        console.log(header.map((k) => row[k]).join(','));
      }
    }
  }
}
