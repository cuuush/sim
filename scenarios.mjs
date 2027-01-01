import { wikiLinks } from './wiki.mjs';
import { probeSize } from './frames.mjs';
import { rateLabel, mixLabel } from './traffic-mix.mjs';
import { modem, presets } from './rf.mjs';
import { deliveryTiming } from './replay.mjs';
import { queueNote, waitNote } from './relay-wait.mjs';
import { recipients } from './audience.mjs';
import { receptionPath, trialEnd } from './forwarding.mjs';
import { grow } from './growth.mjs';
import { generate } from './scene.mjs';
import { builds, firmwareLabel, sharingSummary } from './firmware.mjs';
import { festivalClock, fridayPrograms, programRequestAt } from './festival-program.mjs';

const $ = (id) => document.getElementById(id);
const nameOf = (preset) => preset.replace(/([a-z])([A-Z])/g, '$1 $2');
const duration = (t) => (t == null ? '—' : t < 1 ? Math.round(t * 1000) + ' ms' : t.toFixed(2) + ' s');
const percent = (n) => (n == null ? '—' : n.toFixed(1) + '%');
const friday = [
  ['friday-meet', 'Meet before the Ranch set', '4:00 pm · Two friends are walking to Ranch for 4:25. Will the check-in reach them in time?'],
  ['friday-arrival', 'Find the friend who went ahead', '4:00 pm · You are walking from the entrance to Tripolee. Your friend went ahead.'],
  ['friday-break', 'Check in before turning in', '12:30 am Saturday · You are back at Kilowatt. Your friend stayed at Ranch.'],
];
const primary = [
  ['stages', 'DM a friend', 'Sherwood Court → Tripolee'],
  ['gate', 'Text my group', 'Main gate → 4 friends'],
  ['day', 'Broadcast to everyone', 'Main gate · Afternoon'],
];
const more = {
  'At the stages': [
    ['woods', 'DM through the trees'],
    ['group', 'Find your group after dark'],
    ['exit', 'DM as Ranch lets out'],
  ],
  'Between camp and the venue': [
    ['jacket', 'Sherwood Court → Kilowatt'],
    ['return', 'Kilowatt → Sherwood Court'],
  ],
  'In the campgrounds': [
    ['back40', 'Back 40 to GA'],
    ['across', 'Camp AC → Good Life'],
    ['cars', 'Find the car in Kilowatt'],
  ],
  'Controlled radio experiments': [
    ['lone', 'Reach a lone camper', 'All other handhelds start at Ranch'],
    ['back', 'Lone camper replies to Ranch'],
    ['turnover', 'All stages let out together'],
    ['lane', 'Along a clear camp lane'],
    ['rows', 'Across parked rows'],
  ],
};
const titles = new Map([...friday, ...primary, ...Object.values(more).flat()]);
// Scenario sends use the same UTF-8 payload in single and repeated runs.
const examples = {
  stages: 'Are you still at Tripolee?',
  day: 'Anyone find a green water bottle?',
  group: 'Meet at the back of Ranch after this set?',
  lone: 'Can you hear me out at Camp AC?',
  back: 'I’m at Camp AC. See you at Ranch?',
  across: 'Are you at Good Life yet?',
  turnover: 'Meet by the food stands after the set?',
  lane: 'Where did we park?',
  rows: 'Where did we park?',
};
export const scenarioMessage = (key, c) => c.probeText || examples[key] || '';
export const scenarioTitle = (key) => titles.get(key);

const activityName = (burst, window) =>
  !burst ? 'Routine' : window ? `${burst}% in ${window} s` : `${burst}% at once`;

