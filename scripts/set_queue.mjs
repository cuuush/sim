// Ten minutes at peak night, stationary, no injected probes. Pair the same
// requests on the same RF matrix. The alternative history size and shared
// keys are diagnostics, not supported EF27 settings.
//   node scripts/set_queue.mjs [seed]
import assert from 'node:assert/strict';
import { grid, siteData } from './radio_audit.mjs';
import { webDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { siteTag, snapshot, unpackPaths } from '../web/paths.mjs';
import { densityOf } from '../web/rf.mjs';
import { queueCapacity } from '../web/health.mjs';
import { auditLoad, openNetwork } from '../web/network.mjs';
import { messageRate } from '../web/traffic-mix.mjs';

const site = siteData();
site.tag = siteTag(site);
const seed = Number(process.argv[2] ?? 42);
assert(Number.isSafeInteger(seed));
const c = {
  ...webDefaults, ...festivalScenarios.night, seed, scene: 'night', move: false,
  collectText: true, omitProbes: true, loadMinutes: 10,
};
const { nodes, people } = generate(c, site);
const scan = snapshot({ ...site, density: densityOf(people) }, c, nodes, null, unpackPaths(grid('2026/paths')));
const onlyPublic = { textMix: { public: 100, group: 0, dm: 0 }, gpsSeconds: 0 };
const cases = [
  ['mixed', {}, {}],
  ['no_private_gps', { privatePositionShare: 0 }, {}],
  ['no_broadcast_retries', { broadcastAck: false }, {}],
  ['history_4096', {}, { historySize: 4096 }],
  ['shared_group_keys', {}, { sharedKeys: true }],
  ['public_only_no_gps', onlyPublic, {}],
];

let timing, offered;
const sum = map => Object.values(map).reduce((a, b) => a + b, 0);
for (const [label, changes, study] of cases) {
  const config = { ...c, ...changes };
  const { load } = auditLoad(config, [scan], study);
  const { transmissions, messages, health } = load;
  const requests = messages.map(m => [m.born, m.from]);
  timing ??= requests;
  assert.deepEqual(requests, timing, 'Every arm has the same text senders and request times');
  if (changes !== onlyPublic) {
    // Request group membership is intentionally changed under sharedKeys.
    const inputs = messages.map(m => [m.born, m.from, m.kind, m.to, m.bytes]);
    offered ??= inputs;
    assert.deepEqual(inputs, offered);
  } else {
    assert.ok(messages.every(m => m.kind === 'text' && !m.private));
    assert.equal(sum(study.opaqueKinds), 0);
  }
  const last = health.network[600];
  assert.equal(messages.length, sum(study.offered));
  assert.equal(last.drops, last.relayDrops + last.originDrops);
  assert.equal(last.drops, last.evicted + last.rejected);
  assert.ok(last.pending <= nodes.length * queueCapacity);
  assert.equal(sum(study.relayKinds), transmissions.filter(e => e.wave).length);
  assert.equal(sum(study.opaqueKinds), load.opaqueRelays);
  const { meter } = load.monitors.find(m => m.name === 'Sherwood Court');
  assert.equal(meter.length, 600);
  if (label === 'mixed') {
    // Check every reported second against the continuously advancing
    // session used by the browser. Neither side injects a test broadcast.
    const live = openNetwork(config, [scan]);
    const point = live.points.findIndex(p => p.name === 'Sherwood Court');
    assert.ok(point >= 0);
    for (let minute = 0; minute < 10; minute++) {
      for (const sample of live.advance(60)) {
        const second = sample.t;
        assert.equal(load.series[second - 1].tx, sample.row.tx);
        assert.equal(load.series[second - 1].relays, sample.row.relays);
        for (const k of ['pending', 'relayDrops', 'originDrops'])
          assert.equal(health.network[second][k], sample.health.network[k], k + ' at ' + second);
        assert.ok(Math.abs(meter[second - 1] - sample.meter[point]) < 0.00001);
      }
    }
  }
  const row = {
    scenario: label, seed, users: c.users, camps: c.beacons, texts_per_hour: messageRate(config),
    public: study.offered.public, group: study.offered.group, dm: study.offered.dm,
    private_gps_starts: transmissions.filter(e => !e.wave && e.kind === 'privateFix').length,
    forest_gps_starts: transmissions.filter(e => !e.wave && e.kind === 'position').length,
    starts: transmissions.length, relay_starts: sum(study.relayKinds), opaque: sum(study.opaqueKinds),
    group_relays_opaque: study.opaqueKinds.text ?? 0, dm_relays_opaque: study.opaqueKinds.dm ?? 0,
    gps_relays_opaque: study.opaqueKinds.privateFix ?? 0,
    pending_1min: health.network[60].pending, pending_5min: health.network[300].pending,
    pending_10min: last.pending, queue_capacity: nodes.length * queueCapacity,
    drops: last.drops, relay_drops: last.relayDrops, origin_drops: last.originDrops,
    sherwood_mean_pct: (sum(meter) / meter.length).toFixed(2),
  };
  if (label === 'mixed') console.log(Object.keys(row).join(','));
  console.log(Object.values(row).join(','));
}
