import test from 'node:test';
import assert from 'node:assert/strict';
import { maze, mazePanels } from '../web/maze.mjs';
import { M } from '../web/map-scale.mjs';
import { obstructed, walkable, clearingAt } from '../web/venue-crowd.mjs';
import { venueCamera } from '../web/venue-guide.mjs';
import { venueGates } from '../web/footways.mjs';

test('the Sherwood shortcut frames both ends of the maze above the phone sheet', () => {
  for (const [w, h, left, top, bottom] of [[320,586,0,109,248], [375,758,0,109,248], [393,798,0,109,248], [1280,836,340,70,184]]) {
    const { cx, cy, zoom } = venueCamera('sherwood', w, h, { left, top, bottom });
    const [gx, gy] = venueGates[1];
    if ((gy - cy) * zoom + h / 2 < 345) assert.ok((gx - cx) * zoom + w / 2 < w - 66);
    for (const panel of mazePanels) {
      const a = panel.angle * Math.PI / 180;
      for (const s of [-1, 1]) {
        const dx = panel.x + s * panel.width / (2 * M) * Math.cos(a) - cx;
        const dy = panel.y + s * panel.width / (2 * M) * Math.sin(a) - cy;
        const x = dx * zoom + w / 2, y = dy * zoom + h / 2;
        assert.ok(x > left && x < w && y > top && y < h - bottom);
      }
    }
  }
});

test('the drawn fence turns block walking and leave Center Stage accessible from the south', () => {
  const angle = maze.angle * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  let count = 0;
  for (const wall of maze.walls) {
    for (let i = 2; i < wall.length; i += 2) {
      const u = (wall[i - 2] + wall[i]) / 2, v = (wall[i - 1] + wall[i + 1]) / 2;
      const x = maze.x + c * u - s * v, y = maze.y + s * u + c * v;
      assert.ok(obstructed({ x, y }), 'unblocked panel at ' + [x, y]);
      const normal = angle + (wall[i] === wall[i - 2] ? 0 : Math.PI / 2);
      const dx = (maze.thickness / 2 + 1 / M) * Math.cos(normal);
      const dy = (maze.thickness / 2 + 1 / M) * Math.sin(normal);
      assert.ok(!walkable(x - dx, y - dy, x + dx, y + dy));
      count++;
    }
  }
  assert.equal(count, mazePanels.length);
  assert.ok(walkable(1126, 381, 1127, 350, 2.2), 'open entrance from Sherwood Forest');
  assert.ok(walkable(1127, 350, 1123, 320, 2.2), 'clear approach to Center Stage');
});

test('no audience pockets are sealed off inside the fenced maze', () => {
  // Walk the garden on a 75 cm grid, from the trail junction through
  // the gaps. Use real collision checks for every step, including turns.
  const width = 180, height = 190;
  const x = i => 1080 + (i % width) / 2, y = i => 291 + Math.floor(i / width) / 2;
  const open = new Uint8Array(width * height);
  for (let i = 0; i < open.length; i++) open[i] = !obstructed({ x: x(i), y: y(i) });
  const queue = [(381 - 291) * 2 * width + (1126 - 1080) * 2];
  open[queue[0]] = 0;
  for (let j = 0; j < queue.length; j++) {
    const i = queue[j];
    for (const next of [i - 1, i + 1, i - width, i + width]) {
      if (!open[next] || Math.abs(x(next) - x(i)) > 0.5) continue;
      if (!walkable(x(i), y(i), x(next), y(next))) continue;
      open[next] = 0;
      queue.push(next);
    }
  }
  for (let i = 0; i < open.length; i++) {
    if (open[i]) assert.ok(!clearingAt(3, { x: x(i), y: y(i) }), 'trapped at ' + [x(i), y(i)]);
  }
});

test('festival map paints the complete maze at overview and individual-radio zoom', async () => {
  const { Path2D, DOMMatrix } = globalThis;
  try {
    globalThis.Path2D = class {
      lines = [];
      moveTo(x, y) { this.lines.push([x, y]); }
      lineTo(x, y) { this.lines.at(-1)?.push(x, y); }
      quadraticCurveTo() {} addPath() {} arc() {} closePath() {}
    };
    globalThis.DOMMatrix = class {
      translate() { return this; }
      scale() { return this; }
    };
    const { Festival } = await import('../web/festival.mjs');
    const map = Object.create(Festival.prototype);
    map.texture = { setTransform() {} };
    const ctx = {
      save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, fillRect() {}, fill() {}, clip() {}, setLineDash() {},
      createRadialGradient() { return { addColorStop() {} }; },
      stroke(path) {
        if (path.lines?.[0]?.[0] === maze.walls[0][0] && this.globalAlpha === 1) {
          assert.deepEqual(path.lines, maze.walls);
          this.painted = true;
        }
      },
    };
    for (const z of [0.52, 2, 3.5, 5, 12, 36, 65]) {
      ctx.painted = false;
      ctx.globalAlpha = 1;
      map.draw(ctx, {
        z, w: 160, h: 160, sx: x => 80 + (x - mazePanels[0].x) * z, sy: y => 80 + (y - mazePanels[0].y) * z,
        venue2026: true, stageRoofs: true, layers: { camps: true, structures: true, cars: true },
      });
      assert.ok(ctx.painted, 'missing maze at zoom ' + z);
    }
  } finally {
    for (const [key, value] of Object.entries({ Path2D, DOMMatrix })) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});
