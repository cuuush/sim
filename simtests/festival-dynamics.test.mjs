import test from 'node:test';
import assert from 'node:assert/strict';
import { siteData, grid } from '../scripts/radio_audit.mjs';
import { webDefaults, festivalScenarios, generate, movement } from '../web/scene.mjs';
import { settingsStore } from '../web/settings.mjs';
import { densityOf } from '../web/rf.mjs';
import { radioMovement, routeMinutes } from '../web/set-motion.mjs';
import { packMotion, unpackPaths, siteTag, snapshot, geometryTag } from '../web/paths.mjs';
import { openNetwork, simulate } from '../web/network.mjs';
import { pulseFields } from '../web/pulse.mjs';
import { fieldId, WaveWindow } from '../web/wave-window.mjs';

const site = siteData();
site.tag = siteTag(site);
const c = { ...webDefaults, move: true, users: 42, beacons: 3, attendees: 10000, probeAt: 130,
  setMotion: 'change', departShare: 80, moveShare: 30 };
const base = generate(c, site);
const frames = Array.from({ length: 11 }, (_, i) => {
  const { nodes, people } = movement(base, c, 60 * i);
  return snapshot({ ...site, density: densityOf(people) }, c, nodes);
});
frames[0].movementBase = base;

function advance(session, seconds, patch, inject = false) {
  const data = [];
  while (seconds > 0) {
    const step = Math.min(60, seconds);
    data.push(...session.advance(step, inject, patch));
    seconds -= step;
    patch = undefined;
    inject = false;
  }
  return data;
}

test('A live walk started at t=0 and an initial walk have identical radio clocks and paths', () => {
  const current = openNetwork(c, frames), manual = openNetwork({ ...c, move: false }, frames);
  const first = advance(current, 190), second = advance(manual, 190, { walking: true });
  for (const [i, r] of first.entries()) {
    assert.deepEqual(r.transmissions, second[i].transmissions);
    assert.deepEqual(r.meter, second[i].meter);
    assert.deepEqual(r.row.movement, second[i].row.movement);
    assert.deepEqual(r.row.positionRequests, second[i].row.positionRequests);
  }
  assert.ok(first.at(-1).row.movement.enRoute > 0);
  const held = advance(manual, 120, { walking: false });
  assert.ok(held.every(r => r.walk === 190));
  assert.equal(held.reduce((n, r) => n + r.row.fixes, 0), c.users);
  assert.equal(advance(manual, 1, { walking: true })[0].walk, 191);
});

test('A moving sender sees the same RF, meter and timestamps in a live injection and the map', () => {
  const from = frames[2].nodes.findIndex((p, i) => p.x !== base.nodes[i].x);
  assert.ok(from >= 0);
  const trial = simulate(c, frames, from, -1, false, true).trials[0];
  const live = openNetwork(c, frames, from);
  assert.equal(advance(live, 130).at(-1).row.observer.meter, trial.senderMeter);
  const sent = advance(live, 110, undefined, true).flatMap(r => r.transmissions).filter(t => t.kind === 'probe');
  assert.equal(sent.length, trial.events.length);
  assert.ok(sent.length && sent[0].senderPose);
  const fields = pulseFields(c, frames, trial, new Float32Array(44100), from, trial.snapshot);
  assert.equal(fields.raster, null, 'A moving sender needs a field traced at the packet pose');
  trial.events.forEach((event, i) => {
    assert.equal(event.from, sent[i].from);
    assert.equal(event.t + 130, sent[i].t);
    assert.equal(event.walk, sent[i].walk);
    assert.deepEqual(fields.margins[i], sent[i].margins);
  });
});

