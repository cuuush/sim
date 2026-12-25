import test from 'node:test';
import assert from 'node:assert/strict';
import { queueHealth } from '../web/health.mjs';
import { heatLegend, queueBand, queueGlow, queueSample } from '../web/health-map.mjs';
import { airtimeIndex, radioPositions, TrafficLayer } from '../web/traffic-layer.mjs';

function example() {
  const frames = [
    [
      { x: 100, y: 100 },
      { x: 110, y: 100 },
      { x: 120, y: 100, beacon: true },
    ],
  ];
  const q = queueHealth([{ nodes: frames[0] }], [], 2);
  const entries = (n) => Array.from({ length: n }, () => ({ p: {}, queuedAt: -1 }));
  q.sample(0, [entries(1), [], []], []);
  q.drop(0.999, 0, false, 0);
  q.drop(0.999, 0, true, 1);
  q.sample(1, [[], entries(8), entries(16)], []);
  q.drop(1, 2, true, 1);
  q.sample(2, [[], [], entries(1)], []);
  return { frames, health: q.data };
}

test('queue colors reflect actual depth, including camp beacons, separately from recent drop events', () => {
  assert.deepEqual([0, 1, 7, 8, 15, 16].map(queueBand), [0, 1, 1, 2, 2, 3]);
  const { health } = example();
  const first = queueSample(health, 0);
  assert.deepEqual(first.bands, [[1, 2], [0], [], []]);
  assert.deepEqual(first.lost, []);
  const next = queueSample(health, 1);
  assert.deepEqual(next.bands, [[0], [], [1], [2]]);
  assert.deepEqual(next.lost, [0], 'one marker per dropping radio even when now empty');
  assert.deepEqual(queueSample(health, 2).lost, [2], 'a drop right at the boundary belongs to the next bin');
});

test('queue glow averages radios by distance, leaves unobserved space blank and erases old samples', () => {
  const rgba = new Uint8ClampedArray(210 * 210 * 4);
  const color = (x, y) => [...rgba.slice((210 * y + x) * 4, (210 * y + x) * 4 + 3)];
  const band = (b) =>
    heatLegend[b][0]
      .slice(1)
      .match(/../g)
      .map((c) => parseInt(c, 16));
  queueGlow(rgba, [64, 64, 64, 64, 864, 864], [0, 16, 16]);
  assert.deepEqual(color(0, 0), band(2), 'two co-located radios average 8');
  assert.deepEqual(color(100, 100), band(3));
  assert.deepEqual(color(4, 0), [0, 0, 0]);
  assert.deepEqual(color(54, 54), [0, 0, 0]);
  queueGlow(rgba, [64, 64, 64, 64, 64, 64], [0, 16, 0]);
  assert.deepEqual(color(0, 0), band(1), 'each additional observation contributes its own weight');
  assert.deepEqual(color(100, 100), [0, 0, 0]);
  queueGlow(rgba, [64, 64, 80, 64], [0, 16]);
  assert.deepEqual(color(0, 0), band(1));
  assert.deepEqual(color(2, 0), band(2));
});

test('the map redraws silent queue changes, drop marks, a rewind and toggle without extra idle frames', () => {
  const { frames, health } = example();
  const drawn = [];
  const ctx = {
    setTransform() {},
    clearRect() {
      drawn.push({ fills: [], strokes: [] });
    },
    fillRect() {},
    beginPath() {},
    moveTo() {},
    arc() {},
    save() {},
    translate() {},
    rotate() {},
    restore() {},
    strokeRect() {},
    fill() {
      drawn.at(-1).fills.push(this.fillStyle);
    },
    stroke() {
      drawn.at(-1).strokes.push(this.strokeStyle);
    },
  };
  const map = { effect: ctx, w: 320, h: 640, cx: 110, cy: 100, ratio: 2, zoom: 4, layers: { users: true } };
  const layer = Object.assign(Object.create(TrafficLayer.prototype), {
    load: { health, transmissions: [] },
    frames,
    heatmap: true,
    xy: radioPositions(frames, 0),
    air: airtimeIndex([]),
    paint() {},
  });
  function draw(t) {
    layer.time = t;
    layer.draw(map);
  }
  for (const t of [0, 0.99, 1, 1.1, 1.8, 0, 2, 2.1]) draw(t);
  assert.equal(drawn.length, 4);
  assert.deepEqual(drawn[0], drawn[2]);
  assert.equal(drawn[0].strokes.includes(heatLegend[4][0]), false);
  assert.equal(drawn[1].strokes.includes(heatLegend[4][0]), true);
  layer.heatmap = false;
  draw(2);
  assert.equal(drawn.length, 5);
  assert.deepEqual(drawn[4].fills, ['#c8e0ea']);
  layer.heatmap = true;
  draw(2);
  assert.deepEqual(drawn[5], drawn[3]);
});
