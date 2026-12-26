import { test } from 'node:test';
import assert from 'node:assert/strict';
import { traceFootways, venueGates, avenueWidth, trailWidth } from '../web/footways.mjs';
import { M } from '../web/scene.mjs';
import { structures } from '../web/structures.mjs';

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
  for (const s of structures) {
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
