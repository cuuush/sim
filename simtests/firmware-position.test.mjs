import test from 'node:test';
import assert from 'node:assert/strict';
import { cell, positionClock, smartDistance } from '../web/position.mjs';
import { firmwareConfig } from '../web/firmware.mjs';
import { interactiveDefaults } from '../web/scene.mjs';
import { simulate } from '../web/network.mjs';

const ranch = { x: 1194, y: 786 };
const nearby = { x: 1194, y: 860 }; // 111 m, still in the same 15-bit cell
const moved = { x: 1194, y: 920 }; // 201 m, 182 m on the 19-bit grid
const east = { x: 1400, y: 786 }; // outside the 15-bit public cell

// A successful position exactly at the start of the one-minute warm-up
// makes the radio's next due time deterministic.
function client(firmware, config = {}, options = {}) {
  const sent = [], gates = [];
  const clock = positionClock(
    { firmware, eventMode: firmware === 'ef27', keepalive: 1800, ...config },
    {
      squad: true,
      scale: 1,
      initial: ranch,
      primaryPhase: 0,
      copyPhase: 0,
      gate: (delta) => gates.push(delta),
      send(t, kind) {
        sent.push([t, kind]);
        return true;
      },
      ...options,
    },
  );
  return { clock, sent, gates };
}

test('stock clients with no position opt-in never enter the radio scheduling gate', () => {
  assert.equal(client('stock', {}, { squad: false }).clock, null);
  assert.equal(client('stock', { forestPositions: false }, { squad: false }).clock, null);
  assert.ok(client('stock', { forestPositions: true }, { squad: false }).clock);
  assert.ok(client('stock', {}, { squad: true }).clock);
  assert.ok(client('ef27', {}, { squad: false }).clock);
});

test('stock and EF27 apply different primary intervals before congestion scaling', () => {
  for (const [build, seconds] of [['stock', 3600], ['ef27', 900]]) {
    const { clock, sent, gates } = client(build, { forestPositions: false }, { scale: 2 });
    const due = seconds * 2 - 60;
    clock.tick(due - 5, 0);
    clock.tick(due, 15); // 25% on this device
    clock.tick(due + 5, 15);
    assert.deepEqual(sent, []);
    clock.tick(due + 10, 14.999);
    assert.deepEqual(gates, [1, -1]);
    assert.deepEqual(sent, [[due + 10, 'privateFix']]);
  }
});

test('stock public opt-in takes precedence over squad and sends no secondary copy', () => {
  for (const forestFirst of [false, true]) {
    const { clock, sent } = client('stock', { forestPositions: true, forestFirst, keepalive: 900 });
    for (const t of [840, 1740, 3540, 21895]) clock.tick(t, 0);
    assert.deepEqual(sent, []);
    clock.tick(21900, 0); // stationary for 6 h 6 min
    assert.deepEqual(sent, [[21900, 'position']]);
  }
  const ef = client('ef27', { forestPositions: true });
  ef.clock.tick(840, 0);
  ef.clock.tick(1740, 0);
  assert.deepEqual(ef.sent, [[840, 'privateFix'], [1740, 'position'], [1740, 'privateFix']]);
});

test('EF upgrades may retain a 3600 s interval and stock public updates enforce that floor', () => {
  const upgrade = client('ef27', { positionSeconds: 3600, forestPositions: false });
  upgrade.clock.tick(840, 0);
  upgrade.clock.tick(3540, 0);
  assert.deepEqual(upgrade.sent, [[3540, 'privateFix']]);
  const shared = client('stock', { positionSeconds: 900, forestPositions: true, smartTime: 1800, smartEnabled: false });
  shared.clock.fix(0, east);
  shared.clock.tick(840, 0);
  shared.clock.tick(3540, 0);
  assert.deepEqual(shared.sent, [[3540, 'position']]);
});

test('15-bit public grid quantizes motion before the stock smart threshold check', () => {
  // Longitude E7 crosses -863633408 between these adjacent map points.
  const before = { x: 1300, y: 786 }, after = { x: 1301, y: 786 };
  assert.equal(cell(ranch, 15), cell(before, 15));
  assert.notEqual(cell(ranch, 15), cell(after, 15));
  assert.equal(smartDistance(before, after, false, 15), Math.fround(1055.983154));
  const { clock, sent } = client('stock', { forestPositions: true, smartTime: 15 });
  clock.fix(60, east); // public minimum still 300 s
  clock.fix(240, moved); // far enough physically, same public cell
  assert.deepEqual(sent, []);
  clock.fix(245, east);
  assert.deepEqual(sent, [[245, 'position']]);
});

