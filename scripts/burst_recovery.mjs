// node scripts/burst_recovery.mjs mixed > out/receivers/burst-mixed.csv
// Each row contains starts and requests in the preceding minute, then
// instantaneous queue and radio readings at the end of that minute.
import assert from 'node:assert/strict';
import { siteData, grid } from './radio_audit.mjs';
import { webDefaults, festivalScenarios, generate, stages, distance } from '../web/scene.mjs';
import { siteTag, unpackPaths, snapshot } from '../web/paths.mjs';
import { densityOf } from '../web/rf.mjs';
import { auditContinuous, forecastNetwork } from '../web/network.mjs';
import { firmwareConfig } from '../web/firmware.mjs';
import { channelMix } from '../web/live-charts.mjs';
import { maxHourly } from '../web/traffic-mix.mjs';

const [name = 'mixed', minutes = '62', seed = '42'] = process.argv.slice(2);
const rates = { mixed: maxHourly, history128: maxHourly, history512: maxHourly,
  none: 0, moderate: 2400, groups: maxHourly, stock: maxHourly, twoHops: maxHourly,
  noGPS: maxHourly, idleNoGPS: 0, baseline: 400 };
assert.ok(Object.hasOwn(rates, name));
const site = siteData();
site.tag = siteTag(site);
const config = firmwareConfig({ ...webDefaults, ...festivalScenarios.day, scene:'day', seed:+seed,
  attendees:50000, users:500, beacons:10, move:false, burst:0, campListeners:true,
  messagesPerHour:null, textMix:null, efExperiment:false }, name === 'stock' ? 'stock' : 'ef27');
if (name === 'twoHops') config.hops = 2;
if (name === 'noGPS' || name === 'idleNoGPS') {
  config.privatePositionShare = 0;
  config.forestPositions = false;
}
const { people, nodes } = generate(config, site);
const scan = snapshot({ ...site, density:densityOf(people) }, config, nodes, null, unpackPaths(grid('2026/afternoon')));
const type = p => p.text ? p.pki ? 'dm' : p.group ? 'group' : 'public' :
  p.kind === 'position' || p.kind === 'privateFix' ? 'gps' : ['reply','ack','receipt'].includes(p.kind) ? 'ack' : 'other';
const kinds = ['dm','group','public','gps','ack','other'];
const empty = () => Object.fromEntries(kinds.map(k => [k,0]));
const round = n => +n.toFixed(3);
const sent = new WeakMap();
const requested = [];
let row, dmIds, queue;
const study = {
  // Offline sensitivity test only. EF27 uses 32 slots. A larger FIFO
  // changes duplicate memory, never hop limits, retries or queue capacity.
  ...(name.startsWith('history') && { historySize: Number(name.slice(7)) }),
  onRequest(message) {
    if (message.born >= 0 && message.born < 120) requested.push(message);
  },
  onService(from, e, q, t) {
    const { p, wave } = e;
    const k = type(p);
    const isDM = k === 'dm' && wave;
    let repeated = false;
    if (isDM) {
      if (!sent.has(p)) sent.set(p, new Set());
      repeated = sent.get(p).has(from);
      sent.get(p).add(from);
    }
    if (t < 0) return;
    row.tx++;
    if (wave) row.relays++;
    if (p.born >= 0 && p.born < 120 && p.text) row.burst_tx++;
    if (isDM) {
      dmIds.add(p);
      row.dm_relays++;
      if (e.branch?.opaqueCause === 'expired') row.dm_expired++;
      if (repeated) row.dm_repeat_radio++;
      if (p.hits) row.dm_after_delivery++;
      if (p.confirmed) row.dm_after_ack++;
      if (p.born < 120) row.dm_pre_stop++;
      row.dm_wait_max = Math.max(row.dm_wait_max, round(t - e.queuedAt));
    } else if (k === 'dm') {
      if (p.tries) row.dm_retry++;
      else row.dm_first++;
    }
  },
  onQueues(t, queues) {
    if (!t || t % 60) return;
    queue = empty();
    for (const q of queues) for (const {p} of q) queue[type(p)]++;
  },
};
const start = { messagesPerHour: rates[name] };
if (name === 'groups') start.textMix = { public:0, group:100, dm:0 };
const stop = { messagesPerHour:0 };
// Fork each public message independently, changing the selected sender
// after the live run began. Keep its original background squad assignments.
if (process.argv.includes('--probe')) {
  assert.ok(['mixed','none','twoHops'].includes(name));
  const area = stages.findIndex(s => s.name === 'Sherwood Court');
  const [x, y] = stages[area].front;
  const sender = nodes.slice(0,config.users).filter(p => p.group === area)
    .sort((a,b) => distance(a, {x,y}) - distance(b, {x,y}))[0];
  const source = nodes.indexOf(sender);
  assert.ok(source >= 0);
  const edits = [{at:0,patch:start}, {at:120,patch:stop}];
  console.log('case,seed,node,minute,sherwood_pct,sender_pct,network_waiting,source_waiting,first_tx_s,received,targets,starts,relays,ended_s');
  for (const minute of [2,10,47].filter(m => m <= +minutes)) {
    const plan = { initial:config, at:minute*60, source:0, friend:-1, dm:false, edits };
    const [r] = forecastNetwork(config, [scan], source, -1, false, plan).trials;
    assert.ok(!r.truncated);
    console.log([name,seed,source+1,minute,round(r.live.meter[area]),round(r.senderMeter),
      r.live.networkWaiting,r.live.waiting,r.events[0]?.t.toFixed(4),r.messageHits,r.messageTargets,
      r.originAttempts,r.events.length-r.originAttempts,round(r.end)].join(','));
  }
} else {
  measureRecovery();
}

