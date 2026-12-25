// Node 20+, from the repository root
// node scripts/local_study.mjs > out/local.csv
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { defaults, festivalDefaults, generate, movement } from '../web/scene.mjs';
import { densityOf, matrix, readSite } from '../web/rf.mjs';
import { vehicles } from '../web/vehicles.mjs';
import { simulate } from '../web/network.mjs';

const args = process.argv.slice(2);
const festival = args[0] === '--festival';
if (festival) args.shift();
const seeds = args.length ? args.map(Number) : [42, 43, 44];
const presets = ['ShortFast', 'MediumTurbo', 'MediumFast', 'LongTurbo', 'LongFast'];
const cases = [
  { scenario: 'night', move: false, burst: 0 },
  { scenario: 'walking', move: true, burst: 0 },
  { scenario: 'surge', move: true, burst: 25 },
];
// Preserve the three-headliner stress case even when the interactive
// simulator starts with more people at the smaller stages.
const baseline = {
  ...defaults,
  scene: 'night',
  users: 500,
  attendees: 50000,
  beacons: 5,
  hops: 3,
  stage: 90,
  camp: 6,
  split: [43, 30, 27, 0, 0, 0, 0],
  ...(festival ? festivalDefaults : {}),
  burstWindow: 0,
  omitProbes: true,
};
function grid(name) {
  const bytes = gunzipSync(readFileSync(new URL(`../web/data/${name}.bin.gz`, import.meta.url)));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}
const site = readSite(grid('site'), grid('canopy'));
site.cars = vehicles(baseline.occupancy, baseline.crowdSeed, false).heights;

const total = (rows, key) => rows.reduce((sum, row) => sum + row[key], 0);
const meanReach = (rows, users) =>
  rows.length ? (100 * total(rows, 'reached')) / (rows.length * (users - 1)) : null;
const started = (rows) => rows.filter((p) => p.start !== null);
const waits = (rows) =>
  started(rows)
    .map((p) => p.start - p.born)
    .sort((a, b) => a - b);
const p95 = (a) => a[Math.floor((a.length - 1) * 0.95)] ?? null;
let header;
function write(row) {
  if (!header) {
    header = Object.keys(row);
    console.log(header.join(','));
  }
  assert.deepEqual(Object.keys(row), header);
  console.log(
    Object.values(row)
      .map((v) => {
        if (typeof v !== 'number') return v;
        assert.ok(Number.isFinite(v));
        return Math.round(v * 1000) / 1000;
      })
      .join(','),
  );
}

for (const seed of seeds) {
  assert.ok(Number.isSafeInteger(seed));
  const c = { ...baseline, seed };
  const base = generate(c, site);
  // Propagation depends on geometry. The modem changes airtime and the
  // sensitivity threshold. Reuse identical paths for each matched preset.
  const scans = [0, 60, 120, 180, 240].map((t) => {
    const { nodes, people } = movement(base, c, t);
    const terrain = { ...site, density: densityOf(people) };
    return { nodes, terrain, loss: matrix(terrain, c, nodes) };
  });
  let reference, surgeFrom;
  for (const scenario of cases) {
    for (const preset of presets) {
      const settings = { ...c, ...scenario, preset };
      const r = simulate(settings, scenario.move ? scans : scans.slice(0, 1), 0, -1, false, true);
      const { load } = r;
      const texts = load.messages.filter((p) => p.kind === 'text');
      const dms = load.messages.filter((p) => p.kind === 'dm');
      const surge = texts.filter((p) => p.burst);
      const background = load.messages.filter((p) => !p.burst).map(({ born, from, to }) => [born, from, to]);
      reference ??= background;
      assert.deepEqual(reference, background);
      assert.equal(r.probes, 0);
      assert.equal(load.monitors.length, festival ? 9 : 5);
      assert.equal(load.burst, Math.round((c.users * scenario.burst) / 100));
      assert.equal(surge.length, load.burst);
      if (scenario.burst) {
        const senders = surge.map((p) => p.from).sort((a, b) => a - b);
        surgeFrom ??= senders;
        assert.deepEqual(senders, surgeFrom);
        assert.equal(new Set(senders).size, surge.length);
        assert.ok(surge.every((p) => p.born === 120));
      }
      assert.equal(texts.length, r.counts.text ?? 0);
      assert.equal(meanReach(texts, c.users), r.text);
      assert.equal(dms.length, r.dm);
      assert.equal(dms.filter((p) => p.delivered).length, r.dmHits);
      assert.equal(r.offeredPos, r.gated + r.sentPos);
      assert.equal(
        r.unsent + r.sourceDrops + load.starts,
        Object.values(r.counts).reduce((a, b) => a + b, 0),
      );

      const peaks = {};
      for (const { name, busy } of load.monitors) {
        const site = name.toLowerCase().replaceAll(' ', '_');
        const peak = Math.max(...busy);
        peaks[site + '_peak_pct'] = peak;
        peaks[site + '_peak_end_s'] = busy.indexOf(peak) + 1;
      }
      write({
        seed,
        scenario: scenario.scenario,
        preset,
        users: c.users,
        attendees: c.attendees,
        beacons: c.beacons,
        hops: c.hops,
        traffic_x: c.traffic,
        text_requests: texts.length,
        text_starts: started(texts).length,
        text_reach_pct: r.text,
        dm_requests: dms.length,
        dm_starts: started(dms).length,
        dm_delivered: r.dmHits,
        dm_acked: r.ack,
        surge_requests: surge.length,
        surge_starts: started(surge).length,
        surge_starts_1s: started(surge).filter((p) => p.start < 121).length,
        surge_starts_60s: started(surge).filter((p) => p.start < 180).length,
        surge_reach_pct: meanReach(surge, c.users),
        surge_wait_p95_s: p95(waits(surge)),
        position_due: r.offeredPos,
        position_held: r.gated,
        position_queued: r.sentPos,
        position_starts: r.onAirPos,
        busy_median_pct: r.busy,
        busy_p95_pct: r.busy95,
        wait_median_s: load.wait50,
        wait_p95_s: load.wait95,
        unsent: r.unsent,
        source_drops: r.sourceDrops,
        tx: r.attempts,
        relays: r.relays,
        battery_p50_h: r.life,
        battery_p10_h: r.life10,
        t1000_h: r.oldLife,
        x1_h: r.newLife,
        ...peaks,
      });
    }
  }
}
