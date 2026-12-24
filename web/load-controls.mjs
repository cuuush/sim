import { cohort, scoreMessages } from './traffic-results.mjs';
// Profile names describe offered demand. Channel access and smart GPS
// scheduling remain active in every case. Timed bursts are app requests.
export const profiles = {
  normal: { label: 'Normal', move: false, burst: 0, burstWindow: 5 },
  walk: { label: 'Walking', move: true, burst: 0, burstWindow: 5 },
  chat: { label: 'Group chat', chatSize: 5, move: true, burst: 25, burstWindow: 60 },
  rush: { label: '25% rush', move: true, burst: 25, burstWindow: 0 },
  all: { label: 'All send', move: true, burst: 100, burstWindow: 0 },
};
export function profileFor(c) {
  if (c.departureShare && c.move) return 'custom';
  return (
    Object.keys(profiles).find((id) => {
      const p = profiles[id];
      return p.move === c.move && p.burst === c.burst && (!p.burst || p.burstWindow === c.burstWindow);
    }) ?? 'custom'
  );
}

export function describe(c) {
  const count = Math.round((c.users * c.burst) / 100);
  if (c.move && c.departureShare) return 'Ranch exit · 20% text in 1 min';
  if (!count) return c.move ? 'All stages move · smart GPS' : 'Stationary · routine traffic';
  return (
    (c.move ? 'Walk + ' : '') + count + ' texts ' + (c.burstWindow ? 'in ' + c.burstWindow + ' s' : 'at once')
  );
}

export function relayLabel(hops) {
  if (hops === 0) return 'Direct only';
  return hops + (hops === 1 ? ' hop' : ' hops') + (hops > 3 ? ' (test only)' : '');
}

// Use the message cohort, including requests that never got on air. Reporting
// waits only for frames that started can otherwise hide a saturated queue.
export function measureLoad(c, r) {
  const messages = cohort(r.load.messages);
  const waits = messages
    .filter((p) => p.start != null)
    .map((p) => p.start - p.born)
    .sort((a, b) => a - b);
  const worst = r.load.monitors.reduce(
    (worst, p, index) => {
      const peak = Math.max(...p.busy);
      return peak > worst.peak ? { peak, name: p.name, index, end: p.busy.indexOf(peak) + 1 } : worst;
    },
    { peak: -1, name: '' },
  );
  return {
    users: c.users,
    mast: c.mast,
    beacons: c.beacons,
    preset: c.preset,
    hops: c.hops,
    power: c.power,
    description: describe(c),
    channel:
      (c.chatSize ? 'Private groups of ' + c.chatSize : 'Public channel') +
      (c.broadcastAck ? ' · phone retries' : ' · single attempt'),
    chatSize: c.chatSize || 0,
    areas: r.load.areas ?? [],
    attempted: messages.length,
    started: waits.length,
    dropped: messages.filter((p) => p.dropped && p.start == null).length,
    within: waits.filter((t) => t <= 60).length,
    ...scoreMessages(messages, c.users),
    p95: waits[Math.floor((waits.length - 1) * 0.95)] ?? null,
    burst: messages[0]?.burst ? messages.length : 0,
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
    traffic: c.traffic,
    bytes: c.packetSize,
  };
}

