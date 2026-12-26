import test from 'node:test';
import assert from 'node:assert/strict';
import { createHopScaling } from '../web/adaptive-hops.mjs';

function network(count = 100) {
  // Use known, distinct node numbers for the receiver and sources.
  const nodes = Array.from({ length: count + 1 }, (_, i) => ({ nodeNum: i + 1, beacon: i === 0 }));
  return createHopScaling({ seed: 42 }, nodes);
}

function ticks(s, n, pct = 30, id = 0) {
  for (let i = 0; i < n; i++) s.tick(id, pct);
}

function hear(s, n, depth = 0, id = 0) {
  for (let i = 1; i <= n; i++) s.observe(id, i, depth);
}

test('an hourly roll can lower routine broadcasts only, including private fixes and camp announcements', () => {
  const s = network();
  hear(s, 65);
  ticks(s, 12); // 30 s startup plus eleven 5-minute intervals
  assert.equal(s.limit(0, 'position', 3), 3);
  assert.equal(s.direct(0), 0);
  s.tick(0, 30);
  assert.equal(s.direct(0), 65);
  for (const kind of ['position', 'privateFix', 'nodeinfo', 'beacon', 'telemetry'])
    assert.equal(s.limit(0, kind, 3), 0, kind);
  for (const kind of ['probe', 'text', 'dm', 'group', 'ack', 'reply', 'receipt', 'trace', 'traceReply'])
    assert.equal(s.limit(0, kind, 3), 3, kind);
  assert.equal(s.limit(1, 'nodeinfo', 3), 3);
});

test('count distinct RF origins by their latest depth and never increase a configured limit', () => {
  const s = network();
  hear(s, 39);
  s.observe(0, 0, 0);
  for (let i = 0; i < 100; i++) s.observe(0, 1, 0);
  ticks(s, 13);
  assert.equal(s.direct(0), 39);
  assert.equal(s.limit(0, 'position', 7), 7);
  hear(s, 60);
  for (let i = 1; i <= 39; i++) s.observe(0, i, 2);
  ticks(s, 12);
  assert.equal(s.direct(0), 21);
  assert.equal(s.limit(0, 'position', 7), 2);
  assert.equal(s.limit(0, 'position', 1), 1);
});

test('the one-hop extension uses 50, 60 and 80 inclusive ceilings and rounded meter values', () => {
  for (const [pct, ceiling] of [
    [24.5, 50],
    [19.5, 60],
    [19.49, 80],
  ]) {
    for (const extra of [0, 1]) {
      const s = network();
      hear(s, 40);
      for (let id = 41; id <= ceiling + extra; id++) s.observe(0, id, 1);
      ticks(s, 12, 21); // latch congestion before testing the lower band
      s.tick(0, pct);
      assert.equal(s.limit(0, 'telemetry', 3), 1 - extra, String(pct));
    }
  }
});

test('require three consecutive confirmations and restore only one hop per quiet hour', () => {
  const s = network();
  hear(s, 90);
  ticks(s, 10, 10);
  s.tick(0, 19.49);
  ticks(s, 2, 21);
  assert.equal(s.limit(0, 'beacon', 3), 3);
  ticks(s, 10, 19.5);
  ticks(s, 2, 12);
  assert.equal(s.limit(0, 'beacon', 3), 0);
  s.tick(0, 12.000061);
  ticks(s, 11, 15);
  assert.equal(s.limit(0, 'beacon', 3), 1);
  ticks(s, 12, 15);
  assert.equal(s.limit(0, 'beacon', 3), 2);
});

test('the 13-hour window expires an unrefreshed origin and preserves later observations', () => {
  const s = network();
  hear(s, 80);
  ticks(s, 13);
  ticks(s, 12 * 11);
  hear(s, 20);
  ticks(s, 12);
  assert.equal(s.direct(0), 80);
  ticks(s, 12);
  assert.equal(s.direct(0), 20);
  assert.equal(s.limit(0, 'privateFix', 3), 3);
});

test('dense fleets thin the 128-slot histogram using the device-specific multiplicative hash', () => {
  const s = network(1000);
  hear(s, 1000);
  ticks(s, 13);
  // Receiver is a camp CLIENT. Salt 39334 and IDs 2..1001 leave 125
  // matching hashes at 1/8, then 63 at 1/16 in the 128-slot table.
  assert.equal(s.direct(0), 63 * 16);
  assert.equal(s.limit(0, 'position', 3), 0);
  ticks(s, 12 * 13);
  assert.equal(s.direct(0), 0);
  assert.equal(s.limit(0, 'position', 3), 3);
  // After the 13-roll hold expires the counting filter relaxes gradually.
  ticks(s, 12 * 16);
  hear(s, 63);
  ticks(s, 12);
  assert.equal(s.direct(0), 63);
});
