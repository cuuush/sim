'use strict';
const $ = id => document.getElementById(id);
const toc = document.querySelector('details.toc');
if (toc && matchMedia('(min-width: 901px)').matches) toc.open = true;
// Open a linked answer on first load, same-page jumps and browser history.
function revealAnswer() {
  const target = document.getElementById(location.hash.slice(1));
  if (target?.matches('details.question')) {
    target.open = true;
    target.scrollIntoView({block: 'start'});
  }
}
if (document.querySelector('details.question')) {
  revealAnswer();
  window.addEventListener('hashchange', revealAnswer);
}
const search = $('search');
if (search) {
  const matches = $('matches');
  let articles;
  function showMatches() {
    const q = search.value.trim().toLowerCase();
    $('library').hidden = Boolean(q && articles);
    matches.hidden = !q;
    if (!q || !articles) return;
    const terms = q.split(/\s+/);
    const results = articles.filter(r => terms.every(t => r.text.includes(t)));
    results.sort((a,b) => score(b) - score(a));
    function score(item) {
      return terms.reduce((n,t)=>n+Number(item.title.toLowerCase().includes(t)),0);
    }
    const title = document.createElement('b');
    title.textContent = results.length ? results.length+' result'+(results.length===1?'':'s') : 'No matches. Try fewer words.';
    matches.replaceChildren(title);
    for (const r of results) {
      const link = document.createElement('a');
      link.className = 'match';
      link.href = r.file;
      const text = document.createElement('span');
      const head = document.createElement('b');
      head.textContent = r.title;
      const start = Math.max(0, r.body.toLowerCase().indexOf(terms[0])-58);
      text.textContent = (start?'…':'')+r.body.slice(start,start+210)+(r.body.length > start+210 ? '…' : '');
      link.append(head,text);
      matches.append(link);
    }
  }
  search.value = new URLSearchParams(location.search).get('q') ?? '';
  const find = () => {
    if (articles) return showMatches();
    if (!search.value.trim()) return;
    matches.hidden = false;
    matches.textContent = 'Searching…';
    if (search.dataset.pending) return;
    search.dataset.pending = '1';
    fetch('search.json').then(r=>r.json()).then(data=>{
      articles = data.map(r=>({...r,text:(r.title+' '+r.section+' '+r.body).toLowerCase()}));
      showMatches();
    }).catch(()=>{
      delete search.dataset.pending;
      matches.textContent = 'Search is unavailable. Browse the wiki below.';
    });
  };
  search.addEventListener('input', find);
  search.form.addEventListener('submit', e=>{ e.preventDefault(); find(); });
  find();
}

