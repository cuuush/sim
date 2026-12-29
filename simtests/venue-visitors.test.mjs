import test from 'node:test';
import assert from 'node:assert/strict';
import { siteData } from '../scripts/radio_audit.mjs';
import { distribution, festivalScenarios, generate, LOW, M, movement, stages, W, webDefaults } from '../web/scene.mjs';
import { routeMinutes } from '../web/set-motion.mjs';
import { structures } from '../web/structures.mjs';
import { groves } from '../web/public-spaces.mjs';
import { obstructed } from '../web/venue-crowd.mjs';

const site = siteData();
for (const scene of ['day', 'night']) {
  const c = { ...webDefaults, ...festivalScenarios[scene], scene, move: true, setMotion: 'all' };
  const pop = distribution(c, false);
  const base = generate(c, site);
  test(scene + ' forest visitors and occupied hammocks are drawn from the existing crowd', () => {
    const { people, hammocks } = base;
    assert.equal(people.length, 2 * c.attendees);
    const ids = new Set(), used = new Set();
    for (let k = 0; k < hammocks.length; k += 4) {
      const id = hammocks[k], x = hammocks[k + 1], y = hammocks[k + 2];
      assert.ok(id >= c.attendees - pop[8] && !ids.has(id));
      ids.add(id);
      assert.equal(x, people[2 * id]);
      assert.equal(y, people[2 * id + 1]);
      assert.ok(site.canopy[(Math.floor(y) - LOW) * 2 * W + Math.floor(x) - LOW]);
      const grove = groves.findIndex(([a, b]) => Math.hypot(a - x, b - y) <= 18.001);
      assert.ok(grove >= 0);
      used.add(grove);
    }
    assert.equal(used.size, 5);
    assert.ok(ids.size >= pop[8] * 0.015);
    const radios = base.nodes.filter(p => p.group === 8);
    assert.ok(radios.some(p => p.name === 'Sherwood Forest'));
    assert.ok(radios.some(p => p.name === 'Main Street'));
  });

  test(scene + ' two-minute network warm-up preserves occupied stage fronts during a set change', () => {
    const { people } = movement(base, c, 120);
    let first = 0;
    for (const [i, stage] of stages.slice(0, 3).entries()) {
      const s = structures.find(o => o.name === stage.name);
      const a = (s.angle + (i === 2 ? 180 : 0)) * Math.PI / 180;
      let stayed = 0, rail = 0;
      for (let j = first; j < first + pop[i]; j++) {
        const x = people[2 * j], y = people[2 * j + 1];
        if (x !== base.people[2 * j] || y !== base.people[2 * j + 1]) continue;
        stayed++;
        const dx = (x - s.x) * M, dy = (y - s.y) * M;
        const depth = dy * Math.cos(a) - dx * Math.sin(a) - s.depth / 2;
        if (depth >= 4 && depth <= 10 && Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) <= s.width / 2) rail++;
      }
      assert.ok(rail >= 40, stage.name + ' lost the front row');
      // About half of the selected 40% have left by the two-minute snapshot.
      assert.ok(stayed / pop[i] > 0.75 && stayed / pop[i] < 0.86, stage.name);
      first += pop[i];
    }
  });
}

test('even a full departure follows routes outside obstacles and keeps radios with attendees', () => {
  const c = { ...webDefaults, move: true, setMotion: 'all', departShare: 100 };
  const base = generate(c, site), finish = routeMinutes(base, c) * 60;
  const stagegoers = distribution(c, false).slice(0, stages.length).reduce((a, b) => a + b);
  for (const t of [120, 300, finish]) {
    const { people, nodes } = movement(base, c, t);
    let moved = 0;
    for (let i = 0; i < people.length; i += 2) {
      const x = people[i], y = people[i + 1];
      assert.ok(!obstructed({x, y}), 'blocked at ' + t);
      if (x !== base.people[i] || y !== base.people[i + 1]) {
        assert.ok(i < 2 * stagegoers);
        moved++;
      }
    }
    if (t >= 300) assert.equal(moved, stagegoers);
    else assert.ok(moved > stagegoers * 0.4 && moved < stagegoers * 0.55);
    for (const p of nodes) if (!p.beacon) {
      assert.equal(people[2 * p.person], Math.fround(p.x));
      assert.equal(people[2 * p.person + 1], Math.fround(p.y));
    }
  }
});
