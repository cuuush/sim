// Run from repository root: node scripts/radio_capture.mjs > out/radio-capture.csv
// Fixed-trace stress checks, NOT a replay of changed forwarding or receiver lock.
// RF opportunities include duplicate copies and copies heard back at the origin.
// Only recorded probe/ACK events expose actual first decodes per receiver.
import assert from 'node:assert/strict';
import { setup } from '../web/journeys.mjs';
import { simulate } from '../web/network.mjs';
import { siteTag, snapshot, unpackPaths } from '../web/paths.mjs';
import { densityOf, modem, txPower } from '../web/rf.mjs';
import { festivalDefaults as defaults, generate, movement } from '../web/scene.mjs';
import { grid, siteData } from './radio_audit.mjs';
const site = siteData();
site.tag = siteTag(site);
function scan(c, { nodes, people }, name) {
  const bundle = unpackPaths(grid(name));
  const s = snapshot({ ...site, density: densityOf(people) }, c, nodes, null, bundle);
  assert.equal(s.tag, bundle.tag, 'Stale ' + name + ' paths');
  return s;
}

// The interference sum can increase only at frame starts. Never sum two
// rivals operating in disjoint portions of the target's airtime.
function simultaneous(target, rivals) {
  const starts = new Set(rivals.map((f) => Math.max(target.t, f.t)));
  return Array.from(starts, (t) => rivals.filter((f) => f.t <= t && t < f.end)).filter(
    (group) => group.length > 1,
  );
}
assert.equal(
  simultaneous({ t: 0 }, [
    { t: -1, end: 1 },
    { t: 1, end: 2 },
  ]).length,
  0,
);

function audit(name, c, scans, run, start = 0, onlyReceiver = null) {
  assert.ok(!run.isolatedOverlap, 'Distinct isolated channels must not be combined');
  const { threshold, symbol } = modem(c);
  const n = scans[0].nodes.length;
  const { entering, transmissions, series } = run.load;
  const frames = [...entering, ...transmissions].map((f) => {
    const scan = Math.max(0, Math.min(scans.length - 1, Math.round(f.t / 60)));
    const { nodes, loss } = scans[scan];
    const tx = txPower(c, nodes[f.from]);
    return { ...f, scan, signal: (i) => tx - loss[f.from * n + i] };
  });
  // Match on the absolute time and sender. Preserve warm-up tails as rivals
  // and skip target frames ending after the last recorded instant.
  for (const trial of run.trials) {
    for (const e of trial.events) {
      const t = trial.at + e.t;
      if (t >= series.length) continue;
      const f = frames.find((x) => x.from === e.from && Math.abs(x.t - t) < 1e-9);
      assert.ok(f && !f.received && Math.abs(f.end - trial.at - e.end) < 1e-9);
      assert.equal(f.scan, e.snapshot);
      f.received = new Set(e.received);
    }
  }
  for (const r of frames)
    r.conflicts = frames.filter((other) => other !== r && other.t < r.end && other.end > r.t);
  const row = {
    scenario: name,
    preset: c.preset,
    from_s: start,
    until_s: series.length,
    frames: 0,
    pair_ok: 0,
    overlap: 0,
    sum_risk: 0,
    timing_risk: 0,
    probe_decodes: 0,
    probe_overlap: 0,
    probe_sum_risk: 0,
    probe_timing_risk: 0,
    clean_prior: 0,
    probe_clean_prior: 0,
  };
  for (const f of frames) {
    if (f.t < start || f.end > series.length) continue;
    row.frames++;
    const rivals = frames.filter((r) => r !== f && r.t < f.end && r.end > f.t);
    const groups = simultaneous(f, rivals);
    for (let i = 0; i < n; i++) {
      if (i === f.from || (onlyReceiver !== null && onlyReceiver !== i)) continue;
      const desired = f.signal(i);
      const ok = desired >= threshold && rivals.every((r) => r.from !== i && desired - r.signal(i) >= 6);
      const decoded = f.received?.has(i);
      if (decoded) assert.ok(ok, 'Recorded decode outside the pairwise rule');
      if (!ok) continue;
      // Overlap counts any concurrent emission, including subthreshold signals.
      const overlap = rivals.length > 0;
      const sumRisk = groups.some(
        (group) =>
          group.reduce((sum, r) => sum + 10 ** ((r.signal(i) - desired) / 10), 0) > 10 ** (-6 / 10) + 1e-12,
      );
      // A prior above-threshold preamble + first 8 payload symbols may have
      // occupied the receiver. Its successful acquisition is unknown.
      const timingRisk = rivals.some((r) => f.t - r.t >= 28.25 * symbol && r.signal(i) >= threshold);
      const prior =
        timingRisk &&
        rivals.some(
          (r) =>
            r.t >= 0 &&
            f.t - r.t >= 28.25 * symbol &&
            r.signal(i) >= threshold &&
            r.conflicts.every(
              (other) => other.t >= f.t || (other.from !== i && r.signal(i) - other.signal(i) >= 6),
            ),
        );
      row.clean_prior += +prior;
      if (decoded) row.probe_clean_prior += +prior;
      row.pair_ok++;
      row.overlap += +overlap;
      row.sum_risk += +sumRisk;
      row.timing_risk += +timingRisk;
      if (decoded) {
        row.probe_decodes++;
        row.probe_overlap += +overlap;
        row.probe_sum_risk += +sumRisk;
        row.probe_timing_risk += +timingRisk;
      }
    }
  }
  return row;
}

// Target 1 hears three overlapping relays at -80, -87 and -87 dBm.
// The strongest wins each 7 dB comparison but its combined SIR is 3.99 dB.
const c = { ...defaults, users: 5, beacons: 0, hops: 1, traffic: 0, seed: 12 };
const nodes = Array.from({ length: 5 }, (_, i) => ({ x: 500 + i, y: 900, beacon: false }));
const loss = new Float32Array(25).fill(190);
for (const i of [2, 3, 4]) {
  loss[i] = loss[5 * i] = 145;
  loss[5 + i] = loss[5 * i + 1] = i === 2 ? 100 : 107;
}
const test = [{ nodes, loss }];
const synthetic = audit('target_1', c, test, simulate(c, test, 0, 1, false, true, true), 0, 1);
assert.equal(synthetic.pair_ok, 8);
assert.equal(synthetic.sum_risk, 8);
const rows = [synthetic];
const back = setup(defaults, 'back40', site);
const campsite = [scan(back.config, back.base, 'back40')];
const rush = { ...defaults, move: true, burst: 25, burstWindow: 0, omitProbes: true };
const base = generate(rush, site);
const walk = Array.from({ length: 5 }, (_, i) =>
  scan(rush, movement(base, rush, 60 * i), i ? 'walk-' + i : 'paths'),
);
for (const preset of ['MediumFast', 'MediumTurbo']) {
  const camp = { ...back.config, preset };
  rows.push(
    audit('back40', camp, campsite, simulate(camp, campsite, back.source, back.friend, back.dm, true)),
  );
  const surge = { ...rush, preset };
  rows.push(audit('rush25', surge, walk, simulate(surge, walk, 0, -1, false, true), 120));
}
console.log(Object.keys(rows[0]).join(','));
for (const row of rows) console.log(Object.values(row).join(','));
