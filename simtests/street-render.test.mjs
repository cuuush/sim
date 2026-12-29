import test from 'node:test';
import assert from 'node:assert/strict';
import { drawStructures, structures } from '../web/structures.mjs';
import { vehicles } from '../web/vehicles.mjs';

const view = (x, y, z) => ({
  z, w: 390, h: 844,
  sx: (px) => 195 + (px - x) * z,
  sy: (py) => 422 + (py - y) * z,
});

test('street-scale culling keeps every roof and skips all vectors far from the venue', () => {
  let fills = 0;
  const ctx = {
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    beginPath() {}, lineTo() {}, closePath() {}, arc() {}, stroke() {},
    fill() { fills++; }, fillRect() { fills++; },
  };
  const old = globalThis.Path2D;
  try {
    globalThis.Path2D = class {
      moveTo() {}
      lineTo() {}
      closePath() {}
      arc() {}
    };
    drawStructures(ctx, 65, view(110, 100, 65));
    drawStructures(ctx, 65, view(110, 100, 65), true);
    assert.equal(fills, 0);
    for (const { x, y, name } of structures) {
      fills = 0;
      drawStructures(ctx, 65, view(x, y, 65), true);
      assert.ok(fills > 0, name);
    }
    fills = 0;
    drawStructures(ctx, 100, view(1255, 787, 100));
    assert.ok(fills > 0, 'a rotated stage crosses the viewport even with its center offscreen');
  } finally {
    if (old) globalThis.Path2D = old;
    else delete globalThis.Path2D;
  }
});

test('the parking sheet stamps every occupied pitch once and reuses it only at gesture scale', () => {
  const old = globalThis.document;
  const canvases = [];
  function context() {
    return {
      calls: 0, globalAlpha: 1,
      save() {}, restore() {}, translate() {}, transform() {}, scale() {}, rotate() {},
      beginPath() {}, roundRect() {}, moveTo() {}, lineTo() {}, closePath() {}, quadraticCurveTo() {},
      fill() {}, stroke() {}, fillRect() {},
      drawImage() { this.calls++; },
    };
  }
  try {
    globalThis.document = { createElement() {
      const ctx = context();
      const canvas = { getContext: () => ctx };
      canvases.push(canvas);
      return canvas;
    } };
    const parking = vehicles(100, 2025);
    const ctx = context();
    parking.draw(ctx, { ...view(650, 970, 1), overview: true });
    const sheet = canvases.find(c => c.width === 1024);
    assert.ok(sheet.width * sheet.height * 4 <= 6 * 1024 * 1024);
    assert.equal(sheet.getContext().calls, parking.count);
    ctx.calls = 0;
    const camp = view(446, 1030, 1.5);
    parking.draw(ctx, { ...camp, gesturing: true });
    assert.ok(ctx.calls > 0 && ctx.calls < 24);
    assert.equal(sheet.getContext().calls, parking.count);
    ctx.calls = 0;
    parking.draw(ctx, camp);
    assert.ok(ctx.calls > 100, 'full per-car detail returns at rest');
    ctx.calls = 0;
    parking.draw(ctx, { ...view(1229, 784, 4), gesturing: true });
    assert.equal(ctx.calls, 0);
  } finally {
    if (old) globalThis.document = old;
    else delete globalThis.document;
  }
});
