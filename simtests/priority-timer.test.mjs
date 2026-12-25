import test from 'node:test';
import assert from 'node:assert/strict';
import { simulate } from '../web/network.mjs';
import { modem } from '../web/rf.mjs';
import { defaults, random } from '../web/scene.mjs';

// No shared RF paths. Each sender has an idle channel and its own TX timer.
function run(seed, options = {}) {
  const c = {
    ...defaults,
    seed,
    users: 2,
    beacons: 0,
    hops: 0,
    traffic: 0,
    gpsSeconds: 0,
    deviceTelemetry: true,
    burst: 100,
    burstWindow: 0,
    omitProbes: true,
    ...options,
  };
  const nodes = Array.from({ length: c.users }, () => ({ x: 600, y: 900 }));
  const loss = new Float32Array(c.users ** 2).fill(Infinity);
  return simulate(c, [{ nodes, loss }], 0, -1, false, true).load;
}

test('a newly queued priority text can shorten a pending telemetry timer but cannot extend it', () => {
  // Radio 0 has just requested telemetry when its text arrives at t=120.
  // Both seeds draw four initial slots. The replacement draws seven or one.
  const radio = modem(defaults);
  for (const [seed, due, slots] of [
    [24927, 119.98836860060692, 7],
    [210802, 119.96676927432418, 1],
  ]) {
    const { transmissions } = run(seed);
    const local = transmissions.filter((tx) => tx.from === 0);
    assert.deepEqual(
      local.map((tx) => tx.kind),
      ['text', 'telemetry'],
    );
    const expected = Math.min(due + 4 * radio.slot, 120 + slots * radio.slot) + 4.5 * radio.symbol;
    assert.ok(Math.abs(local[0].t - expected) < 1e-9);
    assert.ok(local[1].t >= local[0].end + 4.5 * radio.symbol);
  }
});

test('simultaneous requests keep their seeded order when other events change the heap', () => {
  const users = 16,
    seed = 42;
  const spread = random(seed + 9973);
  const ids = Array.from({ length: users }, (_, i) => i);
  for (let i = 0; i < users; i++) {
    const k = i + Math.floor(spread() * (users - i));
    [ids[k], ids[i]] = [ids[i], ids[k]];
    spread(); // zero-width time offset
  }
  for (const options of [{}, { gpsSeconds: 30 }, { deviceTelemetry: false, traffic: 12 }]) {
    const { messages } = run(seed, { users, ...options });
    const requests = messages.filter((p) => p.burst);
    assert.ok(requests.every((p) => p.born === 120));
    assert.deepEqual(
      requests.map((p) => p.from),
      ids,
    );
  }
});
