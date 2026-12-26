import test from 'node:test';
import assert from 'node:assert/strict';
import {
  airtimeIndex,
  trafficLegend,
  trafficKind,
  radioPositions,
  TrafficLayer,
} from '../web/traffic-layer.mjs';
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

test('the key, fills and crests agree by message class, including forwarded and injected frames', () => {
  const kinds = {
    text: ['text', 'probe'],
    group: ['group'],
    dm: ['dm'],
    position: ['position', 'privateFix'],
    ack: ['reply', 'ack', 'receipt'],
    other: ['telemetry', 'nodeinfo', 'beacon', 'trace', 'traceReply'],
  };
  assert.equal(new Set(Object.values(trafficLegend).map(([hex]) => hex)).size, Object.keys(kinds).length);
  for (const [name, messages] of Object.entries(kinds)) {
    for (const kind of messages)
      for (const wave of [0, 1, 3]) {
        const e = { kind, wave, from: wave * 11 };
        assert.equal(trafficKind(e), name);
        assert.equal(TrafficLayer.prototype.ink(e).hex, trafficLegend[name][0]);
      }
  }
  for (const audience of ['group', 'dm'])
    for (const kind of ['probe', 'text']) assert.equal(trafficKind({ audience, kind, wave: 1 }), audience);
});

test('walking dots interpolate between minute samples while camp radios stay put', () => {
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

function walkingLayer() {
  const frames = [0, 1].map((i) => [
    { x: 104 + i * 40, y: 104 },
    { x: 184 + i * 40, y: 104 },
  ]);
  // This first frame spans the point at which the engine begins to use
  // the second RF snapshot for new transmissions.
  const transmissions = [
    { from: 0, t: 29.9, end: 30.6, kind: 'ack', snapshot: 0 },
    { from: 0, t: 30.7, end: 31, kind: 'ack', snapshot: 1 },
    { from: 0, t: 45, end: 46, kind: 'ack', snapshot: 1 },
  ];
  return Object.assign(Object.create(TrafficLayer.prototype), {
    frames,
    load: { transmissions },
    air: airtimeIndex(transmissions),
    fields: [12, 3].map((level) => Int8Array.of(-127, level, -127, -127)),
    xy: radioPositions(frames, 0),
    tiles: new Map(),
    tileBytes: 0,
    pass: 0,
  });
}

test('packet fields use the same transmitter and receiver positions as their RF margins', () => {
  const layer = walkingLayer();
  const first = layer.tile(0);
  const second = layer.tile(1);
  assert.equal(first.x, 104);
  assert.equal(second.x, 144);
  const at = (tile, x) => tile.power[tile.indices.indexOf(5 * 210 + (x - 64) / 8)];
  assert.equal(at(first, 184), 12);
  assert.equal(at(first, 224), undefined);
  assert.equal(at(second, 184), undefined);
  assert.equal(at(second, 224), 3);
  assert.equal(layer.tile(2), second, 'the same sender at the same waypoint can reuse a tile');
  assert.equal(layer.tile(0), first, 'rewinding uses the earlier snapshot');
});

test('the badge stays at the RF position for the full packet while people keep walking', () => {
  const layer = walkingLayer();
  layer.paint = () => {};
  const badges = [];
  const effect = {
    setTransform() {},
    clearRect() {},
    fillRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    fill() {},
    stroke() {},
    createRadialGradient(x, y) {
      badges.push([x, y]);
      return { addColorStop() {} };
    },
  };
  const map = { effect, w: 320, h: 640, zoom: 2, cx: 124, cy: 104, ratio: 1, layers: { users: true } };
  for (const time of [29.95, 30.25, 30.65, 30.9, 45.5, 30.25]) {
    layer.time = time;
    layer.draw(map);
    assert.deepEqual(layer.xy, radioPositions(layer.frames, time));
  }
  assert.deepEqual(badges, [
    [120, 320],
    [120, 320],
    [200, 320],
    [200, 320],
    [120, 320],
  ]);
});

test('traffic contours omit self links and leave areas between distant samples blank', () => {
  const tile = footprint([64, 64, 864, 864, 1664, 1664], [-127, 18, -9]);
  const center = 100 * 210 + 100;
  assert.ok(!tile.indices.includes(0));
  assert.equal(tile.power[tile.indices.indexOf(center)], 18);
  assert.equal(tile.power[tile.indices.indexOf(2 * center)], -9);
  assert.ok(!tile.indices.includes(center + 4));
});
