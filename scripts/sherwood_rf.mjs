// node scripts/sherwood_rf.mjs 42 43 … > runs.jsonl
// node scripts/sherwood_rf.mjs --extra 42 43 … > extra.jsonl
// node scripts/sherwood_rf.mjs --understory 42 43 … > understory.jsonl
// --baseline reruns only the public message on the current map.
// One geometry and offered load per seed and scene, fresh protocol state for every intervention.
import assert from 'node:assert/strict';
import { siteData } from './radio_audit.mjs';
import { webDefaults, festivalScenarios, generate, distance, stages } from '../web/scene.mjs';
import { pathLoss, densityOf, matrix, txPower, reflection, crowdLoss } from '../web/rf.mjs';
import { receivers } from '../web/receivers.mjs';
import { listeners } from '../web/monitors.mjs';
import { auditLoad } from '../web/network.mjs';
import { messageRate } from '../web/traffic-mix.mjs';
import { replayFrames } from './receiver_replay.mjs';

const flags = process.argv.slice(2).filter(arg => arg.startsWith('--'));
assert(flags.length <= 1 && flags.every(arg => ['--baseline', '--extra', '--understory'].includes(arg)));
const extra = flags[0] === '--extra';
const understory = flags[0] === '--understory';
const baselineOnly = flags[0] === '--baseline';

// Assume complete redundancy only in samples containing both canopy and
// non-owner crowd exposure. Apportion the two saturating terms by exposure.
// This deliberately skeptical stress, not a calibrated correction, leaves
// standalone woodland, people, wearer loss and all other mechanisms untouched.
const overlap = p => p.sharedPeople && p.sharedCanopy
  ? Math.min(p.crowd * p.sharedPeople / p.people, p.forest * p.sharedCanopy / p.canopy) : 0;
const ground = (p, e, k = 1) => reflection(p.d, p.ha, p.hb, e, k) - p.bounce;
const tweaks = {
  dry: p => ground(p, 4),
  wet: p => ground(p, 30),
  phase: p => ground(p, 15, 0.99),
  shared: p => -overlap(p),
  combined: p => ground(p, 15, 0.99) - overlap(p),
};
const variants = {
  baseline: {}, older: { share: 0 }, newer: { share: 100 },
  filing: { x1Power: 10 }, allFiling: { share: 100, x1Power: 10 },
  sixSymbols: { acquire: 6 }, payload3: { payloadDb: 3 }, payload0: { payloadDb: 0 },
  capture3: { captureDb: 3 }, capture9: { captureDb: 9 },
  dry: {}, wet: {}, phase: {}, shared: {}, combined: { payloadDb: 3 },
  antenna: {}, antennaFiling: { x1Power: 10 }, understory: {},
};
const deltaLoss = (mode, p, c) => mode === 'understory'
  ? crowdLoss(c, Math.max(0, p.people - p.sharedPeople)) - p.crowd
  : tweaks[mode]?.(p) ?? 0;

function geometry(terrain, c, nodes, source) {
  const n = nodes.length;
  // Replace the shared −2 dBi assumption with rounded means inferred from
  // efficiency. Keep camp gains and the reference listener unchanged.
  const radio = receivers(c, nodes);
  const penalty = nodes.map((node,i) => node.beacon ? 0 : c.cardGain + (radio.isX1[i] ? 3 : 3.5));
  const changes = baselineOnly ? [] : extra ? ['antenna'] : understory ? ['understory'] : Object.keys(tweaks);
  const alternatives = Object.fromEntries(changes.map(key => {
    const loss = new Float32Array(n * n);
    for (let i = 0; i < n; i++) loss[i * n + i] = Infinity;
    return [key, loss];
  }));
  const paths = [];
  const baseline = matrix(terrain, c, nodes, null, (i, j, p, budget) => {
    for (const key of changes) {
      const delta = key === 'antenna' ? penalty[i] + penalty[j] : deltaLoss(key, p, c);
      alternatives[key][i*n+j] = alternatives[key][j*n+i] = budget + delta;
    }
    if ((i === source || j === source) && i < c.users) {
      paths.push({ d: p.d, ground: p.bounce, terrain: p.terrain, crowd: p.crowd,
        forest: p.forest, shared: overlap(p), phase: -tweaks.phase(p) });
    }
  });
  assert.equal(paths.length, c.users - 1);
  const scan = { terrain, nodes, loss: baseline };
  // Anchor the map receiver to the same T1000-E and shadow draw, even when
  // switching all active handhelds to X1. Preserve index 1 for uptime phase.
  const monitor = listeners(c, [scan], receivers(c, nodes).t1000);
  const points = monitor.points.slice(0, 2);
  assert.equal(points[1].name, stages[1].name);
  const links = nodes.map((node, i) => points.map((point, k) => {
    const terms = {};
    pathLoss(terrain, c, node, point, null, terms);
    return { terms, base: monitor.levels(0, i)[k] };
  }));
  return { scan, alternatives, paths, points, links, penalty };
}

