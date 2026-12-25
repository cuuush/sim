// Node 20+, no packages. Run from the repository root:
// node scripts/growth_study.mjs > out/growth.csv
// Optional integer arguments select traffic seeds. The physical layout,
// paths and pair shadowing always use seed 42. Keep that column separate.
// One night layout, all stages walking, one minute of warm-up and 240 scored
// seconds. Requests can drain for 60 s. Busy time excludes that drain.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { festivalDefaults, generate, movement } from '../web/scene.mjs';
import { grow } from '../web/growth.mjs';
import { readSite, densityOf } from '../web/rf.mjs';
import { siteTag, snapshot, unpackPaths } from '../web/paths.mjs';
import { vehicles } from '../web/vehicles.mjs';
import { simulate } from '../web/network.mjs';

const baseline = {
  ...festivalDefaults,
  seed: 42,
  beaconSeed: 42,
  users: 500,
  attendees: 50000,
  beacons: 10,
  mast: 3,
  beaconPower: 24.5,
  move: true,
  departureShare: 0,
  omitProbes: true,
};
const asset = (name, optional = false) => {
  const path = new URL(`../web/data/${name}.bin.gz`, import.meta.url);
  if (optional && !existsSync(path)) return null;
  const bytes = gunzipSync(readFileSync(path));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};
const site = readSite(asset('site'), asset('canopy'));
site.cars = vehicles(baseline.occupancy, baseline.crowdSeed, false).heights;
site.tag = siteTag(site);
const original = generate(baseline, site);

// Retain the same 500 owners, IDs, orientations and mutual shadow draws.
// Top up each area's quota in the order of the seeded 800-user sample,
// skipping anyone already carrying a radio. The ten camp locations stay
// fixed. With 800 wearers, the beacons have new IDs and thus new shadows.
function layout(c) {
  if (c.users === baseline.users) return original;
  const base = grow(original, baseline, site, c.users);
  const radios = base.nodes.slice(0, c.users);
  assert.equal(new Set(radios.map((p) => p.person)).size, c.users);
  assert.deepEqual(radios.slice(0, baseline.users), original.nodes.slice(0, baseline.users));
  assert.deepEqual(base.nodes.slice(c.users), original.nodes.slice(baseline.users));
  return base;
}

const waits = (messages) =>
  messages
    .filter((p) => p.start !== null)
    .map((p) => p.start - p.born)
    .sort((a, b) => a - b);
const percentile = (values, p) => values[Math.floor((values.length - 1) * p)] ?? null;
const reach = (messages, users) =>
  messages.length
    ? (100 * messages.reduce((total, p) => total + p.reached, 0)) / (messages.length * (users - 1))
    : null;

const timingSeeds =
  process.argv.length > 2 ? process.argv.slice(2).map(Number) : Array.from({ length: 10 }, (_, i) => 42 + i);
assert.ok(timingSeeds.every(Number.isSafeInteger));
let header;
function write(row) {
  if (!header) {
    header = Object.keys(row);
    console.log(header.join(','));
  }
  assert.deepEqual(Object.keys(row), header);
  console.log(
    Object.values(row)
      .map((value) => {
        if (value == null) return '';
        if (typeof value === 'string') return value;
        assert.ok(Number.isFinite(value));
        return Math.round(value * 1000) / 1000;
      })
      .join(','),
  );
}

