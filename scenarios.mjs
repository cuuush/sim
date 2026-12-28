import { wikiLinks } from './wiki.mjs';
import { probeSize } from './frames.mjs';
import { rateLabel, mixLabel } from './traffic-mix.mjs';
import { modem } from './rf.mjs';
import { deliveryTiming } from './replay.mjs';
import { queueNote, waitNote } from './relay-wait.mjs';
import { recipients } from './audience.mjs';
import { receptionPath, trialEnd } from './forwarding.mjs';
import { grow } from './growth.mjs';
import { generate } from './scene.mjs';
import { builds, firmwareLabel, sharingSummary } from './firmware.mjs';

const $ = (id) => document.getElementById(id);
const nameOf = (preset) => preset.replace(/([a-z])([A-Z])/g, '$1 $2');
const duration = (t) => (t == null ? '—' : t < 1 ? Math.round(t * 1000) + ' ms' : t.toFixed(2) + ' s');
const percent = (n) => (n == null ? '—' : n.toFixed(1) + '%');
const primary = [
  ['stages', 'DM a friend', 'Sherwood Court → Tripolee'],
  ['gate', 'Text my group', 'Main gate → 4 friends'],
  ['day', 'Broadcast to everyone', 'Main gate · Afternoon'],
  ['lone', 'Reach a lone camper', 'Ranch Arena → Camp AC'],
];
const more = {
  'At the stages': [
    ['woods', 'DM through the trees'],
    ['group', 'Find your group after dark'],
    ['exit', 'DM as Ranch lets out'],
    ['turnover', 'All stages let out together'],
  ],
  'Between camp and the venue': [
    ['jacket', 'Sherwood Court → Kilowatt'],
    ['return', 'Kilowatt → Sherwood Court'],
    ['back', 'Lone camper replies to Ranch'],
  ],
  'In the campgrounds': [
    ['back40', 'Back 40 to GA'],
    ['across', 'Camp AC → Good Life'],
    ['cars', 'Find the car in Kilowatt'],
    ['lane', 'Along a clear camp lane'],
    ['rows', 'Across parked rows'],
  ],
};
const titles = new Map([...primary, ...Object.values(more).flat()]);
// Keep the original blank-payload, fixed-size experiments reproducible.
// Single sends size each example from its actual UTF-8 message.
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
export function picker({ open, icons, start }) {
  const card = ([key, title, route]) =>
    `<button class="scenario" data-story="${key}"><span>${title}${route ? `<small>${route}</small>` : ''}</span><i data-icon="play"></i></button>`;
  const section = ([title, choices]) => `<h3>${title}</h3>${choices.map(card).join('')}`;
  open(
    'Scenarios',
    `<div class="case-picker">
    ${primary.map(card).join('')}
    <details>
      <summary>More scenarios<span>8 sends</span></summary>
      <label class="case-series">Test eight send times<input id="case-series" type="checkbox" role="switch"/></label>
      ${Object.entries(more).map(section).join('')}
    </details>
  </div>`,
    false,
    `<p>Pick a sender and destination by choosing a scenario. Watch one message travel through the crowd, then open <b>Review</b> to see who received it.</p>
    <p>Change one setting and tap <b>Play changes</b> to compare. For more than one attempt, enable <b>Test eight send times</b> under More scenarios.</p>
    ${wikiLinks('replay', 'traffic')}`,
  );
  icons();
  const root = $('body');
  for (const button of root.querySelectorAll('[data-story]'))
    button.onclick = () => start(button.dataset.story, $('case-series').checked);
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
      next.push(...generate({ ...c, ...patch }, site).nodes.slice(patch.users + c.beacons));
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
  if (base.departingStage != null) next.departingStage = base.departingStage;
  return next;
}

// A review retains only numbers and display names. No packet logs, map
// surfaces, radio matrices or membership lists are retained between runs.
export function reviewResult({ key, c, trial, nodes, source, friend, group, dm }) {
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
    layout: 'Beacon layout ' + (c.beaconSeed ?? c.seed),
    seed: 'Layout ' + c.seed,
  };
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
    if (prior.transmissions && now.transmissions)
      result += `<br>Last TX ${duration(prior.end)} → ${duration(now.end)}`;
  }
  return `<div class="case-change" role="status"><b>${edits.join(' · ')}</b>${result}</div>`;
}

export function showReview({ r, prior, history, open, replay, inspect, adjust, choose, compare }) {
  const test = nextTest(r, prior);
  const alternate = r.settings.firmware === 'stock' ? 'ef27' : 'stock';
  const note = takeaway(r);
  const route = r.path ? r.path + r.via : r.via;
  const members = r.friends
    .map(
      ({ name, at }) =>
        `<li><span>${name}</span><b class="${at == null ? 'warn' : 'ok'}">${at != null ? duration(at) : r.pending ? 'Pending' : 'Missed'}</b></li>`,
    )
    .join('');
  open(
    'Review',
    `<div class="case-review">
    <div class="case-name">${r.location} · ${r.changes.firmware}</div>
    <strong class="case-outcome ${r.complete ? 'ok' : 'warn'}">${r.result}</strong>
    ${note ? `<p class="case-note">${note}</p>` : ''}
    ${r.transmissions ? `<p class="case-clock">From request · Wait ${duration(r.delay)}${r.last == null ? '' : ' · Last delivery ' + duration(r.last)}${r.pending ? ' · Cutoff ' + duration(r.cutoff) : ' · Last TX ' + duration(r.end)}</p>` : ''}
    ${r.transmissions ? `<p class="case-clock">${r.transmissions} ${r.transmissions === 1 ? 'transmission' : 'transmissions'}${r.later ? ' · ' + r.later + ' started after delivery' : ''}</p>` : ''}
    ${members ? `<ul class="case-friends" aria-label="Simulated delivery times">${members}</ul>` : ''}
    ${r.queueNote ?? ''}
    ${r.waitNote ?? ''}
    ${compareRuns(r, prior)}
    <div class="case-actions">
      <button class="accent" id="caseCompare">${test.label}</button>
      ${r.duration ? '<button id="caseReplay">Replay</button>' : ''}
    </div>
    <div class="case-links">
      <button id="caseAdjust">Settings</button>
      <button id="caseChoose">Scenarios</button>
      <button id="caseMore" aria-controls="caseEvidence" aria-expanded="false">Details</button>
    </div>
    <section id="caseEvidence" hidden>
      <div class="case-stats">
        <div><b>${duration(r.delay)}</b>Wait to send</div>
        <div><b>${percent(r.senderMeter ?? r.busy)}</b>${r.senderMeter == null ? 'Detectable airtime' : 'Sender radio meter'}</div>
        <div><b>${r.forwards}</b>Radios forwarding</div>
      </div>
      <p>${r.changes.preset} · ${r.changes.hops} · ${r.changes.beacons}${r.distanceM == null ? '' : ' · ' + r.distanceM + ' m at send'}</p>
      <p>${r.changes.positions}</p>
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
  $('caseFirmware').onclick = () => compare({ firmware: alternate });
}
