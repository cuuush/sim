import { wikiLinks } from './wiki.mjs';
import { campAt } from './camping.mjs';
import { defaults, distribution, festivalScenarios, parked, stages } from './scene.mjs';
import { presets } from './rf.mjs';
import { routingModes } from './audience.mjs';
import { builds, firmwareLabel, firmwareKeys } from './firmware.mjs';
import { kinds, maxHourly, rateLabel } from './traffic-mix.mjs';

// Share bounds with the advanced settings form. Treat local storage as
// untrusted input before it can reach a worker or size an allocation.
export const ranges = {
  moveShare: [0, 100],
  departShare: [0, 100],
  setStage: [0, stages.length - 1],
  attendees: [10000, 80000, 1000],
  users: [10, 1000],
  handheld: [0.5, 3, 0.01],
  cardGain: [-15, 6, 0.5],
  wear: [0, 15, 0.5],
  crowdSlope: [0, 4, 0.05],
  crowdCap: [1, 60, 0.5],
  relay: [0, 100],
  extraNoise: [0, 30],
  shadow: [0, 15, 0.5],
  forest: [0, 3, 0.1],
  bodies: [0, 3, 0.1],
  occupancy: [0, 100],
  mast: [1, 10, 0.1],
  beaconPower: [1, 30, 0.5],
  beaconGain: [-10, 8, 0.5],
  campBattery: [200, 100000, 100],
  campIdle: [12, 500, 0.5],
  beaconInterval: [30, 86400],
  packetSize: [24, 240],
  traffic: [0, 30, 0.25],
  squadShare: [0, 100],
  conversationReplyShare: [0, 100],
  privatePositionShare: [0, 100],
  positionSeconds: [60, 86400],
  telemetrySeconds: [1800, 86400],
  smartTime: [15, 1800],
  smartDistance: [10, 1000],
  keepalive: [900, 14400],
  x1Share: [0, 100],
  gpsSeconds: [0, 86400],
  battery: [200, 50000],
  idle: [1, 500, 0.01],
  tx: [10, 1000, 0.01],
  x1Battery: [200, 50000],
  x1Idle: [1, 500, 0.01],
  x1Tx: [10, 1000, 0.01],
  seed: [1, 9999999],
  beaconSeed: [1, 9999999],
  stage: [0, 100],
  camp: [0, 100],
  focus: [0, 2],
  beacons: [0, 20],
  power: [1, 22],
  hops: [0, 7],
  chatSize: [0, 1000],
  burst: [0, 100],
  burstWindow: [0, 60],
};

const choices = {
  scene: Object.keys(festivalScenarios),
  preset: Object.keys(presets),
  routing: Object.keys(routingModes),
  positionProfile: ['full', 'flagsOff', 'compact'],
};
const switches = [
  'flow',
  'deviceTelemetry',
  'eventMode',
  'move',
  'turnover',
  'smartEnabled',
  'positionGate',
  'mixedTraffic',
  'variedSquads',
  'squadKeysByCrew',
  'shortTexts',
  'broadcastAck',
  'forestPositions',
  'forestFirst',
];

function inRange(n, [min, max, step = 1]) {
  if (!Number.isFinite(n)) return false;
  const index = (n - min) / step;
  return n >= min && n <= max && Math.abs(index - Math.round(index)) < 1e-7;
}

