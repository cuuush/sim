import { vehicles } from '../web/vehicles.mjs';
// Run from any directory with Node 20+. No network or npm dependencies.
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { generate, defaults, movement, scenarios } from '../web/scene.mjs';
import { readSite, densityOf, matrix, modem } from '../web/rf.mjs';
import { simulate } from '../web/network.mjs';

const buffer = gunzipSync(readFileSync(new URL('../web/data/site.bin.gz', import.meta.url)));
const fine = gunzipSync(readFileSync(new URL('../web/data/canopy.bin.gz', import.meta.url)));
const terrain = readSite(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength), fine);
terrain.cars = vehicles(defaults.occupancy, defaults.crowdSeed, false).heights;
const seeds = process.argv.slice(2).map(Number);
if (!seeds.length) seeds.push(42, 43, 44, 45, 46);
const presets = ['ShortFast', 'MediumFast', 'MediumTurbo', 'LongFast', 'LongTurbo'];

function* options(scenario, beacons, preset) {
  const fullSweep = beacons === 5 || scenario === 'solo';
  for (const hops of fullSweep ? [1, 2, 3] : [3]) yield { preset, hops };
  if (scenario === 'solo' && beacons === 10) yield { preset, hops: 3, beaconPower: 20 };
  if (beacons !== 5) return;
  if (scenario === 'change' && preset === 'MediumFast')
    yield { preset, hops: 3, smartTime: 30, smartDistance: 100 };
  if (scenario === 'night' || scenario === 'change') {
    yield { preset, hops: 3, extraNoise: 10 };
    yield { preset, hops: 3, relay: 20 };
  }
}

console.log(
  'scene,seed,beacons,preset,hops,smart_s,smart_m,extra_noise_db,relay_pct,beacon_dbm,direct_pct,mesh_pct,text_pct,busy_pct,busy_p95,position_queued,position_held,position_on_air,forest_queued,forest_senders,heard_at_camp,tx,relays,battery_p10_h,t1000_h,x1_h,camper_received,probes',
);
for (const seed of seeds)
  for (const scenario of ['night', 'change', 'day', 'solo']) {
    const scene = scenario === 'change' ? 'night' : scenario;
    const move = scenario === 'change';
    const start = { ...defaults, ...scenarios[scene], scene, move, seed };
    const counts = scene === 'solo' ? [0, 1, 5, 10] : scene === 'day' ? [5] : [0, 5, 10];
    const cfg = { ...start, beacons: Math.max(...counts) },
      base = generate(cfg, terrain);
    const matrices = (move ? [0, 60, 120, 180, 240] : [0]).map((t) => {
      const { people, nodes } = movement(base, cfg, t);
      return { nodes, loss: matrix({ ...terrain, density: densityOf(people) }, cfg, nodes) };
    });
    // Beacon count changes only the trailing rows and columns. Reuse identical
    // paths and the same pairwise shadow sample for every prefix.
    for (const beacons of counts) {
      const c = { ...start, beacons },
        n = c.users + beacons;
      const scans = matrices.map((snapshot) => {
        const width = snapshot.nodes.length;
        if (n === width) return snapshot;
        const loss = new Float32Array(n * n);
        for (let i = 0; i < n; i++) loss.set(snapshot.loss.subarray(i * width, i * width + n), i * n);
        return { loss, nodes: snapshot.nodes.slice(0, n) };
      });
      for (const preset of presets)
        for (const variant of options(scenario, beacons, preset)) {
          const settings = { ...c, ...variant };
          const { hops, smartTime, smartDistance, extraNoise, relay } = settings;
          const threshold = modem(settings).threshold;
          const r = simulate(settings, scans);
          const direct =
            (scans[0].loss.slice(1, c.users).filter((l) => settings.power - l >= threshold).length * 100) /
            (c.users - 1);
          const values = [
            scenario,
            seed,
            beacons,
            preset,
            hops,
            smartTime,
            smartDistance,
            extraNoise,
            relay,
            settings.beaconPower,
            direct,
            r.mesh,
            r.text,
            r.busy,
            r.busy95,
            r.sentPos,
            r.gated,
            r.onAirPos,
            r.publicQueued,
            r.publicOrigins,
            r.heardOrigins,
            r.attempts,
            r.relays,
            r.life10,
            r.oldLife,
            r.newLife,
            scene === 'solo' ? r.reach[c.users - 1] : '',
            r.probes,
          ];
          console.log(values.map((v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)).join(','));
        }
    }
  }
