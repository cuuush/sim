import { healthAt, queueCapacity } from './health.mjs';
import {
  recentDrops,
  meanQueue,
  queueValue,
  waiting,
  queueStatus,
  queueScale,
  queueTrace,
} from './queue-view.mjs';

// The map and monitor use the same second index. At the end of the run
// keep showing the last observation instead of wrapping to zero.
const clamp = (x, max, min = 0) => Math.max(min, Math.min(max, x || 0));
const rates = [1, 4, 12, 24];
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
    gate: channel >= 40 ? 40 : channel >= 25 ? 25 : 0,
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

export function followVisibility(timer) {
  const sync = () => timer.setHidden(document.hidden, performance.now());
  sync();
  document.addEventListener('visibilitychange', sync);
  return () => document.removeEventListener('visibilitychange', sync);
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
export function liveProbeReading(test, submitting = false) {
  if (!test || test.tracing)
    return { latest: submitting ? 'Submitting…' : test ? 'Finding route…' : 'Ready to send' };
  const status = [];
  if (submitting) status.push('Submitting…');
  status.push('#' + test.number);
  if (test.dropped) status.push('Dropped before send');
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
  Replay: symbol('M5 5a10 10 0 1 1-2.9 8h3.1A7 7 0 1 0 7 7l3 3H2V2z'),
};

export function createLive(
  element,
  {
    load,
    c,
    onSeek,
    stream,
    onSettings,
    onClose,
    onMode,
    onInspect,
    heatmap = false,
    drops = false,
    initTime = 0,
    selected = 0,
    speed = 1,
    playing = true,
  },
) {
  const { series, monitors, health } = load;
  const duration = stream ? 60 : series.length;
  let demand = demandTrace(series);
  const burstStart = c.burstStart ?? 120;
  const spread = c.burstWindow ?? 5;
  const event = c.burst
    ? clock(burstStart) + (spread ? '–' + clock(burstStart + spread) : '') + ' · ' + load.burst + ' texts'
    : c.move
      ? c.turnover ? 'Gradual departures' : 'Sets end'
      : 'Stationary';
  const timer = liveClock(stream ? Infinity : duration, initTime, speed, null, stream?.ceiling);
  const unwatch = followVisibility(timer);
  const bar = document.createElement('section');
  bar.className = 'live-bar glass';
  bar.setAttribute('aria-label', 'Network load');
  bar.innerHTML = `
    <div class="live-head">
      <select class="live-monitor" aria-label="Listening area"></select>
      <button type="button" class="live-fold" aria-expanded="true" aria-label="Collapse load chart" title="Collapse load chart">
        <span><b class="live-busy"></b><small class="live-unit"></small></span>
        ${symbol('M4 9l2-2 6 6 6-6 2 2-8 8z')}
      </button>
      <button type="button" class="live-settings">Settings</button>
      <button type="button" class="live-close" aria-label="Close live traffic" title="Close live traffic">
        ${symbol('M5 6.5 6.5 5 12 10.5 17.5 5 19 6.5 13.5 12 19 17.5 17.5 19 12 13.5 6.5 19 5 17.5 10.5 12z')}
      </button>
    </div>
    <div class="live-view" ${health ? '' : 'hidden'}>
      <div role="group" aria-label="Map and chart">
        <button type="button" class="live-airtime">Airtime</button>
        <button type="button" class="live-queues" title="Show waiting packets per radio. Pink rings indicate queue drops in the last second.">Queue map</button>
        <button type="button" class="live-loss" title="Queue drops in the last 60 seconds">Drops</button>
      </div>
      <button type="button" class="live-health" title="Inspect local airtime, relays and queues" aria-haspopup="dialog">
        ${health?.radius ?? ''} m · <b></b> ›
      </button>
    </div>
    <div class="live-key">
      <span class="live-local-key"></span>
      <span title="New packet requests across the network per second, relative to the busiest second">Requests <b class="live-demand"></b></span>
      <strong class="live-gate"></strong>
    </div>
    <div class="live-event"><span>Simulation · ${event}</span><span>Peak ${demand.peak}/s</span></div>
    <div class="live-graph">
      <div class="live-band" style="left:${(100 * burstStart) / duration}%;width:${(100 * spread) / duration}%" ${c.burst ? '' : 'hidden'}></div>
      <div class="live-guide live-40"></div>
      <div class="live-guide live-25"></div>
      <svg class="live-future" viewBox="0 0 ${duration} 100" preserveAspectRatio="none" aria-hidden="true">
        <path class="live-next-activity" vector-effect="non-scaling-stroke"/>
        <path class="live-next-local" vector-effect="non-scaling-stroke"/>
      </svg>
      <svg class="live-history" viewBox="0 0 ${duration} 100" preserveAspectRatio="none" role="img"
        aria-label="Local conditions and network packet requests">
        <defs>
          <linearGradient id="airtime-risk" gradientUnits="userSpaceOnUse" x1="0" y1="100" x2="0" y2="0">
            <stop offset="0.25" stop-color="var(--local)"/><stop offset="0.25" stop-color="var(--amber)"/>
            <stop offset="0.40" stop-color="var(--amber)"/><stop offset="0.40" stop-color="var(--coral)"/>
          </linearGradient>
        </defs>
        <path class="live-activity" vector-effect="non-scaling-stroke"/>
        <path class="live-local" vector-effect="non-scaling-stroke"/>
      </svg>
      <div class="live-cursor"><i hidden></i></div>
      <input class="live-seek" type="range" min="0" max="${duration}" step="0.1" aria-label="Traffic time">
    </div>
    <div class="live-queue-stats" ${health ? '' : 'hidden'}>
      <span><b class="live-average"></b>Avg queue</span>
      <span><b class="live-oldest"></b>Oldest wait</span>
      <span><b class="live-full"></b>Full radios</span>
      <span><b class="live-drops"></b>Drops · 60 s</span>
    </div>
    <div class="live-queue-stats live-loss-stats" hidden>
      <span><b class="live-total"></b>Drops so far</span>
      <span><b class="live-pending"></b>Queued now</span>
      <span><b class="live-unsent"></b>Texts waiting</span>
      <span><b class="live-lost"></b>Texts dropped</span>
    </div>
    <div class="live-counts" title="Network transmissions in the last completed second. Position and text counts exclude relays.">
      <span>Last 1 s</span>
      <span>TX <b class="live-tx"></b></span>
      <span>Relays <b class="live-relays"></b></span>
      <span>Positions <b class="live-positions"></b></span>
      <span>Texts <b class="live-texts"></b></span>
    </div>
    <div class="live-controls">
      <button type="button" class="live-play"></button>
      <div role="timer"><b class="live-time"></b>${stream ? ' · Live' : ' / ' + clock(duration)}</div>
      <button type="button" class="live-burst" title="Jump to ${clock(burstStart)}${c.burst ? ' broadcast surge' : ''}">
        ${symbol('M16 5h3v14h-3zM5 5v14l10-7z')}${clock(burstStart)}${c.burst ? ' surge' : ''}
      </button>
      <select class="live-speed" aria-label="Traffic speed"></select>
    </div>`;
  element.classList.add('live-dock');
  element.replaceChildren(bar);
  const find = (name) => bar.querySelector('.live-' + name);
  const monitor = find('monitor'),
    rate = find('speed'),
    seekBar = find('seek');
  const playButton = find('play'),
    graph = find('graph'),
    gate = find('gate');
  const busy = find('busy'),
    activity = find('demand'),
    elapsed = find('time');
  if (stream) {
    bar.classList.add('is-live');
    find('seek').remove();
    find('future').remove();
    find('band').remove();
    find('burst').textContent = 'Send';
    find('burst').title = 'Send in this simulation from the radio selected on the map';
    graph.style.setProperty('--progress', '100%');
    find('controls').insertAdjacentHTML(
      'beforebegin',
      '<div class="live-probe" role="status"><strong></strong><span class="live-latest"></span>' +
        '<span class="live-copies"></span><span class="live-earlier"></span></div>',
    );
    find('probe').firstChild.textContent = stream.sender();
  }
  // Leave the selected meter, clock and Send available while inspecting
  // the map. This display preference must never restart the radio session.
  const fold = find('fold');
  fold.onclick = () => {
    const collapsed = bar.classList.toggle('chart-collapsed');
    fold.setAttribute('aria-expanded', String(!collapsed));
    fold.title = collapsed ? 'Expand load chart' : 'Collapse load chart';
    fold.setAttribute('aria-label', fold.title);
  };
  const counters = ['tx', 'positions', 'texts'].map((key) => [key, find(key)]);
  const relays = find('relays');
  const stats = ['average', 'oldest', 'full', 'drops'].map(find);
  const lossStats = ['total', 'pending', 'unsent', 'lost'].map(find);
  const upperGuide = find('40'),
    lowerGuide = find('25');
  const localStatus = find('health'),
    statusText = localStatus.querySelector('b');
  const updateHealth = (sample, previous) => {
    const status = queueStatus(sample, previous);
    if (localStatus.dataset.level !== status.level) localStatus.dataset.level = status.level;
    text(statusText, status.text);
    text(stats[0], queueValue(meanQueue(sample)));
    text(stats[1], waiting(sample.pending ? sample.oldest : null));
    text(stats[2], sample.radios ? sample.full + ' / ' + sample.radios : '—');
    text(stats[3], recentDrops(health.areas[selected], last).total);
    if (drops) {
      text(lossStats[0], sample.drops);
      text(lossStats[1], sample.pending);
      text(lossStats[2], sample.textsPending);
      text(lossStats[3], sample.textsDropped);
    }
  };
  for (const [i, m] of monitors.entries()) monitor.add(new Option(m.name, i));
  for (const x of rates) rate.add(new Option(x + '×', x));
  rate.value = timer.speed;
  const marker = find('cursor').firstElementChild;
  const localLine = find('local'),
    nextLine = find('next-local'),
    activityLine = find('activity'),
    history = find('history'),
    eventLabel = find('event'),
    burst = find('burst');
  const latest = find('latest'), copies = find('copies'), earlier = find('earlier');
  activityLine.setAttribute('d', demand.path);
  find('next-activity')?.setAttribute('d', demand.path);
  let frame,
    destroyed = false,
    currentLabel,
    progress = -1,
    tickSecond = -1,
    last = -1;

  // Build the local trace once per selection. Only the clip boundary moves
  // during playback. Queue scales include the preview so peaks stay visible.
  function drawTraces() {
    const duration = series.length;
    if (stream) {
      const previousPath = demand.path;
      demand = demandTrace(series);
      if (demand.path !== previousPath) activityLine.setAttribute('d', demand.path);
      if (previousLength !== duration) history.setAttribute('viewBox', duration - 60 + ' 0 60 100');
      previousLength = duration;
      text(eventLabel.lastElementChild, 'Peak ' + demand.peak + '/s');
      text(
        eventLabel.firstElementChild,
        'Detectable ' +
          pct(series.length ? monitors[selected].busy.at(-1) : load.initial.monitors[selected]) +
          (c.burst ? ' · ' + load.burst + ' texts at ' + clock(burstStart) : ''),
      );
    }
    const local = heatmap ? health.areas[selected] : null;
    let scale, area;
    if (drops) {
      const totals = local.map((_, i) => recentDrops(local, i).total);
      scale = Math.max(2, Math.ceil(Math.max(...totals) / 2) * 2);
      area = liveTrace(
        totals.slice(1).map((n) => (100 * n) / scale),
        (100 * totals[0]) / scale,
        duration,
      );
    } else if (heatmap) {
      scale = queueScale(local, local, duration);
      area = queueTrace(local, duration, false, scale);
    } else {
      scale = 100;
      area = liveTrace(monitors[selected].meter, load.initial.meter[selected], duration);
    }
    if (localLine.getAttribute('d') !== area) {
      localLine.setAttribute('d', area);
      nextLine?.setAttribute('d', area);
    }
    return scale;
  }
  let scale, previousLength;
  function render() {
    if (destroyed) return;
    const t = timer.time;
    stream?.step(t, timer.playing, timer.speed);
    const label = timer.playing ? 'Pause' : !stream && t === duration ? 'Replay' : 'Play';
    if (currentLabel !== label) {
      currentLabel = label;
      playButton.innerHTML = buttons[label] + label;
    }
    // The range input resolves tenths of a second. Advance the chart at
    // that cadence while preserving every on-air frame on the map.
    const tenth = Math.floor(t * 10);
    if (!stream && (progress !== tenth || !timer.playing)) {
      progress = tenth;
      graph.style.setProperty('--progress', (100 * t) / duration + '%');
      seekBar.value = t;
    }
    if (tickSecond !== Math.floor(t)) {
      tickSecond = Math.floor(t);
      last = stream ? series.length : tickSecond;
      if (stream) {
        scale = drawTraces();
        const test = load.test;
        const disabled = stream.sending || !!test?.tracing;
        if (burst.disabled !== disabled) burst.disabled = disabled;
        const reading = liveProbeReading(test, stream.sending);
        text(latest, reading.latest);
        text(copies, reading.copies ?? '');
        text(earlier, reading.earlier ?? '');
        latest.classList.toggle('unsent', !!test?.dropped);
      }
      const value = liveReading(load, t, selected);
      const area = healthAt(load, t, selected);
      if (area) updateHealth(area, healthAt(load, last - 1, selected));
      elapsed.textContent = clock(t);
      const i = value.index;
      const empty = !demand.counts[i];
      if (marker.hidden !== empty) marker.hidden = empty;
      if (!marker.hidden) marker.style.bottom = demand.percent[i] + '%';
      text(
        activity,
        i < 0
          ? '—'
          : demand.counts[i] +
            '/s' +
            (demand.peak
              ? ' · ' +
                (demand.percent[i] > 0 && demand.percent[i] < 1 ? '<1' : Math.round(demand.percent[i])) +
                '%'
              : ''),
      );
      text(relays, series[i]?.relays ?? 0);
      if (drops) {
        const counts = recentDrops(health.areas[selected], last);
        text(upperGuide, scale);
        text(lowerGuide, scale / 2);
        text(busy, counts.total + ' drops');
        text(gate, 'Last 60 s');
        graph.style.setProperty('--busy', (counts.total * 100) / scale + '%');
        graph.classList.remove('no-sample');
      } else if (heatmap) {
        const average = meanQueue(area);
        text(upperGuide, scale);
        text(lowerGuide, scale / 2);
        text(busy, queueValue(average));
        text(gate, 'Limit ' + queueCapacity);
        graph.style.setProperty('--busy', ((average ?? 0) * 100) / scale + '%');
        graph.classList.toggle('no-sample', average == null);
      } else {
        text(busy, pct(value.meter));
        graph.style.setProperty('--busy', (value.meter ?? 0) + '%');
        graph.classList.toggle('no-sample', value.meter == null);
        text(
          gate,
          value.meter == null
            ? 'Sampling…'
            : value.gate === 40
              ? 'High ≥40%'
              : value.gate
                ? 'Busy ≥25%'
                : 'Below 25%',
        );
      }
      const band = String(heatmap ? 0 : value.gate);
      if (bar.dataset.gate !== band) bar.dataset.gate = band;
      for (const [key, el] of counters) text(el, value[key]);
      if (!stream)
        seekBar.setAttribute(
          'aria-valuetext',
          clock(t) +
            ' · ' +
            monitor.selectedOptions[0].text +
            ' ' +
            busy.textContent +
            (drops ? ' in the past minute' : heatmap ? ' average packets waiting' : ' radio estimate') +
            (i < 0 ? '' : ' · ' + demand.counts[i] + ' network requests in the last second'),
        );
    }
    onSeek(t, selected);
  }
  function tick(now) {
    const before = timer.time;
    timer.tick(now);
    // Keep ticking to re-anchor to the wall clock if the worker is busy.
    // Redrawing the identical walkers and waves on every stalled frame
    // competes with touch input. Pans and fresh fields repaint separately.
    if (!stream || timer.time !== before || timer.time < stream.ceiling()) render();
    if (!destroyed && timer.playing) frame = requestAnimationFrame(tick);
  }
  function play() {
    if (destroyed || timer.playing) return;
    timer.play(performance.now());
    frame = requestAnimationFrame(tick);
    render();
  }
  function pause() {
    if (destroyed || !timer.playing) return;
    cancelAnimationFrame(frame);
    timer.pause(performance.now());
    render();
  }
  function seek(t) {
    if (destroyed) return;
    cancelAnimationFrame(frame);
    timer.seek(t);
    render();
  }
  function select(index) {
    if (destroyed) return;
    selected = Math.floor(clamp(index, monitors.length - 1));
    monitor.value = selected;
    if (!stream) scale = drawTraces();
    tickSecond = -1;
    render();
  }
  function mode(queues) {
    if (destroyed) return;
    drops = !!health && queues === 'drops';
    heatmap = !!health && !!queues;
    bar.classList.toggle('is-drops', drops);
    find('loss-stats').hidden = !drops;
    find('queue-stats').hidden = !health || drops;
    find('loss').setAttribute('aria-pressed', String(drops));
    bar.classList.toggle('is-queues', heatmap);
    find('airtime').setAttribute('aria-pressed', String(!heatmap));
    find('queues').setAttribute('aria-pressed', String(heatmap && !drops));
    find('local-key').textContent = drops ? 'Drops' : heatmap ? 'Avg queue' : 'Radio est.';
    find('unit').textContent = drops ? 'Last 60 s' : heatmap ? 'Avg queue' : 'Radio est.';
    busy.title = drops
      ? 'Local queue drops in the past 60 seconds'
      : heatmap
        ? 'Average packets waiting per radio'
        : 'Estimated local channel utilization in six rotating ten-second buckets';
    if (!heatmap) {
      upperGuide.textContent = '40%';
      lowerGuide.textContent = '25%';
    }
    find('history').setAttribute(
      'aria-label',
      (drops
        ? 'Local queue drops in the trailing minute'
        : heatmap
          ? 'Mean packets waiting per nearby radio'
          : 'Local radio utilization estimate in six ten-second buckets') +
        '. Blue shows network requests per second as a percentage of peak demand.' +
        (stream ? ' Last minute.' : ' Gray shows the remaining simulation.'),
    );
    onMode?.(heatmap, drops);
    select(selected);
  }
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    unwatch();
    cancelAnimationFrame(frame);
    timer.pause(performance.now());
    bar.remove();
    if (!element.firstElementChild) element.classList.remove('live-dock');
  }

  playButton.onclick = () => (timer.playing ? pause() : play());
  seekBar.onpointerdown = pause;
  seekBar.oninput = () => seek(seekBar.valueAsNumber);
  monitor.onchange = () => select(Number(monitor.value));
  find('airtime').onclick = () => mode(false);
  find('loss').onclick = () => mode('drops');
  find('queues').onclick = () => mode(true);
  localStatus.onclick = () => onInspect(selected, Math.floor(timer.time));
  rate.onchange = () => {
    timer.rate(Number(rate.value), performance.now());
    render();
  };
  find('burst').onclick = () => {
    if (!stream) return seek(burstStart);
    stream.inject();
    tickSecond = -1;
    if (timer.playing) render();
    else play();
  };
  find('settings').onclick = () => {
    pause();
    onSettings();
  };
  find('close').onclick = () => {
    pause();
    onClose();
  };
  if (playing && timer.time < duration) {
    timer.play(performance.now());
    frame = requestAnimationFrame(tick);
  }
  mode(drops ? 'drops' : heatmap);
  return {
    play,
    pause,
    seek,
    select,
    mode,
    destroy,
    get time() {
      return timer.time;
    },
    get selected() {
      return selected;
    },
    get speed() {
      return timer.speed;
    },
    get playing() {
      return timer.playing;
    },
  };
}