// Both generated CSVs only contain identifiers and numeric fields. Results
// are group totals and paired run statistics, never a fitted prediction.
function csv(data) {
  const [keys,...values] = data.trim().split(/\r?\n/).map(row => row.split(','));
  return values.map(row => Object.fromEntries(keys.map((k,i)=>[k,row[i]])));
}
const tests = {
  gradual:'500 · Night departures', adoption:'500 · GPS sharing', day:'500 · Afternoon',
  rush:'500 · 125 group texts in a minute', exit:'500 · All stages change',
  lowTraffic:'500 · 60 texts per hour', compact:'400 · Night departures',
  large:'800 · Night departures', small:'100 · Afternoon', sparse:'100 · No camps',
};
const changes = {
  quarter:'25% of group users share GPS', noPrivate:'No private GPS', noForest:'No forest-chat GPS',
  noGps:'All automatic GPS off', noPrivateTwo:'No private GPS + depth 2', noGpsTwo:'GPS off + depth 2',
  noPrivateAdaptive:'No private GPS + depth 2/8', five:'Five camp clients', none:'No camp clients',
  pole:'5 m camp antennas', low:'2.4 m camp antennas', gps:'Gate fresh GPS fixes', relay:'Two repeats without GPS gate',
  pair:'GPS gate + relay depth 1', two:'GPS gate + relay depth 2', guard:'GPS gate + relay depth 4',
  adaptive:'GPS gate + relay depth 2/8', half:'Half the cards · relay depth 2',
  turbo:'Fleet on MediumTurbo', hop2:'Two hops', squad:'Private GPS · 1 h base interval',
  noise:'6 dB more noise', noiseTwo:'More noise + depth 2',
};
function compare([rows,raw]) {
  const a = $('case'), b = $('change');
  const available = () => rows.filter(r=>r.workload===a.value);
  const label = value => Number(value).toFixed(1)+'%';
  const bar = (r,name,style) => {
    const points = raw.filter(x=>x.workload===a.value && x.arm===r.arm)
      .map(x=>'<i style="left:'+Number(x.ranchMeter)+'%" title="'+label(x.ranchMeter)+'"></i>').join('');
    return '<div class="barlabel"><span>'+name+'</span><strong>'+label(r.ranchMeter)+'</strong></div>'+
      '<div class="track '+style+'"><div style="width:'+Number(r.ranchMeter)+'%"></div>'+points+'</div>';
  };
  function render() {
    const base = available().find(r=>r.arm==='ef'), trial = available().find(r=>r.arm===b.value);
    const pair = (title, key, format=label) => '<div>'+title+'<strong>'+format(base[key])+' → '+format(trial[key])+'</strong></div>';
    const note = a.value==='rush'?' Group results cover the 125 extra texts only.':'';
    const experiment = ['two','pair','adaptive','guard','half','noPrivateTwo','noGpsTwo','noPrivateAdaptive','noiseTwo'].includes(trial.arm);
    const policy = experiment ? '<p class="fine">The GPS gate holds smart updates on busy channels. Relay depth is the minimum queue size for canceling a copy after two qualifying repeats. Depth 2/8 also permits one repeat at eight queued packets. <a href="camp-audit.html#what-the-experimental-firmware-changes">See patch rules</a></p>' : '';
    $('results').innerHTML = bar(base,'EF27 · '+Number(base.camps)+' camp radios','') + bar(trial,changes[trial.arm],'after')+
      '<p><b>'+trial.lower+' of '+trial.seeds+'</b> layouts had a lower radio estimate. More friends received a copy in <b>'+trial.more+'</b> layouts and fewer in <b>'+trial.fewer+'</b>.'+note+'</p>'+
      '<div class="stats">'+pair('Ranch detectable','ranchBusy')+pair('GA radio estimate','gaMeter')+pair('Friends reached','groupPct')+
      pair('All four reached','allPct')+pair('DM received','dmPct')+pair('Full queues · mean','meanFull',v=>Number(v).toFixed(1))+'</div>'+policy;
  }
  function populate() {
    b.replaceChildren();
    for(const r of available()) if (r.arm!=='ef') b.add(new Option(changes[r.arm],r.arm));
    b.value = a.value==='adoption'?'noPrivate':'pair';
    render();
  }
  for (const [id,name] of Object.entries(tests)) a.add(new Option(name,id));
  a.onchange = populate;
  b.onchange = render;
  populate();
  document.querySelector('.compare').hidden = false;
}
if ($('results')) {
  Promise.all(['camp-summary.csv','camp-audit.csv'].map(file=>fetch(file).then(r=>r.text()).then(csv)))
    .then(compare).catch(()=>{
      const panel = document.querySelector('.compare');
      panel.innerHTML = '<a href="camp-audit.html">Open the paired results and tables</a>';
      panel.hidden = false;
    });
}

// Render only the saved matched sends. The bars don't simulate new packets.
function courtResults(rows) {
  const scene = $('court-scene'), fleet = $('court-users');
  function render() {
    const runs = rows.filter(r => r.scene === scene.value && r.users === Number(fleet.value));
    if (runs.length !== 5) throw Error('Expected five matched layouts');
    const total = Number(fleet.value) - 1;
    const percent = count => 100 * count / total;
    function row(mode, title) {
      const counts = runs.map(r => r[mode].delivered);
      const mean = percent(counts.reduce((a,b) => a+b) / runs.length);
      const ticks = counts.map((n,i) =>
        '<i style="left:'+percent(n)+'%" title="Seed '+Number(runs[i].seed)+' · '+Number(n)+' of '+total+'"></i>').join('');
      const label = mean < 100 && mean > 99.9 ? '>99.9' : mean.toFixed(1);
      return '<div class="barlabel"><span>'+title+'</span><strong>'+label+'%</strong></div>'+
        '<div class="track '+(mode === 'routine' ? 'after' : '')+'"><div style="width:'+mean+'%"></div>'+ticks+'</div>';
    }
    const counts = runs.map(r => r.routine.delivered);
    $('court-bars').innerHTML = row('isolated','Quiet channel') + row('automatic','Automatic traffic') +
      row('routine','Automatic + '+Number(runs[0].rate)+' texts/h') +
      '<p>With routine texts, <b>'+Math.min(...counts)+' to '+Math.max(...counts)+' of '+total+
      '</b> handhelds received the message. The five results were '+counts.join(', ')+'.</p>';
  }
  render();
  scene.onchange = fleet.onchange = render;
  $('court-study').hidden = false;
}
if ($('court-study')) {
  fetch('court-delivery.jsonl').then(response=>response.text())
    .then(text => courtResults(text.trim().split(/\r?\n/).map(line => JSON.parse(line))))
    .catch(() => { $('court-study').hidden = true; }); // The static table follows.
}

