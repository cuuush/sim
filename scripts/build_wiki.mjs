// The wiki publishes the same reviewed Markdown as the repository.
// Only these named reports and referenced local charts become Pages assets.
import { readFile, writeFile, mkdir, cp } from 'node:fs/promises';
import { dirname, join, normalize } from 'node:path';
import { Marked, Renderer } from 'marked';

// Use the same small topic list on the home page and inside every article.
// Feature only the three decision guides on the home page. All studies
// remain directly addressable and searchable, including archived methods.
const sections = [
  ['Using the simulator', [
    ['FAQ','Common questions'], ['README','Simulator guide'], ['SIMULATION','How the model works'],
    ['REALISM','2026 simulation audit'], ['EVIDENCE','Lessons from other simulators'], ['FIELD-DATA','Public LoRa measurements'],
    ['CONFIGURATION','Which settings to try'], ['FESTIVAL','Festival planning'],
  ]],
  ['Coverage and beacon placement', [
    ['SHERWOOD-RF','Sherwood Court with 500 radios'], ['LOSS-OVERLAP','Ground, trees and crowd loss'],
    ['WATER-ROAD','Water Road and the Giving Tree'],
    ['TERRAIN-AUDIT','Elevation and radio paths between stages'],
    ['SITE-AUDIT','Six sources of uncertainty in the radio model'],
    ['STRUCTURES','Stages, fences and vendors'], ['TREES','Tree cover'], ['BEACONS','Choosing beacon sites'],
    ['CAMP-AUDIT','Compare camp radio setups'], ['SHERWOOD','Broadcasting from Sherwood Court'],
    ['BACK40','Back 40 to GA'], ['RANCH','Misses at Ranch Arena'],
  ]],
  ['Network load and delivery', [
    ['LIVE-REACH','How congestion changes reach'], ['BURST-RECOVERY','Why traffic continues after Stop'],
    ['RELAY-MIX','Why so many relays?'],
    ['CHANNEL-PRESSURE','What fills the queues?'], ['TIMING-AUDIT','Packet timing and live playback'],
    ['CHANNEL-USE','Why channel use looks high'], ['SHERWOOD-FIRMWARE','What fills the channel?'],
    ['OCCUPANCY','Where airtime goes'], ['BROADCAST','Message timing'], ['TRAFFIC','125 simultaneous requests'],
    ['GROWTH','Scaling to 800 radios'], ['QUEUE-AUDIT','Long group relays'], ['QUEUE-PRESSURE','What keeps queues full?'],
    ['TRAFFIC-AUDIT','Live traffic checks'],
  ]],
  ['Movement, groups and GPS', [
    ['CROWD-AUDIT','Crowds and position reports'],
    ['DYNAMICS','What happens when a set ends?'], ['MOVEMENT','Who moves between stages?'],
    ['GPS-DYNAMICS','What triggers a position update?'], ['SQUAD-DYNAMICS','Where friends stand'],
    ['SQUADS','Squad sizes and radio placement'], ['DEMAND-VALIDATION','Traffic and GPS checks'],
  ]],
  ['Firmware and receiver tests', [
    ['CARD-EVIDENCE','T1000-E and MeshTracker X1'], ['RECEIVER-EVIDENCE','When radio signals overlap'],
    ['FIRMWARE','EF27 and Meshtastic'], ['EF27-TRIAL','First firmware trials'], ['experiments/README','Experimental patches'],
    ['RF-VALIDATION','Receiver and meter checks'], ['RECEIVER','Receiver timing'], ['LIVE-AUDIT','Firmware and RF audit'],
  ]],
  ['Methods and project history', [
    ['FIELD','Field profiles'], ['RADIO-AUDIT','Path loss and site surveys'], ['PERFORMANCE','Phone performance'],
    ['REVIEW','Python simulator review'], ['REPORT','Original EF Mesh report'],
  ]],
];
const reports = sections.flatMap(([section, entries]) => entries.map(([id, name]) =>
  ({ src: id+'.md', file: (id === 'experiments/README' ? 'patches' : id.toLowerCase()) + '.html', name, section })));
