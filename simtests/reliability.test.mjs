import test from 'node:test';
import assert from 'node:assert/strict';
import { simulate } from '../web/network.mjs';
import { reliability } from '../web/reliability.mjs';
import { festivalDefaults } from '../web/scene.mjs';

// Directed links deliberately isolate forward, overhear and acknowledgment
// paths. Each trial gets a clear RF channel, with learned hints retained.
function run(links, options = {}, radioIds) {
  const users = radioIds?.length ?? 1 + Math.max(1, ...links.flat());
  const c = { ...festivalDefaults, users, beacons: 0, ...options };
  const nodes = Array.from({ length: users }, (_, radioId) => ({
    x: 500 + radioId,
    y: 990,
    radioId: radioIds?.[radioId] ?? radioId,
  }));
  const loss = new Float32Array(users * users).fill(Infinity);
  for (const [src, dest] of links) loss[src * users + dest] = 141;
  const dm = !c.probeGroup;
  return simulate(c, [{ nodes, loss }], 0, dm ? 1 : -1, dm, true, true);
}
const pair = [
  [0, 1],
  [1, 0],
];
const chain = [
  [0, 2],
  [2, 0],
  [2, 1],
  [1, 2],
];
const origins = (trial) => trial.events.filter((e) => !e.reply && e.wave === 0);

test('only a readable relay echo extends the other pending ACK timers on its sender', () => {
  for (const readable of [true, false]) {
    const bucket = new Set();
    const channel = { pending: [bucket] };
    const answered = { channel, from: 0, pending: true, deadline: 3 };
    const other = { channel, from: 0, pending: true, deadline: 4 };
    bucket.add(answered);
    bucket.add(other);
    const history = [];
    const retry = reliability(null, null, null, (p) => history.push(p));
    retry.overheard(answered, 0.201216, readable);
    assert.equal(answered.pending, false);
    assert.deepEqual(history, [answered]);
    assert.deepEqual([...bucket], [other]);
    assert.equal(other.deadline, readable ? 4.201 : 4);
  }
});

test('direct PKI ACK teaches the recipient and gets one zero-hop receipt', () => {
  const r = run(pair);
  assert.equal(r.delivered, 8);
  assert.equal(r.confirmed, 8);
  assert.equal(r.trials[0].routing.via, -1);
  for (const [i, trial] of r.trials.entries()) {
    assert.equal(trial.routing.learnedVia, 1);
    if (i) assert.equal(trial.routing.via, 1);
    assert.deepEqual(
      trial.events.map((e) => [e.from, e.wave, e.reply, e.receipt]),
      [
        [0, 0, false, false],
        [1, 0, true, false],
        [0, 0, true, true],
      ],
    );
    assert.equal(trial.reply.length, 1);
    assert.equal(trial.routing.ackAttempts, 1);
  }
});

test('a relayed PKI ACK confirms the message but never establishes an intermediate route', () => {
  const r = run(chain);
  assert.equal(r.confirmed, r.probes);
  for (const t of r.trials) {
    assert.deepEqual(
      t.route.map((leg) => leg.from),
      [0, 2],
    );
    assert.deepEqual(
      t.reply.map((leg) => leg.from),
      [1, 2],
    );
    assert.equal(t.routing.learnedVia, -1);
    assert.equal(t.routing.via, -1);
    assert.ok(t.events.every((e) => !e.receipt));
  }
});

test('traceroute also needs a known, unambiguous direct neighbor', () => {
  const cold = run(chain, { routing: 'trace' });
  assert.ok(cold.trials.every((t) => t.routing.via === -1 && /direct packet/.test(t.routing.reason)));
  function warm(beacons) {
    const c = {
      ...festivalDefaults,
      seed: 42,
      traffic: 0,
      beaconInterval: 15,
      users: 2,
      beacons,
      routing: 'trace',
    };
    const n = 2 + beacons,
      nodes = Array.from({ length: n }, (_, i) => ({
        x: 500 + i,
        y: 990,
        nodeNum: i === 3 ? 259 : i + 1,
        beacon: i >= 2,
      }));
    const loss = new Float32Array(n * n).fill(Infinity);
    for (const [a, b] of chain) loss[a * n + b] = 141;
    if (beacons === 2) loss[3 * n] = 141;
    return simulate(c, [{ nodes, loss }], 0, 1, true, true, false);
  }
  const traced = warm(1);
  assert.equal(traced.confirmed, traced.probes);
  for (const t of traced.trials) {
    assert.equal(t.routing.via, 2);
    assert.equal(t.events[0].via, 2);
    const relay = t.events.find((e) => !e.reply && e.from === 2);
    assert.ok(relay.opaque);
    assert.equal(relay.via, -1);
  }
  const ambiguous = warm(2);
  assert.ok(ambiguous.trials.every((t) => t.routing.via === -1 && /Multiple/.test(t.routing.reason)));
});

