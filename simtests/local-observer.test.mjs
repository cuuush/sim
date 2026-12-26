import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interactiveDefaults as defaults, generate, festivalScenarios } from '../web/scene.mjs';
import { auditLoad, openNetwork } from '../web/network.mjs';
import { densityOf } from '../web/rf.mjs';
import { siteData } from '../scripts/radio_audit.mjs';
import { snapshot, siteTag } from '../web/paths.mjs';
import { observerReport } from '../web/local-observer.mjs';

test('Live radio counters at the selected sender match a separate timed run, without including the warm-up', () => {
  const site = siteData();
  site.tag = siteTag(site);
  const c = {...defaults, ...festivalScenarios.day, scene:'day',users:40,beacons:2,traffic:8,burst:75,burstWindow:5};
  const {nodes,people} = generate(c,site);
  const scans = [snapshot({...site,density:densityOf(people)},c,nodes)];
  const audit = {};
  const reference = auditLoad(c,scans,audit);
  const id = 17;
  const radio = audit.radios[id];
  const engine = openNetwork(c,scans,id);
  const samples = Array.from({length:4},()=>engine.advance(60)).flat();
  const rows = samples.map((s)=>s.row);
  for (const [key, field] of Object.entries({good:'good',bad:'bad',repeats:'duplicate',texts:'channelTexts',sent:'tx',forwarded:'relays',cancelled:'cancelled',opaqueRepeats:'opaqueRepeats'})) {
    assert.equal(rows.reduce((n,row)=>n+row.observer[key],0),radio[field],field);
  }
  assert.ok(radio.good>0 && reference.rxRearms>0);
  for (const [i,sample] of samples.entries()) {
    assert.equal(sample.row.tx,reference.load.series[i].tx);
    assert.equal(sample.row.observer.queue,sample.health.depth[id]);
    assert.ok(sample.row.observer.meter>=0 && sample.row.observer.meter<=100);
    const {credits, meter, relayMs} = sample.row.observer;
    const total = credits.reduce((sum, ms) => sum + ms, 0);
    assert.equal(total, Math.round(meter * 600), 'message type breakdown matches all credited milliseconds');
    assert.ok(relayMs <= total);
    for (const [j, pct] of sample.busy.entries()) assert.ok(Math.abs(pct-reference.load.monitors[j].busy[i])<1e-5);
  }
  const html = observerReport('Node 018',rows.slice(-60));
  assert.match(html,/Sender radio · Node 018/);
  assert.match(html,/last 60 s/);
  assert.match(html,/relay copies/);
});
