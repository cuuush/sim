import test from 'node:test';
import assert from 'node:assert/strict';
import { siteData } from '../scripts/radio_audit.mjs';
import { givingClearing, givingTree, sunArch, sunBays } from '../web/entrance.mjs';
import { avenues, avenueWidth } from '../web/footways.mjs';
import { M, LOW, W, webDefaults, festivalScenarios, generate, distribution } from '../web/scene.mjs';
import { densityOf, index } from '../web/rf.mjs';
import { fenceRuns, insideVenue } from '../web/perimeter.mjs';
import { obstructed, walkable } from '../web/venue-crowd.mjs';
import { crossings } from '../web/radio-screens.mjs';
import { drawGuide } from '../web/venue-guide.mjs';

test('the Main Street arch spans the avenue with open side passages and clears the central lane', () => {
  const a = sunArch.angle * Math.PI / 180;
  const across = (x, y) => M * ((x - sunArch.x) * Math.cos(a) + (y - sunArch.y) * Math.sin(a));
  const path = avenues[0];
  const i = path.findIndex((x, i) => !(i % 2) && x > sunArch.x);
  assert.equal(sunBays[0], -sunArch.width / 2);
  assert.equal(sunBays[3], sunArch.width / 2);
  for (const j of [i - 2, i]) {
    const u = across(path[j], path[j + 1]);
    assert.ok(u - M * avenueWidth / 2 > sunBays[1] && u + M * avenueWidth / 2 < sunBays[2]);
  }
  for (let j = 0; j < 3; j++) {
    const u = (sunBays[j] + sunBays[j + 1]) / (2 * M);
    assert.ok(!obstructed({ x: sunArch.x + u * Math.cos(a), y: sunArch.y + u * Math.sin(a) }));
  }
});

test('the willow clearing opens on the right just beyond the Water Road crossing', () => {
  // Local directions on the Tripolee to Ranch walk, near its bend.
  const [x, y] = [1024.28, 895.47];
  const ahead = (dx, dy) => M * (0.76 * dx - 0.65 * dy);
  const right = (dx, dy) => M * (0.65 * dx + 0.76 * dy);
  const advance = ahead(givingTree.x - x, givingTree.y - y);
  assert.ok(advance > 0 && advance < 20);
  assert.ok(right(givingTree.x - x, givingTree.y - y) > M * avenueWidth / 2);
  assert.deepEqual(fenceRuns.find(([name]) => name === 'Giving Tree').slice(1), givingClearing);
  const [ax, ay] = givingClearing, [bx, by] = givingClearing.slice(-2);
  assert.ok(M * Math.hypot(ax - bx, ay - by) > 15);
  for (const [a, b] of [[x, y], [1031, 890], [1038, 884]]) {
    assert.ok(walkable(a, b, givingTree.x, givingTree.y));
    assert.ok(!crossings(a, b, givingTree.x - a, givingTree.y - b)?.length);
  }
  for (const [a, b] of [[1051, 899], [1042, 914], [1031, 912]]) {
    assert.ok(!insideVenue(a, b) && !walkable(a, b, givingTree.x, givingTree.y));
    const hits = crossings(a, b, givingTree.x - a, givingTree.y - b);
    assert.equal(hits?.length, 1);
    assert.equal(hits[0].s.name, 'Fence · Giving Tree');
    assert.equal(hits[0].s.cover, 'fabric');
  }
});

test('people at the willow come from the path crowd, leave the gifts clear and count toward RF', () => {
  const site = siteData();
  for (const scene of ['day', 'night']) {
    const c = { ...webDefaults, ...festivalScenarios[scene], scene };
    const { nodes, people } = generate(c, site);
    assert.equal(people.length, c.attendees * 2);
    assert.equal(nodes.length, c.users + c.beacons);
    const first = people.length - 2 * distribution(c, false)[8];
    let visitors = 0;
    for (let j = first; j < people.length; j += 2) {
      const x = people[j], y = people[j + 1];
      const distance = M * Math.hypot(x - givingTree.x, y - givingTree.y);
      if (distance >= 8) continue;
      assert.ok(distance >= 2.4 && insideVenue(x, y) && walkable(x, y, 1031, 890));
      visitors++;
    }
    assert.ok(visitors > (scene === 'day' ? 12 : 0));
    assert.ok(densityOf(people)[index(givingTree.x,givingTree.y)] > 0);
  }
});

test('Giving Tree uses an existing canopy cell inside the venue and follows the tree layer', () => {
  const { x, y } = givingTree;
  assert.ok(siteData().canopy[(y - LOW) * 2 * W + x - LOW] > 0);
  assert.ok(insideVenue(x, y) && !obstructed(givingTree));
  for (const showTrees of [true, false]) {
    const labels = [];
    drawGuide({
      save() {}, restore() {}, measureText(s) { return { width: s.length * 8 }; },
      strokeText() {}, fillText(s) { labels.push(s); },
    }, { sx: u => (u - x) * 4 + 180, sy: v => (v - y) * 4 + 324, z: 4, w: 360, h: 640,
      mobile: true, festival: true, edition: true, showTrees, context: true });
    assert.equal(labels.includes('GIVING TREE'), showTrees);
  }
});
