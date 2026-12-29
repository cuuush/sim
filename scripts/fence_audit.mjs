// Paired RF thresholds and a separate four-minute traffic experiment.
// Run node scripts/fence_audit.mjs [radio seed].
import assert from 'node:assert/strict';
import { siteData } from './radio_audit.mjs';
import { webDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { densityOf, matrix, txPower } from '../web/rf.mjs';
import { receivers } from '../web/receivers.mjs';
import { crossings } from '../web/radio-screens.mjs';
import { simulate } from '../web/network.mjs';
import { messageRate } from '../web/traffic-mix.mjs';

const site = siteData();
const seed = Number(process.argv[2] ?? webDefaults.seed);
assert.ok(Number.isSafeInteger(seed));
for (const scene of ['day', 'night']) {
  const c = { ...webDefaults, ...festivalScenarios[scene], scene, seed, move: false,
    omitProbes: true, collectText: true, campListeners: true, loadMinutes: 4 };
  const { people, nodes } = generate(c, site);
  const terrain = { ...site, density: densityOf(people) };
  // Re-trace both versions directly. Never load a cached, fenced path for
  // the counterfactual. Include the GA checkpoint in both configurations.
  const bare = { ...terrain, auditWithoutBoundary: true };
  const base = matrix(bare, c, nodes);
  const test = matrix(terrain, c, nodes);
  const n = nodes.length, { levels } = receivers(c, nodes);
  let audible = 0, lost = 0, changed = 0, aboveOne = 0;
  const excess = [];
  for (const [i, a] of nodes.entries()) {
    for (let j = 0; j < i; j++) {
      const b = nodes[j], k = i*n + j;
      const delta = test[k] - base[k];
      assert.ok(delta >= 0);
      if (!crossings(a.x, a.y, b.x - a.x, b.y - a.y)?.some(h => h.s.cover)) {
        assert.equal(delta, 0);
        continue;
      }
      excess.push(delta);
      if (delta > 0) changed++;
      if (delta >= 1) aboveOne++;
      for (const [tx, rx] of [[a, j], [b, i]]) {
        const limit = txPower(c, tx) - levels[rx];
        if (base[k] > limit) continue;
        audible++;
        if (test[k] > limit) lost++;
      }
    }
  }
  excess.sort((a, b) => a - b);
  const percentile = p => excess[Math.ceil(excess.length * p) - 1].toFixed(3);
  let offered;
  function traffic(terrain, loss) {
    const { load } = simulate(c, [{ nodes, terrain, loss }], 0, -1, false, true);
    const requests = load.messages.map(m => [m.born, m.from, m.bytes, m.kind, m.private, m.to]);
    offered ??= requests;
    assert.deepEqual(requests, offered);
    const meter = Object.fromEntries(load.monitors.map(m => {
      assert.equal(m.meter.length, 240);
      return [m.name, m.meter.reduce((sum, n) => sum + n, 0) / 240];
    }));
    return { requests: requests.length, starts: load.series.reduce((sum, r) => sum + r.tx, 0), meter };
  }
  console.log(JSON.stringify({ scene, seed, users: c.users, beacons: c.beacons, preset: c.preset,
    pairs: n * (n - 1) / 2, crossingPairs: excess.length, changed, aboveOne,
    medianDb: percentile(0.5), p95Db: percentile(0.95), maxDb: percentile(1),
    audibleCrossingDirections: audible, newlyBelowThreshold: lost, messagesPerHour: messageRate(c),
    baseline: traffic(bare, base), fenced: traffic(terrain, test) }));
}
