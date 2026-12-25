import assert from 'node:assert/strict';
import test from 'node:test';
import { simulate } from '../web/network.mjs';
import { cell, coordinates, smartDistance, positionClock } from '../web/position.mjs';
import { defaults } from '../web/scene.mjs';

const ranch = { x: 1194, y: 786 };
const tripolee = { x: 983, y: 985 };

test('festival grid maps to signed GPS E7 coordinates at stages and corners', () => {
  // Independent PROJ reference via pyproj 3.8, always_xy=True, 26916 → 4326.
  // Easting = 549500 + 1.5*x, northing = 4820200 - 1.5*y.
  for (const [point, lat, lon] of [
    [{ x: 60, y: 60 }, 435322865, -863862724],
    [{ x: 1740, y: 1740 }, 435094255, -863553283],
    [{ x: 900, y: 900 }, 435208570, -863707974],
    [ranch, 435223665, -863653248],
    [tripolee, 435197006, -863692690],
    [{ x: 1297, y: 618 }, 435246248, -863633893],
  ])
    assert.deepEqual(coordinates(point), { lat, lon });
});

test('the 19-bit grid follows geographic cell boundaries through Ranch Arena', () => {
  const before = { x: 1194, y: 839 },
    after = { x: 1194, y: 840 };
  // E7 latitude 435216384 separates two cells here, 1.5 m apart on the map.
  assert.equal(cell(ranch), cell(before));
  assert.notEqual(cell(before), cell(after));
  assert.equal(smartDistance(ranch, before, false), 0);
  assert.equal(smartDistance(before, after, false), Math.fround(91.019394));
  assert.equal(smartDistance(ranch, { x: 1230, y: 786 }, false), Math.fround(65.999397));
});

test('smart movement uses the precision of the selected channel before comparing against 200 m', () => {
  const walk = { x: 1194, y: 920 };
  assert.ok(smartDistance(ranch, walk, true) >= 200);
  assert.ok(smartDistance(ranch, walk, false) < 200);
  // The coarse coordinates have shifted two latitude cells, preserving longitude.
  assert.equal(smartDistance(ranch, walk, false), Math.fround(182.038788));
  assert.ok(smartDistance(ranch, { x: 1194, y: 962 }, false) >= 200);
  for (const [squad, meters] of [
    [true, 434.4133],
    [false, 428.32608],
  ]) {
    assert.equal(smartDistance(ranch, tripolee, squad), Math.fround(meters));
    assert.equal(smartDistance(tripolee, ranch, squad), Math.fround(meters));
    assert.equal(smartDistance(ranch, ranch, squad), 0);
  }
});

test('EF27 event mode clamps the smart interval to 300 seconds, even for a fast walk', () => {
  // Four radios with no shared RF path isolate each sender's own update policy.
  const scans = Array.from({ length: 5 }, (_, minute) => ({
    nodes: Array.from({ length: 4 }, (_, i) => ({ x: 1194 + 10 * i, y: 786 + 45 * minute })),
    loss: new Float32Array(16).fill(Infinity),
  }));
  const fixes = (eventMode, smartTime) => {
    const config = {
      ...defaults,
      users: 4,
      beacons: 0,
      move: true,
      traffic: 0,
      omitProbes: true,
      gpsSeconds: 30,
      smartDistance: 20,
      smartTime,
      eventMode,
    };
    const result = simulate(config, scans, 0, -1, false, true);
    return result.load.transmissions.filter((tx) => tx.kind === 'privateFix');
  };
  const clamped = fixes(true, 30);
  assert.deepEqual(clamped, fixes(true, 300));
  assert.ok(clamped.length > 0);
  assert.equal(new Set(clamped.map((tx) => tx.from)).size, clamped.length);
  assert.ok(fixes(false, 30).length > clamped.length);
});

test('EF27 polling, fresh fixes and the experimental 25% gate bypass remain distinct', () => {
  function clock(patch) {
    const events = [];
    const device = positionClock(
      { ...defaults, ...patch },
      {
        squad: false,
        scale: 1,
        initial: ranch,
        primaryPhase: 0,
        copyPhase: 0,
        send: (t, kind) => {
          events.push([t, kind]);
          return true;
        },
        gate: (delta) => events.push(delta),
      },
    );
    device.fix(180, tripolee); // only 240 s since the initial send at −60
    device.tick(240, 15); // now exactly 300 s, 15/60 s busy
    return { events, device };
  }
  const normal = clock({});
  assert.deepEqual(normal.events, [1]);
  normal.device.tick(245, 14.99);
  assert.deepEqual(normal.events, [1, -1, [245, 'position']]);
  assert.deepEqual(clock({ positionGate: false }).events, [[240, 'position']]);
  const disabled = clock({ smartEnabled: false });
  disabled.device.tick(245, 0);
  assert.deepEqual(disabled.events, []);
  disabled.device.fix(246, tripolee);
  assert.deepEqual(disabled.events, [[246, 'position']]);
});
