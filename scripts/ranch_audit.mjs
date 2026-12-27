// From repository root: node scripts/ranch_audit.mjs > out/ranch-reception.csv
// Same path snapshots, packet engine, 1-based UI labels and single
// request as a map broadcast. Pair with an isolated flood on the same map.
import assert from 'node:assert/strict';
import { grid, siteData } from './radio_audit.mjs';
import { webDefaults, interactiveDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { densityOf } from '../web/rf.mjs';
import { snapshot, siteTag, unpackPaths } from '../web/paths.mjs';
import { receivers } from '../web/receivers.mjs';
import { simulate } from '../web/network.mjs';

// --current reproduces a fresh browser session. The original table used five camps.
const defaults = process.argv.includes('--current') ? webDefaults : interactiveDefaults;
const site = siteData();
site.tag = siteTag(site);
const issue = ['weak', 'locked', 'collision', 'halfDuplex'];
console.log('scene,sender,sender_area,traffic,tx_count,receiver,outcome,first_rx_s,first_via,best_dbm,best_via,blocker,blocker_kind,same_message,weak_copies,locked_copies,collision_copies,half_duplex_copies,model,sensitivity_dbm,best_start_s,best_end_s,other_start_s,other_end_s,locked_at_s');
for (const scene of ['day', 'night']) {
  const c = { ...defaults, ...festivalScenarios[scene], scene, probeGroup: [], probeAt: 130 };
  const { people, nodes } = generate(c, site);
  const hw = receivers(c);
  const data = grid(scene === 'day' ? '2026/afternoon' : '2026/paths');
  const scan = snapshot({ ...site, density: densityOf(people) }, c, nodes, null, unpackPaths(data));
  const id = i => i == null || i < 0 ? '' : i < c.users ? i + 1 : 'B' + (i - c.users + 1);
  const ranch = nodes.flatMap((p, i) => p.name === 'Ranch Arena' ? [i] : []);
  const first = name => nodes.findIndex(p => p.name === name);
  for (const source of new Set([0, first('Sherwood Court'), 274, nodes.findIndex(p => p.group === 7), c.users])) {
    assert.ok(source >= 0);
    for (const quiet of [false, true]) {
      const { trials: [trial] } = simulate(c, [scan], source, -1, false, !quiet, quiet);
      assert.ok(!trial.truncated && trial.events.length, 'Incomplete broadcast');
      const counts = {};
      for (const i of ranch) {
        if (i === source) continue;
        const s = trial.forward[i], got = Number.isFinite(s.at);
        const outcome = got ? s.parent === source ? 'direct' : 'relay' : s.reason;
        counts[outcome] = (counts[outcome] || 0) + 1;
        assert.ok(got || issue.includes(outcome));
        const blocker = !got && (outcome === 'locked' || outcome === 'collision') ? s.conflict : null;
        const copies = issue.map(key => !got ? s.misses?.[key] ?? 0 : null);
        const best = trial.events[s.bestTx];
        assert.equal(best.from, s.via);
        if (!got) {
          assert.equal(copies.reduce((a, b) => a + b), trial.events.length);
          assert.equal(outcome === 'weak', s.best < hw.levels[i]);
          assert.ok(s.misses[outcome] > 0);
          if (outcome === 'collision' || outcome === 'locked') {
            assert.ok(blocker.start < best.end && blocker.end > best.t);
            if (outcome === 'locked') assert.ok(blocker.lockedAt <= best.t + 1e-9);
          }
        }
        console.log([scene, id(source), nodes[source].name, quiet ? 'quiet' : 'mixed',
          trial.events.length, id(i), outcome, s.at?.toFixed(6), id(s.parent), s.best?.toFixed(1), id(s.via),
          id(blocker?.blocker), blocker?.kind, blocker?.sameMessage, ...copies,
          hw.model(i), hw.levels[i].toFixed(1), best.t.toFixed(6), best.end.toFixed(6),
          blocker?.start.toFixed(6), blocker?.end.toFixed(6), blocker?.lockedAt?.toFixed(6),
        ].join(','));
      }
      console.error(scene, id(source), nodes[source].name, quiet ? 'quiet' : 'mixed', trial.events.length, counts);
    }
  }
}
