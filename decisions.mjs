import { wikiLinks } from './wiki.mjs';
import { benchmarkAt, benchmarkNote } from './benchmark.mjs';
// Coverage always scores the selected audience. Keep direct reception and
// end-to-end delivery separate, including when one member is a camp client.
import { missedRadios } from './miss-reasons.mjs';
import { recipients } from './audience.mjs';
import { firmwareLabel } from './firmware.mjs';
import { hopColors } from './hops.mjs';
const $ = (id) => document.getElementById(id);
const miss = hopColors.length;
export const tones = [...hopColors, '#ff8b84'];

// A first-reception route omits other transmitters. Count the original
// message's actual relays, including those with no new receivers.
function messageRelays(trial, id) {
  return trial.events.filter((e) => e.from === id && e.wave && !e.reply && !e.receipt);
}
export function relayAction(trial, id, radioName, sent = messageRelays(trial, id)) {
  const s = trial.forward[id];
  if (sent.length > 1)
    return 'Forwarded ' + sent.length + ' times · ' + sent[0].t.toFixed(2) + '–' + sent.at(-1).t.toFixed(2) + ' s';
  if (sent.length) return 'Forwarded at ' + sent[0].t.toFixed(2) + ' s · Hop ' + sent[0].wave;
  const dupe = trial.events[s.cancelledByTx];
  if (s.reason === 'suppressed' && dupe)
    return 'Cancelled after hearing ' + radioName(dupe.from) + ' at ' + dupe.end.toFixed(2) + ' s';
  return (
    {
      suppressed: 'Cancelled after hearing a duplicate',
      hopLimit: 'Received with no hops left',
      weak: 'Signal too weak',
      halfDuplex: 'Busy transmitting during reception',
      locked: 'Already receiving another packet',
      collision: 'Overlapping signals blocked reception',
      directed: 'A different next hop was requested',
      answered: 'Cancelled when the acknowledgment arrived',
      destination: 'This radio was the destination',
      relayOff: 'Forwarding disabled',
      rejected: 'Transmit queue full',
      phoneLimited: 'Phone limit · one text per 2 s',
      evicted: 'Replaced by a higher priority packet',
      queued: 'Still queued at cutoff',
      cutoff: 'Transmission incomplete at cutoff',
      unsent: 'No transmission',
    }[s.reason] ?? 'No forward recorded'
  );
}

export function campForwarding(trial, source, nodes, radioName) {
  if (!trial.events.length) return '';
  let forwarded = 0;
  const rows = [];
  for (const [id, node] of nodes.entries()) {
    if (!node.beacon || id === source) continue;
    const sent = messageRelays(trial, id);
    if (sent.length) forwarded++;
    rows.push(`<button type="button" data-camp-relay="${id}"><b>${radioName(id)} · ${node.name}</b>
      <span>${relayAction(trial, id, radioName, sent)}</span></button>`);
  }
  if (!rows.length) return '';
  return `<details class="camp-relays">
    <summary>Camp beacons · ${forwarded} of ${rows.length} forwarded</summary>
    <p class="sub">Camp beacons use Client mode. ALL means eligible to relay. Hearing a duplicate can cancel a queued copy of a public text. Times start at the request.</p>
    ${rows.join('')}</details>`;
}

