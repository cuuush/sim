import test from 'node:test';
import assert from 'node:assert/strict';
import { siteData, grid } from '../scripts/radio_audit.mjs';
import { webDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { densityOf } from '../web/rf.mjs';
import { geometryTag, siteTag, unpackPaths } from '../web/paths.mjs';
import { campAt } from '../web/camping.mjs';
import { lakePitches, vehicles } from '../web/vehicles.mjs';

test('the live starting paths honor venue geometry and carry, independently of the modem', () => {
  const site = siteData();
  site.tag = siteTag(site);
  for (const [scene, file] of [['day', 'afternoon'], ['night', 'paths']]) {
    const c = { ...webDefaults, ...festivalScenarios[scene], scene };
    const { nodes, people } = generate(c, site);
    site.density = densityOf(people);
    const tag = unpackPaths(grid('2026/' + file)).tag;
    assert.equal(geometryTag(site, c, nodes), tag);
    assert.equal(geometryTag(site, { ...c, preset: 'MediumFast' }, nodes), tag);
    assert.notEqual(geometryTag(site, { ...c, venue2026: false }, nodes), tag);
    const cards = nodes.slice(0, c.users);
    assert.ok(cards.every(p => p.carry === 0 || p.carry === 1));
    assert.ok(cards.some(p => p.carry === 1));
    nodes[0].carry = 1 - nodes[0].carry;
    assert.notEqual(geometryTag(site, c, nodes), tag);
  }
});

test('illustrative Lucky Lake shelters stay inside the dry camp strips and add no vehicle losses', () => {
  const seed = webDefaults.crowdSeed;
  const tents = lakePitches(seed);
  assert.ok(tents.length > 200);
  assert.deepEqual(lakePitches(seed), tents);
  for (const { x, y } of tents)
    for (const dx of [-1, 1])
      for (const dy of [-1, 1]) assert.equal(campAt(x + dx, y + dy), 'Lucky Lake');
  const display = vehicles(85, seed);
  assert.equal(display.tentCount, tents.length);
  assert.deepEqual(display.heights, vehicles(85, seed, false).heights);
});
