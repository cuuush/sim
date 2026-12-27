import test from 'node:test';
import assert from 'node:assert/strict';
import { broadcastStudy } from '../scripts/ef_airtime.mjs';
import { interactiveDefaults } from '../web/scene.mjs';
import { auditLoad, simulate } from '../web/network.mjs';
import { positionClock } from '../web/position.mjs';

const cfg = { ...interactiveDefaults, users: 12, beacons: 1 };
const byte = id => id % 255 + 1;

function queued({ id = 1, to = -1, opaque = true, retry = false, minQueue = 1 } = {}) {
  const study = broadcastStudy(cfg, { minQueue });
  const p = { from: 0, limit: 3, to };
  const queue = [{ p, wave: 2, opaque }];
  study.queued(queue, queue[0], id, 2, byte, retry);
  const hear = (from, wave = 2) => study.repeat(queue, p, id, from, wave, byte, true);
  return { study, queue, hear };
}

test('only two additional distinct adequate forwards can suppress an enrolled opaque broadcast', () => {
  const { hear, study } = queued();
  for (const id of [255, 256, 257, 3, 3, 258]) assert.equal(hear(id), false);
  assert.equal(hear(4, 3), false); // fewer hops left
  assert.equal(hear(5, 1), true);
  assert.equal(study.stats.suppressed, 1);
  for (const options of [{ to: 9 }, { opaque: false }, { retry: true }, { id: cfg.users }]) {
    const other = queued(options);
    for (const id of [3, 4, 5]) assert.equal(other.hear(id), false);
  }
});

test('an origin retry disarms the pending entry and a guard checks current occupancy', () => {
  const retry = queued();
  for (const [from, wave] of [[3, 2], [0, 0], [4, 2], [5, 2]]) assert.equal(retry.hear(from, wave), false);
  const { hear, queue } = queued({ minQueue: 4 });
  assert.equal(hear(3), false);
  assert.equal(hear(4), false);
  queue.push({}, {}, {});
  assert.equal(hear(3), false);
  assert.equal(hear(4), true);
  assert.throws(() => broadcastStudy(cfg, { minQueue: 17 }), /depth/);
});

test('a hidden group member can lose its sole bridge, even after two good final-hop repeats', () => {
  // 0 sends to 4. Radios 0–3 can all hear each other, but only 3 reaches 4.
  const c = {
    ...cfg, users: 5, beacons: 0, hops: 1, seed: 5, attendees: 20, gpsSeconds: 0,
    forestPositions: false, privatePositionShare: 0, messagesPerHour: 0,
    probeAt: 5, probeGroup: [4], collectText: true, broadcastAck: false,
  };
  const nodes = Array.from({ length: 5 }, (_, i) => ({
    x: 500 + i, y: 500, group: 0, person: i, beacon: false, nodeNum: 100 + i,
  }));
  const loss = Float32Array.from({ length: 25 }, (_, k) => {
    const i = k % 5, j = Math.floor(k / 5);
    return i === j || ((i === 4 || j === 4) && i + j !== 7) ? Infinity : 95;
  });
  const scans = [{ nodes, loss }];
  const result = experiment => auditLoad(c, scans, { experiment }, 0).trials[0];
  const baseline = result();
  const experiment = broadcastStudy(c);
  const cut = result(experiment);
  const guarded = result(broadcastStudy(c, { minQueue: 4 }));
  assert.equal(baseline.messageHits, 1);
  assert.deepEqual(baseline.events.map(e => e.from), [0, 2, 1, 3]);
  assert.equal(cut.messageHits, 0);
  assert.equal(experiment.stats.lastHop, 1);
  assert.deepEqual(cut.events.map(e => e.from), [0, 2, 1]);
  assert.equal(guarded.messageHits, 1);
  // Even attaching the experimental object to a saved configuration cannot
  // activate it through the simulator's public entry point.
  assert.equal(simulate({ ...c, experiment }, scans, 0, -1, false, true).trials[0].messageHits, 1);
});

test('deferring a fresh location fix leaves the latest sample available to the normal poll', () => {
  const calls = [];
  const clock = positionClock({ ...cfg, forestPositions: false }, {
    squad: true, scale: 1, initial: { x: 500, y: 500 }, primaryPhase: 0, copyPhase: 0,
    send(t, kind) { calls.push([t, kind, clock.point.x]); return true; }, gate() {},
  });
  clock.fix(300, { x: 800, y: 500 }, true);
  clock.tick(305, 15);
  clock.fix(310, { x: 900, y: 500 }, true);
  assert.deepEqual(calls, []);
  clock.tick(315, 14.999);
  assert.deepEqual(calls, [[315, 'privateFix', 900]]);
});
