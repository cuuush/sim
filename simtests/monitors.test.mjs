import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMonitor } from '../web/load.mjs';
import { listenerPoints, listeners } from '../web/monitors.mjs';
import { simulate } from '../web/network.mjs';
import { modem } from '../web/rf.mjs';
import { defaults, stages, W } from '../web/scene.mjs';

const terrain = {
  ground: new Float32Array(W * W),
  trees: new Uint8Array(W * W),
  density: new Float32Array(W * W),
};
const close = (value, expected) => assert.ok(Math.abs(value - expected) < 1e-5, `${value} ≠ ${expected}`);

test('listener windows include warm-up and count the exact union of audible frames', () => {
  const m = loadMonitor(1, 240, {
    points: listenerPoints.slice(0, 2),
    heard: (_, from) => [true, from === 1],
  });
  m.start(-1.5, 0.5, 0, -2, 0, 'text', 0);
  m.start(0, 2.25, 1, -2, 1, 'text', 0);
  m.start(0.3, 0.8, 0, 0, 2, 'position', 0);
  m.start(239.75, 240.5, 0, 239, 0, 'dm', 0);
  const { monitors, transmissions, series } = m.finish();
  const seconds = (t, i = 0) => monitors[i].busy[t] * 0.6;
  close(seconds(0), 2.5);
  close(seconds(0, 1), 1);
  close(seconds(2), 3.75);
  close(seconds(59), 2.25);
  close(seconds(61), 0.25);
  close(seconds(62), 0);
  close(seconds(239), 0.25);
  assert.equal(transmissions.length, 3);
  assert.equal(series[0].relays, 1);
  assert.equal(series[0].posTx, 1);
  assert.equal(series[239].textTx, 1);
  assert.ok(series.every((row) => !row.busy));
});

test('a passive listener follows the transmitter waypoint and leaves packet outcomes intact', () => {
  const c = { ...defaults, users: 2, beacons: 0, shadow: 0, extraNoise: 50, hops: 0 };
  const scans = stages.slice(0, 2).map((stage) => ({
    terrain,
    nodes: [stage, stages[2]],
    loss: new Float32Array(4).fill(100),
  }));
  const { load, ...result } = simulate(c, scans, 0, 1, false, true, true);
  assert.deepEqual({ ...result, load: undefined }, simulate(c, scans, 0, 1, false, false, true));
  const { monitors } = load;
  assert.equal(monitors.length, 5);
  for (const [i, { busy, airSum, relayAir, ...point }] of monitors.entries()) {
    assert.deepEqual(point, listenerPoints[i]);
    for (const series of [busy, airSum, relayAir]) {
      assert.ok(series instanceof Float32Array);
      assert.equal(series.length, 240);
    }
  }
  const cost = (100 * modem(c).air(c.packetSize)) / 60;
  close(monitors[0].busy[10], cost);
  close(monitors[1].busy[10], 0);
  close(monitors[0].busy[70], 0);
  close(monitors[1].busy[70], 2 * cost);
  assert.ok(monitors.slice(2).every((p) => p.busy.every((x) => x === 0)));
  assert.equal(result.isolatedOverlap, false);
  assert.deepEqual(result.counts, { probe: 8 });
  assert.equal(
    load.series.reduce((sum, row) => sum + row.textTx, 0),
    8,
  );
});

test('listener shadow is seeded per link and unaffected by traffic order or snapshot number', () => {
  const nodes = Array.from({ length: 20 }, () => stages[0]);
  const scans = [
    { terrain, nodes },
    { terrain, nodes },
  ];
  const sample = (seed) => listeners({ ...defaults, seed }, scans, -102);
  const a = sample(18),
    b = sample(18),
    c = sample(19);
  const rows = nodes.map((_, id) => a.heard(0, id));
  assert.deepEqual(
    rows,
    nodes.map((_, id) => a.heard(1, id)),
  );
  assert.deepEqual(rows, nodes.map((_, id) => b.heard(0, nodes.length - 1 - id)).reverse());
  assert.notDeepEqual(
    rows,
    nodes.map((_, id) => c.heard(0, id)),
  );
});

