import { receivers } from '../web/receivers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { atTime, decoded, decodedPath, groupReach, pulseFields, transmitted } from '../web/pulse.mjs';
import { defaults, W } from '../web/scene.mjs';
import { field } from '../web/rf.mjs';

const events = [
  { from: 0, parent: -1, parentTx: -1, wave: 0, reply: false, t: 0.1, end: 0.3, snapshot: 0, received: [1] },
  {
    from: 1,
    parent: 0,
    parentTx: 0,
    parentDbm: -90,
    wave: 1,
    reply: false,
    t: 0.45,
    end: 0.65,
    snapshot: 1,
    received: [2],
  },
  { from: 2, parent: -1, parentTx: -1, wave: 0, reply: true, t: 0.86, end: 1, snapshot: 1, received: [0] },
];
const trial = {
  events,
  snapshot: 0,
  end: 1,
  forward: [
    { at: null, parent: -1, tx: 0 },
    { at: 0.3, parent: 0, tx: 1, receivedTx: 0, dbm: -90 },
    { at: 0.65, parent: 1, tx: -1, receivedTx: 1, dbm: -80 },
  ],
  backward: [
    { at: 1, parent: 2, tx: -1, receivedTx: 2, dbm: -86 },
    { at: null, parent: -1, tx: -1 },
    { at: null, parent: -1, tx: 2 },
  ],
};

test('map playback reveals each decode, relay, destination and ACK at its event time, including rewind', () => {
  assert.deepEqual(atTime(trial, 0), { active: [], relays: [], snapshot: 0, done: false });
  assert.deepEqual(atTime(trial, 0.1).active, [0]);
  assert.equal(decoded(trial.forward[1], 0.299), false);
  assert.equal(decoded(trial.forward[1], 0.3), true);
  assert.deepEqual(atTime(trial, 0.3).active, []);
  assert.equal(transmitted(trial.forward[1], events, 0.449), false);
  assert.equal(transmitted(trial.forward[1], events, 0.45), true);
  assert.deepEqual(atTime(trial, 0.45), { active: [1], relays: [events[1]], snapshot: 1, done: false });
  assert.deepEqual(decodedPath(trial, 2, 0.649), []);
  assert.deepEqual(decodedPath(trial, 2, 0.65), [
    { from: 0, to: 1, t: 0.3, tx: 0, dbm: -90 },
    { from: 1, to: 2, t: 0.65, tx: 1, dbm: -80 },
  ]);
  assert.equal(transmitted(trial.backward[2], events, 0.859), false);
  assert.equal(transmitted(trial.backward[2], events, 0.86), true);
  assert.deepEqual(atTime(trial, 0.86).active, [2]);
  assert.deepEqual(decodedPath(trial, 0, 0.999, true), []);
  assert.deepEqual(decodedPath(trial, 0, 1, true), [{ from: 2, to: 0, t: 1, tx: 2, dbm: -86 }]);
  assert.deepEqual(atTime(trial, 1), { active: [], relays: [events[1]], snapshot: 1, done: true });
  assert.deepEqual(atTime(trial, 0.25), { active: [0], relays: [], snapshot: 0, done: false });
  assert.deepEqual(decodedPath(trial, 2, 0.25), []);
  assert.deepEqual(decodedPath(trial, 0, 0.25, true), []);
  assert.equal(decoded(trial.backward[1], 2), false);
  assert.equal(transmitted(trial.forward[2], events, 2), false);
  assert.deepEqual(atTime({ events: [], snapshot: 0, end: 0 }, 0), {
    active: [],
    relays: [],
    snapshot: 0,
    done: true,
  });
});

test('playback fields use the exact event snapshot, actual sender power and modem sensitivity', () => {
  const c = { ...defaults, power: 17, beaconPower: 30 };
  const scans = [0, 1].map((i) => ({
    nodes: [
      { x: 180 + i, y: 450 },
      { x: 900, y: 800, beacon: true },
      { x: 650, y: 1000 + i },
    ],
    loss: Float32Array.from([Infinity, 100, 140, 100, Infinity, 120 + 5 * i, 140, 120 + 5 * i, Infinity]),
  }));
  const { reference: threshold, levels } = receivers(c, 3);
  const heat = Float32Array.from([threshold + 5, threshold - 3]);
  const fields = pulseFields(c, scans, trial, heat, 0, 0);
  assert.deepEqual([...fields.raster], [5, -3]);
  assert.equal(fields.margins[0][0], -127);
  assert.equal(fields.margins[0][1], Math.round(17 - 100 - levels[1]));
  assert.equal(fields.margins[1][2], Math.round(30 - 125 - levels[2]));
  assert.equal(fields.margins[2][1], Math.round(17 - 125 - levels[1]));
  assert.deepEqual([...fields.positions[0]], [180, 450, 900, 800, 650, 1000]);
  assert.deepEqual([...fields.positions[1]], [181, 450, 900, 800, 650, 1001]);
  assert.equal(pulseFields(c, scans, trial, heat, 1, 0).raster, null);
  assert.equal(pulseFields(c, scans, trial, heat, 0, 1).raster, null);
  assert.equal(pulseFields(c, scans, trial, null, 0, 0).raster, null);
  assert.deepEqual(pulseFields(c, scans, { events: [] }, heat, 0, 0), {
    raster: null,
    margins: [],
    positions: {},
  });
});

test('comparison averages reception across the selected group and all probes', () => {
  const result = { reach: [0, 2, 8, 4, 6], probes: 8 };
  assert.equal(groupReach(result, [1], -1), 25);
  assert.equal(groupReach(result, [1, 2, 3, 4], -1), 62.5);
  assert.equal(groupReach(result, [1], 1), null);
  assert.equal(groupReach(result, [], -1), null);
  assert.equal(groupReach(result, undefined, -1), null);
});

test('paused display raster jobs resume with identical samples and no writes into neighboring rows', () => {
  const size = 9;
  const site = {
    ground: new Float32Array(W * W).fill(240),
    trees: new Uint8Array(W * W),
    density: new Float32Array(W * W),
  };
  const node = { x: 805, y: 650 };
  const values = new Float32Array(size * size).fill(NaN);
  const expected = field(site, defaults, node, size);
  field(site, defaults, node, size, values, 2, 5);
  assert.ok(values.subarray(0, 2 * size).every(Number.isNaN));
  assert.ok(values.subarray(5 * size).every(Number.isNaN));
  assert.deepEqual(values.subarray(2 * size, 5 * size), expected.subarray(2 * size, 5 * size));
  field(site, defaults, node, size, values, 5);
  field(site, defaults, node, size, values, 0, 2);
  assert.deepEqual(values, expected);
});
