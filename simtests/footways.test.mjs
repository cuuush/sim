import { test } from 'node:test';
import assert from 'node:assert/strict';
import { traceFootways, venueGates, avenueWidth, trailWidth, avenues, trails, entries } from '../web/footways.mjs';
import { LOW, M, W } from '../web/scene.mjs';
import { grid } from '../scripts/radio_audit.mjs';
import { structures } from '../web/structures.mjs';
import { fencePanels, fenceRuns, insideVenue, serviceGate } from '../web/perimeter.mjs';
import { clearQueueRail, ga, gatePosition, gateWings } from '../web/entrance.mjs';
import { campAt } from '../web/camping.mjs';
import { mainFloorAt, obstructed, walkable } from '../web/venue-crowd.mjs';

test('the north service lane stops at a closed gate between the two stages', () => {
  const { x, y } = serviceGate;
  assert(!insideVenue(x, y - 2) && insideVenue(x, y + 2));
  assert(!walkable(x, y - 2, x, y + 2));
  const north = structures.filter(s => s.name.startsWith('North lot'));
  assert.equal(north.length, 7);
  for (const s of north) assert(!insideVenue(s.x, s.y), s.name);
});

test('the main avenue keeps passersby clear of the queue divider metal', () => {
  for (let i = 0; i <= ga.lanes; i++) {
    const v = (i - ga.lanes / 2) * ga.pitch;
    for (const sign of [1, -1]) {
      const p = clearQueueRail(gatePosition(-12, v + sign * 0.01));
      const center = gatePosition(-12, v);
      assert.ok(Math.hypot(p.x - center.x, p.y - center.y) * M > 0.2);
      assert.deepEqual(clearQueueRail({ ...p }), p);
    }
  }
  assert.deepEqual(clearQueueRail(gatePosition(-30, 0)), gatePosition(-30, 0));
});
import { drawGuide, venueCamera } from '../web/venue-guide.mjs';
import { sherwoodFixtures } from '../web/sherwood-art.mjs';

test('the public boundary connects the GA wings with just three gaps at Good Life', () => {
  const tips = gateWings.map(s => gatePosition(0, s.side * (ga.bays * ga.bay / 2 + s.width)));
  const ends = [];
  let last = [tips[0].x, tips[0].y];
  for (const [, ...xy] of fenceRuns) {
    if (last[0] !== xy[0] || last[1] !== xy[1]) ends.push([last, xy.slice(0, 2)]);
    last = xy.slice(-2);
  }
  assert.deepEqual(last, [tips[1].x, tips[1].y]);
  assert.equal(ends.length, 3);
  for (const [i, [a, b]] of ends.entries()) {
    const [x, y] = venueGates[i+1];
    const line = trails.find(p => p[0] === x && p[1] === y);
    for (const [u,v] of [a,b]) {
      assert.ok(u > x && Math.hypot(u - line.at(-2), v - line.at(-1)) < 6,
        'each fence must reach the camp junction');
    }
    assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > trailWidth);
  }
});

test('the three Good Life lines start by the venue and point back along the camp approaches', () => {
  const checks = entries.slice(1);
  const expected = [
    'Sherwood Tent Only',
    'Good Life',
    'Good Life',
  ];
  const canopy = new Uint8Array(grid('canopy'));
  assert.equal(checks.length, expected.length);
  for (const [i, { x, y, angle, length }] of checks.entries()) {
    const camp = expected[i];
    assert.equal(canopy[(Math.floor(y) - LOW) * 2 * W + Math.floor(x) - LOW], 0);
    assert.equal(campAt(x, y), null);
    assert.ok(trails.some(line => line.at(-2) === x && line.at(-1) === y && line.at(-4) < x));
    const approach = trails.find(line => line[0] === x && line[1] === y);
    assert.equal(campAt(approach.at(-2), approach.at(-1)), camp);
    const dx = approach[2] - x, dy = approach[3] - y;
    assert.ok(dx > 0 && Math.hypot(dx, dy) > length);
    assert.ok(Math.abs(dx * Math.sin(angle) - dy * Math.cos(angle)) < 1e-8);
    assert.ok(dx * Math.cos(angle) + dy * Math.sin(angle) < 0);
    assert.equal(campAt(x - length * Math.cos(angle), y - length * Math.sin(angle)), null);
  }
});

