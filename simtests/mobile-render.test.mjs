import test from 'node:test';
import assert from 'node:assert/strict';
import { footprint, pulseFields, sweepTimes, PulseLayer } from '../web/pulse.mjs';
import { airtimeIndex, radioPositions, TrafficLayer } from '../web/traffic-layer.mjs';
import { festivalDefaults } from '../web/scene.mjs';

test('a retry reuses only its own sender and waypoint link budget, including across worker transfer', () => {
  const nodes = [
    { x: 100, y: 100 },
    { x: 200, y: 100 },
  ];
  const scans = [130, 160].map((loss) => ({
    nodes,
    loss: new Float32Array([Infinity, loss, loss, Infinity]),
  }));
  const events = [
    [0, 0],
    [1, 0],
    [0, 0],
    [0, 1],
    [0, 1],
  ].map(([from, snapshot]) => ({ from, snapshot }));
  const { margins } = structuredClone(pulseFields(festivalDefaults, scans, { events }, null, 0, 0));
  assert.equal(margins[0], margins[2]);
  assert.equal(margins[3], margins[4]);
  assert.notEqual(margins[0], margins[1]);
  assert.ok(margins[0][1] > 0 && margins[3][1] < 0);
});

test('compact tiles preserve interpolation, opacity and sweep times of every visible observation', () => {
  const xy = [91, 84, 99, 90, 110, 114, 1580, 350];
  const margins = [15, -32, 5, -8];
  const full = footprint(xy, margins);
  const times = sweepTimes(full, 90, 92);
  for (const cutoff of [-7, 0]) {
    const clipped = footprint(xy, margins, undefined, cutoff);
    const keep = [...full.power.keys()].filter((i) => full.power[i] >= cutoff);
    assert.ok(keep.length > 0 && keep.length < full.power.length);
    for (const key of ['power', 'indices', 'alpha'])
      assert.deepEqual(
        [...clipped[key]],
        keep.map((i) => full[key][i]),
      );
    assert.deepEqual(
      [...sweepTimes(clipped, 90, 92)],
      keep.map((i) => times[i]),
    );
  }
});

test('a burst larger than the cache preserves visible tiles and can evict them on a later pass', () => {
  const layer = Object.assign(Object.create(PulseLayer.prototype), {
    pass: 1,
    tileBytes: 0,
    tiles: new Map(),
  });
  const sample = () => ({
    power: new Int8Array(4096),
    alpha: new Uint8Array(4096),
    indices: new Uint16Array(4096),
    times: new Float32Array(4096),
  });
  for (let i = 0; i < 100; i++) layer.storeTile(i, sample()).painted = layer.pass;
  assert.ok(layer.tiles.has(0));
  assert.equal(layer.tiles.size, 64);
  assert.equal(layer.tileBytes, 2 * 1024 * 1024);
  layer.pass++;
  layer.storeTile(100, sample());
  assert.ok(!layer.tiles.has(0) && layer.tiles.has(100));
});

test('quiet stationary frames skip repaints, clear the last emitter, redraw after panning and rewind', () => {
  const frames = [[{ x: 1100, y: 1500 }]];
  const transmissions = [{ from: 0, t: 1, end: 1.2, kind: 'text', wave: 0 }];
  const layer = Object.assign(Object.create(TrafficLayer.prototype), {
    frames,
    load: { transmissions },
    air: airtimeIndex(transmissions),
    xy: radioPositions(frames, 0),
    paint() {},
  });
  let draws = 0;
  const effect = {
    setTransform() {},
    clearRect() {
      draws++;
    },
    fillRect() {},
    beginPath() {},
    fill() {},
    stroke() {},
  };
  const map = { effect, w: 393, h: 852, zoom: 4, cx: 100, cy: 100, ratio: 2, layers: { users: true } };
  const draw = (time, force = false) => {
    layer.time = time;
    layer.draw(map, force);
  };
  for (let i = 0; i < 60; i++) draw(i / 60);
  assert.equal(draws, 1);
  draw(1);
  draw(1.1);
  draw(1.2);
  draw(1.3);
  assert.equal(draws, 4);
  draw(1.4, true);
  draw(1.1);
  assert.equal(draws, 6);
});

test('walking-zoom culling matches exhaustive drawing in both directions, including partial groups', () => {
  const a = Float32Array.from({ length: 1310 }, (_, i) => (i < 512 ? 1400 + (i % 16) : 200 + (i % 57)));
  const b = Float32Array.from(a, (x, i) => (i < 256 ? x + 13 : i < 512 ? 220 + (i % 7) : x - 22));
  const people = [a, b];
  const layer = Object.assign(Object.create(TrafficLayer.prototype), { people });
  const x = (u) => (u - 219) * 15,
    y = (u) => (u - 209) * 15;
  for (const time of [0, 25, 59, 60, 37, 0]) {
    layer.time = time;
    const expected = [],
      drawn = [];
    const margin = 14;
    const figures = { margin, begin() {}, add: (id, X, Y) => drawn.push([id, X, Y]), finish() {} };
    layer.crowd({}, x, y, 15, 393, 852, { figures });
    for (let i = 0; i < a.length; i += 2) {
      const at = (j) => a[j] + (b[j] - a[j]) * (time / 60);
      const X = x(at(i)),
        Y = y(at(i + 1));
      if (X >= -margin && X <= 393 + margin && Y >= -margin && Y <= 852 + margin)
        expected.push([i / 2, X, Y]);
    }
    assert.ok(expected.length > 0);
    assert.deepEqual(drawn, expected);
  }
});
