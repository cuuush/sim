import test from 'node:test';
import assert from 'node:assert/strict';
import { journeys, setup } from '../web/journeys.mjs';
import {
  scenarioMessage,
  reviewResult,
  compareRuns,
  resizeScenario,
  redistribute,
  storyConfig,
  nextTest,
} from '../web/scenarios.mjs';
import { festivalDefaults as defaults, movement } from '../web/scene.mjs';

test('a new story keeps the fleet but does not inherit All send or a stress-test audience', () => {
  const load = {
    ...defaults,
    preset: 'MediumTurbo',
    users: 800,
    burst: 100,
    burstWindow: 0,
    move: true,
    chatSize: 20,
    mixedTraffic: false,
    traffic: 10,
    beacons: 9,
  };
  const { config } = setup(storyConfig(load), 'stages');
  assert.equal(config.burst, 0);
  assert.equal(config.move, false);
  assert.equal(config.traffic, 1);
  assert.equal(config.mixedTraffic, true);
  assert.equal(config.chatSize, 0);
  assert.equal(config.preset, 'MediumTurbo');
  assert.equal(config.users, 800);
  assert.equal(config.beacons, 9);
  const { config: exit } = setup(storyConfig(load), 'exit');
  assert.equal(exit.departureShare, 20);
  assert.equal(exit.move, true);
  assert.equal(load.burst, 100);
});

function outcome({
  key = 'gate',
  c = {},
  group = [1, 2, 3, 4],
  at = [4.9, 74.6, 76.43, 8.83],
  pending = false,
} = {}) {
  const nodes = ['Gate', 'Tripolee', 'Honeycomb', 'Observatory', 'Kilowatt', 'Tripolee', 'Tripolee'].map(
    (name) => ({ name }),
  );
  while (nodes.length < c.users) nodes.push({ name: 'Ranch Arena' });
  const trial = {
    events: [{ from: 0, t: 0.3, end: 0.5, parentTx: -1 }],
    forward: [{}, ...at.map((t) => ({ at: t, reason: t == null ? 'weak' : 'destination' }))],
    end: 100,
    at: 130,
    truncated: pending,
    observationEnd: pending ? 170 : undefined,
    senderBusy: 75,
    originAttempts: 1,
  };
  return reviewResult({
    key,
    c: { ...defaults, users: nodes.length, ...c },
    trial,
    nodes,
    source: 0,
    friend: -1,
    dm: false,
    group,
  });
}

test('matched group review shows the speed difference even when every friend got both texts', () => {
  const first = outcome();
  const retry = nextTest(first);
  assert.deepEqual(retry.patch, { preset: 'MediumTurbo' });
  const second = outcome({ c: retry.patch, at: [1.28, 2.61, 2.61, 1.28] });
  assert.equal(second.friends.length, 4);
  assert.equal(second.friends[2].name, 'Observatory');
  assert.match(compareRuns(second, first), /73.82 s faster/);
  assert.deepEqual(nextTest(second, first).patch, { preset: 'MediumFast' });
  const duplicates = outcome({ group: [1, 2, 5, 6] }).friends;
  assert.equal(new Set(duplicates.map((f) => f.name)).size, 4);
});

test('public comparison suggests more beacons and identifies real gaps without assigning unresolved losses', () => {
  const params = { key: 'day', group: [], at: [null, 2, null, 3, null, 2] };
  const first = outcome(params);
  assert.deepEqual(first.gap, { name: 'Tripolee', missing: 2, total: 3 });
  assert.equal(first.friends.length, 0);
  assert.equal(outcome({ ...params, pending: true }).gap, null);
  assert.deepEqual(nextTest(first).patch, { beacons: 10 });
  const second = outcome({ ...params, c: { beacons: 10 } });
  assert.deepEqual(nextTest({ ...second, comparedBeacons: true }, first).patch, { beacons: 5 });
  assert.notEqual(nextTest(second, first).patch.beacons, 5, 'never delete manually added beacons');
  const bigger = outcome({ ...params, at: [null, 2, null, 3, 3, 2], c: { users: 9 } });
  assert.match(compareRuns(bigger, first), /3 of 6 \(50.0%\) → 4 of 8 \(50.0%\)/);
});

test('each one-tap example has a message and a valid sender and audience even in a fleet of ten', () => {
  for (const [key] of journeys) {
    const { config, source, friend, group, dm } = setup({ ...defaults, attendees: 10000, users: 10 }, key);
    assert.ok(scenarioMessage(key, config), key);
    assert.ok(source >= 0 && source < config.users, key);
    if (dm) assert.ok(friend >= 0 && friend !== source && friend < config.users, key);
    assert.ok(!group.includes(source), key);
    assert.equal(group.length, new Set(group).size, key);
  }
});

