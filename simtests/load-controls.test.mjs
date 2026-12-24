import test from 'node:test';
import assert from 'node:assert/strict';
import { describe, measureLoad, profileFor, profiles } from '../web/load-controls.mjs';

const c = { users: 800, beacons: 5, mast: 3, ...profiles.chat };
const report = (messages) =>
  measureLoad(c, {
    load: {
      messages,
      monitors: [
        { name: 'Ranch', busy: [0, 70] },
        { name: 'Honeycomb', busy: [90, 30] },
      ],
    },
  });
test('traffic profiles distinguish offered times and demand from a stage departure', () => {
  for (const [id, profile] of Object.entries(profiles)) assert.equal(profileFor(profile), id);
  assert.equal(profileFor({ ...c, departureShare: 0.2 }), 'custom');
  assert.equal(profileFor({ ...c, burstWindow: 3 }), 'custom');
  assert.equal(describe(c), 'Walk + 200 texts in 60 s');
  assert.equal(describe({ ...c, ...profiles.all }), 'Walk + 800 texts at once');
});
test('traffic score includes queued chat requests in reach but not in source waits', () => {
  const text = { kind: 'text', burst: true, born: 120, reached: 799, start: 180 };
  const score = report([
    text,
    { ...text, start: null, reached: 0 },
    { ...text, burst: false },
    { ...text, kind: 'dm' },
  ]);
  assert.equal(score.reach, 50);
  assert.equal(score.attempted, 2);
  assert.equal(score.started, 1);
  assert.equal(score.within, 1);
  assert.equal(score.p95, 60);
  assert.equal(score.peak, 90);
  assert.equal(score.at, 'Honeycomb');
  assert.equal(score.index, 1);
  assert.equal(score.end, 1);
  const dropped = report([{ ...text, start: null, reached: 0, dropped: true }]);
  assert.equal(dropped.dropped, 1);
  assert.equal(dropped.started, 0);
});
test('no requests, no starts and zero delivery remain distinguishable', () => {
  const empty = report([]);
  assert.equal(empty.reach, null);
  assert.equal(empty.p95, null);
  const queued = report([{ kind: 'text', born: 100, start: null, reached: 0 }]);
  assert.equal(queued.burst, 0);
  assert.equal(queued.reach, 0);
  assert.equal(queued.p95, null);
});
