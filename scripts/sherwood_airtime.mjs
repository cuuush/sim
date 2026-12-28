// Run with Node 24 at the source revision in SHERWOOD-FIRMWARE.md.
// This command excludes the isolated X1 power case. See the report for the full run.
// node scripts/sherwood_airtime.mjs > /tmp/sherwood.csv
import assert from 'node:assert/strict';
import { siteData } from './radio_audit.mjs';
import { webDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { siteTag, snapshot } from '../web/paths.mjs';
import { receivers } from '../web/receivers.mjs';
import { densityOf, txPower } from '../web/rf.mjs';
import { openNetwork } from '../web/network.mjs';
import { meterEntries } from '../web/local-observer.mjs';

const site = siteData();
site.tag = siteTag(site);
const cases = {
  active: {},
  halfPrivateGPS: { privatePositionShare: 50 },
  alignedClocks: { localClocks: false },
  noPrivateGPS: { privatePositionShare: 0 },
  noMeshGPS: { privatePositionShare: 0, forestPositions: false },
  ...(process.env.TEST_X1 === '1' ? { lowX1: {} } : {}),
};
const sum = xs => xs.reduce((a, b) => a + b, 0);
const mean = xs => sum(xs) / xs.length;
const seeds = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [42, 43, 44, 45, 46];
console.log('users,seed,profile,minute,meter_pct,detectable_pct,at_least_40_secs,private_gps_pp,public_gps_pp,relayed_pp,opaque_relay_pp,bad_pp,requests,tx,relays,opaque_relays,queue_end');
for (const users of [250, 500]) for (const seed of seeds) {
  const c = { ...webDefaults, ...festivalScenarios.day, scene: 'day', seed, users, campListeners: true };
  assert.deepEqual([c.firmware, c.preset, c.hops, c.beacons, c.squadShare, c.privatePositionShare],
    ['ef27', 'MediumTurbo', 3, 10, 65, 100]);
  const { nodes, people } = generate(c, site);
  const scan = snapshot({ ...site, density: densityOf(people) }, c, nodes);
  const requested = [];
  for (const [profile, patch] of Object.entries(cases)) {
    // Diagnostic power split is only supported in an isolated source fixture.
    let view = scan;
    if (profile === 'lowX1') {
      const { isX1 } = receivers(c, nodes.length);
      view = { ...scan, nodes: nodes.map((node, i) => isX1[i] ? { ...node, testPower: 10.86 } : node) };
      view.nodes.forEach((node, i) => assert.equal(txPower(c, node), node.beacon ? c.beaconPower : isX1[i] ? 10.86 : 20));
    }
    const network = openNetwork({ ...c, ...patch }, [view]);
    const i = network.points.findIndex(p => p.name === 'Sherwood Court');
    assert.ok(i >= 0);
    for (let minute = 1; minute <= 5; minute++) {
      const rows = network.advance(60);
      const requests = rows.map(s => s.row.requests);
      requested[minute] ??= requests;
      assert.deepEqual(requests, requested[minute]);
      const mixes = rows.map(s => s.mix[i]);
      const ms = key => mean(mixes.map(m => m[key])) / 600;
      const part = kind => mean(mixes.map(m => meterEntries(m).find(e => e.kind === kind).ms)) / 600;
      const meter = rows.map(s => s.meter[i]);
      for (const r of rows) {
        assert.equal(sum(r.mix[i].credits) / 600, r.meter[i]);
        assert.equal(r.transmissions.length, r.row.tx);
      }
      const summary = [
        mean(meter), mean(rows.map(s => s.busy[i])), meter.filter(m => m >= 40).length,
        part('privateFix'), part('position'), ms('relayMs'), mean(mixes.map(m => sum(m.opaqueMs))) / 600, ms('badMs'),
        sum(requests.map(r => sum(Object.values(r)))),
        ...['tx', 'relays', 'opaque'].map(k => sum(rows.map(s => s.row[k]))),
        rows.at(-1).health.areas[i].pending,
      ];
      assert.ok(summary.every(Number.isFinite));
      console.log([users, seed, profile, minute, ...summary.map(n => Number(n.toFixed(4)))].join(','));
    }
  }
}
