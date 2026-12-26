import assert from 'node:assert/strict';
import test from 'node:test';
import { auditLoad, simulate } from '../web/network.mjs';
import { modem } from '../web/rf.mjs';
import { firmwareConfig } from '../web/firmware.mjs';
import { interactiveDefaults } from '../web/scene.mjs';
import { lateCamp } from '../scripts/late_relay.mjs';

// All four radios are in range. With seed 5 the beacon hears two
// rebroadcasts before its own opportunity on the quiet channel.
const nodes = Array.from({ length: 4 }, (_, i) => ({
  x: 500 + i, y: 990, group: 8, person: i, beacon: i === 3,
}));
const loss = Float32Array.from({ length: 16 }, (_, i) => i % 5 ? 100 : Infinity);
const scans = [{ nodes, loss }];
const config = {
  ...firmwareConfig(interactiveDefaults, 'stock'), seed: 5, users: 3, attendees: 3,
  beacons: 1, hops: 1, occupancy: 0, gpsSeconds: 0, traffic: 0, x1Share: 0, probeAt: 75, probeGroup: [],
};
const trial = (c, audit) => auditLoad(c, scans, audit, 0).trials[0];

test('stock late relay waits once from first readable duplicate and honors CAD', () => {
  const normal = trial(config, {});
  assert.equal(normal.forward[3].reason, 'suppressed');
  const late = trial(config, { lateCamp });
  assert.deepEqual(late.events.map(e => e.from), [0, 2, 1, 3]);
  const event = late.events[3], radio = modem(config);
  assert.equal(event.clampedAt, late.events[1].end);
  assert.equal(event.snr, 10);
  assert.ok(Math.abs(event.lateUntil - event.clampedAt - (16 + 256) * radio.slot) < 1e-9);
  assert.ok(Math.abs(event.t - event.lateUntil - 4.5 * radio.symbol) < 1e-9);
  assert.equal(late.queueStats.waiting, 0);
});

test('no change to the initial slot, opaque handling, EF27 or ordinary sends', () => {
  const first = { ...config, seed: 2 };
  assert.equal(trial(first, {}).events[1].from, 3);
  assert.deepEqual(trial(first, { lateCamp }), trial(first, {}));
  const group = { ...config, probeGroup: [1, 2] };
  assert.ok(trial(group, {}).events.some(e => e.from === 3 && e.opaque));
  assert.deepEqual(trial(group, { lateCamp }), trial(group, {}));
  assert.throws(() => trial({ ...config, firmware: 'ef27' }, { lateCamp }), /stock/);
  assert.deepEqual(simulate({ ...config, lateCamp }, scans, 0, -1, false, true).trials[0], trial(config, {}));
});

test('late queue prefers normal packets and evicts an overdue late copy first', () => {
  const ack = { priority: 120, rank: 241, cw: 8 };
  const text = { priority: 100, rank: 201, cw: 3 };
  const normal = { priority: 10, rank: 20 };
  const q = [ack, text, normal];
  lateCamp.clamp(q, 1, 2, 0.016);
  lateCamp.clamp(q, 0, 1, 0.016);
  assert.deepEqual(q, [normal, ack, text]);
  assert.equal(lateCamp.victim(q, 10, 2), -1);
  assert.equal(lateCamp.victim(q, 11, 2), 0);
  assert.equal(lateCamp.victim(q, 120, 2), 2);
  assert.equal(lateCamp.victim(q, 10, 6), 2);
  assert.equal(lateCamp.victim(q, 10, 2.4), 2);
});
