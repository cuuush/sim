import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOf, builds, firmwareConfig, firmwarePatch, intervalScale, sharingSummary,
} from '../web/firmware.mjs';
import { interactiveDefaults as initial } from '../web/scene.mjs';
import { loadSession } from '../web/load-session.mjs';
import { relayLabel } from '../web/load-controls.mjs';
import { settingsStore } from '../web/settings.mjs';
import { storyConfig } from '../web/scenarios.mjs';

test('A firmware switch keeps the modem, scene, traffic and recipients, and swaps sharing and timer settings', () => {
  const ef = { ...initial, preset: 'MediumTurbo', hops: 2, smartDistance: 255, privatePositionShare: 73, probeGroup: [4, 8] };
  const patch = firmwarePatch(ef, 'stock');
  const stock = { ...ef, ...patch };
  assert.equal(buildOf(stock), builds.stock);
  assert.equal(stock.hops, 2);
  assert.equal(stock.smartDistance, 100);
  assert.equal(stock.telemetrySeconds, 3600);
  assert.equal(stock.positionSeconds, 3600);
  assert.equal(stock.privatePositionShare, 0);
  assert.equal(stock.forestPositions, false);
  assert.equal(stock.eventMode, false);
  assert.equal(sharingSummary(stock), 'GPS sharing off');
  for (const k of ['seed', 'beaconSeed', 'power', 'users', 'beacons', 'terrain', 'traffic', 'probeGroup', 'preset', 'hops', 'split'])
    assert(!Object.hasOwn(patch, k));
  assert.deepEqual(firmwarePatch(stock, 'stock'), {});
  stock.privatePositionShare = 30;
  stock.positionSeconds = 7200;
  stock.smartTime = 85;
  stock.hops = 7;
  const back = firmwareConfig(stock, 'ef27');
  assert.equal(back.hops, 3);
  assert.equal(back.smartDistance, 255);
  assert.equal(back.privatePositionShare, 73);
  assert.equal(back.positionSeconds, 900);
  assert.equal(back.telemetrySeconds, 1800);
  const again = firmwareConfig(storyConfig(back), 'stock');
  assert.equal(again.privatePositionShare, 30);
  assert.equal(again.positionSeconds, 7200);
  assert.equal(again.smartTime, 85);
  assert.match(sharingSummary(again), /30%/);
  assert.match(sharingSummary({ ...again, forestPositions: true }), /Public GPS only/);
  assert.doesNotMatch(relayLabel(7, stock), /test only/);
  assert.match(relayLabel(7, back), /test only/);
  assert.throws(() => firmwareConfig(ef, 'toString'), RangeError);
});

test('Event mode changes just the online-count increment and stops scaling at nRF hot-table capacity', () => {
  const radio = { sf: 9, khz: 250 };
  const stock = firmwareConfig(initial, 'stock');
  for (const c of [initial, stock]) {
    assert.equal(intervalScale(c, radio, 39), 1);
    assert.equal(intervalScale(c, radio, 40), 1);
    assert.equal(intervalScale(c, radio, 120), intervalScale(c, radio, 500));
  }
  assert.equal(intervalScale(initial, radio, 120), 1 + 80 * 512 / 6250);
  assert.equal(intervalScale(stock, radio, 120), 1 + 80 * 512 / 25000);
  assert.equal(intervalScale({ ...initial, eventMode: false }, radio, 120), intervalScale(stock, radio, 120));
});

test('Saved presets restore both builds, reject invalid backups and keep fixed links separate', () => {
  const saved = new Map();
  const storage = { getItem: k => saved.get(k) ?? null, setItem: (k, value) => saved.set(k, value) };
  const tab = (s = '') => settingsStore(new URLSearchParams(s), () => storage);
  const app = tab();
  const ef = { ...initial, smartDistance: 215 };
  const stock = { ...firmwareConfig(ef, 'stock'), privatePositionShare: 37 };
  const base = { nodes: [] };
  app.remember(ef, base);
  app.remember(stock, base);
  assert.equal(tab().current.settings.firmware, 'stock');
  for (const id of ['ef27', 'stock']) assert(!tab('firmware=' + id).current);
  assert.equal(tab('firmware=invalid').current.settings.firmware, 'stock');
  assert.equal(app.save('My fleet', stock, base), true);
  const { settings } = tab().list()[0];
  assert.equal(settings.privatePositionShare, 37);
  assert.equal(firmwareConfig(settings, 'ef27').smartDistance, 215);
  for (const bad of [{ firmware: 'constructor' }, { eventMode: true }, { otherFirmware: {} },
    { otherFirmware: { ...stock.otherFirmware, smartDistance: 1e9 } }])
    assert.equal(app.save('Bad', { ...stock, ...bad }, base), false);
});

test('Changing the firmware in Live or Timed test does not overwrite the other mode or map', () => {
  const c = { ...initial };
  const base = { nodes: [{ x: 10, y: 20 }], people: new Float32Array(0) };
  const visit = loadSession(c, base, { source: 0 });
  const first = visit.base.nodes[0];
  Object.assign(c, firmwarePatch(c, 'stock'), { privatePositionShare: 17 });
  visit.select(false, { source: 0 });
  assert.equal(c.firmware, 'ef27');
  Object.assign(c, firmwarePatch(c, 'stock'), { privatePositionShare: 64 });
  visit.select(true, { source: 0 });
  assert.equal(visit.base.nodes[0], first);
  assert.equal(c.firmware, 'stock');
  assert.equal(c.privatePositionShare, 17);
  visit.restore();
  assert.deepEqual(c, initial);
});
