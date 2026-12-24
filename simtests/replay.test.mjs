import test from 'node:test';
import assert from 'node:assert/strict';
import { replayPlan } from '../web/replay.mjs';
import { simulate } from '../web/network.mjs';
import { defaults } from '../web/scene.mjs';

test('the actual DM route credits delivery and ACK only at their respective final decode times', () => {
  const config = { ...defaults, seed: 12, users: 2, beacons: 1, traffic: 0, hops: 1, beaconInterval: 10800 };
  const nodes = [
    { x: 200, y: 800 },
    { x: 410, y: 800 },
    { x: 300, y: 800, beacon: true },
  ];
  // Only the camp beacon can carry the message between the two handhelds.
  const loss = Float32Array.of(Infinity, Infinity, 100, Infinity, Infinity, 110, 100, 110, Infinity);
  const { trials } = simulate(config, [{ nodes, loss }], 0, 1, true);
  const trial = trials[0];
  const replay = replayPlan({ trial, users: 2, source: 0, audience: [1] });
  assert.equal(replay.duration, trial.end);
  assert.equal(replay.at(0).index, -1);
  const [send, relay, reply, ack] = trial.events;
  assert.equal(replay.at(send.end).received, 0);
  assert.equal(replay.at(relay.end - 1e-6).received, 0);
  assert.equal(replay.at(relay.end).received, 1);
  assert.equal(replay.at(reply.end).confirmed, false);
  assert.equal(replay.at(ack.end - 1e-6).confirmed, false);
  assert.equal(replay.at(ack.end).confirmed, true);
  assert.equal(replay.at(ack.end).done, true);
  assert.equal(replay.at(send.t).received, 0, 'rewinding removes future decodes');
});

test('audience counts separate handheld recipients, selected friends, and camp beacons', () => {
  const trial = {
    events: [
      { t: 0, end: 1 },
      { t: 2, end: 3 },
    ],
    forward: [null, 1, 1, 3, null, 1, 1].map((at) => ({ at })),
    backward: null,
  };
  const plan = (audience, source = 0) => replayPlan({ trial, users: 6, source, audience });
  const everyone = plan([]).at(3);
  assert.equal(everyone.total, 5);
  assert.equal(everyone.received, 4);
  const group = plan([1, 2, 3, 4]);
  assert.equal(group.at(1).total, 4);
  assert.equal(group.at(1).received, 2);
  assert.equal(group.at(3).received, 3);
  assert.equal(plan([6]).at(1).received, 1);
  assert.equal(plan([4]).at(3).received, 0);
  assert.equal(plan([], 6).at(3).total, 6);
});

function mock(events) {
  const trial = { events, forward: [{ at: null }, { at: null }], backward: null };
  return replayPlan({ trial, users: 2, source: 0 });
}

test('stepping distinguishes tied starts and overlapping packets, including a longer first transmission', () => {
  const replay = mock([
    { t: 1, end: 2 },
    { t: 3, end: 6 },
    { t: 3, end: 4 },
    { t: 4, end: 5 },
  ]);
  assert.equal(replay.at(0).next, 0);
  assert.equal(replay.at(2).active, false);
  assert.equal(replay.at(2).previous, 0);
  assert.equal(replay.at(3, 1).index, 1);
  assert.equal(replay.at(3, 1).next, 2);
  assert.equal(replay.at(3, 2).previous, 1);
  assert.equal(replay.at(3, 2).next, 3);
  assert.equal(replay.at(4).index, 3);
  assert.equal(replay.at(5).index, 1);
  assert.equal(replay.at(5).previous, 3);
  assert.equal(replay.at(5).active, true);
  assert.equal(replay.duration, 6);
  assert.equal(replay.at(9).time, 6);
  assert.equal(replay.at(9).next, -1);
  assert.equal(replay.at(9).previous, 3);
});

test('Auto stretches fast packets and compresses waits with a reversible simulation clock', () => {
  const replay = mock([
    { t: 45, end: 45.05 },
    { t: 45.01, end: 45.03 },
    { t: 105, end: 105.05 },
  ]);
  assert.ok(replay.toView(45) > 0 && replay.toView(45) < 1);
  assert.ok(replay.toView(45.05) - replay.toView(45) >= 1.5);
  assert.ok(replay.toView(replay.duration) < 6);
  for (const time of [0, 20, 45, 45.01, 45.03, 45.05, 70, 105, 105.05]) {
    assert.ok(Math.abs(replay.fromView(replay.toView(time)) - time) < 1e-9);
  }
  assert.equal(replay.fromView(60), replay.duration);
});

test('a queued probe with no transmissions has no artificial waiting period or steps', () => {
  const replay = mock([]);
  assert.equal(replay.duration, 0);
  assert.equal(replay.toView(1), 0);
  assert.equal(replay.fromView(1), 0);
  const result = replay.at(1);
  assert.equal(result.done, true);
  assert.equal(result.active, false);
  assert.equal(result.received, 0);
  assert.equal(result.next, -1);
  assert.equal(result.previous, -1);
});

test('replay names only final misses in the selected audience and keeps beacons distinct', () => {
  const trial = {
    events: [{ t: 1, end: 2 }],
    forward: [null, null, null, 2, null, null].map((at) => ({ at })),
  };
  const all = replayPlan({ trial, users: 5, source: 0 });
  assert.deepEqual(all.missedIds, [1, 2, 4]);
  const group = replayPlan({ trial, users: 5, source: 0, audience: [4, 3] });
  assert.deepEqual(group.missedIds, [4]);
  assert.equal(group.at(1).received, 0);
  assert.equal(group.at(2).received, 1);
  const beacon = replayPlan({ trial, users: 5, source: 0, audience: [5] });
  assert.deepEqual(beacon.missedIds, [5]);
});
