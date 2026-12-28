// node scripts/set_dynamics.mjs [day|night] [onset in seconds, multiple of 60]...
// Delay the identical 10-minute movement plan against the same running clocks.
// Keep every text in the background and inject one public sender at minute 5.
import assert from 'node:assert/strict';
import { grid, siteData } from './radio_audit.mjs';
import { webDefaults, festivalScenarios, stages, generate, movement, distance } from '../web/scene.mjs';
import { siteTag, snapshot, unpackPaths } from '../web/paths.mjs';
import { densityOf } from '../web/rf.mjs';
import { openNetwork } from '../web/network.mjs';
import { meterEntries } from '../web/local-observer.mjs';

const site = siteData();
site.tag = siteTag(site);
const offsets = process.argv.slice(3).map(Number);
if (!offsets.length) offsets.push(0, 120, 240);
const sum = (rows, get) => rows.reduce((s, r) => s + get(r), 0);
const mean = (rows, get) => sum(rows, get) / rows.length;
const header = 'scene,pattern,onset,sender,walkers,walkers_200m,texts,fixes,scheduled,secondary,poll_motion,fresh_motion,pos_starts,initial_pos_queue,pos_rejected,pos_evicted,pos_cancelled,pos_queued,pos_relay_starts,all_starts,drops,queue_end,mean_sherwood_pct,peak_sherwood_pct,mean_ranch_pct,mean_tripolee_pct,sherwood_gps_pp,probe_delivered,probe_targets,probe_done';
console.log(header);
for (const scene of process.argv[2] ? [process.argv[2]] : ['day', 'night']) {
  assert.ok(scene === 'day' || scene === 'night');
  const initial = { ...webDefaults, ...festivalScenarios[scene], scene, campListeners: true, move: false };
  const base = generate(initial, site);
  const start = snapshot({ ...site, density: densityOf(base.people) }, initial, base.nodes, null,
    unpackPaths(grid('2026/' + (scene === 'day' ? 'afternoon' : 'paths'))));
  const routes = { still: [start] };
  for (const setMotion of ['during', 'change']) {
    const settings = { ...initial, move: true, setMotion };
    routes[setMotion] = [{ ...start, movementBase: base }];
    for (let i = 1; i <= 10; i++) {
      const { nodes, people } = movement(base, settings, i * 60);
      const bundle = unpackPaths(grid('2026/' + [scene, setMotion, i].join('-')), start);
      const frame = snapshot({ ...site, density: densityOf(people) }, settings, nodes, null, bundle);
      assert.equal(frame.tag, bundle?.tag, 'Rebuild paths after changing geometry');
      routes[setMotion].push(frame);
    }
  }
  const [x, y] = stages[1].front;
  const sender = base.nodes.map((p, i) => ({ i, d: distance(p, { x, y }) }))
    .filter(({ i }) => base.nodes[i].group === 1 && Object.values(routes).every(
      route => route.at(-1).nodes[i] === base.nodes[i]))
    .sort((a, b) => a.d - b.d)[0].i;
  for (const offset of offsets) {
    assert.ok(Number.isInteger(offset / 60) && offset >= 0);
    let matched;
    for (const [pattern, route] of Object.entries(routes)) {
      const c = { ...initial, setMotion: pattern === 'still' ? 'during' : pattern };
      const stream = openNetwork(c, route, sender);
      let before = stream.initial;
      for (let t = 0; t < offset; t += 60) before = stream.advance(60).at(-1);
      const rows = [];
      for (let m = 0; m < 10; m++) rows.push(...stream.advance(60, m === 5,
        !m && pattern !== 'still' ? { walking: true } : undefined));
      const offers = rows.map(s => s.row.requests);
      matched ??= offers;
      assert.deepEqual(offers, matched, 'Matched text timing, including one probe');
      const last = rows.at(-1), test = last.test;
      const travel = route.at(-1).nodes.slice(0, c.users).map((p, i) => distance(p, base.nodes[i]));
      const pos = k => sum(rows, s => s.row.positionRequests[k]);
      const count = k => sum(rows, s => s.row[k]);
      const area = i => mean(rows, s => s.meter[i]);
      const summary = [sender + 1, travel.filter(d => d > 0).length, travel.filter(d => d >= 200).length,
        sum(offers, a => a.text + a.group + a.dm), count('fixes'), pos('scheduled'), pos('secondary'),
        pos('movement'), pos('fresh'), count('posTx'),
        before.row.pendingGPS, count('rejectedGPS'), count('evictedGPS'), count('cancelledGPS'), last.row.pendingGPS,
        sum(rows, r => r.transmissions.filter(e => e.wave && ['privateFix','position'].includes(e.kind)).length),
        count('tx'), last.health.network.drops - before.health.network.drops, last.health.network.pending,
        area(1), Math.max(...rows.map(s => s.meter[1])), area(0), area(2),
        mean(rows, s => sum(meterEntries(s.mix[1]).filter(e => ['position', 'privateFix'].includes(e.kind)), e => e.ms)) / 600,
        test.received, test.targets];
      assert.ok(summary.every(Number.isFinite));
      assert.equal(before.row.pendingGPS + pos('fresh') + pos('movement') + pos('scheduled') + pos('secondary'),
        count('posTx') + count('rejectedGPS') + count('evictedGPS') + count('cancelledGPS') + last.row.pendingGPS,
        'Every original GPS request accounted for');
      assert.equal(test.at, offset + 300);
      assert.equal(count('fixes'), 2500);
      console.log([scene, pattern, offset, ...summary.map(n => Number(n.toFixed(3))), test.done].join(','));
    }
  }
}
