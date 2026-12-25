// Audit-only replication on five original and thirty new layouts.
// Run "node scripts/radio_holdout.mjs > out/radio-holdout.csv".
// Optional integer arguments specify seeds. Takes several minutes on one core.
import assert from 'node:assert/strict';
import { setup } from '../web/journeys.mjs';
import { simulate as originalEngine } from '../web/network.mjs';
import { matrix, modem, pathLoss, densityOf, txPower } from '../web/rf.mjs';
import { scorePlan, siteCandidate } from '../web/planning.mjs';
import { festivalDefaults, distance } from '../web/scene.mjs';
import { vehicles } from '../web/vehicles.mjs';
import { siteData } from './radio_audit.mjs';

const args = process.argv.slice(2);
const opaque = args[0] === '--opaque';
if (opaque) args.shift();
const simulate = opaque ? (await import('./radio_opaque.mjs')).simulateOpaque : originalEngine;
const seeds = args.length ? args.map(Number) : Array.from({ length: 35 }, (_, i) => 42 + i);
const site = siteData();
const round = (v) => +v.toFixed(4);
let header;
for (const seed of seeds) {
  assert.ok(Number.isSafeInteger(seed));
  // Fresh crowd and car mix per seed. Reuse 2025 only for the original five.
  const crowdSeed = seed <= 46 ? 2025 : 2026 + seed - 47;
  site.cars = vehicles(festivalDefaults.occupancy, crowdSeed, false).heights;
  const { config: c, base, source, friend } = setup({ ...festivalDefaults, seed, crowdSeed }, 'back40', site);
  const original = base.nodes;
  assert.equal(original[source].name, 'Back 40');
  assert.equal(original[friend].name, 'Kilowatt');
  const terrain = { ...site, density: densityOf(base.people) };
  const baseLoss = matrix(terrain, c, original);
  // The original test site and a receiver-side comparison at the same
  // distance in map units from the respective casting targets.
  const back = siteCandidate(site, { x: 1455, y: 1230 });
  const ga = siteCandidate(site, { x: 786, y: 1143 });
  assert.equal(back?.name, 'Back 40');
  assert.equal(ga?.name, 'Kilowatt');
  for (const [place, sitePoint, height] of [
    ['none', null, 0],
    ['back40', back, 2.4],
    ['back40', back, 3],
    ['back40', back, 5],
    ['kilowatt', ga, 3],
  ]) {
    const extra = sitePoint ? { ...sitePoint, radioHeight: height } : null;
    const nodes = extra ? original.concat(extra) : original;
    const n = nodes.length;
    const loss = extra ? matrix(terrain, c, nodes, baseLoss) : baseLoss;
    const id = n - 1;
    if (extra)
      for (let i = 0; i < original.length; i++)
        for (let j = 0; j < original.length; j++) assert.equal(loss[i * n + j], baseLoss[i * (n - 1) + j]);
    const configs = [['MediumFast', 3]];
    if (place === 'none' || (place === 'back40' && height === 3))
      configs.push(['MediumFast', 2], ['MediumTurbo', 3]);
    for (const [preset, hops] of configs) {
      const config = { ...c, beacons: n - c.users, preset, hops };
      const radio = modem(config);
      const margin = (i, j) => txPower(config, nodes[i]) - loss[i * n + j] - radio.threshold;
      const r = simulate(config, [{ nodes, loss }], source, friend, true);
      const score = scorePlan(r, [friend]);
      const via = (path) => extra && path.some((leg) => leg.from === id);
      const near = place === 'kilowatt' ? friend : source;
      const far = place === 'kilowatt' ? source : friend;
      const med = extra ? pathLoss(terrain, c, extra, nodes[far], []) : null;
      let down = 0,
        up = 0;
      if (extra)
        for (let i = 0; i < c.users; i++) {
          down += Number(margin(id, i) >= 0);
          up += Number(margin(i, id) >= 0);
        }
      const row = {
        seed,
        crowd_seed: crowdSeed,
        extra_site: place,
        height_m: height,
        preset,
        hops,
        sender_id: source + 1,
        receiver_id: friend + 1,
        distance_m: round(distance(nodes[source], nodes[friend])),
        sender_to_receiver_db: round(margin(source, friend)),
        near_to_extra_m: extra ? round(distance(extra, nodes[near])) : '',
        far_median_db: extra ? round(med.rssi - radio.threshold) : '',
        extra_to_far_db: extra ? round(margin(id, far)) : '',
        far_to_extra_db: extra ? round(margin(far, id)) : '',
        extra_down: extra ? down : '',
        extra_up: extra ? up : '',
        sends: score.n,
        heard: score.hits,
        ack: score.confirmed,
        via_extra: r.trials.filter((t) => via(t.route)).length,
        ack_via_extra: r.trials.filter((t) => via(t.reply)).length,
        tx_sec_per_send: round(score.airtime),
      };
      if (!header) {
        header = Object.keys(row);
        console.log(header.join(','));
      }
      console.log(header.map((k) => row[k]).join(','));
    }
  }
}
