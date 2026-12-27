import assert from 'node:assert/strict';
import test from 'node:test';
import { siteData } from '../scripts/radio_audit.mjs';
import { broadcastStudy } from '../scripts/ef_airtime.mjs';
import { campAt } from '../web/camping.mjs';
import { auditContinuous, auditLoad, openNetwork, simulate } from '../web/network.mjs';
import { densityOf, matrix } from '../web/rf.mjs';
import { festivalScenarios, generate, interactiveDefaults, LOW, movement, parked, W } from '../web/scene.mjs';
import { structureGrid } from '../web/structure-loss.mjs';
import { checkIns } from '../web/traffic-mix.mjs';
import { vehicles } from '../web/vehicles.mjs';

// Handheld i hears only the next three handhelds in each direction.
// Camps have no RF links, even to each other, but still originate NodeInfo.
function chain(beacons, patch) {
  const c = {
    ...interactiveDefaults, seed: 0, users: 10, attendees: 500, beacons, gpsSeconds: 0,
    messagesPerHour: 0, probeAt: 130, hops: 1, ...patch,
  };
  const { nodes } = generate(c);
  const n = nodes.length;
  const loss = new Float32Array(n * n).fill(Infinity);
  for (let i = 0; i < c.users; i++)
    for (let j = 0; j < c.users; j++)
      if (i !== j && Math.abs(i - j) <= 3) loss[i * n + j] = 100;
  return { c, nodes, loss };
}

test('unheard NodeInfo cannot shuffle another radio’s backoff when adding five camps', () => {
  function run(beacons, independentBackoff) {
    const s = chain(beacons, { independentBackoff });
    const { trials: [trial], load } = simulate(s.c, [s], 0, -1, false, true);
    return {
      camp: load.transmissions.filter(e => e.kind === 'beacon' && e.t < s.c.probeAt),
      heard: trial.heard,
      tx: trial.events.map(e => [e.from, e.wave, e.slots, e.t, e.end]),
    };
  }
  const five = run(5, true);
  const ten = run(10, true);
  assert.equal(five.camp.length, 0);
  assert.equal(ten.camp.length, 1);
  assert.ok(ten.camp[0].from >= 15);
  assert.ok(five.tx.some(([, wave]) => wave > 0));
  assert.deepEqual(five.tx, ten.tx);
  assert.equal(five.heard, ten.heard);
  // Retain the old stream for reproducing archived studies.
  assert.deepEqual(run(5, undefined), run(5, false));
  assert.notDeepEqual(run(5, false).tx, run(10, false).tx);
});

test('backoff follows physical IDs across reordering and varies between isolated channels', () => {
  const { c, nodes } = chain(0, {
    independentBackoff: true, localClocks: false, broadcastAck: false, probeAt: undefined,
  });
  const loss = new Float32Array(nodes.length ** 2).fill(Infinity);
  const counts = (order, source, cfg = c) =>
    simulate(cfg, [{ nodes: order, loss }], source, -1, false, false, true)
      .trials.map(t => t.events[0].slots);
  const first = counts(nodes, 0);
  assert.ok(new Set(first).size > 1);
  assert.ok(first.every(k => Number.isInteger(k) && k >= 0 && k < 8));
  assert.deepEqual(counts([...nodes].reverse(), nodes.length - 1), first);
  assert.notDeepEqual(counts(nodes, 1), first);
  assert.notDeepEqual(counts(nodes, 0, { ...c, seed: 1 }), first);
});

test('per-radio streams preserve timed, Live and map timing under the same traffic', () => {
  const c = {
    ...interactiveDefaults, ...checkIns, independentBackoff: true,
    users: 20, beacons: 2, messagesPerHour: 300, burst: 25, probeAt: 130,
  };
  const site = siteData();
  const { nodes, people } = generate(c, site);
  const terrain = { ...site, density: densityOf(people) };
  const scans = [{ nodes, terrain, loss: matrix(terrain, c, nodes) }];
  const { load } = simulate({ ...c, omitProbes: true, collectText: true }, scans, 0, -1, false, true);
  const timed = openNetwork(c, scans);
  for (let i = 0; i < 4; i++) {
    for (const { t, row, health } of timed.advance(60)) {
      assert.equal(row.tx, load.series[t - 1].tx);
      assert.equal(row.relays, load.series[t - 1].relays);
      assert.deepEqual(health.network, load.health.network[t]);
    }
  }
  for (const [friend, probeGroup] of [[-1, []], [-1, [1, 2, 3, 4]], [1, []]]) {
    const cfg = { ...c, probeGroup };
    const trial = simulate(cfg, scans, 0, friend, friend >= 0, true).trials[0];
    const live = openNetwork(cfg, scans, 0, friend, friend >= 0);
    for (const seconds of [60, 60, 10]) live.advance(seconds);
    const samples = [...live.advance(60, true), ...live.advance(60)];
    const tx = samples.flatMap(s => s.transmissions).filter(e => e.kind === 'probe');
    assert.ok(tx.length);
    assert.deepEqual(tx.map(e => [e.from, e.t - c.probeAt]),
      trial.events.filter(e => !e.reply).map(e => [e.from, e.t]));
    assert.equal(samples.at(-1).test.received, trial.messageHits);
  }
});

