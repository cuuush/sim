// Explain the sixth request on layout 74. Trace one decision in memory.
// node scripts/radio_failure.mjs > out/radio-failure.json
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { siteData } from './radio_audit.mjs';
import { setup } from '../web/journeys.mjs';
import { simulate } from '../web/network.mjs';
import { matrix, modem, densityOf, txPower } from '../web/rf.mjs';
import { siteCandidate } from '../web/planning.mjs';
import { festivalDefaults } from '../web/scene.mjs';
import { vehicles } from '../web/vehicles.mjs';

const seed = 74,
  crowdSeed = 2053;
const site = siteData();
site.cars = vehicles(festivalDefaults.occupancy, crowdSeed, false).heights;
const { config: c, base, source, friend } = setup({ ...festivalDefaults, seed, crowdSeed }, 'back40', site);
const terrain = { ...site, density: densityOf(base.people) };
const baseLoss = matrix(terrain, c, base.nodes);
const back = siteCandidate(site, { x: 1455, y: 1230 });
const extra = base.nodes.length;
assert.deepEqual([source + 1, friend + 1, extra + 1], [276, 270, 506]);

// Skip one precisely identified call in the intervention. The simulation
// keeps all other duplicate state and draws. Subsequent events may diverge.
const web = new URL('../web/', import.meta.url);
const original = readFileSync(new URL('network.mjs', web), 'utf8');
const marker = 'cancel(p, i, now);';
assert.equal(original.split(marker).length, 2);
const modified = original.replaceAll("from './", "from '" + web.href).replace(
  marker,
  `
   const release = p.kind === 'probe' && p.born === 160 && i === 505 &&
    from === 262 && p.channel.queues[i].some(e => e.p === p) &&
    c.onDuplicate(now, level);
   if (!release) cancel(p, i, now);`,
);
const { simulate: experiment } = await import(
  'data:text/javascript;base64,' + Buffer.from(modified).toString('base64')
);
const cases = [];
for (const height of [0, 3, 5]) {
  const nodes = base.nodes.concat({ ...back, radioHeight: height || 5 });
  const loss = matrix(terrain, c, nodes, baseLoss);
  const settings = { ...c, beacons: nodes.length - c.users, offlineBeacons: height ? [] : [extra] };
  const dbm = (a, b) => txPower(settings, nodes[a]) - loss[a * nodes.length + b];
  const args = [[{ nodes, loss }], source, friend, true];
  const control = simulate(settings, ...args);
  let before;
  for (const skip of height === 5 ? [false, true] : [false]) {
    const duplicate = [];
    const onDuplicate = (t, level) => {
      duplicate.push({
        from: 263,
        to: 506,
        time_s: t - 160,
        atBeaconDbm: level,
        atFriendDbm: dbm(262, friend),
      });
      return skip;
    };
    const r = experiment({ ...settings, onDuplicate }, ...args);
    if (!skip) assert.deepEqual(r, control);
    if (height === 5) assert.equal(duplicate.length, 1);
    const trial = r.trials[5];
    assert.equal(trial.at, 160);
    if (!skip) before = trial;
    else {
      const prefix = (t) => t.events.filter((e) => e.end <= duplicate[0].time_s + 1e-8);
      assert.deepEqual(prefix(trial), prefix(before));
      assert.equal(before.route.length, 0);
      assert.equal(before.forward[extra].reason, 'suppressed');
      assert.equal(trial.route[1].from, extra);
    }
    const deliveries = r.trials.map((t) => (t.reply.length ? 'A' : t.route.length ? 'H' : '-')).join('');
    const f = trial.forward[friend],
      b = trial.forward[extra];
    cases.push({
      height_m: height,
      skipCancel: skip,
      deliveries,
      beaconToFriendDbm: height ? dbm(extra, friend) : null,
      beaconStatus: b.reason,
      beaconReceived_s: b.at,
      friendStatus: f.reason,
      bestAtFriendDbm: f.best,
      duplicate,
      route: trial.route.map((q) => ({ from: q.from + 1, to: q.to + 1, dbm: q.dbm, received_s: q.t })),
      missed: r.trials
        .filter((t) => !t.route.length)
        .map((t) => ({
          time_s: t.at,
          beacon: t.forward[extra].reason,
          friend: t.forward[friend].reason,
          bestDbm: t.forward[friend].best,
        })),
    });
  }
}
console.log(
  JSON.stringify(
    {
      seed,
      crowdSeed,
      source: source + 1,
      friend: friend + 1,
      extra: extra + 1,
      thresholdDbm: modem(c).threshold,
      send_s: 160,
      cases,
    },
    null,
    2,
  ),
);
