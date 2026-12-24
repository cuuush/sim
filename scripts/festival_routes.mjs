// One illustrative pair per stage and destination, selected before measuring
// any links. This deliberately is not a population estimate. See FESTIVAL.md.
import assert from 'node:assert/strict';
import { siteData, grid } from './radio_audit.mjs';
import { generate, festivalDefaults, stages } from '../web/scene.mjs';
import { setup } from '../web/journeys.mjs';
import { densityOf } from '../web/rf.mjs';
import { unpackPaths, siteTag, snapshot } from '../web/paths.mjs';
import { simulate } from '../web/network.mjs';
import { scorePlan } from '../web/planning.mjs';

const defaults = process.argv.includes('--live')
  ? { ...festivalDefaults, mixedTraffic: true, broadcastAck: true }
  : festivalDefaults;
const site = siteData();
site.tag = siteTag(site);
console.log(
  'layout,source,recipient,from,to,traffic,mode,sends,delivered,confirmed,echoes,directed,confirmed_first_hops,fallbacks,source_tx,all_tx,mean_tx_seconds',
);
function exercise(label, base, c, pairs, isolated, bundle) {
  const cache = unpackPaths(grid(bundle));
  const frame = snapshot({ ...site, density: densityOf(base.people) }, c, base.nodes, null, cache);
  assert.equal(frame.tag, cache.tag);
  for (const [from, to] of pairs) {
    for (const routing of ['auto', 'fresh', 'trace']) {
      const run = simulate({ ...c, routing }, [frame], from, to, true, false, isolated);
      const score = scorePlan(run, [to]);
      const trials = run.trials;
      const routes = trials.map((t) => t.routing);
      assert.equal(trials.length, 8);
      assert.ok(trials.every((t) => t.routing.attempts <= 5 && (!t.reply.length || t.route.length)));
      assert.ok(routing !== 'fresh' || routes.every((r) => r.via < 0));
      console.log(
        [
          label,
          from + 1,
          to + 1,
          base.nodes[from].name,
          base.nodes[to].name,
          isolated ? 'isolated' : 'loaded',
          routing,
          trials.length,
          run.delivered,
          run.confirmed,
          routes.filter((r) => r.echo !== null).length,
          routes.filter((r) => r.via >= 0).length,
          routes.filter((r) => r.learnedVia >= 0).length,
          routes.filter((r) => r.fallback).length,
          routes.reduce((sum, r) => sum + r.attempts, 0),
          trials.reduce((sum, t) => sum + t.events.length, 0),
          score.airtime.toFixed(6),
        ].join(','),
      );
    }
  }
}
const example = setup(defaults, 'back40', site);
exercise('back40', example.base, example.config, [[example.source, example.friend]], false, 'back40');
const base = generate(defaults, site);
const group = (i) => base.nodes.findIndex((node) => node.group === i);
const pairs = stages.flatMap((_, i) => [
  [group(i), group(i) + 1],
  [group(i), group((i + 1) % stages.length)],
  [group(i), group(7)],
]);
assert.equal(pairs.length, 21);
exercise('night', base, defaults, pairs, true, 'paths');
