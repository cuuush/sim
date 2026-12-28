import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMonitor } from '../web/load.mjs';
import { modem, presets } from '../web/rf.mjs';
import { defaults, generate, clearParking, parked, scenarios } from '../web/scene.mjs';
import { vehicles } from '../web/vehicles.mjs';
import { simulate } from '../web/network.mjs';

test('all ten presets match the explicit-header EF27 formula at every supported text size', () => {
  // Independent integer quarter-symbol calculation. Denominator is 4 times
  // (SF minus LDRO correction), and preamble+sync+payload base is 113 quarters.
  const cases = {
    ShortTurbo: [7, 500, 5],
    ShortFast: [7, 250, 5],
    ShortSlow: [8, 250, 5],
    MediumTurbo: [9, 500, 5],
    MediumFast: [9, 250, 5],
    MediumSlow: [10, 250, 5],
    LongTurbo: [11, 500, 8],
    LongFast: [11, 250, 5],
    LongModerate: [11, 125, 8],
    LongSlow: [12, 125, 8],
  };
  assert.deepEqual(Object.keys(presets).sort(), Object.keys(cases).sort());
  for (const [preset, [sf, bw, cr]] of Object.entries(cases)) {
    const m = modem({ ...defaults, preset });
    const symbolUs = (2 ** sf * 1000) / bw;
    const width = 4 * (sf - (symbolUs >= 16000 ? 2 : 0));
    assert.equal(m.slot * 1000, Math.trunc(7.6 + 0.0045 * symbolUs));
    for (let bytes = 1; bytes <= 252; bytes++) {
      const blocks = Math.max(0, Math.floor((8 * bytes - 4 * sf + 28 + 16 + width - 1) / width));
      const us = ((113 + 4 * cr * blocks) * symbolUs) / 4;
      assert.ok(Math.abs(m.air(bytes) * 1e6 - us) < 1e-6, preset + ' ' + bytes + ' B');
    }
  }
});

test('busy timeline splits at second boundaries and includes the warm-up history', () => {
  const m = loadMonitor(1, 240);
  m.occupancy(0, -1.6, 1.5);
  m.occupancy(0, 239.75, 240.2);
  const { series } = m.finish();
  const seconds = (i) => series[i].busy * 0.6;
  assert.ok(Math.abs(seconds(0) - 2.6) < 1e-10);
  assert.ok(Math.abs(seconds(1) - 3.1) < 1e-10);
  assert.ok(Math.abs(seconds(59) - 1.5) < 1e-10);
  assert.ok(Math.abs(seconds(61)) < 1e-10);
  assert.ok(Math.abs(seconds(239) - 0.25) < 1e-10);
});

function run(overrides = {}, observe = true) {
  const c = { ...defaults, seed: 12, users: 2, beacons: 0, hops: 0, traffic: 0, ...overrides };
  const { nodes } = generate(c);
  const loss = new Float32Array(c.users * c.users).fill(100);
  for (let i = 0; i < c.users; i++) loss[i * c.users + i] = Infinity;
  return simulate(c, [{ nodes, loss }], 0, -1, false, observe);
}

test('one request can target any instant in the observed window without changing the eight-send default', () => {
  const schedule = (options) => run(options).trials.map((t) => t.at);
  const repeated = [10, 40, 70, 100, 130, 160, 190, 220];
  assert.deepEqual(schedule({}), repeated);
  for (const probeAt of [0, 0.01, 130, 239.999]) assert.deepEqual(schedule({ probeAt }), [probeAt]);
  for (const probeAt of [NaN, -1, 240, Infinity, null]) assert.deepEqual(schedule({ probeAt }), repeated);
  assert.deepEqual(schedule({ probeAt: 90, omitProbes: true }), []);
});

test('an early departure burst is already audible to the 10 s request, while the default stays at 2:00', () => {
  const options = { probeAt: 10, burst: 100, burstWindow: 0, gpsSeconds: 0 };
  const ordinary = run(options);
  const early = run({ ...options, burstStart: 0 });
  assert.equal(ordinary.load.series[120].burst, 2);
  assert.equal(ordinary.trials[0].senderBusy, 0);
  assert.equal(ordinary.trials[0].distanceAtSend, undefined);
  assert.equal(early.load.series[0].burst, 2);
  assert.equal(early.load.series[120].burst, 0);
  assert.ok(early.trials[0].senderBusy > 0);
  assert.equal(early.trials[0].at, 10);
  assert.deepEqual(run({ ...options, burstStart: 120 }), ordinary);
});

test('request load matches the trailing local minute, including own airtime, independent of chart sampling', () => {
  const c = { seed: 12, gpsSeconds: 0 };
  const { trials, load } = run(c);
  assert.deepEqual(trials, run(c, false).trials);
  for (const trial of trials) {
    // Both radios hear everything here. The graph samples time t at index t-1.
    assert.ok(Math.abs(trial.senderBusy - load.series[trial.at - 1].busy) < 1e-10);
    assert.equal(trial.busyDeferrals, 0);
  }
  assert.ok(trials[1].senderBusy > 0);
});

