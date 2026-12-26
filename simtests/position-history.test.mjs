import test from 'node:test';
import assert from 'node:assert/strict';
import { firmwareConfig } from '../web/firmware.mjs';
import { simulate } from '../web/network.mjs';
import { positionClock } from '../web/position.mjs';
import { positionFingerprint, publicPositionHistory } from '../web/position-history.mjs';
import { interactiveDefaults } from '../web/scene.mjs';

const stock = { firmware: 'stock', forestPositions: true, localClocks: false };
const ranch = { x: 1194, y: 786 };
const east = { x: 1400, y: 786 };

test('public position history applies only to the stock public opt-in', () => {
  for (const c of [{ firmware: 'stock' }, { firmware: 'ef27', forestPositions: true }, { forestPositions: true }])
    assert.equal(publicPositionHistory(c, [0]), null);
  assert.ok(publicPositionHistory(stock, [0]));
});

test('receiver fingerprints retain the 15-bit cell, including negative longitude edges', () => {
  // E7 (435223665,-863653248) at Ranch. Longitude crosses -863633408
  // between map x=1300 and 1301, latitude high bits unchanged.
  assert.equal(positionFingerprint(ranch), 0x82);
  assert.equal(positionFingerprint({ x: 1300, y: 786 }), 0x82);
  assert.equal(positionFingerprint({ x: 1301, y: 786 }), 0x83);
  assert.equal(positionFingerprint({ x: 1194, y: 1750 }), 0x72);
});

test('a delayed public position carries its original fix across a GPS change', () => {
  const pending = [];
  const clock = positionClock(stock, {
    squad: false, scale: 1, primaryPhase: 0, initial: ranch,
    send(t, kind) {
      pending.push([t, kind, positionFingerprint(clock.point)]);
      return true;
    },
    gate() {},
  });
  clock.fix(240, east);
  clock.fix(241, ranch);
  assert.deepEqual(pending, [[240, 'position', 0x83]]);
  assert.equal(positionFingerprint(clock.point), 0x82);
});

test('each receiver remembers only the last admitted cell per original sender', () => {
  const history = publicPositionHistory(stock, [0, 0, 0, 0]);
  assert.equal(history.drop(2, 0, 0x82, 0), false);
  assert.equal(history.drop(2, 0, 0x82, 1), true);
  assert.equal(history.drop(3, 0, 0x82, 2), false); // receiver 3 missed first update
  assert.equal(history.drop(2, 1, 0x82, 3), false);
  assert.equal(history.drop(2, 0, 0x83, 4), false); // movement
  assert.equal(history.drop(2, 0, 0x82, 5), false); // return
  assert.equal(history.drop(2, 0, 0x82, 6), true);
});

test('the six-hour window follows local uptime ticks and does not slide on drops', () => {
  const history = publicPositionHistory(stock, [0, 0, 30000]);
  // Warm-up starts at t=-60. Receiver 2 ticks 30 s earlier than 1.
  for (const receiver of [1, 2]) {
    assert.equal(history.drop(receiver, 0, 0x82, 1), false);
    assert.equal(history.drop(receiver, 0, 0x82, 21509.999), true);
  }
  assert.equal(history.drop(2, 0, 0x82, 21510), false);
  assert.equal(history.drop(1, 0, 0x82, 21539.999), true);
  assert.equal(history.drop(1, 0, 0x82, 21540), false);
  assert.equal(history.drop(1, 0, 0x82, 21540 + 256 * 360), false);
});

test('a full nRF52840 table evicts the first oldest position, ignoring dropped repeats', () => {
  const history = publicPositionHistory(stock, new Uint32Array(252));
  for (let i = 0; i < 250; i++) assert.equal(history.drop(251, i, 0x82, 0), false);
  assert.equal(history.drop(251, 0, 0x83, 360), false); // slot 0 refreshed
  assert.equal(history.drop(251, 1, 0x82, 361), true); // slot 1 still oldest
  assert.equal(history.drop(251, 250, 0x82, 362), false);
  assert.equal(history.drop(251, 0, 0x83, 363), true);
  assert.equal(history.drop(251, 2, 0x82, 364), true);
  assert.equal(history.drop(251, 1, 0x82, 365), false);
});

test('a stock relay suppresses a return to Ranch only if its last decoded fix was there', () => {
  // Seed 665 sends from Ranch during warm-up, then from the eastern
  // cell in minute 4 and back at Ranch in minute 9. Only the last two
  // offers appear in the ten-minute trace. Block specific RF paths
  // without changing the walk, sender clock, or final link.
  const c = {
    ...firmwareConfig(interactiveDefaults, 'stock'),
    users: 2, seed: 665, beacons: 0, hops: 1, traffic: 0, gpsSeconds: 5,
    squadShare: 0, move: true, omitProbes: true, loadMinutes: 10, forestPositions: true,
  };
  function transmissions(...blockedMinutes) {
    const scans = Array.from({ length: 11 }, (_, minute) => {
      const loss = blockedMinutes.includes(minute) ? Infinity : 90;
      return {
        nodes: [minute >= 2 && minute <= 5 ? east : ranch, { x: 1198, y: 786 }],
        loss: Float32Array.from([Infinity, loss, loss, Infinity]),
      };
    });
    return simulate(c, scans, 0, -1, false, true).load.transmissions
      .filter((tx) => tx.kind === 'position')
      .map((tx) => [tx.from, tx.wave]);
  }
  const origin = [0, 0], relay = [1, 1];
  assert.deepEqual(transmissions(), [origin, relay, origin, relay]);
  assert.deepEqual(transmissions(4), [origin, origin]); // missed departure, return looks unchanged
  assert.deepEqual(transmissions(0, 4), [origin, origin, relay]); // first fix heard on return
});
