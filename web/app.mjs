import { mainFloorAt } from './venue-crowd.mjs';
import { isSetMotion, wearerAt } from './set-motion.mjs';
import { wikiLinks } from './wiki.mjs';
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
import { applyCarry } from './growth.mjs';
import { editCarry } from './carry-controls.mjs';
import { messageControls } from './message-controls.mjs';
import { rateLabel } from './traffic-mix.mjs';
import { scenarioBlob } from './export.mjs';
import { loadMinutes, movementKeys, setPattern } from './load-controls.mjs';
import { explainReason } from './network.mjs';
import { showCamp, showChecks, heightTable } from './checks.mjs';
import { groupReach } from './pulse.mjs';
import { positionFrame, probeSize } from './frames.mjs';
import { areaReport, experiment, reachCard, relayAction } from './decisions.mjs';
import { siteCandidate } from './planning.mjs';
import { showPlacement } from './placement-view.mjs';
import { canopyStats } from './trees.mjs';
import { broadcastPreview, chain, label as hopLabel, trialForSnapshot } from './preview.mjs';
import { channelKeys } from './forwarding.mjs';
import { squadPeers } from './squads.mjs';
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
  webDefaults as night,
  stages,
  clearParking,
  clearSpot,
} from './scene.mjs';
import { presets, readSite, densityOf, modem, pathLoss, radioAtPose, txPower } from './rf.mjs';
import { MapView } from './map.mjs';
import { setup, journeys, relocate } from './journeys.mjs';
import { campAt } from './camping.mjs';
import { ranges, campLayout, restoreCamp, settingsStore, showPresets } from './settings.mjs';
import { buildOf, firmwareLabel, firmwareGuide, experimentGuide, firmwareOptions, firmwarePatch, sharingSummary } from './firmware.mjs';

const $ = (id) => document.getElementById(id),
  dialog = $('dialog');
const fmt = (n) => n.toLocaleString('en-US'),
  pct = (n) => (n == null ? '—' : n.toFixed(1) + '%');
const defaults = { ...night, scene: 'day', ...scenarios.day };
const linkParams = new URLSearchParams(location.search);
const saved = settingsStore(linkParams);
const freshDefaults = () => ({ ...defaults, split: [...defaults.split] });
function restoreSettings(settings) {
  return { ...freshDefaults(), ...(settings?.move && !settings.setMotion && { setMotion: 'all' }), ...settings };
}
// A page visit starts at the original crowd, before any live departures.
// Keep the user's walking recipe for Walk and restore named tests explicitly.
const c = { ...restoreSettings(saved.current?.settings), move: false };
// Preserve the original radio IDs and locations in published night examples.
if ((linkParams.has('source') || linkParams.has('inspect')) && linkParams.get('scene') !== 'day')
  Object.assign(c, night, { split: [...night.split] });
if (Object.hasOwn(presets, linkParams.get('preset'))) c.preset = linkParams.get('preset');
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
  dragSelection = null,
  frame = 0,
  intent = '',
  timer,
  latest,
  pulsing = false;
