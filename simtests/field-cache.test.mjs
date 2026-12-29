import { sensitivities } from '../web/receivers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, W } from '../web/scene.mjs';
import { densityOf, field, readSite } from '../web/rf.mjs';
import { marginCode } from '../web/pulse.mjs';
import { vehicles } from '../web/vehicles.mjs';

// A history hit can restore a walking replay while the worker still owns
// stationary paths. Exercise the actual worker entry point, including the
// transfer of the supplementary fields. No second network run is needed.
test('cached motion uses its own poses and occupancy without replacing active packet geometry', async (t) => {
  const c = { ...defaults, users: 2, beacons: 0, occupancy: 0, attendees: 2 };
  const cacheConfig = { ...c, occupancy: 85 };
  const buffer = new ArrayBuffer(W * W * 3),
    fine = new ArrayBuffer(W * W * 4);
  function pose(x, y) {
    return {
      nodes: [
        { x, y, person: 0 },
        { x: x + 15, y: y + 16, person: 1 },
      ],
      people: new Float32Array([x, y, x + 15, y + 16]),
    };
  }
  const base = pose(420, 1081);
  const frames = [base, pose(1323, 434)];
  const original = globalThis.self;
  const sent = [],
    timers = [];
  t.after(() => {
    if (original === undefined) delete globalThis.self;
    else globalThis.self = original;
  });
  globalThis.self = {
    postMessage(message, transfer) {
      sent.push(structuredClone(message, { transfer }));
    },
  };
  await import('../web/engine.mjs?history');
  t.mock.method(globalThis, 'setTimeout', (callback) => {
    timers.push(callback);
    return callback;
  });
  t.mock.method(globalThis, 'clearTimeout', (callback) => timers.splice(timers.indexOf(callback), 1));
  const dispatch = (data) => self.onmessage({ data: structuredClone({ c, ...data }) });
  dispatch({ id: 1, key: 1, base, buffer, fine, source: 0, friend: -1, frame: 0, live: true });
  assert.ok(sent[0].traffic, sent[0].error);
  const waveRequests = [{ from: 0, snapshot: 1 }];
  dispatch({ id: 2, key: 2, c: cacheConfig, displayFrames: frames });
  dispatch({ id: 1, key: 2, waveRequests });
  assert.equal(timers.length, 0);
  dispatch({ id: 2, key: 2, c: cacheConfig, waveRequests });
  while (timers.length) timers.shift()();
  assert.equal(sent.length, 3);
  assert.ok(sent[1].local);
  assert.equal(sent[2].snapshot, 1);
  const site = readSite(buffer, fine);
  function expected(frame, c) {
    site.cars = vehicles(c.occupancy, c.crowdSeed, false).heights;
    const terrain = { ...site, density: densityOf(frame.people) };
    return Int8Array.from(field(terrain, c, frame.nodes[0], 30), (level) =>
      marginCode(level - sensitivities(c).reference),
    );
  }
  assert.deepEqual(sent[2].grid, expected(frames[1], cacheConfig));
  // The radio walked >30 m from its snapshot position into a bystander's
  // grid cell. The anonymous reference contains just that bystander.
  const senderPose = { x: 1338.75, y: 450.5 };
  dispatch({ id: 2, key: 2, c: cacheConfig,
    waveRequests: [{ from: 0, snapshot: 1, walk: 85, senderPose }] });
  while (timers.length) timers.shift()();
  const bystander = { nodes: [senderPose], people: frames[1].people.slice(2) };
  assert.deepEqual(sent.at(-1).grid, expected(bystander, cacheConfig));
  const replayCount = sent.length;
  dispatch({ id: 3, key: 1, source: 0, friend: -1, frame: 0, live: true });
  assert.deepEqual(sent[replayCount].direct, sent[0].direct);
  dispatch({ id: 3, key: 1, waveRequests: [{ from: 0, snapshot: 0 }] });
  while (timers.length) timers.shift()();
  assert.deepEqual(sent.at(-1).grid, expected(base, c));
  // A malformed worker message must report its request ID, even on error.
  dispatch({ id: 4, key: 4, buffer: new ArrayBuffer(1) });
  assert.deepEqual(sent.at(-1), { id: 4, error: 'Invalid site grid' });
});
