import assert from 'node:assert/strict';
import test from 'node:test';
import { generate, interactiveDefaults } from '../web/scene.mjs';
import { redistribute, resizeScenario } from '../web/scenarios.mjs';

const c = { ...interactiveDefaults, users: 60, beacons: 5, attendees: 10000 };

test('editing the map retains a selected beacon and a DM endpoint across handheld renumbering', () => {
  for (const [source, friend] of [[62, 50], [50, 62]]) {
    const base = generate(c);
    const [sender, receiver] = [base.nodes[source], base.nodes[friend]];
    const fewer = { ...c, users: 10, beacons: 3 };
    const kept = resizeScenario(base, c, fewer, null, source, friend, []);
    assert.equal(base.nodes[kept.source], sender);
    assert.equal(base.nodes[kept.friend], receiver);
    const campOff = resizeScenario(base, fewer, { ...fewer, beacons: 0 }, null, kept.source, kept.friend, []);
    assert.equal(base.nodes.length, 10);
    assert.equal(campOff[sender.beacon ? 'source' : 'friend'], -1);
    assert.equal(base.nodes[campOff[sender.beacon ? 'friend' : 'source']], sender.beacon ? receiver : sender);
  }
});

test('a fleet smaller than an ad hoc group keeps its actual sender and only surviving members', () => {
  const base = generate(c);
  const sender = base.nodes[55];
  const friends = base.nodes.slice(0, 24);
  const next = { ...c, users: 10 };
  const edit = resizeScenario(base, c, next, null, 55, -1, friends.map((_, i) => i));
  assert.equal(base.nodes[edit.source], sender);
  assert.deepEqual(edit.group.map((id) => base.nodes[id]), friends.slice(0, 9));
  const morePeople = redistribute(base, { ...next, attendees: 15000 }, null, [edit.source, ...edit.group]);
  for (const id of [edit.source, ...edit.group]) {
    for (const key of ['radioId', 'x', 'y'])
      assert.equal(morePeople.nodes[id][key], base.nodes[id][key]);
  }
});
