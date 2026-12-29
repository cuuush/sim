import test from 'node:test';
import assert from 'node:assert/strict';
import { distance, festivalScenarios, generate, movement, webDefaults } from '../web/scene.mjs';
import { squadPeers, squadRosters } from '../web/squads.mjs';
import { channelKeys } from '../web/forwarding.mjs';
import { changeSpeaker } from '../web/audience.mjs';
import { redistribute, resizeScenario } from '../web/scenarios.mjs';
import { grow } from '../web/growth.mjs';
import { relocate, setup } from '../web/journeys.mjs';
import { siteData } from '../scripts/radio_audit.mjs';
import { densityOf } from '../web/rf.mjs';
import { openNetwork, simulate } from '../web/network.mjs';

const c = { ...webDefaults, attendees: 10000, move: false };
const idsBySize = groups => groups.map(g => g.length).sort((a, b) => a - b);

test('nearby crews preserve the exact party histogram, wearer positions and random streams', () => {
  assert.ok(c.nearbySquads);
  const flat = { ...c, nearbySquads: false };
  const a = generate(c), b = generate(flat);
  assert.deepEqual(a.people, b.people);
  assert.deepEqual(a.nodes.map(({ crewId, crewOrder, ...p }) => p), b.nodes);
  const before = squadRosters(flat, b.nodes), after = squadRosters(c, a.nodes);
  assert.deepEqual(idsBySize(after), idsBySize(before));
  const near = groups => groups.reduce((n, ids) => n + ids.reduce((pairs, i, k) =>
    pairs + ids.slice(k + 1).filter(j => distance(a.nodes[i], a.nodes[j]) <= 10).length, 0), 0);
  assert.ok(near(after) > near(before));
  assert.ok(a.nodes.slice(c.users).every(p => p.crewId == null));
  assert.deepEqual(squadRosters(c, structuredClone(a.nodes)), after);
  assert.deepEqual(squadRosters({ ...c, chatSize: 5 }, a.nodes), squadRosters({ ...flat, chatSize: 5 }, b.nodes));
});

function crewMap(nodes, users) {
  const { squads } = channelKeys({ ...c, users }, nodes.length, 0, false, nodes);
  return new Map(squads.map((s, i) => {
    assert.ok(s.ids.includes(i) && s.ids.length > 1);
    assert.ok(s.ids.every(id => id < users && squads[id] === s));
    return [nodes[i].radioId, s.ids.map(id => nodes[id].radioId)];
  }));
}

test('500 → 501, 499 and 250 preserves every surviving original pair and returning peers', () => {
  const original = generate(c);
  const before = crewMap(original.nodes, c.users);
  for (const users of [501, 499, 250, 750, 42, 1000]) {
    const next = grow(original, c, null, users, [original.nodes[70]]);
    const after = crewMap(next.nodes, users);
    for (const [id, crew] of before) if (after.has(id)) {
      for (const peer of crew) if (after.has(peer)) assert.ok(after.get(id).includes(peer));
    }
    const restored = grow(next, { ...c, users }, null, c.users);
    assert.deepEqual(crewMap(restored.nodes, c.users), before);
  }
});

test('a move, a crowd edit and a new sender use the same preassigned keys as the map', () => {
  const base = generate(c);
  const initial = squadRosters(c, base.nodes);
  const peers = squadPeers(c, base.nodes, 0);
  const other = base.nodes.findIndex((p, i) => i > 0 && !peers.includes(i));
  assert.deepEqual(changeSpeaker(peers, 0, other, c.users, c, base.nodes),
    squadPeers(c, base.nodes, other));
  // A hand-picked audience remains a controlled experiment.
  const custom = [other];
  assert.deepEqual(changeSpeaker(custom, 0, peers[0], c.users, c, base.nodes), custom);
  relocate(base, 0, { x: 177, y: 796 }, 'Camp AC');
  const walk = movement(base, { ...c, move: true, setMotion: 'change' }, 300);
  assert.deepEqual(squadRosters(c, walk.nodes), initial);
  const changed = redistribute(base, { ...c, ...festivalScenarios.day, scene: 'day' }, null, [0, ...peers]);
  assert.deepEqual(squadRosters(c, changed.nodes), initial);
});

test('the after-dark story starts with real crew members and keeps its cast after a resize', () => {
  const { base, source, group, config } = setup(c, 'group');
  assert.deepEqual(group, squadPeers(config, base.nodes, source));
  const next = { ...config, users: 250 };
  const old = [source, ...group].map(id => base.nodes[id].radioId);
  const cast = resizeScenario(base, config, next, null, source, -1, group);
  const { probe, squads } = channelKeys({ ...next, probeGroup: cast.group }, base.nodes.length,
    cast.source, true, base.nodes);
  assert.equal(probe, squads[cast.source]);
  assert.deepEqual(probe.ids.map(i => base.nodes[i].radioId).sort(), old.sort());
});

test('routine group texts, DM peers, manual send and live injection share a single roster', () => {
  const cfg = { ...c, users: 30, probeAt: 60, messagesPerHour: 300, collectText: true,
    textMix: { public: 0, group: 50, dm: 50 } };
  // Compact the fleet first to force a different order from a fresh 30-radio run.
  const site = siteData();
  const { nodes, people } = grow(generate(c, site), c, site, cfg.users);
  assert.equal(nodes.length, cfg.users + cfg.beacons);
  const scans = [{ nodes, terrain: { ...site, density: densityOf(people) }, loss: new Float32Array(nodes.length ** 2).fill(85) }];
  const probeGroup = squadPeers(cfg, nodes, 0);
  cfg.probeGroup = probeGroup;
  const { load, trials: [trial] } = simulate(cfg, scans, 0, -1, false, true);
  assert.ok(load.messages.some(p => p.kind === 'dm'));
  assert.ok(load.messages.some(p => p.kind === 'text'));
  for (const p of load.messages) {
    const expected = squadPeers(cfg, nodes, p.from);
    if (p.kind === 'text') assert.deepEqual(p.recipientIds, expected);
    if (p.kind === 'dm') assert.ok(expected.includes(p.to));
  }
  const live = openNetwork(cfg, structuredClone(scans));
  live.advance(cfg.probeAt);
  // A beacon can still be waiting after the first minute. Compare the
  // entire flood, including late copies after every peer received it.
  const samples = live.advance(60, true);
  while (!samples.at(-1).test.done && samples.length < 240 - cfg.probeAt)
    samples.push(...live.advance(1));
  assert.ok(samples.at(-1).test.done, 'the live probe should settle within the timed run');
  assert.equal(samples.at(-1).test.received, trial.messageHits);
  assert.equal(trial.messageHits, probeGroup.length);
  assert.deepEqual(samples.flatMap(s => s.transmissions).filter(tx => tx.kind === 'probe')
    .map(tx => [tx.from, tx.t - 60]), trial.events.filter(tx => !tx.reply).map(tx => [tx.from, tx.t]));
});
