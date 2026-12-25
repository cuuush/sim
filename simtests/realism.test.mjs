import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { campAt } from '../web/camping.mjs';
import { messages, relocate, setup } from '../web/journeys.mjs';
import { simulate } from '../web/network.mjs';
import { densityOf, matrix, modem, pathLoss, readSite } from '../web/rf.mjs';
import { distribution, festivalDefaults, LOW, movement, parked, W } from '../web/scene.mjs';
import { adjustLinks, collectTerms, heightStudy, raiseRadios, sensitivity } from '../web/sensitivity.mjs';
import { vehicles } from '../web/vehicles.mjs';

const settings = { ...festivalDefaults, users: 10, attendees: 10000, beacons: 0 };
const grid = (name) =>
  gunzipSync(readFileSync(new URL('../web/data/' + name + '.bin.gz', import.meta.url))).buffer;
const site = {
  ...readSite(grid('site'), grid('canopy')),
  cars: vehicles(settings.occupancy, settings.crowdSeed, false).heights,
};
const close = (actual, expected, epsilon = 1e-7) =>
  assert.ok(Math.abs(actual - expected) < epsilon, `Expected ${actual} within ${epsilon} of ${expected}`);

test('only the two wearers are removed from crowd density, even at the map edge and rounded cell boundary', () => {
  for (const [x, y] of [
    [500, 400],
    [LOW, LOW],
    [81.9999997, 82],
  ]) {
    const a = { x, y, person: 0 },
      b = { x: x + 6, y, person: 1 };
    const wearers = [x, y, b.x, b.y];
    const through = (xy, from, to) =>
      pathLoss({ ...site, density: densityOf(Float32Array.from(xy)) }, settings, from, to, []);
    const alone = through(wearers, a, b);
    close(alone.crowd, 0);
    close(alone.body, 2 * settings.wear);

    // Keep one bystander in the same smoothed cell as the first radio.
    const other = [x + 0.5, y];
    const all = [...wearers, ...other];
    const expected = through(other, { x, y }, { x: b.x, y });
    assert.ok(expected.crowd > 0);
    close(through(all, a, b).loss, expected.loss);
    close(through(all, b, a).loss, expected.loss);
    // An anonymous map receiver has no entry to subtract at its location.
    assert.ok(through(all, a, { x: b.x, y }).crowd > expected.crowd);
  }
});

for (const users of [10, 1000]) {
  test(`story casting preserves ${users} distinct wearers and selects the intended camp and forest`, () => {
    const roles = {
      cars: [7, 7],
      back40: [7, 7],
      gate: [8, 2, 5, 4, 7],
      woods: [5, 2],
      jacket: [1, 7],
      return: [7, 1],
      exit: [0, 2],
    };
    let jacket;
    for (const [id, groups] of Object.entries(roles)) {
      const story = setup({ ...settings, users }, id, site);
      const { config, base, source, friend, dm, group } = story;
      const { people, nodes } = base;
      assert.equal(people.length, 2 * settings.attendees);
      assert.equal(nodes.length, users);
      assert.equal(new Set(nodes.map((p) => p.person)).size, users);
      for (const p of nodes) {
        assert.equal(people[2 * p.person], p.x);
        assert.equal(people[2 * p.person + 1], p.y);
        assert.ok(!parked(site, p));
      }
      assert.equal(config.probeText, messages[id]);
      assert.equal(dm, id !== 'gate');
      const ids = [source, ...(dm ? [friend] : group)];
      assert.equal(new Set(ids).size, groups.length);
      assert.deepEqual(
        ids.map((i) => nodes[i].group),
        groups,
      );
      for (const i of ids) {
        const p = nodes[i];
        if (p.group === 7)
          assert.equal(campAt(p.x, p.y), id === 'back40' && i === source ? 'Back 40' : 'Kilowatt');
      }
      if (id === 'woods') {
        const p = nodes[source];
        assert.ok(site.canopy[(Math.floor(p.y) - LOW) * 2 * W + Math.floor(p.x) - LOW]);
      }
      if (id === 'jacket') jacket = story;
      if (id === 'return') {
        assert.deepEqual([source, friend], [jacket.friend, jacket.source]);
        assert.deepEqual(base, jacket.base);
      }
    }
  });
}

test('Ranch departure moves only that audience and draws first-minute texts from its unpinned radios', () => {
  const { config: c, base, source, friend } = setup({ ...settings, users: 40, traffic: 0 }, 'exit', site);
  const pinned = base.nodes.findIndex((p, i) => p.group === 0 && i !== source);
  relocate(base, pinned, { x: 1194, y: 786 }, 'Staying here');
  const moving = (p) => p.group === 0 && !p.moved;
  const after = movement(base, c, 60);
  const end = distribution(c, false)[0] * 2;
  assert.deepEqual(after.people.subarray(end), base.people.subarray(end));
  for (const [i, p] of base.nodes.entries()) {
    const q = after.nodes[i];
    if (moving(p)) {
      assert.notEqual(q.x, p.x);
      close(Math.hypot(q.fx, q.fy), 1);
    } else assert.deepEqual(q, p);
    assert.equal(after.people[2 * p.person], q.x);
    assert.equal(after.people[2 * p.person + 1], q.y);
  }
  const scans = [0, 60, 120, 180, 240].map((t) => {
    const { people, nodes } = movement(base, c, t);
    return { nodes, loss: matrix({ ...site, density: densityOf(people) }, c, nodes) };
  });
  const result = simulate(c, scans, source, friend, true, true);
  const texts = result.load.messages;
  assert.equal(texts.length, Math.round((base.nodes.filter(moving).length - 1) / 5));
  assert.ok(texts.length > 0);
  assert.equal(new Set(texts.map((m) => m.from)).size, texts.length);
  for (const { from, born, kind } of texts) {
    assert.ok(moving(base.nodes[from]) && from !== source);
    assert.ok(born >= 0 && born < 60);
    assert.equal(kind, 'text');
  }
  assert.deepEqual(simulate(c, scans, source, friend, true, true, true).load.messages, []);
});

