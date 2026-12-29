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
