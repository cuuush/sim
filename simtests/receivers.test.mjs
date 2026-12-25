import test from 'node:test';
import assert from 'node:assert/strict';
import { receivers, sensitivities } from '../web/receivers.mjs';
import { decoder, receptionFailure } from '../web/reception.mjs';
import { festivalDefaults as defaults } from '../web/scene.mjs';
import { modem, presets } from '../web/rf.mjs';
import { deviceOrder } from '../web/energy.mjs';
import { simulate } from '../web/network.mjs';

test('Semtech typical sensitivities follow preset, stable fleet IDs and local noise', () => {
  const expected = {
    ShortTurbo: [-121, -122],
    ShortFast: [-124, -124.5],
    ShortSlow: [-126.8, -127.5],
    MediumTurbo: [-126.2, -127.5],
    MediumFast: [-129.6, -130],
    MediumSlow: [-132.4, -133],
    LongTurbo: [-131.4, -133],
    LongFast: [-135.2, -135.5],
    LongModerate: [-138.2, -138.5],
    LongSlow: [-141, -141.5],
  };
  assert.deepEqual(Object.keys(expected).sort(), Object.keys(presets).sort());
  const ids = deviceOrder(defaults.users, defaults.seed);
  for (const [preset, [old, upgraded]] of Object.entries(expected)) {
    for (const extraNoise of [0, 5]) {
      const c = { ...defaults, preset, extraNoise };
      const hardware = receivers(c);
      assert.equal(hardware.count, 250);
      assert.equal(hardware.levels[ids[249]], upgraded + extraNoise);
      assert.equal(hardware.levels[ids[250]], old + extraNoise);
      assert.equal(hardware.reference, old + extraNoise);
      assert.equal(hardware.levels[500], modem(c).threshold);
      assert.equal(hardware.model(ids[0]), 'X1');
      assert.equal(hardware.model(500), 'Camp');
      assert.equal(sensitivities({ ...c, x1Share: 100 }).reference, upgraded + extraNoise);
    }
  }
});

test('a marginal frame can reach an X1 but fail the reverse direction', () => {
  const c = { ...defaults, users: 2, beacons: 0, hops: 0, probeAt: 10, preset: 'MediumTurbo' };
  const nodes = [
    { x: 100, y: 100 },
    { x: 200, y: 100 },
  ];
  const budget = c.power + 127;
  const scan = { nodes, loss: new Float32Array([Infinity, budget, budget, Infinity]) };
  const [x1, older] = deviceOrder(2, c.seed);
  const send = (from, to) => simulate(c, [scan], from, to, false, false, true).trials[0].forward[to];
  assert.ok(send(older, x1).at > 0);
  assert.equal(send(x1, older).reason, 'weak');
});

// Symbol duration is one test unit. Change the active set only after
// advancing all receivers through the interval with the prior membership.
function receive(...signals) {
  const d = decoder(5, 1, (f, i) => (i === f.from ? -Infinity : f.power));
  const frames = signals.map(([power, t, end, from, audible = true]) => ({
    power,
    from,
    t,
    end,
    audible: audible ? [0] : [],
    diagnostics: true,
  }));
  const active = new Set(),
    results = [];
  for (const now of [...new Set(frames.flatMap((f) => [f.t, f.end]))].sort((a, b) => a - b)) {
    d.advance(active, now);
    for (const [k, f] of frames.entries()) {
      if (f.end === now) {
        results[k] = { reason: receptionFailure(f, 0), evidence: f.rx?.evidence[0] };
        active.delete(f);
        d.release(f);
      }
      if (f.t === now) active.add(f);
    }
  }
  return results;
}
test('capture sums simultaneous mW, even below sensitivity, without combining adjacent frames', () => {
  const main = [-80, 0, 60, 1];
  assert.equal(receive(main, [-86, 0, 30, 2])[0].reason, '');
  assert.equal(receive(main, [-87, 0, 20, 2], [-87, 20, 40, 3])[0].reason, '');
  const [rx] = receive(main, [-87, 0, 30, 2], [-87, 0, 30, 3]);
  assert.equal(rx.reason, 'collision');
  assert.ok(rx.evidence.aggregateOnly);
  assert.equal(rx.evidence.count, 2);
  assert.ok(Math.abs(rx.evidence.combined + 83.9897) < 0.0001);
  const [weak] = receive([-129, 0, 60, 1], [-136, 14, 36, 2, false], [-136, 21, 45, 3, false]);
  assert.equal(weak.reason, 'collision');
  assert.equal(weak.evidence.afterLock, true);
});
test('a decoder cannot switch after five symbols, can acquire late, and is half-duplex', () => {
  const early = [-91, 0, 30, 1];
  assert.equal(receive(early, [-70, 4.99, 48, 2])[1].reason, '');
  const [first, second] = receive(early, [-70, 5, 48, 2]);
  assert.equal(first.reason, 'collision');
  assert.equal(second.reason, 'locked');
  assert.equal(second.evidence.blocker, 1);
  assert.equal(receive(early, [-91, 0, 11, 2])[0].reason, '');
  assert.equal(receive(early, [-91, 0, 11.01, 2])[0].reason, 'collision');
  assert.equal(receive(early, [-180, 16, 17, 0])[0].reason, 'halfDuplex');
  assert.equal(receive(early, [-80, 30, 60, 2])[1].reason, '');
});
