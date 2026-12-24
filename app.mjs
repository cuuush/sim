import { stress, updateStress } from './stress.mjs';
import { vehicles } from './vehicles.mjs';
import { icons } from './icons.mjs';
import {
  generate,
  parked,
  movement,
  distribution,
  scenarios,
  defaults,
  stages,
  camps,
  clearParking,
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
  trial,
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
  $('dialogTitle').textContent = title;
  $('body').innerHTML = html;
  dialog.classList.toggle('wide', wide);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
function sheet(expanded) {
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
  placing: () => intent === 'move' || intent === 'moveFriend',
  choose(id, point) {
    if (intent === 'move') return move(source, point);
    if (intent === 'moveFriend') return move(friend, point);
    if (intent === 'friend') {
      if (id < 0 || id === source) return status('Tap a different radio to receive the message');
      friend = id;
      dm = false;
      map.target = -1;
      run();
      return;
    }
    if (intent === 'link') {
      if (id === source) return status('Choose another radio or a point on the map');
      intent = '';
      status();
      return link(id, point);
    }
    if (id >= 0) {
      if (id === friend) friend = source;
      source = id;
      map.target = -1;
      run();
    } else {
      status('Tap a node to transmit · Drag to move · Pinch or scroll to zoom', 3000);
    }
  },
  move,
  done: () => stopPulse(),
  tip(id, x, y) {
    $('tip').hidden = id < 0;
    if (id < 0) return;
    const p = shown.nodes[id],
      rx = latest?.direct[id];
    $('tip').innerHTML =
      '<b>' +
      radioName(id) +
      '</b> · ' +
      p.name +
      '<br>' +
      (id === source
        ? 'Transmitter'
        : rx != null
          ? Math.round(rx) + ' dBm · ' + latest.result.reach[id] + '/8 received'
          : 'Computing…') +
      '<br>Tap to select · Drag to move';
    $('tip').style.left = Math.min(innerWidth - 209, x + 18) + 'px';
    $('tip').style.top = Math.min(innerHeight - 94, y + 12) + 'px';
  },
});
function move(id, point) {
  const p = base.nodes[id];
  const name = p.beacon ? campAt(point.x, point.y) : where(point);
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
}
function legend() {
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
  $('sceneName').textContent = sc.title;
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
    : ['Ranch', 'Sherwood', 'Tripolee'].map((v, i) => '<span><b>' + n[i] + '</b>' + v + '</span>').join('') +
      (n.slice(3, 7).some((x) => x)
        ? '<span><b>' + n.slice(3, 7).reduce((a, b) => a + b, 0) + '</b>other stages</span>'
        : '');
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
  document.querySelectorAll('input[type=range]').forEach(track);
  if (base) $('sourceText').textContent = radioName(source);
  $('friendText').textContent = friend < 0 ? 'Everyone' : radioName(friend);
  $('swap').disabled = friend < 0;
  $('metricName').textContent = friend >= 0 ? 'Received' : 'Mesh reach';
  map.friend = friend;
  legend();
}
let running = false,
  paths;