// Keep the shared load. Only the scripted departure in a prior scene
// needs clearing. A new script may explicitly start a fresh walk.
export function storyConfig(c, move = c.move) {
  return { ...c, move, departureShare: 0 };
}
export function picker({ open, icons, start, preset = 'MediumTurbo' }) {
  const card = ([key, title, route]) =>
    `<button class="scenario" data-story="${key}"><span>${title}${route ? `<small>${route}</small>` : ''}</span><i data-icon="play"></i></button>`;
  const section = ([title, choices]) => `<h3>${title}</h3>${choices.map(card).join('')}`;
  open(
    'Scenarios',
    `<div class="case-picker">
    <h3>Friday at Electric Forest 2026</h3>
    <p class="case-context">Follow a conversation on festival time. The bill sets the scene. The people, walks and texts are simulated.</p>
    ${friday.map(card).join('')}
    <label class="case-modem">Radio setup
      <select id="case-preset">
        <option value="scenario">Scenario default</option>
        ${Object.keys(presets).map(p => `<option value="${p}">${nameOf(p)}${p === preset ? ' · current modem' : ''}</option>`).join('')}
      </select>
    </label>
    <p class="case-context">Friday defaults to the EF Mesh guide’s Medium Fast and three hops. Handheld models and participation are assumptions. Other setups use your settings with the selected modem.</p>
    <details>
      <summary>Other routes and radio experiments<span>8 sends</span></summary>
      <label class="case-series">Compare eight send times<input id="case-series" type="checkbox" role="switch"/></label>
      <h3>Undated radio tests</h3>
      ${primary.map(card).join('')}
      ${Object.entries(more).map(section).join('')}
    </details>
  </div>`,
    false,
    `<p>Pick a sender and destination by choosing a scenario. Watch one message travel through the crowd, then open <b>Review</b> to see who received it.</p>
    <p>Undated experiments start with your current fleet. Friday uses the upstream firmware model, hourly positions, 30-second smart checks at 100 m, and a mix of squad participation. A packet can reach a screenless radio while its owner is looking away. Eight sends share the same layout and channel history. <a href="https://efmesh.com/docs/recommended-settings.html" target="_blank" rel="noopener">EF Mesh modem guide</a> · <a href="https://electricforest.com/set-times/" target="_blank" rel="noopener">2026 set times</a></p>
    ${wikiLinks('replay', 'traffic')}`,
  );
  icons();
  const root = $('body');
  for (const button of root.querySelectorAll('[data-story]'))
    button.onclick = () => start(button.dataset.story, $('case-series').checked, $('case-preset').value);
}

// Camp anchors use their own random stream and still check the parking grid.
// Run that same generator without rebuilding the crowd, squads or canopy.
// A non-solo scene avoids the one guaranteed camper even at zero users.
export function campBeacons(c, site) {
  return generate({ ...c, scene: 'night', users: 0, attendees: 0, venue2026: false }, site).nodes;
}

// Preserve the same people and the roles of the sender and recipients.
// Camp radios are appended after the handhelds, so their indices can move.
export function resizeScenario(base, c, patch, site, source, friend, group) {
  const old = base.nodes;
  // The ordinary map also allows beacons as endpoints and groups larger
  // than a downsized fleet. Only pin wearers in grow(), in priority order.
  const ids = [source, friend, ...group].filter((i) => i >= 0 && i < c.users).slice(0, patch.users);
  let nodes = old;
  if (patch.users !== c.users)
    nodes = grow(
      base,
      c,
      site,
      patch.users,
      ids.map((i) => old[i]),
    ).nodes;
  if (patch.beacons !== c.beacons) {
    const next = nodes.slice(0, patch.users + patch.beacons);
    if (patch.beacons > c.beacons)
      next.push(...campBeacons({ ...c, ...patch }, site).slice(c.beacons));
    nodes = next;
  }
  const match = (i) => (i < 0 ? -1 : nodes.indexOf(old[i]));
  base.nodes = nodes;
  return { source: match(source), friend: match(friend), group: group.map(match).filter(i => i >= 0) };
}

