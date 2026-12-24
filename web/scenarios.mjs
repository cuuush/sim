import { journeys } from './journeys.mjs';
import { probeSize } from './frames.mjs';
import { modem } from './rf.mjs';
import { deliveryTiming } from './replay.mjs';
import { recipients } from './audience.mjs';
import { receptionPath } from './forwarding.mjs';
import { explainReason } from './network.mjs';
import { grow } from './growth.mjs';
import { generate } from './scene.mjs';

const $ = (id) => document.getElementById(id);
const nameOf = (preset) => preset.replace(/([a-z])([A-Z])/g, '$1 $2');
const duration = (t) => (t == null ? '—' : t < 1 ? Math.round(t * 1000) + ' ms' : t.toFixed(2) + ' s');
const percent = (n) => (n == null ? '—' : n.toFixed(1) + '%');
const primary = [
  ['stages', 'DM a friend', 'Sherwood Court → Tripolee · Night'],
  ['jacket', 'DM someone at camp', 'Sherwood Court → Kilowatt · Night'],
  ['gate', 'Text my group', 'Main gate → Four friends · Afternoon'],
  ['day', 'Broadcast to everyone', 'Main gate → All handhelds · Afternoon'],
];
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
export const scenarioTitle = (key) =>
  primary.find(([id]) => id === key)?.[1] ?? journeys.find(([id]) => id === key)?.[2];

const activityName = (burst, window) =>
  !burst ? 'Routine' : window ? `${burst}% in ${window} s` : `${burst}% at once`;