function measureRecovery() {
  const live = auditContinuous(config,[scan],study);
  let prev = 0;
  for (let minute = 1; minute <= +minutes; minute++) {
    dmIds = new Set();
    row = { minute, public_requests:0, group_requests:0, dm_requests:0,
      tx:0, relays:0, burst_tx:0, dm_first:0, dm_retry:0, dm_relays:0, dm_expired:0,
      dm_repeat_radio:0, dm_pre_stop:0, dm_wait_max:0, dm_after_delivery:0, dm_after_ack:0 };
    const counts = empty();
    let relays = 0, retries = 0;
    let sample;
    // At 24x the player requests five seconds per worker pull. Inject each
    // change at a known boundary. Intervening samples are still processed.
    for (let step = 0; step < 12; step++) {
      const edits = step === 0 && (minute === 1 ? start : minute === 3 ? stop : null);
      for (sample of live.advance(5,false,edits)) {
        const { requests, byType } = sample.row;
        relays += sample.row.dmRelays;
        retries += sample.row.dmRetries;
        row.public_requests += requests.text;
        row.group_requests += requests.group;
        row.dm_requests += requests.dm;
        for (const k of kinds) counts[k] += byType[k === 'public' ? 'text' : k === 'gps' ? 'position' : k];
      }
    }
    const h = sample.health.network;
    assert.equal(row.tx, Object.values(counts).reduce((s,n) => s+n));
    assert.equal(counts.dm, row.dm_first + row.dm_retry + row.dm_relays);
    assert.equal(relays, row.dm_relays);
    assert.equal(retries, row.dm_retry);
    assert.equal(h.positions, queue.gps);
    assert.equal(h.pending, Object.values(queue).reduce((s,n) => s+n));
    if (minute > 2) assert.equal(row.public_requests + row.group_requests + row.dm_requests, 0);
    const local = channelMix(sample.mix[1]);
    const outcomes = {};
    for (const kind of ['dm', 'group', 'public']) {
      const messages = requested.filter(m => (m.kind === 'dm' ? 'dm' : m.private ? 'group' : 'public') === kind);
      outcomes[kind + '_started'] = messages.filter(m => m.start != null).length;
      outcomes[kind + '_delivered'] = messages.reduce((n, m) => n + m.reached, 0);
      outcomes[kind + '_targets'] = messages.reduce((n, m) => n + m.targets, 0);
      if (kind === 'dm') outcomes.dm_confirmed = messages.filter(m => m.confirmed).length;
    }
    const data = { ...row, dm_ids_relayed: dmIds.size,
      ...Object.fromEntries(kinds.map(k => [k+'_tx', counts[k]])),
      pending:h.pending, per_radio:round(h.pending / h.radios), full:h.full,
      oldest_s:round(h.oldest), drops:h.drops-prev,
      ...Object.fromEntries(kinds.map(k => [k+'_waiting',queue[k]])),
      sherwood_pct:round(sample.meter[1]), sherwood_dm_share_pct:local.total ? round(100*local.entries.dm/local.total):'',
      sherwood_pending:sample.health.areas[1].pending, sherwood_radios:sample.health.areas[1].radios,
      ranch_pct:round(sample.meter[0]), ga_pct:round(sample.meter[4]),
      ...outcomes,
    };
    prev=h.drops;
    if (minute===1) console.log(Object.keys(data).join(','));
    console.log(Object.values(data).join(','));
  }
}
