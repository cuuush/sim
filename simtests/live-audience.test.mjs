import test from 'node:test';
import assert from 'node:assert/strict';
import { siteData } from '../scripts/radio_audit.mjs';
import { auditLoad, openNetwork, simulate } from '../web/network.mjs';
import { liveProbeReading } from '../web/live.mjs';
import { replayPlan } from '../web/replay.mjs';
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

for (const loss of [99, Infinity]) {
  test('single loaded Trace and Live release the DM at the same time with ' + loss + ' dB loss', () => {
    const c = { ...config, probeAt: 5 };
    const scans = links(2, loss);
    const live = openNetwork(c, scans, 0, 1, true);
    const prior = live.advance(5).at(-1);
    const samples = live.advance(60, true);
    const frames = samples.flatMap(s => s.transmissions);
    const response = frames.find(e => e.kind === 'traceReply');
    const sends = frames.filter(e => e.kind === 'probe');
    const { trials: [trial] } = simulate(c, scans, 0, 1, true, true);
    const outgoing = trial.events.filter(e => !e.reply);
    assert.equal(trial.at, c.probeAt);
    assert.equal(trial.senderMeter, prior.row.observer.meter);
    assert.ok(trial.routing.traceWait > 0);
    if (Number.isFinite(loss)) {
      assert.equal(trial.routing.traceWait, response.end - c.probeAt);
      assert.equal(trial.forward[1].at, sends[0].end - c.probeAt);
      assert.ok(trial.backward[0].at > trial.forward[1].at);
    } else {
      assert.equal(response, undefined);
      const last = frames.filter(e => e.kind === 'trace').at(-1);
      assert.equal(trial.routing.traceWait, Math.ceil(last.end) - c.probeAt);
      assert.equal(outgoing.length, 5);
    }
    assert.equal(outgoing[0].queuedAt, trial.routing.traceWait);
    assert.deepEqual(outgoing.map(e => e.t), sends.map(e => e.t - c.probeAt));
    const plan = replayPlan({ trial, users: 2, audience: [1], source: 0 });
    assert.equal(plan.at(trial.routing.traceWait / 2).queued, 0);
    assert.equal(plan.at(trial.routing.traceWait).queued, 1);
    assert.equal(plan.at(outgoing[0].t).queued, 0);
    assert.equal(plan.at(outgoing[0].t).received, 0);
  });
}

test('archived series, fixed-window studies and isolated probes retain prior traceroute evidence', () => {
  const scans = links(2, 99);
  const series = simulate(config, scans, 0, 1, true, true);
  assert.equal(series.trials.length, 8);
  const fixed = simulate({ ...config, probeAt: 5, timedStudy: true }, scans, 0, 1, true, true);
  const isolated = simulate({ ...config, probeAt: 5 }, scans, 0, 1, true, false, true);
  for (const run of [series, fixed, isolated]) {
    const trial = run.trials[0];
    assert.equal(trial.routing.traceWait, undefined);
    assert.match(trial.routing.trace, /confirmed/);
    assert.equal(trial.events[0].queuedAt, 0);
  }
});

test('overlapping sends keep earlier retries alive and retire each result exactly once', () => {
  const live = openNetwork({ ...config, routing: 'auto' }, links(2, Infinity), 0, 1, true);
  const first = live.advance(1, true)[0];
  const second = live.advance(1, true)[0];
  const rest = live.advance(60);
  const last = rest.at(-1).test;
  assert.equal(first.test.done, false);
  assert.equal(second.test.number, 2);
  assert.equal(second.test.earlier.active, 1);
  assert.match(liveProbeReading(second.test).earlier, /1 active/);
  assert.equal(last.earlier.active, 0);
  assert.equal(last.earlier.missed, 1);
  assert.equal(last.starts, 5);
  const sent = [first, second, ...rest].flatMap((s) => s.transmissions).filter((e) => e.kind === 'probe');
  assert.equal(sent.length, 10);
  const next = live.advance(1, true)[0].test;
  assert.equal(next.number, 3);
  assert.equal(next.earlier.missed, 2);
});

test('an earlier private group broadcast can still be relaying after every member received it', () => {
  const c = { ...config, users: 10, routing: 'auto', probeGroup: [1, 2] };
  const live = openNetwork(c, links(10, 105));
  const first = live.advance(1, true)[0].test;
  const samples = live.advance(60, true);
  const second = samples[0].test, last = samples.at(-1).test;
  assert.equal(first.received, first.targets);
  assert.ok(first.queueStats.waiting > 0 && !first.done);
  assert.equal(second.earlier.active, 1);
  assert.equal(last.earlier.all, 1);
  assert.equal(last.earlier.active, 0);
  assert.ok(last.done && last.received === 2 && last.relays > 0);
  assert.equal(last.queueStats.waiting, 0);
  assert.match(liveProbeReading(last).earlier, /1 reached all/);
  assert.match(liveProbeReading(last).latest, /#2 · 2\/2 received/);
});

test('an evicted live copy stays pending until its retry succeeds or the last attempt is lost', () => {
  // Deliberate overload, well above the UI range. ACKs can displace an
  // original text from the full 16-entry queue before it first transmits.
  for (const [seed, traffic, delivered] of [[4, 5000, true], [1, 2500, false]]) {
    const c = { ...config, routing: 'auto', preset: 'LongFast', packetSize: 180, seed, traffic };
    const live = openNetwork(c, links(2, 99));
    const samples = [...live.advance(60, true), ...live.advance(60), ...live.advance(60)];
    const pending = samples.find((s) => s.test.retrying).test;
    const last = samples.at(-1).test;
    assert.equal(pending.queueStats.evicted, 1);
    assert.match(liveProbeReading(pending).latest, /Retry pending/);
    assert.match(liveProbeReading(pending).copies, /1 evicted/);
    assert.ok(samples.every((s) => !s.test.dropped || s.test.done));
    assert.ok(samples.every(({ health: { network: h } }) =>
      h.textsOffered === h.textsPending + h.textsDropped + h.textsStarted));
    assert.ok(last.done);
    assert.equal(last.dropped, !delivered);
    assert.equal(last.received, Number(delivered));
    assert.equal(liveProbeReading(last).latest.includes('Dropped before send'), !delivered);
  }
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
