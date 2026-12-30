import { wikiLinks } from './wiki.mjs';
import { copyEvidence, missedRadios } from './miss-reasons.mjs';
import { probeSize } from './frames.mjs';
import { recipients, routingModes } from './audience.mjs';
import { broadcastStatus, transmissionLabel } from './replay.mjs';
import { queueNote, removalRow, waitNote } from './relay-wait.mjs';
import { hopColor } from './hops.mjs';
import { explainReason } from './network.mjs';
import { receivers } from './receivers.mjs';
import { firstPath } from './preview.mjs';
import { campForwarding, relayAction } from './decisions.mjs';

const seconds = (t) => (t < 1 ? Math.round(t * 1000) + ' ms' : t.toFixed(2) + ' s');
const power = (db) => db.toFixed(1) + ' dBm';
const decoded = (s) => Number.isFinite(s?.at);

export function broadcastEvidence(trial, retry) {
  const heard = retry
    ? '<b>' + broadcastStatus(trial) + '.</b> '
    : trial.firstOverheard == null
      ? ''
      : '<b>The sender heard a relay at ' + seconds(trial.firstOverheard) + '.</b> ';
  return (
    '<p class="sub">' +
    heard +
    'No individual ACKs. Only the simulator shows who received this broadcast.</p>'
  );
}

function routingEvidence(routing, name, firstOverheard) {
  if (!routing) return '';
  const { mode, via, reason, attempts, ackAttempts, fallback, echo, trace, learnedVia, learning } = routing;
  const first = via >= 0 ? 'Next hop ' + name(via) : 'Flood';
  const sends = attempts + (attempts === 1 ? ' DM send' : ' DM sends');
  const ackSends = ackAttempts + (ackAttempts === 1 ? ' ACK send' : ' ACK sends');
  return `<details id="routeEvidence">
    <summary>${first} · ${sends}${fallback ? ' · Flood fallback' : ''}</summary>
    <p class="sub"><b>${routingModes[mode]}</b> · ${reason}${routing.neighborAge == null ? '' : ' Neighbor last heard directly ' + seconds(routing.neighborAge) + ' before route selection.'}</p>
    ${trace ? '<p class="sub">Traceroute · ' + trace +
      (routing.traceWait == null ? '' : ' Discovery took ' + seconds(routing.traceWait) +
       ' before DM submission. Delivery times include that wait.') + '</p>' : ''}
    <p class="sub">${sends} from the sender · ${ackSends} from the recipient. Counts include retries.</p>
    ${fallback ? '<p class="sub">A retry used flooding so other eligible relays could help.</p>' : ''}
    ${(firstOverheard ?? echo) != null ? '<p class="sub">The sender overheard a relay at ' + seconds(firstOverheard ?? echo) + (echo == null ? ' after retries stopped' : '') + '. Only a return ACK confirms delivery.</p>' : ''}
    ${learning || learnedVia >= 0 ? '<p class="sub">' + (learnedVia >= 0 ? 'Learned next hop ' + name(learnedVia) + '. ' : '') + (learning || '') + '</p>' : ''}
  </details>`;
}

