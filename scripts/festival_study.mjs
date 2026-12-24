// Whole-festival request and reception study. Run from the repo root with
// node scripts/festival_study.mjs to recreate out/festival-traffic.csv and
// out/festival-areas.csv. --part with one seed produces separate worker files.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { grid, siteData } from './radio_audit.mjs';
import { festivalDefaults as defaults, festivalScenarios, generate, movement } from '../web/scene.mjs';
import { grow } from '../web/growth.mjs';
import { vehicles } from '../web/vehicles.mjs';
import { densityOf } from '../web/rf.mjs';
import { snapshot, siteTag, unpackPaths } from '../web/paths.mjs';
import { measureLoad } from '../web/load-controls.mjs';
import { cohort, summarizeAreas } from '../web/traffic-results.mjs';
import { simulate } from '../web/network.mjs';
const part = process.argv[2] === '--part';
const seeds = part ? [Number(process.argv[3])] : [42, 43, 44, 45, 46];
const folder = part ? (process.argv[4] ?? 'out/raw/festival') : 'out';
mkdirSync(folder, { recursive: true });
function sink(name) {
  let fields;
  const file = folder + '/festival-' + name + (part ? '-' + seeds[0] : '') + '.csv';
  return (record) => {
    if (!fields) {
      fields = Object.keys(record);
      writeFileSync(file, fields.join(',') + '\n');
    }
    assert.deepEqual(Object.keys(record), fields);
    const data = Object.values(record).map((x) => {
      if (x == null) return '';
      if (typeof x === 'number') {
        assert.ok(Number.isFinite(x));
        return +x.toFixed(5);
      }
      assert.ok(!/[,\r\n]/.test(x));
      return x;
    });
    appendFileSync(file, data.join(',') + '\n');
  };
}
const traffic = sink('traffic'),
  areas = sink('areas');
const site = siteData();
for (const seed of seeds) {
  const crowdSeed = defaults.crowdSeed + seed - 42;
  site.cars = vehicles(defaults.occupancy, crowdSeed, false).heights;
  site.tag = siteTag(site);
  for (const [scene, users] of [['day', 500], ['night', 500], ...(seed === 42 ? [['night', 800]] : [])]) {
    const config = {
      ...defaults,
      ...festivalScenarios[scene],
      scene,
      seed,
      crowdSeed,
      users,
      omitProbes: true,
      collectText: true,
    };
    const base =
      users === 500 ? generate(config, site) : grow(generate(defaults, site), defaults, site, users);
    const frames = Array.from({ length: scene === 'day' ? 1 : 5 }, (_, minute) => {
      const { nodes, people } = movement(base, config, minute * 60);
      const terrain = { ...site, density: densityOf(people) };
      const name =
        users === 800
          ? 'growth-' + minute
          : scene === 'day'
            ? 'afternoon'
            : minute
              ? 'walk-' + minute
              : 'paths';
      const cache = seed === 42 ? unpackPaths(grid(name)) : null;
      const f = snapshot(terrain, config, nodes, null, cache);
      if (cache) assert.equal(f.tag, cache.tag);
      return f;
    });
    frames[0].movementBase = base;
    const scenarios =
      scene === 'day' ? ['day'] : users === 500 ? ['night', 'walk', 'spread', 'surge'] : ['spread', 'surge'];
    for (const scenario of scenarios) {
      const move = ['walk', 'spread', 'surge'].includes(scenario);
      const burst = scenario === 'walk' ? 0 : 25;
      const burstWindow = scenario === 'surge' ? 0 : 60;
      let requests;
      for (const preset of ['MediumFast', 'MediumTurbo']) {
        for (const chatSize of burst ? [0, 5] : [0]) {
          for (const hops of chatSize === 5 && move && users === 500 ? [3, 2] : [3]) {
            const c = { ...config, preset, burst, burstWindow, move, chatSize, hops };
            const scans = move ? frames : frames.slice(0, 1);
            const run = simulate(c, scans, 0, -1, false, true);
            assert.equal(run.probes, 0);
            const list = cohort(run.load.messages);
            const demand = run.load.messages.map((p) => [p.kind, p.born, p.from, p.to, p.burst]);
            // Compare requests as a multiset, independent of processing order
            // for a set of simultaneous presses.
            demand.sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[3] - b[3] || a[0].localeCompare(b[0]));
            requests ??= demand;
            assert.deepEqual(demand, requests);
            if (burst) assert.equal(list.length, c.users / 4);
            for (const msg of list) assert.equal(msg.targets, (chatSize || c.users) - 1);
            const table = summarizeAreas(run.load, base.nodes, c.users);
            const r = measureLoad(c, run);
            const meta = { seed, scenario, preset, users, hops, chat_size: chatSize, crowd_seed: crowdSeed };
            const peaks = {};
            assert.equal(run.load.monitors.length, 9);
            for (const { name, busy } of run.load.monitors) {
              const key = name.toLowerCase().replaceAll(' ', '_');
              const max = Math.max(...busy);
              peaks[key + '_peak_pct'] = max;
              peaks[key + '_peak_end_s'] = busy.indexOf(max) + 1;
            }
            const sum = (key) => table.reduce((n, row) => n + row[key], 0);
            assert.equal(sum('attempts'), r.targets);
            assert.equal(sum('received'), r.delivered);
            for (const { name, attempts, received } of table) {
              areas({
                ...meta,
                area: name,
                targets: attempts,
                delivered: received,
                delivery_pct: (100 * received) / attempts,
              });
            }
            traffic({
              ...meta,
              requests: r.attempted,
              started: r.started,
              targets: r.targets,
              delivered: r.delivered,
              delivery_pct: r.reach,
              all_received: r.allReceived,
              rf_pct: r.rfReach,
              surge_starts_1s: list.filter((p) => p.burst && p.start != null && p.start < 121).length,
              surge_starts_60s: list.filter((p) => p.burst && p.start != null && p.start < 180).length,
              within_60s: r.within,
              wait95_s: r.p95,
              busy_median_pct: r.busy,
              busy95_pct: run.busy95,
              position_held: r.held,
              position_due: r.due,
              position_starts: r.sent,
              tx: run.attempts,
              relays: run.relays,
              dm: run.dm,
              dm_hits: run.dmHits,
              dm_acks: run.ack,
              queue_drops: run.queueDrops,
              ...peaks,
            });
          }
        }
      }
    }
  }
}
