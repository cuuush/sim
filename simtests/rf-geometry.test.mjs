import test from 'node:test';
import assert from 'node:assert/strict';
import { LOW, W, clearSpot, festivalDefaults as c, parked } from '../web/scene.mjs';
import { field, index, pathLoss, txPower } from '../web/rf.mjs';

const flatSite = () => ({
  ground: new Float32Array(W * W),
  trees: new Uint8Array(W * W),
  density: new Float32Array(W * W),
  cars: new Uint8Array(16 * W * W),
});
const carIndex = (x, y) => Math.floor(2 * (y - LOW)) * 4 * W + Math.floor(2 * (x - LOW));

test('a smooth reference can clear both legs but turn in midair above a depression', () => {
  const site = flatSite();
  const a = { x: 501, y: 503, radioHeight: 3 },
    b = { x: 701, y: 503, radioHeight: 1 };
  const baseline = pathLoss(site, c, a, b, []);
  assert.ok(baseline.canReflect);
  // Unequal heights place the reflection 3/4 of the way from A to B.
  const cell = index(651, 503);
  site.ground[cell] = -2;
  for (const [from, to] of [
    [a, b],
    [b, a],
  ]) {
    const d = pathLoss(site, c, from, to, []);
    assert.equal(d.blocked, false);
    assert.equal(d.canReflect, false);
    assert.equal(d.bounce, baseline.bounce);
    assert.equal(d.loss, pathLoss(site, c, from, to));
  }
  site.ground[cell] = -0.1;
  assert.ok(pathLoss(site, c, a, b, []).canReflect);
});

test('a vehicle exactly under a nominal turn rules it out even between two sampled points', () => {
  const site = flatSite();
  const a = { x: 210.05 - 10.125, y: 800.05 + 10.125 },
    b = { x: 210.05 + 10.125, y: 800.05 - 10.125 };
  assert.ok(pathLoss(site, c, a, b, []).canReflect);
  site.cars[carIndex(210.05, 800.05)] = 18;
  const samples = [];
  const d = pathLoss(site, c, a, b, samples);
  assert.ok(samples.every((p) => p.car === 0));
  assert.equal(d.canReflect, false);
});

test('the median field samples beside a car and leaves inaccessible cells blank', () => {
  const site = flatSite();
  const source = { x: 830, y: 900 },
    center = { x: 900, y: 900 };
  const raw = (p) => Math.fround(txPower(c, source) - pathLoss(site, c, source, p));
  assert.equal(field(site, c, source, 1)[0], raw(center));
  const k = carIndex(center.x, center.y);
  for (let row = -1; row <= 1; row++) site.cars.fill(18, k + row * 4 * W - 1, k + row * 4 * W + 2);
  const q = clearSpot(site, center, 3);
  assert.ok(parked(site, center) && q && !parked(site, q));
  assert.notEqual(raw(q), raw(center));
  assert.equal(field(site, c, source, 1)[0], raw(q));
  site.cars.fill(18);
  assert.equal(field(site, c, source, 1)[0], -Infinity);
});
