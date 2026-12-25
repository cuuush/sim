// node scripts/broadcast_times.mjs > out/broadcast-times.csv
// --controlled uses a fixed-size public background without phone retries.
// --series runs eight messages sharing a channel.
// Exercise the same map, packet engine and recipient clock as the web replay.
import { grid, siteData } from './radio_audit.mjs';
import { festivalDefaults as defaults, generate, distance } from '../web/scene.mjs';
import { snapshot, siteTag, unpackPaths } from '../web/paths.mjs';
import { densityOf, modem } from '../web/rf.mjs';
import { simulate } from '../web/network.mjs';
import { groupMembers, recipients } from '../web/audience.mjs';
import { deliveryTiming } from '../web/replay.mjs';

const site = siteData();
site.tag = siteTag(site);
const { nodes, people } = generate(defaults, site);
const terrain = { ...site, density: densityOf(people) };
const scan = snapshot(terrain, defaults, nodes, null, unpackPaths(grid('paths')));
const senders = new Map();
for (const [id, node] of nodes.entries()) {
  if (!node.beacon && !senders.has(node.name)) senders.set(node.name, id);
}
const ms = (s) => (Number.isFinite(s) ? +(1000 * s).toFixed(3) : '');
console.log(
  'preset,traffic,audience,area,sender,request_s,bytes,air_ms,targets,received,forwarders,transmissions,wait_ms,first_ms,95pct_targets_ms,last_ms,end_ms,over_1km,received_over_1km,first_over_1km_ms,95pct_delivered_ms,cutoff',
);
for (const [preset, isolated, group] of [
  ['MediumFast', true, false],
  ['MediumTurbo', true, false],
  ['LongFast', true, false],
  ['LongTurbo', true, false],
  ['MediumFast', true, true],
  ['MediumFast', false, false],
  ['MediumTurbo', false, false],
  ['LongFast', false, false],
  ['LongTurbo', false, false],
  ['MediumFast', false, true],
]) {
  for (const [area, source] of senders) {
    const { users, seed, packetSize } = defaults;
    const probeGroup = group ? groupMembers(users, source, 5, seed) : [];
    const interactive = !process.argv.includes('--controlled');
    const c = { ...defaults, preset, probeGroup, mixedTraffic: interactive, broadcastAck: interactive };
    const targets = recipients(users, source, probeGroup);
    const far = targets.filter((id) => distance(nodes[source], nodes[id]) >= 1000);
    // Each loaded case starts afresh. A preceding encrypted flood would
    // otherwise change channel occupancy before the next measured request.
    // Suppress the optional monitor charts only. The last argument alone
    // determines whether unrelated transmissions compete for the channel.
    const run = (config) => simulate(config, [scan], source, -1, false, false, isolated).trials;
    const trials = process.argv.includes('--series')
      ? run(c)
      : (isolated ? [130] : [10, 70, 130, 190]).flatMap((probeAt) => run({ ...c, probeAt }));
    for (const trial of trials) {
      const { arrivals, forwards } = deliveryTiming(trial, targets, source);
      const distant = far.map((id) => trial.forward[id].at).filter(Number.isFinite);
      console.log(
        [
          preset,
          isolated ? 'isolated' : 'background',
          group ? 'group5' : 'public',
          area,
          source + 1,
          trial.at,
          packetSize,
          ms(modem(c).air(packetSize)),
          targets.length,
          arrivals.length,
          forwards.length,
          trial.events.length,
          ms(trial.events[0]?.t),
          ms(arrivals[0]),
          ms(arrivals[Math.ceil(0.95 * targets.length) - 1]),
          ms(arrivals.at(-1)),
          ms(trial.end),
          far.length,
          distant.length,
          ms(Math.min(...distant)),
          ms(arrivals[Math.ceil(0.95 * arrivals.length) - 1]),
          +trial.truncated,
        ].join(','),
      );
    }
  }
}