// Whitelist settings only. Never persist message contents, scenario
// overrides, packet traces, or the crowd itself.
const carryKeys = Object.keys(defaults.carryMix);
function settingsFrom(c) {
  if (!c || typeof c !== 'object') return null;
  // Upgrade older presets without changing placement, rates or groups.
  c = { conversationReplyShare: 0, squadShare: 65, squadKeysByCrew: false, variedSquads: false, privatePositionShare: 100, forestPositions: true, forestFirst: false,
    messagesPerHour: null, textMix: null, shortTexts: false, turnover: false, ...c };
  if (c.structures !== undefined && typeof c.structures !== 'boolean') return null;
  const settings = { structures: c.structures ?? true };
  // Preserve explicit movement choices. Older snapshots lack this field
  // and are migrated separately for autosave and named tests.
  if (c.setMotion !== undefined) {
    if (!['during', 'change', 'all', 'festival'].includes(c.setMotion)) return null;
    settings.setMotion = c.setMotion;
  }
  if (c.nearbySquads !== undefined) {
    if (typeof c.nearbySquads !== 'boolean') return null;
    settings.nearbySquads = c.nearbySquads;
  }
  if (c.venue2026 !== undefined) {
    if (typeof c.venue2026 !== 'boolean') return null;
    settings.venue2026 = c.venue2026;
  }
  if (c.carryMix !== undefined) {
    if (!carryKeys.every(k => inRange(c.carryMix?.[k], [0, 100])) ||
        carryKeys.reduce((sum, k) => sum + c.carryMix[k], 0) !== 100) return null;
    settings.carryMix = Object.fromEntries(carryKeys.map(k => [k, c.carryMix[k]]));
  }
  if (c.messagesPerHour !== null && !inRange(c.messagesPerHour, [0, maxHourly, 0.01])) return null;
  settings.messagesPerHour = c.messagesPerHour;
  settings.textMix = null;
  if (c.textMix !== null) {
    if (!kinds.every(k => inRange(c.textMix?.[k], [0, 100])) ||
        kinds.reduce((sum, k) => sum + c.textMix[k], 0) !== 100) return null;
    settings.textMix = Object.fromEntries(kinds.map(k => [k, c.textMix[k]]));
  }
  // An unversioned setup predates the selector and uses the EF model.
  if (c.firmware !== undefined) {
    if (typeof c.firmware !== 'string' || !Object.hasOwn(builds, c.firmware)) return null;
    if (c.efExperiment !== undefined && typeof c.efExperiment !== 'boolean') return null;
    if (c.firmware === 'stock' && (c.eventMode || c.efExperiment)) return null;
    settings.efExperiment = c.efExperiment ?? false;
    settings.firmware = c.firmware;
    settings.otherFirmware = null;
    if (c.otherFirmware != null) {
      const alternate = {};
      for (const key of firmwareKeys) {
        const value = key === 'efExperiment' && c.otherFirmware[key] === undefined ? false : c.otherFirmware[key];
        if (ranges[key] ? !inRange(value, ranges[key]) : typeof value !== 'boolean') return null;
        alternate[key] = value;
      }
      if (c.firmware === 'ef27' && (alternate.eventMode || alternate.efExperiment)) return null;
      settings.otherFirmware = alternate;
    }
  }
  for (const [key, range] of Object.entries(ranges)) {
    if (c.setMotion === undefined && ['moveShare', 'departShare', 'setStage'].includes(key)) continue;
    if (c.firmware == null && (key === 'positionSeconds' || key === 'telemetrySeconds')) continue;
    const n = key === 'beaconSeed' ? (c.beaconSeed ?? c.seed) : c[key];
    if (!inRange(n, range)) return null;
    settings[key] = n;
  }
  for (const [key, allowed] of Object.entries(choices)) {
    if (!allowed.includes(c[key])) return null;
    settings[key] = c[key];
  }
  for (const key of switches) {
    if (typeof c[key] !== 'boolean') return null;
    settings[key] = c[key];
  }
  if (
    c.tx < c.idle ||
    c.x1Tx < c.x1Idle ||
    c.chatSize > c.users ||
    c.chatSize === 1 ||
    c.stage + c.camp > 100 ||
    !Array.isArray(c.split) ||
    c.split.length !== stages.length ||
    !c.split.every((n) => inRange(n, [0, 1000])) ||
    !c.split.some(Boolean)
  )
    return null;
  settings.split = [...c.split];
  // A lone-camper layout needs enough people at the selected stage to
  // wear the radios. Invalid data must never reach generate().
  const people = distribution(settings, false);
  if (distribution(settings).some((n, i) => n > people[i])) return null;
  return settings;
}

export function campLayout(base) {
  return base?.nodes.filter((n) => n.beacon).map(({ x, y, radioHeight }) => ({ x, y, radioHeight }));
}

