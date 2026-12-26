import test from 'node:test';
import assert from 'node:assert/strict';
import {
  broadcastStatus,
  replayClock,
  replayPlan,
  scenarioProgress,
} from '../web/replay.mjs';
import { simulate } from '../web/network.mjs';
import { defaults } from '../web/scene.mjs';

function groupFixture(arrivals, scenario, extra = {}) {
  const trial = {
    events: [
      { t: 1, end: 1.2, from: 0, wave: 0 },
      { t: 2, end: 2.2, from: 3, wave: 1 },
      { t: 387.8, end: 388, from: 4, wave: 2 },
      { t: 4000, end: 4000.2, from: 5, wave: 3 },
    ],
    forward: [null, ...arrivals, 1.2, 2.2, 388].map((at) => ({ at })),
    ...extra,
  };
  const options = { trial, users: 6, source: 0, audience: [1, 2], group: true, scenario };
  return replayPlan(options);
}

test('custom and scenario group timelines keep every relay on the same axis after delivery', () => {
  for (const scenario of [false, true]) {
    const replay = groupFixture([1.2, 2.2], scenario);
    assert.equal(replay.speed, 0.5);
    assert.equal(replay.at(2).received, 1);
    assert.equal(replay.at(2.2).received, 2);
    assert.equal(replay.at(2.2).done, false);
    assert.equal(replay.at(2.2).next, 2);
    assert.equal(replay.duration, 4000.2);
    assert.equal(replay.at(4000).index, 3);
    assert.equal(replay.events.length, 4);
    assert.equal(replay.later, 2);
    assert.equal(replay.last, 3);
    assert.equal(replay.at(4000.2).done, true);
  }
});

test('real-time, half speed and explicit Auto all keep late friends and the final copy', () => {
  const replay = groupFixture([1.2, 388], true);
  assert.equal(replay.lastArrival, 388);
  assert.equal(replay.later, 1);
  assert.equal(replay.at(387.999).received, 1);
  assert.equal(replay.at(388).received, 2);
  for (const t of [0, 0.9, 1, 1.3, 2.2, 3, 29, 387.9, 388, 2000, 4000.2])
    assert.ok(Math.abs(replay.fromView(replay.toView(t)) - t) < 1e-8);
  const clock = replayClock(replay);
  clock.seek(1);
  clock.play(0);
  assert.equal(clock.tick(2000), 2);
  assert.equal(clock.tick(17000), 9.5);
  clock.rate(1, 18000);
  clock.seek(1);
  clock.play(18000);
  assert.equal(clock.tick(28000), 11);
  clock.rate('auto', 28000);
  assert.equal(clock.tick(48000), 4000.2);
  assert.equal(clock.playing, false);
});

test('a partial or missed group retains all copies, with a real cutoff kept distinct', () => {
  const partial = groupFixture([1.2, null], false);
  assert.equal(partial.duration, 4000.2);
  assert.equal(partial.at(1.2).received, 1);
  assert.deepEqual(partial.missedIds, [2]);
  const missed = groupFixture([null, null], true);
  assert.equal(missed.duration, 4000.2);
  assert.equal(missed.at(2.2).received, 0);
  assert.equal(missed.lastArrival, undefined);
  assert.equal(missed.later, 0);
  assert.deepEqual(missed.missedIds, [1, 2]);
  const pending = groupFixture([1.2, null], false, { truncated: true, observationEnd: 90 });
  assert.equal(pending.duration, 90);
  assert.equal(pending.at(89).done, false);
  assert.deepEqual(pending.missedIds, []);
  const unsent = groupFixture([null, null], false, { events: [], truncated: true, observationEnd: 100 });
  assert.equal(unsent.at(100).received, 0);
});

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

function mock(events, scenario = false) {
  const trial = { events, forward: [{ at: null }, { at: null }], backward: null };
  return replayPlan({ trial, users: 2, source: 0, scenario });
}

test('a scenario follows the recipient through the forwarding tail and waits for an observed confirmation', () => {
  const trial = {
    events: [
      { from: 0, t: 1, end: 1.5 },
      { from: 1, t: 2, end: 2.5, reply: true },
      { from: 2, t: 30, end: 31, wave: 1 },
    ],
    forward: [null, 1.5, 1.5].map((at) => ({ at })),
    backward: [{ at: 2.5 }],
  };
  const options = { trial, users: 3, source: 0, audience: [1], scenario: true };
  const plan = replayPlan(options);
  const readout = (t) => scenarioProgress(plan.at(t), options, true);
  assert.equal(plan.start, 0);
  assert.equal(readout(1), 'Sending');
  assert.equal(readout(1.2), 'Sending');
  assert.equal(readout(1.5), 'Delivered in 1.5 s');
  assert.equal(readout(2.5), 'Delivery confirmed');
  assert.equal(readout(30.5), 'Delivery confirmed');
  assert.equal(plan.at(2.5).done, false);
  assert.equal(plan.duration, 31);

  trial.backward[0].at = null;
  const noAck = replayPlan(options);
  assert.equal(noAck.at(1.5).done, false);
  assert.equal(scenarioProgress(noAck.at(31), options, true), 'Delivered · No confirmation');
  const liveEnd = { ...noAck.at(31), overview: true };
  assert.equal(scenarioProgress(liveEnd, options, true), 'Delivered · No confirmation');
  assert.equal(scenarioProgress(noAck.at(31), options, false), 'Delivered in 1.5 s');
  trial.truncated = true;
  assert.equal(scenarioProgress(liveEnd, options, true), 'Delivered · No ACK by cutoff');
});