// A stage-share edit changes the surrounding crowd, not the conversation.
// Keep participants at the same starting coordinates. Bind each to one
// distinct attendee in the corresponding new stage population when possible.
export function redistribute(base, c, site, participants) {
  const next = generate(c, site);
  const taken = new Set();
  for (const id of participants) {
    if (id < 0 || id >= c.users || taken.has(id)) continue;
    const old = base.nodes[id];
    let best = -1,
      score = Infinity;
    for (let i = 0; i < c.users; i++) {
      if (taken.has(i)) continue;
      const p = next.nodes[i];
      const d = (old.x - p.x) ** 2 + (old.y - p.y) ** 2 + (old.group === p.group ? 0 : 1e8);
      if (d < score) {
        best = i;
        score = d;
      }
    }
    const owner = next.nodes[best];
    next.nodes[best] = next.nodes[id];
    // The new attendee index binds movement to the new crowd. Keep the
    // original carry draw so changing back to a previous mix is reversible.
    const p = (next.nodes[id] = { ...old, person: owner.person, carryOwner: old.carryOwner ?? old.person });
    if (owner.group !== old.group) {
      // No assignment at this stage in the new layout. Treat this
      // participant like a manually placed wearer during a walk.
      p.moved = true;
    }
    next.people[2 * p.person] = p.x;
    next.people[2 * p.person + 1] = p.y;
    taken.add(id);
  }
  for (let i = 0; i < c.users; i++) {
    const previous = base.nodes[i];
    next.nodes[i].radioId = previous.radioId;
    if (previous.deviceRank != null) next.nodes[i].deviceRank = previous.deviceRank;
    if (previous.crewId != null) {
      next.nodes[i].crewId = previous.crewId;
      next.nodes[i].crewOrder = previous.crewOrder;
    }
  }
  for (let i = c.users; i < next.nodes.length; i++) next.nodes[i] = base.nodes[i];
  if (base.festivalProgram) next.festivalProgram = base.festivalProgram;
  if (base.festivalMeetup) {
    const owners = new Map(base.nodes.slice(0, c.users).map((p, id) => [p.person, id]));
    next.festivalMeetup = { ...base.festivalMeetup,
      people: base.festivalMeetup.people.map(person => next.nodes[owners.get(person)].person) };
  }
  if (base.departingStage != null) next.departingStage = base.departingStage;
  return next;
}

