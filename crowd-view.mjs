import { partyLabel, partyStart, isPartyView } from './group-view.mjs';
import { festivalCycle } from './festival-walk.mjs';
import { decodeReference } from './reference-run.mjs';
import { unpackCrowd } from './crowd-stream.mjs';

const places = {
  path: [1097, 791, 17],
  stage: [1219, 761, 31],
  forest: [1159, 614, 14],
  disco: [1162, 549, 19],
  gate: [893, 974, 13],
  market: [785, 996, 13],
};
const clock = seconds => [seconds / 3600, seconds / 60 % 60, seconds % 60]
  .map(x => String(Math.floor(x)).padStart(2, '0')).join(':');
const endOf = segment => segment.start + segment.step * (segment.people.length - 1);

export function watchCrowd(map, base, c, location, opening, close) {
  const el = id => document.getElementById(id);
  const box = el('walkViewer'), toggle = el('walkToggle'), place = el('walkPlace');
  const bar = el('walkSeek'), time = el('walkTime'), speed = el('walkRate'), label = el('walkInfo');
  const worker = new Worker('./crowd-worker.mjs', { type: 'module' });
  const original = { cx: map.cx, cy: map.cy, zoom: map.zoom, view: map.view, signalVisible: map.signalVisible };
  const people = map.layers.people;
  const controller = new AbortController(), options = { signal: controller.signal };
  let playing = true, seconds = 0, last, frame, current, next, pending, failed = false;
  let travelers, oldSecond = -1, rate = 1;
  const views = Object.create(null);
  for (const option of place.options) if (isPartyView(option.value)) option.disabled = true;
  let follow = isPartyView(location);
  document.body.classList.add('watching');
  box.hidden = false;
  map.layers.people = true;
  map.signalVisible = false;
  map.view = 'crowd';
  place.value = Object.hasOwn(places, location) ? location : 'path';
  function focus() {
    const party = views[place.value];
    if (party) {
      map.cx = party.x;
      map.cy = party.y;
      map.zoom = Math.min(32, (map.w - 45) / party.span, Math.max(160, map.h - 205) / party.span);
      seek(partyStart(place.value, party));
    } else [map.cx, map.cy, map.zoom] = places[place.value];
    map.cy += 60 / map.zoom;
    map.redraw();
  }
  function request(start) {
    if (pending != null || failed) return;
    pending = start;
    worker.postMessage({ start });
  }
  function paint() {
    const spotlight = views[place.value] ?? null;
    if (current) {
      map.showCrowdMotion(current, seconds);
      map.crowdMotion.party = spotlight;
    }
    if (Math.floor(seconds) === oldSecond) return;
    oldSecond = Math.floor(seconds);
    time.textContent = clock(seconds);
    bar.value = oldSecond;
    bar.setAttribute('aria-valuetext', time.textContent);
    label.textContent = !current ? 'Planning walks…' : partyLabel(spotlight, seconds) ?? (
      travelers == null ? 'Festival crowd' : travelers.toLocaleString('en-US') + ' with trips');
  }
  function schedule() {
    if (!frame && playing && !document.hidden && !failed && current) frame = requestAnimationFrame(tick);
  }
  function tick(now) {
    frame = null;
    if (!playing || document.hidden || failed) return;
    // Interpolate at screen scale. The overview needs fewer redraws.
    if (last != null && now - last < (map.zoom < 2 ? 80 : 30)) return schedule();
    const dt = last == null ? 0 : (now - last) / 1000;
    last = now;
    seconds += dt * rate;
    const end = endOf(current);
    if (seconds >= end) {
      if (!next) {
        seconds = end;
        last = null;
        paint();
        label.textContent = 'Planning walks…';
        oldSecond = -1;
        // A stale opening reply may have arrived while paused. In that
        // case there is no outstanding request to wake the player.
        request(end % festivalCycle);
        return; // Worker reply wakes us. Never skip ahead to catch up.
      }
      seconds = Math.min(endOf(next), next.start + seconds - end);
      current = next;
      next = null;
    }
    if (!next) request(endOf(current) % festivalCycle);
    paint();
    schedule();
  }
  function fail() {
    failed = true;
    worker.terminate();
    label.textContent = 'Walk unavailable';
    toggle.disabled = bar.disabled = true;
  }
  function ready(segment) {
    current = segment;
    oldSecond = -1;
    last = null;
    paint();
    schedule();
  }
  function offerViews(available) {
    Object.assign(views, available);
    for (const option of place.options) if (views[option.value]) option.disabled = false;
    if (!follow || !views[location]) return false;
    follow = false;
    place.value = location;
    focus();
    return true;
  }
  worker.onmessageerror = worker.onerror = fail;
  worker.onmessage = ({ data }) => {
    if (data.error) return fail();
    pending = null;
    travelers = data.travelers;
    if (data.views && offerViews(data.views)) return;
    if (!current) {
      if (data.start !== Math.floor(seconds / 4) * 4) return request(Math.floor(seconds / 4) * 4);
      ready(data);
    } else if (data.start === endOf(current) % festivalCycle) {
      next = data;
      schedule();
    } else if (!next && playing) request(endOf(current) % festivalCycle);
  };
  function button() {
    toggle.textContent = playing ? 'Pause' : 'Play';
    toggle.setAttribute('aria-label', (playing ? 'Pause' : 'Play') + ' crowd movement');
  }
  toggle.disabled = bar.disabled = false;
  toggle.addEventListener('click', () => {
    playing = !playing;
    last = null;
    button();
    schedule();
  }, options);
  document.addEventListener('visibilitychange', () => {
    last = null;
    schedule();
  }, options);
  place.addEventListener('change', () => {
    follow = false;
    if (rate > 1) realTime();
    oldSecond = -1;
    if (!isPartyView(place.value)) paint();
    focus();
  }, options);
  function realTime() {
    speed.value = '1';
    rate = 1;
    last = null;
  }
  realTime();
  speed.addEventListener('change', () => {
    rate = Number(speed.value);
    last = null;
  }, options);
  window.addEventListener('pageshow', realTime, options);
  function seek(t) {
    seconds = t;
    oldSecond = -1;
    if (current && current.start <= t && t < endOf(current)) {
      last = null;
      paint();
      schedule();
      return;
    }
    current = next = null;
    if (frame) cancelAnimationFrame(frame);
    frame = null;
    last = null;
    paint();
    request(Math.floor(seconds / 4) * 4);
  }
  bar.addEventListener('input', () => {
    follow = false;
    seek(Number(bar.value));
  }, options);
  el('walkClose').addEventListener('click', close, options);
  map.showCrowdMotion({ start: 0, step: 2, people: [base.people] }, 0);
  focus();
  button();
  paint();
  pending = 0;
  worker.postMessage({ base, c, start: 0 });
  if (opening) opening.then(buffer => {
    if (!buffer || controller.signal.aborted || current || seconds || failed) return;
    const { segment, travelers: count, views: saved } = decodeReference(buffer);
    const group = saved?.[location];
    if (group && (!follow || segment.start !== partyStart(location, group) || !offerViews(saved))) return;
    travelers = count;
    ready(unpackCrowd(segment, base.people));
    if (pending == null && playing) request(endOf(current) % festivalCycle);
  }).catch(() => {}); // The worker is already computing the same walk.
  toggle.focus({ preventScroll: true });
  return () => {
    controller.abort();
    worker.terminate();
    if (frame) cancelAnimationFrame(frame);
    map.stopCrowdMotion();
    map.layers.people = people;
    Object.assign(map, original);
    document.body.classList.remove('watching');
    box.hidden = true;
    map.redraw();
  };
}