test('a beacon measures overlapping frames once up to its request and counts only its own busy deferrals', () => {
  const c = {
    ...defaults,
    seed: 11,
    users: 3,
    beacons: 1,
    traffic: 0,
    gpsSeconds: 0,
    hops: 0,
    burst: 100,
    burstWindow: 0,
    probeAt: 120.1,
  };
  const nodes = Array.from({ length: 4 }, (_, i) => ({ x: 500 + i, y: 990, beacon: i === 3 }));
  const loss = new Float32Array(16).fill(100);
  for (let i = 0; i < 4; i++) loss[i * 4 + i] = Infinity;
  const scans = [{ nodes, loss }];
  const {
    trials: [trial],
    load,
    deferrals,
  } = simulate(c, scans, 3, -1, false, true);
  const [a, b] = load.transmissions;
  assert.equal(a.t, b.t);
  assert.ok(a.t < c.probeAt && a.end > c.probeAt);
  assert.ok(Math.abs(trial.senderBusy - ((c.probeAt - a.t) * 100) / 60) < 1e-10);
  assert.equal(trial.senderMeter, 0, 'The radio has not yet completed a reception to credit');
  assert.equal(deferrals, 3);
  assert.equal(trial.busyDeferrals, 2);
  assert.ok(trial.at + trial.events[0].t >= load.transmissions[2].end);
  const quiet = simulate(c, scans, 3, -1, false, true, true).trials[0];
  assert.equal(quiet.senderBusy, null);
  assert.equal(quiet.senderMeter, null);
  assert.equal(quiet.busyDeferrals, 0);
});

test('chart sampling never changes the packet schedule or battery, including at high offered load', () => {
  const config = { users: 50, traffic: 20, burst: 100, packetSize: 180, hops: 2, preset: 'LongFast' };
  const r = run(config),
    { load, ...plain } = r;
  assert.deepEqual({ ...plain, load: undefined }, run(config, false));
  assert.equal(load.series.length, 240);
  const sum = (k) => load.series.reduce((s, r) => s + r[k], 0);
  assert.equal(sum('tx'), r.attempts);
  assert.equal(sum('deferred'), r.deferrals);
  assert.equal(sum('position'), r.sentPos);
  assert.equal(
    sum('demand'),
    Object.values(r.counts).reduce((a, b) => a + b, 0),
  );
  assert.ok(load.series.slice(120, 125).reduce((s, r) => s + r.demand, 0) >= config.users);
  assert.ok(load.series.every((s) => s.busy >= 0 && s.p95 <= 100 && s.p95 >= s.busy));
  assert.ok(load.wait95 >= load.wait50);
  assert.ok(load.radioSeconds > 0 && load.requestedAir > 0);
});

test('an idle X1 or T1000-E budgets the same warm CAD separately from physical airtime', () => {
  const a = run({ x1Share: 100 }),
    b = run({ x1Share: 0 });
  const m = modem(defaults);
  assert.equal(a.attempts, 8);
  for (const [i, p] of a.trials.entries()) {
    assert.ok(p.trace[0].t >= 4.5 * m.symbol - 1e-10);
    assert.ok(Math.abs(b.trials[i].trace[0].t - p.trace[0].t) < 1e-10);
  }
  assert.ok(Math.abs(a.load.radioSeconds - 8 * m.air(60)) < 1e-8);
  assert.ok(Math.abs(b.load.radioSeconds - a.load.radioSeconds) < 1e-8);
});

test('a parking increase moves conflicting campers and poles off roofs', () => {
  const c = { ...defaults, ...scenarios.day, scene: 'day', beacons: 20 };
  const base = generate(c),
    full = { cars: vehicles(100, 2025, false).heights };
  assert.ok(base.nodes.some((p) => parked(full, p)));
  clearParking(base, full);
  assert.ok(!base.nodes.some((p) => parked(full, p)));
});

test('saturation accounts for queued requests beyond the observation window and drain', () => {
  const r = run({ users: 100, traffic: 30, burst: 100, packetSize: 180, hops: 1, preset: 'LongFast' });
  const offered = Object.values(r.counts).reduce((sum, n) => sum + n, 0);
  assert.equal(r.load.starts + r.unsent + r.sourceDrops, offered);
  assert.ok(r.queueDrops >= r.sourceDrops);
  assert.ok(r.unsent > 0);
  assert.ok(r.load.wait95 > 10);
});

test('extended walking continues traffic and queue measurements after the original four minutes', () => {
  const config = { omitProbes: true, collectText: true, move: true, traffic: 300, users: 5 };
  const short = run(config).load;
  const long = run({ ...config, loadMinutes: 10 }).load;
  assert.equal(long.series.length, 600);
  assert.equal(long.health.network.length, 601);
  assert.deepEqual(long.series.slice(0, 240), short.series);
  assert.deepEqual(long.health.network.slice(0, 241), short.health.network);
  assert.ok(long.messages.some((m) => m.born > 540));
  assert.ok(long.health.network[600].textsOffered > long.health.network[240].textsOffered);
  assert.equal(run({ loadMinutes: 10 }).load.series.length, 240);
});

test('unreadable relay totals exclude warm-up, drain, originals and readable copies', () => {
  const monitor = loadMonitor(1, 2);
  for (const [t, wave, opaque] of [[-1,1,true], [0,0,false], [0.1,1,true], [1,1,false], [2,1,true]])
    monitor.start(t, t + 0.1, wave, t, 0, 'text', 0, opaque);
  const result = monitor.finish();
  assert.equal(result.opaqueRelays, 1);
  assert.deepEqual(result.series.map(s => s.relays), [1, 1]);
});