export function picker({ open, icons, start, history }) {
  const card = ([key, title, description]) => {
    const [, icon, name, note] = journeys.find(([id]) => id === key);
    return `<button class="scenario" data-story="${key}"><i data-icon="${icon}"></i><span>${title || name}<small>${description || note}</small></span><i data-icon="play"></i></button>`;
  };
  const extra = (title, keys) =>
    `<details><summary>${title}</summary>${keys.map((id) => card([id])).join('')}</details>`;
  open(
    'Scenarios',
    `<div class="case-picker">
    ${primary.map(card).join('')}
    ${extra('More trips and meetups', ['exit', 'woods', 'group', 'cars', 'return', 'back40'])}
    ${extra('Coverage and congestion tests', ['lone', 'back', 'turnover', 'across', 'lane', 'rows'])}
    ${recentRuns(history)}
    <label class="case-series">Test eight send times<input id="case-series" type="checkbox" role="switch"/></label>
  </div>`,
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
  const ids = [source, friend, ...group].filter((i) => i >= 0);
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
  return { source: match(source), friend: match(friend), group: group.map(match) };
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
    const p = (next.nodes[id] = { ...old, person: owner.person });
    if (owner.group !== old.group) {
      // No assignment at this stage in the new layout. Treat this
      // participant like a manually placed wearer during a walk.
      p.moved = true;
    }
    next.people[2 * p.person] = p.x;
    next.people[2 * p.person + 1] = p.y;
    taken.add(id);
  }
  for (let i = 0; i < c.users; i++) next.nodes[i].radioId = base.nodes[i].radioId;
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
  for (const id of ids) {
    if (trial.forward[id]?.at != null && receptionPath(trial, id).some((leg) => nodes[leg.from].beacon))
      camp++;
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
      : `${received} of ${ids.length} reached${pending && !complete ? ' by cutoff' : ''}`;
  const path =
    route.length === 1
      ? 'Direct'
      : route.length > 1
        ? route.length - 1 + (route.length === 2 ? ' relay' : ' relays')
        : '';
  const via = camp ? (friend >= 0 ? ' via camp' : camp + ' via camp') : '';
  const changes = {
    preset: nameOf(c.preset),
    users: c.users + ' handhelds',
    beacons: c.beacons + ' beacons',
    hops: c.hops + ' hops',
    burst: activityName(c.burst, c.burstWindow),
    noise: '+' + c.extraNoise + ' dB noise',
    power: c.power + ' dBm',
    height: c.mast + ' m mast',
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
    complete,
    total: ids.length,
    pending,
    reason,
    first: arrivals[0],
    last,
    ack,
    path,
    via,
    camp,
    busy: trial.senderBusy,
    deferrals: trial.busyDeferrals,
    delay: first?.t,
    cutoff: trial.observationEnd,
    bytes,
    noise: radio.noise,
    air: radio.air(bytes),
    end: trial.end,
    forwards: forwards.length,
    transmissions: trial.events.length,
    attempts: trial.originAttempts,
    at: trial.at,
  };
}

function advice(r) {
  if (!r.transmissions)
    return (
      (r.pending
        ? 'The radio was still waiting to send when the simulation stopped.'
        : explainReason(r.reason)) + ' Try a faster preset or spread out texts in Network load.'
    );
  if (r.pending && !r.complete)
    return 'The observation ended with packets outstanding. Unresolved destinations could still receive a copy.';
  if (!r.complete && r.total === 1) {
    const why = explainReason(r.reason);
    return (
      why +
      (r.reason === 'weak'
        ? ' Test a camp beacon near the gap and inspect the route.'
        : ['collision', 'halfDuplex', 'rejected', 'evicted'].includes(r.reason)
          ? ' Try a shorter airtime or spread out the extra texts.'
          : '')
    );
  }
  if (!r.complete)
    return 'Open radio details to locate the gaps. A missed copy can mean weak signal, a busy receiver or a collision.';
  if (r.mode === 'DM' && r.ack == null)
    return 'Your friend’s radio decoded the message. You got no confirmation by the end of this run.';
  if (r.camp)
    return 'A camp beacon carried at least one first delivery. Rerun with fewer beacons to test how much it helped.';
  if (r.deferrals)
    return 'Other traffic delayed your radio. A faster modem can shorten airtime at the cost of sensitivity.';
  return r.mode === 'DM'
    ? 'A confirmation means your friend’s radio decoded the text. It does not say whether they read it.'
    : 'Only the simulator knows which people received this broadcast. Their radios send no individual confirmations.';
}

function recentRuns(history) {
  return history.length
    ? `<details class="case-log"><summary>Recent results · ${history.length}</summary>${history
        .map(
          (r) =>
            `<p><b>${r.title} · ${r.result}</b><br>${r.changes.preset} · ${r.changes.users} · ${r.changes.beacons}<br>${r.changes.burst} · ${r.changes.hops} · ${percent(r.busy)} busy</p>`,
        )
        .join('')}</details>`
    : '';
}

export function compareRuns(now, prior) {
  if (!prior || prior.key !== now.key) return '';
  const changes = Object.keys(now.changes).filter((k) => now.changes[k] !== prior.changes[k]);
  const edits = changes.map((k) => prior.changes[k] + ' → ' + now.changes[k]);
  if (now.split !== prior.split) edits.push('Stage mix changed');
  if (!edits.length) return '';
  const changed = edits.join(' · ');
  let result = 'Previously ' + prior.result.toLowerCase() + '.';
  if (now.total === 1 && now.complete && prior.complete) {
    const d = now.last - prior.last;
    result =
      Math.abs(d) < 0.001
        ? 'Same delivery time.'
        : 'Delivery was ' + duration(Math.abs(d)) + (d < 0 ? ' faster.' : ' slower.');
  } else if (now.total > 1 && now.total === prior.total) {
    const d = now.received - prior.received;
    result = !d ? 'Same number reached.' : Math.abs(d) + (d > 0 ? ' more' : ' fewer') + ' reached.';
  }
  return `<div class="case-change"><b>${changed}</b><br>${result} Sender busy ${percent(prior.busy)} → ${percent(now.busy)}.</div>`;
}
export function showReview({ r, prior, history, open, replay, inspect, adjust, choose }) {
  const dm = r.mode === 'DM';
  const confirmation =
    dm && r.transmissions
      ? r.ack == null
        ? r.pending
          ? 'Unconfirmed at cutoff'
          : 'No confirmation'
        : 'Confirmed at ' + duration(r.ack)
      : '';
  const contact = [r.path ? 'First path · ' + r.path + r.via : r.via, confirmation].filter(Boolean);
  const delivery = r.total > 1 && r.received ? 'Last delivery at ' + duration(r.last) : '';
  const desc = [...contact, delivery].filter(Boolean).join(' · ');
  open(
    'Review',
    `<div class="case-review">
    <div class="case-name">${r.mode} · ${r.location}${r.distanceM == null ? '' : ' · ' + r.distanceM + ' m at send'}</div>
    <strong class="case-outcome ${r.complete ? 'ok' : 'warn'}">${r.result}</strong>
    ${desc ? `<div class="case-confirm">${desc}</div>` : ''}
    <div class="case-stats">
      <div><b>${duration(r.delay)}</b>Wait to send</div>
      <div><b>${percent(r.busy)}</b>Busy at sender</div>
      <div><b>${r.forwards}</b>Total relays</div>
    </div>
    ${compareRuns(r, prior)}
    <p>${advice(r)}</p>
    <button class="accent" id="caseAdjust">Change settings</button>
    <div class="case-actions"><button id="caseReplay">Replay</button><button id="caseDetails">Radio details</button></div>
    <button id="caseChoose">Choose another scenario</button>
    <details><summary>How this run worked</summary>
      ${r.mode === 'DM' ? '<p>This DM assumes both radios already have each other’s public keys. A returning acknowledgment confirms radio delivery. Only a human reply tells you someone read it.</p>' : '<p>A relay echo can stop retries. The simulator can count individual deliveries, but the sender gets no receipt from each reader.</p>'}
      <p>${r.bytes} bytes including headers · ${duration(r.air)} per original packet. ${r.attempts} sender attempts, ${r.deferrals} busy-channel deferrals and ${r.transmissions} total transmissions including returns. ${r.transmissions && (r.cutoff == null || r.end <= r.cutoff) ? 'Last transmission ends at ' + duration(r.end) + '.' : ''} ${r.pending ? 'Packets were still pending after ' + duration(r.cutoff) + '.' : ''}</p>
      <p>Total relays counts each radio that forwarded the outgoing message once, even if it transmitted more copies. Many can transmit in parallel. A confirmation uses a separate return path. Reception requires a full packet. A sweep shows signal strength over the packet’s airtime, with the actual radio flight stretched for visibility.</p>
      <p>Time starts when the radio gets the message, ${r.at} s into the run. Busy is the share of the previous minute with a detectable transmission at this sender, including its own. Simulated noise floor ${r.noise.toFixed(1)} dBm. The three-second preview shows real events from this run.</p>
      <p>Changing the modem changes the entire fleet. The model keeps the same participants for this conversation. A larger fleet adds traffic as well as possible relays. One simulated result cannot establish reliability.</p>
    </details>
    ${recentRuns(history)}
  </div>`,
  );
  $('caseReplay').onclick = replay;
  $('caseDetails').onclick = inspect;
  $('caseChoose').onclick = choose;
  $('caseAdjust').onclick = adjust;
}
