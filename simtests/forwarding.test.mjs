import test from 'node:test';
import assert from 'node:assert/strict';
import { simulate } from '../web/network.mjs';
import { defaults, interactiveDefaults, webDefaults } from '../web/scene.mjs';
import { modem } from '../web/rf.mjs';
import { ackFrame } from '../web/frames.mjs';
import {
  cancelReadable,
  channelKeys,
  claimOpaque,
  packetPriority,
  receptionPath,
  trafficGroups,
} from '../web/forwarding.mjs';

function fixture(users, edges, options = {}) {
  const c = {
    ...defaults,
    users,
    beacons: 0,
    hops: 2,
    traffic: 0,
    seed: 42,
    gpsSeconds: 0,
    ...options,
  };
  const n = users + c.beacons;
  const nodes = Array.from({ length: n }, (_, i) => ({ x: i + 600, y: 990, beacon: i >= users }));
  const loss = new Float32Array(n * n).fill(edges ? 190 : 100);
  for (let i = 0; i < n; i++) loss[i * n + i] = Infinity;
  for (const [i, j, db] of edges || []) loss[i * n + j] = loss[j * n + i] = db;
  return (changes = {}, dest = -1, dm = false, isolated = true, monitor = true) =>
    simulate({ ...c, ...changes }, [{ nodes, loss }], 0, dest, dm, monitor, isolated);
}

test('many distinct opaque relays can fill a channel even with one hop and no retries', () => {
  // A fully connected control isolates queue cancellation from geography.
  const users = 101;
  const nodes = Array.from({ length: users }, (_, i) => ({ x: i + 600, y: 990 }));
  const loss = new Float32Array(users * users).fill(105);
  for (let i = 0; i < users; i++) loss[i * users + i] = Infinity;
  for (const hops of [1, 3]) {
    for (const probeGroup of [[], [1, 2, 3, 4]]) {
      const config = { ...webDefaults, seed: 42, users, beacons: 0, probeAt: 130, hops, probeGroup };
      const t = simulate(config, [{ nodes, loss }], 0, -1, false, true, true).trials[0];
      assert.equal(t.events[0].received.length, 100);
      assert.equal(t.originAttempts, 1);
      assert.equal(t.events.length, new Set(t.events.map(e => e.from)).size);
      assert.equal(t.events.length, probeGroup.length ? 97 : 9);
      assert.equal(t.events.filter(e => e.opaque).length, probeGroup.length ? 96 : 0);
      assert.equal(t.messageHits, probeGroup.length || 100);
    }
  }
});

test('opaque relay FIFO uses 32 insertions per radio and duplicates never refresh a slot', () => {
  const writes = new Uint32Array(2);
  const original = new Uint32Array(2);
  assert.ok(claimOpaque(writes, original, 1));
  for (let i = 0; i < 31; i++) {
    assert.ok(claimOpaque(writes, new Uint32Array(2), 1));
    assert.equal(claimOpaque(writes, original, 1), false);
  }
  assert.ok(claimOpaque(writes, original, 0));
  assert.equal(claimOpaque(writes, original, 1), false);
  assert.ok(claimOpaque(writes, new Uint32Array(2), 1));
  assert.ok(claimOpaque(writes, original, 1));
});

test('EF27 reconstructs queue priority from the readable payload or just the RF header', () => {
  assert.equal(packetPriority('text', false, false, false), 100);
  assert.equal(packetPriority('text', true, false, false), 100);
  assert.equal(packetPriority('text', true, true, false), 64);
  assert.equal(packetPriority('dm', true, true, true), 70);
  assert.equal(packetPriority('ack', true, false, false), 120);
  assert.equal(packetPriority('privateFix', false, false, false), 10);
  assert.equal(packetPriority('privateFix', true, true, false), 64);
});

test('readable chat permits one duplicate up to the EF27 busyness limits', () => {
  assert.equal(cancelReadable(true, 0, 6, 144, 10), false);
  for (const args of [
    [1, 0, 0, 0],
    [0, 6.001, 0, 0],
    [0, 0, 144.001, 0],
    [0, 0, 0, 11],
  ])
    assert.ok(cancelReadable(true, ...args));
  assert.ok(cancelReadable(false, 0, 0, 0, 0));
});

