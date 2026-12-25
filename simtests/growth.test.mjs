import test from 'node:test';
import assert from 'node:assert/strict';
import { grow } from '../web/growth.mjs';
import { relocate, setup } from '../web/journeys.mjs';
import { distribution, festivalDefaults, festivalScenarios, generate, movement } from '../web/scene.mjs';

function checkOwners(base, c) {
  const owners = base.nodes.slice(0, c.users);
  assert.equal(new Set(owners.map((p) => p.person)).size, c.users);
  assert.equal(base.nodes.length, c.users + c.beacons);
  assert.ok(base.nodes.slice(c.users).every((p) => p.beacon));
  const counts = Array(9).fill(0);
  for (const p of owners) {
    assert.ok(!p.beacon);
    assert.equal(Math.fround(p.x), base.people[2 * p.person]);
    assert.equal(Math.fround(p.y), base.people[2 * p.person + 1]);
    counts[p.group]++;
  }
  assert.deepEqual(counts, distribution(c));
}

test('500 → 800 adds existing attendees without moving any original phone or camp mast', () => {
  const c = festivalDefaults;
  const original = generate(c);
  const before = structuredClone(original);
  const large = grow(original, c, null, 800);
  const next = { ...c, users: 800 };
  checkOwners(large, next);
  assert.deepEqual(original, before);
  assert.equal(large.people, original.people);
  for (let i = 0; i < c.users; i++) assert.equal(large.nodes[i], original.nodes[i]);
  for (let i = 0; i < c.beacons; i++) assert.equal(large.nodes[800 + i], original.nodes[500 + i]);
  const walk = movement(large, next, 180);
  checkOwners(walk, next);
  assert.deepEqual(walk.nodes.slice(0, 500), movement(original, c, 180).nodes.slice(0, 500));
  const restored = grow(large, next, null, 500);
  assert.deepEqual(restored, before);
  assert.deepEqual(grow(restored, c, null, 800), large);
});

test('downsizing keeps each audience represented and restores a previous stop with no beacons', () => {
  const c = { ...festivalDefaults, ...festivalScenarios.day, scene: 'day', attendees: 10000, beacons: 0 };
  const original = generate(c);
  const small = grow(original, { ...c, users: 100 }, null, 100);
  checkOwners(small, { ...c, users: 100 });
  assert.ok(small.nodes.every((node) => original.nodes.includes(node)));
  const restored = grow(small, c, null, 500);
  for (let i = 0; i < 500; i++) assert.equal(restored.nodes[i], original.nodes[i]);
  for (const invalid of [0, -1, 7.5, 10001]) {
    assert.throws(() => grow(original, c, null, invalid), RangeError);
  }
});

test('manual locations, mast edits and the departing stage survive both directions', () => {
  const c = { ...festivalDefaults, attendees: 10000 };
  const original = generate(c);
  original.departingStage = 0;
  const point = { x: 765.123456789, y: 1074.987654321 };
  relocate(original, 499, point, 'My relocated radio');
  relocate(original, 500, { x: 333, y: 820 }, 'Overdrive');
  const phone = original.nodes[499],
    mast = original.nodes[500];
  const small = grow(original, c, null, 100);
  const large = grow(small, { ...c, users: 100 }, null, 800);
  for (const base of [small, large]) {
    assert.equal(base.departingStage, 0);
    assert.ok(base.nodes.includes(phone));
    assert.equal(base.nodes.at(-c.beacons), mast);
    assert.equal(phone.x, point.x);
    assert.equal(phone.y, point.y);
    assert.deepEqual([mast.x, mast.y], [333, 820]);
  }
});

test('the lone camper stays at Camp AC even when the original last index disappears', () => {
  const c = { ...festivalDefaults, scene: 'solo', attendees: 10000 };
  let base = generate(c);
  const camper = base.nodes[c.users - 1];
  for (const users of [50, 800, 10, 500]) {
    base = grow(base, c, null, users);
    checkOwners(base, { ...c, users });
    assert.deepEqual(
      base.nodes.filter((p) => p.camper),
      [camper],
    );
    assert.equal(camper.name, 'Camp AC');
  }
});

test('a cast group stays together through alternate slider stops, including its original tiny roster', () => {
  for (const users of [10, 500]) {
    const { config, base, source, group } = setup({ ...festivalDefaults, attendees: 10000, users }, 'gate');
    const actors = [source, ...group].map((i) => base.nodes[i]);
    const before = structuredClone(actors);
    const stops = users === 10 ? [50, 500, 150, 10] : [10, 20, 100, 500];
    let current = base;
    for (const n of stops) {
      current = grow(current, config, null, n, actors);
      assert.ok(actors.every((p) => current.nodes.includes(p)));
      assert.deepEqual(actors, before);
      const roster = current.nodes.slice(0, n);
      assert.equal(new Set(roster.map((p) => p.person)).size, n);
      assert.equal(new Set(roster.map((p) => p.radioId)).size, n);
      if (n === 10) {
        // The 10-radio afternoon split gives Honeycomb zero slots, but
        // the scenario needs one. Borrow from the most represented area.
        const expected = distribution({ ...config, users: n });
        expected[5]++;
        expected[7]--;
        assert.deepEqual(
          expected,
          expected.map((_, g) => roster.filter((p) => p.group === g).length),
        );
      } else checkOwners(current, { ...config, users: n });
    }
    assert.ok(current.nodes.every((p, i) => p === base.nodes[i]));
  }
});

test('a newly selected actor outranks an incompatible saved roster and unrelated manual placements', () => {
  const c = { ...festivalDefaults, attendees: 10000 };
  const { base, friend, source } = setup(c, 'exit');
  const cast = [base.nodes[source], base.nodes[friend]];
  const small = grow(base, c, null, 10, cast);
  const restored = grow(small, c, null, 500, cast);
  const extra = restored.nodes.find((p) => p.group === 1 && !small.nodes.includes(p));
  const keep = [...cast, extra];
  for (const p of restored.nodes.slice(0, 12)) p.moved = true;
  const changed = grow(restored, c, null, 10, keep);
  assert.equal(changed.departingStage, 0);
  assert.ok(keep.every((p) => changed.nodes.includes(p)));
  assert.ok(changed.nodes.slice(0, 10).every((p) => p.moved || keep.includes(p)));
  assert.ok(grow(changed, c, null, 500, keep).nodes.every((p, i) => p === base.nodes[i]));
  assert.throws(() => grow(restored, c, null, 2, keep), RangeError);
  assert.throws(() => grow(restored, c, null, 10, [restored.nodes[500]]), RangeError);
});
