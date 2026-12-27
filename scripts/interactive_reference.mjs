// Recreate the mobile checks with the current app defaults. Run
// node scripts/interactive_reference.mjs from the repo root.
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { grid, siteData } from './radio_audit.mjs';
import { planningDefaults as defaults, generate, movement } from '../web/scene.mjs';
import { grow } from '../web/growth.mjs';
import { setup } from '../web/journeys.mjs';
import { densityOf } from '../web/rf.mjs';
import { siteTag, snapshot, unpackPaths } from '../web/paths.mjs';
import { audiencePatch, loadMinutes, measureLoad, profiles } from '../web/load-controls.mjs';
import { summarizeAreas } from '../web/traffic-results.mjs';
import { simulate } from '../web/network.mjs';
import { scorePlan } from '../web/planning.mjs';

const site = siteData();
site.tag = siteTag(site);
const rows = [];
function frame(name, c, { nodes, people }) {
  const key = '2026/' + name;
  const cache = existsSync(new URL('../web/data/' + key + '.bin.gz', import.meta.url))
    ? unpackPaths(grid(key))
    : null;
  return snapshot({ ...site, density: densityOf(people) }, c, nodes, null, cache);
}

function record(c, data) {
  rows.push({
    seed: c.seed, preset: c.preset, users: c.users, camps: c.beacons, independent: c.independentBackoff, hops: c.hops,
    structures: c.structures, rx_interrupts: c.rxInterrupts, rx_rearm: c.rxRearm ?? c.rxInterrupts,
    ...data,
  });
}

// Night, phone retries off, fixed groups of five. Grow the original 500
// handhelds as the fleet picker does, retaining the existing radio IDs.
for (const users of [500, 800]) {
  const { move, burst, burstWindow, chatSize } = profiles.chat;
  const config = {
    ...defaults, users, move, burst, burstWindow, ...audiencePatch(String(chatSize)),
    broadcastAck: false, omitProbes: true,
  };
  config.loadMinutes = loadMinutes(config);
  const original = generate(defaults, site);
  const base = users === 500 ? original : grow(original, defaults, site, users);
  const frames = Array.from({ length: config.loadMinutes + 1 }, (_, minute) => {
    const name = users === 800 ? 'growth-' + minute : minute ? 'walk-' + minute : 'paths';
    return frame(name, config, movement(base, config, minute * 60));
  });
  frames[0].movementBase = base;
  let requests;
  for (const profile of users === 500 ? ['chat', 'no_resets'] : ['chat']) {
    // Disable only the receive timer reset in the matched timing check.
    const c = profile === 'chat' ? { ...config, collectText: true } : { ...config, rxRearm: false };
    const run = simulate(c, frames, 0, -1, false, true);
    assert.equal(run.probes, 0);
    const demand = run.load.messages.map((p) => [p.kind, p.born, p.from, p.to, p.burst, p.targets]);
    requests ??= demand;
    assert.deepEqual(demand, requests);
    if (c.collectText) summarizeAreas(run.load, base.nodes, users);
    const r = measureLoad(c, run);
    assert.equal(r.attempted, users / 4);
    assert.equal(r.targets, users);
    record(c, {
      profile, scenario: 'spread', layout: c.scene, chat_size: c.chatSize,
      requests: r.attempted, targets: r.targets, delivered: r.delivered, delivery_pct: r.reach,
      wait95_s: r.p95, median_busy_pct: r.busy,
    });
  }
}

// Leaving the load test restores ordinary mixed background traffic.
const { base, config, source, friend } = setup(defaults, 'back40', site);
const run = simulate(config, [frame('back40', config, base)], source, friend, true, true, false);
assert.equal(run.trials.length, 8);
record(config, {
  profile: 'dm', layout: 'back40', mode: config.routing, requests: run.trials.length,
  delivered: run.delivered, confirmed: run.confirmed, mean_tx_seconds: scorePlan(run, [friend]).airtime,
});

const fields = [...new Set(rows.flatMap(Object.keys))];
const lines = rows.map((row) => fields.map((field) => {
  const value = row[field];
  if (typeof value !== 'number') return value;
  assert.ok(Number.isFinite(value));
  return +value.toFixed(6);
}).join(','));
writeFileSync(new URL('../out/interactive-reference.csv', import.meta.url),
  [fields.join(','), ...lines].join('\n') + '\n');