const guides = new Set(['FAQ', 'README', 'SITE-AUDIT', 'REALISM', 'EVIDENCE', 'FIELD-DATA',
  'LIVE-REACH', 'BURST-RECOVERY', 'RELAY-MIX', 'SHERWOOD-RF', 'LOSS-OVERLAP', 'CARD-EVIDENCE', 'RECEIVER-EVIDENCE', 'WATER-ROAD',
  'CHANNEL-PRESSURE', 'TIMING-AUDIT', 'TERRAIN-AUDIT', 'CROWD-AUDIT', 'SIMULATION', 'FIRMWARE', 'experiments/README',
  'STRUCTURES', 'TREES', 'MOVEMENT', 'DYNAMICS', 'GPS-DYNAMICS', 'SQUAD-DYNAMICS', 'SQUADS',
  'SHERWOOD', 'SHERWOOD-FIRMWARE', 'CHANNEL-USE', 'CAMP-AUDIT', 'DEMAND-VALIDATION', 'RF-VALIDATION']
  .map(id => id + '.md'));
const git = 'https://github.com/cuuush/sim/';
const escape = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const top = `<a class="skip" href="#main">Skip to content</a><header><div class="wrap nav">
  <a class="logo" href="./"><img src="../mark.svg" alt="" width="32" height="32">Forest Mesh <span>Wiki</span></a>
  <a class="faq-link" href="faq.html">FAQ</a><a class="launch" href="../">Simulator →</a></div></header>`;
function layout(name, content) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(name)} · Forest Mesh Wiki</title><link rel="icon" href="../mark.svg">
<meta name="theme-color" content="#0e2825"><link rel="stylesheet" href="wiki.css">
<script defer src="wiki.js"></script></head><body>${top}
<main class="wrap" id="main">${content}</main>
<footer><div class="wrap">Independent simulation of Electric Forest · <a href="${git}">Source and methods →</a> · <a href="#main">Back to top ↑</a></div></footer></body></html>`;
}
const nav = current => sections.map(([section, entries]) =>
    `<details class="section"${current?.section === section ? ' open' : ''}><summary>${escape(section)} <small>${entries.length}</small></summary>
    <ul>${reports.filter(r => r.section===section).map(r =>
      `<li><a href="${r.file}"${current===r?' aria-current="page"':''}>${escape(r.name)}</a></li>`).join('')}</ul></details>`).join('');
const relay = `<section id="relay-study" class="compare" aria-label="Sherwood Court relay comparison" hidden>
  <div class="eyebrow">Sherwood Court · 500 handhelds</div><h2>What fills the channel?</h2>
  <div class="fields"><label>Crowd<select id="relay-scene"><option value="day">Afternoon</option><option value="night">Peak night</option></select></label>
    <label>Compare with<select id="relay-change"></select></label></div>
  <div id="relay-results" aria-live="polite"></div>
  <p class="fine">The upper bar shows the default. The lower bar shows your selection. Each bar uses the same 0–50 percentage point scale. Delivery counts intended group recipients reached within 30 seconds.</p>
</section>`;
const rf = `<section id="rf-study" class="compare" aria-label="Compare Sherwood radio assumptions" hidden>
  <div class="eyebrow">Sherwood Court · 500 handhelds</div><h2>What changes delivery?</h2>
  <div class="fields"><label>Crowd<select id="rf-scene"><option value="day">Afternoon</option><option value="night">Peak night</option></select></label>
    <label>Compare with<select id="rf-change"></select></label></div>
  <div id="rf-results" aria-live="polite"></div>
  <p class="fine">Each tick marks a layout. The bars show mean delivery to 499 other handhelds. The map listener stays a T1000-E across runs.</p>
