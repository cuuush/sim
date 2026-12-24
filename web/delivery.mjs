import { probeSize } from './frames.mjs';
import { recipients } from './audience.mjs';
import { explainReason } from './network.mjs';
import { modem } from './rf.mjs';

const seconds = (t) => (t < 1 ? Math.round(t * 1000) + ' ms' : t.toFixed(2) + ' s');
const power = (db) => db.toFixed(1) + ' dBm';
const decoded = (s) => s.at !== null;

export function summarize(trial, ids) {
  const hits = ids.filter((id) => decoded(trial.forward[id]));
  const misses = ids.filter((id) => !decoded(trial.forward[id]));
  const relays = trial.events.filter((e) => !e.reply && e.wave > 0);
  const replies = trial.events.filter((e) => e.reply);
  return { hits, misses, relays, replies };
}

export function routeTo(states, id) {
  const legs = [];
  for (let s = states[id]; s && s.parent >= 0 && legs.length < states.length; s = states[id]) {
    legs.unshift({ from: s.parent, to: id, t: s.at, dbm: s.dbm });
    id = s.parent;
  }
  return legs;
}

// For a miss, explain the strongest completed opportunity. Never infer a
// collision or a blocked relay merely from the sender/receiver distance.
export function failure(state, origin, threshold, name, loss) {
  if (state.reason === 'unsent') return explainReason(origin);
  let text = explainReason(state);
  if (state.best == null || state.via < 0) return text;
  text += ' Best signal from ' + name(state.via) + ' was ' + power(state.best) + '.';
  if (state.reason === 'weak') {
    text += ' It fell ' + (threshold - state.best).toFixed(1) + ' dB short of ' + power(threshold) + '.';
    if (loss) {
      const terms = [
        ['Woodland', loss.forest],
        ['Crowds', loss.crowd],
        ['Vehicle roofs', loss.vehicle],
        ['Terrain', loss.terrain],
        ['Body shielding', loss.body],
      ];
      const significant = terms
        .filter(([, v]) => v >= 1)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2);
      if (significant.length)
        text += ' ' + significant.map(([k, v]) => k + ' cost ' + v.toFixed(1) + ' dB').join('. ') + '.';
    }
  } else if (state.reason === 'collision' && Number.isFinite(state.interference)) {
    text += ' ' + name(state.blocker) + ' overlapped at ' + power(state.interference) + '.';
  }
  return text;
}

// Count the first successful copy at each intended recipient. A radio
// transmitting a redundant copy is still a relay but earns no extra hits.
// A location with many misses can simply have many targets, so keep the
// denominator. Location names are the map's labels for this snapshot.
export function deliveryBreakdown(trial, ids, source, nodes) {
  const { hits, misses, relays, replies } = summarize(trial, ids);
  const direct = hits.filter((id) => trial.forward[id].parent === source);
  const forwarded = hits.filter((id) => trial.forward[id].parent !== source);
  const viaCamp = forwarded.filter((id) =>
    firstPath(trial.forward, id)
      .slice(1, -1)
      .some((node) => nodes[node].beacon),
  );
  const areas = new Map();
  for (const id of ids) {
    const name = nodes[id].name;
    if (!areas.has(name)) areas.set(name, { name, total: 0, missed: [] });
    const area = areas.get(name);
    area.total++;
    if (!decoded(trial.forward[id])) area.missed.push(id);
  }
  const gaps = [...areas.values()]
    .filter((a) => a.missed.length)
    .sort((a, b) => b.missed.length - a.missed.length || a.total - b.total);
  return { hits, misses, direct, forwarded, viaCamp, relays, replies, gaps };
}

// A first path can include non-members and camp clients. Never substitute
// the strongest later duplicate when explaining a successful delivery.
export function firstPath(states, id) {
  const legs = routeTo(states, id);
  return legs.length ? [legs[0].from, ...legs.map((leg) => leg.to)] : [];
}

