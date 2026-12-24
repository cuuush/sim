// node scripts/receiver_study.mjs > out/receivers/mixed.csv
// Same 500 people, same group memberships and outgoing requests. Change
// receiver mix and preset only. Last row repeats the UI timer experiment.
import assert from 'node:assert/strict';
import { grid, siteData } from './radio_audit.mjs';
import { festivalDefaults, generate, movement } from '../web/scene.mjs';
import { snapshot, siteTag, unpackPaths } from '../web/paths.mjs';
import { simulate } from '../web/network.mjs';
import { densityOf } from '../web/rf.mjs';
import { receivers } from '../web/receivers.mjs';
import { measureLoad } from '../web/load-controls.mjs';
import { directCoverage } from '../web/beacons.mjs';

const site = siteData();
site.tag = siteTag(site);
const base = generate(festivalDefaults, site);
const scans = Array.from({ length: 5 }, (_, i) => {
  const { nodes, people } = movement(base, festivalDefaults, 60 * i);
  const cache = unpackPaths(grid(i ? 'walk-' + i : 'paths'));
  const frame = snapshot({ ...site, density: densityOf(people) }, festivalDefaults, nodes, null, cache);
  assert.equal(frame.tag, cache.tag);
  return frame;
});
scans[0].movementBase = base;
const configs = [];
for (const preset of ['MediumFast', 'MediumTurbo']) {
  for (const x1Share of [0, 50, 100])
    configs.push({ preset, x1Share, mixedTraffic: true, broadcastAck: true, chatSize: 0 });
}
configs.push({
  preset: 'MediumFast',
  x1Share: 50,
  mixedTraffic: false,
  broadcastAck: false,
  rxRearm: true,
  chatSize: 5,
});
let keys, requests;
for (const setting of configs) {
  const c = {
    ...festivalDefaults,
    move: true,
    omitProbes: true,
    collectText: true,
    burst: 25,
    burstWindow: 60,
    ...setting,
  };
  const hardware = receivers(c);
  const at = scans[0].nodes.findIndex((n) => n.beacon && n.name === 'Higher Love');
  const { down, up, both } = directCoverage(c, scans[0], at).rows[0];
  const r = simulate(c, scans, 0, -1, false, true);
  const demand = r.load.messages.map((p) => [p.kind, p.born, p.from, p.to, p.burst, p.targets]);
  if (c.mixedTraffic) {
    requests ??= demand;
    assert.deepEqual(demand, requests);
  }
  const m = measureLoad(c, r);
  assert.equal(m.attempted, 125);
  assert.equal(m.targets, 500);
  const row = {
    seed: c.seed,
    preset: c.preset,
    profile: c.rxRearm ? 'timer_check' : 'mixed',
    t1000_count: r.oldCount,
    x1_count: r.newCount,
    t1000_dbm: hardware.t1000,
    x1_dbm: hardware.x1,
    camp_dbm: hardware.camp,
    higher_love_down: down,
    higher_love_up: up,
    higher_love_both: both,
    texts: m.attempted,
    started: m.started,
    targets: m.targets,
    delivered: m.delivered,
    delivery_pct: m.reach,
    full_groups: m.allReceived,
    p95_wait_started_s: m.p95,
    median_busy_pct: m.busy,
    dm_requests: r.dm,
    dm_received: r.dmHits,
    dm_ack: r.ack,
  };
  if (!keys) {
    keys = Object.keys(row);
    console.log(keys.join(','));
  }
  console.log(keys.map((k) => (typeof row[k] === 'number' ? +row[k].toFixed(4) : row[k])).join(','));
}