test('partial groups stay open and progress counts only recipients reached by that point', () => {
  const trial = {
    events: [
      { t: 0, end: 1 },
      { t: 2, end: 3 },
      { t: 40, end: 41 },
    ],
    forward: [null, 1, 3, null].map((at) => ({ at })),
  };
  const options = { trial, users: 4, source: 0, audience: [1, 2, 3] };
  const plan = replayPlan(options);
  assert.equal(scenarioProgress(plan.at(1), options, false), '1 of 3 friends reached');
  assert.equal(scenarioProgress(plan.at(41), options, false), '2 of 3 friends reached');
  assert.equal(plan.lastArrival, 3);
  assert.equal(scenarioProgress(plan.at(41), { trial }, false), '2 of 3 radios reached');
  trial.forward[3].at = 3;
  assert.equal(replayPlan(options).at(3).done, false);
  trial.truncated = true;
  trial.observationEnd = 2.9;
  const cutoff = replayPlan(options);
  assert.equal(cutoff.lastArrival, 1);
  assert.equal(scenarioProgress(cutoff.at(2.9), options, false), '1 of 3 by time limit');
});

test('a pending DM shows how many radios forwarded it even during silent intervals', () => {
  const trial = {
    events: [
      { from: 0, t: 2, end: 2.2 },
      { from: 2, t: 3, end: 3.2, wave: 1 },
      { from: 2, t: 4, end: 4.2, wave: 1 },
      { from: 3, t: 5, end: 5.2, wave: 2 },
    ],
    forward: [{}, {}, { at: 2.2 }, { at: 3.2 }],
  };
  const options = { trial, users: 4, source: 0, audience: [1], scenario: true };
  const plan = replayPlan(options);
  const readout = (t) => scenarioProgress(plan.at(t), options, true);
  assert.equal(readout(2.5), 'Waiting for delivery');
  assert.equal(readout(3), '1 radio forwarded it');
  assert.equal(readout(4.9), '1 radio forwarded it');
  assert.equal(readout(5), '2 radios forwarded it');
  assert.equal(readout(5.2), 'Not delivered');
});

test('a rejected or evicted request can have a full replay without inventing radio activity', () => {
  const trial = {
    events: [], forward: [{ reason: 'evicted' }, {}],
    removals: [{ t: 1, reason: 'rejected', queuedAt: null }, { t: 333, reason: 'evicted', queuedAt: 3 }],
  };
  const plan = replayPlan({ trial, users: 2, source: 0, scenario: true });
  assert.equal(plan.start, 0);
  assert.equal(plan.duration, 333);
  assert.equal(plan.lastTX, 0);
  assert.equal(plan.at(1).queued, 0);
  assert.equal(plan.at(5).queued, 1);
  assert.equal(plan.at(332).active, false);
  assert.equal(plan.at(333).queued, 0);
  assert.equal(plan.at(333).done, true);
});

test('full scenarios begin at zero at half speed, preserving queue time, airtime and delivery', () => {
  const trial = {
    events: [
      { from: 0, t: 0.5, end: 1 },
      { from: 1, wave: 1, t: 1.5, end: 2 },
    ],
    forward: [{ at: null }, { at: 1 }],
    backward: null,
  };
  const replay = replayPlan({ trial, users: 2, source: 0, scenario: true });
  const timer = replayClock(replay);
  assert.equal(replay.start, 0);
  assert.equal(replay.duration, 2);
  assert.equal(timer.speed, 0.5);
  assert.equal(replay.at(timer.time).index, -1);
  assert.equal(replay.at(timer.time).active, false);
  assert.equal(replay.at(timer.time).next, 0);
  assert.equal(replay.at(timer.time).received, 0);
  timer.play(0);
  assert.equal(timer.tick(500), 0.25);
  timer.pause(1000);
  assert.equal(timer.time, 0.5);
  assert.equal(replay.at(timer.time).active, true);
  timer.play(3000);
  assert.equal(replay.at(timer.tick(3999)).received, 0);
  assert.equal(replay.at(timer.tick(4000)).received, 1);
  assert.equal(replay.at(timer.tick(7000)).forwarders, 1);
  assert.equal(replay.at(timer.tick(9000)).done, true);
  timer.play(9500);
  assert.equal(timer.time, replay.start);
  timer.rate(1, 9500);
  assert.equal(timer.tick(10250), 0.75);
  timer.rate('auto', 10250);
  assert.equal(replay.toView(replay.start), 0);
  assert.equal(replay.fromView(0), replay.start);
  assert.ok(Math.abs(timer.tick(10350) - replay.fromView(replay.toView(0.75) + 0.1)) < 1e-9);
  timer.seek(0);
  assert.equal(timer.time, replay.start);
  assert.equal(timer.playing, false);
});

