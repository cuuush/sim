import test from 'node:test';
import assert from 'node:assert/strict';
import { People, facing, figureSize } from '../web/people.mjs';
import { looks } from '../web/attendee-art.mjs';
import { interactiveDefaults as config } from '../web/scene.mjs';

const ctx = { save() {}, restore() {}, globalAlpha: 1 };
const scene = {
  people: new Float32Array([1220, 720, 1223, 730, 1200, 723]),
  nodes: [{ person: 0, carry: 1, fx: 1, fy: 0 }, { person: 1, carry: 2, fx: -1, fy: 0 }],
};

function render() {
  const figures = new People();
  const draws = [];
  figures.wardrobe = {
    prepare() {},
    paint(ctx, code, x, y, size) { draws.push({ code, x, y, size }); },
  };
  function frame(ids, zoom, selected) {
    draws.length = 0;
    figures.begin(ctx, zoom, 850.5, scene, config);
    for (const i of ids) {
      const x = scene.people[i * 2], y = scene.people[i * 2 + 1];
      figures.add(i, x - 1190, y, x, y);
    }
    figures.finish(selected);
    return draws.slice();
  }
  return { figures, frame, draws };
}

test('festival figures retain identity across detail levels and draw in depth order without moving any radio', () => {
  const { frame } = render();
  const before = structuredClone(scene);
  const close = frame([1, 2, 0], 140);
  const far = frame([2, 0, 1], 4);
  assert.deepEqual(close.map((p) => p.y), [720, 723, 730]);
  assert.deepEqual(close.map((p) => p.code), far.map((p) => p.code));
  assert.ok(close.every((p, i) => p.size > far[i].size && p.code < looks * 24));
  assert.notEqual(close[0].code % 4, 1); // backpack
  assert.equal(close[2].code % 4, 1); // pocket
  assert.deepEqual(frame([0, 1, 2], 140, 0).map((p) => p.y), [723, 730, 720]);
  assert.deepEqual(frame([1, 2], 140, 0), close.slice(1));
  assert.ok(figureSize(50, 2) < figureSize(50, 0));
  assert.deepEqual(scene, before);
});

test('walking direction, pose and identity survive a rewind and changing frame sizes', () => {
  const { figures, draws } = render();
  const sample = (fraction, count) => {
    figures.begin(ctx, 40, 852, scene, config, count);
    figures.add(0, 100, 200, 1220, 720, -4, 1, fraction);
    figures.finish();
    return draws.pop();
  };
  const a = sample(0.1, 3);
  const b = sample(0.4, 1);
  assert.equal(a.code % looks, b.code % looks);
  assert.equal(Math.floor(a.code / looks) % 6, facing(-4, 1));
  assert.ok(Math.floor(a.code / looks) >= 12);
  assert.equal(figures.next.length, 1);
  assert.deepEqual(sample(0.1, 3), a);
  figures.release();
  assert.equal(figures.scene, null);
  assert.deepEqual(sample(0.1, 3), a);
});

test('a bounded stage image reuses the same world anchors and invalidates after changes', () => {
  const { figures, draws } = render();
  const original = globalThis.document;
  const target = { ...ctx, setTransform() {}, clearRect() {} };
  const copies = [];
  const image = { getContext: () => target };
  const map = {
    ctx: { drawImage: (_, ...geometry) => copies.push(geometry) },
    scene, c: config, cx: 1220, cy: 720, zoom: 10, w: 390, h: 844, ratio: 2,
    peopleTiles: new Map([[19 + 32 * 11, [0, 2, 4]]]),
  };
  try {
    globalThis.document = { createElement: () => image };
    figures.stationary(map);
    assert.equal(draws.length, 3);
    assert.ok(image.width * image.height * 4 <= 6 * 1024 * 1024);
    map.cx += 2;
    map.zoom = 10.5;
    figures.stationary(map);
    assert.equal(draws.length, 3);
    const [left, top, width, height] = copies.at(-1);
    assert.equal(left + width / 2, 195 - 21);
    assert.equal(top + height / 2, 422);
    map.scene = structuredClone(scene);
    figures.stationary(map);
    assert.equal(draws.length, 6);
    map.cx += 100;
    figures.stationary(map);
    assert.equal(draws.length, 6);
    assert.equal(figures.tile.cx, map.cx);
    figures.release();
    assert.equal(image.width, 0);
    assert.equal(figures.tile, null);
  } finally {
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
  }
});
