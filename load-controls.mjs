import { wikiLinks } from './wiki.mjs';
import { cohort, messageMix, scoreMessages } from './traffic-results.mjs';
import { rateLabel, mixLabel } from './traffic-mix.mjs';
import { buildOf, sharingSummary } from './firmware.mjs';
import { loadVerdict, queueSummary, queueValue } from './queue-view.mjs';
// Profile names describe offered demand. Channel access and smart GPS
// scheduling remain active in every case. Timed bursts are app requests.
export const profiles = {
  normal: { label: 'Still', move: false, turnover: false, burst: 0, burstWindow: 5 },
  gradual: { label: 'Gradual', move: true, turnover: true, burst: 0, burstWindow: 5 },
  walk: { label: 'Sets end', move: true, turnover: false, burst: 0, burstWindow: 5 },
  chat: { label: '25% text in 1 min', chatSize: 5, move: true, turnover: false, burst: 25, burstWindow: 60 },
  rush: { label: '25% text at once', move: true, turnover: false, burst: 25, burstWindow: 0 },
  all: { label: 'All text at once', move: true, turnover: false, burst: 100, burstWindow: 0 },
};
export const loadMinutes = (c) => c.move && !c.burst && !c.departureShare ? 10 : 4;
export function profileFor(c) {
  if (c.departureShare && c.move) return 'custom';
  return (
    Object.keys(profiles).find((id) => {
      const p = profiles[id];
      // Only Chat selects an audience. Keep other group sizes, but clear
      // its highlight when the user switches to Public or Mixed.
      if (id === 'chat' && (!c.chatSize || c.mixedTraffic) && !(c.mixedTraffic && (c.textMix || c.shortTexts))) return false;
      return p.move === c.move && (!c.move || p.turnover === !!c.turnover) &&
        p.burst === c.burst && (!p.burst || p.burstWindow === c.burstWindow);
    }) ?? 'custom'
  );
}

export function describe(c) {
  const count = Math.round((c.users * c.burst) / 100);
  const exit = c.move && c.departureShare ? 'Ranch exit · ' + c.departureShare + '% text in 1 min' : '';
  if (exit && !count) return exit;
  const gradual = c.move && c.turnover && !c.departureShare;
  if (gradual && !count) return 'Gradual departures from stages';
  if (!count) return c.move ? 'Crowds walk between sets' : 'Stationary · routine traffic';
  return (
    (exit ? exit + ' + ' : gradual ? 'Gradual + ' : c.move ? 'Walk + ' : '') + count + ' texts ' + (c.burstWindow ? 'in ' + c.burstWindow + ' s' : 'at once')
  );
}

export function relayLabel(hops, config = {}) {
  if (hops === 0) return 'Direct only';
  return hops + (hops === 1 ? ' hop' : ' hops') + (hops > buildOf(config).maxHops ? ' (test only)' : '');
}

export const audienceValue = (c) => (c.mixedTraffic ? 'mixed' : String(c.chatSize || 0));
export const audiencePatch = (value) => ({
  mixedTraffic: value === 'mixed',
  chatSize: value === 'mixed' ? 0 : Number(value),
});