// Two directions in Kilowatt and one long link into Sherwood Forest.
const c = { ...settings, users: 4, bodies: 0.7, probeText: messages.cars, packetSize: 30, hops: 0 };
const nodes = [
  [765, 1074],
  [765, 1146],
  [837, 1074],
  [1297, 618],
].map(([x, y], person) => ({ x, y, person, fx: 1, fy: 0 }));
const people = nodes.flatMap((p) => [p.x, p.y]);
for (let y = 1080; y < 1130; y += 0.5) people.push(765, y);
const terrain = { ...site, density: densityOf(people) };

function scan() {
  const terms = collectTerms(c.users);
  return { terrain, nodes, terms, loss: matrix(terrain, c, nodes, null, terms.record) };
}

// A delta applied to a rounded Float32 value may differ by one final bit.
function checkMatrix(actual, expected) {
  assert.equal(actual.length, expected.length);
  for (const [i, value] of expected.entries()) {
    if (value === Infinity) assert.equal(actual[i], Infinity);
    else close(actual[i], value, 2e-5);
  }
}

test('raising either end preserves seeded shadow and unrelated links, including when both ends change', () => {
  const rows = heightStudy(terrain, c, nodes[0], nodes[1]);
  assert.deepEqual(
    rows.map(({ ha, hb }) => [ha, hb]),
    [
      [c.handheld, c.handheld],
      [2.1, c.handheld],
      [2.1, 2.1],
    ],
  );
  assert.ok(rows[0].roofs > 0 && rows[2].roofs === 0);
  assert.ok(rows[0].vehicle > rows[2].vehicle);
  assert.equal(heightStudy(terrain, { ...c, handheld: 2.2 }, nodes[0], nodes[1]).length, 1);
  const original = scan();
  for (const ids of [[0], [1], [0, 1]]) {
    const [raised] = raiseRadios([original], c, ids);
    const expected = nodes.map((p, i) => (ids.includes(i) ? { ...p, radioHeight: 2.1 } : p));
    assert.deepEqual(raised.nodes, expected);
    checkMatrix(raised.loss, matrix(terrain, c, expected));
    assert.equal(raised.loss[2 * c.users + 3], original.loss[2 * c.users + 3]);
  }
  assert.ok(nodes.every((p) => p.radioHeight === undefined));
  assert.deepEqual(original.loss, matrix(terrain, c, nodes));
});

test('packed exposure adjustments match retracing every path with the same radio shadow', () => {
  const original = scan();
  const cases = [
    [{ wear: 3 }, { ...c, wear: 3 }, terrain],
    [{ crowdCap: 20 }, { ...c, crowdCap: 20 }, terrain],
    [{ trees: 0.75 }, { ...c, forest: c.forest * 0.75 }, terrain],
    [{ roofs: false }, c, { ...terrain, cars: new Uint8Array(site.cars.length) }],
  ];
  for (const [change, config, map] of cases) {
    const [adjusted] = adjustLinks([original], c, change);
    const expected = matrix(map, config, nodes);
    assert.notDeepEqual(expected, original.loss);
    checkMatrix(adjusted.loss, expected);
  }
  assert.deepEqual(original.loss, matrix(terrain, c, nodes));
});

test('paired comparisons retain all eight sends, intended recipients and actual UTF-8 frame airtime', () => {
  for (const dm of [true, false]) {
    const source = 0,
      friend = dm ? 1 : -1,
      audience = dm ? [1] : [1, 3];
    const args = { c, source, friend, dm, audience, isolated: true };
    const initial = scan();
    delete initial.terms; // Exercise deferred collection used for uncached comparisons.
    const result = simulate(c, [initial], source, friend, dm, false, true);
    assert.deepEqual(
      result.trials.map((t) => t.at),
      [10, 40, 70, 100, 130, 160, 190, 220],
    );
    const bytes = 22 + Buffer.byteLength(c.probeText) + (dm ? 12 : 0);
    for (const { events } of result.trials) {
      assert.equal(events[0].from, source);
      close(events[0].end - events[0].t, modem(c).air(bytes));
      assert.equal(events.length, dm ? 3 : 1);
      if (dm) {
        close(events[1].end - events[1].t, modem(c).air(39));
        assert.equal(events[2].receipt, true);
        assert.equal(events[2].wave, 0);
        close(events[2].end - events[2].t, modem(c).air(39));
      }
    }
    const rows = [...sensitivity(args, [initial], result)].filter((r) => r.label);
    assert.deepEqual(initial.terms.values, scan().terms.values);
    assert.ok(rows.length >= 6);
    for (const row of rows) {
      assert.equal(row.count, 8);
      assert.equal(row.total, audience.length * 8);
    }
    assert.equal(rows[0].received, 8);
    assert.equal(rows[0].complete, dm ? 8 : 0);
    assert.equal(rows[0].acks, dm ? 8 : 0);
  }
});
