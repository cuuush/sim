import { stages } from './audiences.mjs';
import { ackFrame, positionFrame, textFrame } from './frames.mjs';
import { presets, modem } from './rf.mjs';
import { buildOf, experimentGuide, firmwareOptions, firmwarePatch, sharingSummary } from './firmware.mjs';
import { icons } from './icons.mjs';
import { loadMinutes, relayLabel, mixedAssumptions, audienceValue, audiencePatch } from './load-controls.mjs';

const count = (n) => n.toLocaleString('en-US');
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
  { key: 'users', label: 'Handhelds', min: 10, max: 1000, unit: '', hint: () => 'Resizes the fleet' },
  { key: 'beacons', label: 'Camp beacons', min: 0, max: 20, unit: '', hint: () => 'Campground only' },
  { key: 'mast', label: 'Beacon height', min: 1, max: 10, step: 0.1, unit: ' m',
    hint: n => Math.round(n / 0.3048) + ' ft · replaces individual heights' },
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
    label: 'Smart minimum',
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
    hint: () => 'From last sent position',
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

export function stress({ c, open, track, apply, download, squadSizes }) {
  const options = Object.keys(presets)
    .map((name) => `<option ${name === c.preset ? 'selected' : ''}>${name}</option>`)
    .join('');
  const stageOptions = stages.map((s, i) =>
    `<option value="${i}">${c.structures && i === 3 ? 'Center Stage' : s.name}</option>`).join('');
  const share = (key, title) => `<div class="stress-range" id="row-${key}">
    <label for="stress-${key}"><span>${title}</span><output for="stress-${key}"></output></label>
    <input type="range" min="0" max="100" id="stress-${key}" name="${key}" value="${c[key]}">
  </div>`;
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
    <p class="stress-help">These settings restart the simulation. Use the map controls to tune traffic live.</p>
      <div class="stress-options">
        <div class="stress-range firmware-choice">
          <label for="stress-firmware">Firmware<select id="stress-firmware" name="firmware">${firmwareOptions(c)}</select></label>
          <small id="stress-sharing"></small>
          <div id="stress-experiment-row">
            <div class="experiment-row">
              <label for="stress-experiment">Experimental patches</label>
              <button type="button" id="stress-experiment-help" aria-label="About experimental patches" aria-expanded="false" aria-controls="stress-experiment-guide" title="About experimental patches">
                <i data-icon="help"></i>
              </button>
              <input type="checkbox" id="stress-experiment" name="efExperiment" aria-describedby="stress-experiment-note">
            </div>
            <small id="stress-experiment-note">Simulator only · unshipped EF27 relay and GPS changes on handhelds</small>
            <div id="stress-experiment-guide" hidden>${experimentGuide()}</div>
          </div>
        </div>
        <select name="preset" id="stress-preset" aria-label="Modem preset">${options}</select>
        <div class="stress-range firmware-choice">
          <label for="trafficChannel">Text channels<select id="trafficChannel"></select></label>
          <small>Public and group tests keep a share of direct messages. Edit mix on the map sets all three shares.</small>
        </div>
        <select name="positionProfile" id="stress-positionProfile" aria-label="GPS position frame">
        <option value="full" ${c.positionProfile === 'full' ? 'selected' : ''}>GPS 59 B · Full</option>
        <option value="flagsOff" ${c.positionProfile === 'flagsOff' ? 'selected' : ''}>GPS 42 B · No flags</option>
        <option value="compact" ${c.positionProfile === 'compact' ? 'selected' : ''}>GPS 48 B · Compact</option></select>
        <div class="stress-range set-controls">
          <label for="stress-setMotion">Movement<select id="stress-setMotion" name="setMotion">
            <option value="festival"${c.venue2026 ? '' : ' disabled'}>Shared festival plans${c.venue2026 ? '' : ' · 2026 map'}</option>
            <option value="during">During sets</option>
            <option value="change">One set ends</option>
            <option value="all">All sets end</option>
          </select></label>
          <label for="stress-setStage">Ending stage<select id="stress-setStage" name="setStage">${stageOptions}</select></label>
          ${share('departShare', 'Leaving this set in 5 min')}
          ${share('moveShare', 'Leaving each set in 10 min')}
          <label for="stress-turnover">Gradual · 20% in 15 min<input type="checkbox" name="turnover" id="stress-turnover"></label>
          <label for="stress-move">Start walking on play<input type="checkbox" id="stress-move" name="move" aria-describedby="stressWalkHelp"></label>
          <small id="stressWalkHelp"></small>
        </div>
        <div class="stress-range">
          <label for="stress-smart">Smart position checks<input type="checkbox" id="stress-smart" name="smartEnabled" aria-describedby="smartHelp" ${c.smartEnabled !== false ? 'checked' : ''}></label>
          <small id="smartHelp"></small>
        </div>
        <div class="stress-range">
          <label for="stress-gate">Hold GPS on busy channels<input type="checkbox" id="stress-gate" name="positionGate" aria-describedby="gateHelp" ${c.positionGate !== false ? 'checked' : ''}></label>
          <small id="gateHelp"></small>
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
    <button class="accent" id="watchTraffic">Watch traffic</button>
    <p class="stress-help" id="stress-mix"></p>
    <div id="stress-radio"></div>
    <button id="downloadLoad" class="outline">Download scenario and results</button>
  </div>`,
    true,
  );
  const root = document.getElementById('stressContainer');
  icons();
  const help = root.querySelector('#stress-experiment-help');
  const guide = root.querySelector('#stress-experiment-guide');
  help.onclick = () => {
    guide.hidden = !guide.hidden;
    help.setAttribute('aria-expanded', String(!guide.hidden));
  };
  root.querySelector('#downloadLoad').onclick = download;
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
    const experiment = !stock && !!c.efExperiment;
    root.querySelector('#stress-experiment-row').hidden = stock;
    root.querySelector('#stress-experiment').checked = experiment;
    root.querySelector('#smartHelp').textContent = experiment
      ? 'Experimental · turning off smart checks also disables fresh-fix movement triggers.'
      : 'Check movement every 5 s. When sharing is on, a fresh fix can trigger an update even with polling off.';
    root.querySelector('#gateHelp').textContent = experiment
      ? 'Experimental · check local channel use for scheduled and fresh GPS updates.'
      : 'Hold scheduled updates at 25% local airtime. Turning this off tests a firmware change. Fresh fixes and texts follow separate rules.';
    const coarse = root.querySelector('#stress-coarse');
    coarse.checked = c.forestPositions;
    root.querySelector('#stress-coarse-label').textContent = stock ? 'Public GPS' : 'Forest-chat GPS';
    root.querySelector('#stress-coarse-note').textContent = stock
      ? '15 bits · overrides private GPS' : '19 bits · can accompany private GPS';
    root.querySelector('#stress-sharing').textContent = (experiment ? 'Experimental · ' : '') + sharingSummary(c);
    root.querySelector('#stress-privatePositionShare').disabled = stock && c.forestPositions;
    const mix = root.querySelector('#stress-mix');
    mix.textContent = c.mixedTraffic ? mixedAssumptions(c, squadSizes?.()) : 'Single-channel tests use the selected frame size. Use Edit mix on the map to return to mixed traffic.';
    for (const key of ['smartDistance', 'smartTime', 'privatePositionShare', 'hops']) {
      const field = root.querySelector('#stress-' + key);
      field.value = c[key];
      field.oninput();
    }
  }
  firmwareControls();
  for (const key of ['moveShare', 'departShare']) {
    const el = root.querySelector('#stress-' + key);
    el.oninput = () => {
      track(el);
      el.parentElement.querySelector('output').value = el.value + '%';
      el.setAttribute('aria-valuetext', el.value + '%');
    };
    el.oninput();
  }
  const audience = root.querySelector('#trafficChannel');
  function channelOptions() {
    const sizes = [...new Set([0, 2, 3, 4, 5, 8, 10, 15, 20, 30, 50, 100, 200, 500, c.users, c.chatSize || 0])];
    audience.replaceChildren(new Option(c.textMix ? 'Custom mix' : 'Mixed', 'mixed'),
      ...sizes.filter(x => x <= c.users).sort((a, b) => a - b)
        .map(x => new Option(x ? 'Group · ' + x : 'Public', x)));
    audience.value = audienceValue(c);

  }
  channelOptions();
  function refreshMessages(patch) {
    apply(patch);
    root.querySelector('label[for="stress-packetSize"] span').textContent = c.mixedTraffic ? 'Surge frame' : 'Text frame';
    root.querySelector('#stress-packetSize').oninput();
    firmwareControls();
    channelOptions();
    preview();
  }
  optionsPanel.onchange = ({ target: el }) => {
    if (el === audience) return refreshMessages(audiencePatch(audience.value));
    const value = el.type === 'checkbox' ? el.checked : el.type === 'range' ? el.valueAsNumber :
      el.name === 'setStage' ? Number(el.value) : el.value;
    if (el.name === 'preset' || el.name === 'positionProfile') preview();
    if (c[el.name] === value) return;
    if (el.name === 'setMotion') apply({ setMotion: value, turnover: false, move: true });
    else apply(el.name === 'firmware' ? firmwarePatch(c, value) : { [el.name]: value });
    if (['users', 'move', 'turnover'].includes(el.name)) channelOptions();
    if (['firmware', 'efExperiment', 'forestPositions', 'privatePositionShare', 'users'].includes(el.name)) firmwareControls();
  };
  updateStress(c);
}

// Finite studies count queue events inside the observation window.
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
export function updateStress(c) {
  const root = document.getElementById('stressContainer');
  if (!root?.closest('dialog')?.open) return;
  const minutes = loadMinutes({ ...c, move: true });
  const all = c.setMotion === 'all', change = c.setMotion === 'change';
  root.querySelector('#stress-setMotion').value = c.setMotion;
  root.querySelector('#stress-setStage').value = c.setStage;
  root.querySelector('#stress-turnover').checked = c.turnover;
  root.querySelector('#stress-move').checked = c.move;
  root.querySelector('[for="stress-setStage"]').hidden = !change;
  root.querySelector('[for="stress-turnover"]').hidden = !all;
  root.querySelector('#row-departShare').hidden = !change && !(c.venue2026 && all && !c.turnover);
  root.querySelector('label[for="stress-departShare"] span').textContent =
    all ? 'Leaving each set in 5 min' : 'Leaving this set in 5 min';
  root.querySelector('#row-moveShare').hidden = all;
  root.querySelector('label[for="stress-moveShare"] span').textContent =
    c.setMotion === 'festival' ? 'Chance to leave per 10 min' : change ? 'Leaving other sets in 10 min' : 'Leaving each set in 10 min';
  const timing = c.move ? '' : 'Stationary until you tap Walk. ';
  root.querySelector('#stressWalkHelp').textContent = timing + (
    c.departureShare ? 'Only Ranch heads to Sherwood. Other crowds stay put.'
    : c.setMotion === 'festival' ? `About ${Math.round(100 * (1 - (1 - c.moveShare / 100) ** 24))}% of parties will try a trip in four hours. Routes and space limit departures. Planned meetups and people already in line get priority.`
    : !all ? 'Shares are estimates per audience. Only some walkers trigger GPS updates.'
    : c.turnover ? `About ${minutes === 10 ? 13 : 5}% of stagegoers leave over ${minutes} min. Campers stay put.`
    : c.venue2026 ? 'Departures peak 90 seconds after the sets end. Choose 100% for a mass departure.'
    : `Stage crowds start together and walk for up to ${minutes} min. Campers stay put.`);
}
