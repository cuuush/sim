import { ackFrame, positionFrame } from './frames.mjs';
import { presets, modem } from './rf.mjs';
import { timeline } from './timeline.mjs';
import { measureLoad, relayLabel } from './load-controls.mjs';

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
    hint: (n) =>
      n === 0
        ? 'Direct only'
        : n > 3
          ? 'Above EF27 · test only'
          : n === 3
            ? 'EF27 default'
            : 'Maximum forwards',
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
    key: 'traffic',
    label: 'Text rate',
    min: 0,
    max: 30,
    step: 0.5,
    unit: '×',
    hint: (n) => (0.66 * n).toFixed(2) + ' texts/h per user',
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
  { key: 'packetSize', label: 'Text frame', min: 24, max: 240, unit: ' B', hint: () => 'Including headers' },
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
    hint: (n, c) => (c.eventMode && n < 300 ? 'EF27 event minimum · 300 s' : 'Minimum for motion'),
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
];

function radioInfo(c) {
  const m = modem(c);
  const packets = [
    ['Text', c.packetSize],
    ['DM', c.packetSize + 12],
    ['Position', positionFrame(c.positionProfile)],
    ['Proof ACK', ackFrame()],
  ];
  return `<div class="stress-line"><strong>Airtime per packet</strong>
    <span>SF${m.sf} · ${m.khz} kHz · CR 4/${m.cr + 4} · ${c.power} dBm · ${relayLabel(c.hops)}</span></div>
    <div class="stress-air">${packets
      .map(([name, bytes]) => readout(name + ' · ' + bytes + ' B', (m.air(bytes) * 1000).toFixed(3) + ' ms'))
      .join('')}</div>
      <p class="stress-help">Airtime starts after channel access. Each attempt budgets a ${(4500 * m.symbol).toFixed(3)} ms scan with a warm oscillator. Additional device and app delays are unmeasured. An idle sender also waits 0–7 random ${Math.round(1000 * m.slot)} ms slots. Busy radios can wait longer.</p>`;
}

export function stress({ c, open, track, apply, result }) {
  const options = Object.keys(presets)
    .map((name) => `<option ${name === c.preset ? 'selected' : ''}>${name}</option>`)
    .join('');
  const ranges = sliders
    .map(
      ({ key, label, min, max, step = 1 }) =>
        `<div class="stress-range">
      <label for="stress-${key}">${label}<output for="stress-${key}"></output></label>
      <input type="range" id="stress-${key}" name="${key}" min="${min}" max="${max}" step="${step}" value="${c[key]}">
      <small></small>
    </div>`,
    )
    .join('');
  open(
    'Traffic settings',
    `<div id="stressContainer">
    <div class="stress-line">
      <span>4 min · ${count(c.users)} handhelds · ${count(c.beacons)} beacon${c.beacons === 1 ? '' : 's'}</span>
      <span id="stress-state" role="status"></span>
    </div>
    <div id="stress-summary" class="stress-result"></div>
    <div class="stress-split">
      <div class="stress-chart">
        <div id="stress-local" class="stress-result"></div>
        <p class="stress-help">Each point samples a handheld at a fixed location. A minute at 25% busy contains 15 seconds of detectable radio traffic. Two simultaneous signals count once.</p>
        <div id="stress-burst-report" class="stress-result"></div>
      </div>
      <div class="stress-options">
        <select name="preset" id="stress-preset" aria-label="Modem preset">${options}</select>
        <select name="positionProfile" id="stress-positionProfile" aria-label="GPS position frame">
        <option value="full" ${c.positionProfile === 'full' ? 'selected' : ''}>GPS 59 B · Full</option>
        <option value="flagsOff" ${c.positionProfile === 'flagsOff' ? 'selected' : ''}>GPS 42 B · No flags</option>
        <option value="compact" ${c.positionProfile === 'compact' ? 'selected' : ''}>GPS 48 B · Compact</option></select>
        <label for="stress-move">Stage change<input type="checkbox" id="stress-move" name="move" ${c.move ? 'checked' : ''}></label>
        <label for="stress-retry">Phone app retries<input type="checkbox" id="stress-retry" name="broadcastAck" aria-describedby="retryHelp" ${c.broadcastAck ? 'checked' : ''}></label>
        <small id="retryHelp">Android and Apple clients can request up to three attempts per channel text. Hearing a relay stops retries, even if group members missed it. Leave off for the single-attempt study.</small>
        ${ranges}
      </div>
    </div>
    <button class="accent" id="watchTraffic">Watch traffic</button>
    <p class="stress-help">A relay forwards a received packet. The draft EF27 firmware allows up to three forwards per packet on every preset. Higher values model a coordinated firmware change. Switching modems restarts the clock at 0:00.</p>
    <p class="stress-help">The 1× text rate assumes 0.66 messages per hour per handheld, including DMs. The top reach and wait figures cover the surge alone when enabled, otherwise all channel texts. Set the surge spread to zero for simultaneous requests at 2:00. Radios still wait for channel access. Automatic updates continue at 0×.</p>
    <p class="stress-help">Stage change moves stage crowds along paths. Smart updates require enough distance and time. EF27 event mode enforces a 300 s minimum. Each radio checks its own channel before sending. The chart excludes artificial test messages.</p>
    <details id="fleetTrend"><summary>Fleet traffic over four minutes</summary><div id="timeline"></div></details>
    <div id="stress-radio"></div>
    <div id="stress-detail" class="stress-result"></div>

  </div>`,
    true,
  );
  const root = document.getElementById('stressContainer');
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
  optionsPanel.onchange = ({ target: el }) => {
    const value = el.type === 'checkbox' ? el.checked : el.type === 'range' ? el.valueAsNumber : el.value;
    if (el.name === 'preset' || el.name === 'positionProfile') preview();
    if (c[el.name] !== value) apply({ [el.name]: value });
  };
  updateStress(c, result);
}

