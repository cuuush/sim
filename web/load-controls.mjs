// Profile names describe offered demand. Channel access and smart GPS
// scheduling remain active in every case. Timed bursts are app requests.
export const profiles = {
  normal: { label: 'Normal', move: false, burst: 0, burstWindow: 5 },
  walk: { label: 'Walking', move: true, burst: 0, burstWindow: 5 },
  chat: { label: 'Group chat', move: true, burst: 25, burstWindow: 60 },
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
  const all = r.load.messages.filter((p) => p.kind === 'text');
  const burst = all.filter((p) => p.burst);
  const messages = burst.length ? burst : all;
  const waits = messages
    .filter((p) => p.start != null)
    .map((p) => p.start - p.born)
    .sort((a, b) => a - b);
  const reach = messages.length
    ? (100 * messages.reduce((n, p) => n + p.reached, 0)) / (messages.length * (c.users - 1))
    : null;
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
    attempted: messages.length,
    started: waits.length,
    dropped: messages.filter((p) => p.dropped && p.start == null).length,
    within: waits.filter((t) => t <= 60).length,
    reach,
    p95: waits[Math.floor((waits.length - 1) * 0.95)] ?? null,
    burst: burst.length,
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

export function loadControls({ c, base, apply, open, track, showPeak }) {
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
  function controls() {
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
        '</p>' +
        (r.hops > 3
          ? '<p class="sub">The draft EF27 profile caps forwarding at three hops. This test assumes a higher limit across the whole network.</p>'
          : '') +
        '<div class="power-readout">' +
        value(pct(r.reach), 'Mean reach') +
        value(wait(r.p95), 'P95 wait') +
        value(r.within + ' / ' + r.attempted, 'Started in 60 s') +
        '</div>' +
        '<p class="sub">' +
        (r.burst ? 'Scoring just the extra group broadcasts.' : 'Scoring ordinary channel broadcasts.') +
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
        'Reach averages the share of other handhelds decoding each request. Unsent requests score zero. P95 is the wait to start for the 95th percentile of messages that went on air.</p>' +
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
        '<h3>Recent runs</h3><table class="checks"><thead><tr><th>Layout & demand</th><th>Reach</th><th>P95 wait</th><th>Busy</th></tr></thead><tbody>' +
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
        '<details><summary>What these scenarios assume</summary><p class="sub">Walking moves the stage audiences along paths. Smart positions depend on time, distance, GPS precision and local channel use. The draft EF27 event profile enforces a 300 s minimum. Start times assume an already running fleet. Group chat spreads one broadcast each from 25% of handhelds over a minute at 2:00. Rush makes them request at once. All send is an extreme test. These fractions are adjustable assumptions.</p></details>',
    );
    $('seekPeak').onclick = () => showPeak(r.index, r.end);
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