test('25% simultaneous demand queues 125 independent requests with no hidden test traffic', () => {
  const c = {
    ...defaults,
    users: 500,
    beacons: 0,
    traffic: 0,
    burst: 25,
    burstWindow: 0,
    omitProbes: true,
  };
  const nodes = Array(c.users).fill(stages[0]);
  const scans = [{ nodes, loss: new Float32Array(c.users ** 2).fill(100) }];
  const r = simulate(c, scans, 0, -1, true, true);
  const { series, transmissions, burst, monitors } = r.load;
  assert.equal(burst, 125);
  assert.equal(series[120].burst, burst);
  assert.equal(r.counts.text, burst);
  assert.equal(r.load.messages.length, burst);
  assert.ok(r.load.messages.every((p) => p.burst && p.born === 120 && p.kind === 'text'));
  assert.equal(new Set(r.load.messages.map((p) => p.from)).size, burst);
  const hits = r.load.messages.reduce((total, p) => total + p.reached, 0);
  close(r.text, (100 * hits) / (burst * (c.users - 1)));
  assert.equal(monitors.length, 0);
  assert.equal(transmissions.length, r.attempts);
  assert.ok(transmissions.every((p, i) => p.t < p.end && (!i || p.t >= transmissions[i - 1].t)));
  const sent = transmissions.filter((p) => !p.wave && p.kind === 'text');
  const bySender = new Map(r.load.messages.map((p) => [p.from, p.start]));
  for (const tx of sent) assert.equal(bySender.get(tx.from), tx.t);
  assert.ok(sent.length > 1 && sent.every((p) => p.t > 120));
  assert.equal(new Set(sent.map((p) => p.from)).size, sent.length);
  assert.ok(sent.at(-1).t > sent[0].t);
  assert.equal(
    series.reduce((sum, row) => sum + row.textTx, 0),
    sent.length,
  );
  assert.equal(
    series.reduce((sum, row) => sum + row.relays, 0),
    r.relays,
  );
  assert.equal(
    series.reduce((sum, row) => sum + row.posTx, 0),
    transmissions.filter((p) => !p.wave && ['position', 'privateFix'].includes(p.kind)).length,
  );
  assert.deepEqual(r.trials, []);
  assert.equal(r.probes, 0);
  assert.equal(r.example, -1);
  assert.equal(r.mesh, null);
  assert.ok(r.reach.every((x) => x === 0) && r.parent.every((x) => x === -1));
  assert.ok(r.life > 0 && r.busy > 0);
  const normal = simulate({ ...c, burstWindow: undefined }, scans, 0, -1, false, true);
  assert.equal(normal.load.burst, burst);
  assert.ok(normal.load.series.slice(120, 125).every((row) => row.burst > 0));
});

test('independent long probes fully drain through a seven-link chain in both directions', () => {
  const c = {
    ...defaults,
    users: 7,
    beacons: 1,
    seed: 44,
    hops: 7,
    preset: 'LongSlow',
    packetSize: 180,
    traffic: 30,
    beaconInterval: 5,
    burst: 100,
    burstWindow: 0,
  };
  const nodes = Array.from({ length: 8 }, (_, id) => ({ beacon: id === 7 }));
  const loss = Float32Array.from({ length: 64 }, (_, i) =>
    Math.abs((i % 8) - Math.floor(i / 8)) === 1 ? 100 : Infinity,
  );
  const r = simulate(c, [{ nodes, loss }], 0, 7, true, true, true);
  assert.equal(r.isolatedOverlap, true);
  assert.equal(r.delivered, 8);
  assert.equal(r.confirmed, 8);
  assert.equal(r.load.burst, 0);
  assert.equal(r.sentPos, 0);
  assert.ok(r.load.transmissions.every((p) => ['probe', 'reply'].includes(p.kind)));
  for (const [i, trial] of r.trials.entries()) {
    assert.equal(trial.at, 10 + 30 * i);
    assert.equal(trial.route.length, 7);
    assert.equal(trial.reply.length, 7);
    assert.ok(trial.end > 80);
    assert.ok(trial.events[0].t < 2);
  }
});

test('completed readings at zero use only warm-up airtime, including a frame already in flight', () => {
  const trace = loadMonitor(1, 2, { points: [{ name: 'Venue' }], heard: () => [true] });
  trace.occupancy(0, -1, 0.5);
  trace.start(-1, 0.5, 0, -1, 0, 'text', 0);
  trace.start(0.7, 0.9, 0, 0.7, 0, 'text', 0);
  const result = trace.finish();
  assert.equal(result.entering.length, 1);
  assert.equal(result.entering[0].end, 0.5);
  assert.equal(result.series[0].tx, 1);
  assert.ok(Math.abs(result.initial.busy - 100 / 60) < 1e-7);
  assert.equal(result.initial.monitors[0], result.initial.busy);
  assert.ok(Math.abs(result.monitors[0].busy[0] - 170 / 60) < 1e-6);
});
