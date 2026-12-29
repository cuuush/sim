// Run with node --test simtests/forest.test.mjs. No browser or package install needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import {
  LOW,
  HIGH,
  W,
  camps,
  defaults,
  scenarios,
  distance,
  distribution,
  generate,
  movement,
} from '../web/scene.mjs';
import {
  densityOf,
  field,
  freeSpace,
  index,
  knife,
  matrix,
  modem,
  pathLoss,
  readSite,
  reflection,
} from '../web/rf.mjs';
import { simulate } from '../web/network.mjs';

function near(value, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(value - expected) <= tolerance, `${value} outside ${expected} ± ${tolerance}`);
}

const night = generate(defaults);

test('the 500 handheld carriers are distinct members of the 50,000-person crowd', () => {
  assert.deepEqual(distribution(defaults), [194, 135, 121, 0, 0, 0, 0, 30, 20]);
  assert.deepEqual(distribution(defaults, false), [19350, 13500, 12150, 0, 0, 0, 0, 3000, 2000]);
  const day = { ...defaults, ...scenarios.day, scene: 'day' };
  assert.deepEqual(distribution(day), [69, 50, 44, 19, 13, 9, 6, 165, 125]);
  assert.equal(night.people.length, 100000);
  assert.equal(night.nodes.length, 505);
  const handhelds = night.nodes.filter((p) => !p.beacon);
  assert.equal(new Set(handhelds.map((p) => p.person)).size, 500);
  for (const p of handhelds) {
    near(p.x, night.people[p.person * 2], 0.0001);
    near(p.y, night.people[p.person * 2 + 1], 0.0001);
  }
});

test('one outlier can stay in camp while the audience is split across the main stages', () => {
  const c = { ...defaults, ...scenarios.solo, scene: 'solo', focus: 2 };
  const base = generate(c);
  assert.equal(base.nodes.filter((p) => p.group === 2).length, 499);
  const camper = base.nodes[c.users - 1];
  assert.ok(camper.camper && !camper.beacon);
  assert.equal(camper.name, 'Camp AC');
  assert.deepEqual(distribution(c, false), distribution(defaults, false));
  assert.deepEqual(movement(base, c, 240).nodes[c.users - 1], camper);
});

test('placement and beacon seeds can be varied without resampling the physical crowd', () => {
  const randomized = generate({ ...defaults, seed: 101 });
  assert.deepEqual(randomized.people, night.people);
  assert.notDeepEqual(randomized.nodes[0], night.nodes[0]);
  const extra = generate({ ...defaults, beacons: 10 });
  assert.deepEqual(extra.nodes.slice(0, 505), night.nodes);
  const rerolled = generate({ ...defaults, beaconSeed: 201 });
  assert.deepEqual(rerolled.nodes.slice(0, 500), night.nodes.slice(0, 500));
  assert.notDeepEqual(rerolled.nodes[500], night.nodes[500]);
  for (const p of extra.nodes.slice(500)) {
    assert.ok(
      p.beacon &&
        camps.some(([name, l, t, r, b]) => p.name === name && p.x >= l && p.x <= r && p.y >= t && p.y <= b),
    );
  }
});

test('walker speeds, carried radios, and pinned locations survive turnover', () => {
  const c = { ...defaults, move: true, flow: false };
  const base = generate(c);
  const pinned = base.nodes[0];
  Object.assign(pinned, { x: 170, y: 800, moved: true });
  base.people[pinned.person * 2] = pinned.x;
  base.people[pinned.person * 2 + 1] = pinned.y;
  const step = movement(base, c, 60);
  assert.deepEqual(step.nodes[0], pinned);
  assert.deepEqual(step.nodes.slice(450), base.nodes.slice(450));
  assert.deepEqual(base.nodes[1], night.nodes[1]);
  for (let i = 0; i < 450; i++) {
    const p = step.nodes[i],
      d = distance(base.nodes[i], p);
    if (i) assert.ok(d >= 59.99 && d <= 90.01);
    assert.equal(p.x, step.people[2 * p.person]);
    assert.equal(p.y, step.people[2 * p.person + 1]);
  }
});

