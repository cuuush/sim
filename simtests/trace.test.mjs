import test from 'node:test';
import assert from 'node:assert/strict';
import { explainReason, simulate } from '../web/network.mjs';
import { defaults } from '../web/scene.mjs';
import { ackFrame } from '../web/frames.mjs';
import { modem } from '../web/rf.mjs';

// Give each synthetic link a known loss. Seed 12 keeps small fixtures quiet.
function run(edges, config = {}, dm = false, snapshots = 1) {
  const c = { ...defaults, seed: 12, users: 4, beacons: 0, hops: 1, traffic: 0, x1Share: 0, ...config };
  const n = c.users + c.beacons;
  const nodes = Array.from({ length: n }, (_, i) => ({ x: 500 + i, y: 990, beacon: i >= c.users }));
  const scans = Array.from({ length: snapshots }, (_, s) => {
    const loss = new Float32Array(n * n).fill(edges ? 190 : 100);
    for (let i = 0; i < n; i++) loss[i * n + i] = Infinity;
    for (const [i, j, d] of edges || []) loss[i * n + j] = loss[j * n + i] = d + s;
    return { nodes, loss };
  });
  return simulate(c, scans, 0, 1, dm, true);
}

test('DM and ACK events share a request clock and record each first decode exactly once', () => {
  const result = run(
    [
      [0, 2, 100],
      [1, 2, 110],
    ],
    { users: 2, beacons: 1 },
    true,
    5,
  );
  const m = modem(defaults);
  assert.equal(result.confirmed, 8);
  for (const trial of result.trials) {
    const { events, forward, backward } = trial;
    assert.equal(trial.truncated, false);
    assert.equal(events.length, trial.trace.length);
    assert.equal(trial.end, events.at(-1).end);
    assert.deepEqual(
      events.map((e) => e.received),
      [[2], [1], [2], [0]],
    );
    assert.equal(forward[0].reason, 'source');
    assert.equal(forward[0].at, null);
    assert.equal(forward[1].reason, 'destination');
    assert.equal(backward[1].reason, 'source');
    assert.equal(backward[0].reason, 'destination');
    for (const [k, e] of events.entries()) {
      const { end, received, snapshot, ...tx } = e;
      assert.deepEqual(tx, trial.trace[k]);
      if (k) assert.ok(e.t >= events[k - 1].end);
      assert.equal(snapshot, Math.min(4, Math.round((trial.at + e.t) / 60)));
      assert.ok(Math.abs(end - e.t - m.air(e.reply ? ackFrame() : defaults.packetSize + 12)) < 1e-9);
      const records = e.reply ? backward : forward;
      assert.equal(records[e.from].tx, k);
      assert.equal(records[e.from].parent, e.parent);
      const dest = records[received[0]];
      assert.equal(dest.at, end);
      assert.equal(dest.snapshot, snapshot);
      assert.equal(dest.dbm, [-80, -85.5, -90, -75.5][k] - snapshot);
      assert.equal(dest.parent, e.from);
    }
  }
});

test('asymmetric powers separate a successful delivery from a weak ACK', () => {
  const r = run(
    [
      [0, 2, 100],
      [1, 2, 150],
    ],
    { users: 2, beacons: 1 },
    true,
  );
  for (const { forward, backward, reply } of r.trials) {
    assert.equal(forward[1].dbm, -125.5);
    assert.deepEqual(reply, []);
    assert.equal(backward[2].reason, 'weak');
    assert.equal(backward[2].best, -130);
    assert.equal(backward[2].via, 1);
    assert.equal(backward[2].at, null);
    assert.equal(backward[2].snapshot, 0);
    assert.equal(backward[0].tx, -1);
  }
});

test('a DM and a tracked broadcast measure the pair at the first on-air waypoint, not request time', () => {
  const c = {
    ...defaults,
    users: 2,
    beacons: 0,
    seed: 12,
    traffic: 0,
    gpsSeconds: 0,
    move: true,
    probeAt: 29.999,
  };
  const loss = Float32Array.of(Infinity, 100, 100, Infinity);
  const scans = [
    {
      nodes: [
        { x: 500, y: 990 },
        { x: 501, y: 990 },
      ],
      loss,
    },
    {
      nodes: [
        { x: 501, y: 990 },
        { x: 504, y: 994 },
      ],
      loss,
    },
  ];
  for (const dm of [false, true]) {
    const trial = simulate(c, scans, 0, 1, dm, true).trials[0];
    assert.ok(trial.at < 30 && trial.at + trial.events[0].t > 30);
    assert.equal(trial.snapshot, 1);
    assert.equal(trial.distanceAtSend, 7.5);
    assert.equal(trial.observationEnd, undefined);
  }
});

// Two candidate relays hear the source near sensitivity. They cannot hear one
// another unless the final link is added. Both overlap at radio 1.
const diamond = [
  [0, 2, 145],
  [0, 3, 145],
  [1, 2, 100],
  [1, 3, 100],
];

