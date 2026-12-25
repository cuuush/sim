import test from 'node:test';
import assert from 'node:assert/strict';
import { simulate } from '../web/network.mjs';
import { festivalDefaults } from '../web/scene.mjs';
import { modem, presets } from '../web/rf.mjs';
import { retrySeconds } from '../web/reliability.mjs';
import { overlapAudit } from '../scripts/festival_receiver.mjs';

// The two handhelds each originate one text. Only their camp beacon can
// forward it. All three antennas are inside mutual coverage by default.
function fixture(seed, options = {}, secondLoss = 100) {
  const c = {
    ...festivalDefaults,
    seed,
    users: 2,
    beacons: 1,
    hops: 1,
    relay: 0,
    traffic: 0,
    gpsSeconds: 0,
    burst: 100,
    burstWindow: 0,
    omitProbes: true,
    ...options,
  };
  const nodes = [
    { x: 1, y: 1 },
    { x: 2, y: 2 },
    { x: 3, y: 3, beacon: true },
  ];
  const loss = Float32Array.from([Infinity, 100, secondLoss, 100, Infinity, 100, 100, 100, Infinity]);
  return [c, [{ nodes, loss }], 0, -1, false, true];
}

test('a clean RX redraws a pending relay delay only in the timing experiment', () => {
  const radio = modem(festivalDefaults);
  // The new draw can advance OR postpone a timer. With the private channel
  // the camp beacon gets a valid frame without a key to read the payload.
  for (const [seed, oldSlots, newSlots] of [
    [42, 213, 170],
    [45, 78, 220],
  ]) {
    for (const chatSize of [0, 2]) {
      const stock = simulate(...fixture(seed, { chatSize }));
      assert.deepEqual(simulate(...fixture(seed, { chatSize, rxRearm: false })), stock);
      assert.equal(stock.rxRearms, undefined);
      const stress = simulate(...fixture(seed, { chatSize, rxRearm: true }));
      assert.equal(stress.rxRearms, 1);
      const before = stock.load.transmissions;
      const after = stress.load.transmissions;
      assert.deepEqual(before.slice(0, 2), after.slice(0, 2));
      assert.deepEqual(
        after.map((tx) => tx.from),
        [1, 0, 2, 2],
      );
      assert.ok(Math.abs(before[2].t - before[0].end - oldSlots * radio.slot - 4.5 * radio.symbol) < 1e-9);
      assert.ok(Math.abs(after[2].t - after[1].end - newSlots * radio.slot - 4.5 * radio.symbol) < 1e-9);
      assert.ok(after[3].t >= after[2].end);
    }
  }
});

test('an inaudible second sender leaves the first backoff intact', () => {
  const stock = simulate(...fixture(42, {}, Infinity));
  const stress = simulate(...fixture(42, { rxRearm: true }, Infinity));
  assert.equal(stress.rxRearms, 0);
  assert.deepEqual(
    stress.load.transmissions.map((tx) => tx.from),
    [1, 0, 2],
  );
  assert.deepEqual(stress.load, stock.load);
});

test('same-start contenders can only be separated at the selected capture margin', () => {
  const run = (captureDb, difference) =>
    simulate(...fixture(43, { rxRearm: true, captureDb }, 100 + difference));
  assert.deepEqual(run(6, 6), run(undefined, 6));
  for (const db of [3, 6, 9]) {
    const collision = run(db, db - 1);
    assert.equal(collision.rxRearms, 0);
    assert.equal(collision.load.transmissions[0].t, collision.load.transmissions[1].t);
    assert.equal(collision.load.transmissions.length, 2);
    const captured = run(db, db);
    assert.deepEqual(
      captured.load.transmissions.map((tx) => tx.from),
      [1, 0, 2],
    );
    // The two senders cannot receive during their own transmission.
    assert.equal(
      captured.load.messages.reduce((sum, m) => sum + m.reached, 0),
      1,
    );
  }
});

test('an interferer below sensitivity can still prevent capture by the camp receiver', () => {
  const run = (captureDb) => {
    const args = fixture(43, { captureDb, rxRearm: true }, 149);
    args[1][0].loss[5] = 145;
    return simulate(...args).load.transmissions.map((tx) => tx.from);
  };
  // At the camp receiver, -125 dBm clears sensitivity and -129 dBm
  // does not. Only a capture requirement of 4 dB or less allows a relay.
  assert.deepEqual(run(6), [1, 0]);
  assert.deepEqual(run(3), [1, 0, 2]);
});

test('hidden overlap uses the earlier TX snapshot and separates the CAD race', () => {
  const [c, scans] = fixture(42);
  const scan = scans[0];
  scan.loss[1] = 148; // -128 dBm is less than 3 dB below the MF threshold
  const tx = { from: 1, t: 0, end: 0.1 };
  const pair = (t) => overlapAudit(c, scans, { entering: [{ from: 0, t, end: 0.1 }], transmissions: [tx] });
  assert.deepEqual(pair(-0.05), { pairs: 1, early: 0, hidden: 1, near: 1, shared: 1, hidden_starts: 1 });
  assert.deepEqual(pair(-0.001), { pairs: 1, early: 1, hidden: 0, near: 0, shared: 0, hidden_starts: 0 });
  const next = { ...scan, loss: scan.loss.slice() };
  next.loss[1] = 100; // changed at t = 30 s, after the older TX started
  next.loss[5] = 106; // exactly 6 dB apart at the shared receiver
  const moving = overlapAudit(c, [scan, next], {
    entering: [],
    transmissions: [
      { from: 0, t: 29.95, end: 30.1 },
      { from: 1, t: 30.01, end: 30.2 },
      { from: 0, t: 30.2, end: 30.3 },
    ],
  });
  assert.equal(moving.hidden, 1);
  assert.equal(moving.pairs, 1); // touching endpoints never overlap
  assert.equal(moving.shared, 0);
  scan.loss[1] = 100;
  assert.throws(() => pair(-0.05), /passed CAD/);
});

test('EF27 retry timing uses integer milliseconds for every supported modem', () => {
  // RadioInterface.cpp:837–868 uses float C++ intermediates and a uint32_t
  // return. Validate these independently of the continuous waveform clock.
  const float = Math.fround;
  for (const [preset, [sf, khz, code]] of Object.entries(presets)) {
    const radio = modem({ ...festivalDefaults, preset });
    const symbol = float((1 << sf) / (khz * 1000));
    const slots = Math.trunc(7.6 + 4500 * symbol);
    for (let bytes = 24; bytes <= 240; bytes++) {
      const payload = bytes - 2;
      const blocks = Math.ceil((8 * payload - 4 * sf + 44) / (4 * (sf - 2 * (symbol > 0.016))));
      const packet = float(float(20.25 * symbol) + float((8 + blocks * (4 + code)) * symbol));
      const duration = Math.trunc(float(packet * 1000));
      for (const [busy, cw] of [
        [0, 3],
        [12, 4],
        [24, 5],
        [36, 6],
        [48, 7],
        [60, 8],
      ]) {
        const expected = (4500 + 2 * duration + ((1 << cw) + 16 + 32) * slots) / 1000;
        assert.equal(retrySeconds(radio, bytes + 12, true, busy), expected);
        assert.equal(retrySeconds(radio, bytes, false, busy), expected);
      }
    }
  }
});
