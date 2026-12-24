import test from 'node:test';
import assert from 'node:assert/strict';

// The festival artwork constructs these browser paths at import time.
const { Path2D, DOMMatrix } = globalThis;
globalThis.Path2D = class {
  moveTo() {}
  lineTo() {}
  addPath() {}
};
globalThis.DOMMatrix = class {
  translate() {}
};
const { MapView } = await import('../web/map.mjs');
for (const [key, value] of Object.entries({ Path2D, DOMMatrix })) {
  if (value === undefined) delete globalThis[key];
  else globalThis[key] = value;
}

function view() {
  const arcs = [],
    segments = [],
    labels = [];
  let from;
  const ctx = {
    canvas: { width: 300, height: 300 },
    setTransform() {},
    beginPath() {},
    clearRect() {},
    fillRect() {},
    stroke() {},
    fill() {},
    save() {},
    restore() {},
    setLineDash() {},
    roundRect() {},
    createRadialGradient() {
      return { addColorStop() {} };
    },
    moveTo(x, y) {
      from = [x, y];
    },
    lineTo(x, y) {
      segments.push([from, [x, y]]);
    },
    arc(x, y, r) {
      arcs.push([x, y, r]);
    },
    fillText(text) {
      labels.push([text, this.fillStyle]);
    },
  };
  return Object.assign(Object.create(MapView.prototype), {
    ctx,
    effect: ctx,
    arcs,
    segments,
    labels,
    w: 300,
    h: 300,
    cx: 150,
    cy: 150,
    zoom: 1,
    ratio: 1,
    c: { users: 3, move: true },
    layers: { users: true, links: true },
    selected: 0,
    friend: 2,
    audience: [2],
    scene: {
      nodes: [
        { x: 40, y: 50 },
        { x: 90, y: 80 },
        { x: 170, y: 90 },
      ],
    },
    view: 'signal',
    aerial: {},
    scale() {},
    actions: { placement: () => -1 },
  });
}

test('moving radios keep each route leg and the transmitter gauge at its on-air position', () => {
  const map = view();
  const events = [
    { t: 0, end: 1, from: 0, snapshot: 0, parent: -1, parentTx: -1, received: [1] },
    { t: 29, end: 31, from: 1, snapshot: 0, parent: 0, parentTx: 0, received: [2] },
  ];
  const positions = [
    [40, 50, 90, 80, 170, 90],
    [55, 61, 111, 107, 195, 99],
  ];
  const trial = {
    at: 0,
    end: 31,
    events,
    forward: [{ tx: 0 }, { tx: 1, at: 1, receivedTx: 0 }, { at: 31, receivedTx: 1 }],
  };
  map.animation = {
    trial,
    time: 30,
    fields: { positions, ambient: { active: () => [] } },
    targets: new Set([2]),
    paint() {},
    colors: new Map([[1, { hex: '#ffffff' }]]),
  };
  map.drawReplay();
  assert.deepEqual(map.animation.positions, positions[1]);
  assert.deepEqual(map.segments[0], [
    [40, 50],
    [90, 80],
  ]);
  assert.ok(map.arcs.some(([x, y, r]) => x === 90 && y === 80 && r === 10));
  map.segments.length = 0;
  map.animation.time = 31;
  map.spotlight = 2;
  map.drawReplay();
  assert.equal(map.segments.length, 8);
  for (const [a, b] of map.segments) {
    assert.deepEqual(
      [a, b],
      a[0] === 40
        ? [
            [40, 50],
            [90, 80],
          ]
        : [
            [90, 80],
            [170, 90],
          ],
    );
  }
});

test('a cutoff leaves unobserved receivers unresolved, without a miss badge or cross', () => {
  const map = view();
  map.preview = { source: 0, focus: 2, depth: [0, 1, -1], trial: { truncated: true } };
  map.draw();
  assert.deepEqual(map.missedMarkers, []);
  assert.deepEqual(map.labels, [['?', '#9bacb7']]);
  assert.equal(map.segments.length, 0);
  map.preview.trial.truncated = false;
  map.draw();
  assert.equal(map.missedMarkers[0].id, 2);
  assert.ok(map.segments.length > 0);
});