// Use the message cohort, including requests that never got on air. Reporting
// waits only for frames that started can otherwise hide a saturated queue.
export function measureLoad(c, r) {
  const channel = cohort(r.load.messages);
  const dmOnly = !channel.length && c.mixedTraffic && c.textMix?.dm === 100;
  const messages = dmOnly ? r.load.messages.filter(p => p.kind === 'dm')
    .map(p => ({ ...p, targets: 1, reached: Number(p.delivered) })) : channel;
  const burst = messages[0]?.burst ? messages.length : 0;
  const waits = messages
    .filter((p) => p.start != null)
    .map((p) => p.start - p.born)
    .sort((a, b) => a - b);
  const worst = r.load.monitors.reduce(
    (worst, p, index) => {
      const trace = p.meter ?? p.busy;
      const peak = Math.max(...trace);
      return peak > worst.peak ? { peak, name: p.name, index, end: trace.indexOf(peak) + 1 } : worst;
    },
    { peak: -1, name: '' },
  );
  return {
    transmissions: r.load.series?.reduce((sum, row) => sum + row.tx, 0),
    relays: r.load.series?.reduce((sum, row) => sum + row.relays, 0),
    opaqueRelays: r.load.opaqueRelays,
    rxRearms: r.rxRearms,
    firmware: c.firmware,
    gpsSeconds: c.gpsSeconds,
    squadShare: c.squadShare,
    privatePositionShare: c.privatePositionShare,
    forestPositions: c.forestPositions,
    minutes: (r.load.series?.length || 240) / 60,
    users: c.users,
    mast: c.mast,
    beacons: c.beacons,
    preset: c.preset,
    hops: c.hops,
    power: c.power,
    description: describe(c),
    channel:
      (dmOnly ? 'Direct messages' : c.mixedTraffic
        ? burst
          ? 'Mixed · surge in groups of ' + (c.chatSize || 5)
          : 'Mixed'
        : c.chatSize
          ? 'Private groups of ' + c.chatSize
          : 'Public channel') + (dmOnly ? '' : c.broadcastAck ? ' · phone retries' : ' · single broadcast attempt'),
    chatSize: c.mixedTraffic ? (burst ? c.chatSize || 5 : 0) : c.chatSize || 0,
    mixedTraffic: !!c.mixedTraffic,
    dmOnly,
    rate: rateLabel(c),
    split: mixLabel(c),
    mix: messageMix(r.load.messages),
    areas: r.load.areas ?? [],
    queues: queueSummary(r.load.health),
    attempted: messages.length,
    started: waits.length,
    dropped: messages.filter((p) => p.dropped && p.start == null && !p.retryPending && !p.queued).length,
    within: waits.filter((t) => t <= 60).length,
    ...scoreMessages(messages, c.users),
    p95: waits[Math.floor((waits.length - 1) * 0.95)] ?? null,
    burst,
    held: r.gated,
    due: r.offeredPos,
    sent: r.positionStartsInWindow,
    startedInDrain: r.positionStartsInWindow == null ? null : r.onAirPos - r.positionStartsInWindow,
    heard: r.heardOrigins,
    origins: r.publicOrigins,
    peak: worst.peak,
    at: worst.name,
    index: worst.index,
    end: worst.end,
    busy: r.busy,
    bytes: c.packetSize,
  };
}

const $ = (id) => document.getElementById(id);
export const mixedAssumptions = (c) =>
  'Every handheld belongs to a group. About ' + (c.squadShare ?? 65) + '% are active group users. ' + sharingSummary(c) + '. Anyone can send in a surge. DMs assume known keys. Active members send them to a groupmate, others to a random peer.';
const pct = (n) => (n == null ? '—' : n.toFixed(1) + '%');
const ft = (m) => Math.round(m / 0.3048) + ' ft';
const wait = (n) => (n == null ? '—' : n < 1 ? Math.round(1000 * n) + ' ms' : n.toFixed(1) + ' s');
const value = (v, label) => '<div><b>' + v + '</b>' + label + '</div>';

function mixTable({ mix, burst, mixedTraffic, minutes }) {
  const number = (n) => n.toLocaleString('en-US');
  const row = (label, m) =>
    `<tr><td>${label}</td><td>${number(m.requests)}</td><td>${m.targets ? number(m.delivered) + ' / ' + number(m.targets) : '—'}</td><td>${pct(m.targets ? (100 * m.delivered) / m.targets : null)}</td></tr>`;
  return `<h3>Messages over ${minutes} minutes</h3>
    <table class="checks" id="messageMix">
      <thead><tr><th>Audience</th><th>Requests</th><th>Received</th><th>Rate</th></tr></thead>
      <tbody>${row('Public', mix.public)}${row('Group', mix.group)}${row('DM', mix.dm)}</tbody>
    </table>
    <p class="sub">${mix.dm.requests ? `DM senders received ${mix.dm.confirmed} of ${mix.dm.requests} possible ACKs. ` : ''}
    Received compares copies decoded by ${minutes + 1}:00 with all intended copies, even for unsent requests. ${burst ? 'This table includes routine messages and the surge.' : 'One public request targets every other handheld.'}
    ${mixedTraffic ? 'Mixed uses sample texts of different lengths for routine traffic.' : ''}</p>`;
}