test('private fixes honor build-specific smart motion defaults and minimums', () => {
  const stock = client('stock'), ef = client('ef27', { forestPositions: false });
  for (const { clock } of [stock, ef]) clock.fix(240, nearby);
  assert.deepEqual(stock.sent, [[240, 'privateFix']]);
  assert.deepEqual(ef.sent, []);
  ef.clock.fix(245, moved);
  assert.deepEqual(ef.sent, [[245, 'privateFix']]);

  const custom = client('stock', { smartTime: 30, smartEnabled: false });
  custom.clock.fix(0, nearby); // a new GPS fix still invokes trySmartBroadcast
  assert.deepEqual(custom.sent, [[0, 'privateFix']]);
});

test('readable position receptions change the smart distance grid, never the outgoing channel', () => {
  const ef = client('ef27', { forestPositions: true });
  ef.clock.receive('position');
  ef.clock.fix(240, moved); // 19-bit movement falls short of 200 m
  assert.deepEqual(ef.sent, []);
  ef.clock.receive('privateFix');
  ef.clock.tick(245, 0); // same held fix, now full precision
  assert.deepEqual(ef.sent, [[245, 'privateFix']]);

  const stock = client('stock', { forestPositions: true });
  stock.clock.receive('privateFix');
  stock.clock.fix(240, nearby);
  assert.deepEqual(stock.sent, [[240, 'position']]);
  stock.clock.fix(540, ranch); // sending on public primary restored the 15-bit grid
  assert.equal(stock.sent.length, 1);

  const unshared = client('ef27', { forestPositions: false });
  unshared.clock.receive('position'); // locally disabled means zero, no truncation
  unshared.clock.fix(240, moved);
  assert.deepEqual(unshared.sent, [[240, 'privateFix']]);
});

test('a stock position refused at admission leaves the send due for the next poll', () => {
  const attempts = [];
  const { clock } = client('stock', {}, { send(t) { attempts.push(t); return attempts.length > 1; } });
  clock.tick(3540, 0);
  clock.tick(3545, 0);
  clock.tick(3550, 0);
  assert.deepEqual(attempts, [3540, 3545]);
});

const movement = {
  ...interactiveDefaults, beacons: 0, hops: 0, traffic: 0, gpsSeconds: 5,
  squadShare: 100, move: true, omitProbes: true,
};

test('a moving fleet sends fixes only on the selected build’s enabled channels', () => {
  const users = 12;
  const scans = Array.from({ length: 5 }, (_, minute) => ({
    nodes: Array.from({ length: users }, (_, i) => ({ x: ranch.x + minute * 55, y: ranch.y + i })),
    loss: new Float32Array(users * users).fill(Infinity),
  }));
  function channels(firmware, patch) {
    const c = { ...firmwareConfig(movement, firmware), users, seed: 42, ...patch };
    const { counts } = simulate(c, scans, 0, -1, false, true);
    return [!!counts.position, !!counts.privateFix];
  }
  assert.deepEqual(channels('stock'), [false, false]);
  assert.deepEqual(channels('stock', { privatePositionShare: 100 }), [false, true]);
  assert.deepEqual(channels('stock', { forestPositions: true, privatePositionShare: 100 }), [true, false]);
  assert.deepEqual(channels('ef27'), [true, true]);
});

test('a readable final-hop forest-chat arrival can change a subsequent movement decision', () => {
  // These clock phases produce one coarse update from the stationary
  // handset before the walker reaches the 200 m smart threshold.
  function run(loss, targetY = moved.y, legacy = false) {
    const c = { ...movement, firmware: legacy ? undefined : 'ef27', users: 2, seed: 429 };
    const scans = Array.from({ length: 5 }, (_, minute) => ({
      nodes: [{ x: ranch.x, y: minute ? targetY : ranch.y }, { x: ranch.x - 4, y: ranch.y }],
      loss: Float32Array.from([Infinity, loss, loss, Infinity]),
    }));
    return simulate(c, scans, 0, -1, false, true).load.transmissions.map(e => [e.from, e.kind]);
  }
  const both = [[1, 'position'], [0, 'privateFix']];
  assert.deepEqual(run(Infinity), both);
  assert.deepEqual(run(90), [[1, 'position']]); // 182 m on the received channel's grid
  assert.deepEqual(run(90, 962), both); // 273 m on the same grid
  assert.deepEqual(run(90, moved.y, true), both); // archived runs used the last sent precision
});
