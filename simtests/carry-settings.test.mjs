import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults, generate, webDefaults, carryFor } from '../web/scene.mjs';
import { applyCarry, grow } from '../web/growth.mjs';
import { changeShare } from '../web/message-controls.mjs';
import { redistribute } from '../web/scenarios.mjs';
import { settingsStore } from '../web/settings.mjs';
import { firmwareConfig, firmwareLabel } from '../web/firmware.mjs';

const carryKeys = Object.keys(defaults.carryMix);
const config = { ...webDefaults, users: 250, attendees: 10000, beacons: 2 };

test('changing carry keeps selected people, restores rejoining radios and never changes camp nodes', () => {
  const initial = generate(config);
  const pose = p => [p.radioId, p.person, p.x, p.y];
  const positions = initial.nodes.map(pose);
  const placements = initial.nodes.map(p => p.carry);
  const smaller = grow(initial, config, undefined, 40, [initial.nodes[175]]);
  const pocket = { ...config, carryMix: { clip: 0, pack: 0, pocket: 100 } };
  applyCarry(smaller, pocket);
  const expanded = grow(smaller, pocket, undefined, config.users);
  assert.deepEqual(expanded.nodes.map(pose), positions);
  for (const p of expanded.nodes) {
    if (p.beacon) assert.equal(p.carry, undefined);
    else {
      assert.ok(p.carry === 2 || p.carry === 3);
      assert.equal(p.carry, carryFor(p.person, config.crowdSeed, pocket.carryMix));
    }
  }
  applyCarry(expanded, config);
  assert.deepEqual(expanded.nodes.map(p => p.carry), placements);
});

test('changing the surrounding crowd does not reshuffle the sender’s radio placement', () => {
  const initial = generate(config);
  const ids = [21, 110, 143];
  const placements = ids.map(i => initial.nodes[i].carry);
  const changed = { ...config, seed: 783 };
  const next = redistribute(initial, changed, null, ids);
  applyCarry(next, { ...changed, carryMix: { clip: 0, pack: 0, pocket: 100 } });
  applyCarry(next, changed);
  assert.deepEqual(ids.map(i => next.nodes[i].carry), placements);
});

test('the three placement sliders balance at zero and 100%', () => {
  const outside = { clip: 100, pack: 0, pocket: 0 };
  const a = changeShare(outside, 'clip', 80, 'pocket', carryKeys);
  assert.deepEqual(a, { clip: 80, pack: 20, pocket: 0 });
  const b = changeShare(a, 'pocket', 10, 'clip', carryKeys);
  assert.deepEqual(b, { clip: 80, pack: 10, pocket: 10 });
  assert.deepEqual(changeShare(b, 'clip', 100, 'pocket', carryKeys), outside);
});

test('carry and EF27 experiment round-trip, malformed mixes and stock experimental state are rejected', () => {
  const rows = new Map();
  const storage = { getItem: k => rows.get(k), setItem: (k,v) => rows.set(k,v) };
  const tab = () => settingsStore(new URLSearchParams(), () => storage);
  const first = tab(), scene = { nodes: [] };
  first.remember(config, scene);
  const custom = { ...config, carryMix: { clip: 90, pack: 10, pocket: 0 }, efExperiment: true };
  const stock = firmwareConfig(custom, 'stock');
  assert.equal(stock.efExperiment, false);
  first.remember(stock, scene);
  assert.ok(first.save('Comparison', stock, scene));
  for (const { settings } of [tab().current, tab().list()[0]]) {
    assert.deepEqual(settings.carryMix, custom.carryMix);
    assert.equal(settings.efExperiment, false);
    const ef = firmwareConfig(settings, 'ef27');
    assert.equal(ef.efExperiment, true);
    assert.match(firmwareLabel(ef), /Experimental/);
  }
  for (const carryMix of [null, {}, { clip: 80, pack: 10, pocket: 0 },
    { clip: 90, pack: -1, pocket: 11 }, { clip: 0, pack: '50', pocket: 50 }]) {
    assert.equal(first.save('Bad', { ...custom, carryMix }, scene), false);
  }
  assert.equal(first.save('Bad', { ...stock, efExperiment: true }, scene), false);
  assert.equal(first.save('Bad', { ...custom, efExperiment: 'false' }, scene), false);
  // A named historical profile must not silently change its physical mix.
  const prior = { ...stock, otherFirmware: { ...stock.otherFirmware } };
  delete prior.efExperiment;
  delete prior.otherFirmware.efExperiment;
  delete prior.venue2026;
  delete prior.carryMix;
  rows.set('forest-mesh.current.v1', JSON.stringify({ settings: prior, camp: [] }));
  rows.set('forest-mesh.presets.v1', JSON.stringify([{ name: 'Legacy', settings: prior, camp: [] }]));
  const resumed = { ...webDefaults, ...tab().current.settings };
  assert.deepEqual(resumed.carryMix, webDefaults.carryMix);
  assert.equal(resumed.venue2026, true);
  assert.equal(resumed.firmware, 'stock');
  assert.equal(resumed.users, prior.users);
  assert.equal(resumed.otherFirmware.efExperiment, false);
  const legacy = tab().list()[0].settings;
  assert.deepEqual(legacy.carryMix, defaults.carryMix);
  assert.equal(legacy.venue2026, false);
  assert.equal(legacy.otherFirmware.efExperiment, false);
});
