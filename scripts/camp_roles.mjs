// node scripts/camp_roles.mjs 42 43 44 45 46 47 48 49 50 51 > out/camp-roles.csv
// Stock firmware only. One public broadcast per fresh simulation. The
// same sites, senders, traffic offers and settings are used in each pair.
import assert from 'node:assert/strict';
import { siteData, grid } from './radio_audit.mjs';
import { interactiveDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { densityOf } from '../web/rf.mjs';
import { snapshot, siteTag, unpackPaths } from '../web/paths.mjs';
import { auditLoad } from '../web/network.mjs';
import { firmwareConfig } from '../web/firmware.mjs';
import { lateCamp } from './late_relay.mjs';

const site = siteData();
site.tag = siteTag(site);
const median = values => {
  const xs = [...values].sort((a, b) => a - b);
  return (xs[(xs.length - 1) >> 1] + xs[xs.length >> 1]) / 2;
};
const seeds = process.argv.slice(2).map(Number);
let header;
for (const seed of seeds.length ? seeds : [42]) {
  const c = {
    ...firmwareConfig(interactiveDefaults, 'stock'), ...festivalScenarios.day, scene: 'day', seed,
    privatePositionShare: 100, forestPositions: false, positionSeconds: 3600, smartTime: 30,
    smartDistance: 100, gpsSeconds: 30, positionProfile: 'flagsOff', probeGroup: [], probeAt: 130,
  };
  const { people, nodes } = generate(c, site);
  const scan = snapshot({ ...site, density: densityOf(people) }, c, nodes, null,
    seed === 42 ? unpackPaths(grid('2026/afternoon')) : null);
  const senders = ['Ranch Arena', 'Sherwood Court', 'Tripolee', 'Camp AC'];
  for (const area of senders) {
    const sender = nodes.findIndex(node => node.name === area);
    assert.ok(sender >= 0 && sender < c.users);
    let requests;
    for (const role of ['CLIENT', 'ROUTER_LATE']) {
      const audit = { publicProbe: true, lateCamp: role === 'ROUTER_LATE' ? lateCamp : null };
      const { busy, load, trials: [trial] } = auditLoad(c, [scan], audit, sender);
      requests ??= audit.offered;
      assert.deepEqual(audit.offered, requests);
      assert.equal(trial.messageTargets, c.users - 1);
      assert.equal(trial.messageHits, trial.heard);
      assert.ok(!trial.truncated);
      const sent = trial.events.filter(e => e.from >= c.users);
      const clamped = sent.filter(e => e.clampedAt != null);
      assert.ok(clamped.every(e => e.t >= e.lateUntil));
      const beacons = audit.radios.slice(c.users);
      const row = {
        seed, area, sender: sender + 1, role, reached: trial.heard, targets: trial.messageTargets,
        beaconTx: sent.length, lateTx: clamped.length, allTx: trial.events.length, lastTxEnd: trial.end,
        busy, meter: median(audit.readings.map(median)), ranchBusy: median(load.monitors[0].busy),
        beaconRelaysPerMinute: beacons.reduce((sum, b) => sum + b.relays, 0) * 60 / load.series.length,
        beaconDutyPct: 100 * beacons.reduce((sum, b) => sum + b.txSeconds, 0) / beacons.length / load.series.length,
      };
      if (!header) console.log((header = Object.keys(row)).join(','));
      console.log(header.map(k => typeof row[k] === 'number' ? +row[k].toFixed(4) : row[k]).join(','));
    }
  }
}