// Re-generate from the current model first, then apply the saved positions
// only where they still satisfy camp boundaries and vehicle clearance.
export function restoreCamp(base, site, layout) {
  if (!Array.isArray(layout)) return;
  const beacons = base.nodes.filter((n) => n.beacon);
  if (layout.length !== beacons.length) return;
  beacons.forEach((node, i) => {
    const point = layout[i];
    if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return;
    const name = campAt(point.x, point.y);
    if (!name || parked(site, point)) return;
    Object.assign(node, { x: point.x, y: point.y, name });
    if (inRange(point.radioHeight, ranges.mast)) node.radioHeight = point.radioHeight;
  });
}

const recentKey = 'forest-mesh.current.v1';
const savedKey = 'forest-mesh.presets.v1';
const validName = (name) => typeof name === 'string' && name.trim() && name.length <= 48;
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

// Scenario scripts set these together without a user adjustment. Preserve
// the prior controls until someone actually edits the corresponding group.
const scenarioGroups = [
  ['scene', 'stage', 'camp', 'focus', 'split'],
  ['burst', 'burstWindow'],
  ['move', 'turnover', 'setMotion', 'moveShare', 'departShare', 'setStage'],
  ['mixedTraffic', 'chatSize', 'textMix', 'shortTexts'],
  ['traffic', 'messagesPerHour'],
  ['conversationReplyShare'], ['squadShare', 'squadKeysByCrew'], ['preset'], ['hops'], ['relay'],
  ['firmware', 'otherFirmware', 'efExperiment', 'eventMode', 'positionSeconds', 'telemetrySeconds',
    'gpsSeconds', 'smartEnabled', 'smartTime', 'smartDistance', 'forestFirst', 'forestPositions',
    'keepalive', 'privatePositionShare', 'positionProfile'],
];

export function settingsStore(params, storage = () => localStorage) {
  const linked = ['scenario', 'source', 'inspect'].some((key) => params.has(key)) ||
    Object.hasOwn(builds, params.get('firmware')) || Object.hasOwn(presets, params.get('preset'));
  let error = '',
    previous,
    preferred;
  function read(key) {
    try {
      return JSON.parse(storage().getItem(key));
    } catch (e) {
      if (!(e instanceof SyntaxError)) error = 'Local storage is blocked in this browser.';
      return null;
    }
  }
  function write(key, value) {
    try {
      if (value == null) storage().removeItem(key);
      else storage().setItem(key, value);
      error = '';
      return true;
    } catch {
      error = 'Couldn’t save changes. Check browser storage permissions and free space.';
      return false;
    }
  }
  function list() {
    const data = read(savedKey);
    if (!Array.isArray(data)) return [];
    return data.flatMap((row) => {
      const settings = validName(row?.name) && settingsFrom(row.settings);
      if (!settings) return [];
      // Named snapshots pre-dating these controls retain their historical
      // assumptions. Autosave instead inherits the app's current defaults.
      settings.carryMix ??= { ...defaults.carryMix };
      settings.venue2026 ??= false;
      return [{ name: row.name, settings, camp: row.camp }];
    });
  }
  const recent = !linked && read(recentKey);
  const settings = settingsFrom(recent?.settings);
  // Migrate the previous automatic baseline once. Keep deliberately tuned
  // shares, explicit message targets and all named historical runs intact.
  // The old checkbox recorded motion, without a choice of how many sets
  // were ending. Reserve a site-wide exodus for an explicit stress test.
  if (settings?.move && settings.setMotion === undefined && !settings.turnover)
    settings.setMotion = 'during';
  if (settings && recent.settings.variedSquads === undefined) {
    settings.variedSquads = true;
    if (settings.squadShare === 65) settings.squadShare = 100;
  }
  return {
    linked,
    current: settings && { settings, camp: recent.camp },
    get error() {
      return error;
    },
    list,
    // Skip startup and unrelated runs. Selecting a radio in another tab
    // shouldn't overwrite this tab's most recent edit.
    remember(c, base, action = 'edit') {
      if (linked) return;
      const settings = settingsFrom(c);
      if (!settings) return;
      const value = { settings, camp: campLayout(base) };
      const last = previous;
      previous = value;
      if (!last || action === 'reset') {
        preferred = settings;
        if (action === 'reset') write(recentKey, null);
        return;
      }
      if (action === 'scenario') return;
      const next = { ...settings };
      if (action === 'edit') {
        if (JSON.stringify(last) === JSON.stringify(value)) return;
        for (const keys of scenarioGroups) {
          if (keys.every((k) => JSON.stringify(last.settings[k]) === JSON.stringify(settings[k])))
            for (const k of keys) next[k] = preferred[k];
        }
        next.chatSize = Math.min(next.chatSize, next.users);
      }
      preferred = next;
      write(recentKey, JSON.stringify({ settings: next, camp: value.camp }));
    },
    save(name, c, base, replace = false) {
      if (typeof name !== 'string') return false;
      name = name.trim();
      const settings = settingsFrom(c);
      if (!validName(name) || !settings) return false;
      const rows = list();
      const keep = rows.filter((row) => !sameName(row.name, name));
      if (keep.length !== rows.length && !replace) return 'duplicate';
      return write(savedKey, JSON.stringify([{ name, settings, camp: campLayout(base) }, ...keep]));
    },
    remove(name) {
      return write(savedKey, JSON.stringify(list().filter((row) => row.name !== name)));
    },
  };
}

