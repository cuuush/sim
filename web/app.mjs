import { grow } from './growth.mjs';
import { showCamp, showChecks, heightTable } from './checks.mjs';
import { positionFrame } from './frames.mjs';
import { chain, label as hopLabel } from './preview.mjs';
import { compose, groupMembers, changeSpeaker } from './audience.mjs';
import { deliveryReport } from './delivery.mjs';
import { createReplay } from './replay.mjs';
import { updateStress } from './stress.mjs';
import { trafficMode } from './activity.mjs';
import { vehicles } from './vehicles.mjs';
import { icons } from './icons.mjs';
import {
  generate,
  parked,
  movement,
  distribution,
  festivalScenarios as scenarios,
  festivalDefaults as defaults,
  stages,
  camps,
  clearParking,
  clearSpot,
} from './scene.mjs';
import { presets, readSite, densityOf, modem, pathLoss } from './rf.mjs';
import { MapView } from './map.mjs';
import { setup, journeys, relocate } from './journeys.mjs';
import { campAt } from './camping.mjs';

const $ = (id) => document.getElementById(id),
  dialog = $('dialog');
const fmt = (n) => n.toLocaleString('en-US'),
  pct = (n) => (n == null ? '—' : n.toFixed(1) + '%');
const c = structuredClone(defaults);
let friend = -1,
  dm = false,
  trial = 0,
  autoplay = false,
  shownKey = '',
  fine;
let site,
  buffer,
  base,
  shown,
  worker,
  version = 0,
  geo = 0,
  source = 0,
  frame = 0,
  intent = '',
  timer,
  latest,
  pulsing = false;
let live,
  isolated = true;
const packet = () => latest?.quiet ?? latest?.result;
let group = [],
  groupSeed = c.seed,
  story = '',
  hasMessage = false;
let replay, fields, jumpTime, jumpIndex, mapPicker, movingId;
const audience = () => (friend >= 0 ? [friend] : group);
const radioName = (i) =>
  i >= c.users
    ? 'Beacon ' + (i - c.users + 1)
    : base.nodes[i].camper
      ? 'Lone camper'
      : 'Node ' + String(i + 1).padStart(3, '0');
const pressed = (selector, item) =>
  document.querySelectorAll(selector).forEach((b) => b.setAttribute('aria-pressed', String(b === item)));