export function coverageCounts(preview, users, audience) {
  const ids = recipients(users, preview.source, audience);
  const counts = tones.map(() => 0);
  for (const id of ids) {
    const d = preview.depth[id];
    counts[d < 0 ? miss : d - 1]++;
  }
  return { counts, total: ids.length, hits: ids.length - counts[miss], ids };
}
export function reachCard(preview, users, audience, replayAvailable = false) {
  const { counts, total, hits } = coverageCounts(preview, users, audience);
  let n = 0;
  const slices = counts.map(
    (count, i) => (i === miss && preview.trial?.truncated ? '#9bacb7' : tones[i]) +
      ' ' + (100 * n) / total + '% ' + (100 * (n += count)) / total + '%',
  );
  return (
    '<span class="mini-pie" style="background:conic-gradient(' +
    slices.join(',') +
    ')" aria-hidden="true"></span>' +
    '<span class="count-label"><b>' +
    (replayAvailable ? (preview.trial?.live ? 'Last · ' : 'Next · ') : 'Preview · ') +
    hits +
    '/' +
    total +
    '</b><small class="' +
    (counts[miss] ? 'gap' : '') +
    '">' +
    (counts[miss] ? counts[miss] + (preview.trial?.truncated ? ' unresolved' : ' missed') : counts[0] + ' direct') +
    ' · By area ›</small></span>'
  );
}
export function areasFor(preview, users, audience, nodes) {
  const { ids } = coverageCounts(preview, users, audience);
  const byArea = new Map();
  for (const id of ids) {
    const name = nodes[id].name;
    if (!byArea.has(name)) byArea.set(name, { name, ids: [], direct: 0, misses: [] });
    const row = byArea.get(name);
    row.ids.push(id);
    if (preview.depth[id] === 1) row.direct++;
    if (preview.depth[id] < 0) row.misses.push(id);
  }
  return [...byArea.values()].sort(
    (a, b) => b.misses.length - a.misses.length || b.ids.length - a.ids.length,
  );
}
export function areaReport({
  open,
  preview,
  c,
  nodes,
  audience,
  radioName,
  inspect,
  study,
  place,
  isolated,
  compare,
}) {
  const areas = areasFor(preview, c.users, audience, nodes);
  const { counts, total, hits, ids } = coverageCounts(preview, c.users, audience);
  const pending = preview.trial.truncated;
  const { senderMeter, senderBusy } = preview.trial;
  const request = preview.trial.live
    ? 'Network Load forecast at ' + preview.trial.at + ' s'
    : Number.isFinite(c.probeAt)
      ? 'Request at ' + c.probeAt + ' s'
      : 'Next send · test ' + (preview.testIndex + 1) + ' of 8';
  open(
    'Reach by area',
    `
    <p>${radioName(preview.source)} · ${c.preset} · ${c.hops} hops · ${isolated ? 'Propagation only' : 'With traffic'}</p>
    <div class="power-readout"><div><b>${counts[0]}</b>Direct</div><div><b>${hits - counts[0]}</b>Via another radio</div><div><b class="gap">${total - hits}</b>${pending ? 'Unresolved' : 'Missed'}</div></div>
    ${
      compare
        ? `<div class="quiet-pair"><b>With traffic · ${hits}/${total} received</b>
      <b id="quietResult" role="status">Checking quiet channel…</b>
      <small id="quietDelta"></small>
      <small>${senderMeter == null ? 'Detectable airtime' : 'Sender radio meter'} ${(senderMeter ?? senderBusy).toFixed(1)}% at request · ${preview.trial.events.length ? preview.trial.events[0].t.toFixed(2) + ' s to first TX' : 'No transmission'} </small></div>`
        : ''
    }
    <p class="sub">${request} to ${total} ${audience.length ? 'selected' : 'other'} ${total === 1 ? 'radio' : 'radios'}. ${pending ? 'Packets were still pending at cutoff. ' : ''}Select an area to inspect a receiver.</p>
    <button id="trySettings" class="accent">Test modem &amp; hop settings</button>
    ${campForwarding(preview.trial, preview.source, nodes, radioName)}
    ${!pending && hits < total ? '<p class="sub">Each miss shows what happened to the strongest copy.</p>' : ''}
    <div class="district-list">${areas
      .map(
        ({ name, ids, misses }, i) => `
      <button data-area="${i}"><span>${name}</span><b>${ids.length - misses.length} / ${ids.length}</b>
      <small class="${misses.length ? 'gap' : ''}">${misses.length ? misses.length + (pending ? ' unresolved' : ' missed') : 'All reached'} ›</small>
      ${!pending && misses.length ? '<span class="area-why">' + missedRadios(preview.trial, misses) + '</span>' : ''}</button>`,
      )
      .join('')}</div>
    ${c.beacons < 20 ? '<button class="outline" id="tryCamp">Test a camp beacon location</button>' : ''}`,
    false,
    `<h3>Reading the reach chart</h3>
    ${preview.trial.live ? '<p>This forecast uses the queues and radio activity at the displayed Network Load time. Transmit takes a fresh reading if the clock has moved. Replay keeps the original result.</p>' : ''}
    <p>Direct counts recipients who heard the original sender. A relay forwards a copy to another radio. A recipient who first heard that copy counts under Via another radio.</p>
    <p>The quiet comparison uses the same sender, audience, settings and terrain. Only this message, its retries and relays contend. Removing other traffic also changes relay timing and can change which path works. A quiet-only receiver may have lost an intermediate relay. A receiver can also succeed only with traffic when timing changes the relay order. Each count describes one send.</p>
    <p>The sender radio meter uses the same six ten-second buckets as Live, sampled at the request. Each receiver hears different interference. ${senderBusy == null ? '' : `Signals were detectable for ${senderBusy.toFixed(1)}% of the preceding minute, including signals the radio could not count.`}</p>
    <p>Already receiving means the radio had locked onto a competing packet. Interference means overlapping signals prevented decoding. Transmitting means the radio needed to listen while sending. Too weak means no completed copy reached its sensitivity threshold. Open Packet trace to inspect individual attempts.</p>
    <p>Counts include only radios in this layout. An area with no radios has no sample. On moving routes, names refer to the displayed snapshot.</p>
    <p>Select an area to inspect a missed radio first, or trace an example route if everyone was reached. Try a different modem, hop limit or camp location with the same sender.</p>
    ${wikiLinks('reach', 'misses', 'route', 'meter')}`,
  );
  compare?.(ids);
  $('trySettings').onclick = () => study();
  if ($('tryCamp')) $('tryCamp').onclick = () => place();
  for (const btn of $('body').querySelectorAll('[data-camp-relay]'))
    btn.onclick = () => inspect(+btn.dataset.campRelay);
  for (const btn of $('body').querySelectorAll('[data-area]'))
    btn.onclick = () => {
      const area = areas[+btn.dataset.area];
      inspect(area.misses[0] ?? area.ids[0]);
    };
}