test('a scenario without a transmission keeps any actual queue wait through cutoff', () => {
  for (const cutoff of [0, 170]) {
    const trial = {
      events: [],
      forward: [{ reason: 'queued' }, {}],
      truncated: !!cutoff,
      observationEnd: cutoff,
    };
    const replay = replayPlan({ trial, users: 2, source: 0, scenario: true });
    const timer = replayClock(replay);
    assert.equal(replay.start, 0);
    assert.equal(replay.duration, cutoff);
    assert.equal(replay.at(timer.time).done, !cutoff);
    assert.equal(replay.at(timer.time).received, 0);
    assert.equal(replay.at(timer.time).active, false);
    assert.equal(replay.fromView(replay.toView(cutoff)), cutoff);
  }
});

test('an unsent request remains queued over the measured observation window, including in Auto', () => {
  const trial = {
    truncated: true,
    observationEnd: 170,
    events: [],
    forward: [{ reason: 'queued' }, { at: null }],
  };
  const replay = replayPlan({ trial, users: 2, source: 0 });
  assert.equal(replay.duration, 170);
  assert.equal(replay.at(0).done, false);
  assert.equal(replay.at(169.999).active, false);
  assert.equal(replay.at(169.999).index, -1);
  assert.equal(replay.at(170).done, true);
  assert.equal(replay.at(170).received, 0);
  assert.deepEqual(replay.missedIds, []);
  assert.equal(broadcastStatus(trial), 'No send before cutoff');
  const timer = replayClock(replay);
  timer.rate(1, 0);
  timer.play(0);
  assert.equal(timer.tick(13000), 13);
  timer.rate('auto', 13000);
  assert.equal(timer.tick(14000), 170);
  assert.equal(timer.playing, false);
  assert.equal(replay.fromView(replay.toView(85)), 85);
});

test('a pending reply continues after the last send and keeps the earlier delivery visible', () => {
  const trial = {
    truncated: true,
    observationEnd: 30,
    events: [{ from: 0, t: 1, end: 1.2 }],
    forward: [{ at: null }, { at: 1.2 }],
    backward: [{ at: null }],
  };
  const replay = replayPlan({ trial, users: 2, source: 0 });
  assert.equal(replay.at(5).active, false);
  assert.equal(replay.at(5).next, -1);
  assert.equal(replay.at(5).previous, 0);
  assert.equal(replay.at(5).done, false);
  assert.equal(replay.at(30).done, true);
  assert.equal(replay.at(30).lastArrival, 1.2);
  assert.equal(replay.at(30).confirmed, false);
  assert.equal(replay.at(30).index, 0);
  assert.ok(Math.abs(replay.fromView(replay.toView(10)) - 10) < 1e-9);
  trial.truncated = false;
  assert.equal(replayPlan({ trial, users: 2, source: 0 }).duration, 1.2);
});

test('an in-flight send stops at cutoff and cannot credit a decode beyond the recorded interval', () => {
  const trial = {
    truncated: true,
    observationEnd: 5,
    events: [{ from: 0, t: 4, end: 6 }],
    forward: [{ at: null }, { at: 6 }],
  };
  const replay = replayPlan({ trial, users: 2, source: 0 });
  assert.equal(replay.duration, 5);
  assert.equal(replay.at(6).time, 5);
  assert.equal(replay.at(6).active, true);
  assert.equal(replay.at(6).received, 0);
  assert.equal(replay.lastArrival, undefined);
  assert.equal(replay.fromView(100), 5);
  assert.equal(trial.events[0].end, 6, 'original airtime remains unchanged');
});

