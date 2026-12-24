import test from 'node:test';
import assert from 'node:assert/strict';
import { campAt, camps } from '../web/camping.mjs';
import { energyDefaults, fleet } from '../web/energy.mjs';
import { setup, relocate } from '../web/journeys.mjs';
import { ackFrame } from '../web/frames.mjs';
import { simulate } from '../web/network.mjs';
import { modem, pathLoss } from '../web/rf.mjs';
import { defaults, LOW, HIGH, M, W, movement, parked } from '../web/scene.mjs';
import { vehicles } from '../web/vehicles.mjs';

const settings = { ...defaults, attendees: 10000, users: 100, beacons: 10, beaconSeed: 539 };

test('return from the lone camper reverses the same radios on an unchanged layout', () => {
  const out = setup(settings, 'lone');
  const back = setup(settings, 'back');
  assert.deepEqual(back.base, out.base);
  assert.equal(out.dm, false);
  assert.equal(back.dm, true);
  assert.equal(back.source, out.friend);
  assert.equal(back.friend, out.source);
  assert.equal(out.base.nodes[out.source].name, 'Ranch Arena');
  assert.ok(out.base.nodes[out.friend].camper);
  assert.equal(out.base.nodes[out.friend].name, 'Camp AC');
  assert.equal(out.base.nodes.length, settings.users + settings.beacons);
});

test('stage change follows the two headliners while the across-camp journey pins both people', () => {
  const stages = setup(settings, 'stages');
  const change = setup(settings, 'turnover');
  assert.deepEqual([change.source, change.friend], [stages.source, stages.friend]);
  assert.equal(stages.base.nodes[stages.source].name, 'Sherwood Court');
  assert.equal(stages.base.nodes[stages.friend].name, 'Tripolee');
  assert.ok(stages.dm && !change.dm && change.config.move);
  const after = movement(change.base, change.config, 60);
  assert.notEqual(after.nodes[change.source].x, change.base.nodes[change.source].x);
  assert.notEqual(after.nodes[change.friend].x, change.base.nodes[change.friend].x);
  const across = setup(settings, 'across');
  for (const [i, name] of [
    [across.source, 'Camp AC'],
    [across.friend, 'Good Life'],
  ]) {
    const p = across.base.nodes[i];
    assert.ok(p.moved && !p.beacon);
    assert.equal(campAt(p.x, p.y), name);
    assert.deepEqual([...across.base.people.slice(2 * p.person, 2 * p.person + 2)], [p.x, p.y]);
  }
  const day = setup(settings, 'day');
  assert.equal(day.friend, -1);
  assert.ok(!day.dm && day.base.nodes[day.source].moved);
});

test('beacons can move between camps and reject placements elsewhere atomically', () => {
  const { base } = setup(settings, 'day');
  const id = settings.users;
  for (const p of base.nodes.slice(id)) assert.equal(campAt(p.x, p.y), p.name);
  relocate(base, id, { x: 333, y: 820 }, 'wrong label');
  const placed = { ...base.nodes[id] };
  assert.equal(placed.name, 'Overdrive');
  for (const point of [
    { x: 1248, y: 776 },
    { x: 1324, y: 957 },
    { x: NaN, y: 820 },
    { x: 333, y: Infinity },
  ]) {
    assert.equal(campAt(point.x, point.y), null);
    assert.throws(() => relocate(base, id, point), /campground/);
    assert.deepEqual(base.nodes[id], placed);
  }
});

// Handhelds 0 and 1 are out of direct range. Beacon 2 has a 10 dB TX
// advantage, but reciprocal link losses. Seed 12 keeps ambient traffic quiet.
const config = {
  ...defaults,
  ...energyDefaults,
  seed: 12,
  users: 2,
  beacons: 1,
  traffic: 0,
  hops: 1,
  preset: 'MediumFast',
  power: 20,
  beaconPower: 30,
  beaconInterval: 10800,
  relay: 0,
  x1Share: 0,
  gpsSeconds: 0,
};

function run({ farLoss = 110, source = 0, friend = 1, dm = true, options = {} } = {}) {
  const nodes = [
    { x: 200, y: 800 },
    { x: 410, y: 800 },
    { x: 300, y: 800, beacon: true },
  ];
  const loss = Float32Array.from([
    Infinity,
    Infinity,
    100,
    Infinity,
    Infinity,
    farLoss,
    100,
    farLoss,
    Infinity,
  ]);
  return simulate({ ...config, ...options }, [{ nodes, loss }], source, friend, dm);
}

test('DM delivery and its return acknowledgment record ordered legs with actual receive powers', () => {
  const result = run();
  assert.equal(result.delivered, 8);
  assert.equal(result.confirmed, 8);
  assert.equal(result.reach[1], result.delivered);
  const m = modem(config);
  for (const { route, reply, trace } of result.trials) {
    const legs = [...route, ...reply];
    assert.deepEqual(
      legs.map((p) => [p.from, p.to, p.dbm]),
      [
        [0, 2, -80],
        [2, 1, -80],
        [1, 2, -90],
        [2, 0, -70],
      ],
    );
    assert.deepEqual(
      trace.map((f) => [f.from, f.wave, f.reply]),
      [
        [0, 0, false],
        [2, 1, false],
        [1, 0, true],
        [2, 1, true],
      ],
    );
    for (const [i, f] of trace.entries()) {
      const duration = m.air(f.reply ? ackFrame() : config.packetSize + 12);
      assert.ok(Math.abs(legs[i].t - f.t - duration) < 1e-8);
      if (i) assert.ok(f.t >= legs[i - 1].t);
    }
  }
});