export function summarize(trial, ids) {
  const hits = ids.filter((id) => decoded(trial.forward[id]));
  const misses = ids.filter((id) => !decoded(trial.forward[id]));
  const relays = trial.events.filter((e) => !e.reply && !e.receipt && e.wave > 0);
  const replies = trial.events.filter((e) => e.reply);
  return { hits, misses, relays, replies };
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
        [loss.dominant ?? 'Structures', loss.structure],
        ['Terrain', loss.terrain],
        ['Body shielding', loss.body],
      ];
      const significant = terms.filter(([, v]) => v >= 0.05).sort((a, b) => b[1] - a[1]);
      if (significant.length)
        text += ' ' + significant.map(([k, v]) => k + ' cost ' + v.toFixed(1) + ' dB').join('. ') + '.';
    }
  } else if (state.reason === 'collision' && Number.isFinite(state.interference)) {
    text += ' ' + name(state.blocker) + ' overlapped at ' + power(state.interference) + '.';
    const x = state.conflict;
    if (x?.count > 1)
      text += ' Together, ' + x.count + ' competing signals reached ' + power(x.combined) + '.';
    if (x?.aggregateOnly) text += ' No single signal was enough to block this copy.';
    if (x)
      text += x.afterLock
        ? ' The overlap damaged a packet already being received.'
        : ' The receiver could not synchronize in time.';
  } else if (state.reason === 'locked' && state.blocker >= 0) {
    text += ' It had already locked onto ' + name(state.blocker) + '.';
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
    firstPath(trial, id)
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

// A group can finish receiving long before the final relay. Keep both
// clocks visible, including late retries and sends that reach nobody new.
export function groupTiming(trial, hits) {
  const first = trial.events[0];
  if (!first) return '';
  const last = hits.length ? Math.max(...hits.map((id) => trial.forward[id].at)) : null;
  const after = last == null ? [] : trial.events.filter((e) => e.t >= last);
  const redundant = after.filter((e) => (!trial.truncated || e.end <= trial.observationEnd) && !e.received.length).length;
  return `<div class="delivery-times">
    <span>First send<b>${seconds(first.t)}</b></span>
    <span>Last delivery<b>${last == null ? '—' : seconds(last)}</b></span>
    <span>${trial.truncated ? 'Cutoff' : 'Last TX end'}<b>${seconds(trial.truncated ? trial.observationEnd : trial.end)}</b></span>
  </div>` +
    (after.length
      ? '<p class="sub">' + after.length + (after.length === 1 ? ' transmission started' : ' transmissions started') +
        ' after the last delivery. ' + redundant + ' reached no new radios.</p>'
      : '');
}

// The queue and the transmitting radio both belong to a particular
// copy. A later transmission can use another hop or a different parent.
const opaqueCause = {
  first: 'First eligible copy without the key.',
  retry: 'Sender retry while the packet ID was still in the relay cache.',
  expired: 'Packet ID had left the 32-entry relay cache.',
};

export function transmissionRow(trial, index, dm, radioName) {
  const e = trial.events[index];
  const parent = trial.events[e.parentTx];
  const duplicate = trial.events[e.duplicateTx];
  const direction = e.receipt ? ' · zero hops'
    : e.wave ? ' · Hop ' + e.wave
    : e.via >= 0 ? ' · via ' + radioName(e.via) : dm ? ' · flood' : '';
  const signal = e.parentDbm == null ? '' : power(e.parentDbm) + ' · SNR ' + e.snr + ' dB';
  const input = parent ? 'From ' + radioName(parent.from) + ' · TX ' + (e.parentTx + 1) : '';
  const details = [input, signal].filter(Boolean).join(' · ');
  const timer = e.slots == null ? 'Inherited timer' : e.slots + ' × ' + e.slotMs + ' ms';
  const queue = e.ahead == null ? '' : `<small>${e.ahead} ahead at first · ${e.overtaken} moved ahead${e.toHeadMs == null ? '' : ' · ' + seconds(e.toHeadMs / 1000) + ' to front'} · ${e.rxRestarts} timer restart${e.rxRestarts === 1 ? '' : 's'} on receive · ${e.busyChecks} busy check${e.busyChecks === 1 ? '' : 's'}</small>`;
  const cause = e.opaque ? opaqueCause[e.opaqueCause] : '';
  return `<button data-event="${index}">
    <span style="color:${hopColor(e.wave)}">${index + 1}</span><span>${radioName(e.from)}</span><b>${e.t.toFixed(3)} s</b>
    <span class="transmission-evidence">
    <small>${transmissionLabel(e, dm)}${direction}${e.receipt ? '' : ' · ' + e.received.length + ' new receivers'}</small>
    ${details ? '<small>' + details + '</small>' : ''}
    ${e.waitMs == null ? '' : '<small>' + timer + ' · waited ' + seconds(e.waitMs / 1000) + '</small>'}
    ${queue}
    ${cause ? '<small>' + cause + '</small>' : ''}
    ${e.opaque && e.alreadyQueued ? '<small>Another copy was already queued here.</small>' : ''}
    ${duplicate ? '<small>Still queued after hearing TX ' + (e.duplicateTx + 1) + ' from ' + radioName(duplicate.from) + ' at ' + seconds(duplicate.end) + '.</small>' : ''}
    </span></button>`;
}

export function radioHistory(trial, id, dm, radioName) {
  const rows = [];
  for (const [index, e] of trial.events.entries())
    if (e.from === id) rows.push(transmissionRow(trial, index, dm, radioName));
  if (!rows.length) return '';
  return `<details><summary>${rows.length} ${rows.length === 1 ? 'transmission' : 'transmissions'} by this radio</summary>
    <div class="radio-log">${rows.join('')}</div></details>`;
}

const suggestions = {
  weak: 'Try a higher camp antenna or move a camp radio closer. Test both directions.',
  locked: 'Try sending later. The receiving radio was already listening to a packet.',
  collision: 'Try another send time or a faster preset. More relays can cause more overlaps.',
  halfDuplex: 'This radio was sending at the same time. Check another send time.',
  queued: 'Try a shorter packet or a faster preset to reduce queue delays.',
  rejected: 'Try a lower text rate or a faster preset to clear the queue.',
  evicted: 'Try a lower text rate or a faster preset to clear the queue.',
  cutoff: 'Try an earlier send time to let the message finish.',
};
const causes = {
  weak: 'Signal too weak',
  locked: 'Receiver already synchronized',
  collision: 'Signals overlapped',
  halfDuplex: 'Receiver was transmitting',
  queued: 'Still waiting to send',
  rejected: 'Queue full',
  evicted: 'Replaced in the queue',
  cutoff: 'Time ran out',
};

const receipt = {
  directed: explainReason('directed'),
  answered: 'A matching ACK arrived before this queued copy went on air.',
  hopLimit: 'The packet reached its hop limit here.',
  relayOff: 'Forwarding is off on this radio.',
  rejected: 'Its queue was too full to forward a copy.',
  evicted: 'A higher priority message replaced its queued copy.',
  queued: 'Its copy was still waiting to be forwarded.',
};

function chart(desc, breakdown, pending) {
  const { hits, direct, forwarded, misses } = breakdown;
  const total = hits.length + misses.length;
  const result = `<div class="probe-result ${hits.length || pending ? '' : 'bad'}">${desc}</div>`;
  if (total === 1) return result;
  const slice = (n) => (100 * n) / total + '%';
  return `<div class="delivery-head">
     <div class="delivery-pie" aria-hidden="true" style="--direct:${slice(direct.length)}; --received:${slice(hits.length)}"></div>
     <div>${result}
     <div class="delivery-key"><span>${direct.length} direct</span><span>${forwarded.length} via relay</span><span>${misses.length} ${pending ? 'unresolved' : 'missed'}</span></div></div>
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
  const series = trials.length > 1;
  const hardware = receivers(config, displayed);
  const headline = dm
    ? 'Direct message'
    : group.length
      ? 'Private group chat'
      : friend >= 0
        ? 'Tracked broadcast'
        : 'Channel broadcast';
  const trialsFor = (id) => trials.filter((t) => decoded(t.forward[id])).length;
  function comparison() {
    if (!series) return '';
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
        const incomplete = n < targets.length || (dm && !p.reply.length);
        const cls = !n && !p.truncated ? 'missed' : incomplete ? 'partial' : '';
        return `<button class="${cls}" aria-pressed="${index === i}" aria-label="Test ${i + 1}, ${n} of ${targets.length} received${dm ? (p.reply.length ? ', ACK returned' : ', no ACK') : ''}${p.truncated ? ', pending at cutoff' : ''}">${i + 1}</button>`;
      })
      .join('');
    return `<h3>Compare send times</h3>
        <p class="sub">${tally}. ${dm ? 'Only earlier evidence can guide each send. ' : ''}${isolated ? 'Unrelated traffic is silent.' : 'Tests start 30 seconds apart alongside other traffic.'}</p>
        <div id="trials">${tests}</div>
        <p class="sub">Green means complete. Amber means partial delivery, an unresolved result or a missing acknowledgment. Red means no intended recipient heard the packet.</p>`;
  }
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
    const pending = !!t.truncated;
    const missing = pending ? 'Unresolved' : 'Missed';
    const ack = acked ? 'ACK returned' : pending ? 'Unconfirmed at cutoff' : 'ACK missed';
    const desc =
      friend >= 0
        ? (received ? 'Received' : missing) + (dm && received ? ' · ' + ack : '')
        : received + ' of ' + targets.length + ' received';
    const summary =
      radioName(source) +
      ' → ' +
      (friend >= 0 ? radioName(friend) : group.length ? 'Group of ' + (group.length + 1) : 'Everyone');
    const renderMiss = (states, id, origin) => {
      const s = states[id];
      const cause = s.reason === 'unsent' ? states[origin].reason : s.reason;
      const loss = cause === 'weak' && s.via >= 0 ? lossAt(s.via, id, s.snapshot, t.events[s.bestTx]?.walk) : null;
      const advice =
        cause === 'weak' && config.hops === 0
          ? 'Allow one relay hop and repeat the test. At zero hops only the sender transmits.'
          : cause === 'weak' && !config.beacons
            ? 'Try a camp radio in a spot that can hear both ends. Test the return path too.'
            : suggestions[cause];
      const short =
        cause === 'weak' && Number.isFinite(s.best)
          ? ' · ' + (hardware.levels[id] - s.best).toFixed(1) + ' dB short'
          : '';
      return `<p class="delivery-weak">${causes[cause] ?? (pending ? 'Unresolved at cutoff' : 'No delivery')}${short}</p>
        ${advice && !pending ? '<p class="advice">' + advice + '</p>' : ''}
        <details><summary>Signal evidence</summary><p class="sub">${failure(s, states[origin], hardware.levels[id], radioName, loss)} ${copyEvidence(s, t.events, radioName)}</p></details>`;
    };
    const route = (id, reply = false) => {
      const states = reply ? t.backward : f;
      const ids = firstPath(t, id, reply);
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
        const sent = relays.filter((e) => e.from === id);
        const kept = sent.filter((e) => e.duplicateTx != null).length;
        const forwarded = sent.length || s.reason === 'suppressed'
          ? relayAction(t, id, radioName, sent) + '.'
          : receipt[s.reason];
        text =
          route(id) +
          (s.opaque
            ? '<p class="sub">This radio decoded the frame but lacks the message key.</p>'
            : '') +
          (forwarded ? '<p class="sub">' + forwarded + '</p>' : '') +
          (sent.length && sent[0].parentTx !== s.receivedTx
            ? '<p class="sub">The first relay used a later copy from ' + radioName(sent[0].parent) + '.</p>'
            : '') +
          (kept
            ? '<p class="sub">' + kept + (kept === 1 ? ' copy stayed' : ' copies stayed') +
              ' queued after another relay was heard.</p>'
            : '');
      } else text = renderMiss(f, id, source);
      if (dm && id === friend && got) {
        text +=
          '<h4>Return acknowledgment</h4>' +
          (acked
            ? route(source, true)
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
      const time = playhead?.index === index ? playhead.time : null;
      const when = time == null ? '' : time < 0 ? seconds(-time) + ' before request' : 'At ' + seconds(time);
      return `<div class="probe-node">
       <div class="probe-line"><b>${radioName(id)} · ${nodes[id].name}</b><span>${role}</span></div>
       ${when ? '<p class="sub">' + when + ' · ' + playhead.status(id) + '</p><h4>' + (pending ? 'At cutoff' : 'Final result') + '</h4>' : ''}
       ${text}
       ${radioHistory(t, id, dm, radioName)}
       ${series && isReceiver ? '<p class="sub">' + (s.opaque ? 'Heard the encrypted packet in ' : 'Received in ') + trialsFor(id) + ' of ' + trials.length + ' tests.</p>' : ''}
       <div class="probe-actions">
         ${locate ? '<button id="locateReceiver">Show on map</button>' : ''}
         ${isReceiver ? '<button id="examine">Link details</button>' : ''}
         ${canReply ? '<button id="newSender">Reply to group</button>' : ''}
       </div>
       <div class="delivery-edits">
         <button id="moveSelected">Move radio</button>
         ${isReceiver && !canReply ? '<button id="newSender">Use as sender</button>' : ''}
       </div></div>`;
    }
    const relayIds = [...new Set(relays.map((e) => e.from))];
    const blindRelays = relayIds.filter((id) => f[id].opaque).length;
    const groups = [
      ['targets', group.length ? 'Group' : 'Recipients', targets],
      ['misses', missing, misses],
      ['relays', 'Forwarded', relayIds],
      ['all', 'All radios', [source, ...f.map((_, id) => id).filter((id) => id !== source)]],
      ...(misses.length > 1 && first ? gaps.map((g, i) => ['gap-' + i, g.name, g.missed]) : []),
    ];
    const unselected = groups.filter(([, , ids]) => ids.length);
    const initial = !targets.includes(chosen)
      ? 'all'
      : misses.includes(chosen) && !group.length && friend < 0
        ? 'misses'
        : 'targets';
    const areaLinks =
      misses.length > 1 && first
        ? `${pending ? '' : '<p class="sub">Misses by area · strongest copy per radio</p>'}
          <div class="delivery-areas" aria-label="Areas with ${missing.toLowerCase()} recipients">${gaps
            .map(
              (g, i) =>
                `<button data-gap="${i}"><span>${g.name}</span><b>${g.missed.length} of ${g.total} ${missing.toLowerCase()} ›</b>
                 ${pending ? '' : '<span class="area-why">' + missedRadios(t, g.missed) + '</span>'}</button>`,
            )
            .join('')}</div>`
        : '';
    const receipts = replies.filter((e) => e.receipt).length;
    open(
      headline,
      `<div class="probe-report">
        <div class="probe-line"><b>${summary}</b><span>${series ? 'Test ' + (index + 1) : 'Request'} · ${t.at} s</span></div>
        ${config.probeText ? '<p class="story-message">' + probeSize(config, dm) + ' bytes per message packet</p>' : ''}
        ${chart(desc, breakdown, pending)}
        ${t.live ? `<details class="forecast"><summary>Network load at send · ${t.senderMeter.toFixed(1)}% on sender</summary>
          <p>The sender had ${t.live.waiting} copies waiting. Across the mesh, ${t.live.networkWaiting} were queued and
          ${t.live.drops} had dropped since the live clock started.</p>
          <p>At ${+t.live.rate.toFixed(2)} routine texts/h, the forecast continued through ${t.live.through} s.
          Including this test, the mesh requested ${t.live.requests} texts and started ${t.live.transmissions} transmissions
          in that interval. The test leaves your live run unchanged.</p></details>` : ''}
        ${group.length ? groupTiming(t, hits) : ''}
        ${pending ? '<p class="sub">Packets were still pending at cutoff. Further deliveries or acknowledgments were possible.</p>' : ''}
        ${dm ? routingEvidence(t.routing, radioName, t.firstOverheard) : broadcastEvidence(t, config.broadcastAck)}
        ${group.length ? '<p class="sub">' + t.heard + ' other handhelds heard the packet, including ' + (t.heard - hits.length) + ' outside the group.</p>' : ''}
        ${queueNote(t)}
        ${group.length ? waitNote(t, hits, config.users) : ''}
        ${t.removals?.length ? `<details id="removals"><summary>Copies removed or refused · ${t.removals.length}</summary>
          <p class="sub">Tap a row to see the queue at that time. These copies never went on air.</p>
          <div id="removalList" class="radio-log"></div></details>` : ''}
        ${areaLinks}
        ${campForwarding(t, source, nodes, radioName)}
        <div id="receiver-list"><select aria-label="Filter radios" id="receiverFilter">${unselected.map(([v, n, ids]) => `<option value="${v}" ${initial === v ? 'selected' : ''}>${n} · ${ids.length}</option>`).join('')}</select>
        <select id="receiverId" aria-label="Inspect radio"></select></div>
        <input id="receiverSearch" type="search" autocomplete="off" aria-label="Find radio by name, number or area" placeholder="Find a radio number or area" hidden>
        <div id="probeNode"></div>
        <button id="repeat" class="accent">${series ? (first ? 'Replay test ' : 'Show test ') + (index + 1) : 'Replay'}</button>
        ${relayIds.length ? `<p class="sub">${relayIds.length} ${relayIds.length === 1 ? 'radio' : 'radios'} forwarded ${relays.length} ${relays.length === 1 ? 'copy' : 'copies'}.${viaCamp.length ? ' The first copy passed through camp for ' + viaCamp.length + (viaCamp.length === 1 ? ' recipient.' : ' recipients.') : ''}</p>` : ''}
        ${
          first
            ? `<details id="order"><summary>Transmission order · ${t.events.length} ${t.events.length === 1 ? 'send' : 'sends'}</summary>
          ${group.length ? `<p class="sub">${blindRelays} radios forwarded a copy without the group key.</p>` : ''}
          <p class="sub">Tap a send to jump to its start. A weaker signal generally gives a relay fewer random slots to choose from. Two radios can pick the same slot. SNR is an estimate. Total wait includes ${t.routing?.traceWait != null ? 'route discovery, ' : ''}time in the queue, busy checks and the final timer. Wait ${seconds(first.t)} · airtime ${((first.end - first.t) * 1000).toFixed(3)} ms for the first packet.${receipts ? ' An ACK of ACK is a local reply from the original sender.' : ''} New receivers count each radio once per direction, including camp clients.</p><div id="eventList"></div></details>`
            : ''
        }
        ${comparison()}
        ${friend >= 0 ? '<button class="outline" id="changeMode">' + (dm ? 'Try a tracked broadcast' : 'Try a direct message') + '</button>' : ''}
        <button id="testPhysics" class="outline">Test height &amp; assumptions</button>
      </div>`,
      false,
      `<p>${dm
        ? 'Delivery means the receiving radio decoded the DM. Confirmation means the acknowledgment also made it back.'
        : group.length
          ? 'Delivery counts your group members. Other radios can forward the encrypted packet without reading it.'
          : 'A relay heard by the sender confirms that one radio forwarded the message. Only the simulator can check every receiver.'}</p>
      <p>Choose a receiver to see which copy reached it first or what got in the way.</p>
      ${wikiLinks('messages', 'misses')}`,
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
            walk: t.events[s.parent >= 0 ? s.receivedTx : s.bestTx]?.walk,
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
            `<option value="${i}">${radioName(i)} · ${i === source ? 'Sender' : decoded(f[i]) ? 'Heard' : missing} · ${nodes[i].name}</option>`,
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
    for (const b of $('body').querySelectorAll('[data-camp-relay]'))
      b.onclick = () => {
        search.value = '';
        filter.value = 'all';
        picker(+b.dataset.campRelay);
        $('probeNode').scrollIntoView({ block: 'nearest' });
      };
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
    const jump = (e) => {
      const item = e.target.closest('[data-event]');
      if (item) play(index, t.events[+item.dataset.event].t, +item.dataset.event);
    };
    $('probeNode').onclick = jump;
    if ($('removals')) {
      const rows = $('removalList');
      $('removals').ontoggle = (e) => {
        if (e.target.open && !rows.childElementCount)
          rows.innerHTML = t.removals.map(r => removalRow(r, radioName(r.from))).join('');
      };
      rows.onclick = (e) => {
        const row = e.target.closest('[data-removal]');
        if (row) play(index, Number(row.dataset.removal));
      };
    }
    if (first) {
      // Opening a radio's result shouldn't allocate thousands of log rows.
      // Build every row on the first expansion of the packet inspector.
      const log = $('eventList');
      log.onclick = jump;
      $('order').ontoggle = (e) => {
        if (e.target.open && !log.childElementCount)
          log.innerHTML = t.events.map((_, k) => transmissionRow(t, k, dm, radioName)).join('');
      };
    }
    if ($('changeMode')) $('changeMode').onclick = () => inspect(index);
    for (const [i, b] of $('body').querySelectorAll('#trials button').entries())
      b.onclick = () => {
        index = i;
        show(focus < 0 && !group.length && friend < 0 ? -1 : current);
      };
  }
  show();
}