const suggestions = {
  weak: 'Try a higher camp antenna or move a camp radio closer. Test both directions.',
  collision: 'Try another send time or a faster preset. More relays can cause more overlaps.',
  halfDuplex: 'This radio was sending at the same time. Check another send time.',
  queued: 'Try a shorter packet or a faster preset to reduce queue delays.',
  rejected: 'Try a lower text rate or a faster preset to clear the queue.',
  evicted: 'Try a lower text rate or a faster preset to clear the queue.',
  cutoff: 'Try an earlier send time to let the message finish.',
};
const causes = {
  weak: 'Signal too weak',
  collision: 'Signals overlapped',
  halfDuplex: 'Receiver was transmitting',
  queued: 'Still waiting to send',
  rejected: 'Queue full',
  evicted: 'Replaced in the queue',
  cutoff: 'Time ran out',
};

const receipt = {
  suppressed: 'It heard another copy and cancelled its own resend.',
  hopLimit: 'The packet reached its hop limit here.',
  relayOff: 'Forwarding is off on this radio.',
  rejected: 'Its queue was too full to forward a copy.',
  evicted: 'A higher priority message replaced its queued copy.',
  queued: 'Its copy was still waiting to be forwarded.',
};

function chart(desc, breakdown) {
  const { hits, direct, forwarded, misses } = breakdown;
  const total = hits.length + misses.length;
  if (total === 1) return '<div class="probe-result ' + (hits.length ? '' : 'bad') + '">' + desc + '</div>';
  const slice = (n) => (100 * n) / total + '%';
  return `<div class="delivery-head">
     <div class="delivery-pie" aria-hidden="true" style="--direct:${slice(direct.length)}; --received:${slice(hits.length)}"></div>
     <div><div class="probe-result ${hits.length ? '' : 'bad'}">${desc}</div>
     <div class="delivery-key"><span>${direct.length} direct</span><span>${forwarded.length} via relay</span><span>${misses.length} missed</span></div></div>
  </div>`;
}

