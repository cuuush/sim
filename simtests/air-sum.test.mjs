import test from 'node:test';
import assert from 'node:assert/strict';
import { siteData } from '../scripts/radio_audit.mjs';
import { loadMonitor } from '../web/load.mjs';
import { localAirtime, airtimeReport } from '../web/queue-view.mjs';
import { openNetwork, simulate } from '../web/network.mjs';
import { siteTag, snapshot } from '../web/paths.mjs';
import { densityOf, modem } from '../web/rf.mjs';
import { generate, interactiveDefaults, festivalScenarios } from '../web/scene.mjs';
import { streamMeter } from '../web/stream-meter.mjs';
import { streamView } from '../web/stream-view.mjs';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, a + ' vs ' + b);
const stations = {
  points: [{}, {}],
  heard: (_, from) => [from !== 3, from === 1],
  levels: (_, from) => stations.heard(0, from).map((yes) => (yes ? -80 : -150)),
};

test('Copy airtime includes nested frames, clips both minute edges and counts only audible transmissions', () => {
  // [start, end, wave, sender]. A second origin attempt is still an
  // origin. The second listener hears only the first relay.
  const frames = [
    [-61, -59.25, 1, 1],
    [-2, 2, 0, 0],
    [-1, 0.25, 2, 2],
    [0.5, 1.75, 1, 1],
    [0.75, 1, 3, 2],
    [2.75, 3.25, 0, 0],
    [4, 6, 1, 3],
    [66.5, 68, 1, 1],
  ];
  const timed = loadMonitor(4, 67, stations);
  const live = streamMeter(stations, modem(interactiveDefaults), 6);
  const pending = [];
  for (const [a, b, wave, from] of frames) {
    let frame;
    const args = [a, b, wave, a, from, 'text', 0, from === 1];
    timed.start(...args);
    pending.push([a, () => (frame = live.start(...args))], [b, () => live.complete(frame)]);
  }
  pending.sort((a, b) => a[0] - b[0]);
  timed.offered(12, 'text', 0.5);
  const { monitors, initial } = timed.finish();
  for (let t = 0; t <= 67; t++) {
    while (pending.length && pending[0][0] <= t) pending.shift()[1]();
    const sample = live.read(t);
    for (const [i, monitor] of monitors.entries()) {
      for (const key of ['airSum', 'relayAir']) {
        let seconds = 0;
        for (const [a, b, wave, from] of frames) {
          if (!stations.heard(0, from)[i] || (!wave && key === 'relayAir')) continue;
          seconds += Math.max(0, Math.min(t, b) - Math.max(t - 60, a));
        }
        close(sample[key][i], seconds / 0.6);
        close(t ? monitor[key][t - 1] : initial[key][i], sample[key][i]);
      }
    }
  }
});

test('Simultaneous copies can exceed 100% without inflating busy time or the radio meter', () => {
  const timed = loadMonitor(4, 60, stations);
  const live = streamMeter(stations, modem(interactiveDefaults), 6);
  for (let t = 0; t < 60; t++) {
    const frames = [0, 1, 2].map((from) => {
      const args = [t, t + 1, from, t, from, 'text', 0];
      timed.start(...args);
      return live.start(...args);
    });
    for (const frame of frames) live.complete(frame);
  }
  const last = live.read(60);
  const [monitor] = timed.finish().monitors;
  assert.equal(last.meter[0], 0);
  for (const [key, expected] of [['busy', 100], ['airSum', 300], ['relayAir', 200]]) {
    assert.equal(last[key][0], expected);
    assert.equal(monitor[key][59], expected);
  }
});

test('Timed and live listener totals agree through a real burst and rolling view eviction', () => {
  const site = siteData();
  site.tag = siteTag(site);
  const c = {
    ...interactiveDefaults, ...festivalScenarios.day, scene: 'day', seed: 42, users: 40,
    beacons: 2, burst: 100, burstWindow: 0, omitProbes: true, collectText: true,
  };
  const { nodes, people } = generate(c, site);
  const scans = [snapshot({ ...site, density: densityOf(people) }, c, nodes)];
  const { load } = simulate(c, scans, 0, -1, false, true);
  const session = openNetwork(c, scans);
  const live = {
    initialSample: session.initial,
    radius: session.radius,
    monitors: session.points.map(() => ({ busy: [] })),
  };
  const view = streamView(live, () => {});
  for (let t = 0; t <= 240; t += 60) {
    if (t) {
      view.accept(session.advance(60));
      view.step(t, false, 1);
    }
    const offset = Math.max(t - 60, 0);
    for (const [i, m] of live.monitors.entries()) {
      for (const key of ['airSum', 'relayAir']) {
        const series = load.monitors[i][key];
        close(live.initial[key][i], offset ? series[offset - 1] : load.initial[key][i]);
        assert.equal(m[key].length, t - offset);
        for (const [j, pct] of m[key].entries()) close(pct, series[offset + j]);
      }
    }
  }
  assert.ok(load.monitors.some((m) => m.relayAir.some((pct) => pct > 0)));
});

test('Local breakdown follows the selected listener and completed second, including pre-roll and clock rollover', () => {
  const load = {
    series: [{}, {}],
    initial: { monitors: [0, 25], airSum: [0, 30], relayAir: [0, 15] },
    monitors: [{}, { busy: [33, 100], airSum: [40, 300], relayAir: [20, 200] }],
  };
  assert.match(airtimeReport(load, 0, 0), /—/);
  assert.deepEqual(localAirtime(load, 1, 0.9), { busy: 25, total: 30, extraSeconds: 3, relayShare: 50 });
  assert.equal(localAirtime(load, 1, 1.9).total, 40);
  const last = localAirtime(load, 1, 100);
  assert.equal(last.extraSeconds, 120);
  close(last.relayShare, 200 / 3);
  assert.match(airtimeReport(load, 1, 2), /66.7%/);
});
