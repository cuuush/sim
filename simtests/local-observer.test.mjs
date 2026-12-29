import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interactiveDefaults as defaults, generate, festivalScenarios } from '../web/scene.mjs';
import { auditLoad, openNetwork } from '../web/network.mjs';
import { densityOf } from '../web/rf.mjs';
import { siteData } from '../scripts/radio_audit.mjs';
import { snapshot, siteTag } from '../web/paths.mjs';
import { breakdown, meterMix, observerReport } from '../web/local-observer.mjs';
import { airtimeReport } from '../web/queue-view.mjs';
import { mixReport } from '../web/live-charts.mjs';

test('The local meter splits seconds per type and counts keyless forwarding inside relays', () => {
  const ledger = meterMix(0);
  ledger.credit('text', 'group', 0, 1, 120);
  ledger.credit('text', 'group', 0, 2, 120); // Retry by source
  ledger.credit('text', 'group', 1, 3, 120, true, true);
  ledger.credit('text', 'group', 2, 4, 120);
  ledger.credit('privateFix', null, 1, 5, 240, false, true);
  const row = ledger.read(6);
  const table = breakdown(row);
  assert.ok(table.includes('Group</th><td>0.48</td><td>0.24</td><td>0.24</td><td>0.12</td>'));
  assert.ok(table.includes('Private GPS</th><td>0.24</td><td>0.00</td><td>0.24</td><td>0.24</td>'));
  assert.ok(table.includes('Total</th><td>0.72</td><td>0.24</td><td>0.48</td><td>0.36</td>'));
  assert.match(table, /66\.7% of this meter came from relay copies/);
  assert.match(table, /75\.0% of relay time came from radios without the key/);
  assert.match(table, /0\.12 s from failed payload checks/);
  assert.match(breakdown(ledger.read(60)), /No airtime credited/);
});

test('Live Mix opens the same local breakdown and keeps signal overlap and mesh starts separate', () => {
  const ledger = meterMix(0);
  ledger.credit('text', 'group', 1, 1, 600, false, true);
  const initial = { monitors: [52], airSum: [105], relayAir: [99], meter: [1], mix: [ledger.read(2)] };
  const load = { series: [], initial };
  assert.doesNotMatch(airtimeReport(load, 0, 0), /<details open>/);
  const report = airtimeReport(load, 0, 0, true);
  assert.match(report, /<details open>/);
  assert.match(report, /href="\.\/wiki\/relay-mix\.html"/);
  assert.match(report, /100\.0% of this meter came from relay copies/);
  assert.match(report, /Relay share of signal time.*94\.3%/);
  const series = [{
    tx: 4, relays: 2, opaque: 1,
    byType: { text: 1, group: 1, dm: 0, position: 2, ack: 0, other: 0 },
    requests: { text: 1, group: 1, dm: 0 },
  }];
  const mesh = mixReport(series);
  assert.match(mesh, /4 transmissions started, including 2 relays/);
  assert.doesNotMatch(mesh, /<table/);
  assert.equal(mixReport([]), '');
});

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
