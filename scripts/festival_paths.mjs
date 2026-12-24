// Run from repository root with node scripts/festival_paths.mjs > out/festival-paths.csv.
// Seeded model comparison, not field measurements. No packet forwarding or
// interference. Card sources are actual wearers, grouped by their starting
// location. "Elsewhere" excludes other cards at the same named place.
// Monitor the node #1 display separately across the cached movement snapshots.
// Each row has its own denominator. Groups overlap, so do not sum across rows.
// "All cards" excludes self. Named camps exclude beacons. "Stages" follows
// that cohort as it leaves. Paths & gates is one distributed walking cohort.
// MF mast counts describe the distinct card sources in the row. The down
// count is the number of those same people who could hear at least one mast.
// All RF fields with suffix _db are in dB. Display-only columns count links
// above threshold and classification changes after each successive step
// (interpolated field → exact anonymous receiver → actual wearer → shadow).
// Step counts overlap, as two changes can cancel on the same link.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { festivalDefaults, festivalScenarios, generate, movement, LOW, HIGH } from '../web/scene.mjs';
import { densityOf, modem, pathLoss, readSite, shadowNormal, shadowSlots, txPower } from '../web/rf.mjs';
import { siteTag, unpackPaths, snapshot } from '../web/paths.mjs';
import { vehicles } from '../web/vehicles.mjs';

const grid = (name) => {
  const raw = gunzipSync(readFileSync(new URL('../web/data/' + name + '.bin.gz', import.meta.url)));
  return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
};
const site = readSite(grid('site'), grid('canopy'));
site.cars = vehicles(festivalDefaults.occupancy, festivalDefaults.crowdSeed, false).heights;
site.tag = siteTag(site);
const threshold = (preset) => modem({ ...festivalDefaults, preset }).threshold;
const fast = threshold('MediumFast'),
  turbo = threshold('MediumTurbo'),
  long = threshold('LongFast');
