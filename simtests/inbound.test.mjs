import assert from 'node:assert/strict';
import test from 'node:test';
import { inboundStudy } from '../web/inbound.mjs';
import { simulate } from '../web/network.mjs';
import { festivalDefaults, random, W } from '../web/scene.mjs';

const defaults = { ...festivalDefaults, users: 4, beacons: 0, mixedTraffic: true, broadcastAck: true };
function fixture(c, edges) {
  const n = c.users + c.beacons;
  const nodes = Array.from({ length: n }, (_, i) => ({
    x: 600 + 10 * i,
    y: 900,
    beacon: i >= c.users,
    name: 'Area ' + (i % 3),
  }));
  const loss = new Float32Array(n * n).fill(190);
  for (let i = 0; i < n; i++) loss[i * n + i] = Infinity;
  for (const [i, j, db] of edges) loss[i * n + j] = loss[j * n + i] = db;
  return { nodes, loss };
}
function study(args, scans) {
  const rows = [...inboundStudy(args, scans)];
  assert.equal(rows.at(-1).progress, 1);
  const all = rows.flatMap((row) => row.results);
  const last = rows.at(-1);
  assert.equal(last.total, all.length);
  assert.equal(last.tested, all.length);
  assert.equal(last.delivered, last.direct + last.relayed);
  assert.equal(last.confirmed, all.filter((r) => r.confirmed).length);
  return { rows, last, all, by: (id) => all.find((r) => r.sender === id) };
}

test('a one-way beacon link permits delivery without a reply and fails in reverse', () => {
  const c = { ...defaults, beacons: 1, hops: 0 };
  // 24.5 dBm clears sensitivity through 148 dB of loss. The 20 dBm card does not.
  const scan = fixture(c, [[0, 4, 148]]);
  const { by } = study({ c, source: 0, senders: [4] }, [scan]);
  assert.deepEqual(by(4).path, [4, 0]);
  assert.equal(by(4).direct, true);
  assert.equal(by(4).confirmed, false);
  assert.equal(by(4).ackAt, null);
  assert.deepEqual(by(4).ackPath, []);
  const reverse = study({ c, source: 4 }, [scan]);
  assert.equal(reverse.last.total, 4);
  assert.equal(reverse.last.delivered, 0);
  assert.equal(reverse.by(0).reason, 'weak');
  assert.equal(reverse.by(0).hops, null);
  assert.equal(reverse.by(0).at, null);
  assert.ok(reverse.by(0).attempts > 1);
});

test('a chosen frame freezes the current path and deduplicates the requested friends', () => {
  const c = { ...defaults, move: true };
  const frames = [
    fixture(c, [[0, 2, 90]]),
    fixture(c, [
      [0, 1, 100],
      [1, 2, 100],
    ]),
  ];
  const request = { c, source: 2, senders: [0, 1, 0, 2] };
  assert.deepEqual(study(request, frames).by(0).path, [0, 2]);
  const { by, last } = study({ ...request, frame: 1 }, frames);
  assert.equal(last.frame, 1);
  assert.equal(last.target, 2);
  assert.equal(last.total, 2);
  assert.equal(last.direct, 1);
  assert.equal(last.relayed, 1);
  assert.equal(by(0).hops, 1);
  assert.deepEqual(by(0).path, [0, 1, 2]);
  assert.deepEqual(by(0).ackPath, [2, 1, 0]);
  assert.ok(by(0).at > 0 && by(0).ackAt > by(0).at);
  for (const patch of [{ hops: 0 }, { relay: 0 }]) {
    const changed = study({ ...request, frame: 1, c: { ...c, ...patch } }, frames);
    assert.equal(changed.by(0).delivered, false);
    assert.equal(changed.by(1).direct, true);
  }
});

test('each independent DM matches full queue, retry, collision and ACK simulation across presets and route modes', () => {
  const c = {
    ...defaults,
    users: 25,
    beacons: 2,
    traffic: 30,
    burst: 50,
    probeGroup: [0, 1, 2],
    probeText: 'Where are you?',
  };
  const rng = random(71941),
    edges = [];
  for (let i = 1; i < c.users + c.beacons; i++)
    for (let j = 0; j < i; j++) edges.push([i, j, 121 + rng() * 68]);
  const scan = fixture(c, edges);
  for (const patch of [
    { preset: 'MediumFast', routing: 'auto' },
    { preset: 'ShortTurbo', routing: 'fresh', probeAt: 129.5, relay: 37 },
    { preset: 'LongSlow', routing: 'trace', probeAt: 12, rxRearm: true },
  ]) {
    const settings = { ...c, ...patch };
    const { all, last, rows } = study({ c: settings, source: 0 }, [scan]);
    assert.equal(rows[0].progress, 0);
    assert.ok(rows.length >= 3);
    assert.equal(last.total, 24);
    assert.equal(new Set(all.map((r) => r.sender)).size, 24);
    for (const r of all) {
      const full = simulate(
        { ...settings, probeAt: settings.probeAt ?? 10 },
        [scan],
        r.sender,
        0,
        true,
        false,
        true,
      ).trials[0];
      const path = (legs) => (legs.length ? [legs[0].from, ...legs.map((leg) => leg.to)] : []);
      assert.deepEqual(r.path, path(full.route));
      assert.deepEqual(r.ackPath, path(full.reply));
      assert.equal(r.at, full.forward[0].at);
      assert.equal(r.ackAt, full.backward?.[r.sender]?.at ?? null);
      assert.equal(r.reason, full.forward[0].reason);
      assert.equal(r.attempts, full.originAttempts);
      assert.equal(r.truncated, full.truncated);
    }
  }
});

test('empty, duplicate and stale radio requests cannot create spurious delivery results', () => {
  const c = defaults,
    scan = fixture(c, []);
  const args = { c, source: 2, senders: [2, 2] };
  assert.equal(study(args, [scan]).last.tested, 0);
  assert.throws(() => study({ ...args, frame: 4 }, [scan]), /snapshot/);
  assert.throws(() => study({ ...args, senders: [-1] }, [scan]), /senders/);
  assert.throws(() => study({ ...args, source: 50 }, [scan]), /receiving radio/);
});

test('worker cancellation and replacement stop the previous scan before it can report more senders', async (t) => {
  const old = globalThis.self,
    timers = [],
    sent = [];
  t.after(() => {
    if (old === undefined) delete globalThis.self;
    else globalThis.self = old;
  });
  globalThis.self = { postMessage: (message) => sent.push(message) };
  await import('../web/engine.mjs?inbound');
  t.mock.method(globalThis, 'setTimeout', (callback) => timers.push(callback));
  const c = { ...defaults, occupancy: 0, attendees: 4 };
  const base = { nodes: fixture(c, []).nodes, people: new Float32Array(8) };
  const args = { c, base, id: 1, key: 1, source: 0, friend: -1, dm: false, isolated: true, frame: 0 };
  const dispatch = (overrides) => self.onmessage({ data: { ...args, ...overrides } });
  dispatch({ buffer: new ArrayBuffer(W * W * 3), fine: new ArrayBuffer(W * W * 4) });
  assert.ok(sent[0].quiet, sent[0].error);
  timers.length = 0;
  dispatch({ check: 1, inbound: true });
  dispatch({ cancelCheck: true });
  dispatch({ check: 2, inbound: true, senders: [1] });
  while (timers.length) timers.shift()();
  assert.equal(sent.filter((r) => r.check === 1).length, 1);
  assert.equal(sent.at(-2).row.progress, 1);
  assert.equal(sent.at(-2).row.results[0].sender, 1);
  assert.equal(sent.at(-1).done, true);
});
