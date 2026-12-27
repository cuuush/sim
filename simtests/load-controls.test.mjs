import test from 'node:test';
import assert from 'node:assert/strict';
import { describe, loadMinutes, measureLoad, profileFor, profiles } from '../web/load-controls.mjs';
import { queueRows } from '../web/stress.mjs';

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
  assert.equal(describe({ ...c, departureShare: 15, burst: 0 }), 'Ranch exit · 15% text in 1 min');
  assert.equal(describe({ ...c, departureShare: 15 }), 'Ranch exit · 15% text in 1 min + 200 texts in 60 s');
  assert.equal(profileFor({ ...c, burstWindow: 3 }), 'custom');
  assert.equal(describe(c), 'Walk + 200 texts in 60 s');
  assert.equal(describe({ ...c, ...profiles.all }), 'Walk + 800 texts at once');
});
test('Group chat highlights only the controlled group audience, independent of group size', () => {
  assert.equal(profileFor({ ...c, chatSize: 10 }), 'chat');
  assert.equal(profileFor({ ...c, chatSize: 0 }), 'custom');
  assert.equal(profileFor({ ...c, chatSize: 0, mixedTraffic: true }), 'custom');
  assert.equal(profileFor({ ...c, ...profiles.rush, chatSize: 0 }), 'rush');
});
test('live queue rows use observed drops, while a report without the trace labels the longer window', () => {
  const health = {
    duration: 240,
    network: { 240: { drops: 6, originDrops: 0, relayDrops: 6, pending: 15 } },
    areas: [],
  };
  const r = { load: { health, messages: [], monitors: [] }, queueDrops: 9, sourceDrops: 1, unsent: 2 };
  const totals = measureLoad(c, r).queues;
  assert.deepEqual(queueRows(r), [
    ['Queue drops by 4:00', totals.originDrops + totals.relayDrops],
    ['Origin drops by 4:00', totals.originDrops],
    ['Origin packets waiting at 5:00', 2],
  ]);
  assert.deepEqual(queueRows({ ...r, load: {} }), [
    ['Queue drops by 5:00', 9],
    ['Origin drops by 5:00', 1],
    ['Origin packets waiting at 5:00', 2],
  ]);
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
  const retrying = report([
    { ...text, start: null, reached: 0, dropped: true, retryPending: true },
    { ...text, start: null, reached: 0, dropped: true, queued: true },
  ]);
  assert.equal(retrying.dropped, 0);
  assert.equal(retrying.started, 0);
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

test('Walking follows a full ten minutes with a separate minute for delivery', () => {
  for (const [id, profile] of Object.entries(profiles))
    assert.equal(loadMinutes(profile), id === 'walk' || id === 'gradual' ? 10 : 4);
  const health = { duration: 600, network: { 600: { drops: 12, originDrops: 3 } } };
  assert.deepEqual(queueRows({ load: { health }, unsent: 4 }), [
    ['Queue drops by 10:00', 12],
    ['Origin drops by 10:00', 3],
    ['Origin packets waiting at 11:00', 4],
  ]);
});

test('Gradual is separate from a full stage change even with identical text settings', () => {
  const c = { users: 500, ...profiles.gradual };
  assert.equal(profileFor(c), 'gradual');
  assert.match(describe(c), /Gradual/);
  assert.equal(profileFor({ ...c, ...profiles.walk }), 'walk');
  assert.equal(profileFor({ ...c, ...profiles.rush }), 'rush');
  assert.equal(profileFor({ ...c, burst: 25, burstWindow: 0 }), 'custom');
  assert.equal(profileFor({ ...c, move: false }), 'normal');
});
