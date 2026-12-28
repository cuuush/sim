import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import {
  defaults,
  scenarios,
  festivalDefaults,
  webDefaults,
  festivalScenarios,
  generate,
  movement,
  distribution,
  stages,
  floorThird,
  parked,
  distance,
  LOW,
  W,
  M,
} from '../web/scene.mjs';
import { densityOf, antennaHeight, index } from '../web/rf.mjs';
import { entries } from '../web/footways.mjs';
import { obstructed } from '../web/venue-crowd.mjs';
import { vehicles } from '../web/vehicles.mjs';

const site = {
  canopy: gunzipSync(readFileSync(new URL('../web/data/canopy.bin.gz', import.meta.url))),
  cars: vehicles(festivalDefaults.occupancy, festivalDefaults.crowdSeed, false).heights,
};

test('historical studies keep their audience weights and seeded placement', () => {
  assert.deepEqual(scenarios.day.split, [33, 24, 21, 9, 6, 4, 3]);
  assert.deepEqual(scenarios.night.split, [43, 30, 27, 0, 0, 0, 0]);
  const first = generate(defaults, site).nodes[0];
  assert.equal(first.person, 11631);
  assert.ok(distance(first, { x: 1156.0955497, y: 807.14379 }) < 1e-5);
});

// Check the minimum separation with an independent sweep along the x axis
// rather than relying on the placement algorithm's occupancy grid.
function checkSpacing(xy) {
  const order = Array.from({ length: xy.length / 2 }, (_, i) => i * 2).sort((a, b) => xy[a] - xy[b]);
  for (let i = 0; i < order.length; i++) {
    const a = order[i];
    assert.ok(!parked(site, { x: xy[a], y: xy[a + 1] }));
    for (let j = i + 1; j < order.length; j++) {
      const b = order[j],
        dx = (xy[b] - xy[a]) * M;
      if (dx >= 0.4) break;
      const dy = (xy[b + 1] - xy[a + 1]) * M;
      if (dx * dx + dy * dy < 0.4 ** 2) assert.fail('Overlapping people at ' + a / 2 + ' and ' + b / 2);
    }
  }
}

