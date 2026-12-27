import assert from 'node:assert/strict';
import test from 'node:test';
import { loadSession } from '../web/load-session.mjs';
import { grow } from '../web/growth.mjs';
import { festivalDefaults, generate, movement } from '../web/scene.mjs';

test('a paused timed experiment cannot overwrite Live or the selected map setup', () => {
  const c = { ...festivalDefaults, split: [...festivalDefaults.split], mixedTraffic: true };
  const base = generate(c);
  const audience = { source: 478, friend: 490, group: [], dm: true, frame: 0 };
  base.nodes[c.users].radioHeight = 4.1;
  base.departingStage = 0;
  const original = structuredClone({ c, base, audience });
  const session = loadSession(c, base, audience);
  const active = session.base;
  assert.notEqual(active.nodes, base.nodes);
  assert.notEqual(active.people, base.people);
  assert.equal(active.people.buffer, base.people.buffer);
  const livePole = active.nodes[c.users];
  delete livePole.radioHeight;
  delete active.departingStage;
  const { nodes } = grow(active, c, null, 200, [
    active.nodes[audience.source],
    active.nodes[audience.friend],
  ]);
  const liveAudience = {
    ...audience,
    source: nodes.indexOf(active.nodes[audience.source]),
    friend: nodes.indexOf(active.nodes[audience.friend]),
  };
  assert.ok(liveAudience.source >= 0 && liveAudience.friend >= 0);
  active.nodes = nodes;
  Object.assign(c, { users: 200, preset: 'MediumTurbo', mast: 8, burst: 25, move: true });
  movement(active, c, 120);

  assert.deepEqual(session.select(false, liveAudience), original.audience);
  assert.deepEqual(c, original.c);
  assert.deepEqual(active, original.base);
  assert.notEqual(active.nodes[c.users], livePole);
  assert.notEqual(active.nodes[c.users], base.nodes[c.users]);
  const timedPole = active.nodes[c.users];
  timedPole.radioHeight = 6.2;
  Object.assign(c, { traffic: 10, move: true, burst: 100, mixedTraffic: false, chatSize: 12 });
  const timedAudience = { source: 100, friend: -1, group: [101, 102], dm: false, frame: 0 };
  assert.deepEqual(session.select(true, timedAudience), liveAudience);
  assert.equal(c.users, 200);
  assert.equal(c.preset, 'MediumTurbo');
  assert.equal(c.burst, 25);
  assert.equal(c.mixedTraffic, true);
  assert.equal(active.nodes[c.users], livePole);
  assert.equal(livePole.radioHeight, undefined);
  assert.equal(Object.hasOwn(active, 'departingStage'), false);
  assert.deepEqual(session.select(false, liveAudience), timedAudience);
  assert.equal(c.traffic, 10);
  assert.equal(c.preset, original.c.preset);
  assert.equal(c.burst, 100);
  assert.equal(active.nodes[c.users], timedPole);
  assert.equal(timedPole.radioHeight, 6.2);

  const restored = session.restore();
  assert.equal(restored.base, base);
  assert.deepEqual(restored, { ...original.audience, base: original.base });
  assert.deepEqual(c, original.c);
  assert.deepEqual(loadSession(c, base, audience).base.nodes, original.base.nodes);
});

test('leaving a Timed draft returns the latest Live settings and the remapped selection', () => {
  const c = { ...festivalDefaults, split: [...festivalDefaults.split] };
  const map = generate(c);
  const session = loadSession(c, map, {source: 1, friend: 4, trial: 0});
  const active = session.base;
  active.nodes.pop();
  c.beacons--;
  c.move = true;
  c.traffic = 7;
  session.commit({ source: 2, friend: 8 });
  session.select(false, { source: 2, friend: 8 });
  c.traffic = 20;
  c.move = false;
  active.nodes.pop();
  active.nodes.pop();
  const result = session.restore();
  assert.equal(c.traffic, 7);
  assert.equal(c.move, true);
  assert.equal(result.walkChanged, true);
  assert.equal(result.changed, true);
  assert.equal(result.source, 2);
  assert.equal(result.friend, 8);
  assert.equal(result.base.nodes.length, map.nodes.length - 1);
  assert.equal(result.trial, 0);
});

test('Gradual and simultaneous walking have independent draft and shared settings', () => {
  const c = { ...festivalDefaults, move: true, turnover: false };
  const session = loadSession(c, generate(c), {});
  c.turnover = true;
  session.commit({});
  session.select(false, {});
  assert.equal(c.turnover, false);
  session.select(true, {});
  assert.equal(c.turnover, true);
  session.select(false, {});
  assert.equal(session.restore().walkChanged, true);
  assert.equal(c.turnover, true);
});
