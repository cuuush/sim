// Node 24, run from the repo root: node scripts/turnover_study.mjs > out/turnover.csv
// Optional paired trial: node scripts/turnover_study.mjs --ef27 > out/turnover-ef27.csv
// Pass individual seeds as command-line arguments to run subsets in parallel.
// Reuse the unmodified EF27 walk workload. All three timed runs get ten
// minutes including Still, which is normally four minutes in the UI.
import assert from 'node:assert/strict';
import { broadcastStudy } from './ef_airtime.mjs';
import { siteData } from './radio_audit.mjs';
import { auditLoad } from '../web/network.mjs';
import { siteTag, snapshot } from '../web/paths.mjs';
import { densityOf } from '../web/rf.mjs';
import { festivalScenarios, generate, interactiveDefaults, movement } from '../web/scene.mjs';
import { checkIns } from '../web/traffic-mix.mjs';
import { messageMix } from '../web/traffic-results.mjs';

const defaults = {
  ...interactiveDefaults, ...festivalScenarios.night, ...checkIns,
  scene: 'night', messagesPerHour: 330, collectText: true, loadMinutes: 10,
};
const { users, beacons, firmware, preset, hops } = defaults;
assert.deepEqual([users, beacons, firmware, preset, hops], [500, 5, 'ef27', 'MediumFast', 3]);
const site = siteData();
site.tag = siteTag(site);
const median = values => {
  const v = [...values].sort((a, b) => a - b);
  return (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2;
};
function layout(c, base, mode) {
  const stageUsers = base.nodes.filter(p => p.group < 7).length;
  const cfg = { ...c, move: mode !== 'still', turnover: mode === 'gradual' };
  const scans = Array.from({ length: cfg.move ? c.loadMinutes + 1 : 1 }, (_, minute) => {
    const { nodes, people } = movement(base, cfg, minute * 60);
    return snapshot({ ...site, density: densityOf(people) }, cfg, nodes);
  });
  if (cfg.move) scans[0].movementBase = base;
  const started = minute => scans[cfg.move ? minute : 0].nodes.filter((p, i) => {
    const old = base.nodes[i];
    return old.group < 7 && (p.x !== old.x || p.y !== old.y);
  }).length;
  return { cfg, scans, mode, stageUsers, startedBy4: started(4), startedBy10: started(10) };
}

function run({ cfg, scans, mode, stageUsers, startedBy4, startedBy10 }, paired, trial) {
  // First intended deliveries, from the user's request time. As in
  // config_pressure.mjs, observe queued copies for a further minute.
  const timely = new Map(), fixes = new Set();
  const audit = { onDelivery(message, delay) {
    assert.ok(delay >= 0);
    if (delay <= 30) timely.set(message, (timely.get(message) ?? 0) + 1);
  }, onFix(sender, id, delay) {
    if (delay <= 30) fixes.add(sender * cfg.users + id);
  } };
  if (trial === 'both') {
    // Match config_pressure.mjs's unguarded pair() exactly. The GPS
    // check and the two-witness rule use the same handheld cohort.
    audit.experiment = broadcastStudy(cfg, { copies: 2, share: 1, minQueue: 1 });
    audit.gateFreshFix = true;
    for (const [id, radio] of scans[0].nodes.entries())
      assert.equal(!!audit.experiment.enabled(id), !radio.beacon);
  }
  const result = auditLoad(cfg, scans, audit);
  const { messages, health, transmissions: tx, series } = result.load;
  assert.equal(series.length, cfg.loadMinutes * 60);
  const requests = messages.map(m => [m.born, m.from, m.to, m.kind, m.private, m.bytes, m.recipientIds, m.burst]);
  paired.schedule ??= requests;
  assert.deepEqual(requests, paired.schedule, 'Different text requests in ' + mode);
  const groups = messages.filter(m => m.kind === 'text' && m.private);
  const dms = messages.filter(m => m.kind === 'dm');
  const hits = list => list.reduce((sum, m) => sum + (timely.get(m) ?? 0), 0);
  const mix = messageMix(messages);
  assert.ok(groups.every(m => m.targets === 4));
  for (const m of messages) assert.ok((timely.get(m) ?? 0) <= m.reached);
  const q = health.network.at(-1);
  assert.equal(q.textsOffered, requests.length);
  // tx, relays and GPS count starts in [0,600), including jobs from warm-up.
  // textStarts counts in-window requests that started at least once by 600 s.
  // Queue depth sums pending copies on all radios at the end of minute ten.
  // busy is the lower median across handhelds of the fraction of 600 s
  // occupied by any detectable TX, counting overlaps once. meter takes
  // each handset's median of one-second samples, then the fleet median.
  const precise = tx.filter(e => !e.wave && e.kind === 'privateFix').length;
  const coarse = tx.filter(e => !e.wave && e.kind === 'position').length;
  return {
    seed: cfg.seed, mode, minutes: cfg.loadMinutes, stageUsers, startedBy4, startedBy10,
    requests: requests.length, textStarts: q.textsStarted, gpsStarts: precise + coarse, precise, coarse,
    meter: median(audit.readings.map(median)), busy: result.busy, tx: tx.length, relays: tx.filter(e => e.wave).length,
    pending: q.pending, originDrops: q.originDrops, relayDrops: q.relayDrops,
    group: groups.length, targets: mix.group.targets, by30: hits(groups), all30: groups.filter(m => timely.get(m) === 4).length,
    dm: dms.length, dm30: hits(dms), dmHits: mix.dm.delivered, confirmed: mix.dm.confirmed,
    ...(trial && { trial, fixPairs30: fixes.size, installed: audit.experiment?.stats.installed ?? 0,
      suppressed: audit.experiment?.stats.suppressed ?? 0 }),
  };
}
const firmwareTrial = process.argv[2] === '--ef27';
const args = process.argv.slice(firmwareTrial ? 3 : 2);
const seeds = args.length ? args.map(Number) : [42, 104771, 209573, 314381, 419173];
assert.ok(seeds.every(Number.isSafeInteger) && new Set(seeds).size === seeds.length);
for (const seed of seeds) {
  const c = { ...defaults, seed };
  const base = generate(c, site);
  const paired = {};
  const gradual = layout(c, base, 'gradual');
  assert.ok(0 < gradual.startedBy4 && gradual.startedBy4 < gradual.startedBy10 && gradual.startedBy10 < gradual.stageUsers);
  // Keep the identical crowd, minute-by-minute RF matrices and demand
  // within each pair, but start each run with its own network state.
  const rows = firmwareTrial
    ? ['ef', 'both'].map(trial => run(gradual, paired, trial))
    : [run(layout(c, base, 'still'), paired), run(gradual, paired), run(layout(c, base, 'walk'), paired)];
  if (!firmwareTrial) {
    assert.equal(rows[0].startedBy10, 0);
    assert.equal(rows[2].startedBy4, rows[2].stageUsers);
  }
  if (seed === seeds[0]) console.log(Object.keys(rows[0]).join(','));
  for (const row of rows) console.log(Object.values(row).map(v => typeof v === 'number' ? +v.toFixed(4) : v).join(','));
}
