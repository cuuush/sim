import test from 'node:test';
import assert from 'node:assert/strict';
import { grid } from '../scripts/radio_audit.mjs';
import { LOW, M, W } from '../web/scene.mjs';
import { structureGrid } from '../web/structure-loss.mjs';
import { mainFloorAt, obstructed, walkable } from '../web/venue-crowd.mjs';
import { restroomBanks } from '../web/venue-restrooms.mjs';

test('the eleven venue restroom icons map to clear ground outside the main dance floors', () => {
  const canopy = new Uint8Array(grid('canopy'));
  const roofs = structureGrid(true);
  assert.equal(restroomBanks.length, 11);
  assert.equal(new Set(restroomBanks.map(b => b.pixel.join(','))).size, 11);
  for (const b of restroomBanks) {
    const a = b.angle * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    // Sample the middle and both long edges, including the ends of each row.
    const n = Math.ceil(4 * b.width);
    for (let i = 0; i <= n; i++) {
      const u = (i / n - 0.5) * b.width / M;
      for (const v of [-b.depth / 2, 0, b.depth / 2]) {
        const x = b.x + u * c - v * s / M, y = b.y + u * s + v * c / M;
        const k = (Math.floor(y) - LOW) * 2 * W + Math.floor(x) - LOW;
        assert.equal(canopy[k], 0, b.name);
        assert.equal(roofs[k], 0, b.name);
        assert.equal(mainFloorAt({ x, y }), undefined, b.name);
        assert.ok(obstructed({ x, y }), b.name);
      }
    }
  }
});

test('walkers can pass along each restroom aisle but cannot walk through a row', () => {
  for (const b of restroomBanks) {
    const a = b.angle * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    const half = b.width / (2 * M), aisle = (b.depth / 2 + 1) / M;
    const x = b.x - s * aisle, y = b.y + c * aisle;
    assert.ok(walkable(x - half * c, y - half * s, x + half * c, y + half * s), b.name);
    assert.ok(!walkable(x, y, b.x + s * aisle, b.y - c * aisle), b.name);
  }
});
