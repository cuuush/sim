import test from 'node:test';
import assert from 'node:assert/strict';
import { auditLoad, simulate } from '../web/network.mjs';
import { festivalDefaults, W } from '../web/scene.mjs';
import { densityOf, readSite } from '../web/rf.mjs';
import { geometryTag, packPaths, siteTag } from '../web/paths.mjs';
import { vehicles } from '../web/vehicles.mjs';

// Four radios in range of one another. Force enough background DMs to
// exercise other people's ACKs of ACKs during this particular DM.
const nodes = Array.from({ length: 4 }, (_, i) => ({ x: 500 + i, y: 990, group: 8, person: i }));
const loss = Float32Array.from({ length: 16 }, (_, i) => (i % 5 ? 100 : Infinity));
const config = {
  ...festivalDefaults,
  seed: 2,
  users: 4,
  attendees: 4,
  stage: 0,
  camp: 0,
  beacons: 0,
  hops: 1,
  occupancy: 0,
  gpsSeconds: 0,
  x1Share: 0,
  traffic: 180,
  probeAt: 130,
};
const run = (options = {}, isolated = false) =>
  simulate({ ...config, collectAmbient: true, ...options }, [{ nodes, loss }], 0, 1, true, true, isolated);

test('an offline queue replay observes the same group send as normal playback', () => {
  const c = {
    ...config, probeGroup: [1, 2], burst: 0, mixedTraffic: true, broadcastAck: true,
    hops: 2, rxInterrupts: true, collectAmbient: true,
  };
  const scans = [{ nodes, loss }];
  const normal = simulate(c, scans, 0, -1, false, true);
  const queued = new Set();
  const audit = {
    onOffer(id, entry, accepted, evicted) {
      if (evicted) assert(queued.delete(evicted));
      if (accepted) queued.add(entry);
    },
    onService(id, entry) { assert(queued.delete(entry)); },
    onRemoval(id, entry) { assert(queued.delete(entry)); },
  };
  const study = auditLoad(c, scans, audit, 0);
  assert.deepEqual(study.trials, normal.trials);
  assert.deepEqual(study.load.ambient, normal.load.ambient);
  assert.equal(audit.atRequest.length, nodes.length);

  const stop = { stopDemandAt: c.probeAt };
  const cut = auditLoad(c, scans, stop, 0);
  assert.deepEqual(stop.atRequest, audit.atRequest);
  const before = e => e.t < c.probeAt;
  assert.deepEqual(cut.load.transmissions.filter(before), normal.load.transmissions.filter(before));
  assert(cut.load.transmissions.length < normal.load.transmissions.length);
  assert(cut.trials[0].events.some(e => e.wave && e.t > 0));
  assert.equal(cut.trials[0].queueStats.waiting, 0);
  assert(!cut.trials[0].truncated);
  assert.throws(() => auditLoad(c, scans, { stopDemandAt: c.probeAt - 1 }, 0), /Stop routine/);
  assert.throws(() => auditLoad(c, scans, { historySize: 0 }, 0), /history size/);
});

test('an optional diagnostic trace partitions all selected and background sends exactly once, including receipts', () => {
  const {
    trials: [trial],
    load,
  } = run();
  const selected = trial.events,
    other = load.ambient;
  const until = trial.at + (trial.observationEnd ?? trial.end);
  const all = load.transmissions.filter((tx) => tx.end > trial.at - 3 && tx.t < until);
  assert.ok(selected.some((e) => e.receipt) && selected.some((e) => e.reply && e.wave > 0));
  assert.ok(other.some((e) => e.kind === 'receipt' && e.t < trial.at));
  assert.ok(other.some((e) => e.t >= trial.at));
  assert.equal(all.length, selected.length + other.length);
  for (const tx of all) {
    const matches = selected.filter((e) => e.from === tx.from && e.t === tx.t - trial.at);
    assert.equal(matches.length + Number(other.includes(tx)), 1);
  }
  assert.equal(run({ probeAt: undefined }).load.ambient, undefined);
  assert.equal(run({}, true).load.ambient, undefined);
});

test('the diagnostic trace includes warm-up, and the live chart still stops before the drain', () => {
  const early = run({ seed: 5, probeAt: 0 });
  assert.ok(early.load.ambient.some((e) => e.end < 0));
  const late = run({ seed: 15, probeAt: 239.95 });
  assert.ok(late.load.ambient.some((e) => e.kind === 'receipt' && e.t >= 240));
  assert.ok(late.load.transmissions.every((e) => e.t < 240));
  for (const {
    trials: [trial],
    load,
  } of [early, late]) {
    const until = trial.at + (trial.observationEnd ?? trial.end);
    assert.ok(load.ambient.every((e) => e.end > trial.at - 3 && e.t < until));
    assert.ok(
      load.ambient.every((e) => !trial.events.some((t) => t.from === e.from && t.t === e.t - trial.at)),
    );
  }
});

