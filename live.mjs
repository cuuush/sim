import { meanQueue, queueValue, waiting, recentDrops } from './queue-view.mjs';
import { trafficLegend } from './message-type.mjs';
import { channelGate, channelMix, meshMix, history, share, textCount, dmActivity } from './live-charts.mjs';
import { liveTuning, tuningPanel } from './live-tuning.mjs';

// The map and monitor use the same second index. At the end of the run
// keep showing the last observation instead of wrapping to zero.
const clamp = (x, max, min = 0) => Math.max(min, Math.min(max, x || 0));
const rates = [0.25, 0.5, 1, 2, 4, 12, 24];
const clock = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const pct = (x) => (x == null ? '—' : x.toFixed(1) + '%');

// Most labels stay the same for many samples. Replacing even identical
// text nodes forces the dock to lay out again during touch gestures.
function text(el, value) {
  const next = String(value);
  if (el.textContent !== next) el.textContent = next;
}

export function liveReading(load, seconds, selected) {
  // Bin i closes at i + 1 s. During the first second only the warm-up is known.
  const index = Math.floor(clamp(seconds, load.series.length)) - 1;
  const row = load.series[index];
  const busy = row ? load.monitors[selected].busy[index] : load.initial?.monitors[selected];
  const meter = row ? load.monitors[selected].meter?.[index] : load.initial?.meter?.[selected];
  const channel = meter ?? busy; // Archived energy-only observations have no decoder trace.
  return {
    index,
    busy,
    ...(meter != null && { meter }),
    median: row ? row.busy : load.initial?.busy,
    gate: channelGate(channel),
    tx: row?.tx ?? 0,
    positions: row?.posTx ?? 0,
    texts: row?.textTx ?? 0,
  };
}

// Both players anchor to the same monotonic clock. Re-anchor only on a
// control change so dropped frames never accumulate drift. The packet
// player can explicitly opt into a nonlinear viewing clock with Auto.
export function liveClock(duration, initTime = 0, speed = 1, replay = null, ceiling = null) {
  const allowed = replay ? [0.25, 0.5, 1, 2, 4, 'auto'] : rates;
  const origin = replay?.start ?? 0;
  let time = clamp(initTime, duration, origin),
    anchor = time,
    start = null,
    hidden = false;
  if (!allowed.includes(speed)) speed = 1;
  function reanchor(now) {
    anchor = speed === 'auto' ? replay.toView(time) : time;
    start = now;
  }
  function tick(now) {
    if (start !== null && !hidden) {
      const ms = Math.max(0, now - start);
      time = clamp(
        speed === 'auto' ? replay.fromView(anchor + ms / 1000) : anchor + (ms * speed) / 1000,
        duration,
        origin,
      );
    }
    if (ceiling && time > ceiling()) {
      time = ceiling();
      reanchor(now);
    }
    if (time >= duration) start = null;
    return time;
  }
  return {
    tick,
    play(now) {
      if (start !== null) return;
      if (time >= duration) time = origin;
      reanchor(now);
    },
    pause(now) {
      tick(now);
      start = null;
    },
    seek(seconds) {
      start = null;
      time = clamp(seconds, duration, origin);
    },
    rate(value, now) {
      if (!allowed.includes(value)) return;
      tick(now);
      speed = value;
      if (start !== null) reanchor(now);
    },
    // Preserve the user's play/pause choice even if the worker returns
    // while the tab is in the background or the phone is locked.
    setHidden(value, now) {
      if (hidden === value) return;
      if (value) tick(now);
      else if (start !== null) reanchor(now);
      hidden = value;
    },
    get time() {
      return time;
    },
    get speed() {
      return speed;
    },
    get playing() {
      return start !== null;
    },
  };
}

export function followVisibility(timer, onChange) {
  const sync = () => timer.setHidden(document.hidden, performance.now());
  const changed = () => {
    sync();
    onChange?.();
  };
  sync();
  document.addEventListener('visibilitychange', changed);
  return () => document.removeEventListener('visibilitychange', changed);
}

