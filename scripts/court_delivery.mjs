// Run node scripts/court_delivery.mjs [seed ...] from the repo root.
// Paired sends from real attendees, served by the same network engine as Transmit.
import assert from 'node:assert/strict';
import { siteData } from './radio_audit.mjs';
import { webDefaults, festivalScenarios, generate, distance, stages } from '../web/scene.mjs';
import { densityOf, matrix } from '../web/rf.mjs';
import { simulate } from '../web/network.mjs';
import { deliveryTiming } from '../web/replay.mjs';
import { messageRate } from '../web/traffic-mix.mjs';

const site = siteData();
const seeds = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [42, 43, 44, 45, 46];
const [x, y] = stages[1].front;
for (const seed of seeds) for (const scene of ['day', 'night']) for (const users of [250, 500]) {
  assert(Number.isSafeInteger(seed));
  const c = { ...webDefaults, ...festivalScenarios[scene], scene, seed, users,
    move: false, probeAt: 130, probeGroup: [], campListeners: true };
  const { people, nodes } = generate(c, site);
  const terrain = { ...site, density: densityOf(people) };
  const scan = { nodes, terrain, loss: matrix(terrain, c, nodes) };
  const ids = Array.from({ length: users }, (_, id) => id);
  const front = id => distance(nodes[id], { x, y });
  const source = ids.filter(i => nodes[i].group === 1).sort((a, b) => front(a) - front(b))[0];
  assert(Number.isInteger(source));
  const targets = ids.filter(i => i !== source);
  const results = {};
  for (const mode of ['isolated', 'automatic', 'routine']) {
    const config = mode === 'automatic' ? { ...c, messagesPerHour: 0 } : c;
    const t = simulate(config, [scan], source, -1, false, true, mode === 'isolated').trials[0];
    assert(!t.truncated);
    const { arrivals, forwards } = deliveryTiming(t, targets, source);
    const received = ids => ids.filter(i => Number.isFinite(t.forward[i]?.at)).length;
    const away = targets.filter(i => nodes[i].group !== 1);
    const tx = t.events.filter(e => !e.reply && !e.receipt);
    const misses = {};
    for (const id of targets) {
      const state = t.forward[id];
      if (Number.isFinite(state.at)) continue;
      misses[state.reason] = (misses[state.reason] ?? 0) + 1;
    }
    assert.equal(Object.values(misses).reduce((a, b) => a + b, arrivals.length), targets.length);
    results[mode] = { meter: t.senderMeter, detectable: t.senderBusy, misses, delivered: arrivals.length, away: received(away),
      awayTargets: away.length, by10s: arrivals.filter(v => v <= 10).length,
      last: arrivals.at(-1) ?? null, transmissions: tx.length, wait: tx[0]?.t ?? null,
      forwarders: forwards.length, firstDecoded: tx[0]?.received.length ?? 0 };
  }
  console.log(JSON.stringify({ seed, scene, users, beacons: c.beacons, rate: messageRate(c), source,
    carry: nodes[source].carry, metresFromReference: +front(source).toFixed(1), ...results }));
}
