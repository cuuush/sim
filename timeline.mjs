// Run the playhead over measured simulation seconds. Render the complete trace
// once on mode or size changes. Only the playhead and readouts move per frame.
const modes = [
  {
    keys: ['busy', 'p95'],
    labels: ['Median', 'P95'],
    note: 'Detectable airtime · trailing 60 s · 25% and 40% guides',
    description: 'Trailing 60-second busy time, median and 95th percentile across handheld radios',
  },
  {
    keys: ['tx', 'position'],
    labels: ['TX/s', 'Pos./s'],
    note: 'TX includes relays · position requests before queue admission',
    description:
      'Transmissions started and position packets requested per second, including rejected requests',
  },
];
const colors = ['#adf692', '#70dcff'];
const clock = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi));
const cleanups = new WeakMap();

function chart(canvas, series, mode) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  const { keys } = modes[mode];
  const peak = mode ? Math.max(1, ...series.map((row) => Math.max(row.tx, row.position))) : 100;
  const step = peak <= 8 ? 1 : peak <= 40 ? 5 : 10;
  const max = mode ? Math.ceil(peak / (4 * step)) * 4 * step : 100;
  const ticks = mode ? [0, max / 4, max / 2, (3 * max) / 4, max] : [0, 25, 40, 70, 100];
  const left = 34,
    right = w - 13,
    top = 9,
    bottom = h - 20;
  const x = (t) => left + ((right - left) * t) / series.length;
  const y = (v) => bottom - (bottom - top) * clamp(v / max, 0, 1);
  ctx.font = '700 10px Manrope, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#a5b8c619';
  ctx.fillStyle = '#abc0c6';
  for (let i = 0; i <= 4; i++) {
    const t = (i * series.length) / 4;
    ctx.beginPath();
    ctx.moveTo(x(t), top);
    ctx.lineTo(x(t), bottom);
    ctx.stroke();
    ctx.fillText(clock(t), x(t), bottom + 13);
  }
  ctx.textAlign = 'right';
  for (const v of ticks) {
    const guide = !mode && (v === 25 || v === 40);
    const color = v === 25 ? '#fac17a' : '#ff9c95';
    ctx.fillStyle = guide ? color : '#abc0c6';
    ctx.fillText(v + (mode ? '' : '%'), left - 6, y(v));
    if (!guide) {
      ctx.beginPath();
      ctx.moveTo(left, y(v));
      ctx.lineTo(right, y(v));
      ctx.stroke();
    }
  }
  // Bin centers represent actual 1-second values. No smoothing or extrapolation.
  for (const i of [1, 0]) {
    const key = keys[i],
      color = colors[i],
      line = new Path2D();
    const gradient = ctx.createLinearGradient(0, top, 0, bottom);
    gradient.addColorStop(0, color + '6b');
    gradient.addColorStop(1, color + '0a');
    line.moveTo(left, y(series[0][key]));
    series.forEach((row, j) => line.lineTo(x(j + 0.5), y(row[key])));
    line.lineTo(right, y(series.at(-1)[key]));
    const area = new Path2D(line);
    area.lineTo(right, bottom);
    area.lineTo(left, bottom);
    area.closePath();
    ctx.fillStyle = gradient;
    ctx.fill(area);
    ctx.lineJoin = 'round';
    ctx.lineWidth = w > 460 ? 1.6 : 1.05;
    ctx.strokeStyle = color + 'e0';
    ctx.stroke(line);
  }
  if (!mode) {
    ctx.setLineDash([4, 4]);
    for (const v of [25, 40]) {
      ctx.strokeStyle = v === 25 ? '#fac17a9e' : '#ff9c959e';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left, y(v));
      ctx.lineTo(right, y(v));
      ctx.stroke();
    }
  }
  return { x, y, left, right };
}

