import assert from 'node:assert/strict';
import test from 'node:test';
import { siteData, grid } from '../scripts/radio_audit.mjs';
import { simulate } from '../web/network.mjs';
import { siteTag, snapshot, unpackPaths } from '../web/paths.mjs';
import { receivers } from '../web/receivers.mjs';
import { densityOf, modem, txPower } from '../web/rf.mjs';
import { interactiveDefaults, festivalScenarios, generate, random } from '../web/scene.mjs';

// Two mutually audible transmitters, one public frame apiece. Fix the
// contention stream independently of the interrupt policy under test.
function pair(seed, burstWindow, options = {}) {
  const c = {
    ...interactiveDefaults, seed, users: 2, beacons: 0, hops: 1, relay: 0,
    gpsSeconds: 0, messagesPerHour: 0, mixedTraffic: false, broadcastAck: false,
    burst: 100, burstWindow, omitProbes: true, independentBackoff: false,
    ...options,
  };
  const nodes = [{ x: 1, y: 1 }, { x: 2, y: 2 }];
  const loss = Float32Array.from([Infinity, 100, 100, Infinity]);
  const { load, rxRearms } = simulate(c, [{ nodes, loss }], 0, -1, false, true);
  assert.equal(load.transmissions.length, 2);
  const [first, next] = load.transmissions;
  return {
    gap: next.t - first.end,
    separation: next.t - first.t,
    deliveries: load.messages.map(m => m.reached),
    rxRearms,
  };
}

// Choose a burst interval so the two *scheduled* starts are separated
// by exactly dt. The second attempt is queued before the first TX, so
// its timer can precede a simultaneous RX_DONE in the event heap.
const settings = { preset: 'ShortTurbo', packetSize: 30 };
const { slot, symbol, air } = modem(settings);
function spacing(seed, dt) {
  const spread = random(seed + 9973), slots = random(seed + 501);
  spread(); // first sender
  const a = spread();
  spread(); // second sender
  const b = spread();
  const delay = Math.floor(slots() * 8) - Math.floor(slots() * 8);
  return (dt + delay * slot) / Math.abs(a - b);
}

test('an RX ending inside the nominal CAD window precludes sending on that timer', () => {
  const width = spacing(11, air(settings.packetSize) + 2 * symbol);
  const old = pair(11, width, { ...settings, rxInterrupts: false, rxRearm: true });
  assert.ok(Math.abs(old.gap - 2 * symbol) < 1e-9);
  const current = pair(11, width, settings);
  assert.deepEqual(current.deliveries, [1, 1]);
  assert.equal(current.rxRearms, 1);
  assert.ok(current.gap >= 4.5 * symbol - 1e-9);
});

test('a TX timer tied with RX_DONE cannot take a zero-length CAD shortcut', () => {
  const width = spacing(11, air(settings.packetSize));
  const old = pair(11, width, { ...settings, rxInterrupts: false, rxRearm: true });
  assert.ok(Math.abs(old.gap) < 1e-9);
  const current = pair(11, width, settings);
  assert.deepEqual(current.deliveries, [1, 1]);
  assert.ok(current.gap >= 4.5 * symbol - 1e-9);
});

test('a full CAD sees the earlier frame, but simultaneous or partial-scan starts still collide', () => {
  const cad = 4.5 * symbol;
  const busy = pair(3, spacing(3, cad), settings);
  assert.deepEqual(busy.deliveries, [1, 1]);
  assert.ok(busy.gap >= cad - 1e-9);
  for (const dt of [0, 4 * symbol]) {
    const race = pair(3, spacing(3, dt), settings);
    assert.deepEqual(race.deliveries, [0, 0]);
    assert.equal(race.rxRearms, 0);
    assert.ok(Math.abs(race.separation - dt) < 1e-9);
  }
});

test('ten camp radios have separate uplink and downlink budgets on the 2026 map', t => {
  const site = siteData();
  site.tag = siteTag(site);
  for (const scene of ['day', 'night']) {
    const c = {
      ...interactiveDefaults, ...festivalScenarios[scene], scene, seed: 42,
      users: 500, beacons: 10, mast: 3, power: 20, beaconPower: 24.5, preset: 'MediumFast',
    };
    const { nodes, people } = generate(c, site);
    const terrain = { ...site, density: densityOf(people) };
    const cache = unpackPaths(grid(scene === 'day' ? '2026/afternoon' : '2026/paths'));
    const base = snapshot(terrain, c, nodes, null, cache);
    function cards(overrides) {
      const cfg = { ...c, ...overrides };
      const { loss } = cfg.mast === c.mast ? base : snapshot(terrain, cfg, nodes, base);
      const { levels } = receivers(cfg);
      let down = 0, both = 0, near = 0;
      for (let i = 0; i < c.users; i++) {
        let audible = false, mutual = false;
        for (let j = c.users; j < nodes.length; j++) {
          const path = loss[i * nodes.length + j];
          assert.ok(Number.isFinite(path));
          assert.equal(path, loss[j * nodes.length + i]);
          const upMargin = txPower(cfg, nodes[i]) - path - levels[j];
          const downMargin = txPower(cfg, nodes[j]) - path - levels[i];
          near += Math.abs(upMargin) < 3;
          audible ||= downMargin >= 0;
          mutual ||= upMargin >= 0 && downMargin >= 0;
        }
        down += audible;
        both += mutual;
      }
      t.diagnostic(JSON.stringify({ scene, ...overrides, down, both, near }));
      return { down, both, near };
    }
    const ref = cards({});
    const lower = cards({ beaconPower: 20 });
    const higher = cards({ power: 22 });
    assert.ok(ref.down > ref.both && ref.both > 0);
    assert.ok(lower.down < ref.down);
    assert.equal(lower.both, ref.both);
    assert.equal(higher.down, ref.down);
    assert.ok(higher.both > ref.both);
    assert.ok(cards({ extraNoise: 6 }).both < ref.both);
    assert.ok(cards({ preset: 'MediumTurbo' }).both < ref.both);
    // Height can change either way on an individual link. Ensure the
    // reused handheld cache actually retraces changed mast paths.
    assert.notEqual(cards({ mast: 2.4 }).both, cards({ mast: 5 }).both);
  }
});