// Only replace results. The active slider, dialog scroll and other controls
// stay in place while the worker runs a new scenario.
export function updateStress(c, r) {
  const root = document.getElementById('stressContainer');
  if (!root?.closest('dialog')?.open) return;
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
      c.chatSize ? 'Member delivery' : scored?.burst ? 'Surge reach' : 'Text reach',
      pct(scored?.reach),
      'good',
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
    .map(({ name, busy }) => {
      const peak = Math.max(...busy);
      const t = busy.indexOf(peak) + 1;
      return `<div><span>${name}</span><b class="${level(peak)}">${pct(peak)}</b><span>${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}</span><span>${busy.filter((v) => v >= 25).length} s</span></div>`;
    })
    .join('');
  root.querySelector('#stress-local').innerHTML =
    '<div><strong>Location</strong><span>Peak</span><span>When</span><span>≥25%</span></div>' + monitors;
  const surge = load.messages.filter((p) => p.burst);
  const started = surge.filter((m) => m.start != null);
  const early = started.filter((m) => m.start - m.born < 5);
  root.querySelector('#stress-burst-report').innerHTML = surge.length
    ? `<h3>2:00 texting surge · ${c.chatSize ? 'groups of ' + c.chatSize : 'public'}</h3><p>${early.length} of ${surge.length} sent within 5 s of requesting. ${started.length} sent by 5:00, including a minute to drain the queues. <b>${pct(scored.reach)}</b> of the intended ${c.chatSize ? 'group' : 'public'} deliveries succeeded. ${scored.allReceived} texts reached every addressee.</p>`
    : '';
  const plot = () => {
    if (fleet.open) timeline(chart, load.series);
  };
  fleet.ontoggle = plot;
  plot();
  const row = (label, value) => `<div class="data">${label}<b>${value}</b></div>`;
  const data = [
    ['Position starts by 4:00 / due', count(r.positionStartsInWindow) + ' / ' + count(r.offeredPos)],
    ['Position starts by 5:00', count(r.onAirPos)],
    ['Positions held', count(r.gated)],
    ['Queue drops · all', count(r.queueDrops)],
    ['Originals dropped', count(r.sourceDrops)],
    ['Still queued at 5:00', count(r.unsent)],
    ['Median wait to send', wait(load.wait50)],
    ['All broadcast reach', pct(r.text)],
    ['All requests P95 wait', wait(load.wait95)],
    ['Broadcast requests', count(r.counts.text ?? 0)],
    ['DM ACKs / requests', count(r.ack) + ' / ' + count(r.dm)],
    ['Median busy time', ((r.busy * load.series.length) / 100).toFixed(1) + ' s'],
    ['Total TX airtime', load.radioSeconds.toFixed(1) + ' s'],
  ];
  root.querySelector('#stress-detail').innerHTML = `
    <div class="stress-line"><strong>Time above each threshold</strong>
      <span><b class="warn">≥25% · ${load.over25} s</b> &nbsp; <b class="high">≥40% · ${load.over40} s</b></span>
    </div>
    <p class="stress-help">Each radio checks its own load. At 25% busy it holds positions and skips telemetry. At 40% it also skips node info. Times above use the rolling one-minute median across handhelds.</p>
    <div class="stress-grid">${data.map((pair) => row(...pair)).join('')}</div>
    <p class="stress-help">Busy time counts overlapping signals once per handheld. Total TX airtime sums all radios, including simultaneous sends and relays. Wait covers original requests that started sending by 5:00, including a minute to drain the queues. Originals still queued or dropped have no wait sample. Total drops include relays.</p>`;
}
