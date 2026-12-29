// How many handhelds are actually walking at any one time? Hold the complete
// 50,000-person crowd fixed and vary who carries a radio. No packet simulation.
import assert from 'node:assert/strict';
import { siteData } from './radio_audit.mjs';
import { webDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { radioMovement, routeMinutes } from '../web/set-motion.mjs';

const site = siteData();
const seeds = process.argv.slice(2).map(Number);
if (!seeds.length) for (let i = 42; i < 62; i++) seeds.push(i);
console.log('scene,pattern,seed,departed,mean_walking_first_10min,peak_walking,first_peak_second,walking_at_10min,crowd_end_minute');
for (const scene of ['day', 'night']) {
  const config = { ...webDefaults, ...festivalScenarios[scene], scene, move: true };
  const layouts = seeds.map(seed => generate({ ...config, seed }, site));
  const people = layouts[0].people;
  for (const base of layouts) assert.deepEqual(base.people, people);
  for (const setMotion of ['during', 'change']) {
    const c = { ...config, setMotion };
    const minutes = routeMinutes(layouts[0], c);
    for (const [index, layout] of layouts.entries()) {
      const base = { people, nodes: layout.nodes, floorMask: layout.floorMask };
      let peak = 0, first = 0, sum = 0, atTen, last;
      for (let t = 1; t <= minutes * 60; t++) {
        const now = radioMovement(base, c, t);
        if (last) assert.ok(now.departed >= last.departed);
        if (now.enRoute > peak) {
          peak = now.enRoute;
          first = t;
        }
        if (t <= 600) sum += now.enRoute;
        if (t === 600) atTen = now;
        last = now;
      }
      assert.equal(last.enRoute, 0);
      assert.equal(last.departed, atTen.departed);
      console.log([scene, setMotion, seeds[index], last.departed, (sum / 600).toFixed(2),
        peak, first, atTen.enRoute, minutes].join(','));
    }
  }
}