// A review retains only numbers and display names. No packet logs, map
// surfaces, radio matrices or membership lists are retained between runs.
export function reviewResult({ key, c, trial, nodes, source, friend, group, dm, meetupArrivals, festival }) {
  const ids = recipients(c.users, source, friend >= 0 ? [friend] : group);
  const { arrivals, forwards } = deliveryTiming(trial, ids, source);
  const first = trial.events[0];
  const received = arrivals.length;
  const complete = received === ids.length;
  const reason = !first
    ? trial.forward[source]?.reason
    : trial.forward[friend >= 0 ? friend : ids.find((id) => trial.forward[id]?.at == null)]?.reason;
  const route = friend >= 0 ? receptionPath(trial, friend) : [];
  let camp = 0;
  const friends = [];
  const areas = new Map();
  for (const id of ids) {
    const { name } = nodes[id];
    const at = trial.forward[id]?.at;
    if (group.length) {
      const repeat = group.some((other) => other !== id && nodes[other].name === name);
      friends.push({ name: repeat ? name + ' #' + (id + 1) : name, at });
    } else if (friend < 0) {
      if (!areas.has(name)) areas.set(name, { name, missing: 0, total: 0 });
      const area = areas.get(name);
      area.total++;
      if (at == null) area.missing++;
    }
    if (at != null && receptionPath(trial, id).some((leg) => nodes[leg.from].beacon)) camp++;
  }
  const radio = modem(c);
  const bytes = probeSize(c, dm);
  const last = arrivals.at(-1);
  const ack = trial.backward?.[source]?.at;
  const pending = !!trial.truncated;
  const title = scenarioTitle(key);
  const mode = dm ? 'DM' : group.length ? 'Group' : 'Broadcast';
  const location =
    nodes[source].name +
    ' → ' +
    (friend >= 0 ? nodes[friend].name : group.length ? group.length + ' friends' : 'Everyone');
  const distanceM = trial.distanceAtSend == null ? null : Math.round(trial.distanceAtSend);
  const result = !first
    ? pending
      ? 'Still queued after ' + duration(trial.observationEnd)
      : 'Not sent'
    : friend >= 0
      ? received
        ? 'Delivered in ' + duration(last)
        : pending
          ? 'Unresolved at cutoff'
          : 'Not delivered'
      : `${received} of ${ids.length} ${group.length ? 'friends ' : ''}reached${pending && !complete ? ' so far' : ''}`;
  const path =
    route.length === 1
      ? 'Direct'
      : route.length > 1
        ? route.length - 1 + (route.length === 2 ? ' relay' : ' relays')
        : '';
  const campName = route.map((leg) => nodes[leg.from]).find((n) => n.beacon)?.name;
  const via = camp ? (friend >= 0 ? ' via ' + (campName || 'camp') : camp + ' via camp') : '';
  const changes = {
    firmware: firmwareLabel(c),
    positions: sharingSummary(c),
    preset: nameOf(c.preset),
    users: c.users + ' handhelds',
    ...(c.carryMix && { carry: c.carryMix.clip + '% outside · ' + c.carryMix.pack +
      '% in packs · ' + c.carryMix.pocket + '% in pockets' }),
    beacons: c.beacons + (c.beacons === 1 ? ' beacon' : ' beacons'),
    hops: c.hops + (c.hops === 1 ? ' hop' : ' hops'),
    burst: activityName(c.burst, c.burstWindow),
    noise: '+' + c.extraNoise + ' dB noise',
    power: c.power + ' dBm',
    height: c.mast + ' m mast',
    attendees: c.attendees + ' attendees',
    traffic: rateLabel(c),
    audiences: mixLabel(c),
    replies: (c.conversationReplyShare ?? 0) + '% of private check-ins invite replies',
    crews: (c.squadShare ?? 65) + (c.squadKeysByCrew ? '% crew provisioning chance' : '% squad participation'),
    layout: 'Beacon layout ' + (c.beaconSeed ?? c.seed),
    seed: 'Layout ' + c.seed,
  };
  if (trial.checkIn) changes.notice = c.phoneAway ? 'Phone put away' : 'Checking phone';
  if (festival) changes.observation = c.followAllRelays ? 'All relays' : 'Five-minute review';
  changes.stage = c.stage + '% at stages';
  changes.camp = c.camp + '% in camp';
  return {
    key,
    title,
    location,
    distanceM,
    changes,
    split: c.split.join(','),
    result,
    mode,
    received,
    meetupArrivals,
    festival, checkIn: trial.checkIn, phoneAway: !!c.phoneAway,
    ...(fridayPrograms[key] && { assumptions: {
      share: c.squadShare, crews: !!c.squadKeysByCrew, replies: c.conversationReplyShare ?? 0,
      gps: c.privatePositionShare, x1: c.x1Share, rate: rateLabel(c),
    } }),
    heardByMeeting: key === 'friday-meet' && last != null
      ? trial.at + last <= programRequestAt + 60 * (fridayPrograms[key].deadlineMinute - fridayPrograms[key].requestMinute)
      : null,
    within30: arrivals.filter(time => time <= 30).length,
    deadlineObserved: complete || !pending || trial.observationEnd >= 30,
    friends,
    queueNote: queueNote(trial),
    waitNote: group.length ? waitNote(trial, ids, c.users) : '',
    gap: !complete && !pending ? [...areas.values()].sort((a, b) => b.missing - a.missing)[0] : null,
    settings: { firmware: c.firmware ?? 'ef27', preset: c.preset, beacons: c.beacons, hops: c.hops },
    complete,
    total: ids.length,
    pending,
    reason,
    first: arrivals[0],
    last,
    ack,
    path,
    via,
    campName,
    camp,
    senderMeter: trial.senderMeter,
    busy: trial.senderBusy,
    deferrals: trial.busyDeferrals,
    delay: first?.t,
    cutoff: trial.observationEnd,
    bytes,
    textBytes: c.probeText ? new TextEncoder().encode(c.probeText).length : null,
    noise: radio.noise,
    air: radio.air(bytes),
    end: trial.end,
    duration: trialEnd(trial),
    forwards: forwards.length,
    opaque: new Set(trial.events.filter((e) => e.opaque && e.wave && !e.reply).map((e) => e.from)).size,
    transmissions: trial.events.length,
    later: last == null ? null : trial.events.filter((e) => e.t >= last).length,
    attempts: trial.originAttempts,
    at: trial.at,
  };
}

