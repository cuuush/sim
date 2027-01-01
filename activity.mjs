import { mapWearerAt, isSetMotion } from './set-motion.mjs';
import { wikiLinks } from './wiki.mjs';
import { observerReport } from './local-observer.mjs';
import { rememberCrowd, trafficLegend } from './traffic-layer.mjs';
import { streamView } from './stream-view.mjs';
import { createLive } from './live.mjs';
import { channelGate, mixReport } from './live-charts.mjs';
import { stress } from './stress.mjs';
import { heatLegend } from './health-map.mjs';
import { meanQueue, queueValue, recentDrops, queueReport, airtimeReport } from './queue-view.mjs';

export { profileFor } from './load-controls.mjs';

// Live cannot seek backwards. A pull looks ahead by at most five seconds.
// Keep the start and the three most recent minute slots for interpolation
// and packets straddling a boundary, including the end of a repeat cycle.
export function rememberMinute(recent, index, arrays, values) {
  arrays.forEach((array, i) => { array[index] = values[i]; });
  if (index === 0 || recent.includes(index)) return;
  recent.push(index);
  if (recent.length > 3) {
    const expired = recent.shift();
    for (const array of arrays) delete array[expired];
  }
}

const $ = id => document.getElementById(id);
const key = ([hex, label]) =>
  '<span><em class="dot" style="background:' + hex + ';box-shadow:none"></em>' + label + '</span>';
const heat = view => view === 'queues' || view === 'loss';

