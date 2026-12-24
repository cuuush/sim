import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decay,
  fadeClock,
  hopColor,
  hopGroups,
  hopName,
  hopOverview,
  handheldReach,
  compareReach,
  through,
  trailLength,
} from '../web/hops.mjs';
import { replayClock, replayPlan } from '../web/replay.mjs';

function sample() {
  const events = [
    { from: 0, wave: 0, t: 4, end: 4.2, received: [1, 2] },
    { from: 2, wave: 1, t: 4.3, end: 4.5, received: [3] },
    { from: 3, wave: 2, t: 4.7, end: 4.9, received: [4] },
    { from: 1, wave: 1, t: 4.8, end: 5, received: [5] },
    { from: 4, wave: 0, t: 9, end: 9.2, received: [0], reply: true },
    { from: 3, wave: 2, t: 160, end: 160.2, received: [] },
  ];
  const forward = Array.from({ length: 6 }, () => ({ at: null, receivedTx: -1 }));
  for (let i = 0; i < events.length; i++) {
    if (events[i].reply) continue;
    for (const id of events[i].received)
      Object.assign(forward[id], { at: events[i].end, receivedTx: i, opaque: id < 4 });
  }
  return { events, forward, backward: [{ at: 9.2 }], truncated: true, observationEnd: 170 };
}
const plan = (trial, audience) => replayPlan({ trial, audience, source: 0, users: 5, scenario: true });

test('paired reach compares at equal request time and never matches a replacement by array index', () => {
  const nodes = Array.from({ length: 6 }, () => ({}));
  const original = sample();
  const before = { signal: handheldReach(original, nodes, 5, 0), changes: { hops: '3 hops' } };
  const changed = sample();
  changed.forward[2].at = 5;
  changed.forward[3] = {};
  const moved = [nodes[0], nodes[2], nodes[1], nodes[3], {}, nodes[5]];
  const now = handheldReach(changed, moved, 5, 0);
  const pair = compareReach(before, now, moved, { hops: '1 hop' });
  assert.deepEqual(pair.labels, ['3 hops', '1 hop']);
  assert.deepEqual(
    pair.runs.map((r) => r.total),
    [4, 4],
  );
  assert.deepEqual(
    pair.runs.map((r) => through(r.times, 4.7)),
    [3, 1],
  );
  assert.deepEqual(
    pair.runs.map((r) => through(r.times, 5)),
    [4, 3],
  );
  assert.deepEqual(pair.matched, [undefined, 4.2, 4.2, 4.5, undefined, undefined]);
  assert.equal(now.at.get(nodes[3]), Infinity);
  assert.equal(pair.cutoff, 170);
});

test('hop counts use first physical decodes, including beacons, never the ACK or later sends', () => {
  const trial = sample();
  const groups = hopGroups(trial, 3);
  assert.deepEqual(groups, [[4.2, 4.2], [4.5, 5], [4.9], []]);
  assert.deepEqual(
    groups.map((g) => through(g, 4.1999)),
    [0, 0, 0, 0],
  );
  assert.deepEqual(
    groups.map((g) => through(g, 4.2)),
    [2, 0, 0, 0],
  );
  assert.deepEqual(
    groups.map((g) => through(g, 4.9)),
    [2, 1, 1, 0],
  );
  assert.deepEqual(
    groups.map((g) => through(g, 170)),
    [2, 2, 1, 0],
  );
  assert.deepEqual([hopName(0), hopName(3)], ['Direct', 'Hop 3']);
  assert.equal(new Set(Array.from({ length: 8 }, (_, h) => hopColor(h))).size, 8);
});

test('delivery finishes the compact story before the ACK, later relays and observation cutoff', () => {
  const trial = sample();
  const full = plan(trial, [4]);
  const overview = hopOverview(trial, full, 3);
  const timer = replayClock(overview);
  assert.equal(overview.start, 4);
  assert.equal(overview.duration, 4.9);
  assert.equal(timer.speed, 0.5);
  timer.play(0);
  assert.equal(timer.tick(1000), 4.5);
  assert.equal(timer.tick(1900), 4.9);
  assert.equal(timer.playing, false);
  assert.equal(full.at(timer.time).confirmed, false);
  assert.equal(full.at(9.2).confirmed, true);
  assert.equal(full.duration, 170);
  assert.equal(full.events.length, 6);
  assert.equal(hopOverview(trial, plan(trial, [1, 4, 5]), 3).duration, 5);
  assert.equal(hopOverview(trial, plan(trial, []), 3).duration, 4.9);
});

test('misses finish at the final new radio, direct isolation at packet end and unsent requests immediately', () => {
  const trial = sample();
  trial.forward.push({ at: null, receivedTx: -1 });
  assert.equal(hopOverview(trial, plan(trial, [4, 6]), 3).duration, 5);
  assert.equal(hopOverview(trial, plan(trial, [6]), 3).duration, 5);
  trial.forward = [{}, {}];
  trial.events = [
    { from: 0, wave: 0, t: 4, end: 4.2, received: [] },
    { from: 0, wave: 0, t: 23, end: 23.2, received: [] },
  ];
  const noHit = hopOverview(trial, plan(trial, [1]), 0);
  assert.equal(noHit.duration, 4.2);
  assert.deepEqual(noHit.groups, [[]]);
  trial.observationEnd = 4.1;
  assert.equal(hopOverview(trial, plan(trial, [1]), 0).duration, 4.1);
  trial.events = [];
  const none = hopOverview(trial, plan(trial, [1]), 0);
  assert.equal(none.duration, none.start);
  assert.equal(none.duration, 4.1);
});

test('long floods keep real order, start at half speed, and can be scrubbed backwards across compressed gaps', () => {
  const trial = sample();
  trial.events.push({ from: 4, wave: 3, t: 165, end: 165.2, received: [6] });
  trial.forward.push({ at: 165.2, receivedTx: 6 });
  const full = plan(trial, [1, 6]);
  const short = hopOverview(trial, full, 3);
  assert.equal(short.duration, 165.2);
  const clock = replayClock(short);
  assert.equal(clock.speed, 'auto');
  clock.play(0);
  assert.equal(clock.tick(1000), 4.5);
  assert.ok(short.toView(short.duration) < 16);
  let last = -1;
  for (const t of [4, 4.1, 4.2, 4.7, 4.8, 4.9, 5, 10, 95, 160.2, 165, 165.2]) {
    assert.ok(short.toView(t) > last);
    last = short.toView(t);
    assert.ok(Math.abs(short.fromView(last) - t) < 1e-9);
  }
  clock.tick(16000);
  assert.equal(clock.time, 165.2);
  clock.seek(4.4);
  assert.equal(full.at(clock.time).received, 1);
  assert.equal(full.at(clock.time).forwarders, 1);
  assert.equal(fadeClock(short, 4.4) - fadeClock(short, 4), 4.4 - 4);
  assert.equal(decay(0), 1);
  assert.ok(decay(trailLength / 2) > 0 && decay(trailLength / 2) < 1);
  assert.equal(decay(trailLength), 0);
});