const mean = values => values.reduce((a,b) => a+b, 0) / values.length;
function experiment(base, geometry, source, mode) {
  const { scan, alternatives, points, links, penalty } = geometry;
  const antenna = mode === 'antenna' || mode === 'antennaFiling';
  const { nodes } = scan;
  const option = variants[mode];
  const c = { ...base, x1Share: option.share ?? base.x1Share, captureDb: option.captureDb ?? base.captureDb };
  const radio = receivers(c, nodes);
  const powers = nodes.map((node, i) => radio.isX1[i] && option.x1Power != null ? option.x1Power : txPower(c, node));
  const levels = links.map((row, i) => row.map(({base, terms}) =>
    base + (powers[i] - txPower(c, nodes[i])) - (antenna ? penalty[i] : deltaLoss(mode, terms, c))));
  const heard = levels.map(row => row.map(dbm => dbm >= radio.t1000));
  const observer = { points, levels: (_, from) => levels[from], heard: (_, from) => heard[from] };
  const audit = { publicProbe: true, rfStudy: { observer, powers, acquire: option.acquire, payloadDb: option.payloadDb } };
  const loss = alternatives[antenna ? 'antenna' : mode] ?? scan.loss;
  const { trials: [t], load } = auditLoad(c, [{ ...scan, loss }], audit, source);
  assert(!t.truncated);
  const ids = Array.from({ length: c.users }, (_, i) => i).filter(i => i !== source);
  const local = ids.filter(i => nodes[i].group === 1);
  const decoded = i => Number.isFinite(t.forward[i]?.at);
  const misses = { weak: 0, locked: 0, collision: 0, halfDuplex: 0 };
  for (const i of ids) if (!decoded(i)) {
    const reason = t.forward[i].reason;
    misses[reason] = (misses[reason] ?? 0) + 1;
  }
  const delivered = ids.filter(decoded).length;
  assert.equal(delivered + Object.values(misses).reduce((x,y) => x+y), ids.length);
  const viable = ids.filter(i => powers[source] - loss[source*nodes.length+i] >= radio.levels[i]).length;
  const first = t.events.find(e => !e.receipt && !e.reply);
  const monitor = load.monitors[1];
  const s = c.probeAt - 1;
  const window = load.transmissions.filter(e => e.t >= c.probeAt - 60 && e.t < c.probeAt);
  const replay = {};
  if (extra && mode === 'baseline') {
    const signals = levels.map(row => row[1]);
    for (const model of ['t1000', 'x1']) {
      replay[model] = {};
      for (const name of ['baseline', 'sixSymbols', 'payload3', 'payload0', 'capture3', 'capture9']) {
        replay[model][name] = replayFrames(c, load.transmissions, signals, radio[model], variants[name]);
      }
    }
    assert.equal(replay.t1000.baseline.meter, audit.listenerAtRequest[1]);
  }
  return { seed:c.seed, scene:c.scene, mode, source, sender:radio.model(source), power:powers[source], x1:radio.count,
    meter:audit.listenerAtRequest[1], busy:monitor.busy[s], airSum:monitor.airSum[s], relayAir:monitor.relayAir[s],
    senderMeter:t.senderMeter, senderBusy:t.senderBusy,
    ...(extra && mode === 'baseline' && { replay }),
    starts:window.length, forwards:window.filter(e=>e.wave).length,
    viable, first:first?.received.filter(i=>i<c.users).length ?? 0, copies:t.events.length,
    local:local.filter(decoded).length, localTargets:local.length, delivered, ...misses };
}

const site = siteData();
const [x, y] = stages[1].front;
const seeds = process.argv.slice(2).filter(arg => !arg.startsWith('--')).map(Number);
const modes = baselineOnly ? ['baseline'] : extra ? ['baseline', 'antenna', 'antennaFiling'] : understory ? ['understory'] :
  ['baseline', 'older', 'newer', 'filing', 'allFiling', 'sixSymbols', 'payload3', 'payload0', 'capture3', 'capture9', ...Object.keys(tweaks)];
for (const seed of seeds.length ? seeds : [42]) for (const scene of ['day', 'night']) {
  assert(Number.isSafeInteger(seed));
  const c = { ...webDefaults, ...festivalScenarios[scene], scene, seed, users:500, move:false,
    probeAt:130, probeGroup:[], campListeners:true };
  assert.equal(messageRate(c), 400);
  assert.equal(c.beacons, 10);
  const { people, nodes } = generate(c, site);
  const terrain = { ...site, density: densityOf(people) };
  const front = i => distance(nodes[i], { x, y });
  const source = nodes.map((_,i)=>i).filter(i => i<c.users && nodes[i].group === 1).sort((a,b)=>front(a)-front(b))[0];
  const g = geometry(terrain, c, nodes, source);
  const paths = Object.fromEntries(Object.keys(g.paths[0]).map(k=>[k,mean(g.paths.map(p=>p[k]))]));
  paths.shared3 = g.paths.filter(p => p.shared >= 3).length;
  for (const mode of modes) {
    const result = experiment(c, g, source, mode);
    if (mode === 'baseline') result.paths = paths;
    console.log(JSON.stringify(result));
  }
}
