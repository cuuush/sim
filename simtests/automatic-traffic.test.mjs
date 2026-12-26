import test from 'node:test';
import assert from 'node:assert/strict';
import { nodeInfoFrame, telemetryFrame } from '../web/frames.mjs';
import { listeners, listenerPoints } from '../web/monitors.mjs';
import { simulate } from '../web/network.mjs';
import { positionClock } from '../web/position.mjs';
import { pathLoss } from '../web/rf.mjs';
import { defaults, LOW, W, parked, random, stages } from '../web/scene.mjs';

test('EF27 CLIENT information and device telemetry include the selected protobuf fields', () => {
  // Serialized Data fixtures from mesh_pb2. The User includes 32 placeholder key
  // bytes, default names, MAC and explicit false is_unmessagable. DeviceMetrics
  // includes all optional fields and 86,400 s of uptime.
  const bytes = (hex) => 16 + Buffer.from(hex, 'hex').length;
  const user =
    '080412500a09213132333461626364120f4d65736874617374696320616263641a0461626364220661626364656628474220' +
    '78'.repeat(32) +
    '48004801';
  assert.equal(nodeInfoFrame('t1000e'), bytes(user));
  assert.equal(nodeInfoFrame('rak3401'), bytes(user));
  assert.equal(nodeInfoFrame('x1'), bytes(user) + 1);
  assert.equal(nodeInfoFrame('stationG3'), bytes(user) + 1);
  assert.equal(
    telemetryFrame(),
    bytes('0843121c0d004bb6671215084b159a9979401d0000a040250000803f2880a3054801'),
  );
  assert.equal(telemetryFrame(127, false), 43);
  assert.throws(() => telemetryFrame(-1), RangeError);
});

const ranch = stages[0],
  far = stages[2];
function schedule({ squad = false, age = 600, secondary = 1000, accept = true } = {}) {
  const sent = [],
    held = [];
  const clock = positionClock(defaults, {
    squad,
    scale: 1,
    initial: ranch,
    primaryPhase: (age - 60) / (squad ? 900 : 21960),
    copyPhase: (secondary - 60) / defaults.keepalive,
    send: (t, kind) => {
      sent.push([t, kind]);
      return accept || sent.length > 1;
    },
    gate: (delta) => held.push(delta),
  });
  return { ...clock, sent, held };
}

test('a published smart GPS fix bypasses the periodic gate and a rejected send stays due', () => {
  const radio = schedule({ accept: false });
  radio.fix(0, far);
  radio.tick(1, 15);
  radio.tick(6, 14.99);
  radio.tick(11, 0);
  assert.deepEqual(radio.sent, [
    [0, 'position'],
    [6, 'position'],
  ]);
  assert.deepEqual(radio.held, [1, -1]);
});

test('periodic CLIENT policy drops a stale held cell change after the wearer returns', () => {
  const radio = schedule({ age: 1200 });
  radio.fix(0, { x: 1194, y: 840 }); // one coarse cell, below smart distance
  radio.tick(1, 15);
  radio.fix(4, ranch);
  radio.tick(6, 0);
  assert.deepEqual(radio.sent, []);
  assert.deepEqual(radio.held, [1, -1]);
});

test('an independent secondary copy changes the precision of the next smart distance check', () => {
  const radio = schedule({ squad: true, age: 400 });
  radio.fix(0, { x: 1194, y: 840 });
  radio.tick(1, 0);
  // Just over 200 m at full precision, only 182 m after truncation.
  radio.fix(2, { x: 1194, y: 920 });
  assert.deepEqual(radio.sent, [[1, 'position']]);
  radio.fix(3, far);
  assert.deepEqual(radio.sent, [
    [1, 'position'],
    [3, 'privateFix'],
  ]);
});

test('GPS off and opted-out telemetry produce no fixes or device reports, preserving text demand', () => {
  const users = 64;
  const c = { ...defaults, users, beacons: 0, traffic: 12, omitProbes: true, hops: 0 };
  const scans = [ranch, far].map((stage) => ({
    nodes: Array(users).fill(stage),
    loss: new Float32Array(users ** 2).fill(Infinity),
  }));
  const run = (options) => simulate({ ...c, ...options }, scans, 0, -1, false, true);
  const off = run({ gpsSeconds: 0 });
  const on = run({ deviceTelemetry: true, gpsSeconds: 30 });
  assert.equal(off.sentPos, 0);
  assert.equal(off.counts.telemetry, undefined);
  assert.ok(on.sentPos > 0 && on.counts.telemetry > 0);
  const texts = (r) => r.load.messages.map(({ from, born, kind }) => [from, born, kind]);
  assert.deepEqual(texts(on), texts(off));
  assert.ok(texts(on).length > 0);
});

test('listener shadow follows each physical transmitter when the fleet grows or is reordered', () => {
  const terrain = {
    ground: new Float32Array(W * W),
    trees: new Uint8Array(W * W),
    density: new Float32Array(W * W),
  };
  const c = { ...defaults, festivalLayout: true };
  const mast = { ...far, beacon: true, radioId: 2 },
    card = { ...ranch, radioId: 2 };
  const nodes = [card, mast];
  const expanded = [mast, ...Array.from({ length: 600 }, (_, radioId) => ({ ...far, radioId }))];
  for (const index of [0, listenerPoints.length]) {
    const points = listeners(c, [{ terrain, nodes }], 0).points;
    const primary = index === 0;
    const rng = random(c.seed + (primary ? 97713 : 108009));
    const count = primary ? listenerPoints.length : points.length - listenerPoints.length;
    for (let i = 0; i < 502 * count * 2; i++) rng();
    const shadow = c.shadow * Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
    const boundary = c.beaconPower - pathLoss(terrain, c, mast, points[index]) - shadow;
    for (const eps of [-0.01, 0.01]) {
      const heard = (list) =>
        listeners(c, [{ terrain, nodes: list }], boundary + eps).heard(0, list.indexOf(mast))[index];
      assert.equal(heard(nodes), eps < 0);
      assert.equal(heard(expanded), eps < 0);
    }
  }
});

test('a listener on a parked roof is moved to a walkable point before attenuation is traced', () => {
  const cars = new Uint8Array((4 * W) ** 2);
  const p = listenerPoints.at(-1);
  cars[Math.floor((p.y - LOW) * 2) * W * 4 + Math.floor((p.x - LOW) * 2)] = 17;
  const terrain = { cars };
  const monitor = listeners(defaults, [{ terrain, nodes: [] }], -126);
  assert.ok(parked(terrain, p));
  assert.ok(!parked(terrain, monitor.points.at(-1)));
  assert.equal(monitor.points.at(-1).name, p.name);
});
