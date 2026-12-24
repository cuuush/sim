import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decay,
  hopColor,
  hopGroups,
  hopName,
  hopOverview,
  handheldReach,
  compareReach,
  through,
  trailLength,
} from '../web/hops.mjs';
import { buildSteps, stepFrame } from '../web/steps.mjs';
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
  assert.deepEqual(pair.byHop.matched, [undefined, 0, 0, 1, undefined, undefined]);
  assert.deepEqual(
    pair.byHop.runs.map((r) => through(r.times, 1)),
    [3, 2],
  );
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

test('Live shows every on-air packet, even a late relay after delivery and its ACK', () => {
  const trial = sample(),
    full = plan(trial, [4]);
  const overview = hopOverview(trial, full, 3);
  const timer = replayClock(overview);
  assert.equal(overview.start, 0);
  assert.equal(overview.duration, 160.2);
  assert.equal(timer.speed, 0.25);
  timer.play(0);
  assert.equal(timer.tick(18000), 4.5);
  assert.equal(timer.tick(19600), 4.9);
  assert.equal(timer.playing, true);
  assert.equal(full.at(timer.time).confirmed, false);
  assert.equal(full.at(timer.tick(36800)).confirmed, true);
  assert.equal(timer.tick(640800), 160.2);
  assert.equal(timer.playing, false);
  assert.equal(full.duration, 170);
  assert.equal(full.events.length, 6);
  assert.equal(hopOverview(trial, plan(trial, []), 3).duration, 160.2);
});

test('isolation, retries, in-flight packets, and unsent requests respect the cutoff', () => {
  const trial = sample();
  trial.forward = [{}, {}];
  trial.events = [
    { from: 0, wave: 0, t: 4, end: 4.2, received: [] },
    { from: 0, wave: 0, t: 23, end: 23.2, received: [] },
  ];
  const noHit = hopOverview(trial, plan(trial, [1]), 0);
  assert.equal(noHit.duration, 23.2);
  assert.deepEqual(noHit.groups, [[]]);
  trial.observationEnd = 4.1;
  assert.equal(hopOverview(trial, plan(trial, [1]), 0).duration, 4.1);
  trial.events = [];
  const none = hopOverview(trial, plan(trial, [1]), 0);
  assert.equal(none.duration, none.start);
  assert.equal(none.duration, 4.1);
});

test('long floods keep real order and remain at quarter speed through quiet gaps', () => {
  const trial = sample();
  trial.events.push({ from: 4, wave: 3, t: 165, end: 165.2, received: [6] });
  trial.forward.push({ at: 165.2, receivedTx: 6 });
  const full = plan(trial, [1, 6]);
  const short = hopOverview(trial, full, 3);
  assert.equal(short.duration, 165.2);
  const clock = replayClock(short);
  assert.equal(clock.speed, 0.25);
  clock.play(0);
  assert.equal(clock.tick(1000), 0.25);
  assert.equal(clock.tick(16000), 4);
  assert.equal(clock.tick(212000), 53);
  assert.equal(clock.tick(660800), 165.2);
  clock.seek(4.4);
  assert.equal(full.at(clock.time).received, 1);
  assert.equal(full.at(clock.time).forwarders, 1);
  assert.equal(decay(0), 1);
  assert.ok(decay(trailLength / 2) > 0 && decay(trailLength / 2) < 1);
  assert.equal(decay(trailLength), 0);
});

function guide(trial) {
  return buildSteps({
    trial,
    source: 0,
    users: 5,
    nodes: Array.from({ length: trial.forward.length }, (_, id) => ({ name: 'Place ' + id })),
    dm: true,
    audience: [4],
  });
}
test('guide includes every logged send once, without crediting ACKs or retries as new decodes', () => {
  const trial = sample();
  trial.events.push({ from: 0, t: 162, end: 162.2, wave: 0, received: [], retry: true });
  const model = guide(trial);
  const intro = stepFrame(model, -1, 0, trial);
  assert.equal(intro.time, 0);
  assert.equal(intro.count, 0);
  assert.match(intro.caption.text, /DM.*Place 4/);
  assert.deepEqual(
    model.steps.map((s) => s.heard),
    [[1, 2], [3, 5], [4], []],
  );
  assert.deepEqual(Array.from(model.depth), [-1, 0, 0, 1, 2, 1]);
  assert.deepEqual(
    model.steps.map((s) => s.packets),
    [[0, 6], [1, 3], [2, 5], [4]],
  );
  for (const [i, s] of model.steps.entries()) {
    for (const index of s.packets) {
      const event = trial.events[index];
      assert.ok(stepFrame(model, i, (event.t + event.end) / 2 - s.start, trial).active.includes(index));
    }
  }
  const s = model.steps[1],
    at = (t) => stepFrame(model, 1, t, trial);
  assert.equal(at(0.19999).count, 0);
  assert.equal(at(0.2).count, 1);
  assert.equal(at(0.2).trails[0].level, 1);
  assert.ok(at(0.51).trails[0].level < 0.5);
  assert.deepEqual(at(0.51).active, [3]);
  assert.equal(at(s.duration).count, 2);
  assert.equal(at(s.duration).done, true);
  assert.equal(at(s.duration).trails.length, 0);
  assert.match(at(s.duration).caption.text, /hasn’t received/);
  assert.match(model.steps[2].complete.text, /received it at 4.90 s/);
  assert.equal(model.steps.at(-1).name, 'ACK');
  assert.match(model.steps[0].complete.headline, /2 attempts/);
  assert.match(stepFrame(model, 0, 158.1, trial).caption.text, /retries/);
});
test('an unsent request provides a paused explanation without a fictitious hop', () => {
  const trial = sample();
  trial.events = [];
  const model = guide(trial);
  assert.deepEqual(model.steps, []);
  assert.match(model.intro.text, /queued/);
});
test('overlap keeps every simultaneous relay, including those adding zero radios', () => {
  const trial = sample();
  for (let i = 0; i < 13; i++)
    trial.events.push({ from: 2, wave: 1, t: 6 + i * 0.005, end: 6.2 + i * 0.005, received: [] });
  trial.events.sort((a, b) => a.t - b.t);
  const model = guide(trial);
  const at = (t) => stepFrame(model, 1, t - model.steps[1].start, trial);
  assert.equal(at(6.1).active.length, 13);
  assert.equal(at(6.3).trails.length, 13);
  assert.equal(at(6.3).count, 2);
  assert.equal(at(4.32).count, 0);
});
test('no arrival past an observation cutoff can count or create a completed trail', () => {
  const trial = sample();
  trial.observationEnd = 4.1;
  const model = guide(trial);
  assert.deepEqual(
    model.steps.map((s) => s.packets),
    [[0]],
  );
  const frame = stepFrame(model, 0, 0.24, trial);
  assert.equal(frame.count, 0);
  assert.equal(frame.time, 4.1);
  assert.deepEqual(frame.trails, []);
});
test('the guide separates a delivery from an unsent or unfinished ACK at cutoff', () => {
  const trial = sample();
  trial.observationEnd = 8;
  const pending = guide(trial);
  assert.equal(pending.steps.length, 3);
  assert.match(pending.steps.at(-1).complete.text, /received it.*No ACK sent by cutoff/);
  trial.observationEnd = 9.1;
  const unfinished = guide(trial);
  assert.equal(unfinished.steps.length, 4);
  assert.match(unfinished.steps.at(-1).complete.text, /No ACK reached/);
});
