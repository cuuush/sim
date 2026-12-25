import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deliveryBreakdown } from '../web/delivery.mjs';
import { firstPath } from '../web/preview.mjs';

const nodes = [
  'Ranch',
  'Good Life',
  'Good Life',
  'Tripolee',
  'Back 40',
  'Back 40',
  'GA',
  'Higher Love',
  'Kilowatt',
].map((name, id) => ({ name, beacon: id >= 7 }));
const trial = {
  forward: [
    { at: null, parent: -1 },
    { at: 1, parent: 0, receivedTx: 0 },
    { at: null, parent: -1 },
    { at: 4, parent: 6, via: 1, receivedTx: 3 },
    { at: null, parent: -1 },
    { at: null, parent: -1 },
    { at: 3, parent: 8, receivedTx: 2 },
    { at: 1, parent: 0, receivedTx: 0 },
    { at: 2, parent: 7, receivedTx: 1 },
  ],
  events: [
    { from: 0, wave: 0, end: 1, parentTx: -1 },
    { from: 7, wave: 1, end: 2, parentTx: 0 },
    { from: 8, wave: 2, end: 3, parentTx: 1 },
    { from: 6, wave: 3, end: 4, parentTx: 2 },
    { from: 3, wave: 0, reply: true },
  ],
};

test('delivery separates direct decodes, relayed copies and misses within the chosen group', () => {
  const { direct, forwarded, viaCamp, misses, gaps, relays } = deliveryBreakdown(
    trial,
    [1, 2, 3, 4, 5],
    0,
    nodes,
  );
  assert.deepEqual(direct, [1]);
  assert.deepEqual(forwarded, [3]);
  assert.deepEqual(viaCamp, [3], 'A route using two camp clients is still one delivery');
  assert.deepEqual(misses, [2, 4, 5]);
  assert.deepEqual(gaps, [
    { name: 'Back 40', missed: [4, 5], total: 2 },
    { name: 'Good Life', missed: [2], total: 2 },
  ]);
  assert.deepEqual(
    relays.map((e) => e.from),
    [7, 8, 6],
  );
});

test('the first route can include other users and beacons but never a stronger later duplicate', () => {
  assert.deepEqual(firstPath(trial, 3), [0, 7, 8, 6, 3]);
  assert.deepEqual(firstPath(trial, 4), []);
  assert.deepEqual(firstPath(trial, 0), []);
});

test('a beacon sender or destination alone cannot claim an intermediate camp relay', () => {
  const { viaCamp, forwarded, direct } = deliveryBreakdown(trial, [1, 7], 0, nodes);
  assert.deepEqual(viaCamp, []);
  assert.deepEqual(direct, [1, 7]);
  assert.deepEqual(forwarded, []);
  const beaconSend = {
    events: [
      { from: 7, wave: 0, end: 1, parentTx: -1 },
      { from: 0, wave: 1, end: 2, parentTx: 0 },
    ],
    forward: [
      { parent: 7, at: 1, receivedTx: 0 },
      { parent: 0, at: 2, receivedTx: 1 },
      ...trial.forward.slice(2, 7),
      { parent: -1, at: null },
    ],
  };
  assert.deepEqual(deliveryBreakdown(beaconSend, [1], 7, nodes).viaCamp, []);
});