// Use a single, reversible change with the same sender, recipients and
// request. Don't promise that a faster modem or more relays will help.
export function nextTest(r, prior) {
  const { preset, beacons, hops } = r.settings;
  let patch;
  if (prior?.key === r.key) {
    const changed = Object.keys(r.changes).filter((k) => prior.changes[k] !== r.changes[k]);
    const k = changed[0];
    // Never remove a user's existing placements as a shortcut. Only undo
    // additional beacons from the preceding matched comparison.
    if (
      changed.length === 1 &&
      (k === 'preset' ||
        k === 'hops' ||
        (k === 'beacons' && prior.settings.beacons < beacons && r.comparedBeacons))
    ) {
      patch = { [k]: prior.settings[k] };
    }
  }
  if (!patch) {
    const campTest = ['day', 'lone', 'back', 'back40', 'across', 'cars', 'rows', 'lane'].includes(r.key);
    if (hops === 0) patch = { hops: 3 };
    else if ((campTest || (r.reason === 'weak' && !r.received)) && beacons < 20)
      patch = { beacons: Math.min(20, beacons + 5) };
    else patch = { preset: preset === 'MediumFast' ? 'MediumTurbo' : 'MediumFast' };
  }
  const label = patch.preset
    ? nameOf(patch.preset)
    : patch.hops != null
      ? patch.hops + (patch.hops === 1 ? ' hop' : ' hops')
      : patch.beacons + (patch.beacons === 1 ? ' beacon' : ' beacons');
  return { patch, label: 'Try ' + label };
}

function takeaway(r) {
  if (!r.transmissions) {
    if (r.pending) return 'Your radio was still waiting to send when the test ended.';
    if (r.reason === 'phoneLimited') return 'This phone already submitted a text in the previous two seconds. The radio refused the new text before queueing.';
    if (r.reason === 'rejected' || r.reason === 'evicted')
      return 'Your radio’s queue filled before it could send.';
    return 'Your radio never got on the air.';
  }
  if (r.pending && !r.complete) return 'The test ended with packets still waiting. More copies could arrive.';
  if (r.gap) return `Largest gap at ${r.gap.name} · ${r.gap.missing} of ${r.gap.total} radios missed it.`;
  if (r.friends.length) return '';
  if (r.complete) {
    if (r.mode === 'DM') {
      if (r.ack == null) return 'Your friend’s radio got it, but no confirmation came back during the test.';
      return 'Your friend’s radio confirmed delivery at ' + duration(r.ack) + '.';
    }
    if (r.total === 1)
      return r.campName
        ? 'A beacon in ' + r.campName + ' relayed your message.'
        : 'A broadcast gives you no delivery receipt.';
    return 'Everyone got a copy within ' + duration(r.last) + '.';
  }
  if (r.reason === 'weak') return 'Every copy was too weak at your friend’s radio.';
  if (r.reason === 'locked') return 'Your friend’s radio was already receiving a different packet.';
  if (r.reason === 'collision')
    return 'Overlapping radio traffic disrupted the strongest copy at your friend’s radio.';
  if (r.reason === 'halfDuplex') return 'Your friend’s radio was sending when the strongest copy arrived.';
  return 'Your friend’s radio never heard a complete message.';
}

function log(history) {
  return history.length > 1
    ? `<details class="case-log"><summary>Recent results</summary>${history
        .map(
          (r) =>
            `<p><b>${r.title} · ${r.result}</b><br>${r.changes.firmware} · ${r.changes.preset} · ${r.changes.hops} · ${r.changes.users} · ${r.changes.beacons}</p>`,
        )
        .join('')}</details>`
    : '';
}

