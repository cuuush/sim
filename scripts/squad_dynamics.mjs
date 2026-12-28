// Paired sensitivity. Each arm uses the same RF matrix, party-size
// distribution and originating requests, then lets the packet engine run.
// node scripts/squad_dynamics.mjs [42 43 ...]
import assert from 'node:assert/strict';
import { grid, siteData } from './radio_audit.mjs';
import { webDefaults, festivalScenarios, generate, distance } from '../web/scene.mjs';
import { squadRosters } from '../web/squads.mjs';
import { grow } from '../web/growth.mjs';
import { densityOf } from '../web/rf.mjs';
import { siteTag, snapshot, unpackPaths } from '../web/paths.mjs';
import { simulate } from '../web/network.mjs';

const site = siteData();
site.tag = siteTag(site);
const seeds = process.argv.slice(2).map(Number);
if (!seeds.length) seeds.push(42);
const sum = (items, property) => items.reduce((n, item) => n + item[property], 0);
function pairs(c, nodes) {
  const lengths = [];
  const friends = new Map();
  for (const ids of squadRosters(c, nodes)) {
    for (const [k, i] of ids.entries()) {
      friends.set(nodes[i].radioId, ids.map(j => nodes[j].radioId).filter(id => id !== nodes[i].radioId));
      for (const j of ids.slice(k + 1)) lengths.push(distance(nodes[i], nodes[j]));
    }
  }
  lengths.sort((a, b) => a - b);
  const half = Math.floor(lengths.length / 2);
  return {
    friends, pairs: lengths.length, near: lengths.filter(d => d <= 10).length,
    median: ((lengths[half] + lengths[lengths.length - 1 - half]) / 2).toFixed(1),
  };
}
console.log('scene,seed,nearby,pairs,within_10m,median_m,no_friends_kept_after_add_one,requests,group_texts,group_targets,group_deliveries,starts,sherwood_pct');
for (const scene of ['day', 'night']) {
  const cache = unpackPaths(grid('2026/' + (scene === 'day' ? 'afternoon' : 'paths')));
  for (const seed of seeds) {
    assert(Number.isSafeInteger(seed));
    const setup = { ...webDefaults, ...festivalScenarios[scene], scene, seed,
      nearbySquads: true, move: false, collectText: true, omitProbes: true, loadMinutes: 4 };
    const base = generate(setup, site);
    const added = grow(base, setup, site, setup.users + 1);
    const terrain = { ...site, density: densityOf(base.people) };
    const scan = snapshot(terrain, setup, base.nodes, null, cache);
    let offered;
    for (const nearbySquads of [false, true]) {
      const c = { ...setup, nearbySquads };
      const stats = pairs(c, base.nodes);
      const after = pairs({ ...c, users: c.users + 1 }, added.nodes);
      const lost = [...stats.friends].filter(([i, peers]) => !peers.some(j => after.friends.get(i).includes(j))).length;
      const { load } = simulate(c, [scan], 0, -1, false, true);
      const requests = load.messages.map(m => [m.born, m.from, m.bytes, m.kind, m.private]);
      offered ??= requests;
      assert.deepEqual(requests, offered);
      const texts = load.messages.filter(m => m.private && m.kind === 'text');
      const { meter } = load.monitors.find(m => m.name === 'Sherwood Court');
      assert.equal(meter.length, 240);
      const mean = meter.reduce((s, v) => s + v, 0) / meter.length;
      console.log([scene, seed, nearbySquads, stats.pairs, stats.near, stats.median, lost,
        requests.length, texts.length, sum(texts, 'targets'), sum(texts, 'reached'),
        sum(load.series, 'tx'), mean.toFixed(2)].join(','));
    }
  }
}
