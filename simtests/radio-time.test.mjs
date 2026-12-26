import test from 'node:test';
import assert from 'node:assert/strict';
import { deviceMeters, uptimeOffsets, telemetryPoll } from '../web/radio-time.mjs';
import { random } from '../web/scene.mjs';

test('a boundary clears the oldest ten seconds on the local clock, before a simultaneous read and write', () => {
  const m = deviceMeters([0, 5000]);
  for (const i of [0, 1]) {
    m.credit(i, -59, 201, true);
    m.credit(i, -55, 100);
  }
  assert.equal(m.milliseconds(0, -5), 301);
  assert.equal(m.milliseconds(1, -5), 100);
  assert.equal(m.milliseconds(0, -0.001), 301);
  m.credit(0, 0, 150, true);
  assert.equal(m.milliseconds(0, 0), 150);
  assert.equal(m.milliseconds(1, 5), 0);
  assert.equal(m.txSeconds(0, 0), 0.351);
  assert.equal(m.txSeconds(0, 3540), 0.15);
  assert.equal(m.txSeconds(0, 3600), 0);
});

test('device offsets are stable across ordering and separate the senders even with identical received power', () => {
  const a = uptimeOffsets(43, [0, 1, 2, 3]);
  assert.equal(new Set(a).size, 4);
  assert.deepEqual(uptimeOffsets(43, [2, 3, 1]), new Uint32Array([a[2], a[3], a[1]]));
  assert.ok(a.every((x) => x >= 0 && x < 60000));
});

test('staggered device windows match independent filtering of a multi-hour event log', () => {
  const rng = random(74);
  const offsets = uptimeOffsets(45, [0, 1, 2, 3]);
  const m = deviceMeters(offsets);
  const rows = Array.from(offsets, () => []);
  for (let t = -60; t < 7900; t += rng() * 4) {
    const id = Math.floor(4 * rng());
    const ms = 10 + Math.floor(230 * rng()),
      tx = rng() < 0.22;
    const clock = Math.floor((t + 60) * 1000 + offsets[id]);
    m.credit(id, t, ms, tx);
    rows[id].push({ clock, ms, tx });
    const check = (span, n, onlyTx) =>
      rows[id].reduce(
        (v, p) =>
          v + ((!onlyTx || p.tx) && Math.floor(clock / span) - Math.floor(p.clock / span) < n ? p.ms : 0),
        0,
      );
    assert.equal(m.milliseconds(id, t), check(10000, 6, false));
    assert.equal(m.txSeconds(id, t), check(60000, 60, true) / 1000);
  }
});

test('EMA for adaptive hops samples before rotation and decays across idle periods', () => {
  const m = deviceMeters([0]);
  m.credit(0, -51, 6000);
  assert.equal(m.smoothed(0, -50), 10);
  assert.equal(m.smoothed(0, 0), 10);
  assert.equal(m.seconds(0, 0), 0);
  assert.equal(m.smoothed(0, 10), (10 * 127) / 128);
  assert.ok(Math.abs(m.smoothed(0, 3600) - 10 * (127 / 128) ** 360) < 1e-5);
});

test('blocked telemetry stays one due request even after two whole report intervals', () => {
  const agenda = [];
  const events = {
    add(t, f) {
      agenda.push({ t, f });
    },
  };
  const checks = [],
    sent = [];
  telemetryPoll(events, 3, 8000, 1800.5, (t) => {
    checks.push(t);
    if (t < 3700) return false;
    sent.push(t);
    return true;
  });
  while (agenda.length) {
    assert.equal(agenda.length, 1);
    const { t, f } = agenda.shift();
    f(t);
  }
  assert.deepEqual(sent, [3723, 5583, 7443]);
  assert.equal(checks.length, 65);
  assert.equal(new Set(checks).size, checks.length);
});