test('3 m density raster conserves population including boundary cells', () => {
  const integral = (people) => densityOf(people).reduce((sum, d) => sum + d * 9, 0);
  near(integral(night.people), 50000, 0.05);
  near(integral([LOW, LOW, LOW, HIGH, HIGH, LOW, HIGH, HIGH]), 4, 1e-6);
});

test('site grid has the expected orientation, scale and vegetation', () => {
  const bytes = gunzipSync(readFileSync(new URL('../web/data/site.bin.gz', import.meta.url)));
  const site = readSite(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  assert.throws(() => readSite(new ArrayBuffer(12)));
  assert.equal(site.ground.length, 840 * 840);
  assert.equal(site.trees.length, 840 * 840);
  assert.equal(index(LOW, LOW), 0);
  assert.equal(index(HIGH, HIGH), W * W - 1);
  near(site.ground[index(1324, 957)], 208.2, 0.2); // Wildwood Lake
  near(site.ground[index(1240, 318)], 220.1, 0.2); // Sherwood Court
  assert.equal(site.trees[index(1173, 772)], 0);
  assert.ok(site.trees[index(1196, 632)] > 10);
  site.density = densityOf(night.people);
  const [a, b, c] = [night.nodes[0], night.nodes[240], night.nodes[500]];
  near(pathLoss(site, defaults, a, c), pathLoss(site, defaults, c, a));
  const loss = matrix(site, defaults, [a, b, c]);
  assert.deepEqual(loss, matrix(site, defaults, [a, b, c]));
  assert.equal(loss[0], Infinity);
  assert.equal(loss[2], loss[6]);
  assert.equal(loss[5], loss[7]);
  // The map uses the median at handheld height, independent of the Monte Carlo draw.
  const heat = field(site, defaults, c, 7);
  near(heat[24], defaults.beaconPower - pathLoss(site, defaults, c, { x: 900, y: 900 }), 1e-4);
});

test('Semtech AN1200.13 airtime vectors for explicit header, CRC and 16-symbol preamble', () => {
  // Precomputed microseconds from the independent efsim/radio.py reference.
  // Include 4/8 coding at both 500 and 125 kHz, with LDRO in the last two rows.
  for (const [preset, position, text] of [
    ['ShortFast', 52864, 60544],
    ['MediumFast', 170496, 201216],
    ['LongFast', 600064, 681984],
    ['LongTurbo', 410624, 476160],
    ['LongModerate', 1904640, 2297856],
    ['LongSlow', 3547136, 4071424],
  ]) {
    const m = modem({ ...defaults, preset });
    near(m.air(48) * 1e6, position);
    near(m.air(60) * 1e6, text);
  }
  near(modem(defaults).threshold, -126.5206, 0.0001);
  near(modem({ ...defaults, extraNoise: 10 }).threshold, modem(defaults).threshold + 10);
});

test('coherence acts on the cross term in linear power, with the historic smooth plane at 1', () => {
  const power = db => 10 ** (-db / 10);
  for (const distance of [30, 100, 500, 1000]) {
    const value = k => reflection(distance, 1.22, 1.22, 15, k);
    assert.equal(value(1), reflection(distance, 1.22, 1.22));
    near(power(value(.99)), .99 * power(value(1)) + .01 * power(value(0)));
  }
  for (const soil of [4, 15, 30]) near(reflection(2.44 * Math.sqrt(soil), 1.22, 1.22, soil), 0);
});

test('915 MHz free-space loss, ITU-R P.526 knife edge and coherent reflection', () => {
  near(freeSpace(1000), 91.6762, 0.0001);
  near(freeSpace(1000) - freeSpace(100), 20);
  near(knife(-1), 0);
  near(knife(0), 6.03, 0.01);
  near(knife(1), 13.93, 0.01);
  // Vertical polarization at the Brewster angle for relative permittivity 15.
  near(reflection((1.3 + 5) * Math.sqrt(15), 1.3, 5), 0);
  assert.ok(reflection(30, 1.3, 1.3) < 0);
  assert.ok(reflection(1000, 1.3, 1.3) > 20);
});

const emptySite = () => ({
  ground: new Float32Array(W * W),
  trees: new Uint8Array(W * W),
  density: new Float32Array(W * W),
});
const a = { x: 500, y: 502 },
  b = { x: 700, y: 502 };

test('a ridge impairs an otherwise clear 300 m link without changing endpoint distance', () => {
  const site = emptySite(),
    samples = [];
  const flat = pathLoss(site, defaults, a, b, samples);
  assert.equal(flat.d, 300);
  near(flat.timeUs, 1.000692, 1e-6);
  assert.equal(samples.length, 100);
  assert.ok(flat.terrain < 0.01 && !flat.blocked);
  site.ground[index(601, 502)] = 9;
  const ridge = pathLoss(site, defaults, a, b, []);
  assert.ok(ridge.blocked && ridge.terrain > 15);
  near(ridge.fs, flat.fs);
  near(ridge.rssi, defaults.power - ridge.loss);
  near(ridge.loss, pathLoss(site, defaults, b, a));
});

test('foliage, crowd and body losses separate and disappear above their respective heights', () => {
  const site = emptySite();
  site.trees.fill(4);
  site.density.fill(1);
  const full = pathLoss(site, defaults, a, b, []);
  near(full.canopy, 300);
  assert.ok(full.forest > 20 && full.forest < 26.5);
  assert.ok(full.crowd > 20 && full.crowd < 24);
  assert.equal(full.body, 11);
  const clear = pathLoss(site, { ...defaults, forest: 0, bodies: 0 }, a, b);
  near(full.loss - clear, full.forest + full.crowd + full.body);
  const poles = (mast) =>
    pathLoss(site, { ...defaults, mast }, { ...a, beacon: true }, { ...b, beacon: true }, []);
  // A canopy mount clears people but remains underneath 4 m trees.
  const canopy = poles(3);
  near(canopy.forest, full.forest);
  near(canopy.crowd + canopy.body, 0);
  const elevated = poles(5);
  near(elevated.forest + elevated.crowd + elevated.body, 0);
});

// Explicit reciprocal path loss in dB isolates MAC behavior from the RF raster.
function network(users, beacons, edges, options = {}, source = 0) {
  const c = {
    ...defaults,
    users,
    beacons,
    hops: 1,
    traffic: 0,
    beaconPower: 20,
    beaconInterval: 3600,
    ...options,
  };
  const n = users + beacons;
  const nodes = Array.from({ length: n }, (_, i) => ({ x: 100 + i * 100, y: 500, beacon: i >= users }));
  const loss = new Float32Array(n * n).fill(Infinity);
  for (const [x, y, db = 70] of edges) loss[x * n + y] = loss[y * n + x] = db;
  return simulate(c, [{ nodes, loss }], source);
}

test('hop limit and relay eligibility control flooding along a three-radio chain', () => {
  const chain = [
    [0, 1],
    [1, 2],
  ];
  const isolated = network(3, 0, []);
  assert.equal(isolated.mesh, 0);
  assert.equal(isolated.relays, 0);
  assert.equal(network(3, 0, chain, { hops: 0 }).mesh, 50);
  assert.equal(network(3, 0, chain, { relay: 0 }).mesh, 50);
  const r = network(3, 0, chain);
  assert.equal(r.mesh, 100);
  assert.deepEqual([...r.reach], [0, 8, 8]);
  assert.deepEqual([...r.parent], [-1, 0, 1]);
  assert.deepEqual(
    r.trace.map((f) => f.from),
    [0, 1],
  );
  assert.ok(r.trace[1].t >= r.trace[0].t + modem(defaults).air(defaults.packetSize));
  assert.deepEqual(network(3, 0, chain), r);
});

test('a beacon can bridge two clients and is excluded from handheld reach', () => {
  const edges = [
    [0, 2],
    [1, 2],
  ];
  assert.equal(network(2, 1, edges, { hops: 0 }).mesh, 0);
  const r = network(2, 1, edges, { relay: 0 });
  assert.equal(r.mesh, 100);
  assert.deepEqual([...r.parent], [-1, 2, 0]);
  const reverse = network(2, 1, edges, { relay: 0 }, 2);
  assert.deepEqual([...reverse.reach], [8, 8, 0]);
  assert.equal(reverse.mesh, 100);
});

test('a hidden beacon disrupts overlapping packets until the receiver captures the stronger signal', () => {
  // With this seed the 30 s beacon and probe phases overlap on all eight attempts.
  // Senders 0 and 2 cannot hear each other, but both reach handheld 1.
  const options = { seed: 12, hops: 0, beaconInterval: 30 };
  const run = (db) =>
    network(
      2,
      1,
      [
        [0, 1, 70],
        [2, 1, db],
      ],
      options,
    );
  const blocked = run(70);
  assert.equal(blocked.counts.beacon, 8);
  assert.equal(blocked.attempts, 16);
  assert.equal(blocked.deferrals, 0);
  assert.equal(blocked.reach[1], 0);
  assert.equal(run(75.9).reach[1], 0);
  const captured = run(76);
  // On the fifth attempt the beacon has already acquired the decoder.
  assert.equal(captured.reach[1], 7);
  const missed = captured.trials[4].forward[1];
  assert.equal(missed.reason, 'locked');
  assert.equal(missed.blocker, 2);
  assert.deepEqual(missed.misses, { weak: 0, collision: 0, locked: 1, halfDuplex: 0 });
  assert.equal(missed.conflict.sameMessage, false);
  assert.equal(missed.conflict.wave, 0);
  const arrival = captured.trials[4].events[missed.bestTx].t;
  assert.ok(missed.conflict.lockedAt <= arrival && arrival < missed.conflict.end);
});

test('quiet channel occupancy and battery projection match eight known on-air durations', () => {
  const options = { seed: 12, hops: 0, x1Share: 0, gpsSeconds: 0, battery: 2000, idle: 24, tx: 120 };
  const r = network(2, 0, [[0, 1]], options);
  assert.equal(r.attempts, 8);
  assert.equal(r.text, null);
  const duty = (8 * 0.201216) / 240;
  near(r.busy, duty * 100);
  near(r.life10, (2000 * 0.85) / (24 * (1 - duty) + 120 * duty));
  near(network(2, 0, [[0, 1]], { ...options, battery: 4000 }).life10, r.life10 * 2);
});

test('stage turnover raises position demand, with gate accounting and bounded channel time', () => {
  const c = { ...defaults, users: 64, beacons: 0, move: true, traffic: 0, hops: 0 };
  const base = generate(c);
  const loss = new Float32Array(c.users ** 2).fill(80);
  for (let i = 0; i < c.users; i++) loss[i * c.users + i] = Infinity;
  const scans = [0, 60, 120, 180, 240].map((t) => ({ nodes: movement(base, c, t).nodes, loss }));
  const still = simulate(c, scans.slice(0, 1));
  const moving = simulate(c, scans);
  assert.ok(moving.offeredPos > 3 * still.offeredPos);
  assert.ok(moving.publicQueued > still.publicQueued);
  const loaded = simulate({ ...c, preset: 'LongSlow' }, scans);
  assert.ok(loaded.gated > 0);
  assert.equal(loaded.sentPos + loaded.gated, loaded.offeredPos);
  assert.ok(loaded.onAirPos <= loaded.sentPos);
  assert.ok(loaded.busy > 0 && loaded.busy <= loaded.busy95 && loaded.busy95 <= 100);
  assert.ok(
    loaded.life10 > 0 && loaded.life10 <= loaded.life && loaded.life <= (c.x1Battery * 0.85) / c.x1Idle,
  );
});