</section>`;
const court = `<section id="court-study" class="compare" aria-label="Sherwood Court delivery trials" hidden>
  <div class="eyebrow">Sherwood Court · Public broadcast</div><h2>Who received a copy?</h2>
  <div class="fields"><label>Crowd<select id="court-scene"><option value="day">Afternoon</option><option value="night">Peak night</option></select></label>
    <label>Handhelds<select id="court-users"><option>250</option><option selected>500</option></select></label></div>
  <div id="court-bars" aria-live="polite"></div>
  <p class="fine">Bars show average delivery. Each tick marks a radio layout. Overlapping ticks can look like one. All runs include the test broadcast and its relays.</p>
</section>`;
const compare = `<section class="compare" aria-label="Paired trial results" hidden>
  <div class="eyebrow">Explore the results</div><h2>What changes at Ranch Arena?</h2>
  <div class="fields"><label>Test<select id="case"></select></label><label>Change<select id="change"></select></label></div>
  <div id="results" aria-live="polite"></div>
  <p class="fine">The bars show the mean radio estimate, with one point for each paired layout. Delivery counts intended recipients reached within 30 seconds of a request. <a href="camp-audit.html#method">Method and data</a></p>
</section>`;
const plain = html => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const anchor = text => text.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu,'').replaceAll(' ','-');

// Keep FAQ.md readable in the repository. Group each third-level heading
// with its answer for native disclosure controls and direct search results.
function renderFAQ(parser, source, report, index) {
  const tokens = parser.lexer(source);
  const pieces = [];
  for (let i = 0; i < tokens.length;) {
    const start = i++;
    while (i < tokens.length && tokens[i].type !== 'heading') i++;
    const first = tokens[start];
    if (first.type !== 'heading' || first.depth !== 3) {
      pieces.push(parser.parser(tokens.slice(start, i)));
      continue;
    }
    const title = first.text;
    const id = anchor(title);
    const answer = parser.parser(tokens.slice(start + 1, i));
    index.push({title, file:report.file+'#'+id, section:report.name, body:plain(answer)});
    pieces.push(`<details class="question" id="${id}"><summary>${escape(title)}</summary>${answer}</details>`);
  }
  return pieces.join('\n');
}

export async function buildWiki(root, pages) {
  const out = join(pages, 'wiki');
  await mkdir(out, { recursive: true });
  for (const file of ['wiki.css','wiki.js']) await cp(join(root,'wiki',file),join(out,file));
  const data = ['camp-summary.csv','camp-audit.csv','court-delivery.jsonl','sherwood-rf.csv','sherwood-map.csv',
    'sherwood-replay.csv','sherwood-paths.csv','relay-mix.csv','relay-types.csv','relay-history.csv'];
  for (const file of data) await cp(join(root,'out',file),join(out,file));
  const assets = new Set(), index = [];
  for (const r of reports) {
    const md = await readFile(join(root,r.src),'utf8');
    const toc = [], seen = new Map();
    function route(url) {
      if (!url || /^(?:[a-z]+:|#|\/)/i.test(url)) return url;
      const [path, hash] = url.split('#');
      const file = normalize(join(dirname(r.src),path));
      const local = reports.find(item => item.src===file);
      if (/^charts\/[a-z0-9_-]+\.(svg|png|webp)$/i.test(file)) {
        assets.add(file);
        return file;
      }
      return (local?.file ?? (file.startsWith('out/') && data.includes(file.slice(4)) ? file.slice(4) :
        git + (file.endsWith('/') || !file.split('/').pop().includes('.') && file !== 'LICENSE' ? 'tree/' : 'blob/') + 'main/' + file)) + (hash ? '#'+hash : '');
    }
    class Report extends Renderer {
      heading(token) {
        const title = this.parser.parseInline(token.tokens);
        const raw = title.replace(/<[^>]+>/g,'').replace(/&amp;/g,'&');
        const base = anchor(raw);
        const count = seen.get(base) ?? 0;
        seen.set(base,count+1);
        const slug = count ? base+'-'+count : base;
        if (token.depth === 2) toc.push(`<a href="#${slug}">${title}</a>`);
        return `<h${token.depth} id="${slug}">${title}</h${token.depth}>\n`;
      }
      link(t) { return super.link({...t, href: route(t.href)}); }
      image(t) { return super.image({...t, href: route(t.href)}); }
      table(t) { return '<div class="table" tabindex="0">'+super.table(t)+'</div>'; }
    }
    const parser = new Marked().setOptions({ renderer: new Report() });
    const faq = r.src === 'FAQ.md';
    const html = faq ? renderFAQ(parser, md, r, index) : parser.parse(md.replace(/src="(charts\/[^"]+)"/g, (_,url) => 'src="'+route(url)+'"'));
    const historical = !guides.has(r.src);
    const body = `<div class="reading"><aside><a class="back" href="./">← Wiki home</a>
      <details class="browse"><summary>Browse the wiki</summary>${nav(r)}</details>
      ${toc.length ? '<details class="toc"><summary>On this page</summary>'+toc.join('')+'</details>' : ''}</aside>
      <article><div class="meta"><a href="./">${escape(r.section)}</a><a href="${git}blob/main/${r.src}">Markdown →</a></div>
