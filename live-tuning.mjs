import { kinds, messageRate, maxHourly, splitTotals, textShares } from './traffic-mix.mjs';
import { changeShare } from './message-controls.mjs';
import { trafficLegend } from './message-type.mjs';

// Give the usual 0–1,000 texts/h the first half of the track. The
// second half reaches the stress-test maximum without changing scale.
// Keep the slope at least one so a single keyboard step always works.
const bend = (maxHourly - 2000) / 1000 ** 2;
export const rateAt = x => x <= 1000 ? x : Math.round(x + bend * (x - 1000) ** 2);
export const ratePosition = n => n <= 1000 ? n : 1000 + (Math.sqrt(1 + 4 * bend * (n - 1000)) - 1) / (2 * bend);

export const tuningPanel = `
  <div class="live-rate">
    <label><input type="number" class="live-exact" inputmode="decimal" min="0" max="${maxHourly}" step="0.01"
      required aria-label="Exact network texts per hour"><span>texts/h<small class="live-pace"></small></span></label>
    <input class="live-volume" type="range" min="0" max="2000" step="1" aria-label="Network texts per hour">
    <button class="live-stop"></button>
  </div>
  <div class="live-shares" id="liveShares" hidden>
    ${kinds.map(k => {
      const [color, label] = trafficLegend[k === 'public' ? 'text' : k];
      return `<label style="--kind:${color}">${label} <output></output>
        <input type="range" min="0" max="100" data-share="${k}" aria-label="${label} share of new texts">
      </label>`;
    }).join('')}
  </div>`;

// Describe the fleet-wide Poisson rate immediately, before the next sample.
// A target is an expectation, never a promise about the next arrival.
export function paceLabel(rate) {
  if (!rate) return 'Off';
  if (rate >= 3600) return '≈' + +(rate / 3600).toFixed(1) + '/s';
  if (rate >= 60) return '≈1 / ' + +(3600 / rate).toPrecision(2) + ' s';
  if (rate >= 1) return '≈1 / ' + +(60 / rate).toPrecision(2) + ' min';
  return '<1/h';
}

export function liveTuning(find, c, track, patch) {
  const exact = find('exact'), volume = find('volume'), stop = find('stop'), move = find('move');
  const sliders = [...find('shares').querySelectorAll('input')];
  let rate = +messageRate(c).toFixed(2);
  let previousRate = rate || +messageRate({ ...c, messagesPerHour: null, traffic: 1 }).toFixed(2);
  let dragStart;
  let mix = splitTotals(100, textShares(c)), previous, last, anchor, moving = c.move;
  function drawRate(editing = false) {
    if (!editing) exact.value = rate;
    volume.value = ratePosition(rate);
    track(volume);
    volume.setAttribute('aria-valuetext', rate + ' new texts per hour across the mesh');
    find('pace').textContent = paceLabel(rate);
    find('pace').title = 'Expected pace of new texts across all radios. Queued traffic and GPS continue.';
    stop.textContent = rate ? 'Stop' : 'Resume';
    stop.title = rate ? 'Stop new routine texts. Radios keep transmitting queued and automatic packets.'
      : 'Resume at ' + previousRate + ' texts per hour';
    stop.setAttribute('aria-label', stop.title);
  }
  function setRate(value, editing, before = rate) {
    if (rate === value) return;
    if (before && !value) previousRate = before;
    rate = value;
    drawRate(editing);
    patch({ messagesPerHour: rate });
  }
  // Dragging to zero can produce many intermediate values. Resume should
  // restore the rate before the gesture, even on a very slow drag.
  volume.onpointerdown = () => { dragStart = rate || previousRate; };
  volume.onchange = volume.onpointercancel = volume.onpointerup = volume.onblur = () => { dragStart = undefined; };
  volume.oninput = () => setRate(rateAt(volume.valueAsNumber), false, dragStart);
  exact.oninput = () => { if (exact.validity.valid) setRate(exact.valueAsNumber, true); };
  exact.onblur = () => drawRate();
  stop.onclick = () => setRate(rate ? 0 : previousRate);
  function drawMix() {
    for (const el of sliders) {
      const pct = mix[el.dataset.share];
      el.value = pct;
      track(el);
      el.setAttribute('aria-valuetext', pct + '%');
      el.previousElementSibling.value = pct + '%';
    }
  }
  for (const el of sliders) {
    const key = el.dataset.share;
    el.oninput = () => {
      if (key !== last) {
        previous = last;
        last = key;
        anchor = mix;
      }
      mix = changeShare(anchor, key, el.valueAsNumber, previous);
      drawMix();
      patch({ textMix: mix, mixedTraffic: true });
    };
  }
  function walk() {
    move.setAttribute('aria-pressed', !!moving);
    move.textContent = moving ? 'Hold walk' : 'Walk';
    move.title = moving ? 'Hold walkers in place. Radios keep running.'
      : c.setMotion === 'festival' ? 'Start shared festival walks'
      : c.setMotion === 'change' ? 'Start departures from the selected set'
      : c.setMotion === 'during' ? 'Start gradual movement during sets' : 'Start departures from all stages';
  }
  move.onclick = () => {
    moving = !moving;
    walk();
    patch({ walking: moving });
  };
  drawRate();
  drawMix();
  walk();
  return function updateWalk(done) {
    if (done && !move.disabled) {
      move.disabled = true;
      move.setAttribute('aria-pressed', false);
      move.textContent = 'Walk done';
      move.title = 'The modeled walk ended. Radio traffic continues here.';
    }
  };
}