const status = (message = '', duration = 0) => {
  clearTimeout(timer);
  $('status').textContent = message;
  $('status').hidden = !message;
  if (duration) timer = setTimeout(() => status(), duration);
};
function track(el) {
  el.style.setProperty('--value', ((el.value - el.min) / (el.max - el.min)) * 100 + '%');
}
function open(title, html, wide = false) {
  cancelCheck();
  autoplay = false;
  live?.pause();
  replay?.pause();
  $('dialogTitle').textContent = title;
  $('body').innerHTML = html;
  dialog.classList.toggle('wide', wide);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
function sheet(expanded) {
  if (expanded) replay?.pause();
  $('panel').classList.toggle('open', expanded);
  $('sheet').setAttribute('aria-expanded', String(expanded));
}
function dismiss() {
  const expanded = $('panel').classList.contains('open') || !$('layerbox').hidden;
  sheet(false);
  $('layerbox').hidden = true;
  return expanded;
}
function where(p) {
  const stage = stages.find((s) => Math.hypot((p.x - s.x) / s.rx, (p.y - s.y) / s.ry) < 1);
  return (
    stage?.name ||
    camps.find(([, l, t, r, b]) => p.x >= l && p.x <= r && p.y >= t && p.y <= b)?.[0] ||
    'Manual placement'
  );
}
const map = new MapView({
  dismiss,
  placement: () => (intent === 'move' ? movingId : -1),
  campLabel: (p) => campAt(p.x, p.y),
  choose(id, point) {
    if (live) return;
    if (intent === 'reach') return focusReach(id);
    if (intent === 'move') return move(movingId, point);
    if (intent === 'recipient' && mapPicker) {
      const warning = mapPicker.select(id);
      if (warning) {
        $('mapPickPrompt').textContent = warning;
        return;
      }
      mapPicker = null;
      intent = '';
      map.audience = audience();
      map.redraw();
      editorState();
      return;
    }
    if (intent === 'link') {
      if (id === source) return status('Choose another radio or a point on the map', 2200);
      intent = '';
      status();
      editorState();
      return link(id, point);
    }
    if (id >= 0) {
      if (pulsing) return details(id);
      if (id === source) return base.nodes[id].beacon ? relocateMode(id) : transmit();
      setSource(id);
      trial = 0;
      hasMessage = false;
      run();
    } else
      status(
        pulsing
          ? 'Tap a radio to inspect its delivery'
          : 'Tap a node to transmit · Drag to move · Pinch or scroll to zoom',
        2800,
      );
  },
  move,
  done: () => stopPulse(),
  tip(id, x, y) {
    $('tip').hidden = id < 0 || !!live;
    if (live) return;
    if (id < 0) return;
    const p = shown.nodes[id],
      rx = latest?.direct[id];
    $('tip').innerHTML =
      '<b>' +
      radioName(id) +
      '</b> · ' +
      p.name +
      '<br>' +
      (pulsing
        ? currentStatus(id)
        : id === source
          ? 'Transmitter'
          : rx != null
            ? Math.round(rx) +
              ' dBm · ' +
              (map.preview ? hopLabel(map.preview.depth[id]) : packet().reach[id] + '/8 received')
            : 'Computing…') +
      (pulsing ? '<br>Tap for delivery details' : '<br>Tap to select · Drag to move');
    $('tip').style.left = Math.min(innerWidth - 209, x + 18) + 'px';
    $('tip').style.top = Math.min(innerHeight - 94, y + 12) + 'px';
  },
});
function currentStatus(id) {
  const s = packet().trials[trial].forward[id],
    t = replay?.time ?? 0;
  if (id === source) return 'Sender';
  if (s.tx >= 0 && packet().trials[trial].events[s.tx].t <= t) return 'Relayed the message';
  if (s.at !== null && s.at <= t)
    return 'Received via ' + radioName(s.parent) + ' at ' + s.at.toFixed(3) + ' s';
  return replay && t >= replay.duration ? 'Missed the message' : 'Waiting for a copy';
}
function move(id, point) {
  const p = base.nodes[id];
  const name = p.beacon ? campAt(point.x, point.y) : where(point);
  const beside = p.beacon && name && parked(site, point);
  if (beside) point = clearSpot(site, point, 3) ?? point;
  if (parked(site, point)) {
    map.redraw();
    return status('Choose a spot beside the vehicle or in the lane.', intent ? 0 : 3000);
  }
  if (!name) {
    map.redraw();
    return status('Beacons must stay in camp. Choose the interior of a camp block.', intent ? 0 : 3000);
  }
  intent = '';
  relocate(base, id, point, name);
  map.target = -1;
  geo++;
  run();
  if (p.beacon) status(radioName(id) + ' · ' + name + (beside ? ' · Placed beside the vehicle' : ''), 2400);
}
const colors = [
  ['#b6ff91', 'Direct'],
  ['#61dfff', '1 relay'],
  ['#cca0ff', '2'],
  ['#ffbf57', '3+'],
  ['#ff8b84', 'Missed'],
];
function previewUI() {
  const active = !live && !pulsing && map.view === 'signal' && (!intent || intent === 'reach');
  const before = map.preview;
  map.preview = active ? latest?.preview : null;
  if (before !== map.preview) map.redraw();
  const el = $('reachPreview');
  el.hidden = !map.preview || !!intent;
  $('tryReceiver').hidden = intent !== 'reach' || !map.preview || map.preview.focus < 0;
  if (map.preview)
    el.innerHTML =
      '<span>Quiet broadcast</span> <b>' +
      map.preview.reached +
      '/' +
      map.preview.total +
      '</b> · Inspect hops ›';
  $('legend').classList.toggle('hop-key', !!map.preview);
}
function focusReach(id) {
  const p = map.preview;
  if (!p || id === source || id < 0) return status('Tap another radio to trace a route', 1500);
  const path = chain(p, id);
  p.focus = id;
  const route = path.length ? path.map(radioName).join(' → ') : 'No copy decoded on this test.';
  $('mapPickPrompt').innerHTML =
    '<b>' + radioName(id) + ' · ' + hopLabel(p.depth[id]) + '</b><small>' + route + '</small>';
  $('tryReceiver').hidden = false;
  $('tryReceiver').onclick = () => {
    cancelPick();
    transmit(id);
  };
  map.redraw();
}
function legend() {
  previewUI();
  if (live) {
    live.controls();
    return;
  }
  if (pulsing) return;
  if (map.preview) {
    $('legend').innerHTML = colors
      .map(
        ([color, label]) =>
          '<span><em class="dot" style="background:' + color + ';box-shadow:none"></em>' + label + '</span>',
      )
      .join('');
    return;
  }
  const threshold = Math.round(modem(c).threshold);
  const [lo, hi, gradient] =
    map.view === 'signal'
      ? [threshold + ' dBm', threshold + 40 + '+', '#1170a7,#16baa3,#99e56b']
      : map.view === 'terrain'
        ? ['208 m', '243 m', '#255478,#798849,#d3bf6e']
        : ['Sparse', 'Dense', '#d38638,#ffae57,#ff548d'];
  $('legend').innerHTML =
    '<span><em class="dot"></em>Node</span><span><em class="dot beacon"></em>Beacon</span><div><div class="gradient" style="background:linear-gradient(90deg,' +
    gradient +
    ')"></div><small><b>' +
    lo +
    '</b><b>' +
    hi +
    '</b></small></div>';
}
function controls() {
  const sc = scenarios[c.scene],
    solo = c.scene === 'solo',
    n = distribution(c);
  $('sceneName').textContent = 'Crowd & radios';
  $('summary').textContent = c.users + ' nodes · ' + c.beacons + ' beacon' + (c.beacons === 1 ? '' : 's');
  $('time').textContent = sc.time;
  $('peopleVal').textContent = fmt(c.attendees);
  $('usersVal').textContent = fmt(c.users);
  pressed('#scenes button', document.querySelector('[data-scene="' + c.scene + '"]'));
  $('stageRow').hidden = solo;
  $('focusRow').hidden = !solo;
  $('focus').value = c.focus;
  $('parking').value = c.occupancy;
  if (site?.parking) $('parkVal').textContent = fmt(site.parking.count) + ' · ' + c.occupancy + '%';
  $('stage').value = c.stage;
  $('stageVal').textContent = c.stage + '%';
  $('beacons').value = c.beacons;
  $('beaconVal').textContent = c.beacons;
  $('splits').innerHTML = solo
    ? '<span><b>' + (c.users - 1) + '</b>at stage · <b>1</b>at Camp AC</span>'
    : ['Ranch', 'Sherwood', 'Tripolee', 'Carousel', 'Observatory', 'Honeycomb', 'Artique']
        .map((v, i) => (n[i] ? '<span><b>' + n[i] + '</b>' + v + '</span>' : ''))
        .join('');
  if (base?.nodes.some((p) => !p.beacon && p.moved))
    $('splits').innerHTML = '<span>Manual placements · Edit distribution</span>';
  $('move').checked = c.move;
  $('motion').hidden = !c.move;
  $('minute').value = frame;
  $('minuteOut').textContent = frame + ' min';
  $('power').value = c.power;
  $('powerVal').textContent = c.power + ' dBm';
  $('preset').value = c.preset;
  pressed('#hops button', $('hops').children[c.hops]);
  document.querySelectorAll('#panel input[type=range]').forEach(track);
  if (base) $('sourceText').textContent = radioName(source);
  $('friendText').textContent =
    friend >= 0 ? radioName(friend) : group.length ? 'Group of ' + (group.length + 1) : 'Everyone';
  $('modeName').textContent = dm ? 'Direct' : group.length ? 'Group chat' : 'Broadcast';
  $('swap').disabled = friend < 0;
  map.friend = friend;
  map.audience = audience();
  legend();
}
const pathSets = {},
  pendingSets = {};
const growthBase = () => (pendingSets.base800 ??= load('growth-0.bin').catch(() => null));
let running = false,
  paths;
function dispatch(compare = false) {
  const id = version;
  const kind = base?.departingStage === 0 ? 'exit' : c.users === 800 ? 'growth' : 'walk';
  if (
    kind === 'growth' &&
    !c.move &&
    c.scene === 'night' &&
    c.seed === defaults.seed &&
    !pathSets.growth &&
    !pathSets.static800
  ) {
    growthBase().then((part) => {
      pathSets.static800 = [null, null, null, null, part];
      if (id === version) dispatch(compare);
    });
    return;
  }
  const walkCache = c.move
    ? pathSets[kind]
    : kind === 'growth'
      ? (pathSets.growth ?? pathSets.static800)
      : undefined;
  const cacheKey = kind === 'growth' && walkCache === pathSets.static800 ? 'static800' : kind;
  if (
    c.move &&
    !walkCache &&
    (c.users === defaults.users || (c.users === 800 && kind === 'growth')) &&
    c.seed === defaults.seed &&
    c.scene === defaults.scene
  ) {
    // Download only on the first stage-change request. The worker verifies
    // every path cache against geometry and radio settings before reusing it.
    pendingSets[kind] ??= Promise.all(
      (kind === 'growth' ? [1, 2, 3, 4, 0] : [1, 2, 3, 4]).map((i) =>
        !i ? growthBase() : load(kind + '-' + i + '.bin').catch(() => null),
      ),
    );
    pendingSets[kind].then((parts) => {
      pathSets[kind] = parts;
      if (id === version) dispatch(compare);
    });
    return;
  }
  const mode = { isolated, live: !!live, station: live?.selected ?? 0 };
  if (!site) return;
  if (!worker || (running && worker.geo !== geo)) {
    worker?.terminate();
    worker = new Worker('./engine.mjs', { type: 'module' });
    worker.onerror = () => {
      running = false;
      status('Calculation failed. Try resetting the model.');
    };
    worker.onmessage = receive;
    worker.postMessage({
      ...mode,
      walkCache,
      id,
      c,
      source,
      friend,
      dm,
      frame,
      key: geo,
      base,
      compare,
      audience: audience(),
      buffer,
      fine,
      paths,
    });
  } else
    worker.postMessage({
      ...mode,
      walkCache: worker.walk === cacheKey ? undefined : walkCache,
      id,
      c,
      source,
      friend,
      dm,
      frame,
      key: geo,
      audience: audience(),
      base: worker.geo === geo ? null : base,
      compare,
    });
  if (walkCache) worker.walk = cacheKey;
  worker.geo = geo;
  running = true;
}
function updateMap(reset) {
  if (shownKey !== geo + ':' + frame) {
    shownKey = geo + ':' + frame;
    shown = { ...movement(base, c, 60 * frame) };
    shown.density = densityOf(shown.people);
  }
  controls();
  map.setScene(shown, c, source, reset);
}
function editorState() {
  previewUI();
  if (live) {
    $('editor').hidden = $('replay').hidden = $('mapPick').hidden = true;
    live.controls();
    return;
  }
  $('replay').hidden = !pulsing;
  $('mapPick').hidden = !intent;
  $('editor').hidden = pulsing || !!intent;
  $('playAgain').hidden = !(hasMessage && latest);
  $('outcome').hidden = !(hasMessage && latest);
  const beacon = !!base?.nodes[source]?.beacon;
  $('moveBeacon').hidden = $('checkBeacon').hidden = !beacon || hasMessage;
  $('checkBeacon').disabled = $('campReport').disabled = !latest || !c.beacons;
  $('senderHint').hidden = hasMessage && !!latest;
  $('playAgain').querySelector('span').textContent = story ? 'Replay scenario' : 'Replay';
  $('senderHint').textContent = latest
    ? shown.nodes[source].name + (beacon ? '' : ' · ' + c.preset)
    : 'Computing radio paths…';
  document.body.classList.toggle('playing', pulsing);
  if (pulsing) {
    $('legend').innerHTML = [
      ['#9bacb7', 'Waiting'],
      ['#b6ff91', 'Heard'],
      ['#78e6ff', 'Relay'],
      ...(dm ? [['#ffbf57', 'ACK']] : []),
      ['#ff9b8f', 'Missed'],
    ]
      .map(
        ([color, label]) =>
          `<span><em class="dot" style="background:${color};box-shadow:none"></em>${label}</span>`,
      )
      .join('');
  } else legend();
}
function run(reset = false, play = false) {
  version++;
  intent = '';
  mapPicker = null;
  latest = null;
  stopPulse();
  if (!base || !site) return;
  autoplay = play;
  live?.wait();
  updateStress(c, null);
  updateMap(reset);
  editorState();
  $('metrics').disabled = $('compare').disabled = true;
  $('pulse').disabled = false;
  if (!live) status(c.move ? 'Computing the crowd movement…' : 'Computing radio paths…');
  dispatch();
}
function clearStory() {
  story = '';
  c.probeText = '';
}
function leaveRanchMode() {
  if (base?.departingStage == null) return;
  delete base.departingStage;
  c.departureShare = 0;
  if (story === 'exit') clearStory();
  geo++;
}
function populate(reset = false, groupSize = 0) {
  c.departureShare = 0;
  isolated = true;
  source = 0;
  friend = c.scene === 'solo' && !groupSize ? c.users - 1 : -1;
  groupSeed = c.seed;
  group = groupSize ? groupMembers(c.users, source, groupSize, groupSeed) : [];
  clearStory();
  trial = 0;
  hasMessage = false;
  dm = false;
  map.target = -1;
  geo++;
  frame = 0;
  base = generate(c, site);
  run(reset);
}
let checkId = 0,
  showRow;
function cancelCheck() {
  if (!showRow) return;
  showRow = null;
  worker?.postMessage({ cancelCheck: true });
}
function request(data, handle) {
  showRow = handle;
  worker.postMessage({
    id: version,
    check: ++checkId,
    c,
    source,
    friend,
    dm,
    isolated,
    frame,
    audience: audience(),
    ...data,
  });
}
function campReport(beacon) {
  if (!latest || !c.beacons) return;
  const nodes = shown.nodes;
  const higher = nodes.findIndex((p) => p.beacon && p.name === 'Higher Love');
  beacon ??= source >= c.users ? source : higher >= 0 ? higher : c.users;
  showCamp({
    open,
    request,
    c,
    nodes,
    beacon,
    frame,
    radioName,
    select: campReport,
    move: relocateMode,
    settings: advanced,
    send: (id) => {
      dialog.close();
      dismiss();
      setSource(id);
      group = [];
      friend = -1;
      dm = false;
      isolated = true;
      trial = nextInFrame(0);
      hasMessage = true;
      run(false, true);
    },
  });
}
function receive({ data: d }) {
  if (d.id !== version) return;
  if (d.check) {
    if (d.check !== checkId || !showRow || !$('checkStatus')) return;
    if (d.done || d.error) {
      showRow = null;
      $('checkStatus').textContent = d.error || 'Comparison complete';
    } else $('checkStatus').textContent = showRow(d.row);
    return;
  }
  if (d.error) {
    running = false;
    stopPulse();
    if (live) live.progress(d.error);
    else status(d.error);
    return;
  }
  if (d.step) {
    const msg = 'Stage change · computed ' + d.step + ' / 5';
    if (live) live.progress(msg);
    else status(msg);
    return;
  }
  if (d.comparison) {
    compareRow(d.comparison);
    return;
  }
  if (d.heatReady) {
    if (latest) map.setHeat(d.heatReady);
    return;
  }
  if (d.fields) {
    if (!pulsing || trial !== d.trial) return;
    const current = packet().trials[trial];
    if (replay) {
      fields = d.fields;
      map.seek(current, fields, replay.time, audience());
      return;
    }
    startReplay(current, d.fields);
    return;
  }
  latest = d;
  running = false;
  map.setResult(d);
  if (live && d.traffic) live.ready(d.traffic);
  updateStress(c, d.traffic ?? d.result);
  $('metrics').disabled = $('compare').disabled = false;
  editorState();
  if (!intent && !pulsing) status();
  if (autoplay) {
    autoplay = false;
    if (!dialog.open && !intent) pulse();
  }
}
function stopPulse() {
  autoplay = false;
  replay?.destroy();
  replay = null;
  fields = null;
  jumpTime = jumpIndex = undefined;
  map.stop();
  map.trial = null;
  pulsing = false;
  status();
  editorState();
}
function startReplay(current, data) {
  fields = data;
  status();
  const targets = audience();
  const title =
    journeys.find((j) => j[0] === story)?.[2] || radioName(source) + ' → ' + $('friendText').textContent;
  replay = createReplay($('replay'), {
    trial: current,
    users: c.users,
    source,
    audience: targets,
    radioName,
    friend,
    message: c.probeText,
    title: title + ' · ' + (trial + 1) + '/8',
    onSeek: (time) => map.seek(current, fields, time, targets),
    onDetails: () => details(),
    onClose: stopPulse,
  });
  if (jumpTime != null) replay.seek(jumpTime, jumpIndex);
  else if (!dialog.open && !intent) replay.play();
  jumpTime = jumpIndex = undefined;
}
function pulse(next = trial, at, eventIndex) {
  if (!latest) return;
  dismiss();
  if (pulsing && next === trial && replay) {
    replay.seek(at ?? 0, eventIndex);
    if (at == null) replay.play();
    return;
  }
  stopPulse();
  intent = '';
  map.target = -1;
  trial = next;
  jumpTime = at;
  jumpIndex = eventIndex;
  const current = packet().trials[trial];
  const snapshotChanged = frame !== current.snapshot;
  if (snapshotChanged) {
    frame = current.snapshot;
    updateMap(false);
    dispatch();
  }
  pulsing = true;
  hasMessage = true;
  editorState();
  map.seek(current, null, 0, audience());
  if (!current.events.length) return startReplay(current, null);
  status('Preparing transmission…');
  worker.postMessage({ id: version, c, pulse: true, trial, source, frame, isolated });
}
function chooseMap(type, text, picker = null) {
  dialog.close();
  dismiss();
  stopPulse();
  intent = type;
  mapPicker = picker;
  $('mapPickPrompt').textContent = text;
  map.audience = picker?.members ?? audience();
  map.redraw();
  editorState();
}
function cancelPick() {
  if (map.preview) map.preview.focus = -1;
  const back = mapPicker?.cancel;
  mapPicker = null;
  intent = '';
  map.audience = audience();
  map.redraw();
  status();
  editorState();
  back?.();
}
function setSource(id) {
  if (friend === id) friend = source;
  group = changeSpeaker(group, source, id, c.users);
  source = id;
  clearStory();
  map.target = -1;
}
function transmit(proposed = -1) {
  if (!base || live) return;
  stopPulse();
  dismiss();
  compose({
    users: c.users,
    nodes: shown.nodes,
    source,
    friend: proposed >= 0 ? proposed : friend,
    dm: proposed >= 0 ? false : dm,
    group: proposed >= 0 ? [] : group,
    seed: groupSeed,
    isolated: proposed >= 0 ? true : isolated,
    radioName,
    icons,
    open,
    chooseOnMap: (picker) => chooseMap('recipient', picker.text, picker),
    send: (choice) => {
      dialog.close();
      const same =
        isolated === choice.isolated &&
        friend === choice.friend &&
        dm === choice.dm &&
        group.join() === choice.group.join();
      if (!same) clearStory();
      const previewing =
        choice.isolated && !choice.dm && latest?.preview && (proposed >= 0 || !hasMessage || !same);
      trial = previewing ? latest.preview.testIndex : hasMessage && same ? (trial + 1) % 8 : 0;
      if (c.move && !previewing) trial = nextInFrame(trial);
      ({ friend, dm, group, seed: groupSeed, isolated } = choice);
      map.target = -1;
      hasMessage = true;
      if (same && latest) pulse();
      else run(false, true);
    },
  });
}
function nextInFrame(index) {
  const list = packet()?.trials;
  if (!list || list[index].snapshot === frame) return index;
  const match = list.findIndex((t) => t.snapshot === frame);
  return match < 0 ? index : match;
}
function stories() {
  replay?.pause();
  const section = (name, ids) =>
    '<h3>' +
    name +
    '</h3>' +
    ids
      .map((key) => {
        const [id, icon, title, text] = journeys.find((j) => j[0] === key);
        return `<button class="scenario" data-story="${id}"><i data-icon="${icon}"></i><span>${title}<small>${text}</small></span><i data-icon="play"></i></button>`;
      })
      .join('');
  open(
    'Play a scenario',
    '<p>Each story starts a fresh crowd with your radio settings. In Details, compare eight sends and test height, noise and other assumptions.</p>' +
      section('After the set', ['exit', 'woods', 'gate']) +
      section('Back at camp', ['cars', 'jacket', 'return']) +
      section('Stress tests', ['lone', 'back', 'turnover', 'across']) +
      '<details><summary>Other broadcasts and stage links</summary>' +
      section('Around the stages', ['group', 'stages', 'day']) +
      '</details>' +
      '<details id="parkingTests"><summary>Compare two 108 m paths through camp</summary>' +
      section('Parking experiments', ['lane', 'rows']) +
      '</details>',
  );
  icons();
  for (const b of document.querySelectorAll('[data-story]'))
    b.onclick = () => {
      isolated = false;
      story = b.dataset.story;
      const scene = setup(c, story, site);
      Object.assign(c, scene.config);
      ({ base, source, friend, dm } = scene);
      group = story === 'group' ? groupMembers(c.users, source, 5, ++groupSeed) : scene.group;
      trial = story === 'turnover' ? 4 : 0;
      hasMessage = true;
      frame = story === 'turnover' ? 2 : 0;
      geo++;
      map.target = -1;
      dialog.close();
      dismiss();
      $('views').children[0].click();
      run(true, true);
      if (['lane', 'rows', 'cars'].includes(story)) map.fitPair();
    };
}
function rows(values) {
  return values
    .map(([name, v]) => '<div class="data"><span>' + name + '</span><b>' + v + '</b></div>')
    .join('');
}
function metrics() {
  if (!latest?.result) return;
  const r = latest.result,
    m = modem(c);
  open(
    'Network & battery report',
    '<p>Four minutes after a one-minute warm-up. Tests measure eight ' +
      (dm ? 'direct messages' : 'broadcasts') +
      ' from ' +
      radioName(source) +
      '. Flood reach counts other handhelds that decoded each packet, regardless of intended recipient.</p>' +
      rows([
        [
          'Direct RF reach · current snapshot',
          pct(
            (100 * latest.direct.slice(0, c.users).filter((level) => level >= m.threshold).length) /
              (c.users - Number(source < c.users)),
          ),
        ],
        ['Mean flood reach', pct(r.mesh)],
        ['Background text reception', pct(r.text)],
        ...(friend >= 0 ? [[radioName(friend) + ' received', r.delivered + ' / 8']] : []),
        ...(dm ? [['Test ACKs returned', r.confirmed + ' / 8']] : []),
        ['Channel busy · median / p95', pct(r.busy) + ' / ' + pct(r.busy95)],
        ['Background DMs received / sent', r.dmHits + ' / ' + r.dm],
        ['Background ACKs returned', r.ack],
        ['Position packets queued / due', r.sentPos + ' / ' + r.offeredPos],
        ['Held by polite gate', r.gated],
        ['Position packets transmitted', r.onAirPos],
        ['Forest fixes reaching camp', c.beacons ? pct(r.positions) : 'No beacons'],
        ['Distinct Forest senders heard at camp', r.heardOrigins + ' / ' + r.publicOrigins],
        ['On-air transmissions', fmt(r.attempts)],
        ['Relays', fmt(r.relays)],
        ['Carrier-sense deferrals', fmt(r.deferrals)],
        ['Queue rejects and evictions', fmt(r.queueDrops)],
        ['Receiver threshold', m.threshold.toFixed(1) + ' dBm'],
        ['Text airtime · ' + c.packetSize + ' B', Math.round(m.air(c.packetSize) * 1000) + ' ms'],
        [
          'Position airtime · ' + positionFrame(c.positionProfile) + ' B',
          Math.round(m.air(positionFrame(c.positionProfile)) * 1000) + ' ms',
        ],
        ['Parked vehicles', fmt(site.parking.count)],
      ]) +
      '<h3>Handheld battery projection</h3>' +
      rows([
        ...(r.oldCount ? [[r.oldCount + ' × T1000-E · median', r.oldLife.toFixed(1) + ' h']] : []),
        ...(r.newCount ? [[r.newCount + ' × MeshTracker X1 · median', r.newLife.toFixed(1) + ' h']] : []),
        ['Fleet median / lower 10th percentile', r.life.toFixed(1) + ' / ' + r.life10.toFixed(1) + ' h'],
        ['Under 48 hours', r.below48 + ' / ' + c.users],
      ]) +
      '<p class="sub">Extrapolates four minutes of radio activity, 85% usable capacity and ' +
      (c.gpsSeconds ? 'a GPS fix every ' + c.gpsSeconds + ' seconds' : 'GPS off') +
      '. The two models have different batteries and currents. The fleet median may fall between them. Adjust board currents for other hardware or TX power.</p><button id="tune" class="outline">Change assumptions</button>',
  );
  $('tune').onclick = advanced;
}
function pick() {
  if (!shown) return;
  stopPulse();
  const options = shown.nodes
    .map((p, i) => `<option value="${i}">${radioName(i)} · ${p.name}</option>`)
    .join('');
  open(
    'Choose a sender',
    `
    <p>Tap any radio on the map or choose one below. Zoom in to drag it or set a location with a tap.</p>
    <select aria-label="Radio" id="nodeChoice" style="width:100%">${options}</select>
    <button class="accent" id="use">Use as sender</button>
    <button class="outline" id="zoomTo">Zoom to node · 5 ft scale</button>
    <button class="outline" id="relocate">Move to map point</button>`,
  );
  $('nodeChoice').value = source;
  for (const id of ['use', 'zoomTo', 'relocate'])
    $(id).onclick = () => {
      const n = +$('nodeChoice').value;
      dialog.close();
      dismiss();
      if (source !== n) {
        setSource(n);
        hasMessage = false;
        trial = 0;
        run();
      }
      if (id === 'zoomTo') map.focus(n);
      if (id === 'relocate') relocateMode(n);
    };
}
function relocateMode(id) {
  movingId = id;
  chooseMap(
    'move',
    base.nodes[id].beacon
      ? radioName(id) + ' · Tap inside a gold camp outline. Pan or pinch to aim.'
      : 'Tap a new location for ' + radioName(id),
  );
}
function details(focus = -1, selectedTest = trial) {
  if (!latest) return;
  replay?.pause();
  const lossAt = (from, to, snapshot) => {
    const moment = snapshot === frame ? shown : movement(base, c, snapshot * 60);
    const density = moment.density ?? densityOf(moment.people);
    return pathLoss({ ...site, density }, c, moment.nodes[from], moment.nodes[to], []);
  };
  deliveryReport({
    result: packet(),
    index: selectedTest,
    source,
    friend,
    dm,
    group,
    config: c,
    nodes: shown.nodes,
    radioName,
    isolated,
    open,
    focus,
    lossAt,
    check: (i, selected) => {
      const t = packet().trials[i];
      const moment = t.snapshot === frame ? shown : movement(base, c, t.snapshot * 60);
      showChecks({
        open,
        request,
        c,
        dm,
        source,
        friend,
        group,
        radioName,
        selected,
        nodes: moment.nodes,
        at: t.at,
        site: { ...site, density: moment.density ?? densityOf(moment.people) },
        back: () => details(selected, i),
      });
    },
    playhead:
      replay && replay.time < replay.duration
        ? { time: replay.time, index: trial, status: currentStatus }
        : null,
    link: (id, context) => link(id, null, context),
    move: relocateMode,
    play: (i, at, eventIndex) => {
      dialog.close();
      pulse(i, at, eventIndex);
    },
    inspect: (i) => {
      trial = i;
      dm = !dm;
      dialog.close();
      run(false, true);
    },
    asSender: (id, reply, i) => {
      dialog.close();
      setSource(id);
      if (!reply) {
        friend = -1;
        group = [];
        dm = false;
      }
      hasMessage = reply;
      trial = reply ? (i + 1) % 8 : 0;
      run(false, reply);
    },
  });
}
function link(id, point, { from = source, snapshot = frame, level } = {}) {
  const direct = from === source && snapshot === frame;
  map.target = friend === id || !direct ? -1 : id;
  map.redraw();
  const scene = snapshot === frame ? shown : movement(base, c, snapshot * 60);
  const dest = id >= 0 ? scene.nodes[id] : point,
    origin = scene.nodes[from],
    samples = [];
  const d = pathLoss(
    { ...site, density: scene.density ?? densityOf(scene.people) },
    c,
    origin,
    dest,
    samples,
  );
  const m = modem(c),
    margin = d.rssi - m.threshold;
  const loss = (v) => v.toFixed(1) + ' dB';
  open(
    'Radio path',
    '<p>' +
      radioName(from) +
      ' → ' +
      (id >= 0 ? radioName(id) : 'Map point') +
      ' · ' +
      Math.round(d.d) +
      ' m · ' +
      d.timeUs.toFixed(2) +
      ' μs flight' +
      (c.move ? ' · ' + snapshot + ' min snapshot' : '') +
      '</p><canvas id="profile" width="850" height="328"></canvas>' +
      '<p class="sub">Green trees · amber roofs · dashed Fresnel boundary. ' +
      (d.blocked
        ? 'The direct ray is blocked. The white dashes trace an equivalent diffraction edge. Its mathematical peak can extend above the chart.'
        : d.canReflect
          ? 'The dashed gold ray is the ideal ground reflection.'
          : 'The direct ray clears the ground.') +
      ' Heights exaggerated.</p>' +
      rows([
        ['Median RSSI', d.rssi.toFixed(1) + ' dBm'],
        ['Direct margin vs. sensitivity', loss(margin)],
        ['Free-space path loss', loss(d.fs)],
        ['Antenna gain · both ends', loss(d.gain)],
        ['Smooth-ground interference', loss(d.bounce)],
        ['Terrain diffraction', loss(d.terrain)],
        ['Vehicles · ' + d.roofs + ' roof crossings', loss(d.vehicle)],
        ['Vegetation · ' + Math.round(d.canopy) + ' m', loss(d.forest)],
        ['Crowd in path', loss(d.crowd)],
        ['Carriers’ bodies', loss(d.body)],
      ]) +
      (id >= 0 && latest && (direct || level != null)
        ? rows([
            [
              level == null ? 'Sampled direct signal' : 'Signal on this attempt',
              (level ?? latest.direct[id]).toFixed(1) + ' dBm',
            ],
            ['Packets received over mesh', packet().reach[id] + ' / 8'],
          ])
        : '') +
      (direct && id >= 0 && friend !== id
        ? '<button id="trackFriend" class="accent">Send to ' + radioName(id) + '</button>'
        : '') +
      heightTable({ ...site, density: scene.density ?? densityOf(scene.people) }, c, origin, dest) +
      '<p class="sub">Roof crossings count separate obstructed runs. The model uses roof clearance and diffraction, so a row of cars does not incur a fixed penalty per car. The map uses the median signal. The packet engine adds random shadowing. A negative margin indicates that the median signal is below sensitivity.</p>',
  );
  if ($('trackFriend'))
    $('trackFriend').onclick = () => {
      friend = id;
      group = [];
      clearStory();
      hasMessage = true;
      trial = 0;
      dm = true;
      dialog.close();
      map.target = -1;
      run(false, true);
    };
  const ctx = $('profile').getContext('2d');
  const bottom = Math.min(...samples.map((p) => Math.min(p.earth, p.ray - p.r)), d.za, d.zb) - 1;
  const top =
    Math.max(...samples.map((p) => Math.max(p.ray + p.r, p.earth + Math.max(p.top, p.car))), d.za, d.zb) + 1;
  const y = (z) => 305 - ((z - bottom) * 280) / (top - bottom),
    x = (u) => 20 + 810 * u;
  ctx.lineWidth = 4;
  ctx.fillStyle = '#0a1216';
  ctx.fillRect(0, 0, 850, 328);
  for (const p of samples) {
    ctx.fillStyle = '#367053';
    ctx.fillRect(
      x(p.u),
      y(p.earth + p.top),
      Math.max(2, 810 / samples.length + 1),
      (p.top * 280) / (top - bottom),
    );
    if (p.car) {
      ctx.fillStyle = '#f4ad51';
      ctx.fillRect(
        x(p.u),
        y(p.earth + p.car),
        Math.max(2, 810 / samples.length + 1),
        (p.car * 280) / (top - bottom),
      );
    }
    ctx.fillStyle = '#445151';
    ctx.fillRect(x(p.u), y(p.earth), Math.max(2, 810 / samples.length + 1), 330);
  }
  function line(points, style, dash = []) {
    ctx.strokeStyle = style;
    ctx.setLineDash(dash);
    ctx.beginPath();
    for (const [u, z] of points) ctx.lineTo(x(u), y(z));
    ctx.stroke();
  }
  for (const sign of [-1, 1])
    line(
      samples.map((p) => [p.u, p.ray + sign * p.r]),
      '#7eb9c5',
      [9, 8],
    );
  const u = d.ha / (d.ha + d.hb);
  const bounceZ = (d.za - d.ha) * (1 - u) + (d.zb - d.hb) * u;
  if (d.canReflect)
    line(
      [
        [0, d.za],
        [u, bounceZ],
        [1, d.zb],
      ],
      '#f8b753',
      [4, 5],
    );
  line(
    [
      [0, d.za],
      [1, d.zb],
    ],
    d.blocked ? '#fd8987' : '#aeef99',
  );
  if (d.blocked) {
    // The equivalent diffraction vertex can be far above the actual skyline.
    // Clip the construction line, retaining the terrain and antenna scales.
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 25, 850, 280);
    ctx.clip();
    line([[0, d.za], ...samples.map((p) => [p.u, p.envelope ?? p.path]), [1, d.zb]], '#f7fbfc', [5, 6]);
    ctx.restore();
  }
  for (const [u, z] of [
    [0, d.za],
    [1, d.zb],
  ]) {
    ctx.fillStyle = 'white';
    ctx.beginPath();
    ctx.arc(x(u), y(z), 7, 0, Math.PI * 2);
    ctx.fill();
  }
  if (d.canReflect && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    // Animate equal travel distances on the two ideal smooth-plane rays.
    // Height exaggeration on the chart has no bearing on propagation time.
    const background = document.createElement('canvas');
    background.width = 850;
    background.height = 328;
    background.getContext('2d').drawImage(ctx.canvas, 0, 0);
    const direct = Math.hypot(d.d, d.ha - d.hb),
      reflected = Math.hypot(d.d, d.ha + d.hb);
    function pulseAt(f, z, color) {
      if (f > 1) return;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x(f), y(z), 8, 0, 2 * Math.PI);
      ctx.fill();
    }
    const start = performance.now();
    function paint(now) {
      if (!dialog.open || !ctx.canvas.isConnected) return;
      ctx.drawImage(background, 0, 0);
      const f = (Math.max(0, now - start) % 2400) / 2000,
        g = (f * reflected) / direct;
      pulseAt(g, d.za + g * (d.zb - d.za), '#aeef99');
      pulseAt(
        f,
        f < u ? d.za + ((bounceZ - d.za) * f) / u : bounceZ + ((d.zb - bounceZ) * (f - u)) / (1 - u),
        '#f8b753',
      );
      requestAnimationFrame(paint);
    }
    requestAnimationFrame(paint);
  }
}