test('equal-power overlaps identify the competitor, and a 6 dB lead permits capture', () => {
  const miss = run(diamond).trials[0];
  const s = miss.forward[1];
  assert.equal(s.reason, 'collision');
  assert.equal(s.best, -80);
  assert.equal(s.interference, -80);
  assert.deepEqual(s.misses, { weak: 1, collision: 1, locked: 1, halfDuplex: 0 });
  assert.equal(s.conflict.sameMessage, true);
  assert.equal(s.conflict.kind, 'text');
  assert.equal(s.conflict.wave, 1);
  assert.equal(s.conflict.start, miss.events[2].t);
  assert.equal(s.conflict.end, miss.events[2].end);
  assert.deepEqual([s.via, s.blocker].sort(), [2, 3]);
  assert.equal(s.at, null);
  assert.ok(miss.events[1].end > miss.events[2].t);
  assert.ok(miss.events.every((e) => !e.received.includes(1)));
  const late = run([...diamond, [1, 3, 94]]).trials[0];
  assert.ok(late.events[2].t - late.events[1].t > 5 * modem(defaults).symbol);
  assert.equal(late.forward[1].reason, 'locked');
  assert.equal(late.forward[1].blocker, 2);
  assert.equal(late.forward[1].best, -74);
  assert.equal(late.forward[1].bestTx, 2);
  assert.deepEqual(late.forward[1].misses, s.misses);
  const lock = late.forward[1].conflict;
  assert.equal(lock.sameMessage, true);
  assert.ok(Math.abs(lock.lockedAt - lock.start - 5 * modem(defaults).symbol) < 1e-9);
  assert.ok(lock.lockedAt < late.events[2].t && late.events[2].t < lock.end);
  assert.equal(late.forward[1].at, null);
  const hit = run([...diamond, [1, 2, 94]]).trials[0];
  assert.equal(hit.forward[1].parent, 2);
  assert.equal(hit.forward[1].dbm, -74);
  assert.equal(hit.forward[1].blocker, undefined);
  assert.equal(hit.forward[1].misses, undefined);
  assert.equal(hit.forward[1].conflict, undefined);
  assert.equal(hit.forward[1].reason, 'hopLimit');
});

test('a busy CLIENT hearing a stronger duplicate cancels forwarding and preserves the original receive evidence', () => {
  // The fifth through twelfth radios hear only relay 2. Together with
  // 0, 1 and 3 they put it above EF27's ten-direct-neighbour threshold.
  const neighbours = Array.from({ length: 8 }, (_, k) => [k + 4, 2, 100]);
  const trial = run([...diamond, [2, 3, 90], ...neighbours], { users: 12, gpsSeconds: 0 }).trials[0];
  const suppressed = trial.forward.find((s) => s.reason === 'suppressed');
  assert.equal(suppressed, trial.forward[2]);
  assert.equal(suppressed.parent, 0);
  assert.equal(suppressed.dbm, -125);
  assert.equal(suppressed.best, -70);
  assert.equal(suppressed.via, trial.events[1].from);
  assert.equal(suppressed.cancelledByTx, 1);
  assert.equal(suppressed.tx, -1);
  assert.equal(trial.events.length, 2);
  assert.deepEqual(trial.events[1].received, [1]);
  assert.equal(trial.backward, null);
  const stopped = run(diamond, { relay: 0 }, true).trials[0];
  assert.equal(stopped.forward[2].reason, 'relayOff');
  assert.equal(stopped.forward[1].reason, 'weak');
  assert.equal(stopped.backward, null);
  assert.match(explainReason(stopped.forward[1]), /sensitivity/);
  assert.match(explainReason('suppressed'), /cancelling/);
});

const heavy = { timedStudy: true, traffic: 30, burst: 100, preset: 'LongFast', packetSize: 180 };

test('simultaneous local TX takes precedence over external interference', () => {
  const { trials } = run(null, { ...heavy, users: 5, seed: 12 }, true);
  const states = trials.flatMap((t) => [t.forward, t.backward].filter(Boolean));
  const blocked = states.find((side) => side.some((s) => s.reason === 'halfDuplex'));
  assert.ok(blocked);
  const id = blocked.findIndex((s) => s.reason === 'halfDuplex');
  assert.equal(blocked[id].blocker, id);
  assert.equal(blocked[id].interference, null);
  assert.ok(blocked[id].misses.halfDuplex > 0);
  assert.ok(blocked[id].conflict.end > blocked[id].conflict.start);
  assert.equal(blocked[id].at, null);
});

test('a frame still in flight at the drain cutoff has no completed decode', () => {
  const r = run(null, { ...heavy, users: 2, preset: 'LongSlow', seed: 6 }, true);
  const trial = r.trials.at(-1);
  assert.ok(trial.at + trial.events[0].t < 300);
  assert.ok(trial.at + trial.end > 300);
  assert.equal(trial.truncated, true);
  assert.equal(trial.observationEnd, 300 - trial.at);
  assert.ok(trial.observationEnd < trial.end);
  assert.equal(trial.forward[1].reason, 'cutoff');
  assert.equal(trial.forward[1].at, null);
  assert.equal(trial.backward, null);
});

