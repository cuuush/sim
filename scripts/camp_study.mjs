// node scripts/camp_study.mjs > camp.csv
// CSV on stdout. Context and a same-distance example go to stderr.
// This measures direct, median-RSSI sensitivity crossings, without flooding,
// random shadow, packet collisions or retries. It is not a packet success rate.
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { campAt, sampleCamp } from '../web/camping.mjs';
import { defaults, distance, generate, LOW, random, scenarios, W } from '../web/scene.mjs';
import { densityOf, index, modem, pathLoss, readSite, txPower } from '../web/rf.mjs';
import { vehicles } from '../web/vehicles.mjs';

const c = { ...defaults, ...scenarios.day, scene: 'day', handheld: 1.22, mast: 5, occupancy: 85 };
const pairs = 6000;
const rng = random(9217);
const read = (name) => gunzipSync(readFileSync(new URL('../web/data/' + name + '.gz', import.meta.url)));
const data = read('site.bin');
const site = readSite(
  data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
  read('canopy.bin'),
);
const parking = vehicles(c.occupancy, c.crowdSeed, false);
const parked = { ...site, cars: parking.heights };
// Retain the same sampling resolution in the empty field. Omitting the grid
// would halve the sampling frequency and change the terrain and canopy losses.
site.cars = new Uint8Array(parking.heights.length);
// Hold the same daytime crowd and terrain in both arms. Only the roof layer
// changes, even when the scene generator rejects car-occupied crowd positions.
const density = densityOf(generate(c, parked).people);
parked.density = site.density = density;
const { threshold } = modem(c);

function usable({ x, y }) {
  const cell = Math.floor(2 * (y - LOW)) * 4 * W + Math.floor(2 * (x - LOW));
  return campAt(x, y) && Number.isFinite(site.ground[index(x, y)]) && parked.cars[cell] === 0;
}

function endpoint(other) {
  let p;
  do p = sampleCamp(rng);
  while (!usable(p) || (other && distance(other, p) < 2));
  return p;
}

function measure(a, b) {
  const off = pathLoss(site, c, a, b, []);
  const on = pathLoss(parked, c, a, b, []);
  if (!Number.isFinite(off.loss + on.loss + on.vehicle) || !Number.isInteger(on.roofs))
    throw Error('Expected finite path losses, vehicle loss and a roof obstruction count.');
  return { off, on, delta: on.loss - off.loss };
}

// Kilowatt has east-west aisles. Both 108 m examples start in one aisle and
// finish in clear cells. The across-rows link ends in the fifth aisle.
const start = { x: 765, y: 1074 };
const examples = [
  ['along', { x: 837, y: 1074 }],
  ['across', { x: 765, y: 1146 }],
];
console.error(
  `${pairs} pairs · ${parking.count} parked · ${c.handheld} m handheld · ${c.mast} m mast · ${c.preset} ${threshold.toFixed(2)} dBm`,
);
for (const [label, to] of examples) {
  if (!usable(start) || !usable(to)) throw Error('Example endpoint overlaps a vehicle or leaves camp.');
  const { off, on, delta } = measure(start, to);
  console.error(
    `Kilowatt ${label} (${start.x},${start.y}) → (${to.x},${to.y}) ${on.d} m · ${on.roofs} roof runs · ${off.rssi.toFixed(2)} → ${on.rssi.toFixed(2)} dBm · ${delta.toFixed(2)} dB additional loss`,
  );
}

const results = { handheld: [], mast_down: [], mast_up: [] };
function record(list, { off, on, delta }, tx) {
  list.push({
    d: on.d,
    roofs: on.roofs,
    groundBlocked: off.blocked,
    delta,
    vehicle: on.vehicle,
    before: tx - off.loss >= threshold,
    after: tx - on.loss >= threshold,
  });
}

for (let i = 0; i < pairs; i++) {
  const a = endpoint(),
    b = endpoint(a);
  record(results.handheld, measure(a, b), txPower(c, a));
  const mast = { ...a, beacon: true },
    elevated = measure(mast, b);
  // Receive antenna gain is reciprocal. Conducted transmit power is directional.
  record(results.mast_down, elevated, txPower(c, mast));
  record(results.mast_up, elevated, txPower(c, b));
}

const bands = [
  ['all', 0, Infinity],
  ['0-250', 0, 250],
  ['250-500', 250, 500],
  ['500-1000', 500, 1000],
  ['1000+', 1000, Infinity],
];
function percentile(sorted, q) {
  return sorted[Math.ceil(q * sorted.length) - 1].toFixed(2);
}
console.log(
  'link,distance_m,condition,n,without_pct,with_pct,lost_n,gained_n,median_extra_db,p90_extra_db,median_vehicle_db',
);
for (const [kind, rows] of Object.entries(results)) {
  for (const [distanceBand, min, max] of bands) {
    const band = rows.filter((p) => p.d >= min && p.d < max);
    // The three specific subsets partition each band. Terrain is tested in
    // the no-car arm so ridgelines cannot be mistaken for vehicle obstructions.
    // No roof hit means direct clearance. Fresnel obstruction is still possible.
    const subsets = {
      all: band,
      no_roof_hit: band.filter((p) => !p.groundBlocked && p.roofs === 0),
      roof_hit: band.filter((p) => !p.groundBlocked && p.roofs > 0),
      terrain: band.filter((p) => p.groundBlocked),
    };
    for (const [condition, subset] of Object.entries(subsets)) {
      const n = subset.length;
      if (!n) continue;
      const pct = (k) => ((100 * subset.filter((p) => p[k]).length) / n).toFixed(2);
      const deltas = subset.map((p) => p.delta).sort((a, b) => a - b);
      const vehicle = subset.map((p) => p.vehicle).sort((a, b) => a - b);
      const lost = subset.filter((p) => p.before && !p.after).length;
      const gained = subset.filter((p) => !p.before && p.after).length;
      console.log(
        [
          kind,
          distanceBand,
          condition,
          n,
          pct('before'),
          pct('after'),
          lost,
          gained,
          percentile(deltas, 0.5),
          percentile(deltas, 0.9),
          percentile(vehicle, 0.5),
        ].join(','),
      );
    }
  }
}
