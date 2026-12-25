import test from 'node:test';
import assert from 'node:assert/strict';
import { liveTrace, liveReading } from '../web/live.mjs';
import { measureLoad, relayLabel } from '../web/load-controls.mjs';
import { simulate } from '../web/network.mjs';
import { sensitivities } from '../web/receivers.mjs';
import { pathLoss, txPower } from '../web/rf.mjs';
import { defaults, generate, stages, W } from '../web/scene.mjs';

test('the chart never interpolates a sample from the next second', () => {
  const busy = [20, 40, 80];
  const changed = [20, 99, 88];
  assert.equal(liveTrace(busy, 7, 1), 'M0 93H1V80');
  assert.equal(liveTrace(busy, 7, 1, true), liveTrace(changed, 7, 1, true));
  assert.notEqual(liveTrace(busy, 7, 2), liveTrace(changed, 7, 2));
  assert.equal(liveTrace(busy, null, 0), '');
  assert.equal(liveTrace(busy, 7, 0), liveTrace([100], 7, 0));
});

test('relay limit counts forwards after the direct link on either medium preset', () => {
  assert.equal(relayLabel(0), 'Direct only');
  assert.equal(relayLabel(3), '3 hops');
  assert.match(relayLabel(4), /test only/);
  const n = 9;
  const c = { ...defaults, users: n, attendees: 1000, beacons: 0, traffic: 0, seed: 12 };
  const { nodes } = generate(c);
  // Only adjacent radios can hear each other, so each extra hop adds one receiver.
  const loss = Float32Array.from({ length: n * n }, (_, k) =>
    Math.abs((k % n) - Math.floor(k / n)) === 1 ? 90 : Infinity,
  );
  for (const preset of ['MediumFast', 'MediumTurbo']) {
    for (let hops = 0; hops <= 7; hops++) {
      const { trials } = simulate({ ...c, hops, preset }, [{ nodes, loss }], 0, -1, false, false, true);
      assert.equal(trials.length, 8);
      for (const trial of trials) {
        assert.equal(trial.heard, hops + 1);
        assert.equal(trial.events.length, hops + 1);
        assert.equal(trial.events.at(-1).wave, hops);
      }
    }
  }
});

test('the four-minute position count excludes a delayed transmission during the drain', () => {
  const c = {
    ...defaults,
    preset: 'LongSlow',
    users: 4,
    beacons: 0,
    hops: 1,
    traffic: 1,
    burst: 50,
    packetSize: 180,
    seed: 33,
    omitProbes: true,
    attendees: 1000,
  };
  const { nodes } = generate(c);
  const loss = new Float32Array(16).fill(100);
  for (let i = 0; i < 4; i++) loss[i * 4 + i] = Infinity;
  const run = simulate(c, [{ nodes, loss }], 0, -1, false, true);
  const score = measureLoad(c, run);
  assert.equal(
    score.sent,
    run.load.series.reduce((sum, p) => sum + p.posTx, 0),
  );
  assert.equal(score.sent, 2);
  assert.equal(score.startedInDrain, 2);
  assert.equal(run.onAirPos, 4);
});

test('every local chart matches the audible union of actual TX intervals after a modem change', () => {
  const terrain = {
    ground: new Float32Array(W * W),
    trees: new Uint8Array(W * W),
    density: new Float32Array(W * W),
  };
  const n = 30;
  const nodes = Array.from({ length: n }, (_, i) => ({ ...stages[i % 3], x: stages[i % 3].x + 0.2 * i }));
  const loss = new Float32Array(n * n).fill(100);
  for (let i = 0; i < n; i++) loss[i * n + i] = Infinity;
  const scans = [{ nodes, terrain, loss }];
  const runs = ['MediumFast', 'MediumTurbo'].map((preset) => {
    const c = {
      ...defaults,
      users: n,
      beacons: 0,
      preset,
      shadow: 0,
      festivalLayout: true,
      traffic: 15,
      burst: 100,
      burstWindow: 0,
      omitProbes: true,
      extraNoise: 20,
      seed: 12,
    };
    const { load } = simulate(c, scans, 0, -1, false, true);
    assert.equal(load.monitors.length, stages.length + 2);
    const timeline = [...load.entering, ...load.transmissions];
    for (const [index, point] of load.monitors.entries()) {
      const audible = nodes.map(
        (sender) => txPower(c, sender) - pathLoss(terrain, c, sender, point) >= sensitivities(c).reference,
      );
      // Independently clip the event log to the minute ending at each whole second.
      // Prior to 1:00, windows also contain unlogged warm-up traffic.
      for (let time = 60; time <= 240; time++) {
        let tail = time - 60;
        let span = 0;
        for (const tx of timeline) {
          if (tx.t >= time) break;
          if (!audible[tx.from] || tx.end <= tail) continue;
          span += Math.min(time, tx.end) - Math.max(tail, tx.t);
          tail = Math.min(time, tx.end);
        }
        const reading = liveReading(load, time, index);
        assert.ok(
          Math.abs(reading.busy - (100 * span) / 60) < 1e-5,
          preset + ' ' + point.name + ' at ' + time,
        );
      }
    }
    return load;
  });
  const requested = (run) => run.messages.map(({ from, born, kind }) => [from, born, kind]).sort();
  assert.deepEqual(requested(runs[0]), requested(runs[1]));
  assert.notEqual(runs[0].radioSeconds, runs[1].radioSeconds);
});