let live,
  loadVisit,
  loadRun,
  currentForecast,
  loadId = 0,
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
  const floor = c.venue2026 && mainFloorAt(p);
  if (floor) return floor;
  const stage = stages.find((s, i) => {
    if (c.venue2026 && i < 3) return false;
    const x = p.x - s.x, y = p.y - s.y, a = Math.cos(s.angle), b = Math.sin(s.angle);
    return Math.hypot((a * x + b * y) / s.rx, (a * y - b * x) / s.ry) < 1;
  });
  return stage?.name || campAt(p.x, p.y) || 'Manual placement';
}
function placeName(p) {
  return c.structures ? p.name.replace('Carousel Club', 'Center Stage') : p.name;
}
const map = new MapView({
  dismiss,
  placement: () => (intent === 'place' ? -2 : intent === 'move' ? movingId : -1),
  selectingReceiver: () => intent === 'recipient',
  canDrag: (id) => !intent && !pulsing && map.signalVisible && id === source && dragSelection === base.nodes[id],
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
      dragSelection = base.nodes[id];
      if (id === source) {
        map.signalVisible = true;
        if (stalePreview()) return run();
        editorState();
        map.redraw();
        return;
      }
      setSource(id);
      trial = 0;
      hasMessage = false;
      run();
    } else if (!pulsing) {
      dragSelection = null;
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
      placeName(p) +
      '<br>' +
      (pulsing
        ? currentStatus(id)
        : !map.signalVisible
          ? 'Tap to select'
          : id === source
            ? 'Transmitter'
            : rx != null
              ? Math.round(rx) +
                ' dBm direct estimate · ' +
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
          : !map.actions.canDrag(id)
            ? '<br>Select before dragging'
            : '<br>Drag to move');
    $('tip').style.left = Math.min(innerWidth - 209, x + 18) + 'px';
    $('tip').style.top = Math.min(innerHeight - 94, y + 12) + 'px';
  },
});
map.waveWindow = new WaveWindow((waveRequests) => {
  if (live && loadRun) loadRun.worker.postMessage({ id: loadRun.id, key: geo, c, waveRequests });
  else if (worker?.geo === geo)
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
  if (intent !== 'move' && !map.actions.canDrag(id)) return;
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
    el.setAttribute('aria-label', 'Reach by area. ' + el.innerText);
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
    route = 'Best copy ' + (receivers(c, base.nodes).levels[id] - sample.best).toFixed(1) + ' dB below sensitivity';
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
  const spec = sensitivities(c, undefined, base?.nodes);
  previewUI();
  const motion = $('crowdMotion');
  motion.hidden = !!live || pulsing || !!story || !c.move || c.setMotion !== 'all' || !!map.inbound;
  if (!motion.hidden)
    motion.textContent = (c.turnover ? 'Gradual departures' : 'All sets ending') + ' · +' + frame + ' min  ·  Resume sets';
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
function showHandhelds(n) {
  $('users').value = n;
  $('usersExact').value = n;
  track($('users'));
  for (const button of document.querySelectorAll('.fleet-stops button')) {
    button.setAttribute('aria-pressed', +button.value === n);
  }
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
  showHandhelds(c.users);
  $('carryVal').textContent = c.carryMix.clip + '%';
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
  $('experimentRow').hidden = $('experimentHint').hidden = c.firmware !== 'ef27';
  $('efExperiment').checked = c.firmware === 'ef27' && !!c.efExperiment;
  $('experimentHint').textContent = $('efExperiment').checked
    ? 'Active · experimental handheld relays and GPS'
    : 'Simulator only · unshipped EF27 changes';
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
// Motion files encode only the changed loss bits against a known base.
// The worker also checks both geometry signatures before using any data.
function setAsset() {
  if (!setPattern(c) || !c.venue2026 || !c.structures || c.users !== defaults.users ||
      c.seed !== defaults.seed || c.crowdSeed !== defaults.crowdSeed || !c.flow ||
      !['day', 'night'].includes(c.scene) || c.moveShare !== defaults.moveShare ||
      (c.setMotion === 'change' && (c.departShare !== defaults.departShare || c.setStage !== defaults.setStage)) ||
      base.nodes.some(n => n.moved && !n.beacon)) return null;
  return pathsDirectory() + c.scene + '-' + c.setMotion + '-';
}
let paths, pathRequest;
function startWorker() {
  const instance = new Worker('./engine.mjs', { type: 'module' });
  worker = instance;
  instance.onmessageerror = instance.onerror = (error) => {
    if (instance !== worker) return;
    worker.terminate();
    worker = null;
    if (quickComparison?.version === version) dialog.close();
    loadFailure('The radio simulator couldn’t start.', error);
  };
  instance.onmessage = (event) => {
    if (instance !== worker) return;
    const d = event.data;
    // A saturated channel can keep a message queued for a long time.
    // Superseding the experiment must also cancel its remaining events.
    if (d.following && instance.next?.id === version) {
      instance.terminate();
      worker = null;
      dispatch();
      return;
    }
    if (instance.busy === d.id && (d.direct || d.error)) {
      instance.busy = null;
      const next = instance.next;
      instance.next = null;
      if (next?.id === version) return dispatch();
    }
    receive(event);
  };
}
function dispatch() {
  const id = version;
  calculate(id).catch((error) => {
    if (id === version) loadFailure('Couldn’t start the radio calculation.', error);
  });
}
async function calculate(id) {
  // An optional download accelerates the RF matrix. Never block the map
  // behind it or post a job from an earlier edit after the await.
  if (pathRequest) {
    await pathRequest;
    if (id !== version) return;
  }
  // One in-flight simulation and at most one pending edit. Keep expensive
  // geometry when presets change rapidly and skip superseded simulations.
  // The new run still starts at t=0 with a new event queue.
  if (worker?.busy != null && worker.geo === geo && worker.busy !== id) {
    worker.next = { id };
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
  let extraCache, walkCache, cacheKey, extensions, setCache;
  if (extraKey && worker.extraKey !== extraKey) extraCache = await optionalPath(extraKey);
  const prefix = c.move && worker.geo !== geo && setAsset();
  if (prefix) setCache = await Promise.all([1, 2, 3, 4].map(i => optionalPath(prefix + i)));
  if ((!c.move || !setPattern(c)) && c.seed === defaults.seed && (c.scene === 'night' || c.scene === 'day')) {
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
  const transfer = [extraCache, ...(setCache ?? []), ...(walkCache ?? []), ...(extensions ?? [])].filter(Boolean);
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
      live: false,
      continuous: false,
      forecast: currentForecast,
      extraKey,
      extraCache,
      walkCache,
      setCache,
      extensions,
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
const mapMotion = () => currentForecast && !c.move ? { ...c, move: true } : c;
function updateMap(reset) {
  if (shownKey !== geo + ':' + frame) {
    shownKey = geo + ':' + frame;
    shown = { ...movement(base, mapMotion(), 60 * frame) };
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
        : placeName(shown.nodes[source]) + (beacon ? '' : ' · ' + c.preset)
      : 'Computing radio paths…';
  const preview = map.preview?.trial;
  if (preview?.live) $('senderHint').textContent += ' · Load ' + loadTime(preview.at);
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
  if (live) {
    version++;
    latest = currentForecast = null;
    stopPulse();
    updateStress(c);
    frame = 0;
    updateMap(reset);
    return startLoad();
  }
  if (loadRun && loadRun.signature !== loadSignature()) disposeLoad();
  currentForecast = !story && !isolated && loadRun
    ? { ...loadRun.origin, ...loadRun.player.snapshot() } : null;
  if (!restoring) {
    // Tapping blank ground hides the signal without discarding the sender.
    // An edit explicitly requests a fresh preview for that sender.
    if (map.view === 'signal') map.signalVisible = true;
    // Match the warm channel used in scenarios, including a walking
    // surge at 120 s. Keep the displayed RF snapshot at request time.
    manualSendAt = 130;
    if (!story && !isolated) {
      if (!currentForecast) frame = c.move ? 2 : 0;
    }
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
  intent = '';
  mapPicker = null;
  latest = null;
  stopPulse();
  if (!base || !site) return;
  saved.remember(c, base);
  autoplay = play;
  updateStress(c);
  updateMap(reset);
  editorState();
  $('metrics').disabled = true;
  $('pulse').disabled = $('path').disabled = $('placeCamp').disabled = true;
  status(currentForecast ? 'Testing ' + radioName(source) + ' at load ' + loadTime(currentForecast.at) + '…'
    : c.move ? 'Computing the crowd movement…' : 'Calculating reach from ' + radioName(source) + '…');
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
  c.setMotion = beforeStory?.setMotion ?? c.setMotion;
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
    liveTrial: packet()?.trials[0]?.live,
    open,
    request,
    dialog,
    c,
    dm,
    isolated,
    frame: at,
    source,
    friend,
    nodes: at === frame ? shown.nodes : movement(base, mapMotion(), at * 60).nodes,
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
    liveTrial: packet()?.trials[0]?.live,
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
function receive({ data: d }) {
  if (d.id !== version) return;
  if (live) {
    if (d.heatReady && latest) map.setHeat(d.heatReady);
    return;
  }
  if (d.quietComparison || d.comparisonError) {
    const label = $('quietResult');
    if (label && dialog.open) {
      if (d.error) label.textContent = 'Quiet test unavailable';
      else {
        const counts = d.quietComparison;
        const quietHits = counts.filter(tx => tx >= 0).length;
        label.textContent = 'Quiet test · ' + quietHits + '/' + counts.length + ' received';
        if (d.difference && $('quietDelta')) {
          const { quietOnly, loadedOnly } = d.difference;
          $('quietDelta').textContent = quietOnly || loadedOnly
            ? quietOnly + ' reached only on quiet · ' + loadedOnly + ' only with traffic'
            : 'Both tests reached the same radios.';
        }
      }
    }
    return;
  }
  if (d.grid) {
    map.waveWindow.save(d);
    map.refreshField(d);
    return;
  }
  if (d.networkReport) {
    latest.networkReport = d.networkReport;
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
    if (!latest) loadFailure('Couldn’t calculate radio paths.', d.error);
    else status(d.error);
    return;
  }
  if (d.following) {
    const g = d.groupProgress;
    if (d.following <= d.requestAt)
      status('Rebuilding load · ' + loadTime(d.following) + ' / ' + loadTime(d.requestAt));
    else if (g) {
      const count = g.hits + '/' + g.targets + ' received';
      status(count + ' · ' + Math.floor(d.following / 60) + ' min simulated · Following relays…');
    } else status('Following queued messages and replies · ' + Math.floor(d.following / 60) + ' min simulated');
    return;
  }
  if (d.step) {
    const msg = 'Walking · map snapshot ' + d.step + ' / ' + d.total;
    status(msg);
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
  if (d.direct && ((c.move && c.turnover && base.departingStage == null && !d.gradual) ||
      (currentForecast && !d.result?.trials?.[0]?.live))) {
    loadFailure('Simulator update in progress. Reload the page for the latest radio model.');
    return;
  }
  latest = d;
  if (!autoplay) trial = nextInFrame(trial);
  const sent = packet()?.trials[trial];
  if (sent?.live && sent.snapshot !== frame) {
    frame = sent.snapshot;
    updateMap(false);
  }
  $('pulse').disabled = $('path').disabled = false;
  $('placeCamp').disabled = c.beacons >= 20;
  map.setResult(d);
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
    if (!current.live) dispatch();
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
  group = changeSpeaker(group, source, id, c.users, c, base.nodes);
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
    initialSquad: !group.length && source < c.users
      ? squadPeers(c, base.nodes, source)
      : null,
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
  if (live) {
    // Desktop radio edits are applied to the shared setup, just like
    // Traffic settings. An unchanged visit must still restore its probe.
    loadVisit.commit(loadSelection());
    saved.remember(c, base);
  }
  trial = 0;
  run(refit, false, before);
}
function startStory(key, series = new URLSearchParams(location.search).get('series') === '8') {
  c.chatSize = Math.min(c.chatSize, c.users);
  beforeStory ??= { isolated, move: c.move, turnover: c.turnover, setMotion: c.setMotion };
  openingView = quickComparison = undefined;
  // The short Ranch exit begins at t=0. Other stories sample the same
  // request time ten seconds into the optional meetup surge.
  scenarioAt = series ? undefined : key === 'exit' ? 10 : 130;
  isolated = false;
  map.signalVisible = true;
  story = key;
  const scene = setup(storyConfig({ ...c, turnover: beforeStory.turnover, setMotion: beforeStory.setMotion }, beforeStory.move), story, site);
  restoreCamp(scene.base, site, campLayout(base));
  Object.assign(c, scene.config);
  saved.remember(c, scene.base, 'scenario');
  if (!series) c.probeText = scenarioMessage(key, c);
  ({ base, source, friend, dm } = scene);
  if (key === 'back40') base.pathSet = key;
  group = scene.group;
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
  if (!latest.networkReport && (!latest.result || currentForecast)) {
    open(
      'Network & battery report',
      '<p id="reportWait" role="status">Simulating four minutes of competing traffic…</p>',
    );
    worker.postMessage({ id: version, metrics: true, c: packetConfig(), source, friend, dm });
    return;
  }
  const r = latest.networkReport ?? latest.result,
    m = modem(c),
    hardware = receivers(c, base.nodes);
  open(
    'Network & battery report',
    (currentForecast
      ? '<p><strong>Separate benchmark</strong> · The map forecast and the running Network load session stay unchanged.</p>'
      : isolated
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
        ['Firmware', firmwareLabel(c)],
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
    false,
    `<p>This report runs its own traffic test. The battery estimate projects four minutes of simulated use over a full charge. GPS, listening current and transmit time all matter.</p>
    ${wikiLinks('cards', 'battery', 'meter')}`,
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
    <p>Tap a radio first, then drag it to move. You can also choose it below.</p>
    <select aria-label="Radio" id="nodeChoice" style="width:100%">${options}</select>
    <button class="accent" id="use">Use as sender</button>
    <button class="outline" id="zoomTo">Zoom to node · 5 ft scale</button>
    <button class="outline" id="relocate">Move to map point</button>`,
  );
  $('nodeChoice').value = source;
  for (const id of ['use', 'zoomTo', 'relocate'])
    $(id).onclick = () => {
      const n = +$('nodeChoice').value;
      dragSelection = base.nodes[n];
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
// Match the packet engine. Crowd density is a minute snapshot while
// radio endpoints can use a finer routed pose.
function radioPose(moment, index, walk) {
  if (walk == null) return moment.nodes[index];
  return radioAtPose(moment.nodes[index], wearerAt(base, mapMotion(), index, walk));
}
function poseLabel(snapshot, walk) {
  if (!c.move && !walk && !snapshot) return '';
  return walk == null ? ' · ' + snapshot + ' min snapshot' : ' · ' + walk + ' s into walk';
}
function details(focus = -1, selectedTest = trial) {
  if (!latest) return;
  replay?.pause();
  const lossAt = (from, to, snapshot, walk) => {
    const moment = snapshot === frame ? shown : movement(base, mapMotion(), snapshot * 60);
    const density = moment.density ?? densityOf(moment.people);
    return pathLoss({ ...site, density }, c, radioPose(moment, from, walk), radioPose(moment, to, walk), []);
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
    nodesAt: (snapshot) => (snapshot === frame ? shown.nodes : movement(base, mapMotion(), snapshot * 60).nodes),
    check: (i, selected) => {
      const t = packet().trials[i];
      const moment = t.snapshot === frame ? shown : movement(base, mapMotion(), t.snapshot * 60);
      showChecks({
        liveTrial: packet()?.trials[0]?.live,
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
          ? Math.min(isSetMotion(base, c) ? Infinity : loadMinutes(c), Math.round((selected.at + end) / 60))
          : (selected.events.at(-1)?.snapshot ?? frame);
      map.locate(id, minute === frame ? shown.nodes : movement(base, mapMotion(), minute * 60).nodes);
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
  const hardware = receivers(c, base.nodes);
  const trace = (path) =>
    path
      .map((leg) => {
        const frame = poseLabel(t.events[leg.tx].snapshot, t.events[leg.tx].walk);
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
function structureReading(db) {
  if (db > 0 && db < 0.01) return '&lt;0.01 dB';
  return db.toFixed(db > 0 && db < 0.1 ? 2 : 1) + ' dB';
}
function obstacleReport(obstacles) {
  if (!obstacles.length) return '';
  const grouped = new Map();
  for (const { screen, excess } of obstacles) {
    const name = screen.row?.name ?? screen.name.replace(/lane rail \d+$/, 'lane rails');
    const info = grouped.get(name) ?? { name, peak: 0, count: 0 };
    info.peak = Math.max(info.peak, excess);
    info.count++;
    grouped.set(name, info);
  }
  const values = [...grouped.values()].sort((a, b) => b.peak - a.peak)
    .map(({name, count, peak}) => [count > 1 ? name + ' × ' + count : name, structureReading(peak)]);
  return '<details><summary>What crosses this link? (' + obstacles.length + ')</summary>' +
    '<p class="sub">Each row shows the largest estimated loss in a group of structures. ' +
    'The link uses the strongest obstruction above terrain and vehicle loss. A path can clear a roof.</p>' +
    rows(values) + wikiLinks('buildings') + '</details>';
}
function link(id, point, { from = source, snapshot = frame, walk, level, back, preview } = {}) {
  const direct = from === source && snapshot === frame;
  map.target = friend === id || !direct ? -1 : id;
  map.redraw();
  const scene = snapshot === frame ? shown : movement(base, mapMotion(), snapshot * 60);
  const dest = id >= 0 ? radioPose(scene, id, walk) : clearSpot(site, point, 3);
  if (!dest) return status('Choose a point clear of parked vehicles.', 2500);
  const adjusted = id < 0 && point !== dest;
  const origin = radioPose(scene, from, walk),
    samples = [], obstacles = [];
  const d = pathLoss(
    { ...site, density: scene.density ?? densityOf(scene.people) },
    c,
    origin,
    dest,
    samples,
    null,
    obstacles,
  );
  const hardware = receivers(c, base.nodes),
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
      poseLabel(snapshot, walk) +
      '</p><canvas id="profile" width="850" height="328"></canvas>' +
      '<p class="sub">Green trees · amber vehicles · dashed Fresnel boundary. ' +
      (c.structures || c.venue2026 ? 'Rose shows structures and barriers. ' : '') +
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
        ...(c.structures || c.venue2026 ? [[d.dominant ? 'Structure · ' + d.dominant : 'Structures', structureReading(d.structure)]] : []),
        ['Vegetation · ' + Math.round(d.canopy) + ' m', loss(d.forest)],
        ['Crowd in path', loss(d.crowd)],
        ['Carriers’ bodies', loss(d.body)],
      ]) +
      obstacleReport(obstacles) +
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
    false,
    `<p>The graph describes one direct radio link. <b>Packet trace</b> follows the simulated message, including any relays.</p>
    <p>A positive margin puts the typical signal above the receiver threshold. Another transmission can still prevent a decode.</p>
    ${wikiLinks('route', 'terrain', 'buildings', 'sherwoodRF', 'waterRoad')}`,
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
      const height = p.screenHeight ?? p.screen.height;
      ctx.fillRect(x(p.u), y(p.earth + height), Math.max(2, 810 / samples.length + 1),
        ((height - (p.screenBottom ?? 0)) * 280) / (top - bottom));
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
function editAttendees() {
  open(
    'People on site',
    '<form id="casePopulation">' +
      input('attendees', 'Attendees') +
      '<button class="accent">Update</button></form>',
  );
  $('casePopulation').onsubmit = event => {
    event.preventDefault();
    const attendees = event.target.elements.attendees.valueAsNumber;
    dialog.close();
    if (attendees !== c.attendees) changeCrowd({ attendees });
  };
}
function editHandhelds() {
  const slider = $('users'), exact = $('usersExact');
  const commit = n => {
    if (n !== c.users) changeSettings({ users: n });
    else showHandhelds(c.users);
  };
  for (const button of document.querySelectorAll('.fleet-stops button'))
    button.onclick = () => commit(+button.value);
  slider.oninput = () => showHandhelds(slider.valueAsNumber);
  slider.onchange = () => commit(slider.valueAsNumber);
  exact.oninput = () => {
    if (exact.validity.valid) {
      slider.value = exact.value;
      track(slider);
    }
  };
  exact.onkeydown = event => {
    if (event.key === 'Enter') exact.blur();
    if (event.key === 'Escape') {
      showHandhelds(c.users);
      exact.blur();
    }
  };
  exact.onchange = () => commit(exact.validity.valid ? exact.valueAsNumber : c.users);
}
function advanced() {
  const stock = c.firmware === 'stock';
  open(
    'Advanced settings',
    '<form id="tuning"><h3>Radio & propagation</h3>' +
      '<p>Adjust how people carry radios under Crowd layout. Height and body loss below refer to a radio outside a backpack. Other placements sit lower.</p>' +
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
      '<h3>Packet load · ' + firmwareLabel(c) + '</h3>' +
      (stock ? '' : '<label>EF27 event scaling<input type="checkbox" name="event" ' +
        (c.eventMode ? 'checked' : '') + '></label>' +
        '<p class="sub">On by default. Above 40 estimated neighbors, EF27 stretches routine report intervals more aggressively. It also enforces a five-minute smart GPS minimum. Turn off to compare the standard scaling rule.</p>') +
      '<label>Send device telemetry<input type="checkbox" name="telemetry" ' +
      (c.deviceTelemetry ? 'checked' : '') +
      '></label>' +
      input('telemetrySeconds', 'Base telemetry interval (s)') +
      input('packetSize', 'Text frame size (B)') +
      '<details id="messageSettings"><summary>Messages · ' + rateLabel(c) + '</summary>' +
        '<section class="message-controls" aria-label="Routine messages"></section></details>' +
      '<label>Vary squad sizes<input type="checkbox" name="variedSquads" ' +
      (c.variedSquads ? 'checked' : '') + '></label>' +
      '<p class="sub">In mixed traffic, use a festival survey mix or turn this off for groups of five. A group sends one encrypted broadcast, whatever its size.</p>' +
      input('squadShare', 'Handhelds active in squads (%)') +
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
      '<h3>Handheld fleet</h3><p>A new crowd starts with the selected split. Resizing keeps each wearer’s card, so the actual mix can vary. Network &amp; battery shows current counts.</p>' +
      input('x1Share', 'Initial MeshTracker X1 share (%)') +
      '<p class="sub">The two cards have different receive sensitivities. Handheld TX and antenna gain apply to both.</p>' +
      wikiLinks('cards', 'sherwoodRF') +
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
    false,
    `<p>Change one assumption at a time. Keep the seeds fixed to compare the same starting layout and traffic choices.</p>
    <p>For a busy channel, check how many people share precise GPS. For a weak link, inspect the trees, parked cars and buildings along the path.</p>
    ${wikiLinks('audit', 'fences', 'squads', 'demand')}`,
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
  const share = $('tuning').elements.squadShare;
  share.oninput = () => {
    if (!share.validity.valid) return;
    messageDraft.squadShare = share.valueAsNumber;
    refreshRate();
    paintMessages();
  };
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
    for (const k of ['forestPositions', 'forestFirst', 'variedSquads']) {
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
    c.eventMode = !stock && data.has('event');
    for (const [k, v] of data) if (k !== 'event') c[k] = +v;
    c.chatSize = Math.min(c.chatSize, c.users);
    dialog.close();
    sheet(restore);
    updateParking();
    if (change.includes('seed')) {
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
      stages.map((s, i) => input('s' + i, c.structures && i === 3 ? 'Center Stage' : s.name, c.split[i])).join('') +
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
    liveTrial: packet()?.trials[0]?.live,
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
function downloadScenario() {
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
    results: live ? null : latest?.result ?? null,
    forecast: live ? { ...loadRun.origin, ...live.snapshot() } : currentForecast,
    isolated,
    propagationOnly: latest?.quiet,
    traffic: live ? loadRun?.traffic : undefined,
  };
  a.href = URL.createObjectURL(scenarioBlob(object));
  a.download = 'forest-mesh-' + c.seed + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const loadSelection = () => ({ source, friend, dm, group, frame });
const loadTime = t => Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
const loadSignature = () => JSON.stringify([geo, story, c]);
function stalePreview() {
  if (isolated || story || !loadRun || loadRun.failed) return false;
  if (loadRun.player.at !== currentForecast?.at) return true;
  // A paused user can change an input twice at the same boundary.
  return JSON.stringify(loadRun.player.snapshot().edits) !== JSON.stringify(currentForecast.edits);
}
function disposeLoad() {
  loadRun?.worker.terminate();
  loadRun?.player.destroy();
  loadRun = null;
}
// Keep the event heap independent of map jobs. A discarded preview, slow
// raster or long group flood must never cancel or pause the live network.
function startLoad() {
  loadRun?.worker.terminate();
  live.wait(base);
  const id = --loadId;
  const instance = new Worker('./engine.mjs', { type: 'module' });
  const initial = structuredClone(packetConfig());
  const session = loadRun = {
    worker: instance, player: live, id, signature: loadSignature(),
    origin: { initial, source, friend, dm },
  };
  const fail = error => {
    if (loadRun !== session) return;
    session.player.pause();
    session.failed = true;
    console.error('Network load stopped', error);
    if (live) {
      live.progress('Could not start the network. Reopen Network load to retry.');
      status('Network load stopped. Reopen to retry.');
    }
  };
  instance.onerror = instance.onmessageerror = fail;
  instance.onmessage = ({ data: d }) => {
    if (loadRun !== session || id !== d.id) return;
    if (d.error) return fail(d.error);
    if (d.grid) {
      if (live) {
        map.waveWindow.save(d);
        map.refreshField(d);
      }
      return;
    }
    if (d.traffic) {
      if (!d.traffic.load?.initialSample?.row?.byType) return fail('Update in progress');
      session.traffic = d.traffic;
      session.player.ready(d.traffic, d.motion);
      if (live) {
        editorState();
        document.dispatchEvent(new Event('forest-ready'));
      }
      return;
    }
    if (!d.samples) return;
    session.player.accept(d.samples);
    // One optional waypoint ahead. Missing or mismatched assets always
    // fall back to the same full-precision link calculation in the worker.
    if (c.users === defaults.users && c.seed === defaults.seed && ['day', 'night'].includes(c.scene)) {
      for (const { waypoint } of d.samples) if (waypoint) {
        const { index } = waypoint;
        if (index > 10) continue;
        const prefix = setPattern(c) ? setAsset() : pathsDirectory() + (c.scene === 'day' ? 'daywalk-' : 'walk-');
        if (!prefix) continue;
        const name = prefix + index;
        optionalPath(name).then(livePath => {
          if (livePath && loadRun === session)
            instance.postMessage({ id, index, livePath });
        });
      }
    }
  };
  const key = geo;
  const layout = base;
  const pathSet = pathsDirectory() + (base.pathSet ?? (c.scene === 'night' ? 'paths' : 'afternoon'));
  const extraKey = c.users === defaults.users && c.seed === defaults.seed && pathSet !== startupPaths
    ? pathSet : undefined;
  // Clone optional caches here. A simultaneous map job may transfer its copy.
  const extra = extraKey ? optionalPath(extraKey).then(bytes => bytes?.byteLength ? bytes.slice(0) : null) : null;
  Promise.all([pathRequest, extra]).then(([, extraCache]) => {
    if (loadRun !== session) return;
    instance.postMessage({ id, prepare: true, buffer, fine, paths, c: initial });
    instance.postMessage({
      id, key, base: layout, c: initial, source: session.origin.source, friend: session.origin.friend,
      dm: session.origin.dm, frame: 0, live: true, continuous: true, extraKey, extraCache,
    });
  }).catch(fail);
}
function exitTraffic() {
  if (!live) return;
  live.hide();
  loadRun.worker.postMessage({ resetFields: true });
  live = null;
  map.waveWindow.reset();
  if (loadRun?.failed) disposeLoad();
  const original = loadVisit.restore();
  loadVisit = null;
  ({ base, source, friend, dm, group, frame, trial, hasMessage, manualSendAt } = original);
  map.target = original.changed ? -1 : original.target;
  if (original.changed) {
    // A committed profile can replace a scripted departure. Drop the old
    // scenario title and send time only after restoring the chosen draft.
    const replaced = (story === 'exit' && base.departingStage == null) ||
      (story === 'turnover' && (!c.move || c.turnover || setPattern(c)));
    if (replaced) clearStory();
    else if (original.walkChanged && beforeStory) Object.assign(beforeStory, { move: c.move, turnover: c.turnover, setMotion: c.setMotion });
    trial = 0;
    hasMessage = false;
    run(false, false, replaced ? null : original.previousCase);
  } else {
    if (!latest || (!hasMessage && map.signalVisible && stalePreview()))
      run(false, false, original.previousCase, true);
    else {
      controls();
      editorState();
      map.redraw();
    }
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
    endIncoming(false);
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
    map.waveWindow.reset();
    worker?.postMessage({ resetFields: true });
    if (loadRun && (loadRun.failed || loadRun.signature !== loadSignature())) disposeLoad();
    if (loadRun) {
      live = loadRun.player;
      live.show();
      editorState();
      return;
    }
    live = trafficMode({
      map,
      c,
      base,
      download: downloadScenario,
      track,
      open,
      exit: exitTraffic,
      pull: (pull, inject, edits) => loadRun.worker.postMessage({ id: loadRun.id, pull, inject, edits }),
      tune(patch) {
        Object.assign(c, patch);
        loadRun.signature = loadSignature();
        loadVisit.commit(loadSelection());
        saved.remember(c, base);
      },
      sender: () => {
        const { source, friend, dm, initial } = loadRun.origin;
        return radioName(source) + ' → ' + (dm ? radioName(friend) : initial.probeGroup.length ? 'Group' : 'Everyone');
      },
      squadSizes() {
        const { initial, source, friend } = loadRun.origin;
        const { squads } = channelKeys(initial, base.nodes.length, source, friend < 0, base.nodes);
        return [...new Set(squads)].map(key => key.ids.length);
      },
      apply: (patch) => {
        if (patch.users != null || patch.beacons != null)
          resizeRadios({ ...c, ...patch });
        if (patch.mast != null) {
          clearHeights();
          geo++;
        }
        if (movementKeys.some(key => patch[key] !== undefined && c[key] !== patch[key])) {
          leaveRanchMode();
          geo++;
          frame = 0;
          trial = 0;
        }
        Object.assign(c, patch);
        frame = c.move ? Math.min(frame, loadMinutes(c)) : 0;
        c.chatSize = Math.min(c.chatSize, c.users);
        loadVisit.commit(loadSelection());
        saved.remember(c, base);
        run();
      },
    });
    startLoad();
    editorState();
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
  for (const b of $('mapPlaces').children)
    b.onclick = () => {
      mapMenu();
      map.focusVenue(b.dataset.place);
    };
  $('crowdMotion').onclick = () => {
    geo++; // The same request minute now refers to different positions.
    changeSettings({ setMotion: 'during', turnover: false });
  };
  for (const b of $('mapStyles').children)
    b.onclick = () => {
      map.style = b.dataset.style;
      pressed('#mapStyles button', b);
      mapMenu();
      map.redraw();
    };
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
  editHandhelds();
  $('people').onclick = editAttendees;
  $('carry').onclick = () => editCarry({
    c, base, source, track, open,
    apply(carryMix) {
      dialog.close();
      const before = isScenario() ? baseline() : null;
      c.carryMix = carryMix;
      applyCarry(base, c);
      geo++;
      run(false, false, before);
    },
  });
  $('advanced').onclick = advanced;
  $('savedPresets').onclick = () =>
    showPresets(saved, c, base, open, ({ settings, camp }) => {
      dialog.close();
      exitTraffic();
      Object.assign(c, restoreSettings(settings), buildOf({ firmware: settings.firmware }).defaults, settings);
      updateParking();
      populate({ camp: camp ?? null, action: 'load' });
      sheet(true);
    }, downloadScenario);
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
    if (stalePreview()) return run(false, true);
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
  $('efExperiment').onchange = e => changeSettings({ efExperiment: e.target.checked });
  $('firmwareHelp').onclick = () => open('Firmware models', firmwareGuide(c));
  $('experimentHelp').onclick = () => open('Experimental patches', experimentGuide());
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
      Object.assign(c, { scene, stage: s.stage, camp: s.camp, split: [...s.split], move: false,
        turnover: beforeStory?.turnover ?? c.turnover, setMotion: beforeStory?.setMotion ?? c.setMotion });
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
      if (!live && !hasMessage && map.view === 'signal' && stalePreview()) return run();
      map.redraw();
      legend();
    };
  for (const [k, v] of Object.entries({
    labels: 'Venue labels',
    cars: 'Vehicles & tents',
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
  pathRequest = Promise.all([grids, startupPaths && load(startupPaths + '.bin')])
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
    const place = params.get('map');
    if (Array.from($('mapPlaces').children).some(b => b.dataset.place === place)) {
      // Map links open with the crowd unobscured. Preserve explicit radio
      // links and keep precomputing the first send in the background.
      if (!params.has('source') && to == null) {
        map.signalVisible = false;
        editorState();
        status();
      }
      map.focusVenue(place);
    }
  }
  $('loadTest').disabled = $('stories').disabled = $('panel').inert = $('editor').inert = false;
}
init().catch((error) => loadFailure('Couldn’t open the festival map.', error));
