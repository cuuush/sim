import test from 'node:test';
import assert from 'node:assert/strict';
import { siteData } from '../scripts/radio_audit.mjs';
import { distribution, festivalScenarios, generate, M, stages, webDefaults } from '../web/scene.mjs';
import { audienceThird, mainFloorAt } from '../web/venue-crowd.mjs';
import { drawGuide, venueCamera } from '../web/venue-guide.mjs';
import { structures } from '../web/structures.mjs';
import { densityOf, index } from '../web/rf.mjs';

for (const scene of ['day', 'night']) {
  test(scene + ' crowds fill all three real stage fronts and thin toward the back', () => {
    const c = { ...webDefaults, ...festivalScenarios[scene], scene };
    const { people, nodes } = generate(c, siteData());
    const density = densityOf(people);
    const counts = distribution(c, false);
    let k = 0;
    for (const [i, stage] of stages.slice(0, 3).entries()) {
      const roof = structures.find(s => s.name === stage.name);
      // Measure from the stage face, independently of the placement code.
      const a = (roof.angle + (i === 2 ? 180 : 0)) * Math.PI / 180;
      const totals = [0, 0, 0], sums = [0, 0, 0];
      let rail = 0;
      for (let j = 0; j < counts[i]; j++) {
        const x = people[k++], y = people[k++];
        const dx = (x - roof.x) * M, dy = (y - roof.y) * M;
        const back = dy * Math.cos(a) - dx * Math.sin(a) - roof.depth / 2;
        const side = dx * Math.cos(a) + dy * Math.sin(a);
        assert.ok(back >= 4, stage.name + ' has someone behind the barrier');
        if (back <= 10 && Math.abs(side) <= roof.width / 2) rail++;
        if (i === 0) assert.ok(y < 799, 'Ranch audience spilled across the tree row');
        const band = Math.floor(3 * (back - 4.1) / [190, 226, 184][i]);
        assert.equal(audienceThird(i, { x, y }), band);
        totals[band]++;
        sums[band] += density[index(x, y)];
      }
      assert.ok(rail >= 30, stage.name + ' has a gap at the rail');
      const [front, middle, rear] = sums.map((sum, j) => sum / totals[j]);
      assert.ok(front > middle && middle > rear, stage.name);
      const atStage = nodes.filter(n => n.group === i);
      assert.equal(atStage.length, distribution(c)[i]);
      assert.ok(atStage.every(n => mainFloorAt(n) === stage.name));
    }
  });
}

test('the venue shortcut frames the stages above the controls on a phone and beside the panel on desktop', () => {
  for (const [w, h, left, top, bottom] of [[320, 586, 0, 109, 248], [393, 798, 0, 109, 248], [1320, 890, 325, 70, 184]]) {
    for (const [place, ids] of [['venue', [0, 1, 2]], ['ranch', [0]], ['sherwood', [1]], ['tripolee', [2]], ['forest', [4, 5, 6]]]) {
      const { cx, cy, zoom: z } = venueCamera(place, w, h, { left, top, bottom });
      const sx = x => (x - cx) * z + w / 2, sy = y => (y - cy) * z + h / 2;
      for (const id of ids) {
        const s = stages[id];
        for (const [x,y] of [s.front, [s.x,s.y]]) {
          assert.ok(sx(x) >= left && sx(x) <= w, place);
          assert.ok(sy(y) >= top && sy(y) <= h - bottom, place);
        }
      }
      if (place !== 'venue') continue;
      for (const preview of [false, true]) {
        const ink = [];
        drawGuide({
          save() {}, restore() {}, strokeText() {}, fillText(line) { ink.push(line); },
          measureText(t) { return { width: t.length * 8 }; },
        }, { sx, sy, z, w, h, mobile: !left, festival: true, edition: true, context: true,
          preview, selected: preview && [sx(1220), sy(775)] });
        const titles = ink.join(' ');
        for (const title of ['RANCH ARENA', 'TRIPOLEE', 'SHERWOOD COURT'])
          assert.ok(titles.includes(title), title + ' missing at ' + w + ' px');
        assert.ok(!titles.includes('CAROUSEL'));
      }
    }
  }
});