export function experiment({
  liveTrial,
  open,
  request,
  c,
  source,
  radioName,
  isolated,
  dm,
  audience,
  nodes,
  scope,
  candidate,
  apply,
}) {
  const title = candidate ? 'Beacon test · ' + candidate.name : 'Modem & hop test';
  const ids = scope ?? audience;
  const target =
    ids.length === 1 ? radioName(ids[0]) : ids.length ? 'Group of ' + (ids.length + 1) : 'Everyone';
  const location = ids.length === 1 ? nodes[source].name + ' → ' + nodes[ids[0]].name : nodes[source].name;
  const at = liveTrial ? benchmarkAt : c.probeAt;
  const oneSend = Number.isFinite(at);
  const timing = oneSend ? 'one request at ' + at + ' s' : 'the same eight send times';
  open(
    title,
    `<p>${radioName(source)} → ${target}<br>${location} · ${isolated ? 'Propagation only' : 'With traffic'} · ${firmwareLabel(c, true)}</p>
    ${liveTrial ? '<p class="sub">' + benchmarkNote + '</p>' : ''}
    <p class="sub">${candidate ? 'Try one extra camp radio at this point. The height is measured from local ground.' : c.firmware === 'stock' ? 'Stock allows up to seven relay hops.' : 'EF27 limits forwarding to three hops. Higher limits are hypothetical.'} Each row runs ${timing}. Tap a row to ${candidate ? 'add that beacon' : 'apply its settings'}.</p>
    <table class="checks plan"><thead><tr><th>${candidate ? 'Height' : 'Preset · hops'}</th><th>Received</th>${dm ? '<th>ACK</th>' : ''}<th>Air / send</th></tr></thead><tbody id="planRows"></tbody></table>
    <p id="checkStatus" role="status">Running test…</p>
    <p class="sub">${oneSend ? 'One send cannot establish reliability.' : 'The eight trials share radio paths, so small differences can be timing effects.'}</p>`,
    false,
    `<h3>Reading the comparison</h3>
    <p>Received counts deliveries observed before cutoff. ${dm ? 'ACK counts confirmations that made it back to the sender. A message can arrive even if its acknowledgment is lost. ' : ''}</p>
    <p>Air / send sums transmission time for the message, forwarded copies and any acknowledgment. Overlapping transmissions count separately. A small gain in reach can mean more time on the channel.</p>
    ${wikiLinks(candidate ? 'placement' : 'settings')}`,
  );
  request({ plan: true, candidate, scope }, (r) => {
    const row = $('planRows').insertRow();
    const label = candidate
      ? r.current
        ? 'No change'
        : r.radioHeight + ' m · ' + Math.round(r.radioHeight / 0.3048) + ' ft'
      : (r.preset ?? c.preset) + ' · ' + (r.hops ?? c.hops);
    row.className = r.current ? 'highlight' : '';
    row.innerHTML =
      '<td>' +
      (r.current ? label + '<small>Current</small>' : '<button>' + label + ' ›</button>') +
      '</td><td>' +
      (r.total <= 80 ? r.hits + ' / ' + r.total : r.percent.toFixed(1) + '%') +
      '</td>' +
      (dm ? '<td>' + r.confirmed + '/' + r.n + '</td>' : '') +
      '<td>' +
      r.airtime.toFixed(2) +
      ' s</td>';
    if (!r.current) row.querySelector('button').onclick = () => apply(r);
    return 'Running test…';
  });
}