// Matched public broadcasts. Every change reruns the packet engine and
// every row owns the same transmitter and recipients as its baseline.
function sherwoodRF(rows) {
  const scene = $('rf-scene'), mode = $('rf-change');
  const choices = {
    givingtree: 'Revised map',
    filing: 'X1 at 10 dBm', older: 'All T1000-E', newer: 'All X1', allFiling: 'All X1 at 10 dBm',
    antenna: 'Antenna efficiency', antennaFiling: 'Efficiency + X1 at 10 dBm',
    sixSymbols: 'Six symbols to lock', payload3: 'Payload margin 3 dB', payload0: 'Payload margin 0 dB',
    capture3: 'Capture at 3 dB', capture9: 'Capture at 9 dB',
    dry: 'Ground permittivity 4', wet: 'Ground permittivity 30', phase: 'Ground coherence 0.99',
    shared: 'Shared loss discount', understory: 'Skip crowd under trees',
    combined: 'Three changes together',
  };
  const notes = {
    givingtree: 'Same radio assumptions, updated fence and crowd at the Giving Tree.',
    antenna: 'Substitute −3.5 dBi on T1000-E and −3 dBi on X1 for the shared −2 dBi gain.',
    antennaFiling: 'Use the antenna estimates and reduce X1 output to 10 dBm.',
    shared: 'Discount the smaller share of crowd and tree loss on overlapping terrain.',
    understory: 'Drop only the crowd samples under canopy and recalculate crowd loss.',
    combined: 'Apply the shared loss discount, 0.99 ground coherence and a 3 dB payload margin.',
  };
  for (const [key, name] of Object.entries(choices)) mode.add(new Option(name, key));
  const percent = v => Number(v).toFixed(1) + '%';
  const average = (list, value) => list.reduce((s,r) => s + Number(value(r)), 0) / list.length;
  const reach = r => 100 * r.delivered / 499;
  function render() {
    const trial = key => rows.filter(r => r.scene === scene.value && r.mode === key)
      .sort((a,b) => a.seed - b.seed);
    const a = trial('baseline'), b = trial(mode.value);
    if (!a.length || a.length !== b.length || a.some((r,i) => r.seed !== b[i].seed || r.source !== b[i].source))
      throw Error('Unmatched Sherwood results');
    function bar(list, name) {
      const width = average(list, reach);
      const marks = list.map(r => '<i style="left:' + reach(r) + '%" title="Seed ' + Number(r.seed) +
        ' · ' + Number(r.delivered) + ' of 499"></i>').join('');
      return '<div class="barlabel"><span>' + name + '</span><strong>' + percent(width) +
        '</strong></div><div class="track' + (list === b ? ' after' : '') + '"><div style="width:' +
        width + '%"></div>' + marks + '</div>';
    }
    const pair = (name, value, format = percent) => '<div>' + name + '<strong>' + format(average(a, value)) +
      ' → ' + format(average(b, value)) + '</strong></div>';
    const more = b.filter((r,i) => +r.delivered > +a[i].delivered).length;
    const fewer = b.filter((r,i) => +r.delivered < +a[i].delivered).length;
    const line = (r,i) => '<tr><td>' + Number(r.seed) + '</td><td>' + Number(r.delivered) +
      '</td><td>' + Number(b[i].delivered) + '</td><td>' + percent(r.meter) + ' → ' + percent(b[i].meter) + '</td></tr>';
  const count = v => v.toFixed(2);
    $('rf-results').innerHTML = bar(a, 'Study baseline') + bar(b, choices[mode.value]) +
      (notes[mode.value] ? '<p class="fine">'+notes[mode.value]+'</p>' : '') +
      '<p>More people received the message in <b>'+more+' of '+a.length+'</b> layouts. Fewer received it in <b>'+
      fewer+'</b>. '+ (a.length > more+fewer ? (a.length-more-fewer)+' tied.' : '') + '</p>' +
      '<div class="stats">' + pair('Radio meter', r=>r.meter) + pair('Detectable time', r=>r.busy) +
      pair('In reach directly', r=>r.viable, count) + pair('Decoded first send', r=>r.first, count) +
      pair('At Sherwood', r=>100*r.local/r.localTargets) +
      pair('Outside Sherwood', r=>100*(r.delivered-r.local)/(499-r.localTargets)) + '</div>' +
      '<details><summary>Recipients in each layout</summary><div class="table" tabindex="0"><table>' +
      '<thead><tr><th>Seed</th><th>Default</th><th>Changed</th><th>Radio meter</th></tr></thead><tbody>' +
      a.map(line).join('') + '</tbody></table></div></details>';
  }
  scene.onchange = mode.onchange = render;
  render();
  $('rf-study').hidden = false;
}
if ($('rf-study')) {
  Promise.all(['sherwood-rf.csv','sherwood-map.csv'].map(file => fetch(file).then(r => r.text()).then(csv)))
    .then(([rows, updated]) => sherwoodRF([...rows, ...updated.map(r => ({...r, mode: 'givingtree'}))]))
    .catch(() => { $('rf-study').hidden = true; }); // Keep the static comparison.
}