function dispatch(compare = false) {
  const id = version;
  if (!site) return;
  if (!worker || (running && worker.geo !== geo)) {
    worker?.terminate();
    worker = new Worker('./engine.mjs', { type: 'module' });
    worker.onerror = () => {
      running = false;
      status('Calculation failed. Try resetting the model.');
    };
    worker.onmessage = receive;
    worker.postMessage({ id, c, source, friend, dm, frame, key: geo, base, compare, buffer, fine, paths });
  } else
    worker.postMessage({
      id,
      c,
      source,
      friend,
      dm,
      frame,
      key: geo,
      base: worker.geo === geo ? null : base,
      compare,
    });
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
function run(reset = false, play = false) {
  autoplay = play;
  trial = undefined;
  version++;
  intent = '';
  latest = null;
  stopPulse();
  if (!base || !site) return;
  updateStress(c, null);
  updateMap(reset);
  $('outcome').hidden = true;
  for (const id of ['reach', 'direct', 'busy', 'life']) $(id).textContent = '…';
  $('pulse').disabled = $('metrics').disabled = $('compare').disabled = true;
  status('Computing radio paths…');
  dispatch();
}
function populate(reset = false) {
  source = 0;
  friend = c.scene === 'solo' ? c.users - 1 : -1;
  dm = false;
  map.target = -1;
  geo++;
  frame = 0;
  base = generate(c, site);
  run(reset);
}
function receive({ data: d }) {
  if (d.id !== version) return;
  if (d.error) {
    running = false;
    stopPulse();
    status(d.error);
    return;
  }
  if (d.step) {
    status('Stage change · computing ' + d.step + ' / 5');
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
    if (!pulsing) return;
    if (trial !== d.trial) return;
    const r = latest.result.trials[trial];
    map.play(r, d.fields);
    status(
      'Test ' +
        (trial + 1) +
        ' · ' +
        r.trace[0].t.toFixed(2) +
        ' s wait · ' +
        (friend < 0
          ? r.heard + ' reached'
          : !r.route.length
            ? 'Missed'
            : !dm
              ? 'Received'
              : r.reply.length
                ? 'Received + ACK'
                : 'Received · no ACK'),
    );
    return;
  }
  latest = d;
  running = false;
  map.setResult(d);
  const r = d.result;
  updateStress(c, r);
  trial ??= r.example;
  selectTrace();
  const threshold = modem(c).threshold;
  const direct = d.direct.slice(0, c.users).filter((r) => r >= threshold).length;
  $('direct').textContent = pct((100 * direct) / (c.users - Number(source < c.users)));
  $('reach').textContent = friend < 0 ? pct(r.mesh) : r.delivered + ' / ' + r.probes;
  $('reach').classList.toggle('failed', friend >= 0 && !r.delivered);
  $('outcome').hidden = friend < 0;
  if (friend >= 0) {
    $('outcome').classList.toggle('failed', !r.delivered);
    $('delivery').textContent =
      (dm ? 'DM' : 'Broadcast') + ' · ' + r.delivered + '/' + r.probes + ' received';
    $('return').textContent = dm
      ? r.confirmed + ' ACKs · Details'
      : r.delivered
        ? 'View route'
        : 'Check link';
  }
  $('busy').textContent = pct(d.result.busy);
  $('busy').classList.toggle('hot', d.result.busy >= 25);
  $('life').textContent = d.result.life.toFixed(1) + ' h';
  $('pulse').disabled = $('metrics').disabled = $('compare').disabled = false;
  if (!intent && !pulsing) status();
  if (autoplay) {
    autoplay = false;
    pulse();
  }
}
function selectTrace() {
  const r = latest.result.trials[trial];
  map.trial = frame === r.snapshot ? r : null;
  map.redraw();
}
function stopPulse() {
  map.stop();
  pulsing = false;
  $('pulse').querySelector('span').textContent = 'Send packet';
  $('pulse').querySelector('i').dataset.icon = 'play';
  icons();
  status();
}
function pulse() {
  if (pulsing) {
    stopPulse();
    return;
  }
  if (!latest) return;
  const r = latest.result.trials[trial];
  if (!r.trace.length) return status('Test ' + (trial + 1) + ' did not transmit by 5:00', 3500);
  if (c.move && frame !== r.snapshot) {
    frame = r.snapshot;
    updateMap(false);
    selectTrace();
    dispatch();
  }
  pulsing = true;
  intent = '';
  $('pulse').querySelector('span').textContent = 'Stop';
  $('pulse').querySelector('i').dataset.icon = 'stop';
  icons();
  status('Tracing wavefronts…');
  worker.postMessage({ id: version, c, pulse: true, trial, source, frame });
}
function stories() {
  open(
    'Play a scenario',
    '<p>Start a new layout using the current radio settings and beacon count. The simulator runs eight messages and replays one. Manual placements will reset.</p>' +
      journeys
        .map(
          ([id, icon, title, text]) =>
            '<button class="scenario" data-story="' +
            id +
            '"><i data-icon="' +
            icon +
            '"></i><span>' +
            title +
            '<small>' +
            text +
            '</small></span><i data-icon="play"></i></button>',
        )
        .join(''),
  );
  icons();
  for (const b of document.querySelectorAll('[data-story]'))
    b.onclick = () => {
      const scene = setup(c, b.dataset.story, site);
      Object.assign(c, scene.config);
      ({ base, source, friend, dm } = scene);
      frame = 0;
      geo++;
      map.target = -1;
      dialog.close();
      dismiss();
      $('views').children[0].click();
      run(true, true);
      if (['lane', 'rows'].includes(b.dataset.story)) map.fitPair();
    };
}

function rows(values) {
  return values
    .map(([name, v]) => '<div class="data"><span>' + name + '</span><b>' + v + '</b></div>')
    .join('');
}
function metrics() {
  if (!latest) return;
  const r = latest.result,
    m = modem(c);
  open(
    'Simulation results',
    '<p>Four minutes after a one-minute warm-up. Tests measure eight ' +
      (dm ? 'direct messages' : 'broadcasts') +
      ' from ' +
      radioName(source) +
      '. Flood reach counts other handhelds that decoded each packet, regardless of intended recipient.</p>' +
      rows([
        ['Direct RF reach · current snapshot', $('direct').textContent],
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
        ['Position airtime · 48 B', Math.round(m.air(48) * 1000) + ' ms'],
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
function pick(receiver = false) {
  if (!shown) return;
  stopPulse();
  const opts = base.nodes.map(
    (p, i) =>
      '<option value="' +
      i +
      '" ' +
      (receiver && i === source ? 'disabled' : '') +
      '>' +
      radioName(i) +
      ' · ' +
      shown.nodes[i].name +
      '</option>',
  );
  open(
    receiver ? 'Choose a friend' : 'Transmitter',
    '<p>' +
      (receiver
        ? 'Track one friend on a broadcast or send a direct message and wait for an acknowledgment.'
        : 'Tap a radio to transmit from it. You can also drag a radio when zoomed in.') +
      '</p>' +
      '<select aria-label="Radio" id="nodeChoice" style="width:100%">' +
      opts.join('') +
      '</select>' +
      (receiver
        ? '<label>Direct message with ACK <input type="checkbox" id="wantAck" ' +
          (dm ? 'checked' : '') +
          '></label>'
        : '') +
      '<button class="accent" id="use">' +
      (receiver ? 'Test delivery' : 'Use as transmitter') +
      '</button>' +
      '<button class="outline" id="zoomTo">Zoom to node · 5 ft scale</button><button class="outline" id="relocate">Move to map point</button>' +
      (receiver
        ? '<button class="outline" id="tapFriend">Pick on map · broadcast</button><button class="outline" id="all">Broadcast to everyone</button>'
        : ''),
  );
  $('nodeChoice').value = receiver ? (friend >= 0 ? friend : source === 0 ? 1 : 0) : source;
  if (receiver) {
    $('tapFriend').onclick = () => {
      dialog.close();
      dismiss();
      intent = 'friend';
      status('Tap a radio to receive the broadcast');
    };
    $('all').onclick = () => {
      dialog.close();
      dismiss();
      friend = -1;
      dm = false;
      map.target = -1;
      run();
    };
  }
  for (const id of ['use', 'zoomTo', 'relocate'])
    $(id).onclick = () => {
      const n = +$('nodeChoice').value;
      dialog.close();
      dismiss();
      map.target = -1;
      if (receiver) {
        friend = n;
        dm = $('wantAck').checked;
      } else {
        if (n === friend) friend = source;
        source = n;
      }
      run(false, receiver && id === 'use');
      if (id === 'zoomTo') map.focus(n);
      if (id === 'relocate') {
        intent = receiver ? 'moveFriend' : 'move';
        status('Tap a new ' + (base.nodes[n].beacon ? 'camp ' : '') + 'location for ' + radioName(n));
      }
    };
}
function details() {
  if (!latest || friend < 0) return;
  stopPulse();
  const r = latest.result,
    t = r.trials[trial],
    m = modem(c);
  const legs = (route) =>
    rows(
      route.map((l) => [
        radioName(l.from) + ' → ' + radioName(l.to),
        l.dbm.toFixed(1) + ' dBm · ' + l.t.toFixed(2) + ' s',
      ]),
    );
  open(
    'Message delivery',
    '<p>' +
      radioName(source) +
      ' → ' +
      radioName(friend) +
      ' · ' +
      (dm ? 'direct message' : 'broadcast') +
      '. The friend received <b>' +
      r.delivered +
      ' of ' +
      r.probes +
      '</b> messages.' +
      (dm ? ' ' + r.confirmed + ' acknowledgments came back.' : '') +
      ' Choose a test to see its actual route or replay a miss.</p>' +
      '<div id="trials">' +
      r.trials
        .map(
          (p, i) =>
            '<button class="' +
            (p.route.length ? '' : 'missed') +
            '" aria-pressed="' +
            (i === trial) +
            '">' +
            (i + 1) +
            '</button>',
        )
        .join('') +
      '</div>' +
      '<h3>Test ' +
      (trial + 1) +
      ' · ' +
      t.at +
      ' s · ' +
      (t.route.length ? 'Received' : 'Missed') +
      '</h3>' +
      (t.trace.length
        ? rows([
            ['Wait before first transmission', t.trace[0].t.toFixed(3) + ' s'],
            ['First packet airtime', (1000 * m.air(c.packetSize + (dm ? 12 : 0))).toFixed(3) + ' ms'],
          ])
        : '') +
      (t.route.length
        ? legs(t.route)
        : '<p>' +
          (t.trace.length
            ? 'No copy reached the receiver before this flood ended. The red line shows the attempted direct link.'
            : 'The packet was dropped or still queued at 5:00.') +
          '</p>') +
      (dm && t.route.length
        ? '<h3>Return acknowledgment</h3>' +
          (t.reply.length ? legs(t.reply) : '<p>The sender did not receive the acknowledgment.</p>')
        : '') +
      '<p class="sub">Times include waiting, airtime and relays. Green tests arrived. Red tests missed. All eight share one placement and shadowing sample. A successful trial does not guarantee a working link.</p>' +
      rows([
        ['Direct signal · current snapshot', latest.direct[friend].toFixed(1) + ' dBm'],
        ['Margin vs. sensitivity', (latest.direct[friend] - m.threshold).toFixed(1) + ' dB'],
      ]) +
      '<div id="pathbuttons"><button class="outline" id="examine">Radio path</button><button class="accent" id="repeat">Replay test ' +
      (trial + 1) +
      '</button></div>' +
      '<button class="outline" id="changeMode">' +
      (dm ? 'Try a broadcast' : 'Try a direct message') +
      '</button>',
  );
  for (const [i, b] of Array.from($('trials').children).entries())
    b.onclick = () => {
      trial = i;
      selectTrace();
      details();
    };
  $('examine').onclick = () => link(friend);
  $('repeat').onclick = () => {
    dialog.close();
    dismiss();
    pulse();
  };
  $('changeMode').onclick = () => {
    dm = !dm;
    dialog.close();
    run(false, true);
  };
}
function link(id, point) {
  map.target = friend === id ? -1 : id;
  map.redraw();
  const dest = id >= 0 ? shown.nodes[id] : point,
    origin = shown.nodes[source],
    samples = [];
  const d = pathLoss({ ...site, density: shown.density }, c, origin, dest, samples);
  const m = modem(c),
    margin = d.rssi - m.threshold;
  const loss = (v) => v.toFixed(1) + ' dB';
  open(
    'Radio path',
    '<p>' +
      radioName(source) +
      ' → ' +
      (id >= 0 ? radioName(id) : 'Map point') +
      ' · ' +
      Math.round(d.d) +
      ' m · ' +
      d.timeUs.toFixed(2) +
      ' μs flight</p><canvas id="profile" width="850" height="328"></canvas>' +
      '<p class="sub">Green trees · amber roofs · dashed Fresnel boundary. ' +
      (d.blocked
        ? 'The direct ray is blocked. The white line shows an idealized diffraction edge.'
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
      (id >= 0 && latest
        ? rows([
            ['Sampled direct signal', latest.direct[id].toFixed(1) + ' dBm'],
            ['Packets received over mesh', latest.result.reach[id] + ' / 8'],
          ])
        : '') +
      (id >= 0 && friend !== id
        ? '<button id="trackFriend" class="accent">Send to ' + radioName(id) + '</button>'
        : '') +
      '<p class="sub">Roof crossings count separate obstructed runs. The model uses roof clearance and diffraction, so a row of cars does not incur a fixed penalty per car. The map uses the median signal. The packet engine adds random shadowing. A negative margin indicates that the median signal is below sensitivity.</p>',
  );
  if ($('trackFriend'))
    $('trackFriend').onclick = () => {
      friend = id;
      dm = true;
      dialog.close();
      map.target = -1;
      run(false, true);
    };
  const ctx = $('profile').getContext('2d');
  const bottom = Math.min(...samples.map((p) => Math.min(p.earth, p.ray - p.r)), d.za, d.zb) - 1;
  const top =
    Math.max(
      ...samples.map((p) => Math.max(p.ray + p.r, p.earth + Math.max(p.top, p.car), p.envelope ?? p.path)),
      d.za,
      d.zb,
    ) + 1;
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
  if (d.blocked)
    line([[0, d.za], ...samples.map((p) => [p.u, p.envelope ?? p.path]), [1, d.zb]], '#f7fbfc', [5, 6]);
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
      ' parked vehicles. Parking fills from the venue out, with empty spaces at the perimeter. 0% removes vehicle obstructions. Beacons are elevated camp clients modeled on the <a target="_blank" href="https://efmesh.com/docs/camp-nodes.html">PeakMesh 1 W recommendation</a>. Height and net gain are assumptions.</p>' +
      input('occupancy', 'Parking filled from venue (%)', 0, 100) +
      input('mast', 'Flagpole antenna height (m)', 1, 30, 0.5) +
      input('beaconPower', 'Camp TX power (dBm)', 1, 30) +
      input('beaconGain', 'Net camp antenna gain (dBi)', -10, 8, 0.5) +
      input('beaconInterval', 'Camp node info interval (s)', 30, 86400) +
      '<h3>Packet load</h3><label>Event mode scaling<input type="checkbox" name="event" ' +
      (c.eventMode ? 'checked' : '') +
      '></label>' +
      input('packetSize', 'Text frame size (B)', 24, 240) +
      input('traffic', 'Text rate multiplier', 0, 30, 0.5) +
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
      '<p>This stress test puts one mesh user at the northwest edge of Camp AC and all other radios at the selected stage. The wider festival audience remains split among the three main stages. Select a different stage in the scenario panel.</p>',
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
  open(
    'Compare modem presets',
    '<p>Same node locations, power and hop limit. Each row reruns collisions and traffic, including eight test messages. Tap a preset to use it.</p><div class="table"><table><thead><tr><th>Preset</th><th>Air / text</th><th>Mesh</th><th>Text</th><th>Busy</th><th>Pos. queued / due</th>' +
      (friend >= 0 ? '<th>Friend</th>' + (dm ? '<th>ACK</th>' : '') : '') +
      '<th>P10 life</th></tr></thead><tbody id="variants"></tbody></table></div><p id="progress" class="sub">Running 10 presets…</p>',
    true,
  );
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
      pct(v.mesh),
      pct(v.text),
      pct(v.busy),
      v.sent + ' / ' + (v.gate + v.sent),
      ...(friend >= 0 ? [v.delivered + '/' + v.trials] : []),
      ...(dm ? [v.confirmed + '/' + v.trials] : []),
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
      ? 'Mesh is mean probe reach. Text is background broadcast delivery. Busy is the median occupied time. P10 life is the lower tenth percentile of handheld runtime. Repeat across seeds before choosing a preset.'
      : n + ' / 10 presets';
}
function notes() {
  open(
    'Model guide',
    `
  <h3>Electric Forest · Rothbury, Michigan</h3>
  <p>Play a scenario, then tap the delivery count for each test and return route. Green marks the sender. Pink marks the friend. The double arrow reverses direction. Tap Everyone to choose a friend and switch between broadcasts and direct messages.</p>
  <p>Use two fingers or the mouse wheel to zoom. Tap a radio to transmit. Drag a radio while zoomed in, or tap its name to move it. The fit button frames all nodes. Tap the bottom results for packet and battery details.</p>
  <p>Open Load test to replay a four-minute saturation test. Raise the background rate, trigger a meetup burst at the two-minute mark, or move the crowd and watch the busy-time trace. Changes carry over to Compare presets.</p>
  <h3>What the layers mean</h3>
  <p>Signal shows median direct received power for a handheld, from blue near the receiver threshold to green at stronger levels. Blue dots are radios, amber diamonds are camp beacons. Dashed green links show successful relay parents from one sample. A tap on Inspect link measures any path.</p>
  <p>Crowd shows smoothed density. Terrain shows elevation and 2 m contour intervals. Layer switches only affect display. Turn loss multipliers down in Advanced to test physical effects.</p>
  <h3>Snapshot assumptions</h3>
  <p>The <a target="_blank" href="https://edmidentity.com/2025/06/16/electric-forest-2025-set-times-essential-info/">2025 map</a> was aligned by hand to <a target="_blank" href="https://www.usgs.gov/media/images/tnmcorps-naip-imagery-layer">USDA NAIP imagery</a>. The <a target="_blank" href="https://www.usgs.gov/3d-elevation-program">USGS 3DEP</a> grid comes from 2016 Oceana LiDAR. The 1.5 m canopy outline combines high returns with September 2022 aerial color and near-infrared imagery. Switch to Aerial to inspect it. Trees may have grown or been cleared since then. Stage footprints, paths, attendance, radios and beacons are estimates. A 5 ft scale does not imply survey accuracy.</p>
  <p>Peak night places 90% of the crowd at three main stages. Tap the split to change it. Lone camper isolates one radio while the non-radio crowd stays dispersed. Random camp clients relay and send occasional node information. Stage change moves stage groups along broad corridors. Its slider changes the map snapshot, while results summarize the entire four minutes.</p>
  <p>Vehicles use the <a target="_blank" href="https://electricforest.com/passes/">current 12 × 35 ft plots</a> on the 2025 layout. Paired rows share an estimated 5.5 m aisle. Zoom into GA camping to see cars and RVs. In Advanced, set parking occupancy to zero to compare the same radio locations without vehicle roofs.</p>
  <h3>What is simulated</h3>
  <p>915 MHz smooth-ground two-ray propagation, terrain and roof diffraction, woodland attenuation and adjustable crowd and body losses. Blue wavefronts are relays and amber fronts represent return acknowledgments. The sampled packet model adds shadowing. Send packet replays a representative flood in slow motion. A direct wave actually crosses 1 km in 3.34 μs. Relay delays are much longer. Rings depict estimated energy from transmitting radios. Ground interference is included in the link budget.</p>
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
      nodes: base.nodes,
      results: latest?.result,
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
function wire() {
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
    stopPulse();
    dismiss();
    function apply(patch) {
      if (patch.move !== undefined && c.move !== patch.move) {
        geo++;
        frame = 0;
      }
      Object.assign(c, patch);
      run();
    }
    stress({ c, open, track, apply, result: latest?.result });
  };
  $('stories').onclick = stories;
  $('outcome').onclick = details;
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
  $('sender').onclick = $('select').onclick = () => pick(false);
  $('recipient').onclick = () => pick(true);
  $('swap').onclick = () => {
    if (friend >= 0) {
      [source, friend] = [friend, source];
      map.target = -1;
      run();
    }
  };
  $('pulse').onclick = pulse;
  $('path').onclick = () => {
    if (!site) return;
    if (friend >= 0) {
      stopPulse();
      link(friend);
      return;
    }
    if (intent === 'link') {
      intent = '';
      status();
      return;
    }
    stopPulse();
    dismiss();
    intent = 'link';
    status('Tap a receiver or map point to inspect the link');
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
    c.move = e.target.checked;
    frame = 0;
    geo++;
    run();
  };
  $('minute').oninput = (e) => {
    frame = +e.target.value;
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
        if (source >= base.nodes.length) source = friend === 0 ? 1 : 0;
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
    populate(true);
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
async function init() {
  wire();
  controls();
  $('loadTest').disabled = $('stories').disabled = $('panel').inert = true;
  $('pulse').disabled = $('metrics').disabled = $('compare').disabled = true;
  async function load(name) {
    const file = await fetch('./data/' + name + '.gz');
    if (!file.ok) throw Error('Site data unavailable');
    const bytes = await file.arrayBuffer();
    if (new Uint8Array(bytes)[0] !== 31) return bytes;
    const decoded = new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'));
    return new Response(decoded).arrayBuffer();
  }
  [buffer, fine, paths] = await Promise.all([
    load('site.bin'),
    load('canopy.bin'),
    load('paths.bin').catch(() => null),
  ]);
  site = readSite(buffer, fine);
  updateParking();
  map.setSite(site);
  populate(true);
  $('loadTest').disabled = $('stories').disabled = $('panel').inert = false;
}
init().catch((e) => status('Unable to load the site · ' + e.message));
