// Replay the same stationary traffic with three observation rules. This is
// deliberately outside the scheduler. No alternative counter changes TX times.
import { grid, siteData } from './radio_audit.mjs';
import { festivalDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { snapshot, siteTag, unpackPaths } from '../web/paths.mjs';
import { simulate } from '../web/network.mjs';
import { densityOf, modem, txPower } from '../web/rf.mjs';
import { receivers } from '../web/receivers.mjs';
import { decoder, receptionFailure } from '../web/reception.mjs';

function compare(c, scan, load) {
  const {nodes,loss} = scan, n = nodes.length;
  const {levels} = receivers(c);
  const powers = nodes.map(node => txPower(c, node));
  const signal = (f,i) => powers[f.from] - loss[f.from*n+i];
  const radio = decoder(n, modem(c).symbol, signal, c.captureDb);
  const active = new Set(), events = [];
  for (const tx of [...load.entering,...load.transmissions]) {
    const frame = {...tx, audible: [], diagnostics:true};
    for (let i=0; i<c.users; i++)
      if (i === tx.from || signal(frame,i) >= levels[i]) frame.audible.push(i);
    events.push({t:tx.t,frame,start:true},{t:tx.end,frame,start:false});
  }
  events.sort((a,b)=>a.t-b.t || Number(a.start)-Number(b.start));
  const end = load.series.length;
  // Omit the first minute so both counters have complete prior history.
  const clean = new Float64Array(c.users), acquired = clean.slice(), detectable = clean.slice();
  const tail = new Float64Array(c.users).fill(60);
  for (const {t,frame,start} of events) {
    radio.advance(active,t);
    if (start) {
      active.add(frame);
      for (const i of frame.audible) {
        const until = Math.min(end,frame.end);
        detectable[i] += Math.max(0,until-Math.max(tail[i],t));
        tail[i] = Math.max(tail[i],until);
      }
      continue;
    }
    active.delete(frame);
    const duration = Math.max(0,Math.min(t,end)-Math.max(frame.t,60));
    for (const i of frame.audible) {
      const failed = i !== frame.from && receptionFailure(frame,i);
      if (!failed) clean[i] += duration;
      // Approximation: a packet destroyed after preamble lock might
      // produce a bad CRC readout. A preamble lock alone cannot prove it.
      if (!failed || frame.rx?.evidence[i]?.afterLock) acquired[i] += duration;
    }
    radio.release(frame);
  }
  return [detectable,acquired,clean].map(v=> (100*v.sort()[Math.floor((c.users-1)/2)]/(end-60)).toFixed(2));
}

const site = siteData();
site.tag = siteTag(site);
console.log('scene,seed,fullBusyPct,detectablePct,acquiredPct,cleanPct,starts,opaqueRelays');
for (const seed of process.argv.length > 2 ? process.argv.slice(2).map(Number) : [42]) {
  for (const scene of ['day','night']) {
    const c = {...festivalDefaults,...festivalScenarios[scene],scene,seed,
      mixedTraffic:true,broadcastAck:true,omitProbes:true,collectText:true};
    const {nodes,people} = generate(c,site);
    const terrain = {...site,density:densityOf(people)};
    const cache = seed === 42 ? unpackPaths(grid(scene==='day'?'afternoon':'paths')) : null;
    const scan = snapshot(terrain,c,nodes,null,cache);
    const r = simulate(c,[scan],0,-1,false,true);
    console.log([scene,seed,r.busy.toFixed(2),...compare(c,scan,r.load),r.load.transmissions.length,r.load.opaqueRelays].join(','));
  }
}