// Mean meter contributions add to the mean local meter. Delivery instead
// pools actual recipient opportunities because squad sizes vary by layout.
function relayResults([runs, types]) {
  const scene = $('relay-scene'), change = $('relay-change');
  const choices = {
    noTexts: 'No routine texts', noPrivateGPS: 'Private GPS off',
    noTextsOrPrivateGPS: 'Both off', mediumFast: 'Medium Fast',
    experimental: 'Experimental patches', groupOnly: 'Cancel group copies only',
    privateGPSOnly: 'Cancel private GPS only', broadcasts: 'Cancel both broadcasts',
  };
  for (const [key, name] of Object.entries(choices)) change.add(new Option(name, key));
  const sum = (rows, key) => rows.reduce((a, r) => a + Number(r[key]), 0);
  const pct = value => value.toFixed(1) + '%';
  function read(mode) {
    const match = r => +r.users === 500 && r.scene === scene.value && r.mode === mode;
    const group = runs.filter(match), parts = types.filter(match);
    if (group.length !== 12 || parts.length !== 9 * group.length) throw Error('Incomplete trial data');
    const meter = sum(group, 'meter') / group.length;
    const value = kind => sum(parts.filter(r => r.kind === kind), 'meterMs') / (600 * group.length);
    const texts = value('group'), gps = value('privateFix'), dm = value('dm');
    const targets = sum(group, 'group_targets');
    return {
      bars:[meter, texts, gps, dm, meter - texts - gps - dm],
      delivery:targets ? pct(100 * sum(group, 'group_reached') / targets) : 'No texts',
      relay:pct(100 * sum(parts, 'relayMs') / sum(parts, 'meterMs')),
    };
  }
  function render() {
    const before = read('normal'), after = read(change.value);
    const labels = ['Channel use', 'Group texts', 'Private GPS', 'Direct messages', 'Other packets'];
    const bar = (n, style) => '<div aria-hidden="true" class="track ' + style +
      '"><div style="width:' + (n * 2) + '%"></div></div>';
    $('relay-results').innerHTML = labels.map((label, i) =>
      '<div class="barlabel">' + label + '<span>' + pct(before.bars[i]) + ' → <strong>' +
      pct(after.bars[i]) + '</strong></span></div>' + bar(before.bars[i], '') + bar(after.bars[i], 'after')
    ).join('') + '<p>Group delivery &nbsp; ' + before.delivery + ' → <b>' + after.delivery + '</b><br>' +
      'Relay share of meter &nbsp; ' + before.relay + ' → <b>' + after.relay + '</b></p>';
  }
  scene.onchange = change.onchange = render;
  render();
  $('relay-study').hidden = false;
}
if ($('relay-study')) {
  Promise.all(['relay-mix.csv','relay-types.csv'].map(file => fetch(file).then(r => r.text()).then(csv)))
    .then(relayResults).catch(() => { $('relay-study').hidden = true; });
}
