import test from 'node:test';
import assert from 'node:assert/strict';
import { siteData } from '../scripts/radio_audit.mjs';
import { forestFloors, forestStructures, isForestStage } from '../web/forest-stages.mjs';
import { distribution, festivalScenarios, generate, webDefaults } from '../web/scene.mjs';
import { structures } from '../web/structures.mjs';
import { audienceTarget, clearingAt, obstructed } from '../web/venue-crowd.mjs';

test('the timber shops flank the central Artique stage and leave the center aisle open', () => {
  assert.equal(structures.filter(isForestStage).length, 3);
  const { roof, inside } = forestFloors[6];
  const a = roof.angle * Math.PI / 180;
  const sides = new Set();
  for (const room of forestStructures) {
    assert.ok(structures.includes(room) && obstructed(room));
    sides.add(Math.sign((room.x - roof.x) * Math.cos(a) + (room.y - roof.y) * Math.sin(a)));
  }
  assert.deepEqual(sides, new Set([-1, 1]));
  assert.ok(inside(0, 5));
  assert.ok(inside(0, 27));
  assert.ok(!inside(13, 8));
});

test('forest audiences stay on the rendered floors at peak load and surround the Honeycomb booth', () => {
  const c = { ...webDefaults, ...festivalScenarios.night, scene: 'night', attendees: 60000 };
  const { people } = generate(c, siteData());
  const counts = distribution(c, false);
  const booth = forestFloors[5].roof;
  assert.deepEqual(audienceTarget(5), [booth.x, booth.y]);
  const sectors = [0, 0, 0, 0];
  let k = counts.slice(0, 4).reduce((a, b) => a + b, 0) * 2;
  for (const stage of [4, 5, 6]) {
    for (let j = 0; j < counts[stage]; j++) {
      const x = people[k++], y = people[k++];
      assert.ok(clearingAt(stage, { x, y }), forestFloors[stage].roof.name);
      assert.ok(!obstructed({ x, y }));
      if (stage === 5) sectors[Number(x > booth.x) + 2 * Number(y > booth.y)]++;
    }
  }
  assert.ok(sectors.every(n => n > 0.15 * counts[5]), sectors.join(', '));
  const { inside } = forestFloors[4];
  assert.ok(inside(-17, 6) && inside(21, 6) && inside(21, 38));
  assert.ok(!inside(-17, 38), 'rear corner leaves space for the western trail');
});