export function trafficMode({ festivalTime, map, c, base, track, open, exit, apply, tune, pull, sender, squadSizes, download }) {
  let player, stream, data;
  let selected = 0, speed = 1, view = 'airtime', resume = true, closed = false, visible = true;
  const compact = matchMedia('(max-width: 760px), (max-height: 520px)');
  function controls() {
    if (!visible) return;
    const markers = heat(view)
      ? heatLegend.map(key).join('')
      : Object.values(trafficLegend).map(key).join('') + '<span><b aria-hidden="true">»</b> Relay</span>';
    $('legend').innerHTML = markers + (data?.compactPulses ? '<span>Compact pulses · pause for signal fills</span>' : '');
  }
  function show() {
    if (closed) return;
    visible = true;
    document.body.classList.add('monitoring');
    document.body.classList.remove('playing');
    $('loadTest').setAttribute('aria-pressed', 'true');
    $('leaveTraffic').onclick = exit;
    $('live').hidden = $('stations').hidden = !player;
    $('liveWait').hidden = !!player;
    $('status').hidden = true;
    if ($('feedback')) $('feedback').hidden = true;
    controls();
    player?.setVisible(true);
    compact.onchange?.();
  }
  function hide() {
    if (!visible) return;
    visible = false;
    player?.setVisible(false);
    $('stations').hidden = $('liveWait').hidden = $('live').hidden = true;
    $('leaveTraffic').onclick = null;
    document.body.classList.remove('monitoring');
    $('loadTest').setAttribute('aria-pressed', 'false');
    map.stopTraffic();
  }
  show();
  function suspend() {
    compact.onchange = null;
    if (!player) return;
    ({ selected, speed, view } = player);
    // A fresh network can keep slow motion, but fast-forward only
    // applies to the previous run.
    speed = Math.min(1, speed);
    if (!$('dialog').open) resume = player.playing;
    player.destroy();
    player = stream = data = null;
  }
  function wait(nextBase = base) {
    base = nextBase;
    const restarting = !!player;
    suspend();
    $('liveWait').firstElementChild.textContent = restarting ? 'Settings changed · Restarting network…' : 'Preparing live network…';
    if (visible) {
      map.stopTraffic();
      show();
    }
  }
  function settings() {
    $('dialog').returnValue = '';
    stress({
      c, track, download, apply, squadSizes,
      open(title, html, wide) {
        open(title, html, wide, `
          <p>Use the texts/h slider, Edit mix and Walk on the map to change live traffic. Advanced radio and fleet changes start a new simulation.</p>
          <p><b>During sets</b> spreads departures over ten minutes. <b>One set ends</b> concentrates departures at the chosen stage in five minutes. The other stages keep their usual pace. Both shares refer to people in each audience, including those without radios.</p>
          <p><b>All sets end</b> applies the departure share to each stage on the 2026 map. <b>Gradual</b> spreads departures for 20% of each audience over 15 minutes.</p>
          <p>Tap <b>Walk</b> to start movement without resetting queues. Walkers finish their trips after the departure window closes. Refresh keeps the plan and starts with a stationary crowd.</p>
          ${wikiLinks('dynamics', 'traffic', 'firmware')}`);
      },
    });
  }
  const afterModal = () => {
    if (!visible || closed) return;
    if ($('dialog').returnValue === 'watch') {
      resume = true;
      $('dialog').returnValue = '';
    }
    if (resume && player && !$('dialog').open) player.play();
  };
  $('dialog').addEventListener('close', afterModal);
  function inspect(index, second) {
    const { load } = data;
    const total = key => load.series.reduce((sum, r) => sum + r[key], 0);
    const row = load.series.at(-1) ?? load.initialSample.row;
    const mobility = row.movement ? `<p>Of ${c.users} handhelds, ${row.movement.departed} have started a trip since the walk began. ${row.movement.enRoute} are in transit${!row.walking && row.movement.enRoute ? ' with movement on hold' : ''}.</p>` : '';
    const gps = key => load.series.reduce((sum, r) => sum + (r.positionRequests?.[key] ?? 0), 0);
    open(load.monitors[index].name + ' · Network load',
      airtimeReport(load, index, second, view === 'mix') + mixReport(load.series) +
      queueReport(load.health, index, second, view === 'loss' ? 'drops' : heat(view)) +
      (row.movement?.gate != null ? `<p><b>People in line across the site</b> · ${row.movement.gate} waiting for screening and ${row.movement.vendor} to place an order. Anyone already being served is excluded. ${row.movement.changes ? 'A friend missed the Ranch check-in and changed course.' : ''}</p>` : '') +
      (row.phoneLimited ? `<p>Since the start, radios refused ${row.phoneLimited} texts submitted within two seconds of a previous text on the same phone. These never entered the transmit queue.</p>` : '') +
      observerReport(sender().split(' → ')[0], load.series) +
      `<details><summary>GPS activity · ${total('posTx')} original sends</summary>
        ${mobility}<p>Across the mesh in the last ${second} s, radios sharing positions sampled ${total('fixes')} fixes.
        Movement triggered ${gps('fresh') + gps('movement')} requests
        (${gps('fresh')} on a fresh fix and ${gps('movement')} on a periodic check).
        Another ${gps('scheduled')} were scheduled and ${gps('secondary')} were coarse copies.</p>
        <p>Full queues rejected ${total('rejectedGPS')} new GPS packets and evicted ${total('evictedGPS')}.
        Radios canceled ${total('cancelledGPS')} queued updates. ${row.pendingGPS} are still waiting.</p>
        <p>Original sends count GPS packets that went on air in this window, including earlier requests. Relayed copies appear separately in Mix.</p>
        ${wikiLinks('dynamics')}</details>
      <p>Across the mesh in the last ${second} s, ${total('relays')} relay copies went on air.
      ${total('opaque')} came from radios without the key, including ${total('kept')} sent after hearing another copy while waiting.
      Radios canceled ${total('cancelled')} queued relays after hearing duplicates.</p>`,
      false, `<p><b>Channel use</b> estimates the packet time one listener logs in six rotating ten-second buckets. Tap any map percentage to follow that listener. The meter can drop in steps as old buckets expire. A busy channel alone doesn’t prove a message was lost.</p>
      <p><b>Mix → Mesh sends</b> counts transmissions per second across all radios. Each retry and relay counts separately. The key totals the latest five seconds. <b>Local airtime</b> splits the selected meter by type.</p>
      <p><b>Texts/h</b> sets the average number of new texts across all radios. The counts below the blue bars show actual requests and relays over the last five seconds. <b>Stop</b> turns off new routine texts. Queued packets, retries, scheduled surges and automatic reports can still go out.</p>
      ${wikiLinks('meter', 'traffic', 'burst', 'demand')}`);
  }
  function ready({ load }, motion) {
    if (player || closed) return;
    // The 2026 venue uses the former Carousel Club site for Center Stage.
    for (const point of load.monitors) {
      if (c.structures && point.name === 'Carousel Club') point.name = 'Center Stage';
    }
    stream = streamView(load, pull, sender);
    const snaps = [base, ...motion];
    const walkConfig = { ...c, move: true };
    data = { frames: snaps.map(s => s.nodes), people: snaps.map(s => s.people), load,
      recentFrames: [], recentMargins: [], recentCrowds: [],
      onDetail(compact) { data.compactPulses = compact; controls(); },
      wearerAt: isSetMotion(base, walkConfig) ? mapWearerAt(base, walkConfig) : null,
      heatmap: heat(view), motionAt: stream.motionAt, select: i => player.select(i),
      inspect: i => inspect(i, load.series.length) };
    $('liveWait').hidden = true;
    $('live').hidden = $('stations').hidden = !visible;
    $('stations').innerHTML = '<div class="station-heading"><h3></h3><button id="areaSettings">Traffic settings</button></div><p></p>' +
      '<div class="station-list">' +
      load.monitors.map((p, i) => `<button data-listener="${i}"><span>${p.name}</span><b></b>
        <span class="station-track" aria-hidden="true"><i></i></span></button>`).join('') +
      '</div>';
    $('areaSettings').onclick = settings;
    const rows = [...$('stations').querySelectorAll('[data-listener]')].map((button, i) => {
      button.onclick = () => player.select(i);
      return { button, reading: button.querySelector('b'), fill: button.querySelector('i') };
    });
    let last = -1, previousTime = -1;
    function updateStations() {
      if (!visible || compact.matches) return;
      const n = load.series.length;
      const values = load.monitors.map((m, i) => view === 'loss'
        ? recentDrops(load.health.areas[i], n).total
        : heat(view) ? meanQueue(load.health.areas[i].at(-1)) : m.meter.at(-1) ?? load.initial.meter[i]);
      const max = heat(view) ? Math.max(1, ...values) : 100;
      $('stations').querySelector('p').textContent = view === 'loss'
        ? 'Last 60 s · scale 0–' + max
        : heat(view) ? 'Per nearby radio · scale 0–' + queueValue(max)
        : 'One listener per area · 0–100%';
      rows.forEach(({ button, reading, fill }, i) => {
        const value = values[i];
        button.setAttribute('aria-pressed', last === i);
        reading.textContent = view === 'loss' ? value : heat(view) ? queueValue(value) : value.toFixed(1) + '%';
        fill.style.width = Math.min(100, 100 * value / max) + '%';
        const q = load.health.areas[i].at(-1);
        button.dataset.load = heat(view) ? ((view === 'loss' ? value : q.full) ? 'high' : q.pending ? 'medium' : 'low')
          : ({ 40: 'high', 25: 'medium', 0: 'low' })[channelGate(value)];
      });
    }
    compact.onchange = updateStations;
    player = createLive($('live'), {
      festivalTime,
      load, c, track, stream, selected, speed, view, visible, playing: resume && (!visible || !$('dialog').open),
      onMode(mode) {
        view = mode;
        data.heatmap = heat(view);
        if (visible && map.live?.load === load) {
          map.live.heatmap = data.heatmap;
          map.redraw();
        }
        controls();
        last = -1;
        $('stations').querySelector('h3').textContent = mode === 'loss' ? 'Queue drops'
          : data.heatmap ? 'Average queue' : 'Channel use';
      },
      onTune(patch) {
        // Walk/Hold is an action on this live crowd. Rates and shares
        // are setup choices shared with later probes and scenarios.
        if (patch.walking == null) tune(patch);
      },
      onInspect: inspect,
      onSettings: settings,
      onClose: exit,
      onSeek(t, id, playing) {
        data.playing = playing;
        map.traffic(data, t, id);
        if (previousTime === Math.floor(t) && last === id) return;
        previousTime = Math.floor(t);
        last = id;
        updateStations();
      },
    });
  }
  return {
    wait, controls, ready, show, hide,
    get at() {
      player?.sync();
      return stream?.at ?? 0;
    },
    snapshot() {
      player?.sync();
      return stream?.snapshot() ?? { at: 0, edits: [] };
    },
    accept(samples) {
      if (!stream) return;
      for (const sample of samples) {
        if (sample.crowd) {
          const first = data.recentCrowds.length === 0;
          rememberCrowd(data.recentCrowds, sample.crowd);
          if (visible && first) map.redraw();
        }
        if (sample.waypoint) {
          const { index, nodes, people } = sample.waypoint;
          const first = data.frames.length === 1;
          rememberMinute(data.recentFrames, index, [data.frames, data.people], [nodes, people]);
          data.latestNodes = nodes;
          if (visible && first) map.redraw();
        }
        if (sample.margins) rememberMinute(data.recentMargins, sample.marginIndex ?? Math.round(sample.walk / 60),
          [data.load.margins], [sample.margins]);
      }
      stream.accept(samples);
    },
    pause() {
      if (player) {
        resume = player.playing;
        player.pause();
      }
    },
    get selected() { return player?.selected ?? selected; },
    get stationName() { return data?.load.monitors[this.selected]?.name ?? 'the selected receiver'; },
    progress(msg) { $('liveWait').firstElementChild.textContent = msg; },
    destroy() {
      if (closed) return;
      hide();
      closed = true;
      $('dialog').removeEventListener('close', afterModal);
      suspend();
      $('stations').textContent = '';
    },
  };
}
