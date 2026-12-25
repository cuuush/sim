import test from 'node:test';
import assert from 'node:assert/strict';
import { nextHops } from '../web/next-hop.mjs';

const config = { seed: 42 };
const fixture = (...ids) =>
  nextHops(
    config,
    ids.map((nodeNum) => ({ nodeNum })),
  );

test('EF relay bytes persist across reordering and fleet growth, including the 00/FF alias', () => {
  const nodes = [{ radioId: 0 }, { radioId: 1 }, { radioId: 0, beacon: true }];
  const a = nextHops(config, nodes);
  const b = nextHops(config, [{ radioId: 2 }, ...nodes.toReversed()]);
  const bytes = [0, 1, 2].map(a.byte);
  assert.deepEqual(bytes, [3, 2, 1].map(b.byte));
  assert.notEqual(bytes[0], bytes[2]);
  assert.notDeepEqual(bytes, [0, 1, 2].map(nextHops({ seed: 43 }, nodes).byte));
  assert.deepEqual([0, 1, 2].map(fixture(0x100, 0x1ff, 0x10f).byte), [255, 255, 15]);
});

test('a direct PKI acknowledgment teaches only the sender, a relayed receipt or opaque echo teaches nothing', () => {
  const r = fixture(1, 2, 3);
  for (const [via, evidence] of [
    [1, 'relayedAck'],
    [1, 'directAck'],
    [1, 'echo'],
  ]) {
    assert.equal(r.learn(0, 2, via, 0, evidence).via, -1);
    assert.equal(r.lookup(0, 2, 0).via, -1);
  }
  r.observe(0, 2, 0, 1);
  assert.equal(r.learn(0, 2, 2, 1, 'directAck').via, 2);
  assert.equal(r.lookup(0, 2, 2).via, 2);
  assert.equal(r.lookup(2, 0, 2).via, -1);
  r.forget(0, 2);
  assert.equal(r.lookup(0, 2, 3).via, -1);
});

test('a corroborated trace needs a unique neighbor in the sender’s own receive history', () => {
  const r = fixture(1, 2, 3, 0x102, 0x101);
  assert.equal(r.learn(0, 2, 4, 0, 'trace').via, -1); // Our own byte.
  assert.equal(r.learn(0, 2, 1, 1, 'trace').via, -1); // The trace alone is insufficient.
  r.observe(1, 0, 0, 1.5);
  assert.equal(r.lookup(0, 2, 2).via, -1); // One way.
  r.observe(0, 1, 0, 3);
  assert.equal(r.lookup(0, 2, 4).via, 1);
  assert.equal(r.lookup(0, 2, 4).neighborAge, 1);
  r.observe(0, 3, 0, 5);
  assert.match(r.lookup(0, 2, 6).reason, /Multiple/);
  // NodeDB keeps the most recent known hop count for each origin.
  r.observe(0, 3, 2, 7);
  assert.equal(r.lookup(0, 2, 7).via, 1);
  r.observe(0, 1, 1, 8);
  assert.equal(r.lookup(0, 2, 8).via, -1);
  r.observe(0, 3, 0, 9);
  assert.equal(r.lookup(0, 2, 9).via, 3); // On air, only the byte remains.
});

test('direct sightings expire at two hours, even with a recent corroborated trace', () => {
  const r = fixture(1, 2, 3);
  r.observe(0, 1, 0, -40);
  r.learn(0, 2, 1, 7100, 'trace');
  assert.equal(r.lookup(0, 2, 7159.99).via, 1);
  assert.equal(r.lookup(0, 2, 7160).via, -1);
  r.observe(0, 1, 0, 7161);
  assert.equal(r.lookup(0, 2, 7161).via, 1);
});

test('repeated failures age the same byte out and a directed success resets route health', () => {
  const r = fixture(1, 2, 3);
  r.observe(0, 1, 0, 0);
  for (let i = 0; i < 5; i++) {
    assert.equal(r.learn(0, 2, 1, i, 'trace').via, 1);
    if (i === 2) r.success(0, 2, i);
    r.failed(0, 2);
    assert.equal(r.lookup(0, 2, i).via, -1);
  }
  assert.match(r.learn(0, 2, 1, 5, 'trace').reason, /Three/);
});

test('32 routes per sender, oldest confirmation evicted first and 30-minute lifetime measured from refresh', () => {
  const r = fixture(...Array.from({ length: 34 }, (_, i) => i + 1));
  r.observe(2, 1, 0, 0);
  for (let i = 1; i <= 33; i++) r.observe(0, i, 0, 0);
  r.learn(2, 1, 1, 0, 'directAck');
  for (let i = 1; i <= 32; i++) r.learn(0, i, i, i, 'directAck');
  r.learn(0, 1, 1, 33, 'directAck');
  r.learn(0, 33, 33, 34, 'directAck');
  assert.equal(r.lookup(0, 2, 35).via, -1);
  assert.equal(r.lookup(2, 1, 35).via, 1);
  assert.equal(r.lookup(0, 1, 1832.99).via, 1);
  assert.equal(r.lookup(0, 1, 1833).via, -1);
});
