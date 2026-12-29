import test from 'node:test';
import assert from 'node:assert/strict';
import { M } from '../web/map-scale.mjs';
import { entries, visitor } from '../web/footways.mjs';
import { structures } from '../web/structures.mjs';
import { ga, audienceTent, sunShades, entranceScreens, gateFences } from '../web/entrance.mjs';
import { obstructed } from '../web/venue-crowd.mjs';
import { random } from '../web/random.mjs';
import { publicSpaces } from '../web/public-spaces.mjs';

test('the GA queue fits between the two-tower arch and all fourteen canopy bays', () => {
  const entry = entries[0], rng = random(2026);
  const across = entry.lanes * entry.pitch * M;
  const roof = entranceScreens.find(s => s.name === 'GA gate · checkpoint tents');
  assert.ok(roof.width > across && roof.width === 14 * ga.bay);
  assert.ok(entry.length * M < -ga.arch);
  assert.equal(gateFences.filter(s => s.height === 1.2).length, entry.lanes + 1);
  const tails = Array(entry.lanes).fill(0);
  for (let k = 0; k < 500; k++) {
    const p = visitor(rng, 25 * k + 1, true);
    const dx = (p.x - entry.x) * M, dy = (p.y - entry.y) * M;
    const back = -(dx * Math.cos(entry.angle) + dy * Math.sin(entry.angle));
    const v = dy * Math.cos(entry.angle) - dx * Math.sin(entry.angle);
    const lane = k % entry.lanes;
    const center = (lane + 0.5) * ga.pitch - across / 2;
    assert.ok(back > roof.depth / 2 && back <= ga.length);
    assert.ok(back > tails[lane]);
    assert.ok(Math.abs(v - center) < ga.pitch / 2 - 0.25);
    assert.ok(!obstructed(p));
    tails[lane] = back;
  }
  assert.ok(Math.max(...tails) - Math.min(...tails) > 4);
});

test('both continuous Main Street fronts flank the workshop, seating and through traffic', () => {
  const fronts = structures.filter(s => s.name.startsWith('Main Street · ') && s.kind !== 'truck');
  const workshop = fronts.find(s => s.name.endsWith('Brainery'));
  const middle = (Math.min(...fronts.map(s => s.x - s.width / (2 * M))) +
    Math.max(...fronts.map(s => s.x + s.width / (2 * M)))) / 2;
  assert.ok(Math.abs(workshop.x - middle) < 1 && Math.abs(audienceTent.x - middle) < 1);
  assert.ok(audienceTent.y - audienceTent.depth / (2 * M) < 1002, 'roof reaches the middle of the street');
  const [west, east, rainbow] = sunShades;
  assert.ok(west.x < east.x && east.x < workshop.x && workshop.x < rainbow.x);
  for (const sign of [-1, 1]) {
    const row = fronts.filter(s => (s.y - 998) * sign > 0);
    const frontage = row.reduce((sum, s) => sum + s.width, 0);
    const span = Math.max(...row.map(s => s.x * M + s.width / 2)) -
      Math.min(...row.map(s => s.x * M - s.width / 2));
    assert.ok(frontage > 230 && frontage / span > 0.93);
  }
  assert.ok(workshop.y > audienceTent.y && audienceTent.y > 998);
  const seats = [audienceTent, ...sunShades.filter(s => s.name.startsWith('Main Street · '))];
  for (const s of seats) assert.ok(!obstructed(s), s.name);
  const inside = new Set(), rng = random(19), spaces = publicSpaces(null, 0, 0, true);
  for (let i = 0; i < 1000; i++) {
    const p = spaces.sample(rng, 25 * i + 7, 0);
    for (const seat of seats)
      if (Math.abs(p.x - seat.x) < seat.width / (2 * M) && Math.abs(p.y - seat.y) < seat.depth / (2 * M))
        inside.add(seat);
  }
  assert.equal(inside.size, seats.length);
});

test('the GA screening tents, arches, fences and shade roofs remain distinct from solid buildings', () => {
  for (const [i, s] of entranceScreens.entries()) {
    assert.ok(s.width > 0 && s.depth > 0 && s.height > 0);
    assert.ok(['arch', 'fence', 'openCanopy'].includes(s.rfClass));
    assert.ok(!obstructed(s), s.name);
    for (const other of [...structures, ...entranceScreens.slice(0, i)]) {
      // Separating-axis test. Touching is permitted at roof supports.
      function span(rect, angle) {
        const a = rect.angle * Math.PI / 180 - angle;
        return (rect.width * Math.abs(Math.cos(a)) + rect.depth * Math.abs(Math.sin(a))) / 2;
      }
      const clear = [s.angle, s.angle + 90, other.angle, other.angle + 90].some(degrees => {
        const a = degrees * Math.PI / 180;
        const delta = M * ((s.x - other.x) * Math.cos(a) + (s.y - other.y) * Math.sin(a));
        return Math.abs(delta) + 1e-6 >= span(s, a) + span(other, a);
      });
      assert.ok(clear, s.name + ' overlaps ' + other.name);
    }
  }
});