function queueResult(q, names, minutes) {
  if (!q) return '';
  const { peak } = q;
  return `<h3>Could the queues keep up?</h3>
    <div class="power-readout">
      ${value(q.pending, `Waiting at ${minutes}:00`)}${value(q.originDrops, 'Origin drops')}${value(q.relayDrops, 'Relay drops')}
    </div>
    <p class="sub">At ${minutes}:00 the fleet had ${q.textsPending} pending and ${q.textsDropped} dropped out of ${q.textsOffered} text requests, including DMs. The queue counts above include updates and retries. A dropped relay copy can still arrive another way.</p>
    ${
      peak && peak.mean > 0
        ? `<p>The highest average queue was at ${names[peak.index]}. Radios within ${q.radius} m averaged ${queueValue(peak.mean)} waiting packets each. ${peak.full} of ${peak.radios} had full queues.</p>
      <button id="seekQueues" class="outline">View queue map · ${Math.floor(peak.time / 60)}:${String(peak.time % 60).padStart(2, '0')}</button>`
        : ''
    }`;
}

function areaTable(list) {
  if (!list.length) return '';
  return (
    '<details id="areaTraffic"><summary>Delivery by area · ' +
    list.length +
    ' areas</summary><p class="sub">Grouped by each recipient’s starting area, even while walking. Areas with the most missed copies appear first. Small groups can give unstable rates.</p><table class="checks"><thead><tr><th>Start area</th><th>Received</th><th>Missed</th><th>Rate</th></tr></thead><tbody>' +
    list
      .map(
        (a) =>
          '<tr><td>' +
          a.name +
          '</td><td>' +
          a.received +
          '</td><td>' +
          (a.attempts - a.received) +
          '</td><td>' +
          pct((100 * a.received) / a.attempts) +
          '</td></tr>',
      )
      .join('') +
    '</tbody></table></details>'
  );
}
// This is an experiment with driver timing. It is not a device setting.
// Run only on request, without keeping a second event log on the phone.
function timingPanel(r, checkTiming) {
  const panel = $('timingResult');
  if (!panel) return;
  const alt = r.timing;
  if (alt) {
    const row = (label, run) =>
      `<tr><td>${label}</td><td>${pct(run.reach)}</td><td>${wait(run.p95)}</td><td>${pct(run.busy)}</td></tr>`;
    const complete = r.attempted
      ? `All intended recipients got ${r.allReceived} of ${r.attempted} messages with receive resets and ${alt.allReceived} without them. `
      : '';
    panel.innerHTML =
      '<table class="checks"><thead><tr><th>Timer</th><th>Delivery</th><th>P95 wait</th><th title="Median detectable airtime at handhelds">Busy</th></tr></thead><tbody>' +
      row('Current', r) +
      row('No resets', alt) +
      '</tbody></table><p class="sub">' +
      complete +
      'Busy is median detectable airtime at handhelds. Across all radios, the test simulated ' +
      (r.rxRearms ?? alt.rxRearms).toLocaleString('en-US') +
      ' timer resets during the run. Actual delivery may fall outside these estimates.</p>';
    return;
  }
  panel.innerHTML = r.checking
    ? '<p class="sub">Replaying the same text requests…</p>'
    : '<button id="checkTiming">' + (r.checkFailed ? 'Retry timing check' : 'Run timing check') + '</button>';
  if (r.checking) return;
  $('checkTiming').onclick = () => {
    r.checking = true;
    timingPanel(r, checkTiming);
    checkTiming((result) => {
      r.checking = false;
      // Do not compare unmatched populations or a different surge.
      if (result && result.targets === r.targets && result.attempted === r.attempted) r.timing = result;
      else r.checkFailed = true;
      timingPanel(r, checkTiming);
    });
  };
}