// Radio 2 has low SNR and wins contention. Radio 1 hears it but is the
// only link to 3. Extra listeners place 1 over the active-neighbour limit.
const edges = [
  [0, 1, 95],
  [0, 2, 141],
  [1, 2, 90],
  [1, 3, 100],
];
const dense = [...edges, ...Array.from({ length: 8 }, (_, i) => [1, 4 + i, 100])];

test('one private broadcast preserves outsider RF evidence and relaying without a DM ACK', () => {
  const run = fixture(12, dense);
  const publicRun = run();
  const privateRun = run({ probeGroup: [3] });
  const bridgeMember = run({ probeGroup: [1, 3] });
  const dm = run({}, 3, true);
  assert.equal(publicRun.reach[3], 0);
  assert.equal(bridgeMember.reach[3], 0);
  assert.equal(privateRun.reach[3], 8);
  assert.equal(dm.confirmed, 8);
  assert.ok(fixture(4, edges)().reach[3] > 0);
  for (const [k, t] of privateRun.trials.entries()) {
    assert.equal(publicRun.trials[k].forward[1].reason, 'suppressed');
    assert.equal(bridgeMember.trials[k].forward[1].reason, 'suppressed');
    assert.equal(t.forward[1].reason, 'forwarded');
    assert.ok(t.forward[1].opaque);
    const sent = t.events[t.forward[1].tx];
    assert.ok(sent.opaque);
    const duplicate = t.events[sent.duplicateTx];
    assert.equal(duplicate.from, 2);
    assert.ok(duplicate.end <= sent.t && duplicate.end > t.forward[1].at);
    assert.equal(t.forward[3].opaque, false);
    assert.ok(t.heard > t.messageHits);
    assert.deepEqual([t.messageHits, t.messageTargets], [1, 1]);
    assert.equal(t.backward, null);
    assert.ok(t.events.every((e) => !e.reply));
    assert.equal(t.events.filter((e) => !e.wave).length, 1);
    assert.equal(t.events.flatMap((e) => e.received).length, t.heard);
    assert.deepEqual(
      receptionPath(t, 3).map((l) => l.from),
      [0, 1],
    );
    const air = (e) => +(e.end - e.t).toFixed(6);
    assert.equal(air(t.events[0]), air(publicRun.trials[k].events[0]));
    assert.equal(
      air(dm.trials[k].events[0]),
      +modem(defaults)
        .air(defaults.packetSize + 12)
        .toFixed(6),
    );
    assert.equal(air(dm.trials[k].events.find((e) => e.reply)), +modem(defaults).air(ackFrame()).toFixed(6));
  }
});

test('selected squad shares one private channel for the probe and routine traffic', () => {
  for (const users of [6, 11, 17, 500]) {
    const roster = [0, 1, 3, 4, 5];
    const keys = channelKeys(
      { ...defaults, users, mixedTraffic: true, probeGroup: roster.slice(1) },
      users + 2,
      0,
      true,
    );
    assert.equal(keys.probe.targets, 4);
    assert.equal(keys.probe.members[users], 0);
    for (let i = 0; i < users; i++) {
      assert.equal(keys.squads[i] === keys.probe, roster.includes(i));
      assert.ok(keys.squads[i].ids.includes(i));
      for (const id of keys.squads[i].ids) assert.equal(keys.squads[id], keys.squads[i]);
    }
  }
});