${historical?'<p class="notice">Earlier study · Its settings and timing can differ from the current simulator. <a href="realism.html">See the model audit</a>.</p>':''}
      ${html.replace('<!-- compare -->',compare).replace('<!-- court -->',court).replace('<!-- rf -->',rf).replace('<!-- relay -->',relay)}
      <div class="end"><a href="./">← Wiki home</a><a href="${git}edit/main/${r.src}">Suggest an edit →</a></div></article></div>`;
    await writeFile(join(out,r.file),layout(r.name,body));
    index.push({title:r.name, file:r.file, section:r.section, body:faq ? plain(html.split('<h2')[0]) : plain(html)});
  }
  await Promise.all([...assets].map(f=>cp(join(root,f),join(out,f))));
  await writeFile(join(out,'search.json'),JSON.stringify(index));
  const shortcuts = [
    'why-did-nearby-radios-miss-my-message',
    'why-does-a-group-text-trigger-so-many-relays',
    'what-does-40-channel-use-mean',
  ].map(id => {
    const question = index.find(r => r.file === 'faq.html#'+id);
    if (!question) throw Error('Missing FAQ shortcut: '+id);
    return `<a href="${question.file}">${escape(question.title)}<span aria-hidden="true">→</span></a>`;
  }).join('');
  const highlights = [
    ['realism.html', '2026 simulation audit', 'Compare broadcasts from Sherwood Court and see what we could verify about coverage, traffic and timing.'],
    ['sherwood-rf.html', '500 radios at Sherwood Court', 'Compare two card models, collisions and ground loss. See what changes airtime and which messages get through.'],
    ['camp-audit.html', 'Compare camp radio setups', 'Explore earlier trials of how beacon count and radio settings affected delivery at Ranch.'],
  ].map(([url, title, text]) => `<a class="feature" href="${url}"><b>${title}</b><p>${text}</p><span aria-hidden="true">→</span></a>`).join('');
  const home = `<div class="intro">
    <div><div class="eyebrow">Electric Forest · Simulator guide</div>
    <h1>How the mesh works</h1><p>Pick a radio on the map, choose who should hear it, then tap <strong>Transmit</strong>. Open <strong>Delivery</strong> to trace each hop.</p>
    <form role="search" action="./"><label for="search">Search</label><input type="search" id="search" name="q" placeholder="Try airtime, GPS or Sherwood"></form></div>
    <section class="shortcuts" aria-label="Frequently asked questions"><div><h2>Common questions</h2><a href="faq.html">All FAQs →</a></div>${shortcuts}</section>
    </div>
    <div id="matches" hidden aria-live="polite"></div>
    <div id="library">
      <section><h2>Current research</h2>${highlights}</section>
      <section class="catalog"><h2>Browse by topic</h2>${nav()}</section>
    </div>`;
  await writeFile(join(out,'index.html'),layout('Simulator help and research',home));
  console.log('Built '+reports.length+' wiki pages and '+index.filter(r=>r.file.includes('#')).length+' searchable questions');
}