const $ = (id) => document.getElementById(id);
const pct = (n) => (n == null ? '—' : n.toFixed(1) + '%');
const ft = (m) => Math.round(m / 0.3048) + ' ft';
const wait = (n) => (n == null ? '—' : n < 1 ? Math.round(1000 * n) + ' ms' : n.toFixed(1) + ' s');
const value = (v, label) => '<div><b>' + v + '</b>' + label + '</div>';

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
      ? `All intended recipients got ${r.allReceived} of ${r.attempted} messages with the current timer and ${alt.allReceived} with restarts. `
      : '';
    panel.innerHTML =
      '<table class="checks"><thead><tr><th>Timer</th><th>Delivery</th><th>P95 wait</th><th>Busy</th></tr></thead><tbody>' +
      row('Current', r) +
      row('Restart', alt) +
      '</tbody></table><p class="sub">' +
      complete +
      'Busy is median handheld airtime. Across all radios, the test simulated ' +
      alt.rxRearms.toLocaleString('en-US') +
      ' timer resets in four minutes. Actual delivery may fall outside these estimates.</p>';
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
  $('campToggle').onclick = () => toggle($('campHeight').hidden);
  $('heightDone').onclick = () => toggle(false);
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
  channel.onchange = () => apply({ chatSize: Number(channel.value) });
  function controls() {
    const size = c.chatSize || 0;
    const options = [...new Set([0, 2, 3, 4, 5, 8, 10, 15, 20, 30, 50, 100, 200, 500, c.users, size])]
      .filter((x) => x <= c.users)
      .sort((a, b) => a - b);
    channel.replaceChildren(
      ...options.map((x) => new Option(x ? 'Group · ' + x : 'Public', x, false, x === size)),
    );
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
      'Traffic results',
      '<p>' +
        r.users +
        ' handhelds · ' +
        r.preset +
        ' · ' +
        relayLabel(r.hops) +
        ' · ' +
        r.power +
        ' dBm · ' +
        r.description +
        ' · ' +
        r.channel +
        '</p>' +
        (r.hops > 3
          ? '<p class="sub">The draft EF27 profile caps forwarding at three hops. This test assumes a higher limit across the whole network.</p>'
          : '') +
        '<div class="power-readout">' +
        value(pct(r.reach), r.chatSize ? 'Member delivery' : 'Delivery') +
        value(wait(r.p95), 'P95 wait') +
        value(r.within + ' / ' + r.attempted, 'Started in 60 s') +
        '</div>' +
        '<p class="sub">' +
        (r.burst ? 'Surge requests only.' : 'Ordinary texts, excluding DMs.') +
        (r.chatSize
          ? ' Each request is one encrypted broadcast. The group size includes the sender. Nonmembers can forward without reading.'
          : '') +
        ' ' +
        r.started +
        ' of ' +
        r.attempted +
        ' started by 5:00 including a minute to drain the queues. ' +
        (r.started === r.attempted
          ? ''
          : r.attempted -
            r.started -
            r.dropped +
            ' still queued, ' +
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
            (r.chatSize
              ? '<p class="sub">Across all other handhelds, ' +
                pct(r.rfReach) +
                ' of radio copies were heard, including encrypted copies outside the group. The last group may differ in size to avoid a group of one.</p>'
              : '') +
            areaTable(r.areas)
          : '') +
        '<h3>Local congestion</h3><p>' +
        r.at +
        ' had the busiest minute at ' +
        pct(r.peak) +
        '. Median handheld use was ' +
        pct(r.busy) +
        ' over four minutes.</p>' +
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
        ' position requests were held by local traffic limits. ' +
        r.sent +
        ' started within four minutes.' +
        (r.startedInDrain ? ' Another ' + r.startedInDrain + ' started during the extra minute.' : '') +
        (r.beacons
          ? ' Camp heard ' + r.heard + ' of ' + r.origins + ' distinct senders with queued public fixes.'
          : ' No camp receivers were present.') +
        '</p>' +
        '<h3>Recent runs</h3><table class="checks recent"><thead><tr><th>Layout & demand</th><th>Reach</th><th>P95 wait</th><th>Busy</th></tr></thead><tbody>' +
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
              h.description +
              ' · ' +
              h.channel +
              ' · ' +
              h.preset +
              ' · ' +
              relayLabel(h.hops) +
              ' · ' +
              h.power +
              ' dBm' +
              ' · ' +
              h.traffic +
              '× · ' +
              h.bytes +
              ' B</small></td><td>' +
              pct(h.reach) +
              '</td><td>' +
              wait(h.p95) +
              '</td><td>' +
              pct(h.busy) +
              '</td></tr>',
          )
          .join('') +
        '</tbody></table><p class="sub">Change one setting between runs. More radios can create routes and add traffic. These are simulated four-minute outcomes, sensitive to timing and radio placement.</p>' +
        '<details id="timingCheck"><summary>How much does radio timing matter?</summary>' +
        '<p class="sub">A received packet can restart a radio’s wait to transmit. Keep the same crowd, radios and text requests. Compare the current timer with a fresh random wait after a clean reception while queued. We cannot tell which damaged packets or overlapping notifications would reset a real radio.</p>' +
        '<div id="timingResult" role="status"></div></details>' +
        '<details><summary>What these scenarios assume</summary><p class="sub">Walking moves the stage audiences along paths. Smart positions depend on time, distance, GPS precision and local channel use. The draft EF27 event profile enforces a 300 s minimum. Start times assume an already running fleet. Chat starts with private groups of five and spreads requests from 25% of handhelds over one minute at 2:00. Rush requests them at once. Use the audience menu to compare with public broadcasts under the same demand. All send is an extreme test. These fractions are adjustable assumptions.</p></details>',
    );
    $('seekPeak').onclick = () => showPeak(r.index, r.end);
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
      r.customHeight = customHeight();
      history.unshift(r);
      history.length = Math.min(12, history.length);
      $('runHistory').disabled = false;
      $('runHistory').textContent = 'Results · ' + pct(r.reach) + ' ›';
    },
    destroy() {
      toggle(false);
      el.hidden = true;
    },
  };
}
