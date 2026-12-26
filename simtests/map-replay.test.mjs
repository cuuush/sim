import test from 'node:test';
import assert from 'node:assert/strict';
import { trailLength } from '../web/hops.mjs';

// The festival artwork constructs these browser paths at import time.
const { Path2D, DOMMatrix } = globalThis;
globalThis.Path2D = class {
  moveTo() {}
  lineTo() {}
  quadraticCurveTo() {}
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
    figures: { release() {} },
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

test('the friend ring wins over nearby bystanders and the closest moving group member wins overlapping taps', () => {
  const map = view();
  map.animation = { scenario: true, targets: new Set([2]), positions: [40, 50, 100, 90, 110, 90] };
  for (let x = -10; x <= 10; x++)
    for (let y = -10; y <= 10; y++) {
      if (Math.hypot(x, y) <= 10) assert.equal(map.nearest(110 + x, 90 + y, 13, true), 2);
    }
  map.animation.targets.add(1);
  assert.equal(map.nearest(102, 90, 13, true), 1);
  assert.equal(map.nearest(108, 90, 13, true), 2);
  map.missedMarkers = [{ id: 1, x: 108, y: 90, count: 1 }];
  assert.equal(map.nearest(108, 90, 13, true), 1);
});

test('a phone Review frames the delivery route above the sheet and restores the prior camera', () => {
  const map = view();
  map.redraw = () => {};
  map.scene.nodes[1].y = 230;
  const trial = {
    events: [
      { from: 0, parentTx: -1 },
      { from: 1, parentTx: 0 },
    ],
    forward: [{}, {}, { at: 1, receivedTx: 1 }],
  };
  map.frameReview(trial, 175);
  for (const p of map.scene.nodes) {
    const y = (p.y - map.cy) * map.zoom + map.h / 2;
    assert.ok(y >= 40 && y <= 135);
  }
  map.restoreReview();
  assert.deepEqual([map.cx, map.cy, map.zoom], [150, 150, 1]);
});

test('moving radios keep each route leg and the hop marker at its on-air position', () => {
  const map = view();
  const events = [
    { t: 0, end: 1, from: 0, snapshot: 0, parent: -1, parentTx: -1, received: [1] },
    { t: 29, end: 31, wave: 1, from: 1, snapshot: 0, parent: 0, parentTx: 0, received: [2] },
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
    fields: { positions },
    scenario: true,
    targets: new Set([2]),
    paint() {},
  };
  map.drawReplay();
  assert.deepEqual(map.animation.positions, positions[1]);
  assert.equal(map.animation.waypoint, 1);
  assert.deepEqual(map.segments[0], [
    [40, 50],
    [90, 80],
  ]);
  assert.ok(map.arcs.some(([x, y, r]) => x === 90 && y === 80 && r === 8));
  map.segments.length = 0;
  map.animation.time = 31;
  map.spotlight = 2;
  map.drawReplay();
  // Two first-reception links, then the delivery and inspected paths.
  assert.equal(map.segments.length, 10);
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

test('quiet scenario frames can be reused without freezing walking or reverse seeking', () => {
  const map = view();
  const trial = {
    at: 10,
    end: 45,
    snapshot: 0,
    events: [
      { t: 1, end: 2, from: 0, snapshot: 0, received: [1] },
      { t: 44, end: 45, from: 1, snapshot: 1, received: [] },
    ],
    forward: [{ tx: 0 }, { tx: 1, at: 2, receivedTx: 0 }, {}],
  };
  const positions = [
    [40, 50, 90, 80, 170, 90],
    [55, 61, 111, 107, 195, 99],
  ];
  const fields = { positions };
  let paints = 0;
  map.animation = { trial, fields, scenario: true, paint: () => paints++ };
  const seek = (t) => map.seek(trial, fields, t, map.audience, true);
  seek(3);
  seek(19);
  assert.equal(paints, 1);
  assert.equal(map.animation.positions, positions[0]);
  seek(20);
  assert.equal(map.animation.positions, positions[1]);
  seek(19);
  assert.equal(map.animation.positions, positions[0]);
  assert.equal(paints, 3);
});

test('an ACK can reach a relay without reaching the sender and without adding a forward hop', () => {
  const map = view();
  const trial = {
    at: 0,
    end: 1.5,
    snapshot: 0,
    events: [
      { t: 0, end: 0.3, from: 0, wave: 0, parent: -1, snapshot: 0, received: [2] },
      { t: 0.4, end: 0.75, from: 2, wave: 0, reply: true, parent: -1, snapshot: 0, received: [1] },
      { t: 1, end: 1.5, from: 1, wave: 1, reply: true, parent: 2, parentTx: 1, snapshot: 0, received: [] },
    ],
    forward: [{ tx: 0 }, {}, { at: 0.3, receivedTx: 0 }],
    backward: [{ at: null }, { at: 0.75, receivedTx: 1, tx: 2 }, { tx: 1 }],
  };
  const overview = { duration: trial.end, highlight: -1 };
  map.animation = {
    trial,
    targets: new Set(),
    overview,
    paint() {},
    ink: () => ({ hex: '#ffbf57' }),
  };
  const links = (time) => {
    map.animation.time = time;
    map.segments.length = 0;
    map.drawReplay();
    return [...map.segments];
  };
  const data = [
    [40, 50],
    [170, 90],
  ];
  const ack = [
    [170, 90],
    [90, 80],
  ];
  assert.deepEqual(links(0.74), [data]);
  assert.deepEqual(links(0.75), [data, ack]);
  assert.deepEqual(links(1.5), [data, ack]);
  overview.highlight = 0;
  assert.deepEqual(links(1.5), [data]);
});

test('the opening camera includes the relay tree and ignores later transmissions', () => {
  const map = view();
  map.padding = () => ({ left: 0, top: 12, bottom: 30 });
  map.redraw = () => {};
  map.c.move = false;
  const trial = {
    events: [
      { t: 1, end: 2, from: 0, snapshot: 0, received: [1] },
      { t: 3, end: 4, from: 1, snapshot: 0, received: [2] },
      { t: 8, end: 9, from: 1, snapshot: 1, received: [2] },
    ],
  };
  const fields = {
    positions: [
      [40, 50, 590, 600, 170, 90],
      [40, 50, 1600, 1400, 170, 90],
    ],
  };
  map.fitPair(trial, fields, 4);
  for (const [x, y] of [
    [40, 50],
    [590, 600],
    [170, 90],
  ]) {
    const px = (x - map.cx) * map.zoom + 150,
      py = (y - map.cy) * map.zoom + 150;
    assert.ok(px >= 0 && px < 260 && py >= 12 && py < 270);
  }
  assert.ok(map.zoom > 0.3);
});

test('hop highlights preserve first-reception links, fade before idle and clear on rewind', () => {
  const map = view();
  const events = [
    { t: 1, end: 1.2, wave: 0, from: 0, parent: -1, snapshot: 0, received: [1] },
    { t: 2, end: 2.2, wave: 1, from: 1, parent: 0, parentTx: 0, snapshot: 0, received: [2] },
  ];
  const trial = {
    at: 0,
    end: 2.2,
    events,
    forward: [{ tx: 0 }, { at: 1.2, receivedTx: 0, tx: 1 }, { at: 2.2, receivedTx: 1, tx: -1 }],
  };
  const overview = { speed: 0.5, duration: 2.2, highlight: -1, settle: 0 };
  const audience = [];
  const fields = { positions: {} };
  let trails;
  map.animation = {
    trial,
    fields,
    scenario: true,
    ink: () => ({ hex: '#61dfff' }),
    paint: (...args) => {
      trails = args.at(-1);
    },
  };
  function seek(time) {
    map.segments.length = 0;
    map.seek(trial, fields, time, audience, true, overview);
    return map.segments.slice();
  }
  const direct = [
    [40, 50],
    [90, 80],
  ];
  const relay = [
    [90, 80],
    [170, 90],
  ];
  assert.deepEqual(seek(1.19), []);
  assert.deepEqual(seek(1.2), [direct]);
  assert.equal(trails[0].level, 1);
  assert.deepEqual(seek(1.5), [direct]);
  assert.ok(trails[0].level > 0 && trails[0].level < 1);
  assert.deepEqual(seek(1.98), [direct]);
  assert.deepEqual(trails, []);
  assert.deepEqual(seek(2.2), [direct, relay]);
  assert.equal(map.animation.recent[2], 1);
  overview.settle = trailLength;
  assert.deepEqual(seek(2.2), [direct, relay]);
  assert.equal(map.animation.recent[2], 0);
  overview.highlight = 1;
  assert.deepEqual(seek(2.2), [relay]);
  overview.highlight = 0;
  assert.deepEqual(seek(2.2), [direct]);
  overview.settle = 0;
  assert.deepEqual(seek(1.1), []);
  assert.deepEqual(trails, []);
});

test('overlapping misses have a steady, text-free marker while panning and still select a missed radio', () => {
  const map = view();
  map.zoom = 0.5;
  map.audience = [];
  map.friend = -1;
  map.scene.nodes[2] = { x: 94, y: 82 };
  map.preview = { source: 0, focus: -1, depth: [0, -1, -1], trial: { truncated: false } };
  for (const cx of [150, 131, 122, 110]) {
    map.cx = cx;
    map.draw();
    assert.deepEqual(map.labels, []);
    assert.equal(map.missedMarkers.length, 1);
    const { id, x, y } = map.missedMarkers[0];
    assert.equal(id, 1);
    assert.equal(map.nearest(x, y, 14, true), 1);
  }
  map.zoom = 4;
  map.cx = 90;
  map.cy = 80;
  map.draw();
  assert.equal(map.missedMarkers.length, 2);
  assert.deepEqual(map.labels, []);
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

test('several field samples in one frame refresh the live layer only once', t => {
  const raf = globalThis.requestAnimationFrame, queue = [];
  t.after(() => raf ? globalThis.requestAnimationFrame = raf : delete globalThis.requestAnimationFrame);
  globalThis.requestAnimationFrame = fn => queue.push(fn);
  const map = Object.create(MapView.prototype);
  const event = { from: 1, snapshot: 0, t: 0, end: 1 };
  let drawn = 0;
  map.live = {time: .5, trial: {events: [event]}, draw(){ drawn++; }};
  map.refreshField({ ...event, snapshot: 1 });
  assert.equal(queue.length, 0);
  for (let i = 0; i < 4; i++) map.refreshField(event);
  assert.equal(queue.length, 1);
  queue.shift()();
  assert.equal(drawn, 1);
  map.refreshField(event);
  map.paintEffects();
  queue.shift()();
  assert.equal(drawn, 2);
});