for (const users of [500, 800]) {
  const c = { ...baseline, users };
  const base = layout(c);
  const frames = Array.from({ length: 5 }, (_, i) => {
    const { nodes, people } = movement(base, c, 60 * i);
    const terrain = { ...site, density: densityOf(people) };
    // snapshot verifies geometry, RF inputs, and site data before reuse.
    const name = users === 800 ? 'growth-' + i : i ? 'walk-' + i : 'paths';
    const cache = unpackPaths(asset(name, true));
    return snapshot(terrain, c, nodes, null, cache);
  });
  const offered = new Map(timingSeeds.map((seed) => [seed, {}]));
  for (const [beacons, mast] of [
    [0, 3],
    [5, 3],
    [10, 3],
    [5, 2.4],
    [5, 5],
  ]) {
    const settings = { ...c, beacons, mast };
    const scans =
      beacons === c.beacons && mast === c.mast
        ? frames
        : frames.map((frame) =>
            snapshot(frame.terrain, settings, frame.nodes.slice(0, users + beacons), frame),
          );
    const cases = [['spread', 25, 60]];
    if (beacons === 5 && mast === 3)
      cases.push(['walk', 0, 0], ['simultaneous', 25, 0], ['simultaneous', 100, 0]);
    for (const timingSeed of timingSeeds) {
      const match = offered.get(timingSeed);
      for (const [scenario, burst, burstWindow] of cases) {
        const r = simulate({ ...settings, seed: timingSeed, burst, burstWindow }, scans, 0, -1, false, true);
        const { load } = r;
        const texts = load.messages.filter((p) => p.kind === 'text');
        const extra = texts.filter((p) => p.burst);
        const textWait = waits(texts),
          burstWait = waits(extra);
        const demand = (rows) => rows.map(({ born, from, to }) => [born, from, to]);
        const normal = demand(load.messages.filter((p) => !p.burst));
        match.background ??= normal;
        assert.deepEqual(normal, match.background);
        assert.equal(extra.length, Math.round((users * burst) / 100));
        assert.equal(new Set(extra.map((p) => p.from)).size, extra.length);
        assert.ok(extra.every((p) => (burstWindow ? p.born >= 120 && p.born < 180 : p.born === 120)));
        if (burst === 25) {
          const ids = extra.map((p) => p.from).sort((a, b) => a - b);
          match.senders ??= ids;
          assert.deepEqual(ids, match.senders);
          if (burstWindow) {
            match.spread ??= demand(extra);
            assert.deepEqual(demand(extra), match.spread);
          }
        }
        assert.equal(r.probes, 0);
        assert.equal(reach(texts, users), r.text);
        assert.equal(r.offeredPos, r.sentPos + r.gated);
        assert.ok(r.heardOrigins <= r.publicOrigins && r.publicOrigins <= r.publicQueued);
        const heard = Math.round((r.publicQueued * r.positions) / 100);
        if (!beacons) assert.equal(heard, 0);
        // Text reach counts every offered public text, including unsent zeros.
        // Wait statistics include only started messages. Camp receipt refers
        // to public positions, while due/held/queued also include private fixes.
        write({
          seed: c.seed,
          timing_seed: timingSeed,
          users,
          attendees: c.attendees,
          preset: c.preset,
          hops: c.hops,
          movement: 'all_stage_walk',
          beacons,
          mast_m: mast,
          beacon_dbm: c.beaconPower,
          scenario,
          burst_pct: burst,
          burst_start_s: burst ? 120 : null,
          burst_window_s: burstWindow,
          burst_requests: extra.length,
          burst_starts: burstWait.length,
          burst_reach_pct: reach(extra, users),
          burst_wait_p50_s: percentile(burstWait, 0.5),
          burst_wait_p95_s: percentile(burstWait, 0.95),
          text_requests: texts.length,
          text_starts: textWait.length,
          text_reach_pct: r.text,
          text_wait_p50_s: percentile(textWait, 0.5),
          text_wait_p95_s: percentile(textWait, 0.95),
          dm_requests: r.dm,
          dm_delivered: r.dmHits,
          dm_acked: r.ack,
          positions_due: r.offeredPos,
          positions_held: r.gated,
          positions_queued: r.sentPos,
          positions_started: r.onAirPos,
          public_positions: r.publicQueued,
          public_at_camp: heard,
          public_at_camp_pct: r.positions,
          public_senders: r.publicOrigins,
          senders_at_camp: r.heardOrigins,
          busy_median_pct: r.busy,
          busy_p95_pct: r.busy95,
          busy_60s_peak_median_pct: load.peak,
          busy_60s_median_ge25_s: load.over25,
          busy_60s_median_ge40_s: load.over40,
          tx: r.attempts,
          relays: r.relays,
          radio_seconds: load.radioSeconds,
          unsent: r.unsent,
          source_drops: r.sourceDrops,
        });
      }
    }
  }
}