test('the three entrances meet the landmarks shown on the venue and camping guides', () => {
  const find = name => structures.find(s => s.name === name);
  const [, court, forest, ranch] = entries;
  const bar = find('Sherwood Court · east bar'), store = find('Sherwood Court · east store');
  const honeycomb = find('Honeycomb'), village = find('Good Life Stage');
  assert.ok(bar.y < court.y && court.y < store.y);
  assert.ok(court.x > find('Sherwood Court').x && court.x < Math.min(bar.x, store.x));
  assert.ok(forest.x > honeycomb.x && forest.x < village.x);
  assert.ok(forest.y > honeycomb.y && forest.y < village.y);
  assert.ok(ranch.x > find('Ranch Arena').x && ranch.x < village.x);
  assert.ok(ranch.y > village.y && ranch.y < find('Ranch Arena').y);
  for (const [gate, site] of [[court, bar], [forest, honeycomb], [ranch, village]]) {
    assert.ok(Math.hypot(gate.x - site.x, gate.y - site.y) * M < 120, site.name);
  }
});

test('the Sherwood viewing platform and water stations leave the dance floor clear', () => {
  const canopy = new Uint8Array(grid('canopy'));
  const counts = {};
  const icons = new Set();
  for (const s of sherwoodFixtures) {
    const label = s.kind + ' at ' + s.pixel;
    counts[s.kind] = (counts[s.kind] || 0) + 1;
    icons.add(s.pixel.join(','));
    assert.equal(mainFloorAt(s), undefined, label);
    assert.equal(canopy[(Math.floor(s.y) - LOW) * 2 * W + Math.floor(s.x) - LOW], 0, label);
    assert.equal(obstructed(s), false, label);
  }
  assert.equal(icons.size, sherwoodFixtures.length);
  assert.deepEqual(counts, { access: 1, water: 3 });
});

test('all venue paths stay walkable with no dead ends at the Sherwood bar or Wander Whirled', () => {
  const neighbors = new Map();
  for (const line of [...avenues, ...trails]) {
    for (let i = 0; i + 3 < line.length; i += 2) {
      const [x, y, a, b] = line.slice(i, i + 4);
      assert.ok(walkable(x, y, a, b, 2.2), 'blocked segment ' + [x, y, a, b]);
      for (const [u, v] of [[x, y], [a, b]]) {
        if (v > 460 || campAt(u, v)) continue;
        const key = u + ',' + v;
        neighbors.set(key, (neighbors.get(key) || 0) + 1);
      }
    }
  }
  for (const [key, n] of neighbors) assert.ok(n >= 2, 'dead end at ' + key);
});

test('festival overview labels all three Good Life checks on phones and desktop', () => {
  for (const [w, h, left, top, bottom] of [[393, 798, 0, 109, 248], [1320, 890, 325, 70, 184]]) {
    const { cx, cy, zoom: z } = venueCamera('venue', w, h, { left, top, bottom });
    const ink = [];
    drawGuide({
      save() {}, restore() {}, strokeText() {}, fillText(line) { ink.push(line); },
      measureText(line) { return { width: line.length * 7 }; },
    }, {
      sx: x => (x - cx) * z + w / 2, sy: y => (y - cy) * z + h / 2,
      z, w, h, mobile: !left, festival: true, edition: true, context: true,
    });
    assert.equal(ink.filter(line => line === 'GL GATE').length, 3);
  }
});

// Sample the same canvas segments rendered on both base maps, including
// their rounded bends. Coordinates and stroke widths use 1.5 m map units.
test('venue walkways pass through all gates and clear the rotated footprint of each structure', () => {
  const samples = [];
  function pen(width) {
    let x, y;
    return {
      moveTo(a, b) {
        x = a;
        y = b;
      },
      lineTo(a, b) {
        this.quadraticCurveTo((x + a) / 2, (y + b) / 2, a, b);
      },
      quadraticCurveTo(u, v, a, b) {
        const n = Math.ceil(2 * (Math.hypot(u - x, v - y) + Math.hypot(a - u, b - v)));
        for (let i = 0; i <= n; i++) {
          const t = i / n,
            r = 1 - t;
          samples.push([
            r * r * x + 2 * t * r * u + t * t * a,
            r * r * y + 2 * t * r * v + t * t * b,
            width / 2,
          ]);
        }
        x = a;
        y = b;
      },
    };
  }
  traceFootways(pen(avenueWidth), pen(trailWidth));
  for (const [x, y] of venueGates) {
    assert.ok(
      samples.some(([a, b]) => Math.hypot(x - a, y - b) < 1),
      'gate at ' + [x, y],
    );
  }
  for (const s of [...structures, ...fencePanels]) {
    const angle = (s.angle * Math.PI) / 180;
    const c = Math.cos(angle),
      t = Math.sin(angle);
    for (const [x, y, radius] of samples) {
      const u = Math.abs((x - s.x) * c + (y - s.y) * t) - s.width / (2 * M);
      const v = Math.abs((y - s.y) * c - (x - s.x) * t) - s.depth / (2 * M);
      assert.ok(Math.hypot(Math.max(0, u), Math.max(0, v)) > radius, s.name);
    }
  }
});
