// node scripts/festival_delivery.mjs
// Paired static-night test, sharing the traffic study's demand and the
// deployment study's two alternative sixth sites. No search across positions.
// Every "All cards" row includes the area rows for one run. Targets and RF
// opportunities belong to the receiver's starting area. Requests, waits and
// whole-group success belong to the sender's area. Relays count transmissions
// by location, including camp clients. Busy time uses handhelds only.
// The four-minute TX/busy window and one-minute drain for messages match
// festival_study.mjs. Recompute contention each time. Adding a transmitter
// can change which radio draws the next backoff slot.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { grid, siteData } from './radio_audit.mjs';
import { festivalDefaults as defaults, festivalScenarios, generate, parked } from '../web/scene.mjs';
import { campAt } from '../web/camping.mjs';
import { vehicles } from '../web/vehicles.mjs';
import { densityOf, modem, shadowSlots, txPower } from '../web/rf.mjs';
import { siteTag, snapshot, unpackPaths } from '../web/paths.mjs';
import { simulate } from '../web/network.mjs';
import { cohort } from '../web/traffic-results.mjs';
import { measureLoad } from '../web/load-controls.mjs';

const site = siteData();
const rows = [];
const fixed = { name: 'Sherwood Tent Only', x: 1376, y: 394 };
const pct = (a, b) => (b ? (100 * a) / b : null);
const quantile = (values, q) => values.sort((a, b) => a - b)[Math.floor((values.length - 1) * q)] ?? null;
const format = (value) => {
  if (value == null) return '';
  if (typeof value !== 'number') {
    assert(!/[,\r\n]/.test(value));
    return value;
  }
  assert(Number.isFinite(value));
  return String(+value.toFixed(5));
};

// Cross-check each baseline against the complete festival study.
function baseline(seed) {
  const [header, ...lines] = readFileSync('out/festival-traffic.csv', 'utf8').trim().split(/\r?\n/);
  const found = lines.filter((line) => line.startsWith(seed + ',night,MediumFast,500,3,5,'));
  assert.equal(found.length, 1);
  const data = found[0].split(',');
  return Object.fromEntries(header.split(',').map((key, i) => [key, data[i]]));
}

// Reconstruct each card's union of detectable intervals, including frames
// already on air at t=0. This is occupancy, independent of capture or keys.
function localStats(c, frame, run) {
  const { nodes, loss } = frame,
    n = nodes.length;
  const end = run.load.series.length;
  const tail = new Float64Array(c.users),
    busy = new Float64Array(c.users);
  const relays = new Uint32Array(n),
    tx = new Uint32Array(n);
  const budget = nodes.map((p) => txPower(c, p) - modem(c).threshold);
  for (const event of [...run.load.entering, ...run.load.transmissions]) {
    const { from, t, wave } = event;
    if (t >= 0) {
      tx[from]++;
      if (wave) relays[from]++;
    }
    const finish = Math.min(end, event.end);
    for (let i = 0; i < c.users; i++) {
      if (i !== from && loss[from * n + i] > budget[from]) continue;
      busy[i] += Math.max(0, finish - Math.max(t, tail[i]));
      tail[i] = Math.max(tail[i], finish);
    }
  }
  return { busy: busy.map((v) => (100 * v) / end), relays, tx };
}

function summarize(c, frame, run, reference) {
  const { nodes } = frame;
  const data = localStats(c, frame, run);
  const areas = new Map();
  function get(name) {
    if (!areas.has(name))
      areas.set(name, {
        cards: 0,
        masts: 0,
        requests: 0,
        all_received: 0,
        waits: [],
        targets: 0,
        delivered: 0,
        gained: 0,
        lost: 0,
        rf_targets: 0,
        rf_heard: 0,
        tx: 0,
        relays: 0,
        busy: [],
      });
    return areas.get(name);
  }
  const all = get('All cards');
  const byRadio = nodes.map((p, i) => {
    const local = get(p.name);
    for (const a of [all, local]) {
      if (i < c.users) {
        a.cards++;
        a.busy.push(data.busy[i]);
      } else a.masts++;
      a.tx += data.tx[i];
      a.relays += data.relays[i];
    }
    return local;
  });
  const requests = cohort(run.load.messages);
  assert.equal(requests.length, 125);
  for (const [k, msg] of requests.entries()) {
    assert(msg.burst && msg.private && msg.targets === 4);
    for (const a of [all, byRadio[msg.from]]) {
      a.requests++;
      a.all_received += Number(msg.reached === msg.targets);
      if (msg.start != null) a.waits.push(msg.start - msg.born);
    }
    for (const i of msg.recipientIds) {
      const hit = !!msg.decoded[i],
        was = !!reference[k].decoded[i];
      for (const a of [all, byRadio[i]]) {
        a.targets++;
        a.delivered += Number(hit);
        a.gained += Number(hit && !was);
        a.lost += Number(was && !hit);
      }
    }
    for (let i = 0; i < c.users; i++)
      if (i !== msg.from) {
        for (const a of [all, byRadio[i]]) {
          a.rf_targets++;
          a.rf_heard += Number(!!msg.decoded[i]);
        }
      }
  }
  return [...areas].map(([area, a]) => {
    const { waits, busy, ...rest } = a;
    return {
      area,
      ...rest,
      delivery_pct: pct(a.delivered, a.targets),
      rf_pct: pct(a.rf_heard, a.rf_targets),
      all_received_pct: pct(a.all_received, a.requests),
      started: waits.length,
      within_60s: waits.filter((w) => w <= 60).length,
      wait50_s: quantile(waits, 0.5),
      wait95_s: quantile(waits, 0.95),
      busy_median_pct: quantile(busy, 0.5),
      busy95_pct: quantile(busy, 0.95),
    };
  });
}