export function showPresets(store, c, base, open, load, download) {
  const $ = (id) => document.getElementById(id);
  const intro = store.linked
    ? 'This shared example opens with fixed settings. Save a preset here to keep edits.'
    : 'This browser remembers your last settings. Name a preset to keep a separate copy.';
  open(
    'Saved presets',
    `<p>${intro}</p>
    <form id="savePreset">
      <input id="presetName" type="text" required maxlength="48" aria-label="Preset name" placeholder="Preset name" autocomplete="off">
      <button class="accent">Save</button>
    </form>
    <p id="presetNotice" role="status"></p>
    <div id="presetList"></div>
    <button id="save" class="outline">Download scenario and results</button>`,
    false,
    `<h3>What gets saved?</h3>
    <p>A named preset includes radio, crowd and traffic settings, camp beacon positions and individual heights. Loading it starts a fresh simulation. Replay progress and individual handheld moves are temporary.</p>
    <h3>Keeping a setup</h3>
    <p>Use a different name to keep both versions. Saving under an existing name asks before replacing it. Reset clears current settings and keeps named presets.</p>
    <p>Settings stay in this browser. Clearing site data removes them. A shared example starts with its own settings each time you open it.</p>
    <p>Download saves a JSON snapshot of the current setup and available results. Keep a named preset if you want to load the setup again here.</p>
    ${wikiLinks('saving')}`,
  );
  $('save').onclick = download;
  const name = $('presetName');
  const notice = $('presetNotice');
  function render(message = '') {
    const list = $('presetList');
    list.replaceChildren();
    for (const row of store.list()) {
      const item = document.createElement('div');
      item.className = 'preset-item';
      item.innerHTML = '<div><b></b><small></small></div><button>Load</button><button>Delete</button>';
      item.querySelector('b').textContent = row.name;
      const { preset, users, hops, beacons } = row.settings;
      item.querySelector('small').textContent =
        `${firmwareLabel(row.settings, true)} · ${preset} · ${hops} hop${hops === 1 ? '' : 's'} · ${users} radios · ${beacons} beacon${beacons === 1 ? '' : 's'} · ${rateLabel(row.settings)}`;
      const [apply, remove] = item.querySelectorAll('button');
      apply.setAttribute('aria-label', 'Load ' + row.name);
      remove.setAttribute('aria-label', 'Delete ' + row.name);
      apply.onclick = () => load(row);
      remove.onclick = () => {
        if (confirm('Delete “' + row.name + '” from this browser?')) {
          store.remove(row.name);
          render('Preset deleted.');
        }
      };
      list.append(item);
    }
    notice.textContent = store.error || message;
    $('presetHint').textContent = store.error ? 'Storage unavailable' : 'Save & load';
  }
  $('savePreset').onsubmit = (event) => {
    event.preventDefault();
    const title = name.value.trim();
    if (!title) {
      notice.textContent = 'Enter a name for this preset.';
      return;
    }
    let result = store.save(title, c, base);
    if (result === 'duplicate') {
      if (!confirm('Replace “' + title + '” with the current settings?')) return;
      result = store.save(title, c, base, true);
    }
    if (result) name.value = '';
    render(result ? 'Saved “' + title + '”.' : 'Check the preset name and settings.');
  };
  render();
}
