import { test } from 'node:test';
import assert from 'node:assert/strict';
import { squadRosters, channelKeys, trafficGroups } from '../web/forwarding.mjs';
import { webDefaults as c } from '../web/scene.mjs';
import { messageRate, textShares, peer } from '../web/traffic-mix.mjs';
import { settingsStore } from '../web/settings.mjs';
import { mixedAssumptions } from '../web/load-controls.mjs';

test('all 500 handhelds are active squad members, with independent private position consent', () => {
  assert.equal(c.squadShare, 100);
  assert.equal(messageRate(c), 400);
  assert.equal(messageRate({ ...c, privatePositionShare: 0 }), 400);
  assert.equal(messageRate({ ...c, users: 250 }), 200);
  assert.equal(messageRate({ ...c, messagesPerHour: 77 }), 77);
  assert.equal(textShares(c).group, 0.5);
  const groups = squadRosters(c);
  assert.deepEqual(groups, squadRosters({ ...c, privatePositionShare: 0, preset: 'MediumFast' }));
  assert.notDeepEqual(groups, squadRosters({ ...c, seed: c.seed + 1 }));
  assert.deepEqual(squadRosters({ ...c, variedSquads: false }), trafficGroups(500, 5, c.seed));
  assert.deepEqual(squadRosters({ ...c, chatSize: 8 }), trafficGroups(500, 8, c.seed));
  assert.match(mixedAssumptions(c), /154 squads of 2–13 · 100% active/);
});

test('the attendee distribution is weighted by people, and the remainder never leaves a singleton', () => {
  const counts = new Map();
  let total = 0;
  for (let users = 2; users <= 1000; users++) {
    const groups = squadRosters({ ...c, users, seed: users });
    const members = groups.flat();
    assert.equal(members.length, users);
    assert.equal(new Set(members).size, users);
    for (const ids of groups) {
      assert.ok(ids.length >= 2 && ids.length <= 13);
      total += ids.length;
      counts.set(ids.length, (counts.get(ids.length) ?? 0) + ids.length);
    }
  }
  for (const [size, pct] of [[2,34],[3,13],[4,20],[5,7],[6,8],[7,3],[8,4],[9,1],[13,7]])
    assert.ok(Math.abs(counts.get(size) / total - pct / 97) < 0.01);
});

test('selecting the existing squad preserves DM peers, disjoint keys and exclusion of masts', () => {
  const n = c.users + c.beacons;
  const initial = channelKeys(c, n, 0, false);
  const probeGroup = initial.squads[0].ids.filter(id => id !== 0);
  const after = channelKeys({ ...c, probeGroup }, n, 0, true);
  assert.equal(after.squads[0], after.probe);
  for (const [id, key] of after.squads.entries()) {
    assert.deepEqual(key.ids, initial.squads[id].ids);
    assert.ok(key.ids.includes(id) && key.targets > 0);
    assert.ok(!key.members.slice(c.users).some(Boolean));
    assert.equal(key.targets, key.ids.length - 1);
    const dest = peer(c.users, id, 0.38, key.ids);
    assert.ok(id !== dest && key === after.squads[dest]);
  }
  // The custom group takes all but one of an existing group. The lone
  // member can still talk to someone without reading the edited group.
  const edited = channelKeys({ ...c, probeGroup: probeGroup.slice(1) }, n, 0, true);
  assert.ok(!edited.probe.members[probeGroup[0]]);
  for (const key of edited.squads) {
    assert.ok(key.targets > 0);
    for (const id of key.ids) assert.equal(key, edited.squads[id]);
  }
});

test('named presets retain their historical assumptions, while an old autosave inherits new defaults', () => {
  const { variedSquads, ...old } = c;
  old.squadShare = 65;
  const values = new Map();
  const tab = () => settingsStore(new URLSearchParams(), () => ({ getItem: k => values.get(k) }));
  const resume = settings => {
    values.set('forest-mesh.current.v1', JSON.stringify({ settings }));
    return tab().current?.settings;
  };
  values.set('forest-mesh.presets.v1', JSON.stringify([{ name: 'Old', settings: old }]));
  assert.equal(tab().list()[0].settings.variedSquads, false);
  assert.equal(tab().list()[0].settings.squadShare, 65);
  assert.equal(resume(old).variedSquads, true);
  assert.equal(resume(old).squadShare, 100);
  assert.equal(resume({ ...old, squadShare: 20 }).squadShare, 20);
  assert.equal(resume({ ...old, variedSquads: false }).squadShare, 65);
  assert.equal(resume({ ...old, variedSquads: 'yes' }), undefined);
});
