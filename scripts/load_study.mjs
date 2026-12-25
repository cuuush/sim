// Node 20+, no dependencies. From the repo root:
// node scripts/load_study.mjs > out/load.csv
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { defaults, generate, scenarios } from '../web/scene.mjs';
import { readSite, densityOf, matrix } from '../web/rf.mjs';
import { vehicles } from '../web/vehicles.mjs';
import { simulate } from '../web/network.mjs';

const seeds = process.argv.slice(2).map(Number);
if (!seeds.length) seeds.push(42, 43, 44);
const presets = ['ShortFast', 'MediumTurbo', 'MediumFast', 'LongFast', 'LongTurbo'];
const multipliers = [0, 1, 5, 15, 30];
const baseline = {
  ...defaults,
  ...scenarios.night,
  scene: 'night',
  move: false,
  users: 500,
  attendees: 50000,
  beacons: 5,
  hops: 3,
};

function grid(name) {
  const bytes = gunzipSync(readFileSync(new URL(`../web/data/${name}.bin.gz`, import.meta.url)));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}
const site = readSite(grid('site'), grid('canopy'));
site.cars = vehicles(baseline.occupancy, baseline.crowdSeed, false).heights;

// Each row covers the four scored minutes after warm-up. A blank text_pct
// means no public texts were offered. The eight probes are scored separately.
console.log(
  [
    'scene',
    'seed',
    'users',
    'attendees',
    'beacons',
    'hops',
    'preset',
    'traffic_x',
    'text_offered',
    'text_pct',
    'probes',
    'mesh_pct',
    'busy_pct',
    'busy_p95',
    'position_due',
    'position_queued',
    'position_held',
    'position_on_air',
    'tx',
    'relays',
    'deferrals',
    'dm',
    'dm_delivered',
    'dm_acked',
    'battery_p10_h',
    't1000_h',
    'x1_h',
    'battery_p50_h',
    'below_48h',
    'probes_on_air',
    'forest_queued',
    'forest_senders',
    'heard_at_camp',
    'position_pct',
    'wait_median_s',
    'wait_p95_s',
    'unsent',
    'source_drops',
    'all_drops',
    'tx_airtime_s',
    'peak_busy_pct',
    'seconds_over_25',
    'seconds_over_40',
  ].join(','),
);

for (const seed of seeds) {
  const c = { ...baseline, seed };
  const { people, nodes } = generate(c, site);
  const loss = matrix({ ...site, density: densityOf(people) }, c, nodes);
  const scans = [{ nodes, loss }];
  for (const traffic of multipliers) {
    let offered;
    for (const preset of presets) {
      // The engine seeds user texts independently of MAC, gates and relay
      // decisions. Verify equal offered public and direct message counts.
      const r = simulate({ ...c, preset, traffic }, scans, 0, -1, false, true);
      assert.equal(
        r.unsent + r.sourceDrops + r.load.starts,
        Object.values(r.counts).reduce((a, b) => a + b, 0),
      );
      const texts = r.counts.text ?? 0;
      offered ??= [texts, r.dm];
      assert.deepEqual([texts, r.dm], offered, `Demand changed for seed ${seed}, ${traffic}x, ${preset}`);
      const values = [
        c.scene,
        seed,
        c.users,
        c.attendees,
        c.beacons,
        c.hops,
        preset,
        traffic,
        texts,
        r.text,
        r.probes,
        r.mesh,
        r.busy,
        r.busy95,
        r.offeredPos,
        r.sentPos,
        r.gated,
        r.onAirPos,
        r.attempts,
        r.relays,
        r.deferrals,
        r.dm,
        r.dmHits,
        r.ack,
        r.life10,
        r.oldLife,
        r.newLife,
        r.life,
        r.below48,
        r.trials.filter((p) => p.trace.length).length,
        r.publicQueued,
        r.publicOrigins,
        r.heardOrigins,
        r.positions,
        r.load.wait50,
        r.load.wait95,
        r.unsent,
        r.sourceDrops,
        r.queueDrops,
        r.load.radioSeconds,
        r.load.peak,
        r.load.over25,
        r.load.over40,
      ];
      console.log(values.map((v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)).join(','));
    }
  }
}