export function compareRuns(now, prior) {
  if (!prior || prior.key !== now.key) return '';
  const changes = Object.keys(now.changes).filter((k) => now.changes[k] !== prior.changes[k]);
  const edits = changes.map((k) =>
    k === 'layout'
      ? 'New camp placements'
      : k === 'seed'
        ? 'New layout and traffic'
        : prior.changes[k] + ' → ' + now.changes[k],
  );
  if (now.split !== prior.split) edits.push('Stage mix changed');
  if (!edits.length) return '';
  let result;
  if (now.total !== prior.total) {
    const rate = (r) => percent((100 * r.received) / r.total);
    result = `${prior.received} of ${prior.total} (${rate(prior)}) → ${now.received} of ${now.total} (${rate(now)})`;
  } else if (now.complete && prior.complete) {
    const d = now.last - prior.last;
    const what = now.total === 1 ? 'Delivery' : 'Last delivery';
    result =
      Math.abs(d) < 0.001
        ? 'Same delivery time.'
        : `${what} was ${duration(Math.abs(d))} ${d < 0 ? 'faster' : 'slower'}.`;
    if (now.mode === 'DM' && (now.ack == null) !== (prior.ack == null))
      result += now.ack == null ? ' Confirmation no longer returned.' : ' Confirmation now returned.';
  } else if (now.total > 1 && !(now.pending || prior.pending)) {
    const d = now.received - prior.received;
    result = !d ? 'Same number reached.' : Math.abs(d) + (d > 0 ? ' more' : ' fewer') + ' reached.';
  } else {
    result =
      prior.result === now.result
        ? 'Same outcome in both runs.'
        : 'Previously ' + prior.result.toLowerCase() + '.';
  }
  if (changes.includes('firmware')) {
    if (prior.complete && now.complete) result = `Last delivery ${duration(prior.last)} → ${duration(now.last)}`;
    if (now.mode === 'DM') result += `<br>ACK ${duration(prior.ack)} → ${duration(now.ack)}`;
    result += `<br>Transmissions ${prior.transmissions} → ${now.transmissions}`;
    if (prior.transmissions && now.transmissions) {
      const through = r => r.pending ? 'Cutoff ' + duration(r.cutoff) : 'Last TX ' + duration(r.end);
      result += prior.pending || now.pending ? `<br>${through(prior)} → ${through(now)}`
        : `<br>Last TX ${duration(prior.end)} → ${duration(now.end)}`;
    }
  }
  return `<div class="case-change" role="status"><b>${edits.join(' · ')}</b>${result}</div>`;
}

function checkInNote(r) {
  if (!r.checkIn) return '';
  if (r.checkIn.reason === 'seen') return 'The friend saw the text within a minute and kept walking.';
  const why = r.checkIn.reason === 'unnoticed' ? 'The phone was put away when the text arrived.'
    : 'No text reached the friend’s radio in the first minute.';
  return why + (r.checkIn.delay
    ? ' The friend turned back, waited 90 s, then resumed the walk. Arrival moved back by ' +
      Math.round(r.checkIn.delay) + ' s.'
    : ' The friend stayed with the original plan.');
}

function crowdReport(report, attendees) {
  if (!report) return '';
  const n = x => x.toLocaleString('en-US');
  const waits = (name, s) => `<p><b>${name}</b> · ${n(s.delayed)} of ${n(s.visits)} visits had a wait.
    90th percentile ${Math.round(s.p90)} s · longest ${Math.round(s.max)} s.</p>`;
  return `<details class="case-crowd"><summary>${n(report.travelers)} of ${attendees} take trips in 4 h</summary>
    ${waits('Gate screening', report.gate)}
    ${waits('Main Street orders', report.vendor)}
    <p>Waits include visits with no line and exclude service. The model assumes 5–13 s per screening and 24–64 s per order. These are simulated lines across the whole site.</p></details>`;
}