export function timeline(element, series) {
  cleanups.get(element)?.();
  if (!series?.length) {
    element.textContent = 'Waiting for simulation data…';
    return () => {};
  }
  element.innerHTML = `
    <section class="tl" aria-label="Channel activity replay">
      <div class="tl-top">
        <div class="tl-tabs" role="group" aria-label="Chart type">
          <button type="button" aria-pressed="true">Channel</button>
          <button type="button" aria-pressed="false">Traffic</button>
        </div>
        <div class="tl-value"><span></span><b></b></div>
        <div class="tl-value"><span></span><b></b></div>
      </div>
      <div class="tl-chart">
        <canvas role="img"></canvas>
        <div class="tl-needle" aria-hidden="true"><div></div><div></div></div>
      </div>
      <div class="tl-note"></div>
      <div class="tl-stats">
        <div title="Source frames requested"><span>Requests</span><b></b></div>
        <div title="Carrier-sense backoffs"><span>Deferrals</span><b></b></div>
        <div title="Handheld decode attempts blocked by overlapping transmissions"><span>Blocked decodes</span><b></b></div>
      </div>
      <div class="tl-controls">
        <button type="button" class="tl-play">
          <svg width="17" height="17" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path/></svg>
        </button>
        <time></time>
        <input aria-label="Replay time" type="range" min="0" step="1" value="0">
        <select aria-label="Replay speed">
          <option value="1">1×</option><option value="4">4×</option>
          <option value="12" selected>12×</option><option value="24">24×</option>
        </select>
      </div>
    </section>`;
  const find = (sel) => element.querySelector(sel);
  const all = (sel) => [...element.querySelectorAll(sel)];
  const root = find('.tl'),
    dialog = element.closest('dialog');
  const canvas = find('canvas'),
    needle = find('.tl-needle');
  const values = all('.tl-value b'),
    labels = all('.tl-value span'),
    stats = all('.tl-stats b');
  const play = find('.tl-play'),
    clockText = find('time'),
    seek = find('input'),
    speed = find('select');
  const n = series.length;
  seek.max = n - 1;
  let mode = 0,
    time = 0,
    previous = -1,
    scale,
    frame = 0,
    last = 0,
    dragging = null,
    disposed = false;
  const lifecycle = new AbortController();
  const bind = (el, type, handler) => el.addEventListener(type, handler, { signal: lifecycle.signal });

  function update() {
    const i = clamp(Math.floor(time), 0, n - 1),
      row = series[i];
    const { keys } = modes[mode];
    needle.style.transform = 'translateX(' + scale.x(time) + 'px)';
    if (previous === i) return;
    previous = i;
    for (let j = 0; j < 2; j++) {
      const value = row[keys[j]];
      values[j].textContent = mode ? value : value.toFixed(1) + '%';
      needle.children[j].style.top = scale.y(value) + 'px';
    }
    for (const [j, key] of ['demand', 'deferred', 'collision'].entries())
      stats[j].textContent = row[key].toLocaleString('en-US');
    seek.value = i;
    seek.setAttribute(
      'aria-valuetext',
      clock(i + 1) +
        ' · ' +
        keys.map((k, j) => labels[j].textContent + ' ' + values[j].textContent).join(', '),
    );
    seek.style.setProperty('--value', (100 * i) / Math.max(n - 1, 1) + '%');
    clockText.textContent = clock(i + 1);
  }
  function plot() {
    if (disposed || !canvas.clientWidth) return;
    scale = chart(canvas, series, mode);
    previous = -1;
    update();
  }
  function select(i) {
    mode = i;
    element.dataset.mode = String(i);
    const { description, note } = modes[i];
    canvas.setAttribute('aria-label', description);
    find('.tl-note').textContent = note;
    labels.forEach((el, j) => (el.textContent = modes[i].labels[j]));
    all('.tl-tabs button').forEach((b, j) => b.setAttribute('aria-pressed', i === j));
    plot();
  }
  function active() {
    return root.isConnected && (!dialog || dialog.open);
  }
  function tick(now) {
    if (!active()) return dispose();
    if (!scale) {
      plot();
      frame = requestAnimationFrame(tick);
      return;
    }
    time = Math.min(n, time + (Math.max(0, now - last) * Number(speed.value)) / 1000);
    last = now;
    update();
    if (time >= n) playing(false);
    else frame = requestAnimationFrame(tick);
  }
  function playing(run) {
    cancelAnimationFrame(frame);
    frame = 0;
    if (run) {
      if (time >= n) time = 0;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
    const title = run ? 'Pause replay' : time >= n ? 'Restart replay' : 'Play replay';
    play.setAttribute('aria-label', title);
    play.title = title;
    play.querySelector('path').setAttribute('d', run ? 'M4 3h4v14H4ZM12 3h4v14h-4Z' : 'M5 2l13 8-13 8Z');
  }
  function jump(t) {
    time = clamp(t, 0, n - 1);
    playing(false);
    update();
  }
  function inspect(e) {
    const px = e.clientX - canvas.getBoundingClientRect().left;
    jump(Math.floor(((px - scale.left) * n) / (scale.right - scale.left)) + 0.5);
  }
  if (element.dataset.speed) speed.value = element.dataset.speed;
  bind(speed, 'change', () => {
    element.dataset.speed = speed.value;
  });
  bind(play, 'click', () => playing(!frame));
  bind(seek, 'pointerdown', () => playing(false));
  bind(seek, 'input', () => jump(Number(seek.value) + 0.5));
  bind(canvas, 'pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    dragging = e.pointerId;
    inspect(e);
  });
  bind(canvas, 'pointermove', (e) => {
    if (e.pointerId === dragging) inspect(e);
  });
  bind(canvas, 'lostpointercapture', () => {
    dragging = null;
  });
  all('.tl-tabs button').forEach((b, i) => bind(b, 'click', () => select(i)));

  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(plot) : null;
  if (resize) resize.observe(canvas);
  else bind(window, 'resize', plot);
  // Stop on dialog dismissal and on replacement of an ancestor, even when
  // paused. Avoid observing our own frequently changing text nodes.
  const removal = new MutationObserver(() => {
    if (!active()) dispose();
  });
  for (let node = element; node; node = node.parentElement) removal.observe(node, { childList: true });
  if (dialog)
    bind(dialog, 'close', () => {
      if (!dialog.open) dispose();
    });
  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(frame);
    resize?.disconnect();
    removal.disconnect();
    lifecycle.abort();
    cleanups.delete(element);
  }
  cleanups.set(element, dispose);
  select(element.dataset.mode === '1' ? 1 : 0);
  playing(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  return dispose;
}
