import test from 'node:test';
import assert from 'node:assert/strict';
import { auditLoad, simulate } from '../web/network.mjs';
import { positionClock } from '../web/position.mjs';
import { festivalDefaults } from '../web/scene.mjs';

const ranch = { x: 1194, y: 786 };
const users = 64;
const config = {
  ...festivalDefaults,
  users,
  seed: 42,
  beacons: 0,
  hops: 0,
  traffic: 12,
  mixedTraffic: true,
  omitProbes: true,
  gpsSeconds: 30,
  move: true,
  eventMode: false,
  smartTime: 30,
  smartDistance: 5,
};
// Independently moving radios, no viable links. Isolate the policy from
// congestion so every enrolled handset gets a chance to send a fresh fix.
const scans = Array.from({ length: 5 }, (_, minute) => ({
  nodes: Array.from({ length: users }, (_, i) => ({ x: ranch.x + i, y: ranch.y + minute * 50 })),
  loss: new Float32Array(users * users).fill(Infinity),
}));
const run = (patch) => simulate({ ...config, ...patch }, scans, 0, -1, false, true);
const offers = (result) =>
  result.load.messages.map(({ from, to, kind, born, bytes, private: squad }) => [from, to, kind, born, bytes, squad]);
const senders = (result) =>
  new Set(result.load.transmissions.filter((e) => e.kind === 'privateFix').map((e) => e.from));

test('private position consent and forest-chat opt-out leave squad text demand untouched', () => {
  const enabled = run({ squadShare: 100, privatePositionShare: 100 });
  const coarse = run({ squadShare: 100, privatePositionShare: 0 });
  const exact = run({ squadShare: 100, forestPositions: false });
  const none = run({ squadShare: 100, privatePositionShare: 0, forestPositions: false });
  assert.ok(enabled.counts.privateFix && enabled.counts.position);
  assert.ok(coarse.counts.position && !coarse.counts.privateFix);
  assert.ok(exact.counts.privateFix && !exact.counts.position);
  assert.equal(none.offeredPos, 0);
  assert.ok(none.load.gates.every((gate) => !gate.positions && !gate.held));
  assert.ok(none.load.messages.some((m) => m.kind === 'text' && m.private));
  for (const result of [coarse, exact, none]) assert.deepEqual(offers(result), offers(enabled));
  assert.deepEqual(none.load.transmissions, run({ squadShare: 100, gpsSeconds: 0 }).load.transmissions);
  const noSquad = run({ squadShare: 0, forestPositions: false });
  assert.equal(noSquad.offeredPos, 0);
  assert.ok(!noSquad.load.messages.some((m) => m.kind === 'text' && m.private));
});

test('the private position draw belongs to each radio and is independent of squad activity', () => {
  const active = senders(run({ squadShare: 65, privatePositionShare: 100 }));
  const optedIn = senders(run({ squadShare: 100, privatePositionShare: 35 }));
  const both = senders(run({ squadShare: 65, privatePositionShare: 35 }));
  assert.ok(both.size > 0 && both.size < active.size && both.size < optedIn.size);
  assert.deepEqual(both, new Set([...active].filter((id) => optedIn.has(id))));
  assert.deepEqual(both, senders(run({ squadShare: 65, privatePositionShare: 35, forestPositions: false })));
});

test('historical default and offline diagnostic settings keep the same seeded transmissions', () => {
  const explicit = { squadShare: 65, privatePositionShare: 100, forestPositions: true, forestFirst: false };
  const absent = Object.fromEntries(Object.keys(explicit).map((key) => [key, undefined]));
  assert.deepEqual(run(absent).load.transmissions, run(explicit).load.transmissions);
  for (const [audit, patch] of [
    [{ publicFixOnly: true }, { privatePositionShare: 0 }],
    [{ squadShare: 0 }, { squadShare: 0 }],
  ]) {
    const historical = auditLoad({ ...config, ...explicit }, scans, audit);
    assert.deepEqual(historical.load.transmissions, run({ ...explicit, ...patch }).load.transmissions);
  }
});

function radio(patch, primaryPhase = 0) {
  const sent = [];
  const clock = positionClock(
    { ...festivalDefaults, ...patch },
    {
      squad: true,
      scale: 1,
      initial: ranch,
      primaryPhase,
      copyPhase: 0,
      send(t, kind) {
        sent.push([t, kind]);
        return true;
      },
      gate: () => assert.fail('An idle channel cannot hold a position'),
    },
  );
  return { ...clock, sent };
}

test('forest-chat first checks stationary cells but the highest precision remains primary', () => {
  const squadFirst = radio({ forestFirst: false });
  const forestFirst = radio({ forestFirst: true });
  squadFirst.tick(840, 0);
  forestFirst.tick(840, 0);
  assert.deepEqual(squadFirst.sent, [[840, 'privateFix']]);
  assert.deepEqual(forestFirst.sent, []);
  forestFirst.tick(1740, 0); // 1,800 s since the initial secondary at −60
  forestFirst.fix(1741, { x: ranch.x, y: 840 }); // changed cell, below smart threshold
  forestFirst.tick(1745, 0);
  assert.deepEqual(forestFirst.sent, [
    [1740, 'position'],
    [1745, 'privateFix'],
  ]);
});

test('disabled forest-chat cannot change the next smart distance or apply the stationary floor', () => {
  const privateOnly = radio({ forestFirst: true, forestPositions: false }, 0.5);
  // 201 m at full precision, only 182 m after coarse truncation.
  privateOnly.fix(0, { x: ranch.x, y: 920 });
  privateOnly.tick(900, 0);
  assert.deepEqual(privateOnly.sent, [
    [0, 'privateFix'],
    [900, 'privateFix'],
  ]);
});