test('ambient activity continues past the last selected frame while the observation remains open', () => {
  // A readable echo can postpone other pending retries. With those EF27
  // timers seed 2 never starts, while seed 9 sends but has pending work.
  for (const seed of [2, 9]) {
    const {
      trials: [trial],
      load,
    } = run({ seed, preset: 'LongSlow', timedStudy: true });
    assert.equal(trial.truncated, true);
    assert.equal(trial.observationEnd, 170);
    assert.equal(trial.events.length === 0, seed === 2);
    assert.ok(load.ambient.some((e) => e.t > trial.at + trial.end));
    assert.ok(load.ambient.every((e) => e.end > trial.at - 3 && e.t < 300));
    assert.ok(load.ambient.at(-1).t > 290);
  }
});

test('a completed private send retains ambient traffic up to a silent queue removal', () => {
  // Deliberately excessive demand to exercise a late eviction in a small fixture.
  const n = 6;
  const nodes = Array.from({ length: n }, (_, i) => ({ x: 500 + i, y: 990, group: 8, person: i }));
  const loss = Float32Array.from({ length: n * n }, (_, i) => (i % (n + 1) ? 100 : Infinity));
  const options = {
    ...config, seed: 11, users: n, attendees: n, hops: 3, preset: 'MediumFast', traffic: 850,
    probeGroup: [1, 2], timedStudy: true, collectAmbient: true,
  };
  const { trials: [trial], load } = simulate(options, [{ nodes, loss }], 0, -1, false, true);
  assert.equal(trial.truncated, false);
  const last = trial.removals.at(-1);
  assert.ok(last.t > trial.end);
  const inGap = e => e.t >= trial.at + trial.end && e.t < trial.at + last.t;
  const background = load.transmissions.filter(inGap);
  assert.ok(background.length > 0);
  assert.deepEqual(load.ambient.filter(inGap), background);
  assert.ok(load.ambient.every(e => e.t < trial.at + last.t));
});

test('omitting the background trace preserves congestion, outcomes and channel load', () => {
  const diagnostic = run();
  const scenario = run({ collectAmbient: false });
  assert.equal(scenario.load.ambient, undefined);
  assert.ok(diagnostic.load.ambient.length > 0);
  assert.deepEqual(scenario.trials, diagnostic.trials);
  assert.deepEqual(scenario.load.series, diagnostic.load.series);
  const quiet = run({ traffic: 0, collectAmbient: false });
  assert.ok(scenario.trials[0].events[0].t > quiet.trials[0].events[0].t);
});

test('the worker only prepares fields for the chosen message and preserves silent snapshots', async (t) => {
  // Provide a tiny synthetic cached matrix for every waypoint. This also
  // avoids scheduling any background heatmap job in the test worker.
  const buffer = new ArrayBuffer(W * W * 3),
    fine = new ArrayBuffer(W * W * 4);
  const site = readSite(buffer, fine);
  site.cars = vehicles(config.occupancy, config.crowdSeed, false).heights;
  site.tag = siteTag(site);
  const people = Float32Array.from(nodes.flatMap((p) => [p.x, p.y]));
  site.density = densityOf(people);
  const old = globalThis.self;
  t.after(() => {
    if (old === undefined) delete globalThis.self;
    else globalThis.self = old;
  });
  let response;
  globalThis.self = {
    postMessage(msg) {
      response = structuredClone(msg);
    },
  };
  await import('../web/engine.mjs');
  function replay(id, options) {
    const c = { ...config, move: true, ...options };
    const paths = packPaths(
      geometryTag(site, c, nodes),
      loss,
      c.users,
      new Float32Array(210 ** 2),
      c.power,
      0,
    ).buffer;
    const request = { id, c, frame: Math.round(c.probeAt / 60), source: 0, friend: 1, dm: true };
    self.onmessage({
      data: {
        ...request,
        key: id,
        base: { nodes, people },
        buffer,
        fine,
        paths,
        walkCache: Array(10).fill(paths),
      },
    });
    assert.ok(response.heat, response.error);
    const trial = response.result.trials[0];
    self.onmessage({ data: { ...request, pulse: true, trial: 0 } });
    assert.ok(response.fields, response.error);
    return { ...response, trial };
  }
  const { fields, ambient, trial } = replay(1, {});
  assert.ok(fields.raster);
  assert.equal(ambient, undefined);
  assert.ok(trial.events.length > 0);
  assert.equal(fields.margins.length, trial.events.length);
  const unsent = replay(2, { seed: 2, probeAt: 210.1, preset: 'LongSlow', timedStudy: true });
  assert.equal(unsent.trial.events.length, 0);
  assert.equal(unsent.trial.observationEnd, 300 - 210.1);
  assert.equal(unsent.fields.raster, null);
  assert.deepEqual(unsent.fields.margins, []);
  assert.equal(unsent.ambient, undefined);
  // A silent drain still follows the walking crowd to the fifth minute.
  assert.deepEqual(Object.keys(unsent.fields.positions), ['4', '5']);
  const silent = replay(3, { seed: 12, probeAt: 30.1, traffic: 0 });
  assert.equal(silent.ambient, undefined);
  assert.ok(silent.trial.events.every((e) => e.snapshot === 1));
  assert.deepEqual(Object.keys(silent.fields.positions), ['1']);
});
