// The wiki publishes the same reviewed Markdown as the repository.
// Only these named reports and referenced local charts become Pages assets.
import { readFile, writeFile, mkdir, cp } from 'node:fs/promises';
import { dirname, join, normalize } from 'node:path';
import { Marked, Renderer } from 'marked';

const sections = [
  ['Simulator help', [
    ['FAQ','Simulator FAQ'], ['README','Simulator guide'],
  ]],
  ['Current research', [
    ['DYNAMICS', 'What happens when a set ends?', 'Compare GPS requests, radio queues and local channel use as one stage empties.'],
    ['MOVEMENT', 'Who moves between stages?', 'Try two audience patterns and see how paths and walking speed affect movement.'],
    ['GPS-DYNAMICS', 'Which movement triggers a position?', 'Check GPS timing, thresholds and channel rules against EF27 and stock firmware.'],
    ['SQUAD-DYNAMICS', 'Where friends stand', 'See how grouping nearby friends changes private deliveries and Sherwood’s local meter.'],
    ['SQUADS', 'Squad sizes and radio placement', 'See how group membership, private GPS and where radios are carried affect a broadcast.'],
    ['SHERWOOD', 'Broadcasting from Sherwood Court', 'Compare 250 and 500 handhelds at the rail, follow individual misses and test the 40% theory.'],
    ['SHERWOOD-FIRMWARE', 'What fills the channel?', 'Check EF27 forwarding, private GPS, radio power and the local airtime meter against source and paired runs.'],
    ['CHANNEL-USE', 'Why utilization looks high', 'Compare a radio’s counter, detectable signal time and reports received from other radios.'],
    ['CAMP-AUDIT', 'Ten camp radios', 'Try the paired results for different crowds, camp layouts and EF27 experiments.'],
    ['DEMAND-VALIDATION', 'Traffic and GPS checks', 'Check what changes when a camp radio joins or a phone requests a text.'],
    ['RF-VALIDATION', 'Receiver and meter checks', 'Inspect weak links, radio timing and the comparison against the EF27 source.'],
  ]],
  ['Radio planning', [
    ['SIMULATION', 'How the model works'], ['CONFIGURATION','Which settings to try'], ['BEACONS','Camp beacon placement'],
    ['FESTIVAL','Festival planning'], ['FIELD','Field profiles'], ['BACK40','Back 40 to GA'], ['RANCH','Misses at Ranch Arena'],
  ]],
  ['Utilization and delivery', [
    ['OCCUPANCY','Where airtime goes'], ['BROADCAST','Message timing'], ['TRAFFIC','125 simultaneous requests'],
    ['GROWTH','Scaling to 800 radios'], ['QUEUE-AUDIT','Long group relays'], ['QUEUE-PRESSURE','What keeps queues full?'],
    ['TRAFFIC-AUDIT','Live traffic checks'],
  ]],
  ['Firmware', [
    ['FIRMWARE','EF27 and Meshtastic'], ['EF27-TRIAL','First firmware trials'], ['experiments/README','Patch review and build checks'],
    ['RECEIVER','Receiver timing'], ['LIVE-AUDIT','Firmware and RF audit'],
  ]],
  ['Map and methods', [
    ['TREES','Tree cover'], ['STRUCTURES','2026 vendors and structures'], ['RADIO-AUDIT','Path loss and site surveys'],
    ['PERFORMANCE','Phone performance'], ['REVIEW','Python simulator review'], ['REPORT','Original EF Mesh report'],
  ]],
];
const reports = sections.flatMap(([section, entries]) => entries.map(([id, name, description]) =>
  ({ src: id+'.md', file: (id === 'experiments/README' ? 'patches' : id.toLowerCase()) + '.html', name, description, section })));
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
const nav = current => sections.map(([section]) =>
    `<div class="section"><h2>${escape(section)}</h2><ul>${reports.filter(r => r.section===section).map(r =>
      `<li><a href="${r.file}"${current===r?' aria-current="page"':''}>${escape(r.name)}</a></li>`).join('')}</ul></div>`).join('');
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
  for (const file of ['camp-summary.csv','camp-audit.csv']) await cp(join(root,'out',file),join(out,file));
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
      return (local?.file ?? (['out/camp-summary.csv','out/camp-audit.csv'].includes(file) ? file.slice(4) :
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
    const historical = !faq && !r.description && !['README.md','SIMULATION.md','FIRMWARE.md','experiments/README.md'].includes(r.src);
    const body = `<div class="reading"><aside><a class="back" href="./">← Wiki home</a>
      <details class="browse"><summary>Browse the wiki</summary>${nav(r)}</details>
      ${toc.length ? '<div class="toc"><b>On this page</b>'+toc.join('')+'</div>' : ''}</aside>
      <article><div class="meta"><a href="./">${escape(r.section)}</a><a href="${git}blob/main/${r.src}">Markdown →</a></div>
${historical?'<p class="notice">Earlier study · Its settings and timing can differ from the current simulator. <a href="channel-use.html">Read the latest audit</a>.</p>':''}
      ${html.replace('<!-- compare -->',compare)}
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
  const home = `<div class="intro">
    <div><div class="eyebrow">Electric Forest · Simulator guide</div>
    <h1>How the mesh works</h1><p>Tap a radio on the map, choose <strong>Everyone</strong>, <strong>Group</strong> or <strong>Direct</strong>, then tap <strong>Transmit</strong>. Open <strong>Delivery</strong> to see who heard the message and where it got stuck.</p></div>
    <section class="shortcuts" aria-label="Frequently asked questions"><div><h2>Common questions</h2><a href="faq.html">Full FAQ →</a></div>${shortcuts}</section>
    </div>
    <form role="search" action="./"><label for="search">Search the wiki</label><input type="search" id="search" name="q" placeholder="Try “relay”, “GPS” or “Ranch”" autocomplete="off"></form>
    <div id="matches" hidden aria-live="polite"></div>
    <div id="library"><h2 class="directory">Current research</h2><div class="features">${reports.filter(r=>r.description).map((r,i)=>`<a href="${r.file}"><span>0${i+1} <i>→</i></span><b>${escape(r.name)}</b><p>${escape(r.description)}</p></a>`).join('')}</div>
    ${compare}<h2 class="directory">All guides and reports</h2><div class="catalog">${nav()}</div></div>`;
  await writeFile(join(out,'index.html'),layout('Simulator help and research',home));
  console.log('Built '+reports.length+' wiki pages and '+index.filter(r=>r.file.includes('#')).length+' searchable questions');
}
