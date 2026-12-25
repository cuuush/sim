import test from 'node:test';
import assert from 'node:assert/strict';
import { festivalDefaults, generate, movement } from '../web/scene.mjs';
import { setup, relocate } from '../web/journeys.mjs';
import { trialForSnapshot } from '../web/preview.mjs';
import { describe } from '../web/load-controls.mjs';

const settings = { ...festivalDefaults, attendees: 10000, users: 100 };

test('the walk follows departing wearers and labels their real destinations', () => {
  const { config, base } = setup(settings, 'turnover');
  const destinations = [
    'Sherwood Court',
    'Tripolee',
    'Ranch Arena',
    'Sherwood Court',
    'Sherwood Court',
    'Ranch Arena',
    'Tripolee',
  ];
  const walker = base.nodes[0];
  relocate(base, 0, { x: walker.x, y: walker.y }, 'Pinned');
  assert.match(describe(config), /walk/);
  for (const minute of [1, 2, 3, 4]) {
    const after = movement(base, config, minute * 60);
    assert.equal(after.nodes.filter((p, i) => p !== base.nodes[i]).length, 89);
    for (const [id, node] of base.nodes.entries()) {
      const p = after.nodes[id];
      if (node.moved || node.group >= 7) {
        assert.equal(p, node);
      } else {
        const name = destinations[node.group];
        assert.ok(p.name === name || p.name === 'Walking to ' + name);
        assert.deepEqual([p.x, p.y], [...after.people.slice(2 * p.person, 2 * p.person + 2)]);
      }
    }
  }
});

test('Ranch lets out leaves every other audience in place and zero walkers are valid', () => {
  const { config, base } = setup(settings, 'exit');
  const after = movement(base, config, 120);
  const changed = after.nodes.filter((p, i) => p !== base.nodes[i]);
  assert.equal(changed.length, base.nodes.filter((p) => p.group === 0).length);
  assert.ok(changed.every((p) => p.group === 0 && p.name === 'Walking to Sherwood Court'));
  assert.match(describe(config), /Ranch exit/);
  const camp = { ...settings, stage: 0, camp: 100 };
  const noWalkers = generate(camp);
  assert.deepEqual(movement(noWalkers, camp, 240), noWalkers);
});

test('snapshot selection follows actual air time, then the selected minute’s queued request', () => {
  const trials = [0, 1, 1, 3, 4, 4, 4, 4].map((snapshot, i) => ({ snapshot, at: 10 + 30 * i }));
  assert.equal(trialForSnapshot(trials, 2, 1), 2, 'preserve the current trial');
  assert.equal(trialForSnapshot(trials, 3, 1), 1, 'wrap within the same minute');
  assert.equal(trialForSnapshot(trials, 4, 3), 3, 'prefer a send that actually got on air in this minute');
  assert.equal(trialForSnapshot(trials, 0, 2), 3, 'queue delayed both requests into later snapshots');
  assert.equal(trialForSnapshot(trials, 4, 2), 4, 'retain the next queued attempt in the selected minute');
  assert.equal(trialForSnapshot(trials, 7, 2), 3, 'wrap to the first queued attempt in the selected minute');
});
