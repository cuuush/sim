import { receivers, sensitivities } from './receivers.mjs';
import { incoming, inboundMode } from './inbound-view.mjs';
import { load } from './site-loader.mjs';
import { receptionPath, trialEnd } from './forwarding.mjs';
// The browser regression checks inspect the same renderer that the app uses,
// including when the production build has bundled the individual modules.
export { PulseLayer } from './pulse.mjs';
import { heardInStep } from './steps.mjs';
import {
  picker,
  scenarioMessage,
  scenarioTitle,
  storyConfig,
  reviewResult,
  showReview,
  resizeScenario,
  redistribute,
} from './scenarios.mjs';
import { WaveWindow } from './wave-window.mjs';
import { trafficHistory } from './traffic-results.mjs';
import { messageControls } from './message-controls.mjs';
import { rateLabel } from './traffic-mix.mjs';
import { scenarioBlob } from './export.mjs';
import { loadMinutes } from './load-controls.mjs';
import { explainReason } from './network.mjs';
import { showCamp, showChecks, heightTable } from './checks.mjs';
import { groupReach } from './pulse.mjs';
import { positionFrame, probeSize } from './frames.mjs';
import { areaReport, experiment, reachCard, relayAction } from './decisions.mjs';
import { siteCandidate } from './planning.mjs';
import { showPlacement } from './placement-view.mjs';
import { canopyStats } from './trees.mjs';
import { broadcastPreview, chain, label as hopLabel, trialForSnapshot } from './preview.mjs';
import { compose, groupMembers, changeSpeaker } from './audience.mjs';
import { copyEvidence } from './miss-reasons.mjs';
import { deliveryReport } from './delivery.mjs';
import { createReplay } from './replay.mjs';
import { hopColors, hopName, handheldReach, compareReach, beforeColor, currentColor, through } from './hops.mjs';
import { updateStress } from './stress.mjs';
import { trafficMode } from './activity.mjs';
import { loadSession } from './load-session.mjs';
import { vehicles } from './vehicles.mjs';
import { icons } from './icons.mjs';
import {
  generate,
  parked,
  movement,
  distribution,
  festivalScenarios as scenarios,
  planningDefaults,
  stages,
  clearParking,
  clearSpot,
} from './scene.mjs';
import { presets, readSite, densityOf, modem, pathLoss, txPower } from './rf.mjs';
import { MapView } from './map.mjs';
import { setup, journeys, relocate } from './journeys.mjs';
import { campAt } from './camping.mjs';
import { ranges, campLayout, restoreCamp, settingsStore, showPresets } from './settings.mjs';
import { buildOf, firmwareGuide, firmwareOptions, firmwarePatch, sharingSummary } from './firmware.mjs';

const $ = (id) => document.getElementById(id),
  dialog = $('dialog');
const fmt = (n) => n.toLocaleString('en-US'),
  pct = (n) => (n == null ? '—' : n.toFixed(1) + '%');
// Keep the fixed-frame experiments reproducible. The interactive defaults
// model phone requests and a mixture of channel texts and direct messages.
const night = planningDefaults;
const defaults = { ...night, scene: 'day', ...scenarios.day };
const saved = settingsStore(new URLSearchParams(location.search));
const freshDefaults = () => ({ ...defaults, split: [...defaults.split] });
const c = { ...freshDefaults(), ...saved.current?.settings };
// Preserve the original radio IDs and locations in published night examples.
const linkParams = new URLSearchParams(location.search);
if (linkParams.has('source') || linkParams.has('inspect')) Object.assign(c, night, { split: [...night.split] });
if (linkParams.get('firmware') === 'stock') Object.assign(c, firmwarePatch(c, 'stock'));
if (linkParams.has('structures')) c.structures = linkParams.get('structures') === '1';
const pathsDirectory = () => c.structures ? '2026/' : '';
const startupPaths = pathsDirectory() + (c.scene === 'day' ? 'afternoon' : 'paths');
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
  loadVisit,
  isolated = false;
const packet = () => latest?.quiet ?? latest?.result;
let group = [],
  groupSeed = c.seed,
  story = '',
  hasMessage = false;