function input(key, label, min, max, step = 1, value = c[key]) {
  return (
    '<label>' +
    label +
    '<input type="number" name="' +
    key +
    '" min="' +
    min +
    '" max="' +
    max +
    '" step="' +
    step +
    '" value="' +
    value +
    '" required></label>'
  );
}
function advanced() {
  open(
    'Simulation settings',
    '<form id="tuning"><h3>Population</h3>' +
      input('attendees', 'People on site', 10000, 80000, 1000) +
      input('users', 'Handhelds', 10, 1000) +
      '<h3>Radio & propagation</h3>' +
      '<p>Cards hang on the back of a pack at about four feet. Stagegoers usually face the stage. A heading adjustment makes the loss larger when the wearer is in the way.</p>' +
      input('handheld', 'Card height (m)', 0.5, 3, 0.01) +
      input('cardGain', 'Card antenna gain (dBi)', -15, 6, 0.5) +
      input('wear', 'Mean body loss per card (dB)', 0, 15, 0.5) +
      input('crowdSlope', 'Crowd slope (dB · m / person)', 0, 4, 0.05) +
      input('crowdCap', 'Crowd loss cap (dB)', 1, 60, 0.5) +
      input('relay', 'Handhelds relaying (%)', 0, 100) +
      input('extraNoise', 'Extra noise floor (dB)', 0, 30) +
      input('shadow', 'Shadowing σ (dB)', 0, 15, 0.5) +
      input('forest', 'Tree loss multiplier', 0, 3, 0.1) +
      input('bodies', 'Crowd and body loss multiplier', 0, 3, 0.1) +
      '<label>Slow walkers in dense crowds<input type="checkbox" name="flowControl" ' +
      (c.flow ? 'checked' : '') +
      '></label>' +
      '<h3>Campgrounds</h3><p>' +
      fmt(site.parking.count) +
      ' parked vehicles. Parking fills from the venue out, with empty spaces at the perimeter. 0% removes vehicle obstructions. Beacons are elevated camp clients modeled on the <a target="_blank" href="https://efmesh.com/docs/camp-nodes.html">PeakMesh High Power recommendation</a>. RAK lists about 24.5 dBm for its current US kit. Higher values are hypothetical. This is output at the antenna connector, not a firmware setting. Height and net antenna gain are assumptions.</p>' +
      input('occupancy', 'Parking filled from venue (%)', 0, 100) +
      input('mast', 'Camp antenna height above ground (m)', 1, 10, 0.1) +
      input('beaconPower', 'Camp RF output (dBm)', 1, 30, 0.5) +
      input('beaconGain', 'Net camp antenna gain (dBi)', -10, 8, 0.5) +
      input('campBattery', 'Camp battery at 3.7 V (mAh)', 200, 100000, 100) +
      input('campIdle', 'Whole camp node listening at 5 V (mA)', 12, 500, 0.5) +
      input('beaconInterval', 'Camp node info interval (s)', 30, 86400) +
      '<h3>Packet load</h3><label>Event mode scaling<input type="checkbox" name="event" ' +
      (c.eventMode ? 'checked' : '') +
      '></label>' +
      input('packetSize', 'Text frame size (B)', 24, 240) +
      input('traffic', 'Text rate multiplier', 0, 30, 0.5) +
      '<p class="sub">EF27 event mode enforces at least 300 seconds between smart sends. Disable event mode to test shorter intervals.</p>' +
      input('smartTime', 'Smart position minimum (s)', 15, 1800) +
      input('smartDistance', 'Movement threshold (m)', 10, 1000) +
      input('keepalive', 'Forest keepalive (s)', 900, 14400) +
      '<h3>Handheld fleet</h3><p>Set X1 share to 0% for an all T1000-E fleet. Defaults use Seeed US915 currents with separate GPS consumption. Both cards use the same assumed antenna gain.</p>' +
      input('x1Share', 'MeshTracker X1 share (%)', 0, 100) +
      input('gpsSeconds', 'GPS interval (s, 0 for off)', 0, 86400) +
      '<h3>SenseCAP T1000-E</h3>' +
      input('battery', 'Battery (mAh)', 200, 50000) +
      input('idle', 'Listening (mA)', 1, 500, 0.01) +
      input('tx', 'Transmitting (mA)', 10, 1000, 0.01) +
      '<h3>MeshTracker X1</h3>' +
      input('x1Battery', 'Battery (mAh)', 200, 50000) +
      input('x1Idle', 'Listening (mA)', 1, 500, 0.01) +
      input('x1Tx', 'Transmitting (mA)', 10, 1000, 0.01) +
      '<h3>Reproducibility</h3>' +
      input('seed', 'Placement & traffic seed', 1, 9999999) +
      input('beaconSeed', 'Beacon seed', 1, 9999999, 1, c.beaconSeed ?? c.seed) +
      '<p class="sub">A new seed or population replaces manual placements. When a new car covers a radio, the radio shifts to the nearest free area beside the car.</p><button class="accent">Apply settings</button></form>',
  );
  $('tuning').onsubmit = (e) => {
    e.preventDefault();
    const data = new FormData(e.target);
    const flow = data.has('flowControl');
    data.delete('flowControl');
    const change = [...data.keys()].filter((k) => k !== 'event' && Number(data.get(k)) !== (c[k] ?? c.seed));
    if (+data.get('tx') < +data.get('idle') || +data.get('x1Tx') < +data.get('x1Idle')) {
      alert('Transmitting current must be at least the listening current.');
      return;
    }
    if (flow !== c.flow) {
      c.flow = flow;
      geo++;
    }
    c.eventMode = data.has('event');
    for (const [k, v] of data) if (k !== 'event') c[k] = +v;
    dialog.close();
    sheet(false);
    updateParking();
    if (change.some((k) => ['seed', 'attendees', 'users', 'beaconSeed'].includes(k))) populate(true);
    else {
      if (
        change.some((k) =>
          [
            'handheld',
            'mast',
            'shadow',
            'forest',
            'bodies',
            'wear',
            'crowdSlope',
            'crowdCap',
            'cardGain',
            'beaconGain',
            'occupancy',
          ].includes(k),
        )
      )
        geo++;
      run();
    }
  };
}
function adjust() {
  if (c.scene === 'solo')
    return open(
      'Lone camper',
      '<p>This stress test puts one mesh user at the northwest edge of Camp AC and all other radios at the selected stage. The wider festival audience stays distributed across the site. Select a different stage under Crowd layout.</p>',
    );
  open(
    'Node distribution',
    '<p>Choose the percentage of the crowd at stages and camp. Everyone else goes to paths and gates. Radios follow the same shares.</p><form id="weights">' +
      input('stage', 'Stages (%)', 0, 100) +
      input('camp', 'Campgrounds (%)', 0, 100) +
      '<h3>Stage weights</h3><p>Higher weights draw a larger share of stagegoers. Weights are normalized automatically.</p>' +
      stages.map((s, i) => input('s' + i, s.name, 0, 1000, 1, c.split[i])).join('') +
      '<p id="warning" class="sub"></p><button class="accent">Redistribute</button></form>',
  );
  $('weights').onsubmit = (e) => {
    e.preventDefault();
    const d = new FormData(e.target),
      weights = stages.map((_, i) => +d.get('s' + i));
    if (+d.get('stage') + Number(d.get('camp')) > 100 || !weights.some(Boolean)) {
      $('warning').textContent = 'Use at most 100% combined and at least one nonzero weight.';
      return;
    }
    Object.assign(c, { stage: +d.get('stage'), camp: +d.get('camp'), split: weights });
    dialog.close();
    dismiss();
    populate(true);
  };
}
function compare() {
  stopPulse();
  open(
    'Compare modem presets',
    '<p>Same locations, power and hop limit. ' +
      (live
        ? 'Each row measures the same traffic without extra tests. Peak is the highest trailing minute at ' +
          live.stationName +
          '.'
        : 'Each row reruns network traffic with eight test messages.') +
      ' Tap a preset to use it.</p><div class="table"><table><thead><tr><th>Preset</th><th>Air / text</th><th>' +
      (live ? 'Peak' : 'Mesh') +
      '</th><th>Text</th><th>Busy</th><th>Pos. queued / due</th>' +
      (live
        ? ''
        : friend >= 0
          ? '<th>Friend</th>' + (dm ? '<th>ACK</th>' : '')
          : group.length
            ? '<th>Group</th>'
            : '') +
      '<th>P10 life</th></tr></thead><tbody id="variants"></tbody></table></div><p id="progress" class="sub">Running 10 presets…</p>',
    true,
  );
  version++;
  dispatch(true);
}
function compareRow(v) {
  if (!$('variants') || !dialog.open) return;
  const tr = $('variants').insertRow();
  if (v.preset === c.preset) tr.className = 'highlight';
  tr.innerHTML =
    '<td><button>' +
    v.preset +
    '</button></td>' +
    [
      Math.round(v.air * 1000) + ' ms',
      pct(live ? v.localPeak : v.mesh),
      pct(v.text),
      pct(v.busy),
      v.sent + ' / ' + (v.gate + v.sent),
      ...(!live && friend >= 0 ? [v.delivered + '/' + v.trials] : []),
      ...(!live && dm ? [v.confirmed + '/' + v.trials] : []),
      ...(!live && group.length ? [pct(v.groupReach)] : []),
      v.life.toFixed(1) + ' h',
    ]
      .map((x) => '<td>' + x + '</td>')
      .join('');
  tr.querySelector('button').onclick = () => {
    dialog.close();
    c.preset = v.preset;
    run();
  };
  const n = $('variants').children.length;
  $('progress').textContent =
    n === 10
      ? (live ? '' : 'Mesh is mean probe reach. ') +
        'Text is background broadcast delivery. Busy is the median occupied time. P10 life is the lower tenth percentile of handheld runtime. Repeat across seeds before choosing a preset.'
      : n + ' / 10 presets';
}
function notes() {
  open(
    'Model guide',
    `
  <h3>Electric Forest · Rothbury, Michigan</h3>
  <p>Tap a radio to select the sender. Transmit opens three audience choices. A group broadcast uses the same airtime as an equal-sized channel broadcast. Membership controls which handhelds count toward delivery. Other clients can still relay. A direct message asks one receiver for an acknowledgment (ACK).</p>
  <p>Scenarios start a new layout. Crowd &amp; radios adjusts the current setup. Use two fingers or the mouse wheel to zoom, drag a radio or tap its name to move it. Open Network &amp; battery report in the settings panel for fleet statistics.</p>
  <p>Replay follows one of eight sends. Step between transmitters or drag the time slider. Auto stretches short events and compresses waits. Choose 1× for simulated elapsed time. Tap a radio for its delivery result or choose Details to see every relay, the other send times and reasons for misses. Closing playback keeps the layout for editing.</p>
  <p>Traffic plays a four-minute simulation. Select any of seven stages, the entrance or GA camping in the chart. Each reading uses a passive handheld receiver and counts the share of the last 60 seconds with a detectable transmission. These receivers never transmit or appear on the map. The second line shows the median across actual handhelds. Move the radio slider to grow the same crowd. Chat spreads texts from one quarter of users over a minute. The 25% rush and All send tests request simultaneous sends at 2:00. Open Results to compare runs. Tap the camp count to change height and number. Each device still contends for airtime. Open Settings to adjust the background rate, position updates and modem.</p>
  <p>Propagation only isolates one message, its relays and any ACK. Switch it off to add background traffic. Scenarios use the busy channel. Traffic omits test messages and Compare follows the current traffic mode.</p>
  <h3>What the layers mean</h3>
  <p>Signal shows median direct received power for a handheld, from blue near the receiver threshold to green at stronger levels. Dots are handhelds and diamonds are camp beacons. On Signal, colors show which radios decoded one quiet broadcast from the selected sender at this map time. Direct means one link without relays. A two-relay route needs three links. Select Inspect hops and tap a receiver to trace its first decoded copy. Different send times and background traffic can change the route. Replay shows the links used by the simulated packet. A tap on Inspect link measures any path.</p>
  <p>Crowd shows smoothed density. Terrain shows elevation and 2 m contour intervals. Layer switches only affect display. Turn loss multipliers down in Advanced to test physical effects.</p>
  <h3>Snapshot assumptions</h3>
  <p>The <a target="_blank" href="https://edmidentity.com/2025/06/16/electric-forest-2025-set-times-essential-info/">2025 map</a> was aligned by hand to <a target="_blank" href="https://www.usgs.gov/media/images/tnmcorps-naip-imagery-layer">USDA NAIP imagery</a>. The <a target="_blank" href="https://www.usgs.gov/3d-elevation-program">USGS 3DEP</a> grid comes from 2016 Oceana LiDAR. The 1.5 m canopy outline combines high returns with September 2022 aerial color and near-infrared imagery. Switch to Aerial to inspect it. Trees may have grown or been cleared since then. Stage footprints, paths, attendance, radios and beacons are estimates. A 5 ft scale does not imply survey accuracy.</p>
  <p>Peak night places 90% of the crowd at seven stages, with the largest groups at Ranch, Sherwood and Tripolee. Tap the split to change it. Lone camper isolates one radio while the non-radio crowd stays dispersed. Random camp clients relay and send occasional node information. Stage change moves stage groups along broad corridors. Its slider changes the map snapshot, while results summarize the entire four minutes.</p>
  <p>Drag a gold beacon at any zoom, or select it and tap Move beacon, then tap inside a gold outline. Coverage compares direct links both ways and reruns the current traffic with that camp client offline.</p>
  <p>Vehicles use the <a target="_blank" href="https://electricforest.com/passes/">current 12 × 35 ft plots</a> on the 2025 layout. Paired rows share an estimated 5.5 m aisle. Zoom into GA camping to see cars and RVs. In Advanced, set parking occupancy to zero to compare the same radio locations without vehicle roofs.</p>
  <h3>What is simulated</h3>
  <p>915 MHz smooth-ground two-ray propagation, terrain and roof diffraction, woodland attenuation and adjustable crowd and body losses. A radio wave crosses 1 km in 3.34 μs. The animated contours highlight estimated signal strength during each transmission. They are not time-of-flight measurements. Radio markers change on actual simulated decode or send events, with shadowing and packet overlaps included. Ground interference is included in the link budget.</p>
  <p>This is an experimental model of <a target="_blank" href="https://github.com/efmesh/firmware/tree/5741a58a2dc2ce1524216333269a92b35c20f146">EF27</a> behavior. The app runs on your device without radio or firmware access. Verify the predictions with measurements before adopting settings. See FIELD.md in the repository for equations, references and limitations.</p>
  <p>Packet airtime follows the EF27 modem settings. The simulation approximates hardware timing, uses priority queues and omits automatic message retries. It cannot predict every collision or reflected ray.</p>
  <button class="outline" id="save">Download scenario and results</button>`,
  );
  $('save').onclick = () => {
    const a = document.createElement('a');
    const object = {
      config: c,
      source,
      friend,
      dm,
      frame,
      trial,
      group,
      groupSeed,
      story,
      nodes: base.nodes,
      results: latest?.result,
      isolated,
      propagationOnly: latest?.quiet,
      traffic: latest?.traffic,
    };
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(object, (_, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v), 2)], {
        type: 'application/json',
      }),
    );
    a.download = 'forest-mesh-' + c.seed + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
}
function exitTraffic() {
  if (!live) return;
  live.destroy();
  live = null;
  status();
  editorState();
  if (!latest || !latest.preview) {
    run();
  }
}
function wire() {
  dialog.addEventListener('close', () => {
    if (!dialog.open) cancelCheck();
  });
  icons();
  $('close').onclick = () => dialog.close();
  dialog.onclick = (e) => {
    const r = dialog.getBoundingClientRect();
    if (
      e.target === dialog &&
      (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
    )
      dialog.close();
  };
  $('loadTest').onclick = () => {
    if (live) return exitTraffic();
    if (map.preview) map.preview.focus = -1;
    dismiss();
    stopPulse();
    intent = '';
    mapPicker = null;
    $('tip').hidden = true;
    live = trafficMode({
      map,
      c,
      base,
      track,
      open,
      exit: exitTraffic,
      apply: (patch) => {
        if (patch.users != null || patch.beacons != null) {
          const old = base.nodes;
          if (patch.users != null) {
            const resized = grow(base, c, site, patch.users);
            base.nodes = resized.nodes;
          } else {
            const keep = old.slice(0, c.users + patch.beacons);
            base.nodes = keep.concat(
              patch.beacons > c.beacons ? generate({ ...c, ...patch }, site).nodes.slice(keep.length) : [],
            );
          }
          // Pole IDs move as handhelds are added. Track identities before
          // falling back to a new sender if an edited radio disappeared.
          const lookup = (id) => base.nodes.indexOf(old[id]);
          const from = lookup(source),
            to = lookup(friend);
          const kept = group.map(lookup).filter((id) => id >= 0);
          if (from < 0 || (friend >= 0 && to < 0) || kept.length !== group.length) {
            source = Math.max(0, from);
            friend = -1;
            group = [];
            dm = false;
            hasMessage = false;
            clearStory();
          } else {
            source = from;
            friend = to;
            group = kept;
          }
          map.target = -1;
          geo++;
        }
        if (patch.mast != null) geo++;
        if (patch.move !== undefined) leaveRanchMode();
        if (patch.move !== undefined && c.move !== patch.move) {
          geo++;
          frame = 0;
          trial = 0;
        }
        Object.assign(c, patch);
        run();
      },
    });
    run();
  };
  $('stories').onclick = () => {
    exitTraffic();
    stories();
  };
  $('outcome').onclick = () => details();
  $('playAgain').onclick = () => pulse();
  $('cancelPick').onclick = cancelPick;
  document.addEventListener('keydown', (event) => {
    if (!dialog.open && event.key === 'Escape') {
      if (live) exitTraffic();
      else if (intent) cancelPick();
      else if (pulsing) stopPulse();
      else dismiss();
    }
  });
  $('basemap').onclick = () => {
    map.style = map.style === 'festival' ? 'aerial' : 'festival';
    $('basemap').querySelector('span').textContent = map.style === 'festival' ? 'Aerial' : 'Festival';
    map.redraw();
  };
  $('notes').onclick = notes;
  $('metrics').onclick = metrics;
  $('compare').onclick = compare;
  $('sheet').onclick = () => sheet(!$('panel').classList.contains('open'));
  let start = 0;
  $('sheet').onpointerdown = (e) => {
    start = e.clientY;
    $('sheet').setPointerCapture(e.pointerId);
  };
  $('sheet').onpointerup = (e) => {
    if (Math.abs(e.clientY - start) > 15) {
      sheet(e.clientY < start);
      $('sheet').onclick = null;
      setTimeout(() => ($('sheet').onclick = () => sheet(!$('panel').classList.contains('open'))), 200);
    }
  };
  $('reset').onclick = () => {
    exitTraffic();
    Object.assign(c, structuredClone(defaults));
    delete c.beaconSeed;
    updateParking();
    Object.keys(map.layers).forEach((k) => {
      map.layers[k] = true;
      $('layer-' + k).checked = true;
    });
    if (map.style !== 'festival') $('basemap').click();
    dismiss();
    $('views').children[0].click();
    populate(true);
  };
  for (const key of ['users', 'people', 'advanced']) $(key).onclick = advanced;
  $('moveBeacon').onclick = () => relocateMode(source);
  $('campReport').onclick = $('checkBeacon').onclick = () => campReport();
  $('sender').onclick = $('select').onclick = () => pick(false);
  $('reachPreview').onclick = () => chooseMap('reach', 'Tap a receiving radio to trace its first copy');
  $('recipient').onclick = () => transmit();
  $('swap').onclick = () => {
    if (friend >= 0) {
      [source, friend] = [friend, source];
      clearStory();
      trial = 0;
      map.target = -1;
      run();
    }
  };
  $('pulse').onclick = () => transmit();
  $('path').onclick = () => {
    if (!site) return;
    if (friend >= 0) {
      stopPulse();
      link(friend);
      return;
    }
    chooseMap('link', 'Tap a receiver or point to inspect the path');
  };
  $('preset').innerHTML = Object.keys(presets)
    .map((p) => '<option>' + p + '</option>')
    .join('');
  $('preset').onchange = (e) => {
    c.preset = e.target.value;
    run();
  };
  $('focus').innerHTML = stages
    .slice(0, 3)
    .map((s, i) => '<option value="' + i + '">' + s.name + '</option>')
    .join('');
  $('focus').onchange = (e) => {
    c.focus = +e.target.value;
    populate(true);
  };
  $('distribution').onclick = adjust;
  $('move').onchange = (e) => {
    leaveRanchMode();
    c.move = e.target.checked;
    frame = 0;
    geo++;
    run();
  };
  $('minute').oninput = (e) => {
    frame = +e.target.value;
    trial = nextInFrame(trial);
    run();
  };
  for (const b of $('hops').children)
    b.onclick = () => {
      c.hops = +b.textContent;
      run();
    };
  for (const b of $('scenes').children)
    b.onclick = () => {
      const scene = b.dataset.scene,
        s = scenarios[scene];
      Object.assign(c, { scene, stage: s.stage, camp: s.camp, split: [...s.split], move: false });
      populate(true);
      dismiss();
    };
  for (const b of $('views').children)
    b.onclick = () => {
      if (intent === 'reach') cancelPick();
      map.view = b.dataset.v;
      pressed('#views button', b);
      map.redraw();
      legend();
    };
  for (const [k, v] of Object.entries({
    labels: 'Venue labels',
    cars: 'Vehicles',
    users: 'Handhelds',
    people: 'People',
    camps: 'Camps & paths',
    trees: 'Canopy',
    lines: 'Contours',
    links: 'Relay paths',
  })) {
    $('layerbox').insertAdjacentHTML(
      'beforeend',
      '<label>' + v + '<input type="checkbox" id="layer-' + k + '" checked></label>',
    );
    $('layer-' + k).onchange = (e) => {
      map.layers[k] = e.target.checked;
      map.redraw();
    };
  }
  $('layers').onclick = () => ($('layerbox').hidden = !$('layerbox').hidden);
  for (const [k, key, unit] of [
    ['beacons', 'beaconVal', ''],
    ['stage', 'stageVal', '%'],
    ['power', 'powerVal', ' dBm'],
  ]) {
    $(k).oninput = (e) => {
      $(key).textContent = e.target.value + unit;
      track(e.target);
    };
    $(k).onchange = (e) => {
      const next = +e.target.value;
      if (k === 'stage') {
        const share = c.stage === 100 ? 0.6 : c.camp / (100 - c.stage);
        c.stage = next;
        c.camp = Math.round((100 - next) * share);
        populate();
      } else if (k === 'power') {
        c.power = next;
        run();
      } else {
        const keep = base.nodes.slice(0, c.users + next);
        c.beacons = next;
        const additional = generate(c, site).nodes.slice(keep.length);
        base.nodes = keep.concat(additional);
        if (source >= base.nodes.length) setSource(friend === 0 ? 1 : 0);
        if (friend >= base.nodes.length) {
          friend = -1;
          dm = false;
        }
        map.target = -1;
        geo++;
        run(true);
      }
    };
  }
  $('parking').oninput = (e) => {
    track(e.target);
    $('parkVal').textContent =
      fmt(Math.round((+e.target.value * site.parking.capacity) / 100)) + ' · ' + e.target.value + '%';
  };
  $('parking').onchange = (e) => {
    c.occupancy = +e.target.value;
    updateParking();
    geo++;
    run();
  };
  $('shuffle').onclick = () => {
    c.seed = (c.seed % 9999999) + 1;
    c.beaconSeed = c.seed;
    populate(true, group.length ? group.length + 1 : 0);
    dismiss();
  };
  $('reroll').onclick = () => {
    c.beaconSeed = ((c.beaconSeed ?? c.seed) % 9999999) + 1;
    base.nodes = base.nodes.slice(0, c.users).concat(generate(c, site).nodes.slice(c.users));
    geo++;
    run(true);
    dismiss();
  };
}
function updateParking() {
  if (site && site.occupancy !== c.occupancy) {
    site.parking = vehicles(c.occupancy, c.crowdSeed);
    site.cars = site.parking.heights;
    if (base && site.occupancy < c.occupancy) clearParking(base, site);
    site.occupancy = c.occupancy;
  }
}
async function load(name) {
  const file = await fetch('./data/' + name + '.gz');
  if (!file.ok) throw Error('Site data unavailable');
  const bytes = await file.arrayBuffer();
  if (new Uint8Array(bytes)[0] !== 31) return bytes;
  const decoded = new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'));
  return new Response(decoded).arrayBuffer();
}

async function init() {
  wire();
  controls();
  $('loadTest').disabled = $('stories').disabled = $('panel').inert = $('editor').inert = true;
  $('pulse').disabled = $('metrics').disabled = $('compare').disabled = true;
  [buffer, fine, paths] = await Promise.all([
    load('site.bin'),
    load('canopy.bin'),
    load('paths.bin').catch(() => null),
  ]);
  site = readSite(buffer, fine);
  updateParking();
  map.setSite(site);
  populate(true);
  $('loadTest').disabled = $('stories').disabled = $('panel').inert = $('editor').inert = false;
}
init().catch((e) => status('Unable to load the site · ' + e.message));