test('one-way reach can deliver the message but lose the ACK and the reversed DM', () => {
  // 30-150 = -120 dBm arrives, 20-150 = -130 dBm falls below sensitivity.
  const forward = run({ farLoss: 150 });
  assert.equal(forward.delivered, 8);
  assert.equal(forward.confirmed, 0);
  for (const trial of forward.trials) {
    assert.equal(trial.route.at(-1).dbm, -120);
    assert.equal(trial.reply.length, 0);
    assert.ok(trial.trace.some((f) => f.reply && f.from === 1));
  }
  const reverse = run({ farLoss: 150, source: 1, friend: 0 });
  assert.equal(reverse.delivered, 0);
  assert.equal(reverse.confirmed, 0);
  assert.ok(reverse.trials.every((t) => !t.route.length && !t.reply.length && !t.trace.some((f) => f.reply)));
});

test('tracked broadcasts never solicit ACKs, and disabling hops breaks the bridge', () => {
  const tracked = run({ dm: false });
  assert.equal(tracked.delivered, 8);
  assert.equal(tracked.confirmed, 0);
  assert.ok(tracked.trials.every((t) => t.route.length === 2 && !t.trace.some((f) => f.reply)));
  const noRelay = run({ options: { hops: 0 } });
  assert.equal(noRelay.delivered, 0);
  assert.equal(noRelay.confirmed, 0);
  assert.equal(noRelay.relays, 0);
  assert.throws(() => run({ friend: 0 }), /recipient/);
  assert.throws(() => run({ friend: -1 }), /recipient/);
});

test('the fleet projection excludes the beacon even when it transmits both ways', () => {
  const m = modem(config);
  for (const options of [
    { x1Share: 0, gpsSeconds: 0 },
    { x1Share: 50, gpsSeconds: 120 },
    { x1Share: 100, gpsSeconds: 60 },
  ]) {
    const r = run({ options });
    assert.equal(r.attempts, r.probes * 4);
    const handheldTime = [m.air(config.packetSize + 12) * r.probes, m.air(ackFrame()) * r.probes];
    const expected = fleet({ ...config, ...options }, handheldTime, 240);
    assert.ok(Math.abs(r.life10 - expected.life10) < 1e-8);
    assert.ok(Math.abs(r.life - expected.life) < 1e-8);
    assert.equal(r.below48, expected.below48);
    assert.equal(r.newCount + r.oldCount, 2);
  }
});

test('each 0.75 m vehicle cell is inside an eligible camp, with decimetre car and RV heights', () => {
  const { heights } = vehicles(100, 2025, false);
  const side = ((HIGH - LOW) * M) / 0.75;
  assert.equal(heights.length, side * side);
  const occupied = new Set();
  for (let i = 0; i < heights.length; i++) {
    const h = heights[i];
    if (!h) continue;
    const x = LOW + (((i % side) + 0.5) * 0.75) / M,
      y = LOW + ((Math.floor(i / side) + 0.5) * 0.75) / M;
    const block = campAt(x, y);
    assert.ok(block, `Vehicle outside camp at ${x}, ${y}`);
    occupied.add(block);
    if (block === 'GA RV') assert.ok(h >= 30 && h <= 36);
    else assert.ok(h >= 14 && h <= 20);
  }
  assert.ok(occupied.has('Camp AC') && occupied.has('GA RV'));
  for (const block of ['Maplewoods', 'Sherwood Tent Only', 'Effortless', 'Lucky Lake'])
    assert.ok(!occupied.has(block));
});

test('increasing occupancy fills vacancies, and visual mode leaves the obstruction grid identical', () => {
  const empty = vehicles(0, 2025, false);
  assert.equal(empty.count, 0);
  assert.equal(empty.heights.some(Boolean), false);
  const partial = vehicles(45, 2025, false);
  const full = vehicles(100, 2025, false);
  assert.ok(partial.count > 0 && full.count > partial.count);
  for (let i = 0; i < partial.heights.length; i++) {
    if (partial.heights[i]) assert.equal(full.heights[i], partial.heights[i]);
  }
  const drawn = vehicles(45, 2025, true);
  assert.equal(drawn.count, partial.count);
  assert.deepEqual(drawn.heights, partial.heights);
});

