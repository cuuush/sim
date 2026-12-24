import test from 'node:test';
import assert from 'node:assert/strict';
import { airtimeIndex, trafficKind, radioPositions } from '../web/traffic-layer.mjs';
import { footprint } from '../web/pulse.mjs';

test('traffic markers follow the exact on-air interval across simultaneous transmitters and rewinds', () => {
  const onAir = airtimeIndex([
    { t: 0.1, end: 1.12 },
    { t: 0.1, end: 0.23 },
    { t: 0.23, end: 0.7 },
    { t: 1, end: 2 },
  ]);
  assert.deepEqual(onAir(0), []);
  assert.deepEqual(onAir(0.1), [0, 1]);
  assert.deepEqual(onAir(0.23), [0, 2]);
  assert.deepEqual(onAir(1), [0, 3]);
  assert.deepEqual(onAir(1.12), [3]);
  assert.deepEqual(onAir(2), []);
  assert.deepEqual(onAir(0.11), [0, 1]);
});

test('traffic colors distinguish original frames from relayed copies', () => {
  for (const kind of ['text', 'dm', 'probe']) assert.equal(trafficKind({ kind }), 'text');
  for (const kind of ['position', 'privateFix']) assert.equal(trafficKind({ kind }), 'position');
  for (const kind of ['reply', 'ack', 'telemetry', 'nodeinfo', 'beacon'])
    assert.equal(trafficKind({ kind }), 'other');
  for (const kind of ['text', 'dm', 'position', 'ack']) assert.equal(trafficKind({ kind, wave: 1 }), 'relay');
});

test('walkers interpolate at true simulation time while camp radios stay put', () => {
  const frames = [0, 1, 2].map((i) => [
    { x: 1200 - i * 20, y: 400 + i * 40 },
    { x: 740, y: 905, beacon: true },
  ]);
  assert.deepEqual([...radioPositions(frames, 0)], [1200, 400, 740, 905]);
  assert.deepEqual([...radioPositions(frames, 15)], [1195, 410, 740, 905]);
  assert.deepEqual([...radioPositions(frames, 60)], [1180, 440, 740, 905]);
  assert.deepEqual([...radioPositions(frames, 90)], [1170, 460, 740, 905]);
  assert.deepEqual([...radioPositions(frames, 240)], [1160, 480, 740, 905]);
  assert.deepEqual([...radioPositions([frames[0]], 90)], [1200, 400, 740, 905]);
});

test('traffic contours omit self links and leave areas between distant samples blank', () => {
  const tile = footprint([64, 64, 864, 864, 1664, 1664], [-127, 18, -9]);
  const center = 100 * 210 + 100;
  assert.ok(!tile.indices.includes(0));
  assert.equal(tile.power[tile.indices.indexOf(center)], 18);
  assert.equal(tile.power[tile.indices.indexOf(2 * center)], -9);
  assert.ok(!tile.indices.includes(center + 4));
});
