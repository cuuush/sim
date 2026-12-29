// From the simulator root, node scripts/channel_pressure.mjs day
// or node scripts/channel_pressure.mjs night baseline fast
// Run only with the local simulator tree. No writes, traffic edits or test packet.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const root = pathToFileURL(process.cwd() + '/');
const load = file => import(new URL(file, root));
const { webDefaults, festivalScenarios, generate } = await load('web/scene.mjs');
const { siteData, grid } = await load('scripts/radio_audit.mjs');
const { snapshot, unpackPaths, siteTag, geometryTag } = await load('web/paths.mjs');
const { densityOf, modem } = await load('web/rf.mjs');
const { openNetwork } = await load('web/network.mjs');
const { firmwareConfig, intervalScale } = await load('web/firmware.mjs');
const { meterEntries } = await load('web/local-observer.mjs');

// Isolate one assumption, the number of known online radios used for interval
// scaling. Keep experimental hooks out of the shipped worker. Refuse a changed
// source expression so a silent no-op cannot masquerade as a measurement.
async function onlineCountExperiment() {
  const network = new URL('web/network.mjs', root);
  const key = 'const scale = intervalScale(c, radio, neighbours[i]);';
  const source = readFileSync(network, 'utf8');
  assert.equal(source.split(key).length, 2, 'Check interval scaling before rerunning');
  const modified = source
    .replaceAll("from './", "from '" + new URL('.', network).href)
    .replace(key, 'c.onDirect(neighbours); const scale = intervalScale(c, radio, c.history);');
  const module = await import('data:text/javascript;base64,' + Buffer.from(modified).toString('base64'));
  return module.openNetwork;
}

const scene = process.argv[2] ?? 'day';
assert.ok(['day', 'night'].includes(scene));
const c = { ...webDefaults, ...festivalScenarios[scene], scene, campListeners: true, move: false, seed: 42 };
const site = siteData();
site.tag = siteTag(site);
const { nodes, people } = generate(c, site);
const terrain = { ...site, density: densityOf(people) };
const cached = unpackPaths(grid(scene === 'day' ? '2026/afternoon' : '2026/paths'));
assert.equal(geometryTag(terrain, c, nodes), cached.tag, 'Refresh the stationary map cache');
const scan = snapshot(terrain, c, nodes, null, cached);
assert.equal(scan.loss.length, nodes.length ** 2);

const variants = {
  baseline: {},
  short: { shortTexts: true },
  fast: { preset: 'MediumFast' },
  stock: firmwareConfig(c, 'stock'),
  coarse: { privatePositionShare: 0 },
  gpsOff: { gpsSeconds: 0 },
  history40: { history: 40 },
  history120: { history: 120 },
};
const selected = process.argv.slice(3);
for (const name of selected.length ? selected : Object.keys(variants)) {
  assert.ok(Object.hasOwn(variants, name), 'Unknown variant ' + name);
  let direct;
  const s = { ...c, ...variants[name], onDirect: counts => { direct = counts; } };
  const open = s.history ? await onlineCountExperiment() : openNetwork;
  const network = open(s, [scan]);
  const values = Array.from({ length: 4 }, () => network.advance(60)).flat();
  assert.equal(values.length, 240);
  const sum = f => values.reduce((a, v) => a + f(v), 0);
  const mean = f => +(sum(f) / values.length).toFixed(2);
  const totals = key => Object.fromEntries(
    Object.keys(values[0].row[key]).map(k => [k, sum(v => v.row[key][k])]),
  );

  for (const v of values) {
    assert.equal(v.row.tx, Object.values(v.row.byType).reduce((a, b) => a + b, 0));
    assert.equal(v.mix.length, 14);
    for (let i = 0; i < v.mix.length; i++) {
      const credits = v.mix[i].credits.reduce((a, b) => a + b, 0);
      assert.equal(credits, Math.round(v.meter[i] * 600));
    }
  }
  // Credits in milliseconds divided by 600 give percentage points in a
  // nominal 60 second meter. Opaque is a subset of the same categories.
  const bySec = Object.fromEntries(meterEntries(values[0].mix[1]).map(({ kind }, i) =>
    [kind, mean(v => v.mix[1].credits[i] / 600)]));
  const opaqueMeter = mean(v => v.mix[1].opaqueMs.reduce((a, b) => a + b, 0) / 600);
  const last = values.at(-1).health.network;
  assert.equal(last.drops, last.originDrops + last.relayDrops);
  const { textsOffered, textsStarted, textsPending, textsDropped, textsWaitMax, pending } = last;
  const served = { textsOffered, textsStarted, textsPending, textsDropped, textsWaitMax, pending };
  const sorted = direct ? Array.from(direct.slice(0, c.users)).sort((a, b) => a - b) : [];
  const historyInfo = s.history ? {
    medianDirect: sorted[Math.floor(c.users / 2)],
    below40: sorted.filter(x => x <= 40).length,
    below120: sorted.filter(x => x < 120).length,
    interval: Math.round(intervalScale(s, modem(s), s.history) * s.positionSeconds),
  } : {};
  console.log(JSON.stringify({
    scene, name, byType: totals('byType'), byRequest: totals('requests'), bySec, opaqueMeter,
    originDrops: last.originDrops, ...historyInfo, listeners: values[0].mix.length,
    requests: sum(v => v.row.demand), pos: sum(v => v.row.posTx),
    tx: sum(v => v.row.tx), relay: sum(v => v.row.relays), opaque: sum(v => v.row.opaque),
    ranchMeter: mean(v => v.meter[0]), courtMeter: mean(v => v.meter[1]), gaMeter: mean(v => v.meter[4]),
    ranchDetectable: mean(v => v.busy[0]), courtDetectable: mean(v => v.busy[1]),
    cardMeter: mean(v => v.row.observer.meter), served, drop: last.drops,
  }));
}