test('changing the number of camp and wearable radios keeps all the named participants', () => {
  const { base, config, source, friend, group } = setup({ ...defaults, attendees: 10000 }, 'gate');
  const participants = [source, ...group].map((i) => base.nodes[i]);
  const poles = base.nodes.slice(config.users);
  const next = { ...config, users: 10, beacons: 12 };
  const small = resizeScenario(base, config, next, null, source, friend, group);
  assert.equal(base.nodes.length, 22);
  for (const [i, id] of [small.source, ...small.group].entries())
    assert.equal(base.nodes[id], participants[i]);
  assert.deepEqual(base.nodes.slice(10, 15), poles);
  const back = resizeScenario(base, next, config, null, small.source, small.friend, small.group);
  assert.deepEqual(back, { source, friend, group });
  assert.deepEqual(base.nodes.slice(config.users), poles);
});

test('changing stage attendance does not retarget the message, change paths to a different handset or duplicate an owner', () => {
  const { base, config, source, friend } = setup({ ...defaults, attendees: 10000 }, 'stages');
  for (const stage of [0, 85, 100]) {
    const patch = { ...config, stage, camp: 0 };
    const edited = redistribute(base, patch, null, [source, friend]);
    for (const id of [source, friend]) {
      const p = edited.nodes[id];
      assert.equal(p.x, base.nodes[id].x);
      assert.equal(p.y, base.nodes[id].y);
      assert.equal(p.radioId, base.nodes[id].radioId);
      assert.equal(Math.fround(p.x), edited.people[p.person * 2]);
    }
    assert.equal(new Set(edited.nodes.slice(0, config.users).map((n) => n.person)).size, config.users);
    assert.equal(new Set(edited.nodes.slice(0, config.users).map((n) => n.radioId)).size, config.users);
    assert.deepEqual(edited.nodes.slice(config.users), base.nodes.slice(config.users));
  }
  const exit = setup({ ...defaults, attendees: 10000 }, 'exit');
  const c = { ...exit.config, stage: 85 };
  const next = redistribute(exit.base, c, null, [exit.source, exit.friend]);
  assert.equal(next.departingStage, 0);
  const after = movement(next, c, 60);
  assert.notEqual(after.nodes[exit.source].x, next.nodes[exit.source].x);
  assert.equal(after.nodes[exit.friend].x, next.nodes[exit.friend].x);
});

test('Review separates actual first-send distance, radio delivery, return confirmation and relay traffic', () => {
  const nodes = [{ name: 'A' }, { name: 'B' }, { name: 'camp', beacon: true }];
  const options = {
    key: 'stages',
    c: { ...defaults, users: 2, beacons: 1 },
    nodes,
    source: 0,
    friend: 1,
    group: [],
    dm: true,
  };
  const trial = {
    events: [
      { from: 0, t: 0.1, end: 0.3, parentTx: -1 },
      { from: 2, t: 0.5, end: 0.7, wave: 1, parentTx: 0 },
      { from: 1, t: 1.0, end: 1.2, reply: true, parentTx: -1 },
      { from: 2, t: 2, end: 2.2, reply: true, wave: 1, parentTx: 2 },
    ],
    forward: [{}, { at: 0.7, receivedTx: 1 }, { at: 0.3, receivedTx: 0 }],
    backward: [{ at: 2.2 }],
    end: 2.2,
    at: 130,
    distanceAtSend: 469.4,
    senderBusy: 19,
    originAttempts: 1,
  };
  const r = reviewResult({ ...options, trial });
  assert.equal(r.distanceM, 469);
  assert.equal(r.forwards, 1);
  assert.equal(r.transmissions, 4);
  assert.equal(r.duration, 2.2);
  assert.equal(r.camp, 1);
  assert.equal(r.last, 0.7);
  assert.equal(r.ack, 2.2);
  const next = reviewResult({ ...options, c: { ...options.c, preset: 'MediumTurbo' }, trial });
  assert.match(compareRuns(next, r), /Medium Fast → Medium Turbo/);
  assert.equal(compareRuns(next, next), '');
  const pending = {
    events: [],
    forward: [{ reason: 'queued' }, {}, {}],
    end: 0,
    truncated: true,
    observationEnd: 170,
  };
  for (const dm of [false, true]) {
    const waiting = reviewResult({ ...options, trial: pending, dm, friend: dm ? 1 : -1 });
    assert.match(waiting.result, /Still queued after 170/);
    assert.equal(waiting.duration, 170);
    assert.equal(waiting.distanceM, null);
    assert.equal(waiting.complete, false);
  }
});