// Hiding the panel stops painting, not the network. Keep pulling a small
// worker buffer while another view owns the map. Hiding the whole tab or
// pausing playback stops both schedulers and preserves the user's clock.
export function driveStream(timer, stream, draw, visible) {
  let frame, timeout, destroyed = false;
  function cancel() {
    if (frame != null) cancelAnimationFrame(frame);
    if (timeout != null) clearTimeout(timeout);
    frame = timeout = undefined;
  }
  function schedule() {
    if (!timer.playing || document.hidden || destroyed) return;
    if (visible) frame = requestAnimationFrame(tick);
    else timeout = setTimeout(() => tick(performance.now()), 150);
  }
  function render() {
    if (destroyed || document.hidden) return;
    stream.step(timer.time, timer.playing, timer.speed);
    if (visible) draw();
  }
  function tick(now) {
    const before = timer.time;
    timer.tick(now);
    if (timer.time !== before || timer.time < stream.ceiling()) render();
    schedule();
  }
  function refresh() {
    cancel();
    render();
    schedule();
  }
  const unwatch = followVisibility(timer, refresh);
  return {
    render,
    refresh,
    // A map tap can land between background ticks. Advance up to the
    // latest completed second without waiting for the next timer.
    sync() {
      if (visible || destroyed || document.hidden || !timer.playing) return;
      timer.tick(performance.now());
      render();
    },
    setVisible(value) {
      if (visible === value || destroyed) return;
      visible = value;
      // Exit keeps this network running behind the map. Account for
      // elapsed time at the chosen rate before dropping fast-forward.
      const now = performance.now();
      if (!visible && timer.speed > 1) timer.rate(1, now);
      else timer.tick(now);
      refresh();
    },
    destroy() {
      destroyed = true;
      cancel();
      unwatch();
      timer.pause(performance.now());
    },
  };
}

// Hold each completed observation until the next whole second. The two
// chart layers clip the same path on opposite sides of the playback cursor.
export function liveTrace(values, initial, completed, followCursor = false) {
  if (initial == null && !completed) return '';
  let path = initial == null ? 'M1 ' + (100 - values[0]) : 'M0 ' + (100 - initial);
  for (let i = 0; i < completed; i++) path += 'H' + (i + 1) + 'V' + (100 - values[i]);
  // The main graph clips the flat part of the current second at its cursor.
  // Static station charts stop exactly at the last completed sample.
  return followCursor ? path + 'h1' : path;
}

// New packet requests are counted once at creation, before queueing.
// Use one fixed scale across all areas, metrics and playback positions.
export function demandTrace(series) {
  const counts = series.map((row) => row.demand ?? 0);
  const peak = Math.max(0, ...counts);
  const percent = counts.map((count) => (peak ? (100 * count) / peak : 0));
  return { counts, peak, percent, path: liveTrace(percent, null, counts.length) };
}

// A queue event is about one packet copy. A request is unsent only once
// every chance to put its first copy on air has passed.
export function liveProbeReading(test, submitting = false, sendAt = null) {
  const request = sendAt == null ? 'Submitting…' : 'Request at ' + clock(sendAt);
  if (!test || test.tracing)
    return { latest: submitting ? request : test ? 'Finding route…' : 'Ready to send' };
  const status = [];
  if (submitting) status.push(request);
  status.push('#' + test.number);
  if (test.phoneLimited) status.push('Phone limit · one text per 2 s');
  else if (test.dropped) status.push('Dropped before send');
  else if (test.retrying) status.push('Retry pending');
  else if (!test.starts) status.push(test.done ? 'Not sent' : 'Queued');
  else {
    status.push(test.received + '/' + test.targets + ' received');
    if (test.starts > 1) status.push(test.starts + ' sends');
    status.push(test.relays + (test.relays === 1 ? ' relay' : ' relays'));
    if (test.ack) status.push('ACK');
    if (test.done) status.push('Final');
  }
  const counts = (label, fields) => {
    const values = fields.filter(([n]) => n).map(([n, name]) => n + ' ' + name);
    return values.length ? [label, ...values].join(' · ') : '';
  };
  const q = test.queueStats,
    prior = test.earlier;
  return {
    latest: status.join(' · ') + (test.starts && !test.done ? '…' : ''),
    copies: counts('Copies', [
      [test.starts || test.retrying ? q.waiting : 0, 'queued'],
      [q.rejected, 'rejected'],
      [q.evicted, 'evicted'],
      [q.cancelled, 'cancelled'],
    ]),
    earlier: counts('Earlier', [
      [prior.active, 'active'],
      [prior.all, 'reached all'],
      [prior.partial, 'partial'],
      [prior.missed, 'missed all'],
      [prior.unsent, 'unsent'],
    ]),
  };
}

const symbol = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
const buttons = {
  Play: symbol('M6 4v16l14-8z'),
  Pause: symbol('M5 4h5v16H5zM14 4h5v16h-5z'),
};

