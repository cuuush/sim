import test from 'node:test';
import assert from 'node:assert/strict';
import { nextHops } from '../web/next-hop.mjs';

const config = { seed: 42 };
const fixture = (...ids) =>
  nextHops(
    config,
    ids.map((nodeNum) => ({ nodeNum })),
  );
const heard = () => true;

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
    assert.equal(r.learn(0, 2, via, 0, heard, evidence).via, -1);
    assert.equal(r.lookup(0, 2, 0, heard).via, -1);
  }
  assert.equal(r.learn(0, 2, 2, 1, heard, 'directAck').via, 2);
  assert.equal(r.lookup(0, 2, 2, heard).via, 2);
  assert.equal(r.lookup(2, 0, 2, heard).via, -1);
  r.forget(0, 2);
  assert.equal(r.lookup(0, 2, 3, heard).via, -1);
});

test('trace hints must identify one direct neighbor at learning and use, including asymmetric links', () => {
  const r = fixture(1, 2, 3, 0x102, 0x101);
  const direct = (src, rx) => src === 1 && rx === 0;
  assert.equal(r.learn(0, 2, 4, 0, heard, 'trace').via, -1); // Our own byte.
  assert.equal(r.learn(0, 2, 1, 1, heard, 'trace').via, -1); // Two audible matches.
  assert.equal(r.learn(0, 2, 1, 2, direct, 'trace').via, 1);
  assert.equal(r.lookup(0, 2, 3, heard).via, -1);
  assert.equal(r.lookup(0, 2, 4, (src) => src === 3).via, -1);
  assert.equal(r.lookup(0, 2, 5, direct).via, 1);
});

test('32 routes per sender, oldest confirmation evicted first and 30-minute lifetime measured from refresh', () => {
  const r = fixture(...Array.from({ length: 34 }, (_, i) => i + 1));
  r.learn(2, 1, 1, 0, heard, 'directAck');
  for (let i = 1; i <= 32; i++) r.learn(0, i, i, i, heard, 'directAck');
  r.learn(0, 1, 1, 33, heard, 'directAck');
  r.learn(0, 33, 33, 34, heard, 'directAck');
  assert.equal(r.lookup(0, 2, 35, heard).via, -1);
  assert.equal(r.lookup(2, 1, 35, heard).via, 1);
  assert.equal(r.lookup(0, 1, 1832.99, heard).via, 1);
  assert.equal(r.lookup(0, 1, 1833, heard).via, -1);
});