for (let seed = 42; seed <= 46; seed++) {
  const crowdSeed = defaults.crowdSeed + seed - 42;
  site.cars = vehicles(defaults.occupancy, crowdSeed, false).heights;
  site.tag = siteTag(site);
  const settings = {
    ...defaults,
    ...festivalScenarios.night,
    scene: 'night',
    seed,
    crowdSeed,
    users: 500,
    beacons: 5,
    mast: 3,
    preset: 'MediumFast',
    hops: 3,
    move: false,
    burst: 25,
    burstWindow: 60,
    chatSize: 5,
    omitProbes: true,
    collectText: true,
  };
  const stock = generate(settings, site);
  const six = generate({ ...settings, beacons: 6 }, site);
  assert.deepEqual(stock.nodes, six.nodes.slice(0, -1));
  assert.deepEqual(stock.people, six.people);
  const random = six.nodes.at(-1);
  const terrain = { ...site, density: densityOf(stock.people) };
  const cache = seed === 42 ? unpackPaths(grid('paths')) : null;
  const expected = baseline(seed);
  let initial, demand, reference;
  for (const [plan, extra] of [
    ['stock', null],
    ['sherwood', { ...random, ...fixed }],
    ['random', random],
  ]) {
    const c = { ...settings, beacons: extra ? 6 : 5 };
    const nodes = extra ? [...stock.nodes, extra] : stock.nodes;
    if (extra) {
      assert(!parked(site, extra));
      assert.equal(campAt(extra.x, extra.y), extra.name);
      assert.equal(shadowSlots(nodes).at(-1), 505);
    }
    const frame = snapshot(terrain, c, nodes, initial, cache);
    if (cache) assert.equal(frame.tag, cache.tag);
    initial ??= frame;
    for (let i = 0; i < stock.nodes.length; i++) {
      const width = stock.nodes.length;
      assert.deepEqual(
        frame.loss.subarray(i * nodes.length, i * nodes.length + width),
        initial.loss.subarray(i * width, (i + 1) * width),
      );
    }
    frame.movementBase = { ...stock, nodes };
    const run = simulate(c, [frame], 0, -1, false, true);
    assert.equal(run.probes, 0);
    const schedule = run.load.messages.map((m) => [m.kind, m.born, m.from, m.to, m.burst, m.recipientIds]);
    demand ??= schedule;
    assert.deepEqual(schedule, demand);
    const list = cohort(run.load.messages);
    reference ??= list;
    const table = summarize(c, frame, run, reference);
    const r = measureLoad(c, run);
    const totals = table[0];
    const checks = {
      requests: r.attempted,
      started: r.started,
      targets: r.targets,
      delivered: r.delivered,
      delivery_pct: r.reach,
      all_received: r.allReceived,
      rf_pct: r.rfReach,
      within_60s: r.within,
      wait95_s: r.p95,
      busy_median_pct: r.busy,
      busy95_pct: run.busy95,
      tx: run.attempts,
      relays: run.relays,
    };
    for (const [k, v] of Object.entries(checks)) assert.equal(format(totals[k]), format(v), k);
    if (!extra) {
      Object.assign(checks, {
        surge_starts_1s: list.filter((m) => m.start != null && m.start < 121).length,
        surge_starts_60s: list.filter((m) => m.start != null && m.start < 180).length,
        position_held: r.held,
        position_due: r.due,
        position_starts: r.sent,
        dm: run.dm,
        dm_hits: run.dmHits,
        dm_acks: run.ack,
        queue_drops: run.queueDrops,
      });
      for (const { name, busy } of run.load.monitors) {
        const key = name.toLowerCase().replaceAll(' ', '_');
        checks[key + '_peak_pct'] = Math.max(...busy);
        checks[key + '_peak_end_s'] = busy.indexOf(checks[key + '_peak_pct']) + 1;
      }
      for (const [k, v] of Object.entries(checks)) assert.equal(format(v), expected[k], seed + ' ' + k);
    }
    const meta = {
      seed,
      crowd_seed: crowdSeed,
      scenario: 'night',
      preset: c.preset,
      users: c.users,
      hops: c.hops,
      chat_size: c.chatSize,
      plan,
      mast_height_m: c.mast,
      sixth_site: extra?.name,
      sixth_x: extra?.x,
      sixth_y: extra?.y,
    };
    for (const row of table) rows.push({ ...meta, ...row });
    console.error(seed, plan, r.delivered, r.allReceived, r.busy.toFixed(2), run.relays);
  }
}
const fields = Object.keys(rows[0]);
writeFileSync(
  'out/festival-delivery.csv',
  [fields.join(','), ...rows.map((r) => fields.map((f) => format(r[f])).join(','))].join('\n') + '\n',
);
