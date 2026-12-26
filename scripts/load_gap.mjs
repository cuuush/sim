// Sensitivities, not fits. One fixed afternoon layout per population/seed.
// node scripts/load_gap.mjs 42 43 44 > out/load-gap.csv
import { grid, siteData } from './radio_audit.mjs';
import { festivalDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { snapshot, siteTag, unpackPaths } from '../web/paths.mjs';
import { auditLoad } from '../web/network.mjs';
import { densityOf } from '../web/rf.mjs';

const site = siteData();
site.tag = siteTag(site);
const seeds = process.argv.slice(2).map(Number);
console.log(
  'seed,users,case,requests,starts,relays,opaque,canceled,medianBusy,ranch,ga,medianMinute,goodMin,badMin,repeatMin,txMin,relayMin,cancelMin,medianMeter,medianDuty,privateFixRelays,publicFixRelays,textRelays,dmRelays',
);
for (const seed of seeds.length ? seeds : [42]) {
  for (const users of [150, 300, 500]) {
    const c = {
      ...festivalDefaults,
      ...festivalScenarios.day,
      scene: 'day',
      seed,
      users,
      mixedTraffic: true,
      broadcastAck: true,
      collectText: true,
    };
    const { nodes, people } = generate(c, site);
    const cache = users === 500 && seed === 42 ? unpackPaths(grid('afternoon')) : null;
    const scan = snapshot({ ...site, density: densityOf(people) }, c, nodes, null, cache);
    for (const [name, audit] of Object.entries({
      baseline: {},
      duplicate: { cancelOpaque: true },
      noSquads: { squadShare: 0 },
      both: { squadShare: 0, cancelOpaque: true },
      noise7: { extraNoise: 7 },
      rearm: { rxRearm: true },
      legacy: { energyGate: true },
    })) {
      const r = auditLoad(
        { ...c, extraNoise: audit.extraNoise ?? c.extraNoise, rxRearm: !!audit.rxRearm },
        [scan],
        audit,
      );
      const { monitors, series, opaqueRelays } = r.load;
      const area = (i) => [59, 119, 179, 239].reduce((sum, j) => sum + monitors[i].busy[j] / 4, 0).toFixed(2);
      const minutes = series.map((row) => row.busy).sort((a, b) => a - b);
      const sampled = audit.radios.slice(0, users);
      const averages = ['good', 'bad', 'duplicate', 'tx', 'relays', 'cancelled'].map((key) =>
        (sampled.reduce((sum, r) => sum + r[key], 0) / users / 4).toFixed(2),
      );
      const median = (key) => {
        const values = sampled.map((r) => r[key]).sort((a, b) => a - b);
        return (((values[users / 2 - 1] + values[users / 2]) * 50) / 240).toFixed(2);
      };
      console.log(
        [
          seed,
          users,
          name,
          series.reduce((s, x) => s + x.demand, 0),
          r.attempts,
          r.relays,
          opaqueRelays,
          audit.cancelled,
          r.busy.toFixed(2),
          area(0),
          area(4),
          ((minutes[119] + minutes[120]) / 2).toFixed(2),
          ...averages,
          median('airtime'),
          median('txSeconds'),
          ...['privateFix', 'position', 'text', 'dm'].map((k) => audit.relayKinds[k] ?? 0),
        ].join(','),
      );
    }
  }
}