test('parking fills outwards from each entrance without interior vacancies', () => {
  const side = 4 * W;
  for (const [occupancy, seed] of [
    [85, 2025],
    [45, 561],
  ]) {
    const full = vehicles(100, seed, false);
    const partial = vehicles(occupancy, seed, false);
    assert.equal(full.count, full.capacity);
    assert.equal(partial.count, Math.round((full.count * occupancy) / 100));
    for (const [name, l, t, r, b] of camps) {
      const origin = 2 * ((t - LOW) * side + l - LOW);
      const w = 2 * (r - l),
        h = 2 * (b - t);
      const west = l < 1300;
      const gx = west ? 904 : 1360;
      const gy = west ? 968 : name === 'Back 40' ? 1216 : 623;
      let available = 0,
        filled = 0;
      // Scan both axes away from the gate. Ignore aisles and spaces
      // between cars by considering only cells occupied at 100% fill.
      function scan(lines, step, len, stride, gate) {
        const start = Math.max(0, Math.min(gate, len));
        for (let j = 0; j < lines; j++)
          for (const dir of [-1, 1]) {
            let vacant = false;
            for (let i = dir > 0 ? start : start - 1; i >= 0 && i < len; i += dir) {
              const cell = origin + j * step + i * stride;
              if (!full.heights[cell]) continue;
              available++;
              if (!partial.heights[cell]) vacant = true;
              else {
                if (vacant) assert.fail(`${name} has a gap before cell ${cell} at ${occupancy}%`);
                filled++;
              }
            }
          }
      }
      scan(h, side, w, 1, 2 * (gx - l));
      scan(w, 1, h, side, 2 * (gy - t));
      if (name === 'Kilowatt' || name === 'Camp Bass') assert.ok(filled > 0 && filled === available, name);
      if (name === 'Camp AC') assert.ok(available > 0 && !filled, name);
      if (name === 'Good Life') assert.ok(filled > 0 && filled < available, name);
    }
  }
});

function flatSite(cars) {
  return {
    ground: new Float32Array(W * W),
    trees: new Uint8Array(W * W),
    density: new Float32Array(W * W),
    cars,
  };
}

test('Kilowatt journeys compare equal 108 m broadcasts down an aisle and across parked rows', () => {
  const site = flatSite(vehicles(85, settings.crowdSeed, false).heights);
  const [lane, rows] = ['lane', 'rows'].map((id) => {
    const { config, base, source, friend, dm } = setup(settings, id, site);
    const a = base.nodes[source],
      b = base.nodes[friend];
    assert.equal(dm, false);
    for (const p of [a, b]) {
      assert.equal(campAt(p.x, p.y), 'Kilowatt');
      assert.ok(p.moved && !p.beacon && !parked(site, p));
    }
    const link = pathLoss(site, config, a, b, []);
    assert.equal(link.d, 108);
    return { a, b, link };
  });
  assert.deepEqual(lane.a, rows.a);
  assert.equal(lane.a.y, lane.b.y);
  assert.equal(rows.a.x, rows.b.x);
  assert.equal(lane.link.body, rows.link.body);
  assert.equal(lane.link.roofs, 0);
  assert.equal(lane.link.vehicle, 0);
  assert.ok(rows.link.roofs > 1 && rows.link.vehicle > 0);
  assert.ok(Math.abs(lane.link.rssi - rows.link.rssi - rows.link.vehicle) < 1e-8);
});

test('the central venue shortcut still traces roofs along the west edge of Good Life Meadow', () => {
  const site = flatSite(vehicles(100, 2025, false).heights);
  const a = { x: 1364, y: 278 },
    b = { x: 1364, y: 328 };
  const samples = [];
  const link = pathLoss(site, config, a, b, samples);
  // A north-south link on grid boundaries samples each 0.75 m cell once.
  const column = Array.from(
    { length: 2 * (b.y - a.y) },
    (_, i) => site.cars[(2 * (a.y - LOW) + i) * 4 * W + 2 * (a.x - LOW)],
  );
  assert.ok(column.some(Boolean));
  assert.deepEqual(
    samples.map((p) => Math.round(10 * p.car)),
    column,
  );
  assert.ok(link.roofs > 0 && link.vehicle > 0);
});

test('a single low vehicle roof adds reciprocal loss at handheld height while raised masts clear it', () => {
  const side = 4 * W;
  const site = flatSite(new Uint8Array(side * side));
  const a = { x: 200, y: 800.25 },
    b = { x: 220, y: 800.25 };
  const c = { ...config, handheld: 1.22, mast: 5 };
  const clear = pathLoss(site, c, a, b, []);
  // One contiguous 1.8 m high car spanning three 0.75 m sample cells at mid-path.
  const mid = 2 * (800 - LOW) * side + 2 * (210 - LOW);
  site.cars.fill(18, mid - 1, mid + 2);
  const profile = [];
  const blocked = pathLoss(site, c, a, b, profile);
  assert.equal(profile.filter((p) => p.car > 0).length, 3);
  assert.equal(blocked.roofs, 1);
  assert.ok(blocked.blocked && !blocked.canReflect && blocked.vehicle > 0);
  assert.ok(blocked.rssi < clear.rssi);
  assert.ok(Math.abs(blocked.loss - pathLoss(site, c, b, a)) < 1e-8);
  const raised = pathLoss(site, c, { ...a, beacon: true }, { ...b, beacon: true }, []);
  assert.equal(raised.roofs, 0);
  assert.equal(raised.vehicle, 0);
});