test('a private group is one flood with readable targets, unreadable relays and no recipient ACKs', () => {
  // Node 1 is the only path to two group members. Member 5 is out of range.
  const run = fixture(
    6,
    [
      [0, 1, 90],
      [0, 2, 110],
      [1, 3, 115],
      [1, 4, 120],
    ],
    {
      ...defaults,
      users: 6,
      beacons: 0,
      routing: 'trace',
      hops: 2,
      mixedTraffic: true,
      traffic: 0,
      broadcastAck: true,
      probeAt: 130,
      probeGroup: [2, 3, 4, 5],
    },
  );
  for (const isolated of [false, true]) {
    const r = run({}, -1, false, isolated);
    assert.equal(r.trials.length, 1);
    const t = r.trials[0];
    // Hidden relays overlap at the sender. Their first echo is lost,
    // triggering an origin retry. Friends must still be counted once.
    assert.equal(t.originAttempts, 2);
    assert.equal(t.messageTargets, 4);
    assert.equal(t.messageHits, 3);
    assert.equal(t.forward[1].opaque, true);
    assert.equal(t.forward[5].at, null);
    assert.deepEqual(
      t.forward.slice(2).map((f) => f.opaque),
      [false, false, false, false],
    );
    assert.deepEqual(
      [2, 3, 4, 5].map((id) => receptionPath(t, id).map((l) => l.from)),
      [[0], [0, 1], [0, 1], []],
    );
    assert.equal(t.backward, null);
    const blind = t.events.filter(e => e.from === 1 && e.opaque);
    assert.deepEqual(blind.map(e => e.opaqueCause), ['first', 'retry']);
    assert.ok(t.events.every((e) => e.via < 0 && !e.reply && !e.receipt));
    assert.equal(t.routing, undefined);
  }
  const muted = run({ relay: 0 });
  assert.equal(muted.trials[0].messageHits, 1);
  assert.equal(muted.trials[0].forward[1].reason, 'relayOff');
});

test('a readable ACK cancels a queued opaque request and retains both directions of RF evidence', () => {
  const run = fixture(
    3,
    [
      [0, 1, 95],
      [0, 2, 95],
      [1, 2, 90],
    ],
    { hops: 1 },
  );
  for (const trial of run({}, 1, true).trials) {
    const relay = trial.forward[2];
    assert.equal(relay.reason, 'answered');
    assert.equal(relay.tx, -1);
    assert.equal(relay.receivedTx, 0);
    assert.equal(relay.opaque, true);
    assert.equal(trial.backward[2].opaque, false);
    assert.equal(trial.forward[1].reason, 'destination');
    assert.equal(trial.backward[0].reason, 'destination');
    assert.ok(trial.events.every((e) => e.reply || e.from === 0));
    assert.deepEqual(
      receptionPath(trial, 0, true).map((l) => l.from),
      [1],
    );
    assert.deepEqual(receptionPath(trial, 0), []);
  }
});

test('an exhausted opaque copy can arrive first without consuming the next eligible relay opportunity', () => {
  const run = fixture(6, [
    [0, 1, 145],
    [1, 2, 145],
    [2, 4, 145],
    [0, 3, 90],
    [3, 4, 100],
    [4, 5, 100],
  ]);
  const trial = run({}, 5, true).trials[0];
  const bridge = trial.forward[4];
  assert.equal(bridge.parent, 2);
  assert.equal(bridge.dbm, -125);
  assert.equal(trial.events[bridge.receivedTx].wave, 2);
  const forwarded = trial.events[bridge.tx];
  assert.equal(forwarded.parent, 3);
  assert.equal(forwarded.parentDbm, -80);
  assert.equal(trial.events[forwarded.parentTx].from, 3);
  assert.deepEqual(
    receptionPath(trial, 4).map((l) => l.from),
    [0, 1, 2],
  );
  assert.deepEqual(receptionPath(trial, 5), trial.route);
  assert.deepEqual(
    trial.route.map((l) => l.from),
    [0, 3, 4],
  );
  assert.equal(trial.route[1].dbm, -80);
  for (const leg of trial.route) {
    assert.equal(trial.events[leg.tx].from, leg.from);
    assert.equal(trial.events[leg.tx].end, leg.t);
  }
});

