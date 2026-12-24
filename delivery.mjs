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

const suggestions = {
  weak: 'Try moving the receiver to a clearing or raising a nearby camp beacon.',
  collision: 'Choose another test to check timing, or reduce traffic and try again.',
  halfDuplex: 'This radio cannot listen while sending. Check another send time.',
  queued: 'Try a shorter packet or a faster preset to reduce queue delays.',
  rejected: 'Try a lower text rate or a faster preset to clear the queue.',
  evicted: 'Try a lower text rate or a faster preset to clear the queue.',
};

export function deliveryReport({
  result,
  index,
  config,
  source,
  friend,
  dm,
  group,
  nodes,
  radioName,
  isolated,
  open,
  inspect,
  check,
  link,
  play,
  move,
  asSender,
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
    const { hits, misses, relays, replies } = summarize(t, targets);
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
      friend >= 0
        ? radioName(source) + ' → ' + radioName(friend)
        : radioName(source) + ' → ' + (group.length ? 'Group of ' + (group.length + 1) : 'Everyone');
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
      return (
        '<p>' +
        failure(s, states[origin], radio.threshold, radioName, loss) +
        '</p>' +
        (suggestions[cause] ? '<p class="advice">' + suggestions[cause] + '</p>' : '')
      );
    };
    const route = (states, id) =>
      routeTo(states, id)
        .map(
          (leg) =>
            `<div class="leg"><span>${radioName(leg.from)} → ${radioName(leg.to)}</span><b>${power(leg.dbm)} · ${seconds(leg.t)}</b></div>`,
        )
        .join('');
    function nodeInfo(id) {
      const s = f[id];
      const fromGroup = group.includes(id);
      const isReceiver = id !== source,
        got = decoded(s),
        canReply = fromGroup && got && source < config.users;
      let text = '';
      if (!isReceiver) text = '<p>' + explainReason(s) + '</p>';
      else if (got) {
        text = `<p>Received at ${seconds(s.at)} via ${radioName(s.parent)}. ${s.tx >= 0 ? 'Forwarded at ' + seconds(t.events[s.tx].t) + '.' : explainReason(s)}</p>${route(f, id)}`;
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
              : group.length
                ? 'Outside group'
                : id >= config.users
                  ? 'Camp beacon'
                  : 'Handheld';
      return `<div class="probe-node">
       <div class="probe-line"><b>${radioName(id)} · ${nodes[id].name}</b><span>${role}</span></div>
       ${playhead?.index === index ? '<p class="sub">At ' + seconds(playhead.time) + ' · ' + playhead.status(id) + '</p><h4>Final result</h4>' : ''}
       ${text}
       <div class="probe-actions">
         ${isReceiver ? '<button id="examine">Radio path</button>' : ''}
         <button id="moveSelected">Move</button>
         ${isReceiver ? '<button id="newSender">' + (canReply ? 'Reply to group' : 'Use as sender') + '</button>' : ''}
       </div>
       ${canReply ? '<p class="sub">Reply starts a new broadcast test from this member, keeping the same group and layout.</p>' : ''}</div>`;
    }
    const others = f.map((s, id) => id).filter((id) => id !== source);
    const groups = [
      ['targets', group.length ? 'Group' : 'Recipients', targets],
      ['misses', 'Missed', misses],
      ['relays', 'Relays', relays.map((e) => e.from)],
      ['all', 'All radios', [source, ...others]],
    ];
    const unselected = groups.filter(([, , ids]) => ids.length);
    const initial = targets.includes(chosen) ? 'targets' : 'all';
    const log = t.events
      .map(
        (ev, k) => `<button data-event="${k}">
      <span>${k + 1}</span><span>${radioName(ev.from)}<small>${ev.reply ? 'ACK · ' : ''}${ev.wave ? 'Relay ' + ev.wave : ev.reply ? 'Reply' : 'Sender'} · ${ev.received.length} new decodes</small></span>
      <b>${seconds(ev.t)}</b></button>`,
      )
      .join('');
    open(
      headline,
      `<div class="probe-report">
     <div class="probe-line"><b>${summary}</b><span>Test ${index + 1} · ${t.at} s</span></div>
     ${config.probeText ? '<p class="story-message">“' + config.probeText + '” · ' + probeSize(config, dm) + ' B</p>' : ''}
     <div class="probe-result ${received ? '' : 'bad'}">${desc}</div>
     <div class="probe-line"><span>${relays.length} relays${replies.length ? ' · ' + replies.length + ' ACK transmissions' : ''}</span>
     <span>${first ? 'Wait ' + seconds(first.t) + ' · Air ' + ((first.end - first.t) * 1000).toFixed(3) + ' ms' : 'Never went on air'}</span></div>
     ${group.length ? '<p class="sub">The broadcast reached ' + t.heard + ' handhelds in total. Only your group counts toward delivery.</p>' : ''}
     <button id="testPhysics" class="outline">Test height &amp; assumptions</button>
     <div id="receiver-list"><select aria-label="Filter radios" id="receiverFilter">${unselected.map(([v, n, ids]) => `<option value="${v}" ${initial === v ? 'selected' : ''}>${n} · ${ids.length}</option>`).join('')}</select>
     <select id="receiverId" aria-label="Inspect radio"></select></div>
     <div id="probeNode"></div>
     <button id="repeat" class="accent">${first ? 'Replay test ' + (index + 1) : 'Show test ' + (index + 1)}</button>
     ${log ? `<details id="order"><summary>Transmission order · ${t.events.length} sends</summary><p class="sub">Tap a send to jump to its start. New decodes count each radio once per direction, including camp relays.</p><div id="eventList">${log}</div></details>` : ''}
     <h3>Eight send times</h3>
     <p class="sub">${tally}. ${isolated ? 'Propagation only. Each test has a fresh channel with no background traffic.' : 'Tests start 30 seconds apart alongside other traffic.'}</p>
     <div id="trials">${tests}</div>
     <p class="sub">Green means complete. Amber means partial delivery or a missing acknowledgment. Red means no intended recipient heard the packet.</p>
     ${friend >= 0 ? '<button class="outline" id="changeMode">' + (dm ? 'Try a tracked broadcast' : 'Try a direct message') + '</button>' : ''}
   </div>`,
    );
    const choose = (id) => {
      $('probeNode').innerHTML = nodeInfo(id);
      if ($('examine'))
        $('examine').onclick = () => {
          const s = f[id];
          link(id, {
            from: s.parent >= 0 ? s.parent : s.via >= 0 ? s.via : source,
            snapshot: s.snapshot >= 0 ? s.snapshot : t.snapshot,
            level: s.dbm ?? s.best,
          });
        };
      $('moveSelected').onclick = () => move(id);
      if ($('newSender'))
        $('newSender').onclick = () =>
          asSender(id, source < config.users && group.includes(id) && decoded(f[id]), index);
    };
    const picker = (id) => {
      const ids = groups.find(([v]) => v === $('receiverFilter').value)[2];
      $('receiverId').innerHTML = ids
        .map(
          (i) =>
            `<option value="${i}">${radioName(i)} · ${i === source ? 'Sender' : decoded(f[i]) ? 'Heard' : 'Missed'}${i !== source ? ' · ' + trialsFor(i) + '/8' : ''}</option>`,
        )
        .join('');
      if (ids.includes(id)) $('receiverId').value = id;
      choose(+$('receiverId').value);
    };
    $('receiverFilter').onchange = () => picker();
    $('receiverId').onchange = () => choose(+$('receiverId').value);
    picker(chosen);
    $('testPhysics').onclick = () => check(index, +$('receiverId').value);
    $('repeat').onclick = () => play(index);
    if ($('eventList'))
      $('eventList').onclick = (e) => {
        const item = e.target.closest('[data-event]');
        if (item) play(index, t.events[+item.dataset.event].t, +item.dataset.event);
      };
    if ($('changeMode')) $('changeMode').onclick = () => inspect(index);
    for (const [i, b] of [...$('trials').children].entries())
      b.onclick = () => {
        const id = +$('receiverId').value;
        index = i;
        show(focus < 0 && group.length === 0 && friend < 0 ? -1 : id);
      };
  }
  show();
}