test('moving EF27 Timed and continuous studies apply the same fresh GPS gate through minute ten', () => {
  const site = siteData();
  let schedule, original;
  for (const beacons of [5, 10]) {
    const c = {
      ...interactiveDefaults, ...checkIns, ...festivalScenarios.night, scene: 'night', seed: 42,
      users: 40, attendees: 5000, independentBackoff: true, loadMinutes: 10, move: true,
      beacons, messagesPerHour: 330, collectText: true,
    };
    const base = generate(c, site);
    original ??= base.nodes;
    assert.deepEqual(base.nodes.slice(0, original.length), original);
    const scans = Array.from({ length: 11 }, (_, minute) => {
      const { nodes, people } = movement(base, c, minute * 60);
      const terrain = { ...site, density: densityOf(people) };
      return { nodes, terrain, loss: matrix(terrain, c, nodes) };
    });
    scans[0].movementBase = base;
    // Exercise both the fresh-fix rule alone and the combined candidate.
    // Each run starts with an empty queue and its own witness records.
    function evaluate(gateFreshFix, witnessRule) {
      function study() {
        const log = [];
        return {
          log, gateFreshFix, experiment: witnessRule ? broadcastStudy(c) : null,
          onRequest(m, ids) { log.push(['request', m.born, m.kind, m.from, m.to, m.bytes, ids]); },
          onFix(from, to, delay, born) {
            if (born + delay < 600) log.push(['fix', born, from, to, delay]);
          },
          onDelivery(m, delay, to) {
            if (m.born + delay < 600) log.push(['delivery', m.born, to, delay]);
          },
          onAck(m, delay) {
            if (m.born + delay < 600) log.push(['ack', m.born, delay]);
          },
        };
      }
      const fixed = study(), rolling = study();
      const { load } = auditLoad(c, scans, fixed);
      const live = auditContinuous(c, scans, rolling);
      const samples = Array.from({ length: 10 }, () => live.advance(60)).flat();
      const starts = samples.flatMap(s => s.transmissions).filter(e => e.t >= 0);
      const air = e => [e.from, e.t, e.end, e.wave, e.kind, e.audience];
      assert.deepEqual(starts.map(air), load.transmissions.map(air));
      assert.deepEqual(rolling.log, fixed.log);
      for (const { t, health, busy, meter, mix } of samples) {
        assert.deepEqual(health.network, load.health.network[t]);
        assert.deepEqual(health.areas, load.health.areas.map(area => area[t]));
        for (const [i, pct] of busy.entries()) {
          assert.ok(Math.abs(pct - load.monitors[i].busy[t - 1]) < 1e-5);
          assert.equal(meter[i], load.monitors[i].meter[t - 1]);
          assert.deepEqual(mix[i], load.monitors[i].mix[t - 1]);
          const ms = mix[i].credits.reduce((sum,x) => sum+x,0);
          assert.equal(meter[i], ms / 600);
          assert.ok(mix[i].badMs <= ms && mix[i].relayMs <= ms);
        }
      }
      const requests = fixed.log.filter(([kind]) => kind === 'request');
      assert.ok(requests.some(([, t]) => t > 240));
      schedule ??= requests;
      assert.deepEqual(requests, schedule);
      return fixed.log.filter(([kind]) => kind === 'fix');
    }
    for (const witnessRule of [false, true]) {
      const ungated = evaluate(false, witnessRule);
      assert.ok(ungated.length);
      assert.notDeepEqual(evaluate(true, witnessRule), ungated);
    }
  }
});

test('paired festival layouts retain the first five camps and all 500 wearers', t => {
  const site = siteData();
  const grid = structureGrid();
  const inside = (x, y) => !!grid[(Math.floor(y) - LOW) * 2 * W + Math.floor(x) - LOW];
  const east = [0, 0], goodLife = [0, 0], back40 = [0, 0];
  for (const seed of [73171, 186053, 297157, 415817, 541363]) {
    const c = {
      ...interactiveDefaults, ...festivalScenarios.night, scene: 'night', seed, crowdSeed: seed + 21313,
      users: 500, attendees: 50000, beacons: 10, move: true,
    };
    site.cars = vehicles(c.occupancy, c.crowdSeed, false).heights;
    const base = generate(c, site);
    const five = generate({ ...c, beacons: 5 }, site);
    assert.deepEqual(base.nodes.slice(0, 505), five.nodes);
    assert.deepEqual(base.people, five.people);
    for (const [i, p] of base.nodes.slice(500).entries()) {
      assert.equal(campAt(p.x, p.y), p.name);
      assert.equal(parked(site, p), false);
      assert.equal(inside(p.x, p.y), false);
      const half = Number(i >= 5);
      if (p.x > 1300) east[half]++;
      if (p.name === 'Good Life') goodLife[half]++;
      if (p.name === 'Back 40') back40[half]++;
    }
    // Report footprint overlaps as a limitation of centerline walking.
    // Do not lock a known approximation into a regression assertion.
    if (seed === 73171) for (const turnover of [false, true]) {
      const { nodes, people } = movement(base, { ...c, turnover }, 600);
      let overlaps = 0;
      for (let i = 0; i < people.length; i += 2) if (inside(people[i], people[i + 1])) overlaps++;
      const radios = nodes.filter(p => inside(p.x, p.y)).length;
      t.diagnostic(`${turnover ? 'Gradual' : 'All walk'} overlaps at 600 s include ${overlaps} people and ${radios} radio${radios === 1 ? '' : 's'}`);
    }
  }
  t.diagnostic(`First and added sites east of x=1300 [${east}], Good Life [${goodLife}], Back 40 [${back40}]`);
});
