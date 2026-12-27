// Check across the hourly automatic-hop adaptation in the Live engine.
// node scripts/config_long.mjs 42 43 44 > out/config-long.csv
import assert from 'node:assert/strict';
import { siteData } from './radio_audit.mjs';
import { interactiveDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { densityOf } from '../web/rf.mjs';
import { snapshot, siteTag } from '../web/paths.mjs';
import { checkIns } from '../web/traffic-mix.mjs';
import { openNetwork } from '../web/network.mjs';

const site = siteData();
site.tag = siteTag(site);
const seeds = process.argv.slice(2).map(Number);
const squad = { forestPositions: false, positionSeconds: 3600, positionProfile: 'flagsOff' };
const cases = {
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
  for (const [name, patch] of Object.entries(cases)) {
    const session = openNetwork({ ...c, ...patch }, [scan]);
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
      if (!columns) console.log((columns = Object.keys(row)).join(','));
      assert.ok(columns.every(k => k === 'name' || Number.isFinite(row[k])));
      console.log(columns.map(k => k === 'name' ? name : +row[k].toFixed(4)).join(','));
    }
  }
}
