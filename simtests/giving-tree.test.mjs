import test from 'node:test';
import assert from 'node:assert/strict';
import { siteData } from '../scripts/radio_audit.mjs';
import { givingTree, sunArch, sunBays } from '../web/entrance.mjs';
import { avenues, avenueWidth } from '../web/footways.mjs';
import { M, LOW, W } from '../web/scene.mjs';
import { insideVenue } from '../web/perimeter.mjs';
import { obstructed } from '../web/venue-crowd.mjs';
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