const rows = new Map();
const coverage = new Map();
function bin(scene, minute, kind, origin, target) {
  const key = [scene, minute, kind, origin, target].join(',');
  if (!rows.has(key))
    rows.set(key, {
      scene,
      minute,
      kind,
      origin,
      target,
      senders: new Set(),
      receivers: new Set(),
      margins: [],
      blocked: 0,
      trees: 0,
      roofs: 0,
      unsupported: 0,
      distance: 0,
      forest: 0,
      crowd: 0,
      body: 0,
      vehicle: 0,
      terrain: 0,
      bounce: 0,
      profile: 0,
      fast: 0,
      turbo: 0,
      long: 0,
      shadowChanges: 0,
      map: 0,
      virtual: 0,
      samplingChanges: 0,
      wearerChanges: 0,
      optimistic: 0,
      pessimistic: 0,
    });
  return rows.get(key);
}
function add(row, i, j, d, level, median, display) {
  row.senders.add(i);
  row.receivers.add(j);
  row.margins.push(level - fast);
  row.blocked += Number(d.blocked);
  row.trees += Number(d.forest > 0);
  row.roofs += Number(d.vehicle > 0);
  row.unsupported += Number(!d.canReflect && d.bounce >= 10);
  row.distance += d.d;
  for (const k of ['forest', 'crowd', 'body', 'vehicle', 'terrain', 'bounce']) row[k] += d[k];
  row.fast += Number(level >= fast);
  row.turbo += Number(level >= turbo);
  row.long += Number(level >= long);
  row.profile += Number(median >= fast);
  row.shadowChanges += Number(median >= fast !== level >= fast);
  if (display) {
    const { map, virtual } = display;
    row.map += Number(map >= fast);
    row.virtual += Number(virtual >= fast);
    row.samplingChanges += Number(map >= fast !== virtual >= fast);
    row.wearerChanges += Number(virtual >= fast !== median >= fast);
    row.optimistic += Number(map >= fast && level < fast);
    row.pessimistic += Number(map < fast && level >= fast);
  }
}
// Reproduce a bilinear dBm estimate from sample centres, not browser colour
// blending or the straight-line segments used for the drawn boundary.
function interpolate(heat, p) {
  const side = Math.sqrt(heat.length),
    step = (HIGH - LOW) / side;
  const x = (p.x - LOW) / step - 0.5,
    y = (p.y - LOW) / step - 0.5;
  const i = Math.floor(x),
    j = Math.floor(y);
  assert(i >= 0 && i + 1 < side && j >= 0 && j + 1 < side);
  const k = i + side * j;
  const sample = (q) => heat[q] * (1 - y + j) + heat[q + side] * (y - j);
  const result = sample(k) * (1 - x + i) + sample(k + 1) * (x - i);
  assert(Number.isFinite(result));
  return result;
}
for (const scene of ['night', 'day']) {
  const c = { ...festivalDefaults, ...festivalScenarios[scene], scene };
  const base = generate(c, site);
  assert.equal(c.users, 500);
  assert.equal(c.beacons, 5);
  for (let minute = 0; minute <= (scene === 'night' ? 4 : 0); minute++) {
    const { nodes, people } = movement(base, c, minute * 60);
    const terrain = { ...site, density: densityOf(people) };
    const key = minute ? 'walk-' + minute : scene === 'night' ? 'paths' : 'afternoon';
    const cache = unpackPaths(grid(key));
    const scan = snapshot(terrain, c, nodes, null, cache);
    assert.equal(scan.tag, cache.tag, 'rebuild ' + key + ' using scripts/build_paths.mjs');
    assert.equal(cache.heatSource, 0);
    assert.equal(cache.power, c.power);
    const n = nodes.length,
      slots = shadowSlots(nodes);
    const tx = (i, j) => txPower(c, nodes[i]) - scan.loss[i * n + j];
    if (!minute) {
      const masts = nodes.slice(c.users).map((_, i) => c.users + i);
      coverage.set(
        scene,
        nodes.slice(0, c.users).map((_, i) => ({
          up: masts.some((m) => tx(i, m) >= fast),
          down: masts.some((m) => tx(m, i) >= fast),
        })),
      );
    }
    const place = (p) => (p.group < 7 ? 'Stages' : p.group === 7 ? 'Camps' : 'Paths & gates');
    // Check all unordered pairs at rest and all #1 links at each waypoint.
    for (let i = 1; i < (minute ? c.users : n); i++) {
      const p = nodes[i];
      const kind = p.beacon ? 'mast' : 'card';
      for (let j = 0; j < (minute ? 1 : Math.min(i, c.users)); j++) {
        const q = nodes[j];
        const d = pathLoss(terrain, c, p, q, []);
        const shadow = shadowNormal(c.seed, slots[i], slots[j]) * c.shadow;
        assert.equal(Math.fround(d.loss + shadow), scan.loss[i * n + j]);
        assert.equal(scan.loss[i * n + j], scan.loss[j * n + i]);
        if (!minute) {
          const forward = (a, b, from, to) => {
            const origin = from.beacon ? from.name + ' #' + (a - c.users + 1) : from.name;
            const level = tx(a, b),
              median = txPower(c, from) - d.loss;
            const group = (source, target) =>
              add(bin(scene, 0, kind, source, target), a, b, d, level, median);
            group(origin, 'All cards');
            group(origin, place(to));
            if (!from.beacon) {
              group('All cards', 'All cards');
              group(origin, origin === to.name ? 'Same place' : 'Elsewhere');
            }
          };
          forward(i, j, p, q);
          if (!p.beacon) forward(j, i, q, p);
        }
        if (j === 0 && !p.beacon) {
          const direct = pathLoss(terrain, c, q, p, []);
          const median = txPower(c, q) - direct.loss;
          assert(Math.abs(direct.loss - d.loss) < 1e-4, 'reciprocal profile discrepancy');
          const virtual = txPower(c, q) - pathLoss(terrain, c, q, { x: p.x, y: p.y });
          const map = interpolate(cache.heat, p);
          for (const target of ['All cards', place(p)])
            add(bin(scene, minute, 'display', 'Card #1', target), 0, i, direct, tx(0, i), median, {
              map,
              virtual,
            });
        }
      }
    }
  }
  assert.equal(bin(scene, 0, 'card', 'All cards', 'All cards').margins.length, c.users * (c.users - 1));
}
const round = (x) => +x.toFixed(3);
let header;
for (const r of rows.values()) {
  const n = r.margins.length,
    display = r.kind === 'display';
  if (display) assert.equal(r.map - r.fast, r.optimistic - r.pessimistic);
  assert(r.turbo <= r.fast && r.fast <= r.long && r.long <= n);
  const margins = r.margins.sort((a, b) => a - b);
  const mean = (k) => round(r[k] / n);
  const connected = (direction) =>
    r.kind === 'card' ? [...r.senders].filter((i) => coverage.get(r.scene)[i][direction]).length : '';

  const row = {
    scene: r.scene,
    minute: r.minute,
    source_type: r.kind,
    source: r.origin,
    target: r.target,
    senders: r.senders.size,
    receivers: r.receivers.size,
    links: n,
    medium_fast: r.fast,
    medium_turbo: r.turbo,
    long_fast: r.long,
    mf_pct: round((100 * r.fast) / n),
    mf_median_margin_db: round((margins[(n - 1) >> 1] + margins[n >> 1]) / 2),
    mean_distance_m: mean('distance'),
    blocked: r.blocked,
    vegetation_paths: r.trees,
    vehicle_paths: r.roofs,
    no_reflection_shown_gt_eq_10db: r.unsupported,
    forest_mean_db: mean('forest'),
    crowd_mean_db: mean('crowd'),
    body_mean_db: mean('body'),
    vehicle_mean_db: mean('vehicle'),
    terrain_mean_db: mean('terrain'),
    smooth_ground_mean_db: mean('bounce'),
    mf_before_shadow: r.profile,
    shadow_threshold_changes: r.shadowChanges,
    mf_senders_to_any_mast: connected('up'),
    mf_senders_from_any_mast: connected('down'),
    mf_below_threshold_within_half_db: margins.filter((d) => d >= -0.5 && d < 0).length,
    mf_map_interpolated: display ? r.map : '',
    mf_virtual_exact: display ? r.virtual : '',
    mf_sampling_changes: display ? r.samplingChanges : '',
    mf_wearer_changes: display ? r.wearerChanges : '',
    mf_map_optimistic: display ? r.optimistic : '',
    mf_map_pessimistic: display ? r.pessimistic : '',
  };
  if (!header) {
    header = Object.keys(row);
    console.log(header.join(','));
  }
  console.log(header.map((k) => row[k]).join(','));
}
