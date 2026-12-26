import test from 'node:test';
import assert from 'node:assert/strict';
import { areaRadius, healthAt, queueCapacity, queueHealth } from '../web/health.mjs';
import { simulate } from '../web/network.mjs';
import { festivalDefaults, M } from '../web/scene.mjs';

test('local queues move with radios, drops stay at the incident and requests stay at their origin', () => {
  const a = { x: 700, y: 900 },
    b = { x: 900, y: 900 };
  const pole = { x: 700, y: 900, beacon: true };
  const scans = [{ nodes: [a, pole] }, { nodes: [b, pole] }];
  const observer = queueHealth(scans, [a, b], 60);
  const load = { health: observer.data };
  const at = (t, i) => healthAt(load, t, i);
  const text = { from: 0, born: 0, start: null };
  const q = [[{ queuedAt: -5, p: {}, wave: 1 }], []];
  const messages = [];
  observer.drop(-1, 0, false, 0);
  observer.sample(0, q, messages);
  assert.equal(at(-1).pending, 1);
  assert.equal(at(0.999).oldest, 5);
  assert.equal(at(0).drops, 0);
  assert.equal(at(0, 0).radios, 2);
  assert.equal(at(0, 1).radios, 0);
  assert.equal(at(0, 1).maxDepth, 0);
  messages.push(text);
  q[0].push({ queuedAt: 0.25, p: { message: text }, wave: 0 });
  observer.drop(0, 0, true, 1);
  observer.sample(1, q, messages);
  assert.equal(at(1, 0).relayDrops, 1);
  assert.equal(at(1).pending, 2);
  assert.equal(at(1).queuedRadios, 1);
  assert.equal(at(1).textsPending, 1);
  assert.equal(load.health.drops[2], 1);
  assert.equal(load.health.drops[0], 0);
  observer.sample(30, q, messages);
  // Halfway between two listeners, exactly on both boundaries. The network
  // counts each radio only once, even where the area circles overlap.
  assert.equal(((b.x - a.x) * M) / 2, areaRadius);
  assert.equal(at(30, 0).queuedRadios, 1);
  assert.equal(at(30, 1).queuedRadios, 1);
  assert.equal(at(30).queuedRadios, 1);
  observer.drop(45, 0, false, 0);
  observer.sample(46, q, messages);
  assert.equal(at(46, 0).pending, 0);
  assert.equal(at(46, 1).pending, 2);
  assert.equal(at(46, 0).drops, 1);
  assert.equal(at(46, 1).originDrops, 1);
  assert.equal(at(46).drops, 2);
  assert.equal(at(46, 0).textsPending, 1);
  assert.equal(at(46, 1).textsOffered, 0);
  q[0].pop();
  text.start = 46.5;
  observer.drop(60, 0, true, 0);
  observer.sample(60, q, messages);
  assert.equal(at(90).drops, 2);
  assert.equal(at(60, 0).textsWaitMax, 46.5);
  assert.equal(at(46, 0).textsWaitMax, 0);
  assert.equal(at(60, 1).oldest, 65);
  assert.equal(at(60, 0).oldest, 0);
  assert.equal(at(60, 3), null);
  assert.equal(healthAt({}, 60), null);
});

test('timed and live report an eviction immediately while keeping the text pending through its final retry', () => {
  for (const duration of [4, Infinity]) {
    const observer = queueHealth([{ nodes: [{ x: 500, y: 450 }] }], [], duration);
    const m = { from: 0, born: 0.25, start: null, dropped: true, retryPending: true };
    const messages = [m];
    const sample = (t, queue = []) => {
      const s = observer.sample(t, [queue], messages)?.network ?? observer.data.network[t];
      return [s.evicted, s.textsDropped, s.textsPending, s.textsStarted];
    };
    observer.drop(0.5, 0, true, 0);
    assert.deepEqual(sample(1), [1, 0, 1, 0]);
    m.retryPending = false;
    assert.deepEqual(sample(2, [{ p: { message: m }, wave: 0, queuedAt: 1.5 }]), [1, 0, 1, 0]);
    m.start = 2.25;
    assert.deepEqual(sample(3), [1, 0, 0, 1]);
    if (duration === Infinity) assert.equal(messages.length, 0);
    assert.deepEqual(sample(4), [1, 0, 0, 1]);
  }
});

function run(extra) {
  const c = {
    ...festivalDefaults,
    users: 25,
    beacons: 0,
    seed: 3,
    x1Share: 0,
    hops: 2,
    traffic: 0,
    gpsSeconds: 0,
    burst: 100,
    burstWindow: 0,
    omitProbes: true,
    collectText: true,
    ...extra,
  };
  const n = c.users;
  const nodes = Array.from({ length: n }, (_, i) => ({ x: 500 + i, y: 990, radioId: i }));
  const loss = Float32Array.from({ length: n * n }, (_, i) => (i % (n + 1) ? 100 : Infinity));
  return simulate(c, [{ nodes, loss }], 0, -1, false, true);
}

test('a burst at exactly 2:00 becomes visible in the first completed second after it', () => {
  const { load } = run({});
  assert.equal(healthAt(load, 120).textsOffered, 0);
  assert.equal(healthAt(load, 120.999).textsOffered, 0);
  assert.equal(healthAt(load, 121).textsOffered, 25);
  assert.ok(healthAt(load, 121).textsPending > 0);
});

test('queue telemetry preserves every packet and balances real rejects, evictions, relay losses and first sends', () => {
  // Intentionally exceed the UI text rate to force queue overflow.
  const c = { traffic: 450, preset: 'LongFast', packetSize: 180, deviceTelemetry: true };
  const result = run(c),
    plain = run({ ...c, collectText: false });
  const { health, messages, ...other } = result.load;
  const origins = messages.map(({ decoded, recipientIds, ...record }) => record);
  assert.deepEqual({ ...result, load: { ...other, messages: origins } }, plain);
  const { n, duration, drops, depth, network } = health;
  assert.equal(network.length, duration + 1);
  assert.equal(depth.length, n * (duration + 1));
  assert.equal(drops.length, depth.length);
  assert.ok(network[0].pending > 0);
  assert.equal(network[0].drops, 0);
  let losses = 0;
  for (const [s, h] of network.entries()) {
    const queued = depth.subarray(n * s, n * (s + 1));
    assert.equal(h.radios, n);
    assert.equal(
      h.pending,
      queued.reduce((sum, x) => sum + x, 0),
    );
    assert.equal(h.queuedRadios, queued.filter((v) => v > 0).length);
    assert.equal(h.full, queued.filter((v) => v === queueCapacity).length);
    assert.equal(h.maxDepth, Math.max(...queued));
    assert.ok(h.maxDepth <= queueCapacity);
    losses += drops.subarray(n * s, n * (s + 1)).reduce((sum, x) => sum + x, 0);
    assert.equal(h.drops, losses);
    assert.equal(h.drops, h.evicted + h.rejected);
    assert.equal(h.drops, h.relayDrops + h.originDrops);
    assert.equal(h.textsOffered, h.textsDropped + h.textsPending + h.textsStarted);
    assert.equal(h.textsOffered, messages.filter((m) => m.born < s).length);
    assert.equal(h.textsStarted, messages.filter((m) => m.start != null && m.start < s).length);
  }
  const last = network.at(-1);
  for (const key of [
    'evicted',
    'rejected',
    'originDrops',
    'relayDrops',
    'textsDropped',
    'textsStarted',
    'textsPending',
    'full',
  ])
    assert.ok(last[key] > 0, key);
});
