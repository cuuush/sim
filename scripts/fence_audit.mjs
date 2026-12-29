// Paired RF thresholds and a separate four-minute traffic experiment.
// Run node scripts/fence_audit.mjs [radio seed].
import assert from 'node:assert/strict';
import { siteData } from './radio_audit.mjs';
import { webDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { densityOf, matrix, modem, txPower } from '../web/rf.mjs';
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
  const base = matrix(terrain, { ...c, forestFence: false }, nodes);
  const test = matrix(terrain, { ...c, forestFence: true }, nodes);
  const n = nodes.length, { threshold } = modem(c);
  let audible = 0, lost = 0, changed = 0, aboveOne = 0;
  const excess = [];
  for (const [i, a] of nodes.entries()) {
    for (let j = 0; j < i; j++) {
      const b = nodes[j], k = i*n + j;
      const delta = test[k] - base[k];
      assert.ok(delta >= 0);
      if (!crossings(a.x, a.y, b.x - a.x, b.y - a.y, true)?.some(h => h.s.scrim)) {
        assert.equal(delta, 0);
        continue;
      }
      excess.push(delta);
      if (delta > 0) changed++;
      if (delta >= 1) aboveOne++;
      for (const tx of [a, b]) {
        const limit = txPower(c, tx) - threshold;
        if (base[k] > limit) continue;
        audible++;
        if (test[k] > limit) lost++;
      }
    }
  }
  excess.sort((a, b) => a - b);
  const percentile = p => excess[Math.ceil(excess.length * p) - 1].toFixed(3);
  let offered;
  function traffic(forestFence, loss) {
    const { load } = simulate({ ...c, forestFence }, [{ nodes, terrain, loss }], 0, -1, false, true);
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
    baseline: traffic(false, base), fenced: traffic(true, test) }));
}
