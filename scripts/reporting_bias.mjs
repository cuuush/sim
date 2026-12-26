// Synthetic EF27 telemetry stress test. Every handheld opts in here only.
// node scripts/reporting_bias.mjs 42 43 44 45 46 > out/reporting-bias.csv
import assert from 'node:assert/strict';
import { siteData } from './radio_audit.mjs';
import { festivalDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { grow } from '../web/growth.mjs';
import { siteTag, snapshot } from '../web/paths.mjs';
import { densityOf } from '../web/rf.mjs';
import { auditLoad } from '../web/network.mjs';

// Empty samples stay blank in the CSV. A quiet meter is a real zero.
function quantile(values, q = 0.5) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = q * (sorted.length - 1);
  const lo = Math.floor(at);
  return sorted[lo] + (at - lo) * (sorted[Math.ceil(at)] - sorted[lo]);
}
function remote(reports) {
  const senders = Map.groupBy(reports, (r) => r.from);
  const packetMedian = (rows) => quantile(rows.map((r) => r.meter));
  return {
    packets: reports.length,
    senders: senders.size,
    packetMedian: packetMedian(reports),
    senderMedian: quantile([...senders.values()].map(packetMedian)),
  };
}

function compare(seed, users, audit, result) {
  const { telemetry, readings } = audit;
  const { series, gates, transmissions } = result.load;
  assert.equal(series.length, 600);
  assert.ok(readings.every((samples) => samples.length === series.length));
  assert.equal(telemetry.length, result.counts.telemetry ?? 0);
  const local = readings.map((samples) => quantile(samples));
  const blocked = gates.slice(0, users).map((g) => g.telemetry);
  const blockedPolls = blocked.reduce((sum, n) => sum + n, 0);
  // A still-due report is reconsidered every minute. Count those polls,
  // including retries, separately from the radios that ever became due.
  const due = new Set(telemetry.map((r) => r.from));
  blocked.forEach((count, id) => {
    if (count) due.add(id);
  });

  // Use the same [0,600) window for creation and first completed decode.
  // Exclude warm-up carryover and post-test drainage. Each reporter can
  // create at most one scheduled report here (interval >= 1,800 seconds).
  const observers = Array.from({ length: users }, () => []);
  const starts = transmissions.filter((tx) => tx.kind === 'telemetry' && !tx.wave);
  const onAir = telemetry.filter((r) => starts.some((tx) => tx.from === r.from && tx.t >= r.at));
  assert.equal(new Set(telemetry.map((r) => r.from)).size, telemetry.length);
  for (const report of telemetry) {
    assert.ok(report.at >= 0 && report.at < series.length && report.meter < 25);
    assert.equal(new Set(report.heard).size, report.heard.length);
    if (report.heard.length) assert.ok(onAir.includes(report));
    for (const id of report.heard) {
      assert.notEqual(report.from, id);
      observers[id].push(report);
    }
  }
  // One copy per report for the fleet summary, regardless of fanout.
  // Then treat each handheld as a possible observer. Include zero-report
  // receivers in counts, omit them from medians of received meter values.
  const heard = remote(telemetry.filter((r) => r.heard.length));
  const samples = observers.map(remote);
  const active = samples.filter((s) => s.packets);
  const packetMedians = active.map((s) => s.packetMedian);
  return {
    seed,
    users,
    seconds: series.length,
    localP10: quantile(local, 0.1),
    localMedian: quantile(local),
    localP90: quantile(local, 0.9),
    localAtLeast25Pct: (100 * readings.reduce((n, row) => n + row.filter((v) => v >= 25).length, 0)) /
      (users * series.length),
    dueRadios: due.size,
    duePolls: blockedPolls + telemetry.length,
    blockedPolls,
    blockedRadios: blocked.filter(Boolean).length,
    created: telemetry.length,
    originTx: onAir.length,
    reportingRadiosLocalMedian: quantile(telemetry.map((r) => local[r.from])),
    createdMedian: remote(telemetry).packetMedian,
    heardPackets: heard.packets,
    heardSenders: heard.senders,
    heardPacketMedian: heard.packetMedian,
    heardSenderMedian: heard.senderMedian,
    observersWithReports: active.length,
    packetsPerObserverMedian: quantile(samples.map((s) => s.packets)),
    sendersPerObserverMedian: quantile(samples.map((s) => s.senders)),
    observerPacketP10: quantile(packetMedians, 0.1),
    observerPacketMedian: quantile(packetMedians),
    observerPacketP90: quantile(packetMedians, 0.9),
    observerSenderMedian: quantile(active.map((s) => s.senderMedian)),
  };
}

const site = siteData();
site.tag = siteTag(site);
const current = process.argv.includes('--current');
const seeds = process.argv.slice(2).filter((s) => s !== '--current').map(Number);
let header = true;
for (const seed of seeds.length ? seeds : [42, 43, 44, 45, 46]) {
  const base = {
    ...festivalDefaults,
    ...festivalScenarios.day,
    scene: 'day',
    seed,
    mixedTraffic: true,
    broadcastAck: true,
    deviceTelemetry: true,
    structures: current,
    rxInterrupts: current,
    loadMinutes: 10,
  };
  const { nodes, people } = grow(generate(base, site), base, site, 400);
  const c = { ...base, users: 400 };
  const scan = snapshot({ ...site, density: densityOf(people) }, c, nodes);
  const audit = { telemetry: [] };
  const result = auditLoad(c, [scan], audit);
  const row = compare(seed, c.users, audit, result);
  if (header) console.log(Object.keys(row).join(','));
  header = false;
  console.log(Object.values(row).map((x) => (x == null ? '' : +x.toFixed(3))).join(','));
}
