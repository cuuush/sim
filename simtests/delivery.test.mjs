import { test } from 'node:test';
import assert from 'node:assert/strict';
import { broadcastEvidence, deliveryBreakdown, groupTiming, radioHistory, transmissionRow } from '../web/delivery.mjs';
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

const long = {
  forward: [{ at: null }, { at: 0.4 }, { at: 2 }, { at: null }],
  events: [
    { from: 0, wave: 0, t: 0.1, end: 0.4, received: [1] },
    { from: 1, wave: 1, t: 1.7, end: 2, parentTx: 0, received: [2] },
    { from: 2, wave: 2, t: 2, end: 2.3, parentTx: 1, received: [4] },
    { from: 1, wave: 3, t: 6348, end: 6348.3, parentTx: 2, duplicateTx: 2, received: [], opaque: true },
  ],
  end: 6348.3,
};
const radio = (id) => 'Radio ' + id;

test('group timing retains the last transmission and separates late copies from last delivery', () => {
  const text = groupTiming(long, [2]);
  assert.match(text, /First send<b>100 ms/);
  assert.match(text, /Last delivery<b>2.00 s/);
  assert.match(text, /Last TX end<b>6348.30 s/);
  assert.match(text, /2 transmissions started after the last delivery. 1 reached no new radios/);
  const missing = groupTiming(long, []);
  assert.match(missing, /Last delivery<b>—/);
  assert.match(missing, /6348.30 s/);
  assert.doesNotMatch(missing, /after the last delivery/);
  const cutoff = groupTiming({ ...long, truncated: true, observationEnd: 6348.1 }, [2]);
  assert.match(cutoff, /Cutoff<b>6348.10 s/);
  assert.doesNotMatch(cutoff, /Last TX end/);
});

test('per-radio transmission history identifies all copies with their own parent and replay index', () => {
  const text = radioHistory(long, 1, false, radio);
  assert.match(text, /2 transmissions by this radio/);
  assert.deepEqual([...text.matchAll(/data-event="(\d+)"/g)].map((m) => m[1]), ['1', '3']);
  assert.match(text, /From Radio 0 · TX 1/);
  assert.match(text, /Encrypted relay · Hop 3/);
  assert.match(text, /Still queued after hearing TX 3 from Radio 2 at 2.30 s/);
  assert.match(text, /6348.000 s/);
  assert.equal(radioHistory(long, 3, false, radio), '');
});

test('even subsecond waits expose first head time, timer resets, overtakes and busy checks', () => {
  const event = {
    ...long.events[1], waitMs: 463, slots: null, ahead: 1, toHeadMs: 210,
    overtaken: 2, rxRestarts: 3, busyChecks: 1,
  };
  const text = transmissionRow({ events: [long.events[0], event] }, 1, false, radio);
  assert.match(text, /Inherited timer · waited 463 ms/);
  assert.match(text, /1 ahead at first · 2 moved ahead · 210 ms to front · 3 timer restarts on receive · 1 busy check/);
});

test('opaque relay evidence distinguishes a retry, a cache eviction and overlapping queued copies', () => {
  const row = (opaqueCause, alreadyQueued, opaque = true) => transmissionRow({
    events: [{ ...long.events[3], opaque, opaqueCause, alreadyQueued }],
  }, 0, false, radio);
  assert.match(row('first', false), /First eligible copy without the key/);
  assert.match(row('retry', true), /Sender retry.*still in the relay cache.*Another copy was already queued/s);
  assert.match(row('expired', false), /Packet ID had left the 32-entry relay cache/);
  assert.doesNotMatch(row('expired', false), /Another copy was already queued/);
  assert.doesNotMatch(row('retry', true, false), /Sender retry|already queued/);
});

test('a late copy heard by the sender still appears without a successful implicit ACK', () => {
  const trial = { originAttempts: 3, echo: null, firstOverheard: 42.1 };
  const retries = broadcastEvidence(trial, true);
  assert.match(retries, /Relay heard at 42.1/);
  assert.doesNotMatch(retries, /No relay heard/);
  const single = broadcastEvidence(trial, false);
  assert.match(single, /sender heard a relay at 42.10 s/);
  assert.doesNotMatch(single, /retries ended/);
});