let replay, fields, jumpTime, jumpIndex, mapPicker, movingId;
const audience = () => (friend >= 0 ? [friend] : group);
// The list for a tracked public broadcast is a scoring filter. Only the
// private group selects a different forwarding policy in the packet engine.
let scenarioAt, previousCase, quickComparison, openingView, openingLink, beforeStory, manualSendAt;
const caseHistory = [];
const isScenario = () => !!story && scenarioAt != null && !live;
const packetConfig = () => ({
  ...c,
  probeGroup: friend < 0 ? group : [],
  // One click on Transmit injects one message into the shared channel.
  ...(!live && !story && !isolated && { probeAt: manualSendAt }),
  ...(isScenario() && { probeAt: scenarioAt, burstStart: scenarioAt - 10 }),
});
const outsideAudience = (id) =>
  id !== source && (dm ? id !== friend : group.length > 0 && !group.includes(id));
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
  if ($('feedback')) $('feedback').hidden = !message;
  if (!message && $('retryLoad')) $('retryLoad').hidden = true;
  if (duration) timer = setTimeout(() => status(), duration);
};
function loadFailure(message, error) {
  if (error) console.error(message, error);
  status(message);
  if ($('retryLoad')) $('retryLoad').hidden = false;
}
function track(el) {
  el.style.setProperty('--value', ((el.value - el.min) / (el.max - el.min)) * 100 + '%');
}
let bodyScroll = 0;
// Keep the original controls mounted while help is visible, including
// partially edited values and any worker results arriving in the meantime.
function showGuide(visible) {
  if (visible) bodyScroll = dialog.scrollTop;
  $('body').hidden = visible;
  $('dialogGuide').hidden = !visible;
  $('dialogHelp').setAttribute('aria-expanded', String(visible));
  dialog.scrollTop = visible ? 0 : bodyScroll;
  $(visible ? 'guideBack' : 'dialogHelp').focus({ preventScroll: true });
}
function open(title, html, wide = false, help = '', keepInbound = false) {
  if (!keepInbound) endIncoming();
  map.restoreReview();
  cancelCheck();
  mapMenu();
  autoplay = false;
  live?.pause();
  replay?.pause();
  $('dialogTitle').textContent = title;
  $('dialogHelp').hidden = !help;
  $('dialogHelp').setAttribute('aria-expanded', 'false');
  $('dialogGuide').hidden = true;
  $('guideText').innerHTML = help;
  $('body').hidden = false;
  $('body').innerHTML = html;
  dialog.classList.toggle('wide', wide);
  if (!dialog.open) dialog.showModal();
  $('dialogTitle').focus({ preventScroll: true });
  dialog.scrollTop = 0;
}
function sheet(expanded) {
  if (expanded) {
    mapMenu();
    replay?.pause();
  }
  $('panel').classList.toggle('open', expanded);
  $('sheet').setAttribute('aria-expanded', String(expanded));
}
function mapMenu(id) {
  for (const button of [$('layers'), $('basemap')]) {
    const pop = $(button.getAttribute('aria-controls'));
    pop.hidden = button.id !== id || !pop.hidden;
    button.setAttribute('aria-expanded', String(!pop.hidden));
  }
}
function dismiss() {
  const expanded = $('panel').classList.contains('open') || !$('layerbox').hidden || !$('mapbox').hidden;
  sheet(false);
  mapMenu();
  return expanded;
}
function where(p) {
  const stage = stages.find((s) => Math.hypot((p.x - s.x) / s.rx, (p.y - s.y) / s.ry) < 1);
  return stage?.name || campAt(p.x, p.y) || 'Manual placement';
}
const map = new MapView({
  dismiss,
  placement: () => (intent === 'place' ? -2 : intent === 'move' ? movingId : -1),
  selectingReceiver: () => intent === 'recipient',
  canDragBeacon: (id) => !intent && !pulsing && map.signalVisible && id === source,
  campLabel: (p) => campAt(p.x, p.y),
  choose(id, point) {
    if (live) return;
    if (map.inbound) {
      if (id < 0 || id === source) endIncoming();
      else {
        if (!map.inbound.choose(id)) status('Choose a sender in this test.', 2000);
        return;
      }
    }
    if (intent === 'place') {
      const candidate = siteCandidate(site, point);
      if (!candidate) return status('Tap inside a highlighted camp, clear of vehicles.', 2400);
      const scope = mapPicker?.scope;
      cancelPick();
      return study(candidate, scope);
    }
    if (intent === 'move') return move(movingId, point);
    if (intent === 'recipient' && mapPicker) {
      const warning = mapPicker.select(id);
      if (warning) {
        $('mapPickPrompt').textContent = warning;
        return;
      }
      // A direct choice immediately starts a new preview and clears the
      // picker. Group edits return to the draft roster without running.
      if (!mapPicker) return;
      mapPicker = null;
      intent = '';
      map.audience = audience();
      map.redraw();
      editorState();
      return;
    }
    if (intent === 'link') {
      if (id === source) return status('Choose another radio or a point on the map', 2200);
      if (id >= 0 && map.preview) return focusReach(id);
      cancelPick();
      return link(id, point);
    }
    if (id >= 0) {
      if (pulsing) return details(id);
      if (id === source) {
        map.signalVisible = true;
        editorState();
        map.redraw();
        return;
      }
      setSource(id);
      trial = 0;
      hasMessage = false;
      run();
    } else if (!pulsing) {
      map.signalVisible = false;
      map.target = -1;
      if (map.preview) map.preview.focus = -1;
      editorState();
      map.redraw();
      status();
    }
  },
  move,
  done: () => closeReplay(),
  tip(id, x, y) {
    $('tip').hidden = id < 0 || !!live;
    if (live) return;
    if (id < 0) return;
    if (map.inbound) {
      $('tip').textContent = radioName(id) + ' · ' + map.inbound.label(id);
      $('tip').style.left = Math.min(innerWidth - 209, x + 18) + 'px';
      $('tip').style.top = Math.min(innerHeight - 94, y + 12) + 'px';
      return;
    }
    const p = shown.nodes[id],
      rx = map.signalVisible ? latest?.direct[id] : null;
    $('tip').innerHTML =
      '<b>' +
      radioName(id) +
      '</b> · ' +
      p.name +
      '<br>' +
      (pulsing
        ? currentStatus(id)
        : !map.signalVisible
          ? 'Tap to select'
          : id === source
            ? 'Transmitter'
            : rx != null
              ? Math.round(rx) +
                ' dBm · ' +
                (map.preview
                  ? reachLabel(map.preview, id)
                  : packet().reach[id] + '/' + packet().probes + ' received')
              : 'Computing…') +
      (intent === 'recipient'
        ? id === source
          ? ''
          : '<br>Tap to choose'
        : pulsing
          ? '<br>Tap for delivery details'
          : p.beacon && (!map.signalVisible || id !== source)
            ? '<br>Select before dragging'
            : '<br>Drag to move');
    $('tip').style.left = Math.min(innerWidth - 209, x + 18) + 'px';
    $('tip').style.top = Math.min(innerHeight - 94, y + 12) + 'px';
  },
});
map.waveWindow = new WaveWindow((waveRequests) => {
  if (worker && (worker.geo === geo || worker.displayVersion === version))
    worker.postMessage({ id: version, key: geo, c, waveRequests });
});
function reachLabel(p, id) {
  return p.depth[id] < 0 && p.trial.truncated ? 'Unresolved' : hopLabel(p.depth[id]);
}
function currentStatus(id) {
  const current = packet().trials[trial],
    s = current.forward[id],
    t = replay?.time ?? 0;
  const guided = replay?.overview?.guide;
  const sending = guided
    ? guided.active.map((i) => current.events[i]).find((e) => e.from === id)
    : current.events.find((e) => e.from === id && e.t <= t && t < e.end);
  if (sending?.receipt) return 'Sending the ACK of ACK';
  if (sending?.reply)
    return sending.wave ? 'Forwarding the ACK' : sending.retry ? 'Retrying the ACK' : 'Sending the ACK';
  if (guided) {
    if (sending) return id === source ? 'Sending the message' : 'Forwarding the message';
    if (id === source) return 'Sender';
    if (heardInStep(guided, id))
      return (
        (s.opaque ? 'Encrypted copy via ' : 'Received via ') +
        radioName(s.parent) +
        ' at ' +
        s.at.toFixed(3) +
        ' s'
      );
    if (guided.done && guided.index >= 0 && guided.index === guided.model.steps.length - 1)
      return current.truncated ? 'Unresolved at cutoff' : 'Missed the message';
    return 'Waiting for a copy';
  }
  if (id === source) {
    if (sending) return sending.retry ? 'Retrying the message' : 'Sending the message';
    const ack = current.backward?.[id].at;
    if (ack != null && ack <= t) return 'ACK received';
    const echo = current.firstOverheard ?? current.echo;
    if (echo != null && echo <= t) return dm ? 'Overheard a relay · no ACK yet' : 'Overheard a relay';
    return 'Sender';
  }
  if (s.tx >= 0 && current.events[s.tx].t <= t)
    return s.opaque ? 'Forwarded an encrypted packet' : 'Relayed the message';
  if (s.at !== null && s.at <= t)
    return (
      (s.opaque ? 'Encrypted copy via ' : 'Received via ') +
      radioName(s.parent) +
      ' at ' +
      s.at.toFixed(3) +
      ' s'
    );
  if (replay?.overview && t >= replay.duration && s.at > t)
    return 'Heard a later copy at ' + s.at.toFixed(2) + ' s';
  return replay && t >= replay.duration
    ? current.truncated
      ? 'Unresolved at cutoff'
      : 'Missed the message'
    : 'Waiting for a copy';
}
function move(id, point) {
  const p = base.nodes[id];
  if (p.beacon && intent !== 'move' && (!map.signalVisible || id !== source)) return;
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
function hopKey() {
  return hopColors.slice(0, c.hops + 1).map((color, h) => [color, hopName(h)]);
}
function previewUI() {
  if (map.inbound) return;
  const active =
    map.signalVisible && !live && !pulsing && map.view === 'signal' && (!intent || intent === 'link');
  const before = map.preview;
  const current = packet();
  const index = active && current ? nextSend() : -1;
  // A congested channel can defer every request into a later snapshot.
  // Never paint that later route over the current crowd positions.
  const aligned = index >= 0 && current.trials[index].snapshot === frame;
  if (aligned && latest.preview?.testIndex !== index) {
    latest.preview = { ...broadcastPreview(current.trials[index], source, c.users), testIndex: index };
  }
  map.preview = aligned ? latest.preview : null;
  if (map.preview && !intent && friend >= 0) map.preview.focus = friend;
  if (before !== map.preview) map.redraw();
  const el = $('reachCard');
  el.hidden = !map.preview || !!intent;
  if (!el.hidden) {
    el.innerHTML = reachCard(map.preview, c.users, audience(), hasMessage);
    el.setAttribute('aria-label', 'Reach by area for next send. ' + el.innerText);
  }
  $('showProfile').hidden = $('tryReceiver').hidden =
    intent !== 'link' || !map.preview || map.preview.focus < 0;
  $('legend').classList.toggle('hop-key', !!map.preview);
  $('legend').hidden = !map.signalVisible && map.view === 'signal' && !live && !pulsing;
}
function focusReach(id) {
  const p = map.preview;
  if (!p || id === source || id < 0) return status('Tap another radio to trace a route', 1500);
  const path = chain(p, id);
  p.focus = id;
  const sample = p.trial.forward[id];
  const beacon = shown.nodes[id].beacon;
  let route = path.length ? path.map(radioName).join(' → ') : relayAction(p.trial, id, radioName);
  if (!path.length && sample.reason === 'weak' && Number.isFinite(sample.best))
    route = 'Best copy ' + (receivers(c).levels[id] - sample.best).toFixed(1) + ' dB below sensitivity';
  if (beacon && path.length) route += ' · ' + relayAction(p.trial, id, radioName);
  else if (packet().probes > 1)
    route += ' · Heard in ' + packet().reach[id] + ' of ' + packet().probes + ' sends';
  const title = (path.length ? '' : radioName(source) + ' → ') + radioName(id) + ' · ' + reachLabel(p, id);
  $('mapPickPrompt').innerHTML =
    `<b class="${!path.length && !p.trial.truncated ? 'gap' : ''}">${title}</b><small>${route}</small>`;
  $('tryReceiver').hidden = $('showProfile').hidden = false;
  $('showProfile').onclick = () => link(id, null, { preview: p });
  $('tryReceiver').onclick = () => {
    cancelPick();
    friend = id;
    dm = true;
    group = [];
    clearStory();
    hasMessage = true;
    run(false, true);
  };
  map.redraw();
}
function coverageProgress() {
  const field = map.coverage;
  return field ? 'Drawing coverage · ' + Math.floor(100 * field.completed / field.total) + '%' : 'Drawing coverage…';
}
function legend() {
  if (map.inbound) return;
  const spec = sensitivities(c);
  previewUI();
  if (live) {
    live.controls();
    return;
  }
  if (pulsing) return;
  if (c.move && map.signalVisible && map.view === 'signal' && packet()) {
    const next = packet().trials[nextSend()];
    if (next.snapshot !== frame) {
      $('legend').textContent = 'Queued · sends on the ' + next.snapshot + ' min snapshot';
      return;
    }
  }
  if (map.preview) {
    $('legend').innerHTML =
      [...hopKey(), ['#ff8b84', 'Missed']]
        .map(
          ([color, label]) =>
            '<span><em class="dot" style="background:' +
            (label === 'Missed' && map.preview.trial.truncated ? '#9bacb7' : color) +
            ';box-shadow:none"></em>' +
            (label === 'Missed' && map.preview.trial.truncated ? 'Unresolved' : label) +
            '</span>',
        )
        .join('') +
      (map.heat
        ? '<span class="rf-edge">' + spec.label + ' edge · ' + spec.reference.toFixed(1) + ' dBm</span>'
        : '<span class="rf-edge pending-edge">' + coverageProgress() + '</span>');
    return;
  }
  const threshold = spec.reference;
  const [lo, hi, gradient] =
    map.view === 'signal'
      ? [threshold.toFixed(1) + ' dBm', (threshold + 34).toFixed(1) + '+', '#0c90ca,#1ac093,#7ef05c']
      : map.view === 'terrain'
        ? ['208 m', '238 m', '#194f6e,#6c7a55,#c0a438']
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
function hopHint(n) {
  $('hopVal').textContent = n;
  $('hopHint').textContent =
    n === 0
      ? 'Direct only · simulation test'
      : n > buildOf(c).maxHops
        ? 'Hypothetical · EF27 caps the network at 3'
        : n === 3
          ? 'Default · up to three relays per path'
          : 'Up to ' + n + ' relay' + (n === 1 ? '' : 's') + ' per path';
  $('hopHint').classList.toggle('gap', n > buildOf(c).maxHops);
}
function controls() {
  $('presetHint').textContent = saved.error ? 'Storage unavailable' : 'Save & load';
  const sc = scenarios[c.scene],
    solo = c.scene === 'solo',
    n = distribution(c);
  $('sceneName').textContent = 'Crowd & radios';
  $('summary').textContent = c.users + ' nodes · ' + c.beacons + ' beacon' + (c.beacons === 1 ? '' : 's');
  $('time').textContent = sc.time;
  if ($('layer-structures')) $('layer-structures').parentElement.hidden = !c.structures;
  $('peopleVal').textContent = fmt(c.attendees);
  $('usersVal').textContent = fmt(c.users);
  pressed('#scenes button', document.querySelector('[data-scene="' + c.scene + '"]'));
  $('stageRow').hidden = solo;
  $('focusRow').hidden = !solo;
  $('focus').value = c.focus;
  $('stage').value = c.stage;
  $('stageVal').textContent = c.stage + '%';
  $('beacons').value = c.beacons;
  $('beaconVal').textContent = c.beacons;
  $('splits').innerHTML = solo
    ? '<span><b>' + (c.users - 1) + '</b>at stage · <b>1</b>at Camp AC</span>'
    : ['Ranch', 'Sherwood', 'Tripolee', c.structures ? 'Center Stage' : 'Carousel', 'Observatory', 'Honeycomb', 'Artique']
        .map((v, i) => (n[i] ? '<span><b>' + n[i] + '</b>' + v + '</span>' : ''))
        .join('');
  if (base?.nodes.some((p) => !p.beacon && p.moved))
    $('splits').innerHTML = '<span>Manual placements · Edit distribution</span>';
  $('power').value = c.power;
  $('powerVal').textContent = c.power + ' dBm';
  $('preset').value = c.preset;
  $('firmware').value = c.firmware;
  $('firmwareHint').textContent = sharingSummary(c);
  $('hops').value = c.hops;
  hopHint(c.hops);
  $('placeCamp').disabled = c.beacons >= 20 || !latest;
  document.querySelectorAll('#panel input[type=range]').forEach(track);
  if (base) $('sourceText').textContent = radioName(source);
  $('friendText').textContent =
    friend >= 0 ? radioName(friend) : group.length ? 'Group of ' + (group.length + 1) : 'Everyone';
  $('modeName').textContent = dm ? 'Direct' : group.length ? 'Group chat' : 'Broadcast';
  inboundMode(!!map.inbound, friend >= 0, group);
  map.friend = friend;
  map.audience = audience();
  legend();
}
// Keep only in-flight loads here. Once transferred, path bundles belong to
// the worker. The browser can reuse the compressed HTTP response on a revisit.
const downloads = new Map();
function optionalPath(name) {
  if (!downloads.has(name))
    downloads.set(
      name,
      load(name + '.bin')
        .catch(() => null)
        .finally(() => downloads.delete(name)),
    );
  return downloads.get(name);
}
let paths, pathRequest, onTiming;
function startWorker() {
  const instance = new Worker('./engine.mjs', { type: 'module' });
  worker = instance;
  instance.onmessageerror = instance.onerror = (error) => {
    if (instance !== worker) return;
    worker.terminate();
    worker = null;
    if (quickComparison?.version === version) dialog.close();
    if (onTiming) {
      onTiming(null);
      onTiming = null;
      return;
    }
    loadFailure('The radio simulator couldn’t start.', error);
  };
  instance.onmessage = (event) => {
    if (instance !== worker) return;
    const d = event.data;
    // A saturated channel can keep a message queued for a long time.
    // Superseding the experiment must also cancel its remaining events.
    if (d.following && instance.next?.id === version) {
      const { timing } = instance.next;
      instance.terminate();
      worker = null;
      dispatch(timing);
      return;
    }
    if (instance.busy === d.id && (d.direct || d.timing || d.error)) {
      instance.busy = null;
      const next = instance.next;
      instance.next = null;
      if (next?.id === version) return dispatch(next.timing);
    }
    receive(event);
  };
}
const previousTraffic = trafficHistory();
function dispatch(timing = false) {
  const id = version;
  calculate(id, timing).catch((error) => {
    if (id === version) loadFailure('Couldn’t start the radio calculation.', error);
  });
}
async function calculate(id, timing) {
  // An optional download accelerates the RF matrix. Never block the map
  // behind it or post a job from an earlier edit after the await.
  if (pathRequest) {
    await pathRequest;
    if (id !== version) return;
  }
  if (live && !timing && !live.continuous) {
    const prior = previousTraffic.get(packetConfig(), base, source, frame);
    if (prior) {
      // Stop an outstanding job on a different geometry. A later edit
      // must never inherit the wrong worker path cache.
      if (worker?.busy != null && worker.geo !== geo) {
        worker?.terminate();
        worker = null;
      }
      // Restore just the poses for the display worker. The full packet
      // simulation and link matrices may still belong to a different run.
      // Do not change worker.geo or transfer ownership of the cached crowd.
      if (!worker) {
        startWorker();
        worker.postMessage({ id, prepare: true, buffer, fine, paths, c });
      }
      if (worker.geo !== geo || worker.motionLength !== prior.motion.length) {
        worker.displayVersion = id;
        const displayFrames = [{ nodes: base.nodes, people: base.people }, ...prior.motion];
        worker.postMessage({ id, key: geo, c, displayFrames });
      }
      queueMicrotask(() => receive({ data: prior, versionId: id, cached: true }));
      return;
    }
  }
  // One in-flight simulation and at most one pending edit. Keep expensive
  // geometry when presets change rapidly and skip superseded simulations.
  // The new run still starts at t=0 with a new event queue.
  if (worker?.busy != null && worker.geo === geo && worker.busy !== id) {
    worker.next = { id, timing };
    return;
  }
  if (!site) return;
  if (!worker || (worker.busy != null && worker.geo !== geo)) {
    worker?.terminate();
    startWorker();
    worker.postMessage({ id, prepare: true, buffer, fine, paths, c });
  }

  // Matching geometry and source are verified by the worker before reuse.
  const instance = worker;
  const directory = pathsDirectory();
  const pathSet = directory + (base.pathSet ?? (c.scene === 'night' ? 'paths' : 'afternoon'));
  const extraKey = c.users === defaults.users && c.seed === defaults.seed && pathSet !== startupPaths
    ? pathSet : undefined;
  let extraCache, walkCache, cacheKey, extensions;
  if (extraKey && worker.extraKey !== extraKey) extraCache = await optionalPath(extraKey);
  if (c.seed === defaults.seed && (c.scene === 'night' || c.scene === 'day')) {
    const gradual = c.move && c.turnover && base.departingStage == null;
    const kind = gradual
      ? c.scene === 'day' ? 'daygradual' : 'gradual'
      : c.scene === 'day' ? 'daywalk' : base.departingStage === 0 ? 'exit' : c.users === 800 ? 'growth' : 'walk';
    const longWalk = (gradual || kind.endsWith('walk')) && loadMinutes(c) === 10;
    const cacheName = directory + (longWalk ? kind + '10' : kind);
    if (c.move && (c.users === defaults.users || kind === 'growth') && worker.walk !== cacheName) {
      cacheKey = cacheName;
      const indices = kind === 'growth' ? [1, 2, 3, 4, 0] : Array.from({ length: longWalk ? 10 : 4 }, (_, i) => i + 1);
      walkCache = await Promise.all(indices.map((i) => optionalPath(directory + kind + '-' + i)));
    } else if (!c.move && kind === 'growth' && worker.walk !== directory + 'growth' && worker.walk !== directory + 'static800') {
      cacheKey = directory + 'static800';
      walkCache = [null, null, null, null, await optionalPath(directory + 'growth-0')];
    } else if (
      c.users === 1000 &&
      [500, 800].includes(worker.users) &&
      kind === 'walk' &&
      c.crowdSeed === defaults.crowdSeed &&
      !base.nodes.some((p) => !p.beacon && p.moved)
    ) {
      // Fetch only the new rows when using a standard 1,000-radio shortcut.
      // The worker still checks the full signature and can trace any misses.
      const from = worker.users;
      extensions = await Promise.all(
        Array.from({ length: c.move && worker.moving ? 5 : 1 }, (_, i) =>
          optionalPath(directory + 'extend-' + from + '-' + i),
        ),
      );
    }
  }
  if (id !== version || worker !== instance) return;
  const transfer = [extraCache, ...(walkCache ?? []), ...(extensions ?? [])].filter(Boolean);
  worker.postMessage(
    {
      id,
      c: packetConfig(),
      source,
      friend,
      dm,
      frame,
      key: geo,
      base: worker.geo === geo ? null : base,
      isolated,
      live: !!live,
      continuous: !!live?.continuous,
      extraKey,
      extraCache,
      walkCache,
      extensions,
      timing,
    },
    transfer,
  );
  if (walkCache) worker.walk = cacheKey;
  if (extraKey) worker.extraKey = extraKey;
  worker.geo = geo;
  worker.users = c.users;
  worker.moving = c.move;
  worker.motionLength = c.move ? loadMinutes(c) : 0;
  worker.busy = id;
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
  $('swap').disabled = friend < 0 && !latest;
  $('caseUpdate').hidden = !isScenario();
  $('caseUpdate').disabled = !packet();
  $('caseUpdate').textContent = packet() ? (previousCase ? 'Play changes' : 'Replay') : 'Computing…';
  // These controls replace the entire conversation. The scenario sheet
  // keeps just the controls that can preserve both ends of the message.
  $('panel').classList.toggle('comparing', isScenario());
  $('leaveStory').hidden = !isScenario();
  $('optimizeCamp').disabled = !!live || !latest || !c.beacons;
  $('undoPlacement').hidden = placementUndo?.geo !== geo;
  $('undoPlacement').disabled = !!live;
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
  $('outcome').lastChild.textContent = isScenario() ? 'Review' : 'Delivery';
  const beacon = map.signalVisible && !!base?.nodes[source]?.beacon;
  $('moveBeacon').hidden = $('checkBeacon').hidden = !beacon || hasMessage;
  $('checkBeacon').disabled = $('campReport').disabled = !latest || !c.beacons;
  $('senderHint').hidden = hasMessage && !!latest;
  $('playAgain').querySelector('span').textContent = story ? 'Replay scenario' : 'Replay';
  $('senderHint').textContent = !map.signalVisible
    ? 'Tap a radio to see its signal'
    : latest
      ? friend >= 0 && map.preview
        ? reachLabel(map.preview, friend)
        : shown.nodes[source].name + (beacon ? '' : ' · ' + c.preset)
      : 'Computing radio paths…';
  document.body.classList.toggle('playing', pulsing);
  if (pulsing) {
    const labels = [...hopKey(), ['#ff8b84', 'Missed']];
    if (group.length) labels.push(['#ff9bcb', 'Friends']);
    $('legend').innerHTML =
      (isScenario() ? '<span id="heardSignal">Listening…</span>' : '') +
      '<div class="wave-key">' + labels.map(
        ([color, label]) =>
          `<span><em class="dot" style="background:${color};box-shadow:none"></em>${label}</span>`,
      ).join('') + '</div>';
  } else legend();
}
function run(reset = false, play = false, compare = null, restoring = false) {
  endIncoming(false);
  // Freeze the request time even if a queue moves TX into a later waypoint.
  if (!restoring && !live) {
    // Match the warm channel used in scenarios, including a walking
    // surge at 120 s. Keep the displayed RF snapshot at request time.
    manualSendAt = 130;
    if (!story && !isolated) frame = c.move ? 2 : 0;
    else if (isScenario()) frame = c.move ? Math.round(scenarioAt / 60) : 0;
    else if (!c.move) frame = 0;
  }
  // A changed ad hoc setup creates a fresh experiment. Its first trial
  // is a preview, never a message the user has already sent.
  if (!play && !story && !restoring) {
    trial = 0;
    hasMessage = false;
  }
  map.waveWindow.reset();
  version++;
  previousCase = compare;
  onTiming = null;
  intent = '';
  mapPicker = null;
  latest = null;
  stopPulse();
  if (!base || !site) return;
  if (!live) saved.remember(c, base);
  autoplay = play;
  live?.wait();
  updateStress(c, null);
  updateMap(reset);
  editorState();
  $('metrics').disabled = true;
  $('pulse').disabled = $('path').disabled = $('placeCamp').disabled = true;
  if (!live) status(c.move ? 'Computing the crowd movement…' : 'Calculating reach from ' + radioName(source) + '…');
  dispatch();
}
function closeReplay() {
  if (!story) return stopPulse();
  dismiss();
  // Keep live traffic edits. A walk forced by the scenario itself is
  // temporary, as is its staged message.
  const keepPair = scenarioAt == null && friend >= 0;
  isolated = beforeStory?.isolated ?? false;
  c.chatSize = Math.min(c.chatSize, c.users);
  c.move = beforeStory?.move ?? c.move;
  c.turnover = beforeStory?.turnover ?? c.turnover;
  leaveRanchMode();
  clearStory();
  frame = trial = 0;
  map.target = -1;
  if (!keepPair) {
    friend = -1;
    dm = false;
  }
  hasMessage = false;
  group = [];
  geo++;
  run();
}
function clearStory() {
  if (story) {
    beforeStory = openingView = quickComparison = undefined;
    const url = new URL(location.href);
    if (url.searchParams.has('scenario')) {
      url.searchParams.delete('scenario');
      url.searchParams.delete('series');
      history.replaceState(history.state, '', url);
    }
  }
  scenarioAt = undefined;
  story = '';
  c.probeText = '';
}
function leaveRanchMode() {
  if (base?.departingStage == null) return;
  delete base.departingStage;
  c.departureShare = 0;
  if (!live && story === 'exit') clearStory();
  geo++;
}
function populate({ groupSize = 0, initialSource = 0, quiet = false, camp = campLayout(base), action } = {}) {
  map.signalVisible = true;
  c.departureShare = 0;
  isolated = quiet;
  source = initialSource;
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
  restoreCamp(base, site, camp);
  if (c.scene === 'day') base.pathSet = 'afternoon';
  if (action) saved.remember(c, base, action);
  run(true);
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
    c: packetConfig(),
    source,
    friend,
    dm,
    isolated,
    frame,
    audience: audience(),
    ...data,
  });
}
let placementUndo;
function changePlacement(places, undo = false) {
  const before = isScenario() ? baseline() : null;
  const poles = base.nodes.slice(c.users);
  placementUndo = undo ? null : { geo: geo + 1, places: poles.map((p) => ({ ...p })) };
  // Change coordinates only. Pole heights, radio IDs and the selected
  // sender and audience stay with their slots for the matched comparison.
  places.forEach(({ x, y, name, moved }, i) => {
    const p = poles[i];
    if (x === p.x && y === p.y) return;
    Object.assign(p, { x, y, name });
    if (!undo || moved) p.moved = true;
    else delete p.moved;
  });
  geo++;
  run(false, false, before);
}
function optimizeCamp() {
  if (!latest || !c.beacons || live) return;
  const snapshot = version;
  // A paused walk may have reached a later waypoint than the original
  // send. Match both the coverage calculation and preview to that frame.
  replay?.pause();
  const at = map.animation?.waypoint ?? frame;
  showPlacement({
    open,
    request,
    dialog,
    c,
    dm,
    isolated,
    frame: at,
    source,
    friend,
    nodes: at === frame ? shown.nodes : movement(base, c, at * 60).nodes,
    festival: map.festival,
    apply(places) {
      if (snapshot !== version) return;
      frame = at;
      changePlacement(places);
      if (!isScenario()) map.fit();
    },
  });
}
let reopenBeacon;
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
    adjustHeight: (id, height) => {
      const p = base.nodes[id];
      if (height === c.mast) delete p.radioHeight;
      else p.radioHeight = height;
      reopenBeacon = id;
      geo++;
      run();
      open('Camp coverage', '<p>Updating paths at ' + height + ' m…</p>');
    },
    move: relocateMode,
    settings: advanced,
    send: (id) => {
      dialog.close();
      dismiss();
      setSource(id);
      group = [];
      friend = -1;
      dm = false;
      isolated = false;
      trial = nextInFrame(0);
      hasMessage = true;
      run(false, true);
    },
  });
}
function receive({ data: d, versionId, cached }) {
  if ((versionId ?? d.id) !== version) return;
  if (d.quietComparison || d.comparisonError) {
    const label = $('quietResult');
    if (label && dialog.open) {
      if (d.error) label.textContent = 'Quiet test unavailable';
      else {
        const counts = d.quietComparison;
        const quietHits = counts.filter(tx => tx >= 0).length;
        label.textContent = 'Quiet test · ' + quietHits + '/' + counts.length + ' received';
      }
    }
    return;
  }
  if (d.streamError) {
    live?.pause();
    status('Live simulation stopped. ' + d.error, 8000);
    return;
  }
  if (d.samples) {
    live?.accept(d.samples);
    return;
  }
  if (d.grid) {
    map.waveWindow.save(d);
    map.refreshField(d);
    return;
  }
  if (d.timing || (d.error && onTiming)) {
    onTiming?.(d.timing ?? null);
    onTiming = null;
    return;
  }
  if (d.networkReport) {
    latest.result = d.networkReport;
    if (dialog.open && $('reportWait')) metrics();
    return;
  }
  if (d.check && map.inbound) {
    if (d.check !== checkId || !showRow) return;
    if (d.error) {
      endIncoming();
      status(d.error, 5000);
    } else if (d.done) showRow = null;
    else showRow(d.row);
    return;
  }
  if (d.check) {
    if (d.check !== checkId || !showRow || !$('checkStatus')) return;
    if (d.done || d.error) {
      showRow = null;
      $('checkStatus').textContent = d.error || 'Comparison complete';
    } else $('checkStatus').textContent = showRow(d.row);
    return;
  }
  if (d.error) {
    if (quickComparison?.version === version) dialog.close();
    if (dialog.open && $('reportWait')) $('reportWait').textContent = d.error;
    stopPulse();
    if (live) live.progress(d.error);
    else if (!latest) loadFailure('Couldn’t calculate radio paths.', d.error);
    else status(d.error);
    return;
  }
  if (d.following) {
    const g = d.groupProgress;
    if (g) {
      const count = g.hits + '/' + g.targets + ' received';
      status(count + ' · ' + Math.floor(d.following / 60) + ' min simulated · Following relays…');
    } else status('Following queued messages and replies · ' + Math.floor(d.following / 60) + ' min simulated');
    return;
  }
  if (d.step) {
    const msg = 'Walking · map snapshot ' + d.step + ' / ' + d.total;
    if (live) live.progress(msg);
    else status(msg);
    return;
  }
  if (d.heatProgress && !d.heatReady) {
    if (latest && !live) {
      map.appendCoverage(d.heatProgress);
      const label = $('legend').querySelector('.pending-edge');
      if (label && !pulsing) label.textContent = coverageProgress();
    }
    return;
  }
  if (d.heatReady) {
    if (latest) {
      map.setHeat(d.heatReady);
      if (!pulsing && !live) legend();
    }
    return;
  }
  if (d.fields) {
    if (!pulsing || trial !== d.trial) return;
    const current = packet().trials[trial];
    if (replay) {
      fields = d.fields;
      map.seek(current, fields, replay.time, audience(), !!story, replay.overview);
      return;
    }
    startReplay(current, d.fields);
    return;
  }
  // Pages may briefly serve an older worker under the same URL. Never
  // present a simultaneous stage exit as Gradual or invent listener totals.
  const load = d.traffic?.load;
  if ((d.direct && c.move && c.turnover && base.departingStage == null && !d.gradual) ||
      (load && !(load.initialSample ?? load.initial)?.airSum)) {
    const message = 'Simulator update in progress. Reload the page for the latest radio model.';
    if (live) live.progress(message);
    else loadFailure(message);
    return;
  }
  latest = d;
  if (!live && !autoplay) trial = nextInFrame(trial);
  $('pulse').disabled = $('path').disabled = false;
  $('placeCamp').disabled = c.beacons >= 20;
  map.setResult(d);
  if (live && d.traffic) {
    if (!cached && !live.continuous) previousTraffic.save(packetConfig(), base, source, frame, d);
    live.ready(d.traffic, d.motion);
  }
  updateStress(c, d.traffic ?? d.result);
  $('metrics').disabled = false;
  document.dispatchEvent(new Event('forest-ready'));
  editorState();
  if (!intent && !pulsing) status();
  if (openingLink?.version === version && map.preview && !dialog.open && !intent) {
    const id = openingLink.id;
    openingLink = undefined;
    inspectRadio(id);
  }
  if (quickComparison?.version === version && dialog.open && $('caseCompare') && isScenario()) {
    const { addedBeacons, compareFirmware } = quickComparison;
    currentReview().comparedBeacons = addedBeacons;
    quickComparison = undefined;
    // Keep both builds' delivery and final TX times together. Replay
    // still shows every transmission and removal from the new run.
    if (compareFirmware) reviewScenario();
    else {
      dialog.close();
      pulse();
    }
  }
  if (reopenBeacon != null) {
    const id = reopenBeacon;
    reopenBeacon = null;
    if (dialog.open && base.nodes[id]?.beacon) campReport(id);
  }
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
  pulsing = false;
  status();
  editorState();
}
// Both bars use request time, even when queue delays or the two playback
// speeds differ. Exclude beacons so adding a pole can't inflate user reach.
function showReach(readout, comparison, time) {
  if (!readout.classList.contains('paired-reach')) {
    readout.className = 'paired-reach';
    readout.innerHTML =
      '<strong>Handhelds<small>' +
      (comparison.grouped ? 'By hop' : 'So far') +
      '</small><small>Full run</small></strong>' +
      [beforeColor, currentColor]
        .map(
          (color) =>
            `<span style="--run:${color}"><span><em></em><span></span></span><b></b><small></small><i></i></span>`,
        )
        .join('');
    for (const [i, label] of comparison.labels.entries()) {
      const row = readout.children[i + 1];
      const run = comparison.runs[i];
      row.querySelector('em + span').textContent = (i ? 'Now' : 'Before') + (label ? ' · ' + label : '');
      row.querySelector('small').textContent = run.times.length;
      row.style.setProperty('--total', (100 * run.times.length) / Math.max(1, run.total) + '%');
    }
  }
  const label = readout.querySelector('strong small');
  const title = comparison.grouped ? 'By hop' : 'So far';
  if (label.textContent !== title) label.textContent = title;
  for (const [i, run] of comparison.runs.entries()) {
    const row = readout.children[i + 1];
    const count = through(run.times, Math.min(time, run.cutoff));
    const value = (time > run.cutoff ? '≥' : '') + count;
    if (row.lastValue === value) continue;
    row.lastValue = value;
    row.querySelector('b').textContent = value;
    row.querySelector('i').style.transform = 'scaleX(' + count / Math.max(1, run.total) + ')';
  }
}
function startReplay(current, data) {
  fields = data;
  status();
  const targets = audience();
  const title =
    journeys.find((j) => j[0] === story)?.[2] || radioName(source) + ' → ' + $('friendText').textContent;
  const single = isScenario();
  const comparison =
    single && previousCase?.signal && previousCase.key === story
      ? compareReach(
          previousCase,
          handheldReach(current, base.nodes, c.users, source),
          base.nodes,
          currentReview().changes,
        )
      : null;
  const review = () => {
    if (single && !dialog.open && !intent) reviewScenario();
  };
  replay = createReplay($('replay'), {
    trial: current,
    scenario: !!story,
    story,
    review: single,
    group: friend < 0 && group.length > 0,
    onFinish: review,
    nodes: shown.nodes,
    users: c.users,
    source,
    audience: targets,
    radioName,
    friend,
    hops: c.hops,
    comparison,
    title: single
      ? scenarioTitle(story)
      : packet().trials.length === 1
        ? title
        : title + ' · ' + (trial + 1) + '/' + packet().trials.length,
    onReach: (count, beacons, time, paired, step) => {
      const readout = $('heardSignal');
      if (!readout) return;
      if (paired) return showReach(readout, paired, time);
      if (readout.className) readout.className = '';
      const label =
        step?.index === -1
          ? 'Ready to send'
          : count === 1
            ? '1 radio heard the signal'
            : count + ' radios heard the signal';
      const text = beacons
        ? count - beacons + ' handhelds + ' + beacons + (beacons === 1 ? ' beacon' : ' beacons')
        : label;
      if (readout.textContent !== text) readout.textContent = text;
    },
    onSeek: (time, overview, settle) => map.seek(current, fields, time, targets, !!story, overview, settle),
    onDetails: single ? review : () => details(),
    onClose: closeReplay,
  });
  // Don't move the camera if the user panned or zoomed during calculation.
  if (openingView?.version === version && replay.overview) {
    const { cx, cy, zoom } = openingView;
    if (map.cx === cx && map.cy === cy && map.zoom === zoom) map.fitPair(current, fields, replay.duration);
    openingView = undefined;
  }
  if (jumpTime != null) {
    replay.seek(jumpTime, jumpIndex);
  } else if (!dialog.open && !intent) {
    if (single && !replay.duration) review();
    else replay.play();
  }
  jumpTime = jumpIndex = undefined;
}
function pulse(next = trial, at, eventIndex) {
  if (!packet()) return;
  map.signalVisible = true;
  dismiss();
  if (pulsing && next === trial && replay) {
    if (at == null) replay.restart();
    else replay.seek(at, eventIndex);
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
  map.seek(current, null, 0, audience(), !!story);
  if (!current.events.length && !isScenario()) return startReplay(current, null);
  status('Preparing transmission…');
  worker.postMessage({ id: version, c, pulse: true, trial, source, frame, isolated });
}
function chooseMap(type, text, picker = null) {
  endIncoming();
  dialog.close();
  dismiss();
  stopPulse();
  intent = type;
  mapPicker = picker;
  $('mapPickPrompt').textContent = text;
  $('mapPick').classList.toggle('choosing-recipient', type === 'recipient');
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
  map.signalVisible = true;
  if (friend === id) friend = source;
  group = changeSpeaker(group, source, id, c.users);
  source = id;
  clearStory();
  map.target = -1;
}
function editAudience() {
  if (!base || live) return;
  stopPulse();
  dismiss();
  compose({
    users: c.users,
    nodes: shown.nodes,
    source,
    friend,
    dm,
    routing: c.routing,
    broadcastAck: c.broadcastAck,
    group,
    seed: groupSeed,
    isolated,
    radioName,
    icons,
    open,
    chooseOnMap: (picker) => {
      map.signalVisible = true;
      map.view = 'signal';
      pressed('#views button', $('views').children[0]);
      chooseMap('recipient', picker.text, picker);
    },
    apply: (choice) => {
      dialog.close();
      const same =
        isolated === choice.isolated &&
        friend === choice.friend &&
        dm === choice.dm &&
        (c.routing ?? 'auto') === choice.routing &&
        !!c.broadcastAck === choice.broadcastAck &&
        group.join() === choice.group.join();
      if (same) return;
      clearStory();
      trial = nextInFrame(0);
      ({ friend, dm, group, seed: groupSeed, isolated } = choice);
      c.routing = choice.routing;
      c.broadcastAck = choice.broadcastAck;
      map.target = -1;
      map.signalVisible = true;
      hasMessage = false;
      run();
    },
  });
}
function nextSend() {
  return hasMessage ? nextInFrame((trial + 1) % packet().trials.length) : trial;
}
function nextInFrame(index) {
  const list = packet()?.trials;
  return list ? trialForSnapshot(list, index, frame) : index;
}
function stories() {
  picker({ open, icons, start: startStory });
}
function currentReview() {
  if (!latest.review) {
    latest.review = reviewResult({
      key: story,
      c,
      trial: packet().trials[trial],
      nodes: shown.nodes,
      source,
      friend,
      group,
      dm,
    });
    caseHistory.unshift(latest.review);
    caseHistory.length = Math.min(caseHistory.length, 12);
  }
  return latest.review;
}
function reviewScenario() {
  if (!isScenario() || !packet()) return;
  const r = currentReview();
  // A settings comparison can open directly into Review. Show the
  // delivery paths for that run instead of the idle signal preview.
  if (!pulsing) pulse(trial, 'end');
  showReview({
    r,
    prior: previousCase,
    history: caseHistory,
    open,
    replay: () => {
      dialog.close();
      pulse();
    },
    inspect: () => details(),
    choose: stories,
    compare: (patch) => {
      const compareFirmware = !!patch.firmware;
      const button = $(compareFirmware ? 'caseFirmware' : 'caseCompare');
      if (compareFirmware) patch = firmwarePatch(c, patch.firmware);
      button.textContent = 'Testing…';
      for (const el of $('body').querySelectorAll('button')) el.disabled = true;
      $('body').querySelector('.case-review').setAttribute('aria-busy', 'true');
      const addedBeacons = patch.beacons > c.beacons;
      map.restoreReview();
      changeSettings(patch);
      quickComparison = { version, addedBeacons, compareFirmware };
    },
    adjust: () => {
      dialog.close();
      sheet(true);
      $('controls').scrollTop = 0;
      $('preset').focus({ preventScroll: true });
    },
  });
  if (matchMedia('(max-width: 700px)').matches) {
    const available = dialog.getBoundingClientRect().top - map.overlay.getBoundingClientRect().top;
    map.frameReview(packet().trials[trial], available);
  }
}
// Keep the last reviewed result as the baseline through successive edits.
// A user can move several sliders before the first worker job returns.
function baseline() {
  if (previousCase && !latest?.review) return previousCase;
  if (!isScenario() || !packet()) return null;
  return { ...currentReview(), signal: handheldReach(packet().trials[trial], base.nodes, c.users, source) };
}
// A settings edit keeps the same physical sender and audience, even when
// adding handhelds moves the beacon indices. Only removing the selected
// beacon itself needs a new sender and a camera reset.
function resizeRadios(patch) {
  ({ source, friend, group } = resizeScenario(base, c, patch, site, source, friend, group));
  const removedSender = source < 0;
  if (removedSender) {
    source = base.nodes.findIndex((p, id) => !p.beacon && id !== friend && !group.includes(id));
    if (source < 0) source = group.pop();
  }
  if (friend < 0) dm = false;
  map.target = -1;
  geo++;
  return removedSender;
}
function changeSettings(changes) {
  const before = isScenario() ? baseline() : null;
  const patch = { ...c, ...changes };
  const resized = patch.users !== c.users || patch.beacons !== c.beacons;
  const refit = resized && resizeRadios(patch);
  Object.assign(c, patch);
  c.chatSize = Math.min(c.chatSize, c.users);
  trial = 0;
  run(refit, false, before);
}
function startStory(key, series = new URLSearchParams(location.search).get('series') === '8') {
  c.chatSize = Math.min(c.chatSize, c.users);
  beforeStory ??= { isolated, move: c.move, turnover: c.turnover };
  openingView = quickComparison = undefined;
  // The short Ranch exit begins at t=0. Other stories sample the same
  // request time ten seconds into the optional meetup surge.
  scenarioAt = series ? undefined : key === 'exit' ? 10 : 130;
  isolated = false;
  map.signalVisible = true;
  story = key;
  const scene = setup(storyConfig({ ...c, turnover: beforeStory.turnover }, beforeStory.move), story, site);
  restoreCamp(scene.base, site, campLayout(base));
  Object.assign(c, scene.config);
  saved.remember(c, scene.base, 'scenario');
  if (!series) c.probeText = scenarioMessage(key, c);
  ({ base, source, friend, dm } = scene);
  if (key === 'back40') base.pathSet = key;
  group = story === 'group' ? groupMembers(c.users, source, 5, ++groupSeed) : scene.group;
  trial = series && story === 'turnover' ? 4 : 0;
  hasMessage = true;
  frame = story === 'turnover' ? 2 : 0;
  geo++;
  map.target = -1;
  dialog.close();
  dismiss();
  map.view = 'signal';
  pressed('#views button', $('views').children[0]);
  run(true, true);
  if ((!series && audience().length) || ['lane', 'rows', 'cars'].includes(story)) map.fitPair();
  if (!series && audience().length) openingView = { version, cx: map.cx, cy: map.cy, zoom: map.zoom };
}
function rows(values) {
  return values
    .map(([name, v]) => '<div class="data"><span>' + name + '</span><b>' + v + '</b></div>')
    .join('');
}
function metrics() {
  if (!latest) return;
  if (!latest.result) {
    open(
      'Network & battery report',
      '<p id="reportWait" role="status">Simulating four minutes of competing traffic…</p>',
    );
    worker.postMessage({ id: version, metrics: true, c: packetConfig(), source, friend, dm });
    return;
  }
  const r = latest.result,
    m = modem(c),
    hardware = receivers(c);
  open(
    'Network & battery report',
    (isolated
      ? '<p><strong>With traffic</strong> · This report runs a separate test with background traffic. The map stays on Propagation only.</p>'
      : '') +
      '<p>After a minute of warm-up, the four-minute run includes ' +
      r.probes +
      ' ' +
      (dm ? 'direct message' : group.length ? 'private group broadcast' : 'public broadcast') +
      (r.probes === 1 ? '' : 's') +
      ' from ' +
      radioName(source) +
      '. RF reception counts other handhelds that demodulated each packet, including those without the key.</p>' +
      rows([
        ['Firmware', buildOf(c).label],
        ['Position sharing', sharingSummary(c)],
        [
          'Direct RF reach · current snapshot',
          pct(
            (100 * latest.direct.slice(0, c.users).filter((level, i) => level >= hardware.levels[i]).length) /
              (c.users - Number(source < c.users)),
          ),
        ],
        ['RF reception · all handhelds', pct(r.mesh)],
        ...(group.length ? [['Group members reached', pct(groupReach(r, group, friend))]] : []),
        [
          c.mixedTraffic
            ? 'Public and group delivery'
            : c.chatSize
              ? 'Background group delivery'
              : 'Background broadcast delivery',
          pct(r.text),
        ],
        ...(friend >= 0 ? [[radioName(friend) + ' received', r.delivered + ' / ' + r.probes]] : []),
        ...(dm ? [['Test ACKs returned', r.confirmed + ' / ' + r.probes]] : []),
        ['Channel busy · median / p95', pct(r.busy) + ' / ' + pct(r.busy95)],
        ['Background DMs received / requested', r.dmHits + ' / ' + r.dm],
        ['Background ACKs returned', r.ack],
        ['Position requests after load check / due', r.sentPos + ' / ' + r.offeredPos],
        ['Held by polite gate', r.gated],
        ['Position starts by 4:00', r.positionStartsInWindow],
        ['Position starts by 5:00', r.onAirPos],
        ['Queued fixes replaced by fresher positions', r.stalePositions],
        ['Shared fixes reaching camp', c.beacons ? pct(r.positions) : 'No beacons'],
        ['Distinct shared GPS senders heard at camp', r.heardOrigins + ' / ' + r.publicOrigins],
        ['On-air transmissions', fmt(r.attempts)],
        ['Relays', fmt(r.relays)],
        ['Carrier-sense deferrals', fmt(r.deferrals)],
        ['Queue rejects and evictions by 5:00', fmt(r.queueDrops)],
        ...(r.oldCount
          ? [[r.oldCount + ' × T1000-E · sensitivity', hardware.t1000.toFixed(1) + ' dBm']]
          : []),
        ...(r.newCount ? [[r.newCount + ' × X1 · sensitivity', hardware.x1.toFixed(1) + ' dBm']] : []),
        ...(c.beacons ? [['Camp receiver estimate', hardware.camp.toFixed(1) + ' dBm']] : []),
        ['Text airtime · ' + probeSize(c, dm) + ' B', Math.round(m.air(probeSize(c, dm)) * 1000) + ' ms'],
        [
          'Position airtime · ' + positionFrame(c.positionProfile) + ' B',
          Math.round(m.air(positionFrame(c.positionProfile)) * 1000) + ' ms',
        ],
        ['Parked vehicles', fmt(site.parking.count)],
      ]) +
      '<p class="sub">Battery and busy time cover four minutes. Queue drops and position starts include one extra minute. For requests made in the first four minutes, background deliveries include arrivals up to ' + r.backgroundThrough + ' s from the start of the run. The selected message has its own complete record in Delivery.</p>' +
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
    <p>Tap a radio or choose one below. To drag a gold camp beacon, select it first.</p>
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
      if (source !== n || !map.signalVisible) {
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
    config: packetConfig(),
    nodes: shown.nodes,
    radioName,
    isolated,
    open,
    focus,
    lossAt,
    nodesAt: (snapshot) => (snapshot === frame ? shown.nodes : movement(base, c, snapshot * 60).nodes),
    check: (i, selected) => {
      const t = packet().trials[i];
      const moment = t.snapshot === frame ? shown : movement(base, c, t.snapshot * 60);
      showChecks({
        open,
        request,
        c: packetConfig(),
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
      replay && !replay.guided && replay.time < replay.duration
        ? { time: replay.time, index: trial, status: currentStatus }
        : null,
    locate: (id, i) => {
      dialog.close();
      const selected = packet().trials[i];
      // A removal can be the final event even after every transmitter stopped.
      const end = trialEnd(selected);
      pulse(i, end);
      map.spotlight = id;
      const minute =
        isScenario() && c.move
          ? Math.min(loadMinutes(c), Math.round((selected.at + end) / 60))
          : (selected.events.at(-1)?.snapshot ?? frame);
      map.locate(id, minute === frame ? shown.nodes : movement(base, c, minute * 60).nodes);
    },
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
      trial = reply && !Number.isFinite(packetConfig().probeAt) ? (i + 1) % 8 : 0;
      run(false, reply);
    },
  });
}
// This is a trace of one completed simulation, never an inferred shortest
// path. Each hop points to the exact copy that its receiver decoded.
function packetEvidence(preview, legs, id) {
  const t = preview.trial;
  const mode = isolated ? 'Propagation only' : 'With traffic';
  const label = 'Test ' + (preview.testIndex + 1) + ' of ' + packet().probes;
  const stamp = (s) => (s < 1 ? Math.round(s * 1000) + ' ms' : s.toFixed(2) + ' s');
  const signal = (dbm) => (Number.isFinite(dbm) ? dbm.toFixed(1) + ' dBm' : 'Unknown');
  const sample = t.forward[id];
  const hardware = receivers(c);
  const trace = (path) =>
    path
      .map((leg) => {
        const frame = c.move ? ' · ' + t.events[leg.tx].snapshot + ' min snapshot' : '';
        return (
          '<li>' +
          radioName(leg.from) +
          ' → ' +
          radioName(leg.to) +
          '<small>' +
          stamp(leg.t) +
          ' · ' +
          signal(leg.dbm) +
          ' · ' +
          hardware.model(leg.to) +
          frame +
          '</small></li>'
        );
      })
      .join('');
  const first = t.events.find((e) => !e.wave && !e.reply && !e.receipt);
  const policy = !first
    ? 'The sender never got on air.'
    : first.via >= 0
      ? 'The first send requested ' + radioName(first.via) + ' as the next hop.'
      : 'The first send used flooding. Eligible radios can relay it.';
  const missed =
    Number.isFinite(sample.best) && sample.via >= 0
      ? '<p>Strongest attempt from ' + radioName(sample.via) + ' · ' + signal(sample.best) + '</p><p>' +
        copyEvidence(sample, t.events, radioName) + '</p>'
      : '';
  const ack =
    dm && id === friend && legs.length
      ? t.reply?.length
        ? '<b>ACK returned</b><ol>' + trace(t.reply) + '</ol>'
        : '<p>' + (t.truncated ? 'No ACK by cutoff.' : 'No ACK returned.') + '</p>'
      : '';
  return (
    '<details class="packet-evidence"><summary>Packet trace · ' +
    label +
    '</summary><p>' +
    mode +
    ' · ' +
    policy +
    (t.routing
      ? ' ' +
        t.routing.reason +
        (t.routing.neighborAge != null
          ? ' Last heard directly ' + stamp(t.routing.neighborAge) + ' before this request.'
          : '')
      : '') +
    '</p>' +
    (legs.length
      ? '<p>First decoded copy. Times start at the send request.</p><ol>' + trace(legs) + '</ol>'
      : missed) +
    ack +
    '</details>'
  );
}
function link(id, point, { from = source, snapshot = frame, level, back, preview } = {}) {
  const direct = from === source && snapshot === frame;
  map.target = friend === id || !direct ? -1 : id;
  map.redraw();
  const scene = snapshot === frame ? shown : movement(base, c, snapshot * 60);
  const dest = id >= 0 ? scene.nodes[id] : clearSpot(site, point, 3);
  if (!dest) return status('Choose a point clear of parked vehicles.', 2500);
  const adjusted = id < 0 && point !== dest;
  const origin = scene.nodes[from],
    samples = [];
  const d = pathLoss(
    { ...site, density: scene.density ?? densityOf(scene.people) },
    c,
    origin,
    dest,
    samples,
  );
  const hardware = receivers(c),
    threshold = id < 0 ? hardware.reference : hardware.levels[id],
    margin = d.rssi - threshold;
  const loss = (v) => v.toFixed(1) + ' dB';
  const crowns = canopyStats(site, dest.x, dest.y);
  const steps = preview ? chain(preview, id) : [];
  const sample = preview?.trial.forward[id];
  const legs = preview ? receptionPath(preview.trial, id) : [];
  const context = preview
    ? '<div class="link-brief"><strong>Preview · ' +
      radioName(id) +
      ' · ' +
      reachLabel(preview, id) +
      '</strong><p>' +
      (steps.length ? steps.map(radioName).join(' → ') : explainReason(sample)) +
      (steps.length && dest.beacon ? '<br>' + relayAction(preview.trial, id, radioName) : '') +
      '</p>' +
      packetEvidence(preview, legs, id) +
      '<p class="sub">' +
      (outsideAudience(id) ? 'Encrypted packet only. Heard in ' : 'Received in ') +
      packet().reach[id] +
      ' of ' +
      packet().probes +
      (packet().probes === 1 ? ' simulation.' : ' simulated sends.') +
      ' The graph below shows the direct path only.</p></div>'
    : '';
  open(
    'Link details',
    (back ? '<button class="outline" id="backDelivery">‹ Delivery</button>' : '') +
      context +
      ((preview || back) && !outsideAudience(id)
        ? '<div class="link-actions"><button class="outline" id="linkSettings">Test settings</button>' +
          (c.beacons < 20 ? '<button class="outline" id="linkCamp">Test a camp beacon</button>' : '') +
          '</div>'
        : '') +
      '<p>' +
      radioName(from) +
      ' → ' +
      (id >= 0 ? radioName(id) : adjusted ? 'Map point · moved beside vehicle' : 'Map point') +
      ' · ' +
      Math.round(d.d) +
      ' m · ' +
      d.timeUs.toFixed(2) +
      ' μs flight' +
      (c.move ? ' · ' + snapshot + ' min snapshot' : '') +
      '</p><canvas id="profile" width="850" height="328"></canvas>' +
      '<p class="sub">Green trees · amber vehicles · dashed Fresnel boundary. ' +
      (c.structures ? 'Rose shows estimated 2026 structures. ' : '') +
      (d.blocked
        ? 'The direct ray is blocked. The white dashes trace an equivalent diffraction edge. Its mathematical peak can extend above the chart.'
        : d.canReflect
          ? 'The dashed gold ray is an ideal ground reflection at a mapped surface.'
          : 'The direct ray clears the ground. No supported reflection is shown.') +
      ' Heights exaggerated.</p>' +
      rows([
        ['Median RSSI', d.rssi.toFixed(1) + ' dBm'],
        [hardware.model(id) + ' · sensitivity', threshold.toFixed(1) + ' dBm'],
        ['Direct margin vs. sensitivity', loss(margin)],
        ...(id >= 0
          ? [
              [
                'Return margin · ' + hardware.model(from),
                loss(d.rssi + txPower(c, dest) - txPower(c, origin) - hardware.levels[from]),
              ],
            ]
          : []),
        ['Free-space path loss', loss(d.fs)],
        ['Antenna gain · both ends', loss(d.gain)],
        ['Smooth-ground reference', loss(d.bounce)],
        ['Terrain diffraction', loss(d.terrain)],
        ['Vehicles · ' + d.roofs + ' roof crossings', loss(d.vehicle)],
        ...(c.structures ? [[d.dominant ? 'Structure · ' + d.dominant : 'Structures', loss(d.structure)]] : []),
        ['Vegetation · ' + Math.round(d.canopy) + ' m', loss(d.forest)],
        ['Crowd in path', loss(d.crowd)],
        ['Carriers’ bodies', loss(d.body)],
      ]) +
      (id >= 0 && latest && (direct || level != null)
        ? rows([
            [
              level == null ? 'Modeled direct signal' : 'Signal on this attempt',
              (level ?? latest.direct[id]).toFixed(1) + ' dBm',
            ],
            [
              outsideAudience(id) ? 'Encrypted packets heard' : 'Packets received over mesh',
              packet().reach[id] + ' / ' + packet().probes,
            ],
          ])
        : '') +
      '<p class="sub">Margins compare median signal with the receiver threshold before random shadowing or traffic. The ground term assumes a smooth plane. Roof and woodland losses need field calibration.</p>' +
      '<p class="sub">Within 15 m × 15 m at the receiver, mapped tree crowns cover ' +
      Math.round(100 * crowns.cover) +
      '%' +
      (crowns.cover ? ' with an average height of ' + crowns.height.toFixed(1) + ' m' : '') +
      '.</p>' +
      (direct && id >= 0 && friend !== id && !preview
        ? '<button id="trackFriend" class="accent">Send to ' + radioName(id) + '</button>'
        : '') +
      heightTable({ ...site, density: scene.density ?? densityOf(scene.people) }, c, origin, dest) +
      '<p class="sub">Roof crossings count separate obstructed runs. The model uses roof clearance and diffraction, so a row of cars does not incur a fixed penalty per car. The map uses the median signal. The packet engine adds random shadowing. A negative margin indicates that the median signal is below sensitivity.</p>',
  );
  if ($('backDelivery')) $('backDelivery').onclick = back;
  if ($('linkCamp')) $('linkCamp').onclick = () => startPlacement([id]);
  if ($('linkSettings')) $('linkSettings').onclick = () => study(null, [id]);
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
    Math.max(...samples.map((p) => Math.max(p.ray + p.r, p.earth + Math.max(p.top, p.car, p.screen?.height ?? 0))), d.za, d.zb) + 1;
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
    if (p.screen) {
      ctx.fillStyle = '#e795b7';
      ctx.fillRect(x(p.u), y(p.earth + p.screen.height), Math.max(2, 810 / samples.length + 1),
        (p.screen.height * 280) / (top - bottom));
    }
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

function input(key, label, value = c[key] ?? c.seed) {
  const [min, max, step = 1] = ranges[key] ?? [0, 1000];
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
// The two population buttons should edit just the count that was tapped.
function population(key) {
  if (!isScenario()) return advanced();
  const radios = key === 'users';
  open(
    radios ? 'Mesh nodes' : 'People on site',
    '<form id="casePopulation">' +
      input(key, radios ? 'Handhelds' : 'Attendees') +
      '<button class="accent">Update</button></form>',
  );
  $('casePopulation').onsubmit = (event) => {
    event.preventDefault();
    const count = Number(new FormData(event.target).get(key));
    dialog.close();
    if (count !== c[key]) (radios ? changeSettings : changeCrowd)({ [key]: count });
  };
}
function advanced() {
  const stock = c.firmware === 'stock';
  open(
    'Simulation settings',
    '<form id="tuning"><h3>Population</h3>' +
      input('attendees', 'People on site') +
      input('users', 'Handhelds') +
      '<h3>Radio & propagation</h3>' +
      '<p>We assume 40% clip a radio to a backpack, 40% carry it inside the pack and 20% use clothing pockets. Height and body loss below refer to the clip. Other placements sit lower. Turning toward the stage can shield a radio on your back.</p>' +
      '<label>2026 buildings and vendors<input type="checkbox" name="structures" ' +
      (c.structures ? 'checked' : '') +
      '></label><p class="sub">Test estimated roofs, stages, vendor rows and tents. Uses the 2026 map and aerial photos. Recalculating paths can take longer on a phone.</p>' +
      input('handheld', 'Backpack clip height (m)') +
      input('cardGain', 'Card antenna gain (dBi)') +
      input('wear', 'Clip body loss (dB)') +
      input('crowdSlope', 'Crowd slope (dB · m / person)') +
      input('crowdCap', 'Crowd loss cap (dB)') +
      input('relay', 'Handhelds relaying (%)') +
      input('extraNoise', 'Extra noise floor (dB)') +
      input('shadow', 'Shadowing σ (dB)') +
      input('forest', 'Tree loss multiplier') +
      input('bodies', 'Crowd and body loss multiplier') +
      '<label>Slow walkers in dense crowds<input type="checkbox" name="flowControl" ' +
      (c.flow ? 'checked' : '') +
      '></label>' +
      '<h3>Campgrounds</h3><p>' +
      fmt(site.parking.count) +
      ' parked vehicles. Parking fills from the venue out, with empty spaces at the perimeter. 0% removes vehicle obstructions. Beacons are elevated camp clients modeled on the <a target="_blank" href="https://efmesh.com/docs/camp-nodes.html">PeakMesh High Power recommendation</a>. RAK lists about 24.5 dBm for its current US kit. Higher values are hypothetical. This is output at the antenna connector, not a firmware setting. Changing the overall height replaces individual beacon heights.</p>' +
      input('occupancy', 'Parking filled from venue (%)') +
      input('mast', 'All camp heights above ground (m)') +
      input('beaconPower', 'Camp RF output (dBm)') +
      input('beaconGain', 'Net camp antenna gain (dBi)') +
      input('campBattery', 'Camp battery at 3.7 V (mAh)') +
      input('campIdle', 'Whole camp node listening at 5 V (mA)') +
      input('beaconInterval', 'Camp node info interval (s)') +
      '<h3>Packet load · ' + buildOf(c).label + '</h3>' +
      (stock ? '' : '<label>Event scaling (off for test)<input type="checkbox" name="event" ' +
        (c.eventMode ? 'checked' : '') + '></label>') +
      '<label>Send device telemetry<input type="checkbox" name="telemetry" ' +
      (c.deviceTelemetry ? 'checked' : '') +
      '></label>' +
      input('telemetrySeconds', 'Base telemetry interval (s)') +
      input('packetSize', 'Text frame size (B)') +
      '<details id="messageSettings"><summary>Messages · ' + rateLabel(c) + '</summary>' +
        '<section class="message-controls" aria-label="Routine messages"></section></details>' +
      input('squadShare', 'Active private groups (% of handhelds)') +
      input('privatePositionShare', 'Share precise GPS (% of group users)') +
      '<label>' + (stock ? 'Share on public primary (15 bits)' : 'Share coarse GPS on forest-chat (19 bits)') +
      '<input type="checkbox" name="forestPositions" ' + (c.forestPositions ? 'checked' : '') + '></label>' +
      (stock
        ? '<p class="sub">Stock sends on one channel. The public primary overrides private GPS and enforces minimums of 3,600 s for routine positions and 300 s for smart updates. Both sharing options start off.</p>'
        : '<label>forest-chat before the private channel<input type="checkbox" name="forestFirst" ' +
          (c.forestFirst ? 'checked' : '') + '></label>' +
          '<p class="sub">Groups need a private key to share precise GPS. EF27 checks the first enabled channel for movement between cells, sends on the most precise one and can send a second coarse fix. Event mode enforces a 300 s smart minimum.</p>') +
      input('positionSeconds', 'Base position interval (s)') +
      input('smartTime', 'Smart position minimum (s)') +
      input('smartDistance', 'Movement threshold (m)') +
      (stock ? '' : input('keepalive', 'Forest keepalive (s)')) +
      '<h3>Handheld fleet</h3><p>The default is half magnetic T1000-E and half USB-C MeshTracker X1. This split sets receiver sensitivity and battery use. Both cards share the antenna and TX settings.</p>' +
      input('x1Share', 'MeshTracker X1 share (%)') +
      input('gpsSeconds', 'GPS interval (s, 0 for off)') +
      '<h3>SenseCAP T1000-E</h3>' +
      input('battery', 'Battery (mAh)') +
      input('idle', 'Listening (mA)') +
      input('tx', 'Transmitting (mA)') +
      '<h3>MeshTracker X1</h3>' +
      input('x1Battery', 'Battery (mAh)') +
      input('x1Idle', 'Listening (mA)') +
      input('x1Tx', 'Transmitting (mA)') +
      '<h3>Reproducibility</h3>' +
      input('seed', 'Placement & traffic seed') +
      input('beaconSeed', 'Beacon seed') +
      '<p class="sub">Population edits keep the selected sender and recipients where possible. A new beacon seed moves the camp radios. When a new car covers a radio, the radio shifts beside the car.</p><button class="accent">Apply settings</button></form>',
  );
  const messageDraft = { ...c }, messageEdits = {};
  const editor = $('messageSettings');
  const refreshRate = () => {
    editor.querySelector('summary').textContent = 'Messages · ' + rateLabel(messageDraft);
  };
  const paintMessages = messageControls(editor.querySelector('section'), messageDraft, track, patch => {
    Object.assign(messageDraft, patch);
    Object.assign(messageEdits, patch);
    refreshRate();
  });
  for (const k of ['users', 'squadShare']) {
    const el = $('tuning').elements[k];
    el.oninput = () => {
      if (!el.validity.valid) return;
      messageDraft[k] = el.valueAsNumber;
      refreshRate();
      paintMessages();
    };
  }
  $('tuning').onsubmit = (e) => {
    e.preventDefault();
    const data = new FormData(e.target);
    if (+data.get('tx') < +data.get('idle') || +data.get('x1Tx') < +data.get('x1Idle')) {
      alert('Transmitting current must be at least the listening current.');
      return;
    }
    const flow = data.has('flowControl');
    data.delete('flowControl');
    const structures = data.has('structures');
    data.delete('structures');
    const restore = isScenario();
    const before = restore ? baseline() : null;
    Object.assign(c, messageEdits);
    for (const k of ['forestPositions', 'forestFirst']) {
      c[k] = data.has(k);
      data.delete(k);
    }
    c.deviceTelemetry = data.has('telemetry');
    data.delete('telemetry');
    const change = [...data.keys()].filter((k) => k !== 'event' && Number(data.get(k)) !== (c[k] ?? c.seed));
    if (c.structures !== structures) {
      c.structures = structures;
      geo++;
    }
    if (flow !== c.flow) {
      c.flow = flow;
      geo++;
    }
    if (change.includes('mast')) clearHeights();
    if (change.includes('users')) resizeRadios({ ...c, users: +data.get('users') });
    c.eventMode = !stock && data.has('event');
    for (const [k, v] of data) if (k !== 'event') c[k] = +v;
    c.chatSize = Math.min(c.chatSize, c.users);
    dialog.close();
    sheet(restore);
    updateParking();
    if (change.includes('attendees') || change.includes('seed')) {
      base = redistribute(base, c, site, [source, friend, ...group]);
      geo++;
    }
    if (change.includes('beaconSeed')) {
      base.nodes = base.nodes.slice(0, c.users).concat(generate(c, site).nodes.slice(c.users));
      geo++;
    }
    const geometry = ['handheld', 'mast', 'shadow', 'forest', 'bodies', 'wear',
      'crowdSlope', 'crowdCap', 'cardGain', 'beaconGain', 'occupancy'];
    if (change.some((k) => geometry.includes(k))) geo++;
    run(!restore && source >= c.users && change.includes('beaconSeed'), false, before);
  };
}
function changeCrowd(patch) {
  const before = isScenario() ? baseline() : null;
  Object.assign(c, patch);
  base = redistribute(base, c, site, [source, friend, ...group]);
  geo++;
  run(false, false, before);
}
function adjust() {
  if (c.scene === 'solo')
    return open(
      'Lone camper',
      '<p>This stress test puts one mesh user at the northwest edge of Camp AC and all other radios at the selected stage. The wider festival audience stays distributed across the site. Exit the scenario before selecting a different stage in Crowd layout.</p>',
    );
  open(
    'Node distribution',
    '<p>Choose the percentage of the crowd at stages and camp. The rest explore the venue, paths and gates. Radios follow the same shares.</p><form id="weights">' +
      input('stage', 'Stages (%)') +
      input('camp', 'Campgrounds (%)') +
      '<h3>Stage weights</h3><p>Higher weights draw a larger share of stagegoers. Weights are normalized automatically.</p>' +
      stages.map((s, i) => input('s' + i, s.name, c.split[i])).join('') +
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
    dialog.close();
    if (!isScenario()) dismiss();
    changeCrowd({ stage: +d.get('stage'), camp: +d.get('camp'), split: weights });
  };
}
function clearHeights() {
  for (const p of base.nodes) if (p.beacon) delete p.radioHeight;
}
function startPlacement(scope) {
  if (!packet() || c.beacons >= 20) return;
  map.signalVisible = true;
  if (map.zoom > 1.2) map.fit();
  chooseMap('place', 'Tap inside a gold camp outline to test a new beacon.', { scope });
}
function study(candidate = null, scope) {
  if (!packet()) return;
  experiment({
    open,
    request,
    c: packetConfig(),
    source,
    radioName,
    isolated,
    dm,
    audience: audience(),
    nodes: shown.nodes,
    scope,
    candidate,
    apply: (r) => {
      dialog.close();
      dismiss();
      if (candidate) {
        base.nodes.push({ ...candidate, radioId: c.beacons, radioHeight: r.radioHeight });
        c.beacons++;
        geo++;
      } else {
        c.preset = r.preset;
        c.hops = r.hops;
      }
      run();
    },
  });
}
function endIncoming(redraw = true) {
  if (!map.inbound) return;
  cancelCheck();
  map.inbound = null;
  inboundMode(false, friend >= 0, group);
  if (redraw) {
    editorState();
    map.redraw();
  }
}
function testIncoming() {
  if (!latest || friend >= 0 || pulsing || live) return;
  dismiss();
  map.signalVisible = true;
  map.view = 'signal';
  pressed('#views button', $('views').children[0]);
  map.preview = null;
  map.target = -1;
  const target = source;
  const view = incoming({
    target,
    users: c.users,
    group,
    nodes: shown.nodes,
    radioName,
    dialog,
    map,
    open: (title, html, wide, help) => open(title, html, wide, help, true),
    select(id) {
      endIncoming(false);
      source = id;
      friend = target;
      group = [];
      dm = true;
      isolated = false;
      clearStory();
      trial = 0;
      hasMessage = false;
      run();
    },
  });
  map.inbound = view;
  inboundMode(true, false, group);
  view.render();
  map.redraw();
  request({ inbound: true, senders: group.length ? [...group] : undefined }, view.update);
}
function inspectRadio(id) {
  map.signalVisible = true;
  map.view = 'signal';
  pressed('#views button', $('views').children[0]);
  chooseMap('link', 'Tap another radio for its route or any point for direct signal.');
  if (id != null && id >= 0) focusReach(id);
}
function coverage() {
  if (map.inbound) return map.inbound.report();
  if (!map.preview) return;
  areaReport({
    open,
    preview: map.preview,
    c: packetConfig(),
    nodes: shown.nodes,
    audience: audience(),
    radioName,
    inspect: (id) => {
      inspectRadio(id);
      map.locate(id);
    },
    study,
    place: startPlacement,
    isolated,
    compare: !isolated && !story && !dm ? ids =>
      worker.postMessage({ id: version, c: packetConfig(), source, friend, quietComparison: ids }) : null,
  });
}
function notes() {
  open(
    'Help',
    `
  <details><summary>Firmware · ${buildOf(c).label}</summary>${firmwareGuide(c)}</details>
  <section id="faq">
  <h3>FAQ · Why does that happen?</h3>
  <details><summary>Why can a group of five trigger hundreds of relays?</summary>
  <p>You send one broadcast on a shared private channel. Only the four friends with your key can read it. A nearby Client set to ALL can still forward the encrypted packet. Both firmware builds check a short duplicate history for these copies. A relay without the key remembers 32 eligible packet IDs. Hearing a neighbor repeat one can prevent a new send while leaving its first copy queued. A retry from the original sender can add another copy. After 32 other insertions, the original ID falls out of memory. A late copy with hops left can trigger forwarding again. Radios that can read the message use different duplicate rules.</p>
  <p>Group starts with background traffic. Choose Propagation only for a quiet test. Open Delivery to check each friend. A relay echo can stop retries, but it cannot confirm delivery to the whole group.</p></details>
  <details><summary>Why are radios still sending after delivery?</summary>
  <p>Relays estimate signal quality at each receiver. Weaker signals usually get a shorter random delay. Radios can draw identical slots and collide. The timeline uses individual start times. Steps groups sends by hop. See Delivery → Transmission order for the signal estimate, timer and actual simulated start of each copy. They don’t know which friends already received the broadcast. A kilometer of radio travel takes about 3 microseconds. Sending a whole packet takes much longer. A relay can wait behind higher-priority packets and have its send timer restarted by an incoming packet. Neither firmware queue has a general age limit. Extreme simulated waits depend on the assumed traffic, receiver and channel model. We have not verified those durations on festival radios. The animated wave stretches the flight so you can see it.</p>
  <p>Timeline includes the entire exchange. Tap Last delivery to see when the final successful recipient got a copy, or Last TX to inspect the transmission that finished last. Each hop shows sends and distinct radios. Their counts can differ when the same radio sends again. Late copies can consume airtime even when they reach nobody new.</p>
  <p>The clock measures time since the request. Playback cues the first send. Drag back to zero to see the initial wait. Ticks above the slider are sends. Amber ticks below mark rejected, evicted or cancelled copies. Queued counts copies of this request and its replies. Queue clear marks the last removal if it comes after the final send. Replay defaults to ½×. Choose 1× for simulated real time or Auto to compress the full exchange. Auto can pass several sends in one screen refresh. Open ••• or Delivery → Transmission order to inspect individual packets.</p></details>
  <details><summary>Should a camp beacon use Router Late?</summary>
  <p><a href="https://efmesh.com/docs/camp-nodes.html" target="_blank" rel="noopener">EF Mesh recommends Client</a> for camp nodes unless the organizers coordinate another role. Every simulated camp beacon uses Client with rebroadcast ALL. That makes a packet eligible. Hearing another readable copy can cancel the relay. Open Camp beacons in Delivery to see what happened on your send.</p>
  <p>On stock firmware, Router Late starts with the usual signal-based delay. Hearing a readable relay while its own copy is waiting can move that copy behind ordinary traffic instead of canceling it. Router uses an earlier random window. Either role still needs a usable packet, forwarding hops and channel access.</p>
  <p>The <a href="https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/AdminModule.cpp#L977-L983" target="_blank" rel="noopener">EF27 event build</a> changes both roles to Client when saving device settings. <a href="https://github.com/cuuush/sim/blob/main/BEACONS.md#router-late-at-camp" target="_blank" rel="noopener">See the stock comparison</a>.</p></details>
  <details><summary>Why is airtime high when few people are texting?</summary>
  <p>With 500 handhelds and 65% active group users, Baseline expects 330 new texts per hour across the festival. A single private text or position can prompt many relays. Radios outside the group can forward it without reading it. Hearing a second copy can prevent a new relay while the first stays queued.</p>
  <p>The <a href="https://efmesh.com/docs/recommended-settings.html" target="_blank" rel="noopener">EF Mesh guide</a> turns off GPS on the primary channel and allows it in a squad. The EF27 draft also supports coarse forest-chat updates. The share of people who actually enable private GPS is uncertain.</p>
  <p>In Network load → Settings, try Check-ins. It models 150 short texts per hour, split 10% public, 60% group and 30% DM. These are assumptions. Drag a slider or enter the total. The last percentage you edited stays fixed while the third absorbs changes whenever possible. A custom total stays fixed as you change the radio count. Baseline restores automatic scaling.</p>
  <p>Repeat with Private GPS at 0% and Forest-chat GPS off. Check Sender radio for the airtime mix, then look for waiting messages and drops. At 20% the radio has some headroom. A sustained 50% can delay routine traffic. Neither number predicts delivery on its own. <a href="https://cuuush.github.io/sim/wiki/occupancy.html#what-generates-the-load-at-500-handhelds" target="_blank" rel="noopener">See the 500-radio tests</a>.</p></details>
  <details><summary>How can the map show a route so quickly?</summary>
  <p>The simulator reuses signal losses between radios when the terrain, crowd and radio positions match. It then simulates the packet timing, including channel waits, overlapping transmissions and relay decisions. The highlighted path follows the first copy that reached the receiver in that trial. Real radios don’t know the whole route in advance.</p></details>
  <details><summary>Why do some radios at Ranch miss the same broadcast?</summary>
  <p>A radio can follow one packet at a time. It can miss a strong copy while locked onto a different packet or transmitting. Competing signals can also prevent a lock or corrupt a packet. A nearby radio may have a clear channel or receive a different relay. Local airtime alone cannot tell you which happened.</p>
  <p>Tap the reach pie for the strongest missed copy per radio. Pick an area, open the radio’s link profile and expand Packet trace to see the failed copies and any competing transmission. After playback, look in Delivery → Signal evidence. The shaded area estimates signal strength. A radio lights up only after decoding a complete packet.</p></details>
  <details><summary>Why does a message sometimes miss Sherwood Forest?</summary>
  <p>Trees and people weaken the direct signal. A nearby relay might bridge the gap on one send and be busy or miss the packet on another. Try the same group with Propagation only, then with background traffic. Open Delivery to check who received it. A radio outside your group can forward an encrypted copy without reading it.</p></details>
  <details><summary>What do the hop numbers mean?</summary>
  <p>Direct is the sender. A 1 marks the first relay on a path. A 2 marks the next relay. “52 sent” counts all sends at that depth. The radio count underneath counts each sender once. One tap in Steps groups those transmissions together, even if their actual times overlap other hops. The heard count also includes radios that cannot read the message.</p></details>
  <details><summary>How can fewer hops reach more people?</summary>
  <p>A higher limit gives distant radios more chances to hear a copy. It also gives more radios permission to transmit. Extra traffic can block or delay the only copy that would reach a friend. Compare several sends at the same locations before choosing a setting.</p></details>
  <details><summary>Why does my DM take a different route back?</summary>
  <p>A DM can flood when the sender has no usable next hop. An acknowledgment (ACK) needs its own return path. A weak reply, a collision or a busy receiver can lose the ACK even after delivery. The simulator knows what happened at both ends. Your phone would only know what came back.</p></details>
  <details><summary>Why can I hear a beacon that can’t hear me?</summary>
  <p>Height can clear cars and people in both directions. Transmit power and receiver sensitivity can differ. The map edge is a signal estimate. A radio inside it may already be receiving another packet. A beacon can also run out of hops or cancel a public relay after hearing a duplicate. Tap a radio for the evidence.</p></details>
  </section>
  <h3>Test a connection</h3>
  <p>Tap a radio, then tap the two arrows between From and Everyone or Group. Each other handheld in that audience tries a separate DM to the selected radio. By area shows deliveries and acknowledgments. Tap a sender to see its route or open a new DM. Tap the arrows again to return to the broadcast.</p>
  <p>Radio-to-radio calculations finish first. The map then samples 44,100 points outward from the sender. The bright edge shows which points were just calculated. The percentage tracks calculation progress. This sweep is separate from the packet clock. The thin line follows the sweep, then marks where the direct signal falls below receiver sensitivity. Cached maps can appear immediately. Tap the reach count for a comparison with the same broadcast on a quiet channel.</p>
  <p>Tap a radio to choose the sender. Tap the recipient button for Everyone, Group or Direct. With Direct, tap a receiver on the map to see the route. Transmit sends immediately. Group messages use one encrypted broadcast. The model assumes each group has set its own private key. Other clients can forward the packet. Tap empty ground to clear the signal. Tap a radio to bring it back.</p>
  <p>The simulator tests links between radios first. Preview shows the path of the first copy to arrive in the next simulated send. The sender only chooses a next hop if it has evidence for one. Open Link details → Packet trace to see the simulated time and signal at each hop, including a return ACK if one arrived.</p>
  <p>The colored area is drawn separately. It estimates the median direct signal at points 12 m apart for a typical backpack radio. The blue edge uses T1000-E sensitivity, or X1 if every handheld is an X1. Link details uses the selected receiver in each direction. Green shading is stronger. A receiver can miss inside this line or hear outside it. A red × marks one or more nearby misses. Zoom in to separate them.</p>
  <p>Open Camp beacons in Reach by area or Delivery for each beacon’s decision on that send. Client mode with rebroadcast ALL lets beacons relay eligible packets. A beacon can hear another copy while it waits and cancel its own transmission. A packet with no hops left stops there.</p>
  <p>Tap the pie chart for reach by area on the next send. Replay repeats the last send. Link details traces the first copy a receiver decoded and shows terrain, trees, cars and signal strength. A relay forwards a copy. Three relay hops allow up to four radio links. A direct message also requests an acknowledgment.</p>
  <details><summary>How direct messages find a route</summary>
  <p>Choose Direct and tap the receiver. Tap Direct again to adjust routing. Both radios must already have each other’s public keys in this test. Automatic selects a next hop from earlier evidence. Without a usable next hop, the message can flood through eligible relays. Other radios can forward an encrypted DM without reading its contents. Public and private group broadcasts always use flooding.</p>
  <p>Each radio starts with an empty neighbor list. It learns who is nearby from readable packets. A next hop needs a unique matching neighbor last heard directly within two hours. A person may have moved since then. A final retry can flood if a directed send fails.</p>
  <p>With Test eight send times, the eight sends form one sequence. Only evidence available before a send can guide it. Changing the setup resets route memory. Forget between sends clears that memory for each DM. Traceroute first tries one readable request and reply before the sequence. These comparisons happen in the simulator. They do not change your firmware.</p>
  <p>Direct requests an acknowledgment (ACK). The ACK confirms that the recipient’s radio decoded the message. Only a reply from the person tells you they read it. Overhearing a relay confirms only that another radio forwarded a copy. Open the radio details to see the first routing choice and what the radios learned.</p></details>
  <details><summary>Why do the two airtime readings differ?</summary>
  <p>The chart shows Radio est., an estimate of the selected listener’s channel utilization in six 10-second buckets. Detectable counts all signal time above sensitivity in the last minute, including overlapping packets that never synchronize. A bad payload can count. A lost header does not. Most clients hold routine updates at 25%. A remote report may miss the busiest periods.</p>
  <p>Tap the area status in Network load for local busy time, overlapping transmissions and the relay share. In Live, open Sender radio to see what this radio actually logged. In long sessions both models can reduce hops for routine reports after an hour of history. Texts and DMs keep the selected budget. <a href="https://cuuush.github.io/sim/wiki/channel-use.html" target="_blank" rel="noopener">See the airtime audit</a>.</p></details>
  <h3>Plan the network</h3><p><a href="https://cuuush.github.io/sim/wiki/" target="_blank" rel="noopener">Open the research wiki ↗</a> for channel utilization, camp tests and firmware experiments.</p><p><a href="./study.html" target="_blank" rel="noopener">Compare festival-wide test results ↗</a> for private chat, modem settings and camp locations.</p>
  <p>Network load starts with mixed traffic. Android and Apple clients can request another attempt if they hear no relay echo. Switch Phone app retries off in Settings to repeat the single-attempt study. Under Results, open “How much does radio timing matter?” to compare two receive timer models with identical crowd movement and text demand.</p>
  <p>Use the reach chart or link details to test modem and hop settings. The <a href="https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/userPrefs.ef27.jsonc#L8-L11" target="_blank">EF27 draft</a> limits forwarding to three hops. Stock 2.8.4 allows up to seven. Zero tests direct coverage. A real phone requesting an ACK with zero hops can use the configured hop limit. Four through seven in EF27 model a hypothetical build. A preset change applies to every radio.</p>
  <p>Select a gold beacon before dragging it. Move beacon also lets you tap a new camp position. Camp coverage checks both directions and tests an outage. Use Test a location to compare three mounting heights before adding a beacon. Changing the overall camp height overrides individual heights.</p>
  <details><summary>Playback and traffic</summary>
  <p>Saved presets stores named setups in this browser. The main map also remembers edits after refresh. Shared examples keep their starting values. You can save a named preset from one.</p>
  <p>Optimize placement searches camp sites for the current crowd and radio heights. Compare direct two-way reach, actual simulated deliveries and airtime before applying. Undo placement lasts until the layout changes or you reload.</p>
  <p>The timeline and Transmission order cover the whole run. Tap a hop to highlight links. Open ••• to step through transmissions. Pause or seek inside a transmission to see its sampled signal area. The white ring marks the selected transmitter. Choose 1× for real time. Steps shows each hop together across the full run, followed by any replies. Review shows the outcome of the entire send. Use Settings and Play changes to compare. Peach marks handhelds reached only in the earlier run. Mint marks those reached only in the new run.</p>
  <p>The sweep stretches radio flight over the packet airtime. Brighter areas estimate stronger signals. The crest follows usable samples. Shading between samples is interpolated. The simulation checks reception separately at each radio. Other traffic can delay or block the message.</p>
  <p>Network load colors each wave by message type. A double arrow marks a relay, which keeps the original color. ACK includes receipts. Other includes telemetry and node announcements. In a single message replay, wave color shows the transmitting hop. Direct starts each attempt, including an ACK on its return path.</p><p>On a phone, tap the radio count to change the load preset. Tap the local reading to collapse or expand the chart. A regular send tests one message with background traffic in a repeatable experiment. To send through the active queues and interference, select your radio and audience on the map, open Network load → Live and tap Send. Live edits carry over to the map and scenarios. Timed tests stay separate unless you choose Use for map and Live. The map reruns the background traffic from a fresh queue. It requests a single send at 2:10, ten seconds after a configured surge begins. The Ranch exit starts ten seconds into its own rush. Propagation only silences background traffic. The same packet engine runs continuously after one minute of warm-up. Changing settings starts a new run. Walks and text surges happen once. Routine traffic continues. Timed test adds a scrubber and results for comparing settings. Gray shows the rest of that test.</p><p>Blue tracks new packet requests per second across the network, including automatic updates. 100% is the busiest second in the visible window. Compare the actual requests per second between runs. TX counts transmissions that started, including relays and retries. A single request can generate many transmissions.</p><p>Airtime charts the selected listener’s radio estimate. Detectable measures all signals above sensitivity over the last minute. At 80%, they occupied 48 seconds. Overlaps count once even if neither packet was readable. The nine passive listeners never transmit. Open the area status and expand Sender radio to compare your own meter, first copies, repeats, queued relays and cancellations. The radio estimate counts completed receptions and estimated bad frames after lock in six 10-second buckets. It can miss energy that kept the air busy. It is an approximation of local firmware telemetry. During walks, listener paths update every 15 seconds and links between radios update every minute.</p><p>Queue map shows packets waiting per radio within 150 m. Pink rings mark recent queue drops. Drops counts local queue losses over the trailing minute. Tap the area status for the split between originals and relays. A dropped relay copy can still reach its destination another way.</p></details>
  <details><summary>Why can other radios report less activity?</summary>
  <p>Ordinary clients hold routine telemetry when their meter reaches 25%. Reports heard over the air therefore favor quieter radios and times. The connected radio can keep reporting locally. A meter above 20% alone does not mean texts fail. Check actual waits, drops and deliveries.</p>
  <p>An ordinary client normally cancels a queued readable relay after hearing a duplicate on a busy channel. A radio without the group key checks a separate 32-packet history. It can ignore the second copy yet still forward its queued first copy. The older firmware in the field trial checked duplicates before decoding, which can produce different results.</p></details>
  <details><summary>Map layers and assumptions</summary>
  <p>Tap the folded map on the right to choose Signal, Crowd density or Terrain and switch between the festival map and aerial imagery. The stacked layers button toggles labels, vehicles, radios, people, camps, trees, 2 m contours and relay paths. These display choices leave the radio model unchanged.</p>
  <h3>Snapshot assumptions</h3>
  <p>The <a target="_blank" href="https://edmidentity.com/2025/06/16/electric-forest-2025-set-times-essential-info/">2025 map</a> was aligned by hand to <a target="_blank" href="https://www.usgs.gov/media/images/tnmcorps-naip-imagery-layer">USDA NAIP imagery</a>. The <a target="_blank" href="https://www.usgs.gov/3d-elevation-program">USGS 3DEP</a> grid comes from the Oceana project, surveyed in April 2017. The 1.5 m tree layer combines high returns with September 2022 aerial color and near-infrared imagery. Switch to Aerial to inspect it. Trees may have grown or been cleared since then. Stage footprints, paths, attendance, radios and beacons are estimates. A 5 ft scale does not imply survey accuracy.</p>
  <p>The <a target="_blank" href="https://edmidentity.com/2026/06/22/electric-forest-2026-set-times-essential-info-and-maps/">2026 venue, camp and food guides</a> and aerial imagery inform 247 estimated structures. We placed eight adjacent booths at each of 17 vendor and food markers. The guide shows locations, while counts and dimensions per row are assumptions. Center Stage uses the earlier Carousel area. Orange food counters, white trucks, stage equipment and buildings shield signals more than open tents. Zoom in to see service gaps. Actual stall positions, truck locations and materials are unknown. Use Advanced → 2026 buildings and vendors to remove these obstructions from the calculation.</p>
  <p>Afternoon assumes one in five people in the paths and gates category explore under the trees in Sherwood Forest. Peak night places 90% of the crowd at seven stages, with the largest groups at Ranch, Sherwood and Tripolee. Tap the split to change it. Lone camper isolates one radio while the non-radio crowd stays dispersed. Random camp clients relay and send occasional node information.</p>
  <p><b>Network load → Gradual</b> spreads departures out. Each stagegoer has a 20% chance to start a walk at a random time in 15 minutes. About 13% start in the ten minutes modeled. With a burst, about 5% start in four minutes. Live traffic continues with the final positions. These are scenario assumptions.</p>
  <p><b>Network load → Sets end</b> models ten minutes after sets end. Ranch heads toward Sherwood, Sherwood toward Tripolee and Tripolee toward Ranch. Campers, people already on paths and manually placed radios stay put. In Ranch lets out, only the Ranch crowd leaves.</p>

  <p>Vehicles use the <a target="_blank" href="https://electricforest.com/passes/">current 12 × 35 ft plots</a> on the 2025 layout. Paired rows share an estimated 5.5 m aisle. Zoom into GA camping to see cars and RVs. In Advanced, set parking occupancy to zero to compare the same radio locations without vehicle roofs.</p>
  </details><details><summary>Radio model and limitations</summary>
  <p>915 MHz smooth-ground two-ray propagation, terrain and roof diffraction, woodland attenuation and adjustable crowd and body losses. A radio wave crosses 1 km in 3.34 μs. The highlight stretches an outward sweep over packet airtime so you can follow the transmission. It cannot show physical wave travel at this timescale. Radio markers change on actual simulated decode or send events, with shadowing and packet overlaps included. Ground interference is included in the link budget.</p>
  <p>The selected model is ${buildOf(c).label}. The app runs on your device without radio or firmware access. Verify the predictions with measurements before adopting settings.</p>
  <p>Packet airtime follows the selected modem settings. All presets use a 915 MHz reference. The two cards use boosted chip sensitivity estimates. Values between published T1000-E chip settings are interpolated. Camp sensitivity uses a noise model. These are estimates before field calibration.</p>
  <p>A receiver needs five consecutive usable preamble symbols. Each overlapping signal adds to the interference, even below sensitivity. This model needs a 6 dB lead over their combined power. If interference corrupts the header the model releases the receiver at the header boundary. After a valid header it waits for the full packet, including a failed payload. Crowd locations, parked cars and body losses are estimates.</p>
  </details><button class="outline" id="save">Download scenario and results</button>`,
  );
  $('save').onclick = () => {
    const a = document.createElement('a');
    const object = {
      config: packetConfig(),
      firmwareRevision: buildOf(c).ref,
      source,
      friend,
      dm,
      frame,
      trial,
      group,
      groupSeed,
      story,
      nodes: base.nodes,
      results: latest?.result ?? null,
      isolated,
      propagationOnly: latest?.quiet,
      traffic: latest?.traffic,
    };
    a.href = URL.createObjectURL(scenarioBlob(object));
    a.download = 'forest-mesh-' + c.seed + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
}
const loadSelection = () => ({ source, friend, dm, group, frame });
function exitTraffic() {
  if (!live) return;
  live.destroy();
  previousTraffic.clear();
  live = null;
  const original = loadVisit.restore();
  loadVisit = null;
  ({ base, source, friend, dm, group, frame, trial, hasMessage, manualSendAt } = original);
  map.target = original.changed ? -1 : original.target;
  // Invalidate any in-flight work, including a paused timed result.
  geo++;
  if (original.changed) {
    // A committed profile can replace a scripted departure. Drop the old
    // scenario title and send time only after restoring the chosen draft.
    const replaced = (story === 'exit' && base.departingStage == null) ||
      (story === 'turnover' && (!c.move || c.turnover));
    if (replaced) clearStory();
    else if (original.walkChanged && beforeStory) Object.assign(beforeStory, { move: c.move, turnover: c.turnover });
    trial = 0;
    hasMessage = false;
    run(false, false, replaced ? null : original.previousCase);
  } else {
    if (placementUndo?.geo === original.geo) placementUndo.geo = geo;
    run(false, false, original.previousCase, true);
  }
}
function wire() {
  dialog.addEventListener('close', () => {
    if (!dialog.open) {
      cancelCheck();
      map.restoreReview();
      quickComparison = undefined;
    }
  });
  icons();
  $('dialogHelp').onclick = () => showGuide($('dialogGuide').hidden);
  $('guideBack').onclick = () => showGuide(false);
  dialog.addEventListener('cancel', (event) => {
    if (!$('dialogGuide').hidden) {
      event.preventDefault();
      showGuide(false);
    }
  });
  const closeDialog = () => ($('dialogGuide').hidden ? dialog.close() : showGuide(false));
  $('close').onclick = closeDialog;
  dialog.onclick = (e) => {
    const r = dialog.getBoundingClientRect();
    if (
      e.target === dialog &&
      (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
    )
      closeDialog();
  };
  $('loadTest').onclick = () => {
    if (live) return exitTraffic();
    if (map.preview) map.preview.focus = -1;
    dismiss();
    stopPulse();
    intent = '';
    mapPicker = null;
    $('tip').hidden = true;
    loadVisit = loadSession(c, base, {
      ...loadSelection(), geo, target: map.target, trial, hasMessage, manualSendAt, previousCase,
    });
    base = loadVisit.base;
    map.target = -1;
    live = trafficMode({
      map,
      c,
      base,
      applyTimed() {
        loadVisit.commit(loadSelection());
        saved.remember(c, base);
        exitTraffic();
      },
      switchMode(continuous) {
        ({ source, friend, dm, group, frame } = loadVisit.select(continuous, loadSelection()));
        geo++;
        run();
      },
      track,
      open,
      exit: exitTraffic,
      pull: (pull, inject) => worker.postMessage({ id: version, pull, inject }),
      sender: () => radioName(source) + ' → ' + (dm ? radioName(friend) : group.length ? 'Group' : 'Everyone'),
      checkTiming(complete) {
        onTiming = complete;
        dispatch(true);
      },
      apply: (patch) => {
        if (patch.users != null || patch.beacons != null)
          resizeRadios({ ...c, ...patch });
        if (patch.mast != null) {
          clearHeights();
          geo++;
        }
        if (patch.move !== undefined) leaveRanchMode();
        if ((patch.move !== undefined && c.move !== patch.move) ||
            (patch.turnover !== undefined && c.turnover !== patch.turnover)) {
          geo++;
          frame = 0;
          trial = 0;
        }
        Object.assign(c, patch);
        frame = c.move ? Math.min(frame, loadMinutes(c)) : 0;
        c.chatSize = Math.min(c.chatSize, c.users);
        if (live.continuous) {
          loadVisit.commit(loadSelection());
          saved.remember(c, base);
        }
        run();
      },
    });
    run();
  };
  $('stories').onclick = () => {
    exitTraffic();
    stories();
  };
  $('outcome').onclick = () => (isScenario() ? reviewScenario() : details());
  $('playAgain').onclick = () => pulse();
  $('cancelPick').onclick = cancelPick;
  document.addEventListener('keydown', (event) => {
    if (!dialog.open && event.key === 'Escape') {
      if (!$('mapbox').hidden || !$('layerbox').hidden) {
        const button = $('mapbox').hidden ? $('layers') : $('basemap');
        mapMenu();
        button.focus();
      } else if (live) exitTraffic();
      else if (map.inbound) endIncoming();
      else if (intent) cancelPick();
      else if (pulsing || story) closeReplay();
      else dismiss();
    }
  });
  $('layers').onclick = () => mapMenu('layers');
  $('basemap').onclick = () => mapMenu('basemap');
  for (const b of $('mapStyles').children)
    b.onclick = () => {
      map.style = b.dataset.style;
      pressed('#mapStyles button', b);
      mapMenu();
      map.redraw();
    };
  $('notes').onclick = notes;
  $('metrics').onclick = metrics;
  $('reachCard').onclick = coverage;
  $('placeCamp').onclick = () => startPlacement();
  $('optimizeCamp').onclick = optimizeCamp;
  $('undoPlacement').onclick = () => {
    if (placementUndo?.geo === geo && !live) changePlacement(placementUndo.places, true);
  };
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
    if (!site) return;
    open(
      'Reset simulation?',
      '<p>Restore the starting crowd, radios and settings? This clears your placements, traffic history and current replay. Saved presets stay on this device.</p><div class="link-actions"><button class="outline" id="keepSetup">Cancel</button><button id="confirmReset" class="accent">Reset simulation</button></div>',
    );
    $('keepSetup').onclick = () => dialog.close();
    $('confirmReset').onclick = () => {
      dialog.close();
      exitTraffic();
      caseHistory.length = 0;
      Object.assign(c, freshDefaults());
      delete c.beaconSeed;
      updateParking();
      Object.keys(map.layers).forEach((k) => {
        map.layers[k] = true;
        $('layer-' + k).checked = true;
      });
      if (map.style !== 'festival') $('mapStyles').children[0].click();
      dismiss();
      $('views').children[0].click();
      populate({ camp: null, action: 'reset' });
    };
  };
  $('users').onclick = () => population('users');
  $('people').onclick = () => population('attendees');
  $('advanced').onclick = advanced;
  $('savedPresets').onclick = () =>
    showPresets(saved, c, base, open, ({ settings, camp }) => {
      dialog.close();
      exitTraffic();
      Object.assign(c, { firmware: 'ef27', otherFirmware: null }, buildOf({ firmware: settings.firmware }).defaults, settings);
      updateParking();
      populate({ camp: camp ?? null, action: 'load' });
      sheet(true);
    });
  $('moveBeacon').onclick = () => relocateMode(source);
  $('campReport').onclick = $('checkBeacon').onclick = () => campReport();
  $('sender').onclick = $('select').onclick = () => pick(false);
  $('recipient').onclick = editAudience;
  $('swap').onclick = () => {
    if (map.inbound) return endIncoming();
    if (friend < 0) return testIncoming();
    if (friend >= 0) {
      [source, friend] = [friend, source];
      map.signalVisible = true;
      map.view = 'signal';
      pressed('#views button', $('views').children[0]);
      clearStory();
      trial = 0;
      map.target = -1;
      run();
    }
  };
  $('pulse').onclick = () => {
    if (!packet()) return;
    pulse(nextSend());
  };
  $('path').onclick = () => {
    if (friend >= 0) return link(friend, null, { preview: map.preview });
    inspectRadio();
  };
  $('preset').innerHTML = Object.keys(presets)
    .map((p) => '<option>' + p + '</option>')
    .join('');
  $('preset').onchange = (e) => changeSettings({ preset: e.target.value });
  $('firmware').innerHTML = firmwareOptions(c);
  $('firmware').onchange = (e) => changeSettings(firmwarePatch(c, e.target.value));
  $('firmwareHelp').onclick = () => open('Firmware models', firmwareGuide(c));
  $('caseUpdate').onclick = () => {
    dismiss();
    pulse();
  };
  $('leaveStory').onclick = closeReplay;
  $('focus').innerHTML = stages
    .slice(0, 3)
    .map((s, i) => '<option value="' + i + '">' + s.name + '</option>')
    .join('');
  $('focus').onchange = (e) => {
    c.focus = +e.target.value;
    populate();
  };
  $('distribution').onclick = adjust;
  $('hops').oninput = (e) => {
    track(e.target);
    hopHint(+e.target.value);
  };
  $('hops').onchange = (e) => changeSettings({ hops: +e.target.value });
  for (const b of $('scenes').children)
    b.onclick = () => {
      const scene = b.dataset.scene,
        s = scenarios[scene];
      Object.assign(c, { scene, stage: s.stage, camp: s.camp, split: [...s.split], move: beforeStory?.move ?? c.move,
        turnover: beforeStory?.turnover ?? c.turnover });
      populate();
      dismiss();
    };
  for (const b of $('views').children)
    b.onclick = () => {
      endIncoming();
      if (intent) cancelPick();
      mapMenu();
      if (b.dataset.v === 'signal') map.signalVisible = true;
      map.view = b.dataset.v;
      pressed('#views button', b);
      map.redraw();
      legend();
    };
  for (const [k, v] of Object.entries({
    labels: 'Venue labels',
    cars: 'Vehicles',
    structures: 'Buildings & vendors',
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
        changeCrowd({ stage: next, camp: Math.round((100 - next) * share) });
      } else changeSettings({ [k]: next });
    };
  }
  $('shuffle').onclick = () => {
    c.seed = (c.seed % 9999999) + 1;
    c.beaconSeed = c.seed;
    populate({ groupSize: group.length ? group.length + 1 : 0, camp: null });
    dismiss();
  };
  $('reroll').onclick = () => {
    const before = isScenario() ? baseline() : null;
    c.beaconSeed = ((c.beaconSeed ?? c.seed) % 9999999) + 1;
    base.nodes = base.nodes.slice(0, c.users).concat(generate(c, site).nodes.slice(c.users));
    geo++;
    run(!isScenario() && source >= c.users, false, before);
    if (!isScenario()) dismiss();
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
async function init() {
  status('Loading terrain and trees…');
  // A blocked worker must not prevent viewing the map or retrying startup.
  try {
    startWorker();
  } catch (error) {
    console.error('Could not start radio worker', error);
  }
  const grids = Promise.all([
    load('site.bin', { onRetry: () => status('Retrying terrain download…') }),
    load('canopy.bin', { onRetry: () => status('Retrying tree data…') }),
  ]);
  // Decode concurrently with the mandatory grids, and prepare the worker
  // as soon as its inputs are available. A missing cache triggers full RF.
  pathRequest = Promise.all([grids, load(startupPaths + '.bin')])
    .then(([[ground, canopy], cache]) => {
      paths = cache;
      pathRequest = null;
      worker?.postMessage({ id: version, prepare: true, buffer: ground, fine: canopy, paths, c });
    })
    .catch((error) => {
      pathRequest = null;
      worker?.terminate();
      worker = null;
      console.error('Could not prepare radio worker', error);
    });
  wire();
  controls();
  $('loadTest').disabled = $('stories').disabled = $('panel').inert = $('editor').inert = true;
  $('pulse').disabled = $('metrics').disabled = true;
  [buffer, fine] = await grids;
  site = readSite(buffer, fine);
  updateParking();
  map.setSite(site);
  const params = new URLSearchParams(location.search);
  const entry = params.get('scenario');
  if (journeys.some(([id]) => id === entry)) startStory(entry);
  else {
    // Optional one-based handheld numbers open a reproducible broadcast
    // preview. Inspecting the other end doesn't turn it into a DM.
    const handheld = (key) => {
      const number = Number(params.get(key));
      return Number.isInteger(number) && number > 0 && number <= c.users ? number - 1 : null;
    };
    const from = handheld('source') ?? 0;
    const to = handheld('inspect');
    populate({ initialSource: from, camp: saved.current?.camp, quiet: params.get('quiet') === '1' });
    if (to != null && to !== from) openingLink = { version, id: to };
  }
  $('loadTest').disabled = $('stories').disabled = $('panel').inert = $('editor').inert = false;
}
init().catch((error) => loadFailure('Couldn’t open the festival map.', error));