for (const scene of ['day', 'night']) {
  test(scene + ' venue layout clears stages, booths and cars, with lines at the four entrances', () => {
    const c = { ...webDefaults, ...festivalScenarios[scene], scene };
    const { people } = generate(c, site);
    checkSpacing(people);
    const firstPath = c.attendees - distribution(c, false)[8];
    const queues = entries.map(() => 0);
    for (let i = 0; i < c.attendees; i++) {
      const x = people[2 * i], y = people[2 * i + 1];
      if (obstructed({ x, y })) assert.fail('In structure or stage rail at ' + x + ', ' + y);
      if (i < firstPath) continue;
      for (const [j, gate] of entries.entries()) {
        const dx = x - gate.x, dy = y - gate.y;
        const cos = Math.cos(gate.angle), sin = Math.sin(gate.angle);
        const back = -dx * cos - dy * sin;
        if (back > 0 && back <= gate.length && Math.abs(dy * cos - dx * sin) < gate.lanes * gate.pitch / 2)
          queues[j]++;
      }
    }
    if (scene === 'day') {
      assert.ok(queues[0] > 400, String(queues));
      assert.ok(queues.slice(1).every(n => n > 25), String(queues));
    }
  });

  test(scene + ' fills both forest stages and keeps handhelds attached through turnover', () => {
    const c = { ...festivalDefaults, ...festivalScenarios[scene], scene };
    const crowd = distribution(c, false),
      radios = distribution(c);
    const base = generate(c, site);
    assert.equal(base.people.length, 100000);
    assert.equal(new Set(base.nodes.slice(0, c.users).map((n) => n.person)).size, 500);
    assert.equal(
      crowd.reduce((a, b) => a + b),
      c.attendees,
    );
    if (scene === 'night') assert.ok(c.split[0] + c.split[1] + c.split[2] >= 80);
    checkSpacing(base.people);
    const explorers = base.nodes.filter((n) => n.name === 'Sherwood Forest');
    if (scene === 'night') assert.equal(explorers.length, 0);
    else {
      assert.ok(explorers.length > 0 && explorers.length < radios[8]);
      const first = c.attendees - crowd[8];
      for (let i = first; i < c.attendees; i += 5) {
        const x = base.people[2 * i], y = base.people[2 * i + 1];
        assert.ok(site.canopy[(Math.floor(y) - LOW) * 2 * W + Math.floor(x) - LOW]);
        assert.ok(stages.every((s) => Math.hypot(x - s.x, y - s.y) > Math.max(s.rx, s.ry)));
      }
      for (const n of explorers) {
        assert.equal(n.group, 8);
        assert.equal(n.x, base.people[2 * n.person]);
        assert.equal(n.y, base.people[2 * n.person + 1]);
      }
    }
    for (const group of [4, 5]) {
      const s = stages[group];
      const members = base.nodes.filter((node) => node.group === group);
      assert.equal(members.length, radios[group]);
      assert.ok(crowd[group] >= 2000 && members.length >= 20);
      const first = crowd.slice(0, group).reduce((a, b) => a + b);
      let shaded = 0;
      for (let i = first; i < first + crowd[group]; i++) {
        const x = base.people[2 * i],
          y = base.people[2 * i + 1];
        assert.ok(Math.hypot((x - s.x) / s.rx, (y - s.y) / s.ry) <= 1.00001);
        assert.ok(Math.hypot(x - s.front[0], y - s.front[1]) >= 5);
        if (site.canopy[(Math.floor(y) - LOW) * 2 * W + Math.floor(x) - LOW]) shaded++;
      }
      assert.ok(shaded > crowd[group] / 2 && shaded < crowd[group]);
    }
    let prior = base;
    for (const t of [0, 60, 120, 180, 240]) {
      const step = movement(base, c, t);
      const density = densityOf(step.people);
      assert.ok(
        // Dense fronts can briefly overlap moving groups during turnover.
        density.every((d) => d >= 0 && d < (scene === 'night' && t > 0 ? 4 : 3)),
        'Unexpected hotspot at ' + t + ' s',
      );
      for (const [i, node] of step.nodes.entries()) {
        if (node.group !== 4 && node.group !== 5) continue;
        assert.ok(distance(prior.nodes[i], node) <= 90.001);
        assert.equal(node.x, step.people[2 * node.person]);
        assert.equal(node.y, step.people[2 * node.person + 1]);
        if (t === 240) {
          const dy = node.y - base.nodes[i].y;
          assert.ok(node.group === 4 ? dy < -100 : dy > 60);
        }
      }
      prior = step;
    }
  });
}

test('main stages have a packed front, dancing middle and looser back at peak night', () => {
  const c = festivalDefaults;
  const { people } = generate(c, site);
  const count = distribution(c, false);
  const density = densityOf(people);
  let k = 0;
  for (let i = 0; i < 3; i++) {
    const sections = [[], [], []];
    for (let j = 0; j < count[i]; j++) {
      const x = people[k++], y = people[k++];
      sections[floorThird(i, { x, y })].push(density[index(x, y)]);
    }
    const [front, middle, back] = sections.map(a => a.reduce((n,v) => n+v,0) / a.length);
    assert.ok(front > middle && middle > back);
  }
  assert.ok(density.some(d => d > 2));
});

test('carry mode stays with the person through a stage change and leaves masts alone', () => {
  const c = festivalDefaults, base = generate(c, site);
  const moved = movement(base, c, 180);
  assert.deepEqual(new Set(base.nodes.slice(0,c.users).map(p => p.carry)),new Set([0,1,2,3]));
  base.nodes.forEach((p,i) => {
    assert.equal(moved.nodes[i].carry,p.carry);
    assert.ok(Math.abs(antennaHeight(c,p) - (p.beacon ? c.mast : [1.22,1.05,0.85,0.90][p.carry])) < 1e-8);
    if (p.beacon) assert.equal(p.carry,undefined);
  });
});
