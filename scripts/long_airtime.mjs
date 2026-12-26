// Continuous sessions, one CSV row per simulated minute. No injected sends.
// node scripts/long_airtime.mjs 42 43 44 45 46 > out/long-airtime.csv
import assert from 'node:assert/strict';
import { siteData } from './radio_audit.mjs';
import { interactiveDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { grow } from '../web/growth.mjs';
import { siteTag, snapshot } from '../web/paths.mjs';
import { densityOf } from '../web/rf.mjs';
import { openNetwork } from '../web/network.mjs';

const site = siteData();
site.tag = siteTag(site);
const seeds = process.argv.slice(2).map(Number);
let header = true;
for (const seed of seeds.length ? seeds : [42]) {
  // Mirror resize on a fresh Afternoon map. Node 001 is a participant at
  // Ranch. Stage center and GA listener are separate passive receivers.
  const base = { ...interactiveDefaults, ...festivalScenarios.day, scene: 'day', seed };
  const { nodes, people } = grow(generate(base, site), base, site, 400);
  const c = { ...base, users: 400 };
  assert.equal(nodes[0].group, 0);
  const scan = snapshot({ ...site, density: densityOf(people) }, c, nodes);
  const engine = openNetwork(c, [scan]);
  const ga = engine.points.findIndex((p) => p.name === 'GA camping');
  assert.ok(ga > 0);
  let prev = engine.initial.health.network;
  for (let minute = 1; minute <= 120; minute++) {
    const frames = engine.advance(60);
    const sum = (f) => frames.reduce((v, s) => v + f(s), 0);
    const mean = (f) => sum(f) / 60;
    const last = frames.at(-1);
    const now = last.health.network;
    const report = {
      seed,
      minute,
      meter: mean((s) => s.row.observer.meter),
      routineHops: last.row.observer.routineHops,
      good: sum((s) => s.row.observer.good),
      bad: sum((s) => s.row.observer.bad),
      repeats: sum((s) => s.row.observer.repeats),
      opaqueRepeats: sum((s) => s.row.observer.opaqueRepeats),
      readableTexts: sum((s) => s.row.observer.texts),
      forwarded: sum((s) => s.row.observer.forwarded),
      canceled: sum((s) => s.row.observer.cancelled),
      ranchAir: mean((s) => s.busy[0]),
      ranchMeter: mean((s) => s.meter[0]),
      gaAir: mean((s) => s.busy[ga]),
      gaMeter: mean((s) => s.meter[ga]),
      fleetTexts: now.textsOffered - prev.textsOffered,
      fleetStarts: sum((s) => s.row.tx),
      fleetRelays: sum((s) => s.row.relays),
      fleetOpaque: sum((s) => s.row.opaque),
      fleetPositions: sum((s) => s.row.posTx),
      fleetPending: now.pending,
      fleetOldest: now.oldest,
      fleetDrops: now.drops - prev.drops,
      fleetSourceDrops: now.originDrops - prev.originDrops,
    };
    assert.equal(last.t, 60 * minute);
    assert.ok(Object.values(report).every(Number.isFinite));
    assert.ok(report.fleetStarts >= report.fleetRelays && report.fleetRelays >= report.fleetOpaque);
    assert.ok(report.good >= report.repeats && report.repeats >= report.opaqueRepeats);
    if (header) console.log(Object.keys(report).join(','));
    header = false;
    console.log(
      Object.values(report)
        .map((v) => +v.toFixed(4))
        .join(','),
    );
    prev = now;
  }
}
