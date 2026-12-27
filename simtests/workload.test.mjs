import test from 'node:test';
import assert from 'node:assert/strict';
import { festivalDefaults } from '../web/scene.mjs';
import { simulate } from '../web/network.mjs';
import { messageMix } from '../web/traffic-results.mjs';
import { peer, routineMessage } from '../web/traffic-mix.mjs';
import { textFrame } from '../web/frames.mjs';

const c = {
  ...festivalDefaults,
  mixedTraffic: true,
  users: 40,
  beacons: 0,
  traffic: 30,
  omitProbes: true,
  collectText: true,
  gpsSeconds: 0,
  hops: 0,
  broadcastAck: false,
};
function run(patch = {}) {
  const config = { ...c, ...patch };
  const n = config.users;
  const loss = Float32Array.from({ length: n * n }, (_, i) => (i % (n + 1) === 0 ? Infinity : 100));
  const scans = Array.from({ length: 5 }, (_, k) => ({
    nodes: Array.from({ length: n }, (_, i) => ({ x: 1000 + i, y: 500 + k * 80, person: i, group: 1 })),
    loss,
  }));
  return simulate(config, scans, 0, -1, false, true);
}

test('the same request times and senders face each audience, with realistic UTF-8 and DM lengths', () => {
  const mixed = run(),
    control = run({ mixedTraffic: false }),
    turbo = run({ preset: 'MediumTurbo' });
  const requests = (r) => r.load.messages.map((m) => [m.from, m.born, m.kind]);
  assert.deepEqual(requests(mixed), requests(control));
  assert.deepEqual(requests(mixed), requests(turbo));
  const msgs = mixed.load.messages;
  assert.deepEqual(
    msgs.map((m) => [m.to, m.private, m.bytes]),
    turbo.load.messages.map((m) => [m.to, m.private, m.bytes]),
  );
  assert.ok(msgs.every((m) => m.from !== m.to));
  assert.ok(new Set(msgs.map((m) => m.bytes)).size > 8);
  assert.ok(control.load.messages.every((m) => m.bytes === 60 + (m.kind === 'dm' ? 12 : 0)));
  assert.equal(routineMessage(c, true, 0.5, () => 5 / 8).size, textFrame('👍'));
  assert.equal(routineMessage(c, true, 0.05, () => 0).size, textFrame('Here', true));
  const counts = messageMix(msgs);
  assert.equal(counts.public.targets, 39 * counts.public.requests);
  assert.equal(counts.group.targets, 4 * counts.group.requests);
  assert.ok(counts.dm.requests > 0 && counts.public.requests > 0 && counts.group.requests > 0);
  assert.equal(counts.dm.delivered, mixed.dmHits);
  assert.equal(counts.dm.confirmed, mixed.ack);
  assert.equal(
    counts.group.delivered + counts.public.delivered,
    counts.group.targets + counts.public.targets,
  );
});

test('private senders can DM any groupmate except themselves, other senders use the wider fleet', () => {
  const ids = [21, 12, 3, 0, 9];
  for (const from of ids) {
    const picked = Array.from({ length: 4 }, (_, i) => peer(40, from, i / 4, ids));
    assert.deepEqual(new Set(picked), new Set(ids.filter((id) => id !== from)));
    assert.equal(peer(40, from, 0, null), (from + 1) % 40);
  }
  const sample = (draw) => routineMessage(c, false, draw, () => 0);
  assert.equal(sample(0.01).kind, 'dm');
  assert.equal(sample(0.99).kind, 'text');
});

test('a mixed stress burst is a single request for each participating handheld and preserves its four targets', () => {
  const r = run({ burst: 25, burstWindow: 0, packetSize: 77 });
  const burst = r.load.messages.filter((m) => m.burst);
  assert.equal(burst.length, 10);
  assert.equal(new Set(burst.map((m) => m.from)).size, 10);
  assert.ok(
    burst.every((m) => m.born === 120 && m.private && m.bytes === 77 && m.targets === 4 && m.kind === 'text'),
  );
});

test('fresh GPS fixes can cancel stale primaries without being counted as overflow or queue losses', () => {
  const r = run({
    users: 8,
    move: true,
    gpsSeconds: 12,
    smartDistance: 10,
    smartTime: 15,
    eventMode: false,
    positionGate: false,
    traffic: 53,
    hops: 3,
    preset: 'LongSlow',
    burst: 100,
    burstWindow: 0,
  });
  assert.ok(r.stalePositions > 0 && r.stalePositions < r.sentPos);
  assert.equal(r.queueDrops, 0);
  assert.equal(r.load.health.network.at(-1).drops, 0);
});

test('the hourly total fixes request times independently of audience and short text sizing', () => {
  const requests = (textMix, shortTexts = false) =>
    run({ traffic: 0, messagesPerHour: 1800, textMix, shortTexts }).load.messages;
  const all = requests({ public: 100, group: 0, dm: 0 });
  const group = requests({ public: 0, group: 100, dm: 0 }, true);
  const dm = requests({ public: 0, group: 0, dm: 100 }, true);
  assert.ok(all.length > 50);
  assert.ok(all.every(m => m.kind === 'text' && !m.private && m.targets === c.users - 1));
  assert.ok(group.every(m => m.kind === 'text' && m.private && m.targets === 4));
  assert.ok(dm.every(m => m.kind === 'dm' && m.to !== m.from && m.targets === 1));
  assert.ok(group.some(m => m.bytes === textFrame('where u at')));
  assert.ok(dm.some(m => m.bytes === textFrame('where u at', true)));
  const times = messages => messages.map(m => m.born);
  assert.deepEqual(times(group), times(all));
  assert.deepEqual(times(dm), times(all));
});

test('zero new routine texts still allows the independently scheduled group surge', () => {
  const r = run({ messagesPerHour: 0, burst: 25, textMix: { public: 0, group: 0, dm: 100 } });
  assert.equal(r.load.messages.length, 10);
  assert.ok(r.load.messages.every(m => m.burst && m.private && m.targets === 4));
});
