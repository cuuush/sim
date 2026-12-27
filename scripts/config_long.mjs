// Check across the hourly automatic-hop adaptation in the Live engine.
// node scripts/config_long.mjs 42 43 44 > out/config-long.csv
import assert from 'node:assert/strict';
import { siteData } from './radio_audit.mjs';
import { interactiveDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { densityOf } from '../web/rf.mjs';
import { snapshot, siteTag } from '../web/paths.mjs';
import { checkIns } from '../web/traffic-mix.mjs';
import { auditContinuous, openNetwork } from '../web/network.mjs';
import { broadcastStudy } from './ef_airtime.mjs';

const site = siteData();
site.tag = siteTag(site);
const firmware = process.argv[2] === '--firmware';
const seeds = process.argv.slice(firmware ? 3 : 2).map(Number);
assert.ok(seeds.every(Number.isInteger));
const squad = { forestPositions: false, positionSeconds: 3600, positionProfile: 'flagsOff' };
const cases = firmware ? { ef: {}, twoCopies: {}, half: {}, squad, squadTwo: squad, guard: {} } : {
  ef: {}, squad,
  mute50: { ...squad, relay: 50 },
  mute80: { ...squad, relay: 20 },
};
let columns;
for (const seed of seeds.length ? seeds : [42]) {
  const c = { ...interactiveDefaults, ...festivalScenarios.day, scene: 'day', seed, ...checkIns };
  const { people, nodes } = generate(c, site);
  const scan = snapshot({ ...site, density: densityOf(people) }, c, nodes);
  const schedule = [];
  let expected;
  for (const [name, patch] of Object.entries(cases)) {
    const requests = [], rows = [], timely = new Map();
    const study = {
      experiment: ['ef', 'squad'].includes(name) || !firmware ? null :
        broadcastStudy(c, { share: name === 'half' ? 0.5 : 1, minQueue: name === 'guard' ? 4 : 1 }),
      onRequest(m, ids) {
        if (m.born < 7200) requests.push([m.born, m.from, m.to, m.kind, m.bytes, ids]);
      },
      onDelivery(m, delay) {
        if (delay <= 30 && m.born < 7200) timely.set(m, (timely.get(m) ?? 0) + 1);
      },
    };
    const session = firmware ? auditContinuous({ ...c, ...patch }, [scan], study) : openNetwork({ ...c, ...patch }, [scan]);
    const ga = session.points.findIndex(p => p.name === 'GA camping');
    assert.ok(ga > 0);
    let prev = session.initial.health.network;
    for (let hour = 1; hour <= 2; hour++) {
      const row = {
        seed, name, hour, requests: 0, ranchBusy: 0, gaBusy: 0, ranchMeter: 0, gaMeter: 0,
        meanPending: 0, maxPending: 0, endPending: 0, oldest: 0, meanFull: 0,
        originDrops: 0, relayDrops: 0, tx: 0, relays: 0, positions: 0, textDrops: 0,
      };
      for (let minute = 0; minute < 60; minute++) {
        const samples = session.advance(60);
        for (const frame of samples) {
          row.ranchBusy += frame.busy[0] / 3600;
          row.gaBusy += frame.busy[ga] / 3600;
          row.ranchMeter += frame.meter[0] / 3600;
          row.gaMeter += frame.meter[ga] / 3600;
          row.tx += frame.row.tx;
          row.relays += frame.row.relays;
          row.positions += frame.row.posTx;
          const q = frame.health.network;
          const offered = q.textsOffered - prev.textsOffered;
          if (name === 'ef') schedule.push(offered);
          else assert.equal(offered, schedule[frame.t - 1]);
          row.requests += offered;
          row.meanPending += q.pending / 3600;
          row.meanFull += q.full / 3600;
          row.maxPending = Math.max(row.maxPending, q.pending);
          row.endPending = q.pending;
          row.oldest = Math.max(row.oldest, q.oldest);
          row.originDrops += q.originDrops - prev.originDrops;
          row.relayDrops += q.relayDrops - prev.relayDrops;
          row.textDrops += q.textsDropped - prev.textsDropped;
          prev = q;
        }
      }
      rows.push(row);
    }
    if (firmware) {
      // Keep ordinary load running while the last 30 s cohort matures.
      session.advance(30);
      expected ??= requests;
      assert.deepEqual(requests, expected);
      for (const row of rows) Object.assign(row, { targets: 0, by30: 0, all30: 0, dm: 0, dm30: 0 });
      for (const [born, , , kind, , ids] of requests) {
        const row = rows[Math.floor(born / 3600)];
        if (kind === 'dm') row.dm++;
        else if (ids) row.targets += ids.length - 1;
      }
      for (const [m, hits] of timely) {
        const row = rows[Math.floor(m.born / 3600)];
        if (m.kind === 'dm') row.dm30 += hits;
        else if (m.private) {
          row.by30 += hits;
          if (hits === m.targets) row.all30++;
        }
      }
      assert.equal(rows[0].requests + rows[1].requests, requests.length);
    }
    for (const row of rows) {
      if (!columns) console.log((columns = Object.keys(row)).join(','));
      assert.ok(columns.every(k => k === 'name' || Number.isFinite(row[k])));
      console.log(columns.map(k => k === 'name' ? name : +row[k].toFixed(4)).join(','));
    }
  }
}
