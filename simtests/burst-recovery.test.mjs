import test from 'node:test';
import assert from 'node:assert/strict';
import { siteData } from '../scripts/radio_audit.mjs';
import { forecastNetwork, openNetwork } from '../web/network.mjs';
import { webDefaults, generate, festivalScenarios } from '../web/scene.mjs';
import { snapshot, siteTag } from '../web/paths.mjs';
import { densityOf } from '../web/rf.mjs';
import { maxHourly } from '../web/traffic-mix.mjs';
import { dmActivity, mixReport, textCount } from '../web/live-charts.mjs';
import { trafficKind } from '../web/message-type.mjs';
import { queueCapacity } from '../web/health.mjs';

test('a two-minute burst has identical requests, DM copies, queues and meters at 1× and 24×', () => {
  const site = siteData();
  site.tag = siteTag(site);
  const c = { ...webDefaults, ...festivalScenarios.day, scene: 'day', seed: 73, users: 48, beacons: 2,
    privatePositionShare: 0, move: false, burst: 0, campListeners: true };
  const { nodes, people } = generate(c, site);
  const scans = [snapshot({ ...site, density: densityOf(people) }, c, nodes)];
  const normal = openNetwork(c, scans), fast = openNetwork(c, scans);
  const edits = [{ at: 0, patch: { messagesPerHour: maxHourly } }, { at: 120, patch: { messagesPerHour: 0 } }];
  let offered = 0, repeated = 0, peak = 0, before;
  const recent = [];
  for (let t = 0; t < 180; t += 5) {
    const patch = edits.find(e => e.at === t)?.patch;
    const batch = fast.advance(5, false, patch);
    assert.equal(batch.length, 5);
    for (let i = 0; i < 5; i++) {
      const [s] = normal.advance(1, false, i ? null : patch);
      const f = batch[i];
      assert.deepEqual(f.row, s.row);
      assert.deepEqual(f.health, s.health);
      assert.deepEqual(f.meter, s.meter);
      assert.deepEqual(f.transmissions, s.transmissions);
      const q = f.health.network;
      assert.ok(q.maxDepth <= queueCapacity);
      assert.ok(q.dmRelays + q.positions <= q.pending);
      peak = Math.max(peak, q.dmRelays);
      const dm = f.transmissions.filter(e => trafficKind(e) === 'dm');
      assert.equal(f.row.dmRelays, dm.filter(e => e.wave > 0).length);
      assert.ok(f.row.dmRetries + f.row.dmRelays <= f.row.byType.dm);
      if (t >= 120) {
        assert.equal(textCount(f.row), 0);
        repeated += f.row.dmRelays;
        recent.push(f.row);
      } else offered += textCount(f.row);
      before = f;
    }
  }
  assert.ok(offered > 0 && repeated > 0 && peak > 0);
  const stats = dmActivity(recent, 60);
  assert.equal(stats.texts, 0);
  assert.equal(stats.relays, repeated);
  assert.ok(stats.age > 0);
  assert.match(mixReport(recent), /0 new text requests/);
  // Selecting a radio after Stop must reconstruct the backlog, even when
  // the burst has already scrolled out of the last minute on the chart.
  const [forecast] = forecastNetwork(c, scans, 0, -1, false, { initial: c, at: 180, edits }).trials;
  assert.equal(forecast.live.rate, 0);
  assert.equal(forecast.live.networkWaiting, before.health.network.pending);
  assert.equal(forecast.live.drops, before.health.network.drops);
  assert.deepEqual(forecast.live.meter, before.meter);
});
