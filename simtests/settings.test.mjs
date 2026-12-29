import { test } from 'node:test';
import assert from 'node:assert/strict';
import { campLayout, restoreCamp, settingsStore } from '../web/settings.mjs';
import { festivalDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { storyConfig } from '../web/scenarios.mjs';

const defaults = { ...festivalDefaults, attendees: 10000, users: 24, mixedTraffic: true, broadcastAck: true };
function browser() {
  const data = new Map();
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
  const tab = (search) => settingsStore(new URLSearchParams(search), () => storage);
  const app = tab();
  const base = generate(defaults);
  app.remember(defaults, base);
  return { app, base, tab, data };
}

test('retired perimeter preferences cannot disable venue fences or suppress an existing save', () => {
  const { app, base, tab, data } = browser();
  app.remember({ ...defaults, structures: true, venue2026: true, power: 9 }, base);
  const key = 'forest-mesh.current.v1';
  const old = JSON.parse(data.get(key));
  old.settings.forestFence = false;
  data.set(key, JSON.stringify(old));
  const current = tab('?map=forest&fences=0').current.settings;
  assert.equal(current.power, 9);
  assert.equal(current.venue2026, true);
  assert.ok(!('forestFence' in current));
});

test('Resumes advanced values, traffic and custom beacon positions without storing simulated messages', () => {
  const { app, base, tab, data } = browser();
  assert.equal(data.size, 0);
  const c = {
    ...defaults,
    hops: 0,
    power: 1,
    routing: 'trace',
    traffic: 0,
    beaconSeed: 198,
    x1Idle: 10.41,
    idle: 11.32,
    mast: 2.4,
    burst: 25,
    burstWindow: 0,
    users: 24,
    eventMode: false,
    smartEnabled: false,
    positionGate: false,
    positionProfile: 'compact',
    mixedTraffic: false,
    chatSize: 5,
    probeText: 'do not persist this text',
    probeGroup: [2, 12],
  };
  const moved = base.nodes.at(-1);
  Object.assign(moved, { x: 175, y: 796, name: 'Camp AC', radioHeight: 5.4 });
  app.remember(c, base);
  const { settings, camp } = tab().current;
  const ignored = ['probeText', 'probeGroup', 'departureShare', 'festivalLayout', 'crowdSeed'];
  assert.deepEqual(settings, Object.fromEntries(Object.entries(c).filter(([key]) => !ignored.includes(key))));
  const regenerated = generate({ ...defaults, ...settings });
  restoreCamp(regenerated, null, camp);
  assert.deepEqual(campLayout(regenerated), campLayout(base));
  assert.equal(regenerated.nodes.at(-1).name, 'Camp AC');
  assert.equal(data.size, 1);
});

test('Quarter-rate routine texting survives refresh and named presets', () => {
  const { app, base, tab } = browser();
  const low = { ...defaults, traffic: 0.25 };
  app.remember(low, base);
  assert.equal(tab().current.settings.traffic, 0.25);
  assert.ok(app.save('Quiet afternoon', low, base));
  assert.equal(tab().list()[0].settings.traffic, 0.25);
});

test('A scenario cannot replace manual controls. Further radio and beacon edits still persist', () => {
  const { app, base, tab } = browser();
  const manual = { ...defaults, traffic: 2.5, mixedTraffic: false, chatSize: 10, move: true, burst: 50 };
  app.remember(manual, base);
  const story = { ...storyConfig(manual), ...festivalScenarios.day, scene: 'day', move: false };
  app.remember(story, base, 'scenario');
  app.remember(story, base);
  story.hops = 6;
  base.nodes.at(-2).radioHeight = 2.8;
  app.remember(story, base);
  const { settings, camp } = tab().current;
  for (const key of ['traffic', 'mixedTraffic', 'chatSize', 'move', 'burst', 'scene', 'split', 'camp'])
    assert.deepEqual(settings[key], manual[key]);
  assert.equal(settings.hops, 6);
  assert.equal(camp.at(-2).radioHeight, 2.8);
  app.remember(story, base, 'load');
  assert.equal(tab().current.settings.traffic, manual.traffic);
});

test('Shared examples bypass autosave, including reset, and keep their own named copies', () => {
  const { app, base, tab } = browser();
  app.remember({ ...defaults, power: 12 }, base);
  for (const query of ['?scenario=stages', '?source=461&inspect=145', '?preset=MediumFast']) {
    const linked = tab(query);
    assert.equal(linked.current, null);
    linked.remember(defaults, base);
    linked.remember({ ...defaults, power: 1 }, base);
    linked.remember(defaults, base, 'reset');
    assert.ok(linked.save(query, defaults, base));
    assert.equal(tab().current.settings.power, 12);
  }
  assert.equal(app.list().length, 3);
  assert.equal(tab('?preset=other').current.settings.power, 12);
});

test('Named presets survive reset, require confirmation to replace, and refresh across tabs', () => {
  const { app, base, tab } = browser();
  const other = tab();
  assert.equal(app.save('  Test ', defaults, base), true);
  assert.equal(other.save('test', { ...defaults, power: 18 }, base), 'duplicate');
  assert.equal(other.save('test', { ...defaults, power: 18 }, base, true), true);
  app.remember(defaults, base, 'reset');
  assert.equal(tab().current, null);
  assert.equal(app.list().length, 1);
  assert.equal(app.list()[0].settings.power, 18);
  assert.ok(app.remove('test'));
  assert.equal(other.list().length, 0);
});

test('Corrupt storage and stale geometry never set invalid radio, vehicle or population values', () => {
  const { app, data, base, tab } = browser();
  app.remember({ ...defaults, hops: 5 }, base);
  const [key] = data.keys();
  data.set(key, '{');
  assert.equal(tab().current, null);
  for (const patch of [
    { messagesPerHour: -1 },
    { messagesPerHour: 24001 },
    { messagesPerHour: '500' },
    { textMix: { public: 30, group: 60, dm: 11 } },
    { textMix: { public: -10, group: 50, dm: 60 } },
    { shortTexts: 'true' },
    { users: 1e9 },
    { preset: 'constructor' },
    { split: [0, 0, 0, 0, 0, 0, 0] },
    { stage: 101 },
    { users: { toString: 5 } },
    { chatSize: 50 },
    { scene: 'solo', stage: 0 },
    { x1Idle: 130 },
  ]) {
    data.set(key, JSON.stringify({ settings: { ...defaults, ...patch } }));
    assert.equal(tab().current, null);
  }
  const before = structuredClone(base.nodes);
  const layout = campLayout(base);
  layout[0] = { x: -1000, y: 0 };
  layout[1] = { x: 175, y: 796, radioHeight: 3 };
  layout[2] = { x: 45, y: '3' };
  restoreCamp(base, { cars: new Proxy({}, { get: () => 10 }) }, layout);
  assert.deepEqual(base.nodes, before);
});

test('Storage permission and quota failures leave the simulator operational', () => {
  const { base } = browser();
  const fail = () => {
    throw new Error('blocked');
  };
  for (const storage of [fail, () => ({ getItem: () => null, setItem: fail })]) {
    const app = settingsStore(new URLSearchParams(), storage);
    assert.equal(app.current, null);
    app.remember(defaults, base);
    app.remember({ ...defaults, hops: 0 }, base);
    assert.equal(app.save('example', defaults, base), false);
    assert.ok(app.error);
  }
});

test('old multiplier-only saves keep their rate, new hourly totals and splits survive a reload', () => {
  const { app, base, tab, data } = browser();
  app.remember({ ...defaults, traffic: 0.25 }, base);
  const [key] = data.keys();
  const earlier = JSON.parse(data.get(key));
  for (const k of ['messagesPerHour', 'textMix', 'shortTexts']) delete earlier.settings[k];
  data.set(key, JSON.stringify(earlier));
  const old = tab().current.settings;
  assert.equal(old.traffic, 0.25);
  assert.equal(old.messagesPerHour, null);
  assert.equal(old.textMix, null);
  assert.equal(old.shortTexts, false);
  const mix = { public: 0, group: 90, dm: 10 };
  app.remember({ ...old, traffic: 1, messagesPerHour: 82.5, textMix: mix, shortTexts: true }, base);
  const updated = tab().current.settings;
  assert.equal(updated.messagesPerHour, 82.5);
  assert.deepEqual(updated.textMix, mix);
  assert.equal(updated.shortTexts, true);
});

test('Legacy automatic walks use during-set motion while staggered walks and named tests survive refresh', () => {
  const { app, base, tab, data } = browser();
  app.remember({ ...defaults, move: true, turnover: true }, base);
  assert.equal(tab().current.settings.turnover, true);
  const [[key, value]] = data;
  const stored = JSON.parse(value);
  delete stored.settings.turnover;
  data.set(key, JSON.stringify(stored));
  assert.equal(tab().current.settings.turnover, false);
  assert.equal(tab().current.settings.move, true);
  assert.equal(tab().current.settings.setMotion, 'during');
  assert.ok(app.save('Legacy walk', { ...defaults, move: true }, base));
  assert.equal(tab().list()[0].settings.setMotion, undefined);
  app.remember({ ...defaults, move: true, setMotion: 'all', moveShare: 5, departShare: 40, setStage: 1 }, base);
  assert.equal(tab().current.settings.setMotion, 'all');
});
