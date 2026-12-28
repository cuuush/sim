// From the repo root: node scripts/sherwood.mjs --probe > day.csv
// --reference reproduces the 65% / fixed-five study. --published-squads
// uses the original mixed squad study. --more-inside uses 60/40/0.
// --sender-inside moves only the closest radio into the wearer’s pack.
// --probe tests the time and front-row sender series. --power checks 22 dBm.
// No archived path matrices or private observations are needed.
import assert from 'node:assert/strict';
import { siteData, grid } from './radio_audit.mjs';
import { webDefaults, festivalScenarios, generate, stages } from '../web/scene.mjs';
import { grow } from '../web/growth.mjs';
import { simulate, openNetwork } from '../web/network.mjs';
import { densityOf } from '../web/rf.mjs';
import { snapshot, siteTag, unpackPaths } from '../web/paths.mjs';
import { channelMix } from '../web/live-charts.mjs';

const site = siteData();
site.tag = siteTag(site);
const scene = process.argv.includes('--night') ? 'night' : 'day';
const full = process.argv.includes('--probe');
const series = full || process.argv.includes('--series');
const power = process.argv.includes('--power') ? 22 : 20;
const efExperiment = process.argv.includes('--experimental');
const preset = process.argv.includes('--fast') ? 'MediumFast' : 'MediumTurbo';
const cache = unpackPaths(grid('2026/' + (scene === 'day' ? 'afternoon' : 'paths')));
const start = { ...webDefaults, ...festivalScenarios[scene], scene, probeGroup: [], power, preset, efExperiment };
if (process.argv.includes('--reference') || process.argv.includes('--published-squads'))
  Object.assign(start, { nearbySquads: false, stableDevices: false, move: false });
if (process.argv.includes('--reference')) Object.assign(start, { squadShare: 65, variedSquads: false });
if (process.argv.includes('--more-inside')) start.carryMix = { clip: 60, pack: 40, pocket: 0 };
if (process.argv.includes('--fixed')) start.variedSquads = false;
if (process.argv.includes('--no-private-gps')) start.privatePositionShare = 0;
if (process.argv.includes('--old-carry')) start.carryMix = { clip: 40, pack: 40, pocket: 20 };
if (process.argv.includes('--outside')) start.carryMix = { clip: 100, pack: 0, pocket: 0 };
const base = generate(start, site);
const [x,y] = stages[1].front;
const distance = p => 1.5 * Math.hypot(p.x - x, p.y - y);
const front = base.nodes.filter(p => p.group === 1).sort((a,b) => distance(a) - distance(b));
if (process.argv.includes('--sender-inside')) front[0].carry = 1;
const terrain = { ...site, density: densityOf(base.people) };
const times = series ? [130, 10, 30, 50, 70, 90, 110, 150, 170, 190, 210, 230] : [130];
const locations = full ? front.slice(0, 8) : front.slice(0, 1);
const metric = v => v.toFixed(3);
console.log('scene,users,power,person,node,carry,distance_m,at,stage_meter,stage_detectable,sender_meter,queued,stage_relay_pct,stage_opaque_pct,tx,first_tx_s,direct,outside,received,quiet,queue_rejected,queue_evicted,weak,locked,collision,half_duplex,live_received');
let previous;
for (const users of process.argv.includes('--500') ? [500] : [500, 250]) {
  const c = { ...start, users };
  // Subset the same 500-card roster, keeping the original sender and all ten masts.
  const { nodes } = users === 500 ? base : grow(base, start, site, users, [front[0]]);
  previous = snapshot(terrain, c, nodes, previous, cache);
  const scans = [previous];
  for (const sender of locations) {
    const source = nodes.indexOf(sender);
    if (source < 0) continue;
    for (const probeAt of sender === front[0] ? times : [130]) {
      const cfg = { ...c, probeAt };
      const session = openNetwork({ ...cfg, campListeners: true }, scans, source);
      let sample;
      for (let t = 0; t < probeAt; t += 60) sample = session.advance(Math.min(60, probeAt - t)).at(-1);
      const mix = channelMix(sample.mix[1]), observer = sample.row.observer;
      assert.equal(mix.total / 600, sample.meter[1]);
      let result = session.advance(5, true).at(-1).test;
      for (let s = 5; !result.done && s < 600; s += 10) result = session.advance(Math.min(10,600-s)).at(-1).test;
      const trial = simulate(cfg, scans, source, -1, false, true).trials[0];
      const quiet = simulate(cfg, scans, source, -1, false, false, true).trials[0];
      assert.ok(!trial.truncated && !quiet.truncated);
      const targets = trial.forward.slice(0, users).filter((_, i) => i !== source);
      const direct = targets.filter(r => Number.isFinite(r.at) && r.parent === source).length;
      const outside = trial.forward.slice(0, users).filter((r, i) => nodes[i].group !== 1 && Number.isFinite(r.at)).length;
      const misses = ['weak', 'locked', 'collision', 'halfDuplex'].map(k => targets.filter(r => !Number.isFinite(r.at) && r.reason === k).length);
      const share = ms => mix.total ? metric(ms / mix.total * 100) : '';
      console.log([scene, users, power, sender.person, source + 1, sender.carry, metric(distance(sender)), probeAt,
        metric(sample.meter[1]), metric(sample.busy[1]), metric(observer.meter), observer.queue,
        share(mix.relays), share(mix.opaque), trial.events.length, trial.events[0]?.t.toFixed(4), direct, outside,
        trial.messageHits, quiet.messageHits, trial.queueStats.rejected, trial.queueStats.evicted, ...misses,
        result.done ? result.received : 'pending'].join(','));
    }
  }
}
