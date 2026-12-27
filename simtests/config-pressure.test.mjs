import test from 'node:test';
import assert from 'node:assert/strict';
import { interactiveDefaults } from '../web/scene.mjs';
import { auditLoad, simulate } from '../web/network.mjs';

// One bridge between isolated leaves. The camp radio (if present) is
// always CLIENT/ALL. No attenuation or behavior is changed for a mode.
function fixture(camp = false) {
  const c = {
    ...interactiveDefaults, users: 10, beacons: Number(camp), hops: 1,
    attendees: 20, seed: 7, gpsSeconds: 0, messagesPerHour: 0,
    probeAt: 80, probeGroup: [2], collectText: true, broadcastAck: false,
  };
  const n = c.users + c.beacons;
  const hub = camp ? c.users : 1;
  const nodes = Array.from({ length: n }, (_, i) => ({
    x: 500 + i, y: 500, group: 0, person: i, beacon: i === c.users,
  }));
  const loss = Float32Array.from({ length: n * n }, (_, i) =>
    ((i % n === hub) !== (Math.floor(i / n) === hub)) ? 95 : Infinity);
  const allLocal = { localOnly: Array(c.users).fill(true), knownPeer: true };
  return { c, scans: [{ nodes, loss }], allLocal };
}

test('LOCAL_ONLY blocks foreign group relays but allows a readable squad, public channel or camp bridge', () => {
  const { c, scans, allLocal } = fixture();
  const send = (probeGroup, audit) => auditLoad({ ...c, probeGroup }, scans, audit, 0).trials[0];
  assert.equal(send([2], {}).messageHits, 1);
  assert.equal(send([2], allLocal).messageHits, 0);
  assert.equal(send([1, 2], allLocal).messageHits, 2);
  assert.equal(send([], allLocal).messageHits, c.users - 1);
  const camp = fixture(true);
  assert.equal(auditLoad(camp.c, camp.scans, camp.allLocal, 0).trials[0].messageHits, 1);
  assert.throws(() => send([2], { localOnly: [true], knownPeer: true }), /handhelds/);
  assert.throws(() => send([2], { localOnly: allLocal.localOnly }), /assumption/);
});

test('only the known-endpoint assumption permits an opaque DM through a LOCAL_ONLY bridge', () => {
  const { c, scans, allLocal } = fixture();
  const config = { ...c, textMix: { public: 0, group: 0, dm: 100 }, messagesPerHour: 600 };
  const normal = auditLoad(config, scans, {});
  const known = auditLoad(config, scans, allLocal);
  const unknown = auditLoad(config, scans, { ...allLocal, knownPeer: false });
  assert.deepEqual(known.load.messages, normal.load.messages);
  assert.equal(known.dm, unknown.dm);
  assert.ok(known.dmHits > unknown.dmHits);
  assert.ok(known.ack > unknown.ack);
  for (const m of unknown.load.messages) {
    if (m.delivered) assert.ok(m.from === 1 || m.to === 1);
  }
});

test('audit timings count first arrivals without changing any request or exposing a mode to ordinary runs', () => {
  const { c, scans, allLocal } = fixture();
  const config = { ...c, omitProbes: true, messagesPerHour: 900, probeGroup: [] };
  let recipients = 0;
  const result = auditLoad(config, scans, { onDelivery(m, delay) {
    assert.ok(delay >= 0 && m.born >= 0);
    recipients++;
  } });
  assert.ok(recipients > 0);
  assert.equal(recipients, result.load.messages.reduce((n, m) => n + m.reached, 0));
  const normal = simulate({ ...config, ...allLocal }, scans, 0, -1, false, true);
  assert.deepEqual(normal.load.messages, result.load.messages);
  assert.deepEqual(normal.load.series, result.load.series);
});