const modes = { airtime: 'Airtime', mix: 'Mix', queues: 'Queues', loss: 'Drops' };
const settingsIcon = symbol('M2 6h5m4 0h11M2 18h11m4 0h5M7 3h4v6H7zM13 15h4v6h-4z');
const categories = Object.entries(trafficLegend);
const markup = `
  <div class="live-head">
    <select class="live-monitor" aria-label="Listening area"></select>
    <button class="live-health" aria-haspopup="dialog" title="Channel use, relays and local queue details">
      <span class="live-unit">Channel use</span> <b class="live-busy"></b> <i>?</i>
    </button>
    <button class="live-fold" aria-expanded="true" aria-label="Collapse load panel">${symbol('M6 9l6 6 6-6')}</button>
    <button class="live-close" aria-label="Exit network load">${symbol('M5 5l14 14M19 5L5 19')}</button>
  </div>
  <div class="live-body">
    <div class="live-view" role="group" aria-label="Live measurements">
      ${Object.entries(modes).map(([key, title]) => `<button class="live-${key}" data-view="${key}">${title}</button>`).join('')}
      <button class="live-tune" aria-controls="liveShares" aria-expanded="false">Edit mix</button>
    </div>
    <div class="live-data">
      <div class="live-graph">
        <div class="live-trend"><span class="live-label"></span><span class="live-guide"></span></div>
        <div class="live-plot">
          <span class="live-y"></span><span>0</span>
          <svg class="live-history" viewBox="0 0 60 100" preserveAspectRatio="none" role="img">
            <g class="live-stacks">${categories.map(([type, [color]]) =>
              `<path data-series="${type}" stroke="${color}"/>`).join('')}</g>
            <path class="live-changes" vector-effect="non-scaling-stroke"/>
            <path class="live-trailing" vector-effect="non-scaling-stroke"/>
            <path class="live-local" vector-effect="non-scaling-stroke"/>
          </svg>
          <i class="live-point"></i>
        </div>
        <div class="live-bars">
          <svg viewBox="0 0 60 100" preserveAspectRatio="none" aria-hidden="true"><path class="live-activity"/></svg>
        </div>
        <div class="live-trend"><span class="live-demand"></span><span class="live-peak"></span></div>
        <div class="live-driver"></div>
      </div>
      <div class="live-distribution">
        <div class="live-switch" role="group" aria-label="Message distribution">
          <button class="live-mesh">Mesh sends</button>
          <button class="live-here">Local airtime</button>
          <strong class="live-sum"></strong>
        </div>
        <div class="live-stack" aria-hidden="true">${categories.map(([, [color]]) => `<i style="background:${color}"></i>`).join('')}</div>
        <div class="live-keys">${categories.map(([type, [color, name]]) =>
          `<div style="--kind:${color}"><span>${name}</span><b data-type="${type}"></b></div>`).join('')}</div>
        <div class="live-relays"></div>
      </div>
      <div class="live-queue-stats">
        <span><b class="live-pending"></b>Waiting</span><span><b class="live-oldest"></b>Oldest</span>
        <span><b class="live-full"></b>Full radios</span><span><b class="live-drops"></b>Drops · 60 s</span>
      </div>
      <div class="live-queue-stats live-loss-stats">
        <span><b class="live-origin"></b>Origin · 60 s</span><span><b class="live-forward"></b>Relay · 60 s</span>
        <span><b class="live-total"></b>All drops</span><span><b class="live-lost"></b>Unsent texts</span>
      </div>
    </div>
    ${tuningPanel}
  </div>
  <div class="live-controls">
    <button class="live-play"></button>
    <div class="live-clock"><b role="timer" class="live-time"></b><small class="live-state"></small></div>
    <select class="live-speed" aria-label="Traffic speed"></select>
    <button class="live-move"></button>
    <button class="live-settings" aria-label="Traffic settings" title="Traffic settings">${settingsIcon}</button>
  </div>`;

