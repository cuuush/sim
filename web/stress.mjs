import { ackFrame, positionFrame, textFrame } from './frames.mjs';
import { presets, modem } from './rf.mjs';
import { timeline } from './timeline.mjs';
import { messageControls } from './message-controls.mjs';
import { buildOf, firmwareOptions, firmwarePatch, sharingSummary } from './firmware.mjs';
import { loadMinutes, measureLoad, relayLabel, mixedAssumptions } from './load-controls.mjs';

const count = (n) => n.toLocaleString('en-US');
const pct = (n) => (n == null ? '—' : n.toFixed(1) + '%');
const wait = (s) => (s == null ? '—' : s < 1 ? Math.round(s * 1000) + ' ms' : s.toFixed(2) + ' s');
const level = (value) => (value >= 40 ? 'high' : value >= 25 ? 'warn' : '');
const readout = (name, value, tone = '') => `<div><span>${name}</span><b class="${tone}">${value}</b></div>`;

const sliders = [
  {
    key: 'hops',
    label: 'Relay hops',
    min: 0,
    max: 7,
    unit: '',
    hint: (n, c) =>
      n === 0
        ? 'Direct only'
        : n > buildOf(c).maxHops
          ? 'Above EF27 · test only'
          : n === 3
            ? 'Default'
            : 'Relays per path',
  },
  {
    key: 'power',
    label: 'Card TX',
    min: 1,
    max: 22,
    unit: ' dBm',
    hint: (n) => Math.round(10 ** (n / 10)) + ' mW RF output',
  },
  {
    key: 'burst',
    label: '2:00 surge',
    min: 0,
    max: 100,
    unit: '%',
    hint: (n, c) =>
      count(Math.round((c.users * n) / 100)) +
      (c.burstWindow ? ' in ' + c.burstWindow + ' seconds' : ' at once'),
  },
  {
    key: 'packetSize',
    label: 'Text frame',
    min: 24,
    max: 240,
    unit: ' B',
    hint: (n, c) => (c.mixedTraffic ? 'Surge only · includes headers' : 'Including headers'),
  },
  {
    key: 'burstWindow',
    label: 'Surge spread',
    min: 0,
    max: 60,
    unit: ' s',
    hint: (n) => (n ? 'Random offsets' : 'All at once'),
  },
  {
    key: 'smartTime',
    label: 'Fix interval',
    min: 15,
    max: 1800,
    unit: ' s',
    hint: (n, c) => ((c.firmware === 'stock' ? c.forestPositions : c.eventMode) && n < 300
      ? 'Effective minimum · 300 s' : 'Minimum for motion'),
  },
  {
    key: 'smartDistance',
    label: 'Move threshold',
    min: 10,
    max: 1000,
    unit: ' m',
    hint: () => 'From last fix',
  },
  { key: 'relay', label: 'Relays', min: 0, max: 100, unit: '%', hint: () => 'Handheld share' },
  { key: 'privatePositionShare', label: 'Private GPS', min: 0, max: 100, unit: '%',
    hint: (n, c) => c.firmware === 'stock' && c.forestPositions ? 'Public takes priority' :
      c.gpsSeconds === 0 ? 'GPS receiver off' : 'Of group users · ≈' + Math.round(c.users * (c.squadShare ?? 65) * n / 10000) + ' radios' },
];

function radioInfo(c) {
  const m = modem(c);
  const quick = c.mixedTraffic && c.shortTexts;
  const packets = [
    quick ? ['Group example', textFrame('where u at')] : [c.mixedTraffic ? 'Surge' : 'Text', c.packetSize],
    quick ? ['DM example', textFrame('where u at', true)] : [c.mixedTraffic ? 'DM example' : 'DM', c.packetSize + 12],
    ['Position', positionFrame(c.positionProfile)],
    ['Proof ACK', ackFrame()],
  ];
  return `<div class="stress-line"><strong>Airtime per packet</strong>
    <span>SF${m.sf} · ${m.khz} kHz · CR 4/${m.cr + 4} · ${c.power} dBm · ${relayLabel(c.hops, c)}</span></div>
    <div class="stress-air">${packets
      .map(([name, bytes]) => readout(name + ' · ' + bytes + ' B', (m.air(bytes) * 1000).toFixed(3) + ' ms'))
      .join('')}</div>
      <p class="stress-help">${quick ? 'Examples use “where u at”. ' : ''}Airtime starts after channel access. Each attempt budgets a ${(4500 * m.symbol).toFixed(3)} ms scan with a warm oscillator. Additional device and app delays are unmeasured. An idle sender also waits 0–7 random ${Math.round(1000 * m.slot)} ms slots. Busy radios can wait longer.</p>`;
}

