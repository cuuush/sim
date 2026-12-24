import test from 'node:test';
import assert from 'node:assert/strict';
import { journeys, setup } from '../web/journeys.mjs';
import {
  scenarioMessage,
  reviewResult,
  compareRuns,
  resizeScenario,
  redistribute,
} from '../web/scenarios.mjs';
import { festivalDefaults as defaults, movement } from '../web/scene.mjs';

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
    assert.equal(waiting.distanceM, null);
    assert.equal(waiting.complete, false);
  }
});