export function loadControls({ c, base, apply, open, track, showPeak, checkTiming }) {
  const history = [];
  const customHeight = () =>
    base.nodes.slice(c.users).some((p) => p.radioHeight != null && p.radioHeight !== c.mast);
  const el = $('trafficLab');
  el.hidden = false;
  const toggle = (show) => {
    $('campHeight').hidden = !show;
    $('campToggle').setAttribute('aria-expanded', String(show));
    document.body.classList.toggle('camp-edit', show);
  };
  // Phones put infrequently changed inputs in a disclosure. Keep it open
  // across recomputations so users can adjust multiple controls together.
  const setupButton = $('loadSetupToggle');
  const setup = $('loadSetup');
  const expanded = () => setupButton.getAttribute('aria-expanded') === 'true';
  const showSetup = (show) => {
    setupButton.setAttribute('aria-expanded', String(show));
    el.classList.toggle('show-load-setup', show);
    if (!show) toggle(false);
  };
  const dismiss = (event) => {
    if (expanded() && !setup.contains(event.target) && !setupButton.contains(event.target)) showSetup(false);
  };
  const escape = (event) => {
    if (event.key !== 'Escape' || !expanded() || $('dialog').open) return;
    event.stopPropagation(); // Close the disclosure before leaving network load.
    showSetup(false);
    setupButton.focus();
  };
  setupButton.onclick = () => showSetup(!expanded());
  document.addEventListener('pointerdown', dismiss, true);
  document.addEventListener('keydown', escape, true);
  $('campToggle').onclick = () => toggle($('campHeight').hidden);
  $('heightDone').onclick = () => showSetup(false);
  const sliders = { networkSize: 'users', liveMast: 'mast', liveBeacons: 'beacons' };
  const inputs = Object.entries(sliders);
  function paint() {
    const draft = { ...c };
    for (const [id, k] of inputs) {
      const input = $(id);
      draft[k] = input.valueAsNumber;
      track(input);
    }
    $('networkCount').value = draft.users;
    $('loadSetupLabel').textContent = draft.users + ' radios';
    $('loadSetupPreset').textContent = profiles[profileFor(draft)]?.label ?? 'Custom';
    setupButton.setAttribute('aria-label', 'Traffic setup, ' + draft.users + ' handhelds, ' + describe(draft));
    $('campCount').value = draft.beacons;
    $('antennaHeight').value = ft(draft.mast) + ' · ' + draft.mast.toFixed(1) + ' m';
    const varied = customHeight() && draft.mast === c.mast;
    $('campToggle').textContent = draft.beacons + ' camp · ' + (varied ? 'Custom' : ft(draft.mast));
    $('profileNote').textContent = describe(draft);
    for (const b of el.querySelectorAll('[data-fleet]'))
      b.setAttribute('aria-pressed', String(draft.users === +b.dataset.fleet));
    for (const b of el.querySelectorAll('[data-mast]'))
      b.setAttribute('aria-pressed', String(!varied && draft.mast === +b.dataset.mast));
  }
  for (const [id, key] of inputs) {
    const input = $(id);
    input.oninput = paint;
    input.onchange = () => {
      if (c[key] !== input.valueAsNumber || (key === 'mast' && customHeight()))
        apply({ [key]: input.valueAsNumber });
    };
  }
  for (const b of el.querySelectorAll('[data-mast],[data-fleet]'))
    b.onclick = () => {
      const input = $(b.dataset.mast ? 'liveMast' : 'networkSize');
      input.value = b.dataset.mast || b.dataset.fleet;
      paint();
      input.onchange();
    };
  const channel = $('trafficChannel');
  channel.onchange = () => apply(audiencePatch(channel.value));
  function controls() {
    const size = c.chatSize || 0;
    const options = [...new Set([0, 2, 3, 4, 5, 8, 10, 15, 20, 30, 50, 100, 200, 500, c.users, size])]
      .filter((x) => x <= c.users)
      .sort((a, b) => a - b);
    channel.replaceChildren(
      new Option(c.textMix ? 'Custom mix' : 'Mixed', 'mixed'),
      ...options.map((x) => new Option(x ? 'Group · ' + x : 'Public', x)),
    );
    channel.value = audienceValue(c);
    // Advanced accepts exact counts that a ten-radio slider would round.
    $('networkSize').step = c.users % 10 ? 1 : 10;
    for (const [id, key] of inputs) $(id).value = c[key];
    paint();
  }
  $('runHistory').onclick = () => {
    const r = history[0];
    if (!r) return;
    toggle(false);
    open(
      'Network load results',
      '<p>' +
        buildOf(r).label + ' · ' +
        r.users +
        ' handhelds · ' +
        r.preset +
        ' · ' +
        relayLabel(r.hops, r) +
        ' · ' +
        r.power +
        ' dBm · ' +
        r.description +
        ' · ' +
        r.channel + ' · ' + r.rate + ' · ' + r.split +
        '</p>' +
        (r.burst ? '<h3>Surge broadcasts</h3>' : r.dmOnly ? '<h3>Direct messages</h3>' : '<h3>Channel broadcasts</h3>') +
        '<p class="load-verdict">' +
        loadVerdict(r) +
        '</p>' +
        (r.hops > buildOf(r).maxHops
          ? '<p class="sub">The draft EF27 profile caps forwarding at three hops. This test assumes a higher limit across the whole network.</p>'
          : '') +
        '<div class="power-readout">' +
        value(pct(r.reach), r.dmOnly ? 'DM delivery' : r.chatSize ? 'Member delivery' : 'Delivery') +
        value(wait(r.p95), 'P95 wait') +
        value(r.within + ' / ' + r.attempted, 'Started in 60 s') +
        '</div>' +
        '<p class="sub">' +
        (r.dmOnly ? 'One recipient per DM. Compare delivery and ACKs below.' : r.burst
          ? 'Surge requests only.'
          : r.mixedTraffic
            ? 'Public and group copies combined, excluding DMs. Large audiences weigh more.'
            : 'Ordinary texts, excluding DMs.') +
        (r.chatSize && !r.dmOnly
          ? ' Each request is one encrypted broadcast. The group size includes the sender. Nonmembers can forward without reading.'
          : '') +
        ' ' +
        r.started +
        ' of ' +
        r.attempted +
        ' started by ' + (r.minutes + 1) + ':00 including a minute to drain the queues. ' +
        (r.started === r.attempted
          ? ''
          : r.attempted -
            r.started -
            r.dropped +
            ' still queued or waiting to retry, ' +
            r.dropped +
            ' dropped before sending. ') +
        'Delivery counts intended copies, including misses when a request never started. P95 measures time until transmission starts for requests that went on air.</p>' +
        (r.attempted
          ? '<h3>Who got the text?</h3><p>' +
            r.delivered.toLocaleString('en-US') +
            ' of ' +
            r.targets.toLocaleString('en-US') +
            ' intended copies arrived. ' +
            r.allReceived +
            ' of ' +
            r.attempted +
            ' messages reached every intended recipient.</p>' +
            (r.chatSize && !r.dmOnly
              ? '<p class="sub">Across all other handhelds, ' +
                pct(r.rfReach) +
                ' of radio copies were heard, including encrypted copies outside the group. The last group may differ in size to avoid a group of one.</p>'
              : '') +
            areaTable(r.areas)
          : '') +
        mixTable(r) +
        queueResult(r.queues, r.names, r.minutes) +
        (r.transmissions && r.opaqueRelays != null
          ? `<p class="sub">Relays accounted for ${r.relays} of ${r.transmissions} transmission starts. In ${r.opaqueRelays} of those relays the radio forwarded a packet it could not decrypt.</p>`
          : '') +
        '<h3>Local congestion</h3><p>' +
        r.at +
        ' had the highest radio estimate at ' +
        pct(r.peak) +
        '. Median detectable airtime at handhelds was ' +
        pct(r.busy) +
        ' over ' + r.minutes + ' minutes.</p>' +
        '<button id="seekPeak" class="accent">View peak at ' +
        Math.floor(r.end / 60) +
        ':' +
        String(r.end % 60).padStart(2, '0') +
        ' · ' +
        r.at +
        '</button>' +
        '<p>' +
        r.held +
        ' of ' +
        r.due +
        ' position requests were still held by local traffic limits at ' + r.minutes + ':00. ' +
        r.sent +
        ' started during the run.' +
        (r.startedInDrain ? ' Another ' + r.startedInDrain + ' started during the extra minute.' : '') +
        (r.beacons
          ? ' By ' + (r.minutes + 1) + ':00 camp heard ' + r.heard + ' of ' + r.origins + ' radios that requested a public fix.'
          : ' No camp receivers were present.') +
        '</p>' +
        '<h3>Recent runs</h3><table class="checks recent"><thead><tr><th>Layout & demand</th><th>Reach</th><th>P95 wait</th><th title="Median detectable airtime at handhelds">Busy</th></tr></thead><tbody>' +
        history
          .map(
            (h, i) =>
              '<tr' +
              (!i ? ' class="highlight"' : '') +
              '><td>' +
              h.users +
              ' · ' +
              h.beacons +
              ' camp' +
              (h.customHeight ? ' · custom heights' : ' at ' + h.mast + ' m') +
              '<small>' +
              buildOf(h).short + ' · ' + h.minutes + ' min · ' + h.description +
              ' · ' +
              h.channel +
              ' · ' +
              h.preset +
              ' · ' +
              relayLabel(h.hops, h) +
              ' · ' +
              h.power +
              ' dBm' +
              ' · ' +
              h.rate + ' · ' + h.split +
              (h.mixedTraffic ? (h.burst ? ' · ' + h.bytes + ' B surge' : '') : ' · ' + h.bytes + ' B') +
              '</small></td><td>' +
              pct(h.reach) +
              '</td><td>' +
              wait(h.p95) +
              '</td><td>' +
              pct(h.busy) +
              '</td></tr>',
          )
          .join('') +
        '</tbody></table><p class="sub">Change one setting between runs. More radios can create routes and add traffic. These are simulated outcomes, sensitive to timing and radio placement.</p>' +
        '<details id="timingCheck"><summary>How much does radio timing matter?</summary>' +
        '<p class="sub">A received packet can restart a radio’s wait to transmit. Keep the same crowd, radios and text requests. The current model resets a queued wait after a decoded packet or payload CRC error. Compare it with leaving the timer alone. We cannot tell which damaged packets or overlapping notifications would reset a real radio.</p>' +
        '<div id="timingResult" role="status"></div></details>' +
        '<details><summary>What these scenarios assume</summary>' +
        (r.mixedTraffic ? `<p class="sub">${mixedAssumptions(r)}</p>` : '') +
        '<p class="sub">Gradual spreads departures over time. Each stagegoer has a 20% chance of leaving during a 15-minute window. About 13% start in a ten-minute run. This is a modeling assumption. Sets end and the three text surges start all stage audiences walking at once. At the three largest stages, the Ranch crowd heads to Sherwood Court, Sherwood Court heads to Tripolee, and Tripolee heads to Ranch. Campers stay put. Walking dots interpolate between waypoints. Waves and transmit badges use radio locations from the nearest minute. Area listeners sample paths every 15 seconds.</p>' +
        '<p class="sub">Smart positions depend on time, distance, GPS precision and local channel use. EF27 event mode and the stock public primary enforce a 300 s minimum. Start times assume an already running fleet.</p>' +
        '<p class="sub">The one-minute text preset keeps the selected private group size or uses five by default. At 2:00, 25% of handhelds request a text over one minute. The simultaneous presets request all their texts at 2:00. Use the audience menu to compare with public broadcasts under the same demand. Having everyone text at once is an extreme test. These fractions are adjustable assumptions.</p></details>',
      false,
      `<p>Compare the same traffic mix across runs. A lower wait can hide messages that never went on air. Check how many recipients got a copy and whether the queues drained.</p>
      <p>The busiest listener describes one place. Handhelds elsewhere can see very different activity.</p>
      ${wikiLinks('meter', 'traffic')}`,
    );
    $('seekPeak').onclick = () => showPeak(r.index, r.end);
    if ($('seekQueues'))
      $('seekQueues').onclick = () => showPeak(r.queues.peak.index, r.queues.peak.time, true);
    timingPanel(r, checkTiming);
  };
  return {
    controls,
    wait() {
      controls();
      $('runHistory').textContent = 'Running…';
      $('runHistory').disabled = true;
    },
    ready(result) {
      const r = measureLoad(c, result);
      r.names = result.load.monitors.map((m) => m.name);
      r.customHeight = customHeight();
      history.unshift(r);
      history.length = Math.min(12, history.length);
      $('runHistory').disabled = false;
      const score = document.createElement('span');
      score.textContent = pct(r.reach) + ' ›';
      $('runHistory').replaceChildren('Results ', score);
    },
    destroy() {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', escape, true);
      setupButton.onclick = null;
      showSetup(false);
      el.hidden = true;
    },
  };
}