export function stress({ c, open, track, apply, applyTimed, result, continuous = false }) {
  const options = Object.keys(presets)
    .map((name) => `<option ${name === c.preset ? 'selected' : ''}>${name}</option>`)
    .join('');
  const ranges = sliders
    .map(
      ({ key, label, min, max, step = 1 }) =>
        `<div class="stress-range">
      <label for="stress-${key}"><span>${key === 'packetSize' && c.mixedTraffic ? 'Surge frame' : label}</span><output for="stress-${key}"></output></label>
      <input type="range" id="stress-${key}" name="${key}" min="${min}" max="${max}" step="${step}" value="${c[key]}">
      <small></small>
    </div>`,
    )
    .join('');
  open(
    'Traffic settings',
    `<div id="stressContainer">
    <div class="stress-line">
      <span><b id="stressMinutes">${loadMinutes(c)}</b> min · ${count(c.users)} handhelds · ${count(c.beacons)} beacon${c.beacons === 1 ? '' : 's'}</span>
      <span id="stress-state" role="status"></span>
    </div>
    <div id="stress-summary" class="stress-result"></div>
    <section class="message-controls" aria-label="Routine messages"></section>
    <div class="stress-split">
      <div class="stress-chart">
        <div id="stress-local" class="stress-result"></div>
        <p class="stress-help">Each location shows one passive radio’s estimated utilization in six rotating ten-second buckets. Handheld busy time measures all detectable signals. Overlaps count once.</p>
        <div id="stress-burst-report" class="stress-result"></div>
      </div>
      <div class="stress-options">
        <div class="stress-range firmware-choice">
          <label for="stress-firmware">Firmware<select id="stress-firmware" name="firmware">${firmwareOptions(c)}</select></label>
          <small id="stress-sharing"></small>
        </div>
        <select name="preset" id="stress-preset" aria-label="Modem preset">${options}</select>
        <select name="positionProfile" id="stress-positionProfile" aria-label="GPS position frame">
        <option value="full" ${c.positionProfile === 'full' ? 'selected' : ''}>GPS 59 B · Full</option>
        <option value="flagsOff" ${c.positionProfile === 'flagsOff' ? 'selected' : ''}>GPS 42 B · No flags</option>
        <option value="compact" ${c.positionProfile === 'compact' ? 'selected' : ''}>GPS 48 B · Compact</option></select>
        <div class="stress-range">
          <label for="stress-move">Walk between stages<input type="checkbox" id="stress-move" name="move" aria-describedby="stressWalkHelp" ${c.move ? 'checked' : ''}></label>
          <small id="stressWalkHelp"></small>
        </div>
        <div class="stress-range">
          <label for="stress-smart">Smart position checks<input type="checkbox" id="stress-smart" name="smartEnabled" aria-describedby="smartHelp" ${c.smartEnabled !== false ? 'checked' : ''}></label>
          <small id="smartHelp">Check movement every 5 s. When sharing is on, a fresh fix can trigger an update even with polling off.</small>
        </div>
        <div class="stress-range">
          <label for="stress-gate">Hold GPS on busy channels<input type="checkbox" id="stress-gate" name="positionGate" aria-describedby="gateHelp" ${c.positionGate !== false ? 'checked' : ''}></label>
          <small id="gateHelp">Hold scheduled updates at 25% local airtime. Turning this off tests a firmware change. Fresh fixes and texts follow separate rules.</small>
        </div>
        <div class="stress-range">
          <label for="stress-retry">Phone app retries<input type="checkbox" id="stress-retry" name="broadcastAck" aria-describedby="retryHelp" ${c.broadcastAck ? 'checked' : ''}></label>
          <small id="retryHelp">Android and Apple clients can request up to three attempts per channel text. Hearing a relay stops retries, even if group members missed it. Leave off for the single-attempt study.</small>
        </div>
        ${ranges}
        <div class="stress-range">
          <label for="stress-coarse"><span id="stress-coarse-label"></span><input type="checkbox" id="stress-coarse" name="forestPositions"></label>
          <small id="stress-coarse-note"></small>
        </div>
      </div>
    </div>
    <button class="accent" id="watchTraffic">Watch traffic</button>
    ${!continuous && applyTimed ? '<button class="outline" id="applyTimed">Use for map and Live</button>' : ''}
    <p class="stress-help">EF27 allows three relays per path. Higher limits in EF27 are hypothetical. Meshtastic 2.8.4 Alpha allows seven. Switching firmware restarts the clock and keeps the selected modem and map.</p>
    <p class="stress-help">Messages per hour sets the expected total across all handhelds. Enter up to 24,000 in the number field. Baseline scales with headcount. Check-ins tests 150 short texts per hour with 10% public, 60% group and 30% DM. Both are estimates. A short run can differ from the selected mix.</p>
    <p class="stress-help" id="stress-mix"></p>
    <p class="stress-help">Walking can trigger GPS updates after enough distance and time. EF27 event mode enforces a 300 s minimum. Radios queue their own routine GPS packets behind texts. A packet already on air must finish.</p>
    <details id="fleetTrend"><summary>Fleet traffic over time</summary><div id="timeline"></div></details>
    <div id="stress-radio"></div>
    <div id="stress-detail" class="stress-result"></div>

  </div>`,
    true,
  );
  const root = document.getElementById('stressContainer');
  if (continuous) {
    root.dataset.continuous = 'true';
    root.querySelector('#stressMinutes').parentElement.textContent = 'Live · Changes restart the simulation';
    for (const el of root.querySelectorAll('#stress-summary,.stress-chart,#stress-detail,#fleetTrend')) el.hidden = true;
    root.querySelector('.stress-split').style.gridTemplateColumns = '1fr';
  }
  const use = root.querySelector('#applyTimed');
  if (use) use.onclick = () => {
    root.closest('dialog').close();
    applyTimed();
  };
  root.querySelector('#watchTraffic').onclick = () => root.closest('dialog').close('watch');
  const optionsPanel = root.querySelector('.stress-options');
  const preview = () => {
    const { value: preset } = root.querySelector('#stress-preset');
    const packetSize = root.querySelector('#stress-packetSize').valueAsNumber;
    const positionProfile = root.querySelector('#stress-positionProfile').value;
    const hops = root.querySelector('#stress-hops').valueAsNumber;
    const power = root.querySelector('#stress-power').valueAsNumber;
    root.querySelector('#stress-radio').innerHTML = radioInfo({
      ...c,
      preset,
      packetSize,
      positionProfile,
      hops,
      power,
    });
  };
  for (const { key, unit, hint } of sliders) {
    const el = root.querySelector('#stress-' + key);
    el.oninput = () => {
      const n = el.valueAsNumber,
        description = hint(n, { ...c, burstWindow: root.querySelector('#stress-burstWindow').valueAsNumber });
      track(el);
      el.parentElement.querySelector('output').value = n + unit;
      el.parentElement.querySelector('small').textContent = description;
      el.setAttribute('aria-valuetext', n + unit + ' · ' + description);
      if (key === 'packetSize' || key === 'hops' || key === 'power') preview();
      if (key === 'burstWindow') root.querySelector('#stress-burst').oninput();
    };
    el.oninput();
  }
  function firmwareControls() {
    const stock = c.firmware === 'stock';
    const coarse = root.querySelector('#stress-coarse');
    coarse.checked = c.forestPositions;
    root.querySelector('#stress-coarse-label').textContent = stock ? 'Public GPS' : 'Forest-chat GPS';
    root.querySelector('#stress-coarse-note').textContent = stock
      ? '15 bits · overrides private GPS' : '19 bits · can accompany private GPS';
    root.querySelector('#stress-sharing').textContent = sharingSummary(c);
    root.querySelector('#stress-privatePositionShare').disabled = stock && c.forestPositions;
    const mix = root.querySelector('#stress-mix');
    mix.textContent = c.mixedTraffic ? mixedAssumptions(c) : 'Single-channel tests use the selected frame size. Edit any percentage to return to mixed traffic.';
    for (const key of ['smartDistance', 'smartTime', 'privatePositionShare', 'hops']) {
      const field = root.querySelector('#stress-' + key);
      field.value = c[key];
      field.oninput();
    }
  }
  firmwareControls();
  messageControls(root.querySelector('.message-controls'), c, track, patch => {
    apply(patch);
    root.querySelector('label[for="stress-packetSize"] span').textContent = c.mixedTraffic ? 'Surge frame' : 'Text frame';
    root.querySelector('#stress-packetSize').oninput();
    firmwareControls();
  });
  optionsPanel.onchange = ({ target: el }) => {
    const value = el.type === 'checkbox' ? el.checked : el.type === 'range' ? el.valueAsNumber : el.value;
    if (el.name === 'preset' || el.name === 'positionProfile') preview();
    if (c[el.name] === value) return;
    apply(el.name === 'firmware' ? firmwarePatch(c, value) : { [el.name]: value });
    if (['firmware', 'forestPositions', 'privatePositionShare'].includes(el.name)) firmwareControls();
  };
  updateStress(c, result);
}

