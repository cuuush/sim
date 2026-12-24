import { presets, modem } from './rf.mjs';
import { timeline } from './timeline.mjs';

const count = (n) => n.toLocaleString('en-US');
const pct = (n) => (n == null ? '—' : n.toFixed(1) + '%');
const wait = (s) => (s == null ? '—' : s < 1 ? Math.round(s * 1000) + ' ms' : s.toFixed(2) + ' s');
const level = (value) => (value >= 40 ? 'high' : value >= 25 ? 'warn' : '');
const readout = (name, value, tone = '') => `<div><span>${name}</span><b class="${tone}">${value}</b></div>`;

const sliders = [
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
    hint: (n, c) => count(Math.round((c.users * n) / 100)) + ' in 5 seconds',
  },
  { key: 'packetSize', label: 'Text frame', min: 24, max: 240, unit: ' B', hint: () => 'Including headers' },
  { key: 'relay', label: 'Relays', min: 0, max: 100, unit: '%', hint: () => 'Handheld share' },
];

function radioInfo(c) {
  const m = modem(c);
  const packets = [
    ['Text', c.packetSize],
    ['DM', c.packetSize + 12],
    ['Position', 48],
    ['ACK', 41],
  ];
  return `<div class="stress-line"><strong>Airtime per packet</strong>
    <span>SF${m.sf} · ${m.khz} kHz · CR 4/${m.cr + 4} · ${c.power} dBm · ${c.hops} hop${c.hops === 1 ? '' : 's'}</span></div>
    <div class="stress-air">${packets
      .map(([name, bytes]) => readout(name + ' · ' + bytes + ' B', (m.air(bytes) * 1000).toFixed(3) + ' ms'))
      .join('')}</div>
      <p class="stress-help">Airtime starts after channel access. Each attempt budgets a ${(4500 * m.symbol).toFixed(3)} ms scan plus an assumed 1 ms startup on T1000-E and camp radios, 0 ms on X1. An idle sender also waits 0–7 random ${Math.round(1000 * m.slot)} ms slots. Busy radios can wait longer.</p>`;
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
    'Channel load test',
    `<div id="stressContainer">
    <div class="stress-line">
      <span>4 min · ${count(c.users)} handhelds · ${count(c.beacons)} beacon${c.beacons === 1 ? '' : 's'}</span>
      <span id="stress-state" role="status"></span>
    </div>
    <div id="stress-summary" class="stress-result"></div>
    <div class="stress-split">
      <div class="stress-chart"><div id="timeline"></div></div>
      <div class="stress-options">
        <select name="preset" id="stress-preset" aria-label="Modem preset">${options}</select>
        <label for="stress-move">Stage change<input type="checkbox" id="stress-move" name="move" ${c.move ? 'checked' : ''}></label>
        ${ranges}
      </div>
    </div>
    <div id="stress-radio"></div>
    <div id="stress-detail" class="stress-result"></div>
    <p class="stress-help">At 1×, each handheld averages 0.66 texts per hour including DMs. The surge adds one broadcast per selected handheld over five seconds. Even at 0×, the eight tests and automatic packets still run.</p>
  </div>`,
    true,
  );
  const root = document.getElementById('stressContainer');
  const optionsPanel = root.querySelector('.stress-options');
  const preview = () => {
    const { value: preset } = root.querySelector('#stress-preset');
    const packetSize = root.querySelector('#stress-packetSize').valueAsNumber;
    root.querySelector('#stress-radio').innerHTML = radioInfo({ ...c, preset, packetSize });
  };
  for (const { key, unit, hint } of sliders) {
    const el = root.querySelector('#stress-' + key);
    el.oninput = () => {
      const n = el.valueAsNumber,
        description = hint(n, c);
      track(el);
      el.parentElement.querySelector('output').value = n + unit;
      el.parentElement.querySelector('small').textContent = description;
      el.setAttribute('aria-valuetext', n + unit + ' · ' + description);
      if (key === 'packetSize') preview();
    };
    el.oninput();
  }
  optionsPanel.onchange = ({ target: el }) => {
    const value = el.type === 'checkbox' ? el.checked : el.type === 'range' ? el.valueAsNumber : el.value;
    if (el.name === 'preset') preview();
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
  if (load || !summary.childElementCount)
    summary.innerHTML =
      readout('Busy median', pct(r?.busy), level(r?.busy)) +
      readout('Busy P95', pct(r?.busy95), level(r?.busy95)) +
      readout('Text reach', pct(r?.text), 'good') +
      readout('Wait P95', wait(load?.wait95));
  if (!load) return;
  timeline(chart, load.series);
  const row = (label, value) => `<div class="data">${label}<b>${value}</b></div>`;
  const data = [
    ['Positions sent / due', count(r.onAirPos) + ' / ' + count(r.offeredPos)],
    ['Positions held', count(r.gated)],
    ['Queue drops · all', count(r.queueDrops)],
    ['Originals dropped', count(r.sourceDrops)],
    ['Still queued at 5:00', count(r.unsent)],
    ['Median wait to send', wait(load.wait50)],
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
