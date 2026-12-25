import test from 'node:test';
import assert from 'node:assert/strict';
import { energyDefaults, fleet } from '../web/energy.mjs';

const config = { ...energyDefaults, users: 2, seed: 42 };
function near(value, expected) {
  assert.ok(Math.abs(value - expected) < 1e-9, `${value} differs from ${expected}`);
}

test('the 50/50 fleet includes GPS and uses the mean of the two middle lifetimes', () => {
  const r = fleet(config, new Float64Array([0, 0, 240, 240]), 240);
  const old = (700 * 0.85) / (12.05 + (53.26 * 5) / 120);
  const x1 = (1100 * 0.85) / (8.55 + (15.796 * 15) / 120);
  near(r.oldLife, old);
  near(r.newLife, x1);
  near(r.life, (old + x1) / 2);
  near(r.life10, old);
  assert.equal(r.below48, 1);
  assert.deepEqual([r.oldCount, r.newCount], [1, 1]);
});

test('GPS off uses the two US915 currents for listening and TX in proportion to airtime', () => {
  const c = { ...config, gpsSeconds: 0, users: 3 };
  const t = [60, 0, 240];
  const old = fleet({ ...c, x1Share: 0 }, t, 240);
  near(old.life, 595 / (12.05 * 0.75 + 148.53 * 0.25));
  near(old.life10, 595 / 148.53);
  assert.equal(old.newLife, null);
  assert.equal(old.below48, 2);
  const x1 = fleet({ ...c, x1Share: 100 }, t, 240);
  near(x1.life, 935 / (8.55 * 0.75 + 123 * 0.25));
  near(x1.life10, 935 / 123);
  assert.equal(x1.oldLife, null);
  assert.equal(x1.below48, 2);
});

test('GPS cannot acquire for more than the whole observation interval', () => {
  const r = fleet({ ...config, gpsSeconds: 1 }, [0, 0], 240);
  near(r.oldLife, 595 / (12.05 + 53.26));
  near(r.newLife, 935 / (8.55 + 15.796));
});

test('fleet shares round to an exact number and the seed assigns models independently of camp radios', () => {
  const c = { ...config, users: 501, x1Share: 37 };
  const t = Float64Array.from({ length: c.users }, (_, i) => i / 5);
  const r = fleet(c, t, 240);
  assert.deepEqual([r.oldCount, r.newCount], [316, 185]);
  assert.deepEqual(r, fleet(c, [...t, 240, 20, 120], 240));
  assert.notDeepEqual(r, fleet({ ...c, seed: 43 }, t, 240));
  assert.equal(fleet({ ...config, users: 500 }, Array(500).fill(0), 240).newCount, 250);
});

test('runtime quantiles use individual devices and the 48 h threshold is strict', () => {
  const c = { ...config, gpsSeconds: 0, users: 12, x1Share: 0, battery: 960, idle: 17, tx: 28 };
  const r = fleet(
    c,
    Array.from({ length: 12 }, (_, i) => i),
    11,
  );
  near(r.life10, 816 / 27);
  near(r.life, (816 / 22 + 816 / 23) / 2);
  near(r.oldLife, r.life);
  assert.equal(r.below48, 11);
});

test('missing airtime or an empty observation window cannot yield a battery prediction', () => {
  assert.throws(() => fleet(config, [1], 240), RangeError);
  assert.throws(() => fleet(config, [0, 0], 0), RangeError);
});
