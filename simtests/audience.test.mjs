import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupMembers, recipients, changeSpeaker } from '../web/audience.mjs';
import { failure, summarize } from '../web/delivery.mjs';
import { receptionPath } from '../web/forwarding.mjs';
import { profileFor } from '../web/activity.mjs';

test('Group size counts the sender once and keeps a distinct handheld roster when resized', () => {
  const seed = 42,
    ids = groupMembers(500, 0, 5, seed);
  assert.equal(ids.length, 4);
  assert.equal(new Set(ids).size, 4);
  assert.ok(ids.every((i) => i >= 1 && i < 500));
  assert.deepEqual(groupMembers(500, 0, 5, seed), ids);
  assert.notDeepEqual(groupMembers(500, 0, 5, seed + 1), ids);
  const all = groupMembers(500, 0, 900, seed, ids);
  assert.deepEqual(all.slice(0, 4), ids);
  assert.equal(all.length, 499);
  assert.equal(new Set(all).size, 499);
  assert.equal(groupMembers(10, 10, 11, seed).length, 10);
  assert.deepEqual(recipients(4, 1, []), [0, 2, 3]);
  assert.deepEqual(recipients(4, 4, []), [0, 1, 2, 3]);
});
test('Replies preserve membership and a beacon is never substituted with a random user', () => {
  assert.deepEqual(changeSpeaker([1, 4, 5, 7], 0, 5, 10), [1, 4, 0, 7]);
  assert.deepEqual(changeSpeaker([1, 4, 5, 7], 0, 6, 10), [1, 4, 5, 7]);
  assert.deepEqual(changeSpeaker([1], 10, 1, 10), []);
});
test('A non-member who relays an encrypted copy is absent from the recipient count', () => {
  const forward = [
    { parent: -1, at: null },
    { parent: 0, at: 1, dbm: -98, receivedTx: 0, opaque: true },
    { parent: 1, at: 2, dbm: -124, receivedTx: 1 },
    { parent: -1, at: null },
  ];
  const relay = { wave: 1, from: 1, opaque: true, end: 2, parentTx: 0 };
  const t = {
    forward,
    events: [{ wave: 0, from: 0, end: 1, parentTx: -1 }, relay, { wave: 0, from: 2, reply: true }],
  };
  assert.deepEqual(summarize(t, [2, 3]).hits, [2]);
  assert.deepEqual(summarize(t, [1, 2, 3]).hits, [1, 2]);
  assert.deepEqual(summarize(t, [2, 3]).misses, [3]);
  assert.deepEqual(summarize(t, [2]).relays, [relay]);
  assert.deepEqual(
    receptionPath(t, 2).map(({ from, to }) => [from, to]),
    [
      [0, 1],
      [1, 2],
    ],
  );
  assert.deepEqual(receptionPath(t, 3), []);
});
test('Weak and collided attempts are diagnosed from the strongest completed candidate', () => {
  const s = { best: -133, via: 4, reason: 'weak' };
  const why = failure(s, {}, -126, (id) => 'Sender ' + id, { forest: 10, crowd: 3, vehicle: 1 });
  assert.match(why, /Sender 4/);
  assert.match(why, /7.0 dB short/);
  assert.match(why, /Woodland cost 10.0/);
  assert.match(why, /Vehicle roofs cost 1.0/);
  const collision = failure(
    { ...s, best: -110, reason: 'collision', blocker: 3, interference: -112 },
    {},
    -126,
    String,
  );
  assert.match(collision, /3 overlapped/);
  assert.doesNotMatch(collision, /short/);
});
test('Only a simultaneous quarter-network burst while walking matches the surge preset', () => {
  assert.equal(profileFor({ move: true, burst: 25, burstWindow: 5 }), 'custom');
  assert.equal(profileFor({ move: true, burst: 25, burstWindow: 0 }), 'rush');
  assert.equal(profileFor({ move: true, burst: 0 }), 'walk');
});
