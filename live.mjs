// The map and monitor use the same second index. At the end of the run
// (4:00), keep showing the last observation instead of wrapping to zero.
const clamp = (x, max) => Math.max(0, Math.min(max, x || 0));
const rates = [1, 4, 12, 24];
const clock = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const pct = (x) => (x == null ? '—' : x.toFixed(1) + '%');

export function liveReading(load, seconds, selected) {
  // Bin i closes at i + 1 s. During the first second only the warm-up is known.
  const index = Math.floor(clamp(seconds, load.series.length)) - 1;
  const row = load.series[index];
  const busy = row ? load.monitors[selected].busy[index] : load.initial?.monitors[selected];
  return {
    index,
    busy,
    median: row ? row.busy : load.initial?.busy,
    gate: busy >= 40 ? 40 : busy >= 25 ? 25 : 0,
    tx: row?.tx ?? 0,
    positions: row?.posTx ?? 0,
    texts: row?.textTx ?? 0,
  };
}

// Anchor the simulation to wall time, so dropped animation frames don't
// slow down 1× and changing speed never rescales the elapsed part of a run.
export function liveClock(duration, initTime = 0, speed = 1) {
  let time = clamp(initTime, duration),
    anchor = time,
    start = null;
  if (!rates.includes(speed)) speed = 1;
  function tick(now) {
    if (start !== null) time = clamp(anchor + (Math.max(0, now - start) * speed) / 1000, duration);
    if (time >= duration) start = null;
    return time;
  }
  return {
    tick,
    play(now) {
      if (start !== null) return;
      if (time >= duration) time = 0;
      anchor = time;
      start = now;
    },
    pause(now) {
      tick(now);
      start = null;
    },
    seek(seconds) {
      start = null;
      time = clamp(seconds, duration);
    },
    rate(value, now) {
      if (!rates.includes(value)) return;
      tick(now);
      anchor = time;
      if (start !== null) start = now;
      speed = value;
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

// Redraw only on whole seconds or monitor changes. Keep future values out
// of the path entirely, including the stroke around its leading edge.
export function liveTrace(values, initial, completed, followCursor = false) {
  if (initial == null && !completed) return '';
  let path = initial == null ? 'M1 ' + (100 - values[0]) : 'M0 ' + (100 - initial);
  for (let i = 0; i < completed; i++) path += 'H' + (i + 1) + 'V' + (100 - values[i]);
  // The main graph clips the flat part of the current second at its cursor.
  // Static station charts stop exactly at the last completed sample.
  return followCursor ? path + 'h1' : path;
}

const symbol = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
const buttons = {
  Play: symbol('M6 4v16l14-8z'),
  Pause: symbol('M5 4h5v16H5zM14 4h5v16h-5z'),
  Replay: symbol('M5 5a10 10 0 1 1-2.9 8h3.1A7 7 0 1 0 7 7l3 3H2V2z'),
};

export function createLive(
  element,
  { load, c, onSeek, onSettings, onClose, initTime = 0, selected = 0, speed = 1, playing = true },
) {
  const { series, monitors } = load;
  const duration = series.length;
  const timer = liveClock(duration, initTime, speed);
  const bar = document.createElement('section');
  bar.className = 'live-bar glass';
  bar.setAttribute('aria-label', 'Live channel traffic');
  bar.innerHTML = `
    <div class="live-head">
      <select class="live-monitor" aria-label="Traffic monitor"></select>
      <b class="live-busy"></b>
      <button type="button" class="live-settings">Settings</button>
      <button type="button" class="live-close" aria-label="Close live traffic" title="Close live traffic">
        ${symbol('M5 6.5 6.5 5 12 10.5 17.5 5 19 6.5 13.5 12 19 17.5 17.5 19 12 13.5 6.5 19 5 17.5 10.5 12z')}
      </button>
    </div>
    <div class="live-key">
      <span>Busy · 60 s</span>
      <span>Fleet median <b class="live-median"></b></span>
      <strong class="live-gate"></strong>
    </div>
    <div class="live-graph">
      <div class="live-band" style="width:${(100 * (c.burstWindow ?? 5)) / duration}%" ${c.burst ? '' : 'hidden'}></div>
      <div class="live-guide live-40">40%</div>
      <div class="live-guide live-25">25%</div>
      <svg class="live-history" viewBox="0 0 ${duration} 100" preserveAspectRatio="none" role="img"
        aria-label="Channel occupancy over the trailing minute at the selected monitor and across handhelds">
        <path class="live-fleet" vector-effect="non-scaling-stroke"/>
        <path class="live-local" vector-effect="non-scaling-stroke"/>
      </svg>
      <div class="live-cursor"></div>
      <input class="live-seek" type="range" min="0" max="${duration}" step="0.1" aria-label="Traffic time">
    </div>
    <div class="live-counts" title="Network transmissions in the last completed second. Position and text counts exclude relays.">
      <span>Last 1 s</span>
      <span>TX <b class="live-tx"></b></span>
      <span>Positions <b class="live-positions"></b></span>
      <span>Texts <b class="live-texts"></b></span>
    </div>
    <div class="live-controls">
      <button type="button" class="live-play"></button>
      <div role="timer"><b class="live-time"></b> / ${clock(duration)}</div>
      <button type="button" class="live-burst" title="Jump to 2:00${c.burst ? ' broadcast surge' : ''}">
        ${symbol('M16 5h3v14h-3zM5 5v14l10-7z')}2:00${c.burst ? ' surge' : ''}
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
    median = find('median'),
    elapsed = find('time');
  const counters = ['tx', 'positions', 'texts'].map((key) => [key, find(key)]);
  for (const [i, m] of monitors.entries()) monitor.add(new Option(m.name, i));
  for (const x of rates) rate.add(new Option(x + '×', x));
  rate.value = timer.speed;
  const fleetLine = find('fleet'),
    localLine = find('local'),
    medians = series.map((row) => row.busy);
  let frame,
    destroyed = false,
    currentLabel,
    progress = -1,
    last = -1;

  function render() {
    if (destroyed) return;
    const t = timer.time;
    const label = timer.playing ? 'Pause' : t === duration ? 'Replay' : 'Play';
    if (currentLabel !== label) {
      currentLabel = label;
      playButton.innerHTML = buttons[label] + label;
    }
    // The range input resolves tenths of a second. Advance the chart at
    // that cadence while preserving every on-air frame on the map.
    const tenth = Math.floor(t * 10);
    if (progress !== tenth || !timer.playing) {
      progress = tenth;
      graph.style.setProperty('--progress', (100 * t) / duration + '%');
      seekBar.value = t;
    }
    if (last !== Math.floor(t)) {
      last = Math.floor(t);
      const value = liveReading(load, t, selected);
      fleetLine.setAttribute('d', liveTrace(medians, load.initial?.busy, last, true));
      localLine.setAttribute(
        'd',
        liveTrace(monitors[selected].busy, load.initial?.monitors[selected], last, true),
      );
      elapsed.textContent = clock(t);
      busy.textContent = pct(value.busy);
      median.textContent = pct(value.median);
      bar.dataset.gate = value.gate;
      graph.style.setProperty('--busy', (value.busy ?? 0) + '%');
      gate.textContent =
        value.busy == null ? 'Sampling…' : value.gate ? '≥' + value.gate + '% busy' : 'Below 25%';
      for (const [key, el] of counters) el.textContent = value[key];
      seekBar.setAttribute(
        'aria-valuetext',
        clock(t) + ' · ' + monitor.selectedOptions[0].text + ' ' + pct(value.busy) + ' busy',
      );
    }
    onSeek(t, selected);
  }
  function tick(now) {
    timer.tick(now);
    render();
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
    last = -1;
    render();
  }
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cancelAnimationFrame(frame);
    timer.pause(performance.now());
    bar.remove();
    if (!element.firstElementChild) element.classList.remove('live-dock');
  }

  playButton.onclick = () => (timer.playing ? pause() : play());
  seekBar.onpointerdown = pause;
  seekBar.oninput = () => seek(seekBar.valueAsNumber);
  monitor.onchange = () => select(Number(monitor.value));
  rate.onchange = () => {
    timer.rate(Number(rate.value), performance.now());
    render();
  };
  find('burst').onclick = () => seek(120);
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
  select(selected);
  return {
    play,
    pause,
    seek,
    select,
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