test('the observation cutoff follows queued and in-flight relay copies back to the correct request', () => {
  const slow = { timedStudy: true, users: 2, seed: 1, gpsSeconds: 0, preset: 'LongSlow', packetSize: 180 };
  const { trials } = run(null, slow);
  assert.equal(trials[0].truncated, false);
  const waiting = trials[5];
  assert.ok(waiting.at + waiting.end < 300);
  assert.equal(waiting.forward[1].reason, 'queued');
  assert.equal(waiting.truncated, true);
  assert.equal(waiting.observationEnd, 300 - waiting.at);
  assert.ok(waiting.observationEnd > waiting.end);
  const sending = run(null, { ...slow, seed: 4 }).trials[6];
  assert.ok(sending.events.at(-1).wave > 0);
  assert.ok(sending.at + sending.end > 300);
  assert.equal(sending.truncated, true);
});

test('a successful DM can still have an ACK relay queued or in flight when observation ends', () => {
  const { trials } = run(
    null,
    {
      users: 3,
      timedStudy: true,
      seed: 1,
      gpsSeconds: 0,
      preset: 'LongSlow',
      packetSize: 180,
      routing: 'auto',
    },
    true,
  );
  const sending = trials[4],
    waiting = trials[5];
  assert.ok(sending.events.at(-1).reply && sending.at + sending.end > 300);
  assert.equal(waiting.backward[2].reason, 'queued');
  assert.ok(waiting.at + waiting.end < 300);
  for (const trial of [sending, waiting]) {
    assert.ok(trial.backward[0].at != null);
    assert.equal(trial.truncated, true);
  }
});

test('pending retry counts only when another transmission could still occur', () => {
  const offline = { timedStudy: true, users: 2, seed: 1, gpsSeconds: 0, preset: 'LongSlow', packetSize: 180, routing: 'auto' };
  const pending = run([], { ...offline, probeAt: 210 }, true).trials[0];
  assert.equal(pending.originAttempts, 3);
  assert.ok(pending.at + pending.end < 300);
  assert.equal(pending.truncated, true);
  const expired = run([], { ...offline, probeAt: 150 }, true).trials[0];
  assert.equal(expired.originAttempts, 5);
  assert.ok(expired.at + expired.end < 300);
  assert.equal(expired.truncated, false);
});

test('queue loss and automatic traffic gates are distinct under extreme synthetic load', () => {
  // Deliberately exceed the UI range to exercise all three unsent outcomes.
  const r = run(null, { ...heavy, users: 25, hops: 2, traffic: 450, seed: 3, deviceTelemetry: true }, true);
  const outcomes = new Set(r.trials.map((t) => t.forward[0].reason));
  for (const t of r.trials) {
    const q = t.queueStats;
    assert.equal(q.offered, q.waiting + t.events.length + t.removals.length);
    assert.equal(t.removals.length, q.rejected + q.evicted + q.cancelled);
    assert.equal(q.waiting, t.openWaits?.length ?? 0);
  }
  for (const code of ['evicted', 'rejected', 'queued']) assert.ok(outcomes.has(code));
  for (const t of r.trials.filter((p) => !p.events.length)) {
    assert.equal(t.end, 0);
    assert.equal(t.distanceAtSend, undefined);
    assert.equal(t.observationEnd, t.truncated ? 300 - t.at : undefined);
    assert.equal(t.forward[1].reason, 'unsent');
    assert.equal(t.forward[0].tx, -1);
    assert.equal(t.backward, null);
  }
  assert.ok(r.gated > 0);
  assert.equal(
    r.load.gates.reduce((sum, g) => sum + g.held, 0),
    r.gated,
  );
  assert.ok(r.load.gates.every((g) => g.held >= 0 && g.positions >= g.held));
  assert.ok(r.load.gates.some((g) => g.nodeInfo));
  assert.ok(r.load.gates.some((g) => g.telemetry));
});

test('ordinary sends finish late retries and ACKs with no observation cutoff', () => {
  const offline = { users: 2, seed: 1, gpsSeconds: 0, preset: 'LongSlow', packetSize: 180, routing: 'auto' };
  const trial = run([], { ...offline, probeAt: 210 }, true).trials[0];
  assert.equal(trial.originAttempts, 5);
  assert.ok(trial.at + trial.end > 300);
  assert.equal(trial.truncated, false);
  assert.equal(trial.observationEnd, undefined);
  const {trials} = run(null, {...offline,users:3},true);
  assert.ok(trials.some(t=>t.events.some(e=>e.reply && t.at+e.end>300)));
  assert.ok(trials.every(t=>!t.truncated));
});
