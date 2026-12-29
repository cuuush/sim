// Follow one continuous live session for twenty minutes per scene and arm.
// Runs on simulator inputs only. Example: node scripts/relay_history.mjs 42
import assert from 'node:assert/strict';
import { siteData } from './radio_audit.mjs';
import { webDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { densityOf, matrix } from '../web/rf.mjs';
import { auditContinuous } from '../web/network.mjs';
import { broadcastStudy } from '../web/ef-experiment.mjs';

const site = siteData();
const controls = process.argv[2] === '--controls';
const seeds = process.argv.slice(controls ? 3 : 2).map(Number);
let first = true;
function follow(input, scan, mode) {
  const c = { ...input };
  const seen = new WeakMap();
  let log;
  const study = {
    onService(id, entry, queue, t) {
      if (!entry.opaque) return;
      const { p, branch, queuedAt } = entry;
      if (!seen.has(p)) seen.set(p, new Set());
      const set = seen.get(p);
      const again = set.has(id);
      set.add(id);
      if (t < 0) return;
      log.opaque++;
      if (p.kind !== 'text') return;
      assert.ok(p.group);
      log.group++;
      log[branch.opaqueCause]++;
      log.repeatTx += Number(again);
      log.kept += Number(entry.duplicateTx != null);
      log.waited60 += Number(t - queuedAt > 60);
    },
  };
  if (mode === 'experimental') Object.assign(study, { experiment:broadcastStudy(c), gateFreshFix:true });
  if (mode === 'longMemory') study.historySize = 4096; // diagnostic only
  if (mode === 'noPrivateGPS') c.privatePositionShare = 0;
  const engine = auditContinuous(c, [scan], study);
  assert.equal(engine.points[1].name, 'Sherwood Court');
  for (let minute = 1; minute <= 20; minute++) {
    log = { scene:c.scene, seed:c.seed, mode, minute, tx:0, relays:0, opaque:0, group:0,
      first:0, retry:0, expired:0, repeatTx:0, kept:0, waited60:0, requests:0, meter:0 };
    const edit = mode === 'stop' && minute === 3 ? { messagesPerHour:0 } : undefined;
    const samples = engine.advance(60, false, edit);
    let opaque = 0;
    for (const { row, meter } of samples) {
      log.tx += row.tx;
      log.relays += row.relays;
      log.requests += row.requests.text + row.requests.group + row.requests.dm;
      log.meter += meter[1] / samples.length;
      opaque += row.opaque;
    }
    assert.equal(log.opaque, opaque);
    assert.equal(log.group, log.first + log.expired + log.retry);
    if (mode === 'stop' && minute >= 3) assert.equal(log.requests, 0);
    const { pending, oldest, drops } = samples.at(-1).health.network;
    Object.assign(log, { pending, oldest:+oldest.toFixed(2), drops, meter:+log.meter.toFixed(4) });
    if (first) console.log(Object.keys(log).join(","));
    first = false;
    console.log(Object.values(log).join(','));
  }
}

for (const seed of seeds.length ? seeds : [42]) for (const scene of ['day', 'night']) {
  assert(Number.isSafeInteger(seed));
  const c = { ...webDefaults, ...festivalScenarios[scene], scene, seed, move:false, probeGroup:[], campListeners:true };
  assert.equal(c.users, 500);
  const { people, nodes } = generate(c, site);
  const terrain = { ...site, density:densityOf(people) };
  const scan = { terrain, nodes, loss:matrix(terrain,c,nodes) };
  for (const mode of controls ? ['longMemory','noPrivateGPS'] : ['normal','stop','experimental']) follow(c, scan, mode);
}