test('private key rosters are reproducible, disjoint and handle remainders without singleton chats', () => {
  const rosters = trafficGroups(11, 5, 42);
  assert.deepEqual(rosters, trafficGroups(11, 5, 42));
  assert.notDeepEqual(rosters, trafficGroups(11, 5, 43));
  assert.deepEqual(
    rosters.map((r) => r.length),
    [5, 6],
  );
  assert.deepEqual(
    rosters.flat().sort((a, b) => a - b),
    Array.from({ length: 11 }, (_, i) => i),
  );
  assert.equal(trafficGroups(4, 5, 42)[0].length, 4);
  assert.throws(() => trafficGroups(8, 1, 42), RangeError);
  assert.throws(() => fixture(5, null)({ probeGroup: [0] }), RangeError);
});

test('concurrent private chats share the public RF channel, with member-specific scoring and optional logs', () => {
  const run = fixture(11, null, {
    hops: 0,
    burst: 100,
    burstWindow: 60,
    omitProbes: true,
    beacons: 1,
    collectText: true,
  });
  const loaded = (settings) => run(settings, -1, false, false);
  const privateRun = loaded({ chatSize: 5 });
  const publicRun = loaded({ chatSize: 0 });
  const uncollected = loaded({ chatSize: 5, collectText: false });
  assert.equal(
    privateRun.load.transmissions.filter((e) => e.kind === 'text' && e.audience === 'group').length,
    11,
  );
  assert.ok(publicRun.load.transmissions.every((e) => !e.audience));
  assert.deepEqual(
    privateRun.load.transmissions.map(({ audience, ...tx }) => tx),
    publicRun.load.transmissions,
  );
  assert.deepEqual(privateRun.load.transmissions, uncollected.load.transmissions);
  assert.ok(publicRun.load.messages.every((m) => m.targets === 10 && !m.private && m.recipientIds === null));
  assert.ok(uncollected.load.messages.every((m) => !('decoded' in m) && !('recipientIds' in m)));
  const rosters = trafficGroups(11, 5, 42);
  const messages = privateRun.load.messages;
  assert.equal(messages.length, 11);
  for (const m of messages) {
    const group = rosters.find((ids) => ids.includes(m.from));
    assert.ok(m.private && m.burst);
    assert.deepEqual(
      m.recipientIds,
      group.filter((id) => id !== m.from),
    );
    assert.equal(m.targets, group.length - 1);
    assert.equal(m.reached, m.recipientIds.filter((id) => m.decoded[id]).length);
    assert.equal(m.heard, m.decoded.slice(0, 11).filter(Boolean).length - 1);
  }
  assert.ok(messages.some((m) => m.heard > m.reached));
  const total = (key) => messages.reduce((a, m) => a + m[key], 0);
  assert.equal(privateRun.text, (100 * total('reached')) / total('targets'));
});

test('a readable direct retry upgrades a waiting longer route without rewriting first reception', () => {
  const nodes = Array.from({ length: 3 }, (_, i) => ({ x: 600 + i, y: 990, radioId: i }));
  const scan = (links) => {
    const loss = new Float32Array(9).fill(Infinity);
    for (const [i, j] of links) loss[i * 3 + j] = 95;
    return { nodes, loss };
  };
  // At 30 s the destination can hear the sender directly, before its
  // own forwarding timer for the earlier two-link path has expired.
  const scans = [scan([[0, 1], [1, 2]]), scan([[0, 2], [1, 2], [2, 0]])];
  const c = {
    ...interactiveDefaults, seed: 1, users: 3, beacons: 0, hops: 2, probeAt: 26,
    traffic: 0, probeGroup: [1, 2],
  };
  const t = simulate(c, scans, 0, -1, false, false, true).trials[0];
  assert.equal(t.forward[2].receivedTx, 1);
  assert.equal(t.events[2].retry, true);
  const relay = t.events.at(-1);
  assert.equal(relay.from, 2);
  assert.equal(relay.wave, 1);
  assert.equal(relay.parentTx, 2);
  assert.equal(t.removals.length, 1);
  assert.equal(t.removals[0].reason, 'replaced');
  assert.equal(t.removals[0].wave, 2);
  assert.equal(t.queueStats.waiting, 0);
  assert.equal(t.queueStats.offered, t.events.length + 1);
});