test('Position request accounting covers rejected and displaced originals and in-flight warmup queues', () => {
  const session = openNetwork({ ...c, gpsSeconds: 30, smartDistance: 40, messagesPerHour: 720 }, frames);
  let prior = session.initial.row.pendingGPS, samples = 0, triggered = 0;
  for (const { row } of advance(session, 600)) {
    const offers = Object.values(row.positionRequests).reduce((sum, value) => sum + value, 0);
    assert.equal(prior + offers, row.posTx + row.rejectedGPS + row.evictedGPS + row.cancelledGPS + row.pendingGPS);
    assert.ok(row.pendingGPS >= 0);
    prior = row.pendingGPS;
    samples += row.fixes;
    triggered += row.positionRequests.fresh;
  }
  assert.equal(samples, c.users * 20);
  assert.ok(triggered);
  for (const patch of [{ gpsSeconds: 0 }, { privatePositionShare: 0, forestPositions: false }]) {
    const idle = openNetwork({ ...c, ...patch }, frames);
    assert.ok(advance(idle, 60).every(r => !r.row.fixes && !r.row.posTx && !r.row.pendingGPS));
  }
});

test('Departures end, walkers continue until arrival and all paths stay put thereafter', () => {
  const stop = 60 * routeMinutes(base, c);
  const atTen = radioMovement(base, c, 600);
  assert.ok(stop > 600 && atTen.enRoute > 0);
  assert.deepEqual(radioMovement(base, c, stop), { ...atTen, enRoute: 0 });
  assert.deepEqual(movement(base, c, stop), movement(base, c, stop + 600));
});

test('A walking sender never reuses a wave grid from a different RF time or a later crowd', () => {
  const e = { from: 1, snapshot: 1, walk: 55, senderPose: { x: 1040, y: 771 }, t: 0, end: 1 };
  const other = { ...e, walk: 65, senderPose: { x: 1042, y: 772 } };
  const requests = [];
  const waves = new WaveWindow(rows => requests.push(...rows));
  waves.seek(0, [e, other]);
  assert.equal(requests.length, 2);
  waves.save({ ...requests[0], grid: 'first' });
  assert.equal(waves.get(e), 'first');
  assert.equal(waves.get(other), undefined);
  assert.notEqual(fieldId(e), fieldId({ ...e, from: 0, snapshot: 17 }));
});

test('Phone RF accelerators require both starting and ending geometry, with no precision loss', () => {
  const original = frames[4];
  const data = packMotion(original, frames[0]).buffer;
  assert.equal(unpackPaths(data, frames[1]), null);
  assert.equal(unpackPaths(data), null);
  const saved = unpackPaths(data, frames[0]);
  assert.deepEqual(snapshot(original.terrain, c, original.nodes, null, saved).loss, original.loss);
  for (const scene of ['day', 'night']) {
    const config = { ...webDefaults, ...festivalScenarios[scene], scene, move: true };
    const b = generate(config, site);
    const initial = snapshot({ ...site, density: densityOf(b.people) }, config, b.nodes,
      null, unpackPaths(grid('2026/' + (scene === 'day' ? 'afternoon' : 'paths'))));
    for (const setMotion of ['during', 'change']) for (let m = 1; m <= 10; m++) {
      const settings = { ...config, setMotion };
      const { nodes, people } = movement(b, settings, m * 60);
      const bundle = unpackPaths(grid('2026/' + [scene, setMotion, m].join('-')), initial);
      assert.equal(bundle?.tag, geometryTag({ ...site, density: densityOf(people) }, settings, nodes));
    }
  }
});

test('Movement controls persist in named presets, including zero, with bounded shares and real stages only', () => {
  const data = new Map();
  const open = () => settingsStore(new URLSearchParams(), () => ({
    setItem: (k, v) => data.set(k, v), getItem: k => data.get(k) ?? null,
  }));
  const app = open();
  const tuned = { ...c, setStage: 6, departShare: 98, moveShare: 0 };
  app.remember(c, base);
  app.remember(tuned, base);
  assert.ok(app.save('Late set', tuned, base));
  for (const settings of [open().current.settings, open().list()[0].settings])
    for (const key of ['move', 'setStage', 'departShare', 'moveShare', 'setMotion', 'nearbySquads'])
      assert.equal(settings[key], tuned[key]);
  for (const input of [{ setStage: 7 }, { departShare: 101 }, { moveShare: -1 }, { setMotion: 'flying' }]) {
    app.remember({ ...c, ...input }, base);
    assert.equal(open().current.settings.moveShare, 0);
  }
});