export function showReview({ r, prior, history, message, recorded, open, replay, inspect, adjust, choose, compare, walk }) {
  const test = nextTest(r, prior);
  const alternate = r.settings.firmware === 'stock' ? 'ef27' : 'stock';
  const note = takeaway(r);
  const route = r.path ? r.path + r.via : r.via;
  const program = fridayPrograms[r.key];
  const members = r.friends
    .map(
      ({ name, at }) =>
        `<li><span>${name}</span><b class="${at == null ? 'warn' : 'ok'}">${at != null ? duration(at) : r.pending ? 'Pending' : 'Missed'}</b></li>`,
    )
    .join('');
  open(
    'Review',
    `<div class="case-review">
    <div class="case-name">${r.location} · ${r.changes.firmware} · ${r.changes.preset}</div>
    ${program ? `<p class="case-program"><b>${program.time}</b> · ${program.plan}${r.key === 'friday-arrival' ? ' The walk starts before the send.' : ''}</p>` : ''}
    ${program ? '<p class="case-text"></p>' : ''}
    <strong class="case-outcome ${r.complete ? 'ok' : 'warn'}">${r.result}</strong>
    <p class="case-deadline">${r.deadlineObserved ? `${r.within30} of ${r.total} intended radios decoded within 30 s.` : `Observed for ${duration(r.cutoff)} of 30 s · ${r.within30} of ${r.total} decoded so far.`}
      ${r.mode === 'DM' ? 'Reading or replying needs a person.' : 'The sender receives no per-person delivery list.'}</p>
    ${r.key === 'friday-meet' && r.meetupArrivals ? `<p class="case-plan"><b>Ranch rendezvous · 4:25 pm</b><br>Approximate arrivals · ${r.meetupArrivals.map(t => t == null ? 'no mapped route' : festivalClock(program, programRequestAt + Math.round((t - programRequestAt) / 60) * 60, false)).join(' and ')}.<br>${checkInNote(r)}</p>` : ''}
    ${note ? `<p class="case-note">${note}</p>` : ''}
    ${r.transmissions ? `<p class="case-clock">From request · Wait ${duration(r.delay)}${r.last == null ? '' : ' · Last delivery ' + duration(r.last)}${r.pending ? ' · Cutoff ' + duration(r.cutoff) : ' · Last TX ' + duration(r.end)}</p>` : ''}
    ${r.transmissions ? `<p class="case-clock">${r.transmissions} ${r.transmissions === 1 ? 'transmission' : 'transmissions'}${r.later ? ' · ' + r.later + ' started after delivery' : ''}</p>` : ''}
    ${program && r.senderMeter != null ? `<p class="case-clock">At the sender in the minute before the check-in · radio meter ${percent(r.senderMeter)} · detectable airtime ${percent(r.busy)}.</p>` : ''}
    ${members ? `<ul class="case-friends" aria-label="Simulated delivery times">${members}</ul>` : ''}
    ${r.queueNote ?? ''}
    ${r.waitNote ?? ''}
    ${crowdReport(r.festival, r.changes.attendees)}
    ${compareRuns(r, prior)}
    <div class="case-actions">
      <button class="accent" id="caseCompare">${test.label}</button>
      ${r.duration ? '<button id="caseReplay">Replay</button>' : ''}
    </div>
    <div class="case-links">
      ${program ? '<button id="caseWalk">Watch the live crowd</button>' : ''}
      <button id="caseAdjust">Settings</button>
      <button id="caseChoose">Scenarios</button>
      <button id="caseMore" aria-controls="caseEvidence" aria-expanded="false">Details</button>
    </div>
    <section id="caseEvidence" hidden>
      ${program ? `<p>${recorded ? 'Source · Recorded run of this exact festival setup. ' : 'Source · Simulated on this device. '}${program.note} The clock and people advance together through radio waits.</p>
      <p>The default handheld mix is half T1000-E and half X1. The X1’s US filing came after the festival. The actual June hardware mix and private GPS use are unknown.</p>` : ''}
      <div class="case-stats">
        <div><b>${duration(r.delay)}</b>Wait to send</div>
        <div><b>${percent(r.senderMeter ?? r.busy)}</b>${r.senderMeter == null ? 'Detectable airtime' : 'Sender radio meter'}</div>
        <div><b>${r.forwards}</b>Radios forwarding</div>
      </div>
      <p>${r.changes.firmware} · ${r.changes.preset} · ${r.changes.hops} · ${r.changes.beacons}${r.distanceM == null ? '' : ' · ' + r.distanceM + ' m at send'}</p>
      <p>${r.changes.positions}</p>
      ${r.assumptions ? `<p>Fleet assumptions · ${r.assumptions.x1}% X1 handhelds and ${100 - r.assumptions.x1}% T1000-E. ${r.assumptions.share}% ${r.assumptions.crews ? 'chance each crew sets up a squad' : 'squad participation'} and ${r.assumptions.gps}% private GPS participation within active squads. Routine starters · ${r.assumptions.rate}. ${r.assumptions.replies}% of private check-ins invite a reply.</p>` : ''}
      ${r.checkIn && r.checkIn.reason !== 'undelivered' ? `<button id="caseMissed" class="outline">${r.phoneAway ? 'Try checking the phone' : 'Try a missed notification'}</button>` : ''}
      ${r.festival && r.pending ? `<p>Some copies were still pending when the five-minute review ended. The radios keep their queues. Following every relay can take several minutes.</p>
        <button id="caseFinishRelays" class="outline">Follow all relays</button>` : ''}
      <button id="caseFirmware" class="outline">Try ${builds[alternate].label}${r.settings.hops > builds[alternate].maxHops ? ' · 3 hops' : ''}</button>
      ${r.opaque ? `<p>${r.opaque} radios forwarded encrypted copies without reading the message. They can keep sending after delivery.</p>` : ''}
      ${route ? `<p>First delivery · ${route}</p>` : ''}
      ${r.mode === 'DM' ? '<p>The radios already know each other’s public keys in this test. A confirmation tells you the radio got the text. Only your friend can tell you they read it.</p>' : '<p>Only the simulator can see who got the broadcast. A relay echo can stop retries even if someone missed it.</p>'}
      <button id="caseDetails" class="outline">Inspect radio paths</button>
      <details><summary>Packet timing</summary>
        <p>${r.bytes} bytes including headers · ${duration(r.air)} on air per original packet. ${r.attempts} sender attempts, ${r.deferrals} busy-channel deferrals and ${r.transmissions} transmissions including replies.</p>
        <p>${r.transmissions && (r.cutoff == null || r.end <= r.cutoff) ? 'Last transmission ends at ' + duration(r.end) + '.' : ''} ${r.pending ? 'Packets were still pending after ' + duration(r.cutoff) + '.' : ''}</p>
        <p>Relays count distinct radios forwarding the message across all paths. They may continue after delivery. The sender requested transmission ${r.at} s into this run. Simulated noise floor ${r.noise.toFixed(1)} dBm.</p>
        ${r.senderMeter == null ? '' : `<p>The sender radio meter uses the same six ten-second buckets as Live at request time. Signals were detectable for ${percent(r.busy)} of the preceding minute, including signals the radio could not count.</p>`}
        <p>A preset change applies to the entire fleet. This comparison covers one simulated send.</p>
      </details>
      ${log(history)}
    </section>
  </div>`,
    false,
    `<p><b>Last delivery</b> measures when the last successful recipient got a copy. Relays may keep sending afterward.</p>
    <p>Open <b>Details → Inspect radio paths</b> to check individual misses. For a DM, look for the acknowledgment on the return trip too.</p>
    ${wikiLinks('replay', 'misses', 'meter')}`,
  );
  if (program) {
    document.querySelector('.case-text').textContent = '“' + message +
      '” · ' + r.textBytes + ' bytes of text, ' + r.bytes + ' over the air.';
    $('caseWalk').onclick = walk;
  }
  if (r.duration) $('caseReplay').onclick = replay;
  $('caseDetails').onclick = inspect;
  $('caseChoose').onclick = choose;
  $('caseAdjust').onclick = adjust;
  $('caseMore').onclick = () => {
    const evidence = $('caseEvidence');
    evidence.hidden = !evidence.hidden;
    $('caseMore').setAttribute('aria-expanded', String(!evidence.hidden));
    if (!evidence.hidden) evidence.scrollIntoView({ block: 'nearest' });
  };
  $('caseCompare').onclick = () => compare(test.patch);
  if ($('caseMissed')) $('caseMissed').onclick = () => compare({ phoneAway: !r.phoneAway });
  if ($('caseFinishRelays')) $('caseFinishRelays').onclick = () => compare({ followAllRelays: true });
  $('caseFirmware').onclick = () => compare({ firmware: alternate });
}