test('manual transmissions start at ½×, 1× respects quiet gaps and overlapping packets', () => {
  const replay = mock([
    { t: 10, end: 10.2 },
    { t: 10.01, end: 10.21 },
    { t: 190, end: 190.2 },
  ]);
  const timer = replayClock(replay);
  assert.equal(timer.speed, 0.5);
  timer.rate(1, 20);
  timer.play(20);
  assert.equal(timer.speed, 1);
  assert.equal(timer.tick(9020), 9);
  assert.equal(replay.at(timer.time).index, -1);
  assert.equal(timer.tick(10070), 10.05);
  assert.equal(replay.at(timer.time).index, 1);
  assert.equal(timer.tick(169020), 169);
  assert.equal(timer.playing, true);
  assert.equal(timer.tick(190220), replay.duration);
  assert.equal(timer.playing, false);
});

test('replay pause and rate changes account for time since the last frame at the previous speed', () => {
  const replay = mock([{ t: 90, end: 91 }]);
  const timer = replayClock(replay);
  timer.rate(1, 100);
  timer.play(100);
  timer.tick(180);
  timer.rate(0.25, 500);
  assert.equal(timer.time, 0.4);
  timer.pause(900);
  assert.equal(timer.time, 0.5);
  timer.rate('auto', 2000);
  assert.equal(timer.time, 0.5);
  timer.play(3000);
  timer.rate(1, 3300);
  const autoTime = replay.fromView(replay.toView(0.5) + 0.3);
  assert.equal(timer.time, autoTime);
  assert.equal(timer.tick(3700), autoTime + 0.4);
  timer.seek(90.5);
  assert.equal(timer.tick(6000), 90.5);
});

test('background time is excluded whether hidden during playback, preloading or paused', () => {
  const timer = replayClock(mock([{ t: 10, end: 11 }]));
  timer.rate(1, 0);
  timer.setHidden(true, 0);
  timer.play(100);
  assert.equal(timer.tick(50000), 0);
  timer.setHidden(false, 60000);
  assert.equal(timer.tick(61000), 1);
  timer.setHidden(true, 61500);
  timer.setHidden(false, 120000);
  assert.equal(timer.tick(120500), 2);
  timer.pause(120600);
  timer.setHidden(true, 120700);
  timer.setHidden(false, 400000);
  assert.equal(timer.playing, false);
  assert.equal(timer.time, 2.1);
});

test('visible delivery time and unique forwarding radios track the playhead independently of ACKs and retries', () => {
  const trial = {
    events: [
      { from: 0, t: 0, end: 1 },
      { from: 2, t: 2, end: 3, wave: 1 },
      { from: 3, t: 2, end: 3, wave: 1 },
      { from: 0, t: 5, end: 6, retry: true },
      { from: 2, t: 7, end: 8, wave: 1 },
      { from: 4, t: 9, end: 10, wave: 1, reply: true },
      { from: 4, t: 30, end: 31, wave: 1 },
    ],
    forward: [null, 3, 1, 1, 8].map((at) => ({ at })),
    backward: [{ at: 10 }],
  };
  const replay = replayPlan({ trial, users: 5, source: 0, audience: [1] });
  assert.equal(replay.at(1).forwarders, 0);
  assert.equal(replay.at(2).forwarders, 2);
  assert.equal(replay.at(2).lastArrival, undefined);
  assert.equal(replay.at(3).lastArrival, 3);
  assert.equal(replay.at(9).confirmed, false);
  assert.equal(replay.at(10).confirmed, true);
  assert.equal(replay.at(10).forwarders, 2);
  assert.equal(replay.at(31).forwarders, 3);
  assert.equal(replay.at(31).lastArrival, 3);
  assert.equal(replay.at(0).lastArrival, undefined);
});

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

test('an eviction after the final TX stays visible and never becomes a transmission', () => {
  const trial = {
    events: [
      { t: 1, end: 1.2, from: 0, wave: 0, queuedAt: 0 },
      { t: 120, end: 120.2, from: 2, wave: 1, queuedAt: 1.2 },
    ],
    removals: [
      { t: 1.2, reason: 'rejected', queuedAt: null },
      { t: 4032, reason: 'evicted', queuedAt: 1.2 },
    ],
    forward: [{}, { at: 1.2 }, { at: 1.2 }],
  };
  const replay = replayPlan({ trial, users: 3, source: 0, audience: [1], group: true });
  assert.equal(replay.events.length, 2);
  assert.equal(replay.lastArrival, 1.2);
  assert.equal(replay.lastTX, 120.2);
  assert.equal(replay.duration, 4032);
  for (const [t, waiting] of [[0, 1], [1.2, 2], [120, 1], [4032, 0], [2000, 1], [1, 0]]) {
    assert.equal(replay.at(t).queued, waiting);
    assert.equal(replay.at(t).done, t === 4032);
  }
  assert.equal(replay.at(2000).active, false);
  assert.equal(replay.at(2000).received, 1);
  assert.equal(replay.at(2000).next, -1);
  assert.equal(replay.fromView(replay.toView(4032)), 4032);
});
