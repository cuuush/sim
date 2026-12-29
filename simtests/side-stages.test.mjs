import test from 'node:test';
import assert from 'node:assert/strict';
import { siteData } from '../scripts/radio_audit.mjs';
import { distribution, festivalScenarios, generate, webDefaults } from '../web/scene.mjs';
import { silentFloorAt, goodLifeFloorAt } from '../web/side-stages.mjs';
import { obstructed } from '../web/venue-crowd.mjs';
import { structures, legacyStructures } from '../web/structures.mjs';

test('the two smaller audiences share the existing paths population, with a Good Life set at night', () => {
  const site = siteData();
  const stage = structures.find(s => s.name === 'Good Life Stage');
  const disco = structures.find(s => s.name === 'Silent Disco · equipment');
  const kiosk = structures.find(s => s.name === 'Silent Disco · headphones');
  assert.ok(kiosk && obstructed(kiosk));
  assert.ok(!legacyStructures.includes(kiosk));
  for (const scene of ['day', 'night']) {
    const c = { ...webDefaults, ...festivalScenarios[scene], scene };
    const visitors = distribution(c, false)[8];
    const { people } = generate(c, site);
    assert.equal(people.length, c.attendees * 2);
    let sets = 0, listeners = 0;
    for (let j = people.length - 2 * visitors; j < people.length; j += 2) {
      const p = { x: people[j], y: people[j + 1] };
      if (silentFloorAt(p)) {
        assert.ok(p.y > disco.y && !obstructed(p));
        listeners++;
      }
      if (goodLifeFloorAt(p)) {
        assert.ok(p.x > stage.x && p.x < 1383 && !obstructed(p));
        sets++;
      }
    }
    assert.equal(listeners, visitors / 25);
    assert.equal(sets, scene === 'night' ? visitors / 25 : 0);
  }
});