// Live Results and the map count queue events inside the observation window.
// Without a queue trace we only have drops of requests born in that window,
// including drops during the extra minute. Preserve that distinction.
export function queueRows(r) {
  const health = r.load.health;
  const final = health?.network[health.duration];
  const minutes = (health?.duration ?? r.load.series?.length ?? 240) / 60;
  const until = (final ? minutes : minutes + 1) + ':00';
  return [
    ['Queue drops by ' + until, final?.drops ?? r.queueDrops],
    ['Origin drops by ' + until, final?.originDrops ?? r.sourceDrops],
    [`Origin packets waiting at ${minutes + 1}:00`, r.unsent],
  ];
}

// Only replace results. The active slider, dialog scroll and other controls
// stay in place while the worker runs a new scenario.
export function updateStress(c, r) {
  const root = document.getElementById('stressContainer');
  if (!root?.closest('dialog')?.open) return;
  const minutes = loadMinutes(c);
  if (!root.dataset.continuous) root.querySelector('#stressMinutes').textContent = minutes;
  root.querySelector('#stressWalkHelp').textContent =
    !c.move ? 'People and radios stay in place.'
      : c.departureShare ? 'Only Ranch heads to Sherwood. Other crowds stay put.'
      : c.turnover ? `About ${minutes === 10 ? 13 : 5}% of stagegoers start walking over ${minutes} min. Campers stay put.`
      : `Stage crowds walk toward other sets for ${minutes} min. Campers stay put.`;
  if (root.dataset.continuous) return;
  const load = r?.load;
  const chart = root.querySelector('#timeline');
  root.classList.toggle('pending', !load);
  chart.inert = !load;
  const state = root.querySelector('#stress-state');
  state.textContent = load ? count(r.attempts) + ' TX' : 'Simulating…';
  const summary = root.querySelector('#stress-summary');
  const scored = load ? measureLoad(c, r) : null;
  summary.innerHTML =
    readout('Busy median', pct(r?.busy), level(r?.busy)) +
    readout('Busy P95', pct(r?.busy95), level(r?.busy95)) +
    readout(
      scored?.dmOnly ? 'DM delivery' : !c.mixedTraffic && c.chatSize
        ? 'Member delivery'
        : scored?.burst
          ? 'Surge reach'
          : c.mixedTraffic
            ? 'Copy delivery'
            : 'Text reach',
      pct(scored?.reach),
      scored?.reach === 100 ? 'good' : '',
    ) +
    readout('Wait P95', wait(scored?.p95));
  // Keep the dialog's scroll position, but don't leave old values or a
  // running playback visible under a newly selected modem.
  const fleet = root.querySelector('#fleetTrend');
  for (const part of root.querySelectorAll('#stress-local,#stress-detail,#stress-burst-report'))
    part.style.visibility = load ? '' : 'hidden';
  if (!load) {
    fleet.ontoggle = null;
    timeline(chart, null);
    return;
  }
  const monitors = load.monitors
    .map(({ name, meter, busy }) => {
      const trace = meter ?? busy;
      const peak = Math.max(...trace);
      const t = trace.indexOf(peak) + 1;
      return `<div><span>${name}</span><b class="${level(peak)}">${pct(peak)}</b><span>${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}</span><span>${trace.filter((v) => v >= 25).length} s</span></div>`;
    })
    .join('');
  root.querySelector('#stress-local').innerHTML =
    '<div><strong>Location</strong><span>Peak</span><span>When</span><span>≥25%</span></div>' + monitors;
  const surge = load.messages.filter((p) => p.burst);
  const surgeGroup = scored.chatSize;
  const started = surge.filter((m) => m.start != null);
  const early = started.filter((m) => m.start - m.born < 5);
  root.querySelector('#stress-burst-report').innerHTML = surge.length
    ? `<h3>2:00 texting surge · ${surgeGroup ? 'groups of ' + surgeGroup : 'public'}</h3><p>${early.length} of ${surge.length} sent within 5 s of requesting. ${started.length} sent by ${minutes + 1}:00, including a minute to drain the queues. <b>${pct(scored.reach)}</b> of the intended ${surgeGroup ? 'group' : 'public'} deliveries succeeded. ${scored.allReceived} texts reached every addressee.</p>`
    : '';
  const plot = () => {
    if (fleet.open) timeline(chart, load.series);
  };
  fleet.ontoggle = plot;
  plot();
  const row = (label, value) => `<div class="data">${label}<b>${value}</b></div>`;
  const data = [
    [`Position starts by ${minutes}:00 / due`, count(r.positionStartsInWindow) + ' / ' + count(r.offeredPos)],
    [`Position starts by ${minutes + 1}:00`, count(r.onAirPos)],
    [`Positions held at ${minutes}:00`, count(r.gated)],
    ...queueRows(r).map(([label, value]) => [label, count(value)]),
    ['Median wait to send', wait(load.wait50)],
    ['All broadcast reach', pct(r.text)],
    ['All requests P95 wait', wait(load.wait95)],
    ['Broadcast requests', count(r.counts.text ?? 0)],
    ['DM ACKs / requests', count(r.ack) + ' / ' + count(r.dm)],
    ['Median busy time', ((r.busy * load.series.length) / 100).toFixed(1) + ' s'],
    ['Total TX airtime', load.radioSeconds.toFixed(1) + ' s'],
  ];
  root.querySelector('#stress-detail').innerHTML = `
    <div class="stress-line"><strong>Median detectable airtime</strong>
      <span><b class="warn">≥25% · ${load.over25} s</b> &nbsp; <b class="high">≥40% · ${load.over40} s</b></span>
    </div>
    <p class="stress-help">Each radio tracks local airtime in six 10-second buckets. At 25% busy it ${c.positionGate === false ? 'still permits scheduled positions but skips telemetry' : 'holds scheduled positions and skips telemetry'}. At 40% it also skips node info. The durations here use the median detectable airtime over each trailing minute. A receiver can log less when signals interfere.</p>
    <div class="stress-grid">${data.map((pair) => row(...pair)).join('')}</div>
    <p class="stress-help">Busy time counts overlapping signals once per handheld. Total TX airtime sums all radios, including simultaneous sends and relays. Wait covers original requests that started sending by ${minutes + 1}:00, including a minute to drain the queues. Originals still queued or dropped have no wait sample.</p>
    <p class="stress-help">Queue drops include relays. Origin counts include retries. ${load.health ? 'Drops count events during the visible run.' : 'Drops include the extra minute for requests made during the visible run.'} The ${minutes + 1}:00 backlog counts locally generated packets during the run.</p>`;
}
