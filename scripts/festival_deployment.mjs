// node scripts/festival_deployment.mjs > out/festival-deployment.csv
// node scripts/festival_deployment.mjs --holdout > out/festival-holdout.csv
// The holdout uses the same frozen candidate and controls with 20 new
// layouts (47–66, paired crowd seeds 2030–2049) after the first five.
// Paired MediumFast direct thresholds only. Every variant shares the same
// cards, crowd, parking, 5 existing sites and shadow per pair. Both sixth
// sites use the identical sixth shadow slot. No contention, packet routing,
// mounting authorization, local survey or actual field data is implied.
// "gained" and "lost" count cards crossing the any-mast threshold relative
// to the 3 m baseline. "pairs" count individual card–mast links. "weaker"
// compares only retained sites, regardless of where the threshold falls.
// Fleet rows overlap with the nine disjoint area rows.
import assert from 'node:assert/strict';
import { siteData } from './radio_audit.mjs';
import { campAt, camps } from '../web/camping.mjs';
import {
  festivalDefaults as defaults,
  festivalScenarios,
  generate,
  stages,
  clamp,
  distance,
  parked,
  LOW,
  W,
  M,
} from '../web/scene.mjs';
import { densityOf, matrix, modem, txPower, shadowSlots } from '../web/rf.mjs';
import { vehicles } from '../web/vehicles.mjs';

const site = siteData();
const target = stages.find((p) => p.name === 'Sherwood Court');
// Before any path evaluation, project the audience centre into each camp
// rectangle inset by 6 m, then take the nearest point. This small setback
// keeps the hypothetical mount inside the map boundary. No RF optimization.
const inset = 6 / M;
const fixed = camps
  .map(([name, l, t, r, b]) => ({
    name,
    x: clamp(target.x, l + inset, r - inset),
    y: clamp(target.y, t + inset, b - inset),
  }))
  .sort((a, b) => distance(a, target) - distance(b, target))[0];
assert.deepEqual(fixed, { name: 'Sherwood Tent Only', x: 1376, y: 394 });
assert.equal(site.canopy[(fixed.y - LOW) * 2 * W + fixed.x - LOW], 0);
const round = (v) => +v.toFixed(3);
let header;
const holdout = process.argv.includes('--holdout');
for (let seed = holdout ? 47 : 42; seed <= (holdout ? 66 : 46); seed++) {
  const crowdSeed = defaults.crowdSeed + seed - 42;
  site.cars = vehicles(defaults.occupancy, crowdSeed, false).heights;
  for (const scene of ['day', 'night']) {
    const c = {
      ...defaults,
      ...festivalScenarios[scene],
      scene,
      seed,
      crowdSeed,
      users: 500,
      beacons: 5,
      preset: 'MediumFast',
    };
    const { threshold } = modem(c);
    // The stock placement RNG is independent of owner selection. Draw one
    // more campground point exactly as the UI does when moving to six masts.
    const { nodes, people } = generate({ ...c, beacons: 6 }, site);
    const terrain = { ...site, density: densityOf(people) };
    const cards = nodes.slice(0, c.users),
      stock = nodes.slice(c.users, c.users + 5);
    const random = nodes.at(-1),
      sherwood = { ...random, ...fixed };
    for (const extra of [random, sherwood]) {
      assert(!parked(site, extra));
      assert.equal(campAt(extra.x, extra.y), extra.name);
      assert.deepEqual(shadowSlots([...stock, extra]), [500, 501, 502, 503, 504, 505]);
    }
    const link = (a, b) => {
      const loss = matrix(terrain, c, [a, b])[1];
      const up = txPower(c, a) - loss - threshold,
        down = txPower(c, b) - loss - threshold;
      assert(Number.isFinite(up) && down >= up);
      return { up, down };
    };
    const atHeight = (h) => stock.map((p) => ({ ...p, radioHeight: h }));
    const trace = (h) => {
      const poles = atHeight(h);
      return cards.map((card) => poles.map((m) => link(card, m)));
    };
    const baseline = trace(3);
    const indices = cards.map((_, i) => i);
    const areas = ['All cards', ...stages.map((p) => p.name), 'Camps', 'Paths & gates'];
    for (const [plan, height, extra] of [
      ['stock', 3, null],
      ['canopy', 2.4, null],
      ['tall', 5, null],
      ['sherwood', 3, sherwood],
      ['random', 3, random],
    ]) {
      const links = extra
        ? baseline.map((row, i) => row.concat(link(cards[i], extra)))
        : height === 3
          ? baseline
          : trace(height);
      const peers = extra ? stock.filter((m) => link(extra, m).up >= 0).length : '';
      for (const [group, area] of areas.entries()) {
        const ids = group === 0 ? indices : indices.filter((i) => cards[i].group === group - 1);
        const margin = [];
        let up = 0,
          down = 0,
          multiple = 0,
          gainU = 0,
          lossU = 0,
          gainD = 0,
          lossD = 0;
        let gainedPairs = 0,
          lostPairs = 0,
          weaker = 0,
          weakest = 0;
        for (const i of ids) {
          const before = baseline[i],
            after = links[i];
          const oldU = before.some((p) => p.up >= 0),
            oldD = before.some((p) => p.down >= 0);
          const count = after.filter((p) => p.up >= 0).length;
          const newU = count > 0,
            newD = after.some((p) => p.down >= 0);
          up += Number(newU);
          down += Number(newD);
          multiple += Number(count >= 2);
          gainU += Number(newU && !oldU);
          lossU += Number(!newU && oldU);
          gainD += Number(newD && !oldD);
          lossD += Number(!newD && oldD);
          margin.push(Math.max(...after.map((p) => p.up)));
          for (const [j, a] of after.entries()) {
            const old = before[j]?.up ?? -Infinity;
            gainedPairs += Number(old < 0 && a.up >= 0);
            lostPairs += Number(old >= 0 && a.up < 0);
            weaker += Number(a.up < old);
            weakest = Math.min(weakest, a.up - old);
          }
        }
        margin.sort((a, b) => a - b);
        const n = ids.length;
        assert(multiple <= up && up <= down && down <= n);
        if (extra) assert.equal(lossU + lossD + lostPairs + weaker, 0);
        const row = {
          seed,
          crowd_seed: crowdSeed,
          scene,
          preset: c.preset,
          plan,
          area,
          cards: n,
          masts: 5 + Number(!!extra),
          mast_height_m: height,
          can_uplink: up,
          can_hear: down,
          hear_only: down - up,
          multiple_uplinks: multiple,
          gained_uplink: gainU,
          lost_uplink: lossU,
          gained_downlink: gainD,
          lost_downlink: lossD,
          uplink_pct: round((100 * up) / n),
          downlink_pct: round((100 * down) / n),
          best_uplink_median_db: round((margin[(n - 1) >> 1] + margin[n >> 1]) / 2),
          gained_uplink_pairs: gainedPairs,
          lost_uplink_pairs: lostPairs,
          weaker_retained_pairs: weaker,
          max_retained_drop_db: round(-weakest),
          sixth_site: extra?.name ?? '',
          sixth_x: extra ? round(extra.x) : '',
          sixth_y: extra ? round(extra.y) : '',
          sixth_to_sherwood_m: extra ? round(distance(extra, target)) : '',
          sixth_to_stock_masts: peers,
        };
        if (!header) {
          header = Object.keys(row);
          console.log(header.join(','));
        }
        const fields = header.map((k) => row[k]);
        assert(fields.every((v) => !/[\r\n,]/.test(v)));
        console.log(fields.join(','));
      }
    }
  }
}
