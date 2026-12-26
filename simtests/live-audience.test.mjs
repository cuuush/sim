import test from 'node:test';
import assert from 'node:assert/strict';
import { siteData } from '../scripts/radio_audit.mjs';
import { auditLoad, openNetwork, simulate } from '../web/network.mjs';
import { festivalDefaults } from '../web/scene.mjs';
import { densityOf } from '../web/rf.mjs';

const terrain = { ...siteData(), density: densityOf([]) };
const config = {
  ...festivalDefaults,
  seed: 42,
  users: 2,
  beacons: 0,
  traffic: 0,
  gpsSeconds: 0,
  mixedTraffic: true,
  broadcastAck: true,
  routing: 'trace',
};

// Use fixed radio links so a failed traceroute cannot be rescued by a
// change in the map's terrain. Only the passive listeners use site data.
function links(users, lossDb) {
  const nodes = Array.from({ length: users }, (_, i) => ({ x: 505 + i, y: 990, nodeNum: i + 1 }));
  const loss = new Float32Array(users * users).fill(lossDb);
  for (let i = 0; i < users; i++) loss[i * users + i] = Infinity;
  return [{ nodes, terrain, loss }];
}

test('selecting Trace leaves the running network untouched until the first explicit DM', () => {
  const scans = links(2, 99);
  const live = openNetwork(config, scans, 0, 1, true);
  const idle = openNetwork({ ...config, routing: 'auto' }, scans, 0, 1, true);
  assert.deepEqual(live.initial, idle.initial);
  assert.deepEqual(live.advance(5), idle.advance(5));
  const samples = live.advance(10, true);
  const frames = samples.flatMap((s) => s.transmissions);
  assert.equal(frames[0].kind, 'trace');
  assert.ok(frames[0].t >= 5);
  assert.ok(frames.find((e) => e.kind === 'traceReply').end <= frames.find((e) => e.kind === 'probe').t);
  const result = samples.at(-1).test;
  assert.equal(result.at, 5);
  assert.equal(result.received, 1);
  assert.ok(result.ack && result.done);
  const next = live.advance(10, true).flatMap((s) => s.transmissions);
  assert.equal(next[0].kind, 'probe');
  assert.ok(!next.some((e) => e.kind === 'trace'));
});

test('a failed live traceroute finishes its retries before the DM falls back to flooding', () => {
  const live = openNetwork(config, links(2, Infinity), 0, 1, true);
  const samples = live.advance(60, true);
  const frames = samples.flatMap((s) => s.transmissions);
  assert.deepEqual(samples[0].test, { at: 0, tracing: true });
  const route = frames.filter((e) => e.kind === 'trace');
  assert.equal(route.length, 5);
  assert.ok(route.at(-1).end <= frames.find((e) => e.kind === 'probe').t);
  const result = samples.at(-1).test;
  assert.equal(result.at, 0);
  assert.ok(result.done && !result.ack && !result.received);
});

test('timed and continuous load use the same selected squad without adding a user request', () => {
  const c = {
    ...config,
    users: 10,
    routing: 'auto',
    burst: 100,
    burstWindow: 0,
    probeGroup: [0, 2, 4],
    collectText: true,
    omitProbes: true,
  };
  const scans = links(c.users, 99);
  const { load } = simulate(c, scans, 1, -1, false, true);
  const sender = load.messages.find((m) => m.burst && m.from === 1);
  assert.deepEqual(sender.recipientIds, c.probeGroup);
  const live = openNetwork(c, scans, 1);
  const samples = Array.from({ length: 4 }, () => live.advance(60)).flat();
  for (const { t, row, test, health } of samples) {
    assert.equal(test, undefined);
    assert.equal(row.tx, load.series[t - 1].tx);
    assert.equal(row.relays, load.series[t - 1].relays);
    assert.deepEqual(health.network, load.health.network[t]);
  }
});

test('observer counts distinguish first RF copies, opaque repeats and readable group texts', () => {
  const c = {
    ...config,
    users: 8,
    chatSize: 4,
    burst: 100,
    burstWindow: 60,
    hops: 1,
    routing: 'auto',
    broadcastAck: false,
  };
  const scans = links(c.users, 100);
  for (const sharedKeys of [false, true]) {
    const audit = { sharedKeys };
    const run = auditLoad(c, scans, audit);
    assert.equal(run.counts.text, 8);
    for (const r of audit.radios) {
      // Each person sends once. The seven other packets are first RF
      // arrivals even when only three came from the same private squad.
      assert.equal(r.firstByKind.group, 7);
      assert.equal(r.opaqueFirst, sharedKeys ? 0 : 4);
      assert.equal(r.channelTexts, sharedKeys ? 7 : 3);
      assert.equal(r.good, 7 + r.duplicate);
      assert.equal(r.duplicate, r.opaqueRepeats + r.readableRepeats);
      assert.ok(r.readableRepeats > 0);
      assert.equal(r.opaqueRepeats > 0, !sharedKeys);
    }
  }
});
