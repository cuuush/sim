import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { campEnergy, directCoverage, usKit } from '../web/beacons.mjs';
import { simulate } from '../web/network.mjs';
import { festivalDefaults as c, W, clearSpot, parked } from '../web/scene.mjs';
import { positionFrame } from '../web/frames.mjs';

test('the power budget uses the 5 V peak bracket during own TX and the 3.7 V pack once', () => {
  assert.equal(c.beaconPower, usKit);
  assert.equal(c.campBattery, 10000);
  assert.equal(positionFrame('flagsOff'), 42);
  const idle = campEnergy(c, 0);
  assert.equal(idle.usableWh, 29.6);
  assert.equal(idle.peak, 740);
  assert.equal(idle.sample, 27);
  assert.equal(idle.watts, 0.09);
  assert.equal(campEnergy({ ...c, beaconPower: 24 }, 0).peak, 560);
  assert.equal(campEnergy({ ...c, beaconPower: 30 }, 0).peak, 1000);
  const run = campEnergy(c, 2.4);
  assert.equal(run.duty, 0.01);
  assert.ok(Math.abs(run.watts - 0.1264) < 1e-9);
  assert.equal(run.weekendWh, 96 * run.watts);
  assert.ok(campEnergy(c, 24).weekendWh > idle.usableWh);
});

test('camp transmit power changes outbound coverage without improving reception', () => {
  const config = { ...c, users: 3, beacons: 2 };
  const nodes = [
    { x: 740, y: 1074 },
    { x: 760, y: 1074 },
    { x: 765, y: 1074 },
    { x: 830, y: 1074, beacon: true },
    { x: 860, y: 1074, beacon: true },
  ];
  const terrain = {
    ground: new Float32Array(W * W),
    trees: new Uint8Array(W * W),
    density: new Float32Array(W * W),
  };
  const loss = new Float32Array(25).fill(Infinity);
  for (const [a, b, d] of [
    [0, 3, 140],
    [1, 3, 149],
    [2, 3, 155],
    [1, 4, 120],
  ])
    loss[a * 5 + b] = loss[5 * b + a] = d;
  const noChange = loss.slice();
  const report = directCoverage(config, { nodes, terrain, loss }, 3);
  assert.deepEqual(report.rows[0], { label: 'Current', down: 2, up: 1, both: 1 });
  assert.equal(report.unique, 1);
  assert.equal(report.any, 2);
  assert.deepEqual(report.rows.at(-1), { label: '1 W test only', down: 3, up: 1, both: 1 });
  assert.deepEqual(loss, noChange);
});

test('a disabled camp client neither hears, originates nor forwards and matched users still request identical texts', () => {
  const config = {
    ...c,
    users: 2,
    beacons: 1,
    relay: 0,
    burst: 100,
    burstWindow: 25,
    beaconInterval: 30,
    traffic: 30,
    hops: 1,
    seed: 12,
  };
  const scans = [
    {
      nodes: [
        { x: 500, y: 900 },
        { x: 600, y: 900 },
        { x: 550, y: 900, beacon: true },
      ],
      loss: Float32Array.from([Infinity, Infinity, 100, Infinity, Infinity, 100, 100, 100, Infinity]),
    },
  ];
  const trial = (offlineBeacons) => simulate({ ...config, offlineBeacons }, scans, 0, 1, false, true);
  const on = trial([]),
    off = trial([2]);
  const offered = (r) => r.load.messages.map(({ born, from, to }) => [born, from, to]);
  assert.deepEqual(offered(on), offered(off));
  assert.ok(on.delivered > 0 && on.campStats[0].txSeconds > 0 && on.campStats[0].forwarded > 0);
  assert.equal(off.delivered, 0);
  assert.equal(off.heardOrigins, 0);
  assert.deepEqual(off.campStats, [{ received: 0, forwarded: 0, first: 0, txSeconds: 0 }]);
  assert.ok(off.load.transmissions.every((p) => p.from !== 2));
});

test('study contains ten matched background and surge comparisons with the same poles', () => {
  const [header, ...lines] = readFileSync(new URL('../out/beacons.csv', import.meta.url), 'utf8')
    .trim()
    .split('\n');
  const cols = header.split(',');
  const rows = lines.map((line) => Object.fromEntries(line.split(',').map((value, i) => [cols[i], value])));
  assert.equal(rows.length, 80);
  for (let i = 0; i < rows.length; i += 8) {
    const a = rows[i];
    for (const [j, r] of rows.slice(i, i + 8).entries()) {
      assert.equal(r.seed, a.seed);
      assert.equal(r.up, a.up);
      assert.equal(r.down, a.down);
      assert.equal(+r.texts, +a.texts + (j >= 4 ? 125 : 0));
      if (j % 2) assert.equal(+r.tx_s, 0);
      if (j % 4 === 3) assert.equal(+r.heard_sources, 0);
    }
  }
});

test('placing a pole on a vehicle can choose a nearby free space without changing camp', () => {
  const site = { cars: new Uint8Array(16 * W * W) };
  const point = { x: 765, y: 1074 };
  site.cars[(1074 - 60) * 8 * W + (765 - 60) * 2] = 17;
  assert.ok(parked(site, point));
  assert.equal(clearSpot(site, point, 0), null);
  const found = clearSpot(site, point, 3);
  assert.ok(found && !parked(site, found));
  assert.ok(Math.hypot(found.x - point.x, found.y - point.y) <= 3);
});