test('an overheard opaque relay stops retries without claiming delivery or confirmation', () => {
  const r = run([
    [0, 2],
    [2, 0],
  ]);
  assert.equal(r.delivered, 0);
  assert.equal(r.confirmed, 0);
  for (const t of r.trials) {
    assert.equal(t.originAttempts, 1);
    assert.equal(t.routing.ackAttempts, 0);
    assert.equal(t.messageHits, 0);
    assert.ok(t.events[1].opaque);
    assert.equal(t.echo, t.events[1].end);
    assert.equal(t.routing.learnedVia, -1);
  }
});

test('five attempts with no echo or receipt consume airtime but only one queue wait per request', () => {
  const r = run([]);
  assert.equal(r.load.starts, r.probes);
  assert.ok(r.load.wait95 < 0.13);
  assert.ok(r.load.transmissions.length > r.load.starts);
  for (const t of r.trials) {
    assert.equal(t.originAttempts, 5);
    assert.equal(t.echo, null);
    assert.deepEqual(
      origins(t).map((e) => e.retry),
      [false, true, true, true, true],
    );
    // EF27 MediumFast, unencoded pending copy 58 B. Retransmission timer
    // 4500 + 2*201 + 56*16 ms, followed by CAD and 0–7 slots of backoff.
    for (const [index, event] of origins(t).entries()) {
      const backoff = event.t - index * 5.798;
      assert.ok(backoff >= 0.009216 - 1e-9 && backoff <= 0.121216 + 1e-9);
    }
  }
});

test('repeated direct delivery on a one-way link counts once even if no ACK reaches the sender', () => {
  const r = run([[0, 1]]);
  assert.equal(r.delivered, r.probes);
  assert.equal(r.confirmed, 0);
  for (const trial of r.trials) {
    assert.equal(trial.originAttempts, 5);
    assert.equal(trial.messageHits, 1);
    assert.deepEqual(
      origins(trial).map((e) => e.received),
      [[1], [], [], [], []],
    );
    assert.ok(trial.events.every((e) => !e.receipt));
  }
});

test('a direct ACK on an asymmetric path can teach an unusable first hop, then the fifth attempt floods', () => {
  // 0 reaches 1 only via 2. The ACK goes directly from 1 to 0. Neither
  // 0's packet nor its zero-hop receipt can reach 1 directly.
  const r = run([
    [0, 2],
    [2, 1],
    [1, 0],
  ]);
  assert.equal(r.trials[0].routing.learnedVia, 1);
  const t = r.trials[1];
  assert.deepEqual(
    origins(t).map((e) => e.via),
    [1, 1, 1, 1, -1],
  );
  assert.equal(t.routing.fallback, true);
  assert.equal(t.routing.ackAttempts, 5);
  assert.equal(t.messageHits, 1);
  assert.equal(t.messageTargets, 1);
  assert.equal(t.events.filter((e) => e.receipt).length, 5);
  assert.equal(t.events.filter((e) => !e.reply && e.received.includes(1)).length, 1);
  assert.equal(t.events.filter((e) => e.reply && e.received.includes(0)).length, 1);
  assert.deepEqual(
    t.route.map((leg) => leg.from),
    [0, 2],
  );
});

test('group retry is opt-in, capped at three sends, and never asks individual members for receipts', () => {
  const links = [
    [0, 1],
    [0, 2],
    [0, 3],
  ];
  const group = { probeGroup: [1, 2], chatSize: 3, relay: 0 };
  const once = run(links, group);
  assert.ok(once.trials.every((t) => t.originAttempts === 1));
  const r = run(links, { ...group, broadcastAck: true });
  assert.equal(r.load.starts, r.probes);
  assert.deepEqual(r.counts, { probe: r.probes });
  for (const t of r.trials) {
    assert.equal(t.originAttempts, 3);
    assert.equal(t.messageHits, 2);
    assert.equal(t.messageTargets, 2);
    assert.equal(t.heard, 3);
    assert.ok(t.forward[3].opaque);
    assert.deepEqual(
      t.events.map((e) => e.received),
      [[1, 2, 3], [], []],
    );
    assert.ok(t.events.every((e) => !e.reply));
  }
  const echo = run([...links, [1, 0]], { ...group, relay: 100, broadcastAck: true });
  assert.ok(echo.trials.every((t) => t.originAttempts === 1 && t.echo > 0));
});
