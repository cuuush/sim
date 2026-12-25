// node scripts/occupancy_audit.mjs [seed ...] > out/occupancy.csv
// Independently integrate the saved transmission intervals for each fixed
// listener. Half-open intervals, full windows only (no warm-up data needed).
import assert from 'node:assert/strict';
import { grid, siteData } from './radio_audit.mjs';
import { festivalDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { snapshot, siteTag, unpackPaths } from '../web/paths.mjs';
import { simulate } from '../web/network.mjs';
import { densityOf, txPower } from '../web/rf.mjs';
import { listeners } from '../web/monitors.mjs';
import { receivers } from '../web/receivers.mjs';

const site = siteData();
site.tag = siteTag(site);
const seeds = process.argv.slice(2).map(Number);
if (!seeds.length) seeds.push(42);
let header;
for (const seed of seeds) {
  const base = {
    ...festivalDefaults, ...festivalScenarios.day, scene: 'day', seed, mixedTraffic: true,
    broadcastAck: true, omitProbes: true, collectText: true,
  };
  const { nodes, people } = generate(base, site);
  const scan = snapshot({ ...site, density: densityOf(people) }, base, nodes, null,
    seed === 42 ? unpackPaths(grid('afternoon')) : null);
  for (const [name, changes] of Object.entries({
    normal: {}, noForwarding: { hops: 0 }, noTexts: { traffic: 0 },
    noGPS: { gpsSeconds: 0 }, noRetries: { broadcastAck: false },
    timerRestart: { rxRearm: true }, turbo: { preset: 'MediumTurbo' },
  })) {
    const c = { ...base, ...changes };
    const r = simulate(c, [scan], 0, -1, false, true);
    const { transmissions, monitors, series } = r.load;
    const hardware = receivers(c);
    const sensor = listeners(c, [scan], hardware.reference);
    const frames = [...r.load.entering, ...transmissions].sort((a,b) => a.t-b.t);
    const powers = nodes.map(node => txPower(c, node));
    const busy = Array.from({length: c.users}, (_, i) => {
      let until = 0, total = 0;
      for (const e of frames) {
        if (e.from !== i && powers[e.from] - scan.loss[e.from * nodes.length + i] < hardware.levels[i]) continue;
        const stop = Math.min(series.length, e.end);
        total += Math.max(0, stop - Math.max(e.t, until));
        until = Math.max(until, stop);
      }
      return total * 100 / series.length;
    }).sort((a,b) => a-b);
    assert.ok(Math.abs(busy[Math.floor((busy.length - 1)/2)] - r.busy) < 1e-6);
    let maxError = 0;
    for (const [id, m] of monitors.entries()) {
      const signals = [...r.load.entering, ...transmissions].filter(e => sensor.heard(0, e.from, e.t)[id]);
      for (let t = 60; t <= series.length; t++) {
        const edges = [];
        for (const e of signals) {
          if (e.t >= t || e.end <= t - 60) continue;
          edges.push([Math.max(t - 60, e.t), 1], [Math.min(t, e.end), -1]);
        }
        let active = 0, last = t - 60, seconds = 0;
        for (const [time, change] of edges.sort((a,b) => a[0]-b[0])) {
          if (active > 0) seconds += time - last;
          active += change;
          last = time;
        }
        maxError = Math.max(maxError, Math.abs(seconds * 100 / 60 - m.busy[t-1]));
      }
    }
    assert.ok(maxError < 0.00001);
    const relays = transmissions.filter(e => e.wave > 0);
    const row = {
      seed, name, requests: series.reduce((n, s) => n + s.demand, 0),
      tx: transmissions.length, relays: relays.length, opaqueRelays: r.load.opaqueRelays,
      privateFixRelays: relays.filter(e => e.kind === 'privateFix').length,
      textRelays: relays.filter(e => e.kind === 'text').length,
      dmRelays: relays.filter(e => e.kind === 'dm').length,
      busyMedianPct: r.busy.toFixed(2),
      ranchPct: (Array.from(monitors[0].busy).filter((_,i) => i%60===59).reduce((a,b) => a+b, 0)/4).toFixed(2),
      drops: r.load.health.network.at(-1).drops, maxErrorPctPoints: maxError.toFixed(7),
    };
    if (!header) console.log((header = Object.keys(row)).join(','));
    console.log(header.map(k => row[k]).join(','));
  }
}