export function deliveryReport({
  result,
  index,
  config,
  source,
  friend,
  dm,
  group,
  nodes: displayed,
  nodesAt,
  radioName,
  isolated,
  open,
  inspect,
  check,
  link,
  play,
  move,
  asSender,
  locate,
  lossAt,
  playhead,
  focus = -1,
}) {
  const $ = (id) => document.getElementById(id);
  const targets = recipients(config.users, source, friend >= 0 ? [friend] : group);
  const trials = result.trials;
  const radio = modem(config);
  const headline = dm
    ? 'Direct message'
    : group.length
      ? 'Group broadcast'
      : friend >= 0
        ? 'Tracked broadcast'
        : 'Channel broadcast';
  const trialsFor = (id) => trials.filter((t) => decoded(t.forward[id])).length;
  function show(selected = focus) {
    const t = trials[index],
      f = t.forward;
    const nodes = nodesAt?.(t.snapshot) ?? displayed;
    const breakdown = deliveryBreakdown(t, targets, source, nodes);
    const { hits, misses, viaCamp, relays, replies, gaps } = breakdown;
    const chosen = selected >= 0 ? selected : friend >= 0 ? friend : (misses[0] ?? hits[0]);
    const first = t.events[0];
    const received = hits.length;
    const acked = t.reply.length > 0;
    const desc =
      friend >= 0
        ? (received ? 'Received' : 'Missed') +
          (dm && received ? (acked ? ' · ACK returned' : ' · ACK missed') : '')
        : received + ' of ' + targets.length + ' received';
    const summary =
      radioName(source) +
      ' → ' +
      (friend >= 0 ? radioName(friend) : group.length ? 'Group of ' + (group.length + 1) : 'Everyone');
    const tally =
      friend >= 0
        ? result.delivered +
          ' of ' +
          trials.length +
          ' arrived' +
          (dm ? ' · ' + result.confirmed + ' acknowledged' : '')
        : trials.reduce((n, x) => n + Number(targets.every((id) => decoded(x.forward[id]))), 0) +
          ' of ' +
          trials.length +
          ' reached every recipient';
    const tests = trials
      .map((p, i) => {
        const n = targets.reduce((total, id) => total + Number(decoded(p.forward[id])), 0);
        const cls = !n ? 'missed' : n < targets.length || (dm && !p.reply.length) ? 'partial' : '';
        return `<button class="${cls}" aria-pressed="${index === i}" aria-label="Test ${i + 1}, ${n} of ${targets.length} received${dm ? (p.reply.length ? ', ACK returned' : ', no ACK') : ''}">${i + 1}</button>`;
      })
      .join('');
    const renderMiss = (states, id, origin) => {
      const s = states[id];
      const cause = s.reason === 'unsent' ? states[origin].reason : s.reason;
      const loss = cause === 'weak' && s.via >= 0 ? lossAt(s.via, id, s.snapshot) : null;
      const advice =
        cause === 'weak' && config.hops === 0
          ? 'Allow one relay hop and repeat the test. At zero hops only the sender transmits.'
          : cause === 'weak' && !config.beacons
            ? 'Try a camp radio in a spot that can hear both ends. Test the return path too.'
            : suggestions[cause];
      const short =
        cause === 'weak' && Number.isFinite(s.best)
          ? ' · ' + (radio.threshold - s.best).toFixed(1) + ' dB short'
          : '';
      return `<p class="delivery-weak">${causes[cause] ?? 'No delivery'}${short}</p>
        ${advice ? '<p class="advice">' + advice + '</p>' : ''}
        <details><summary>Signal evidence</summary><p class="sub">${failure(s, states[origin], radio.threshold, radioName, loss)}</p></details>`;
    };
    const route = (states, id) => {
      const ids = firstPath(states, id);
      const hops = ids.length - 2;
      return `<p class="delivery-route">${ids.map(radioName).join(' → ')}</p>
        <p class="sub">${hops > 0 ? hops + (hops === 1 ? ' relay' : ' relays') : 'Direct'} · ${seconds(states[id].at)} from send request</p>`;
    };
    function nodeInfo(id) {
      const s = f[id];
      const fromGroup = group.includes(id);
      const isReceiver = id !== source,
        got = decoded(s),
        canReply = fromGroup && got && source < config.users;
      let text;
      if (!isReceiver) text = '<p>' + explainReason(s) + '</p>';
      else if (got) {
        const forwarded = s.tx >= 0 ? 'Forwarded at ' + seconds(t.events[s.tx].t) + '.' : receipt[s.reason];
        text = route(f, id) + (forwarded ? '<p class="sub">' + forwarded + '</p>' : '');
      } else text = renderMiss(f, id, source);
      if (dm && id === friend && got) {
        text +=
          '<h4>Return acknowledgment</h4>' +
          (acked
            ? route(t.backward, source)
            : t.backward
              ? renderMiss(t.backward, source, friend)
              : '<p>No reply was generated.</p>');
      }
      const role =
        id === source
          ? 'Sender'
          : fromGroup
            ? 'Group member'
            : id === friend
              ? 'Recipient'
              : id >= config.users
                ? 'Camp beacon'
                : group.length
                  ? 'Outside group'
                  : 'Handheld';
      return `<div class="probe-node">
       <div class="probe-line"><b>${radioName(id)} · ${nodes[id].name}</b><span>${role}</span></div>
       ${playhead?.index === index ? '<p class="sub">At ' + seconds(playhead.time) + ' · ' + playhead.status(id) + '</p><h4>Final result</h4>' : ''}
       ${text}
       ${isReceiver ? '<p class="sub">Received in ' + trialsFor(id) + ' of ' + trials.length + ' tests.</p>' : ''}
       <div class="probe-actions">
         ${locate ? '<button id="locateReceiver">Show on map</button>' : ''}
         ${isReceiver ? '<button id="examine">Inspect link</button>' : ''}
         ${canReply ? '<button id="newSender">Reply to group</button>' : ''}
       </div>
       <div class="delivery-edits">
         <button id="moveSelected">Move radio</button>
         ${isReceiver && !canReply ? '<button id="newSender">Use as sender</button>' : ''}
       </div></div>`;
    }
    const groups = [
      ['targets', group.length ? 'Group' : 'Recipients', targets],
      ['misses', 'Missed', misses],
      ['relays', 'Forwarded', relays.map((e) => e.from)],
      ['all', 'All radios', [source, ...f.map((_, id) => id).filter((id) => id !== source)]],
      ...(misses.length > 1 && first ? gaps.slice(0, 3).map((g, i) => ['gap-' + i, g.name, g.missed]) : []),
    ];
    const unselected = groups.filter(([, , ids]) => ids.length);
    const initial = !targets.includes(chosen)
      ? 'all'
      : misses.includes(chosen) && !group.length && friend < 0
        ? 'misses'
        : 'targets';
    const areaLinks =
      misses.length > 1 && first
        ? `<div class="delivery-areas" aria-label="Areas with most missed recipients">${gaps
            .slice(0, 3)
            .map(
              (g, i) =>
                `<button data-gap="${i}"><span>${g.name}</span><b>${g.missed.length} of ${g.total} missed ›</b></button>`,
            )
            .join('')}</div>`
        : '';
    const log = t.events
      .map(
        (ev, k) => `<button data-event="${k}">
        <span>${k + 1}</span><span>${radioName(ev.from)}<small>${ev.reply ? 'ACK · ' : ''}${ev.wave ? 'Forwarded' : ev.reply ? 'Reply' : 'Sender'} · ${ev.received.length} new receivers</small></span>
        <b>${seconds(ev.t)}</b></button>`,
      )
      .join('');
    open(
      headline,
      `<div class="probe-report">
        <div class="probe-line"><b>${summary}</b><span>Test ${index + 1} · ${t.at} s</span></div>
        ${config.probeText ? '<p class="story-message">“' + config.probeText + '” · ' + probeSize(config, dm) + ' B</p>' : ''}
        ${chart(desc, breakdown)}
        ${group.length ? '<p class="sub">Only your group counts here. ' + t.heard + ' handhelds heard it across the mesh.</p>' : ''}
        ${areaLinks}
        <div id="receiver-list"><select aria-label="Filter radios" id="receiverFilter">${unselected.map(([v, n, ids]) => `<option value="${v}" ${initial === v ? 'selected' : ''}>${n} · ${ids.length}</option>`).join('')}</select>
        <select id="receiverId" aria-label="Inspect radio"></select></div>
        <input id="receiverSearch" type="search" autocomplete="off" aria-label="Find radio by name, number or area" placeholder="Find a radio number or area" hidden>
        <div id="probeNode"></div>
        <button id="repeat" class="accent">${first ? 'Replay test ' + (index + 1) : 'Show test ' + (index + 1)}</button>
        ${relays.length ? `<p class="sub">${relays.length} ${relays.length === 1 ? 'radio acted as a relay' : 'radios acted as relays'} by forwarding the message.${viaCamp.length ? ' The first copy passed through camp for ' + viaCamp.length + (viaCamp.length === 1 ? ' recipient.' : ' recipients.') : ''}</p>` : ''}
        ${
          log
            ? `<details id="order"><summary>Transmission order · ${t.events.length} ${t.events.length === 1 ? 'send' : 'sends'}</summary>
          <p class="sub">Tap a send to jump to it. Wait ${seconds(first.t)} · airtime ${((first.end - first.t) * 1000).toFixed(3)} ms for the first packet.${replies.length ? ' Includes ' + replies.length + ' ACK transmissions.' : ''} New receivers count each radio once per direction, including camp clients.</p><div id="eventList">${log}</div></details>`
            : ''
        }
        <h3>Compare send times</h3>
        <p class="sub">${tally}. ${isolated ? 'Each test has its own channel with no background traffic.' : 'Tests start 30 seconds apart alongside other traffic.'}</p>
        <div id="trials">${tests}</div>
        <p class="sub">Green means complete. Amber means partial delivery or a missing acknowledgment. Red means no intended recipient heard the packet.</p>
        ${friend >= 0 ? '<button class="outline" id="changeMode">' + (dm ? 'Try a tracked broadcast' : 'Try a direct message') + '</button>' : ''}
        <button id="testPhysics" class="outline">Test height &amp; assumptions</button>
      </div>`,
    );
    let current = chosen;
    const choose = (id) => {
      current = id;
      $('probeNode').innerHTML = nodeInfo(id);
      if ($('examine'))
        $('examine').onclick = () => {
          const s = f[id];
          link(id, {
            from: s.parent >= 0 ? s.parent : s.via >= 0 ? s.via : source,
            snapshot: s.snapshot >= 0 ? s.snapshot : t.snapshot,
            level: s.dbm ?? s.best,
            back: () => show(id),
          });
        };
      if ($('locateReceiver')) $('locateReceiver').onclick = () => locate(id, index);
      $('moveSelected').onclick = () => move(id);
      if ($('newSender'))
        $('newSender').onclick = () =>
          asSender(id, source < config.users && group.includes(id) && decoded(f[id]), index);
    };
    const filter = $('receiverFilter'),
      list = $('receiverId'),
      search = $('receiverSearch');
    function picker(id) {
      const ids = groups.find(([v]) => v === filter.value)[2];
      search.hidden = ids.length <= 24;
      const query = search.value.trim().toLowerCase();
      const matches = query
        ? ids.filter((i) => (radioName(i) + ' ' + nodes[i].name).toLowerCase().includes(query))
        : ids;
      list.innerHTML = matches
        .map(
          (i) =>
            `<option value="${i}">${radioName(i)} · ${i === source ? 'Sender' : decoded(f[i]) ? 'Heard' : 'Missed'} · ${nodes[i].name}</option>`,
        )
        .join('');
      list.disabled = !matches.length;
      $('probeNode').hidden = $('testPhysics').disabled = !matches.length;
      for (const button of $('body').querySelectorAll('[data-gap]'))
        button.setAttribute('aria-pressed', String(filter.value === 'gap-' + button.dataset.gap));
      if (!matches.length) {
        list.innerHTML = '<option>No matches</option>';
        return;
      }
      if (matches.includes(id)) list.value = id;
      choose(+list.value);
    }
    filter.onchange = () => {
      search.value = '';
      picker();
    };
    search.oninput = () => picker(current);
    list.onchange = () => choose(+list.value);
    for (const b of $('body').querySelectorAll('[data-gap]'))
      b.onclick = () => {
        const gap = gaps[+b.dataset.gap];
        search.value = '';
        filter.value = filter.value === 'gap-' + b.dataset.gap ? 'misses' : 'gap-' + b.dataset.gap;
        picker(gap.missed[0]);
      };
    picker(chosen);
    $('testPhysics').onclick = () => check(index, current);
    $('repeat').onclick = () => play(index);
    if ($('eventList'))
      $('eventList').onclick = (e) => {
        const item = e.target.closest('[data-event]');
        if (item) play(index, t.events[+item.dataset.event].t, +item.dataset.event);
      };
    if ($('changeMode')) $('changeMode').onclick = () => inspect(index);
    for (const [i, b] of [...$('trials').children].entries())
      b.onclick = () => {
        index = i;
        show(focus < 0 && !group.length && friend < 0 ? -1 : current);
      };
  }
  show();
}