export function createLive(element, {
  load, c, track, stream, festivalTime, onSettings, onClose, onMode, onInspect, onTune, onSeek,
  selected = 0, speed = 1, playing = true, view = 'airtime', visible = true,
}) {
  const timer = liveClock(Infinity, 0, speed, null, stream.ceiling);
  const bar = document.createElement('section');
  bar.className = 'glass live-bar';
  bar.innerHTML = markup;
  element.replaceChildren(bar);
  element.classList.add('live-dock');
  const cache = {};
  const find = name => cache[name] ??= bar.querySelector('.live-' + name);
  if (festivalTime) {
    const local = document.createElement('small');
    local.className = 'live-festival-time';
    local.setAttribute('aria-label', 'Festival local time');
    find('clock').append(local);
  }
  const line = document.createElement('div');
  if (c.setMotion === 'festival') {
    line.className = 'live-person-waits';
    find('data').append(line);
  }
  const monitor = find('monitor'), rate = find('speed'), playButton = find('play');
  const paths = [...find('stacks').children];
  const segments = [...find('stack').children], types = [...find('keys').querySelectorAll('b')];
  const views = [...bar.querySelectorAll('[data-view]')];
  const { series, monitors, health } = load;
  const meshByView = { airtime: false, mix: true };
  let destroyed = false, second = -1;
  for (const [i, point] of monitors.entries()) monitor.add(new Option(point.name, i));
  for (const x of rates) rate.add(new Option(({ 0.25: '¼', 0.5: '½' }[x] ?? x) + '×', x));
  rate.value = timer.speed;
  const walk = liveTuning(find, c, track, patch => {
    stream.tune(patch);
    onTune(patch);
    state();
  });
  function state() {
    const label = find('state');
    const status = stream.tuning ? (timer.playing ? 'At ' + clock(stream.editAt) : 'On play') : timer.playing ? 'Live' : 'Paused';
    text(label, status);
    label.title = stream.tuning
      ? 'Latest edit takes effect at ' + clock(stream.editAt) + ' on the simulation clock. Earlier traffic is already computed.'
      : '';
    bar.dataset.running = timer.playing;
  }
  function showChart() {
    const n = series.length, row = series.at(-1);
    const movement = (row ?? load.initialSample?.row)?.movement;
    if (movement?.gate != null)
      text(line, `People waiting · Gates ${movement.gate} · Vendors ${movement.vendor}` +
        (movement.changes ? ' · Friend turned back' : ''));
    const reading = liveReading(load, n, selected);
    const mesh = meshByView[view];
    const chart = history(load, selected, view, mesh);
    const counts = recentDrops(health.areas[selected], n);
    const local = health.areas[selected].at(-1);
    const mix = monitors[selected].mix.at(-1) ?? load.initial.mix[selected];
    const usage = channelMix(mix);
    const data = mesh ? meshMix(series) : usage;
    const [key, [color, name]] = categories.reduce((best, entry) =>
      usage.entries[entry[0]] > usage.entries[best[0]] ? entry : best);
    find('driver').style.setProperty('--kind', color);
    text(find('driver'), usage.total
      ? name + ' uses ' + share(usage.entries[key], usage.total) + ' of airtime · ' + share(usage.relays, usage.total) + ' relayed overall'
      : 'No logged packets here');
    text(find('busy'), pct(reading.meter));
    bar.dataset.gate = reading.gate;
    text(find('sum'), mesh ? data.total + ' TX in ' + data.seconds + ' s' : (data.total / 1000).toFixed(1) + ' s');
    for (const [i, [key]] of categories.entries()) {
      const count = data.entries[key];
      if (chart.stacks) paths[i].setAttribute('d', chart.stacks[key]);
      segments[i].style.width = (data.total ? 100 * count / data.total : 0) + '%';
      text(types[i], mesh ? count : share(count, data.total));
    }
    if (mesh) {
      const dm = dmActivity(series);
      text(find('relays'), dm.texts + ' new texts · ' + data.relays + ' relays (' + dm.relays + ' DM)');
    } else {
      text(find('relays'), data.total
        ? share(data.relays, data.total) + ' relayed · ' + share(data.opaque, data.total) + ' relayed without key'
        : 'No logged packets here');
    }
    text(find('pending'), local.pending);
    text(find('oldest'), waiting(local.pending ? local.oldest : null));
    text(find('full'), local.full);
    text(find('drops'), counts.total);
    text(find('origin'), counts.origin);
    text(find('forward'), counts.relay);
    text(find('total'), local.drops);
    text(find('lost'), local.textsDropped);
    const queue = view === 'queues', drops = view === 'loss';
    const label = chart.stacks ? (mesh ? (row ? row.tx : '—') + ' transmissions/s' : 'Channel use by type')
      : queue ? queueValue(meanQueue(local)) + ' waiting / radio'
      : drops ? counts.total + ' local drops · 60 s'
      : chart.trailing ? 'Radio · dashed rolling 60 s' : 'Local channel use';
    text(find('label'), label);
    const change = series.findLastIndex(r => r.edits);
    text(find('guide'), (change >= 0 ? 'Edit ' + (n - change) + ' s ago · ' : '') + 'Last 60 s');
    text(find('y'), chart.ceiling + (queue || drops || (chart.stacks && mesh) ? '' : '%'));
    find('local').setAttribute('d', chart.line ?? '');
    find('trailing').setAttribute('d', chart.trailing ?? '');
    find('changes').setAttribute('d', chart.changes);
    find('activity').setAttribute('d', chart.bars ?? '');
    find('point').hidden = chart.point == null;
    if (chart.point != null) find('point').style.top = chart.point + '%';
    const chartName = chart.trailing ? 'Radio channel use and a dashed rolling minute' : label;
    find('history').setAttribute('aria-label', chartName + ', last 60 seconds. Vertical marks indicate traffic edits.');
    // Count requests even when the channel is busy. A queue can keep
    // sending old copies for minutes after the last new text.
    const recent = series.slice(-5);
    const texts = recent.reduce((n, r) => n + textCount(r), 0);
    const forwarded = recent.reduce((n, r) => n + r.relays, 0);
    text(find('demand'), recent.length ? 'Last ' + recent.length + ' s · ' + texts + (texts === 1 ? ' new text' : ' new texts') : 'New texts');
    text(find('peak'), recent.length ? forwarded + (forwarded === 1 ? ' relay' : ' relays') : 'Relays');
    find('demand').title = 'New text requests across all radios' + (chart.peak ? ' · tallest blue bar ' + chart.peak + '/s' : '');
    find('peak').title = 'Forwarded transmissions of all message types across the mesh in the same interval';
    walk(load.walk >= load.routeEnd);
    state();
    text(find('time'), clock(timer.time));
    if (festivalTime) text(find('festival-time'), festivalTime(timer.time));
  }
  const driver = driveStream(timer, stream, () => {
    if (second !== Math.floor(timer.time)) {
      second = Math.floor(timer.time);
      showChart();
    }
    onSeek(timer.time, selected, timer.playing);
  }, visible);
  function playback(start) {
    if (destroyed) return;
    const action = start ? 'Pause' : 'Play';
    playButton.innerHTML = buttons[action];
    playButton.setAttribute('aria-label', action + ' network load');
    if (start) timer.play(performance.now());
    else timer.pause(performance.now());
    second = -1;
    driver.refresh();
  }
  function select(id) {
    selected = id;
    monitor.value = id;
    second = -1;
    driver.render();
  }
  function mixButtons() {
    find('here').setAttribute('aria-pressed', !meshByView[view]);
    find('mesh').setAttribute('aria-pressed', !!meshByView[view]);
  }
  function mode(value) {
    view = value;
    mixButtons();
    bar.dataset.view = value;
    for (const b of views) b.setAttribute('aria-pressed', b.dataset.view === value);
    onMode(value);
    select(selected);
  }
  for (const b of views) b.onclick = () => {
    if (!find('shares').hidden && matchMedia('(max-height: 680px)').matches) find('tune').click();
    mode(b.dataset.view);
  };
  for (const b of [find('here'), find('mesh')]) b.onclick = () => {
    meshByView[view] = b === find('mesh');
    mixButtons();
    showChart();
  };
  playButton.onclick = () => playback(!timer.playing);
  monitor.onchange = () => select(Number(monitor.value));
  rate.onchange = () => {
    timer.rate(Number(rate.value), performance.now());
    driver.render();
  };
  find('health').onclick = () => onInspect(selected, series.length);
  find('tune').onclick = () => {
    const show = find('shares').hidden;
    find('shares').hidden = !show;
    find('tune').setAttribute('aria-expanded', show);
    text(find('tune'), show ? 'Done' : 'Edit mix');
    bar.classList.toggle('editing', show);
  };
  find('fold').onclick = () => {
    const folded = bar.classList.toggle('chart-collapsed');
    find('fold').setAttribute('aria-expanded', !folded);
    find('fold').setAttribute('aria-label', (folded ? 'Expand' : 'Collapse') + ' load panel');
  };
  find('settings').onclick = onSettings;
  find('close').onclick = onClose;
  mode(view);
  playback(playing);
  return {
    get playing() { return timer.playing; },
    get speed() { return timer.speed; },
    get selected() { return selected; },
    get view() { return view; },
    sync: driver.sync,
    setVisible(value) {
      second = -1;
      driver.setVisible(value);
      rate.value = timer.speed;
    },
    play: () => playback(true),
    pause: () => playback(false),
    select,
    destroy() {
      destroyed = true;
      driver.destroy();
      bar.remove();
      element.classList.remove('live-dock');
    },
  };
}
