// Run from the repo root with node scripts/festival_uplinks.mjs > out/festival-uplinks.csv.
// Static afternoon and night layouts from festival_study.mjs. Only trace card-to-mast
// pairs. One reciprocal physical loss, different power in each direction.
// No relay, channel contention, or fading beyond this layout's seeded shadow.
// Rows overlap. Use scope=fleet for totals, cohort for the three population
// classes, and place for named areas. An absent area has no samples.
// Five seeds vary crowd, parking, masts, wearers and shadow together.
import assert from 'node:assert/strict';
import { siteData } from './radio_audit.mjs';
import { festivalDefaults as defaults, festivalScenarios, generate } from '../web/scene.mjs';
import { densityOf, matrix, modem, txPower } from '../web/rf.mjs';
import { vehicles } from '../web/vehicles.mjs';

const site = siteData();
const round = (value) => +value.toFixed(3);
let header;
for (const seed of [42, 43, 44, 45, 46]) {
  const crowdSeed = defaults.crowdSeed + seed - 42;
  site.cars = vehicles(defaults.occupancy, crowdSeed, false).heights;
  for (const scene of ['day', 'night']) {
    const config = { ...defaults, ...festivalScenarios[scene], scene, seed, crowdSeed, users: 500 };
    const { nodes, people } = generate(config, site);
    const terrain = { ...site, density: densityOf(people) };
    const beacons = nodes.slice(config.users);
    assert.equal(beacons.length, 5);
    const cards = nodes.slice(0, config.users).map((card) => {
      const levels = beacons.map((mast) => {
        // Physical radio IDs select the original pair draw even in a 2x2 matrix.
        assert(Number.isInteger(card.radioId) && Number.isInteger(mast.radioId));
        const loss = matrix(terrain, config, [card, mast])[1];
        const up = txPower(config, card) - loss,
          down = txPower(config, mast) - loss;
        assert(Number.isFinite(up) && down >= up);
        return { up, down };
      });
      return { card, levels };
    });
    const groups = new Map();
    function add(scope, name, entry) {
      const key = scope + '/' + name;
      if (!groups.has(key)) groups.set(key, { scope, name, entries: [] });
      groups.get(key).entries.push(entry);
    }
    for (const entry of cards) {
      const p = entry.card;
      add('fleet', 'All cards', entry);
      add('cohort', p.group < 7 ? 'Stages' : p.group === 7 ? 'Camps' : 'Paths & gates', entry);
      add('place', p.name, entry);
    }
    for (const preset of ['MediumFast', 'MediumTurbo', 'LongFast']) {
      const { threshold } = modem({ ...config, preset });
      for (const { scope, name, entries } of groups.values()) {
        let upstream = 0,
          downstream = 0,
          multiple = 0;
        const margins = [];
        for (const { levels } of entries) {
          const usable = levels.filter((p) => p.up >= threshold).length;
          upstream += Number(usable > 0);
          downstream += Number(levels.some((p) => p.down >= threshold));
          multiple += Number(usable >= 2);
          margins.push(Math.max(...levels.map((p) => p.up)) - threshold);
        }
        margins.sort((a, b) => a - b);
        const n = entries.length;
        assert(multiple <= upstream && upstream <= downstream && downstream <= n);
        const row = {
          seed,
          crowd_seed: crowdSeed,
          scene,
          preset,
          scope,
          area: name,
          cards: n,
          can_uplink: upstream,
          can_hear: downstream,
          no_uplink: n - upstream,
          hear_only: downstream - upstream,
          neither: n - downstream,
          one_uplink: upstream - multiple,
          multiple_uplinks: multiple,
          uplink_pct: round((100 * upstream) / n),
          downlink_pct: round((100 * downstream) / n),
          best_uplink_median_db: round((margins[(n - 1) >> 1] + margins[n >> 1]) / 2),
          mast_height_m: config.mast,
          card_tx_dbm: config.power,
          mast_tx_dbm: config.beaconPower,
          sites_in_mast_order: beacons.map((p) => p.name).join('|'),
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
