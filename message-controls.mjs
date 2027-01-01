import { checkIns, kinds, maxHourly, messageRate, splitTotals, textShares } from './traffic-mix.mjs';
import { trafficLegend } from './message-type.mjs';

const label = { public: 'Public', group: 'Group', dm: 'DM' };
const baseline = { messagesPerHour: null, textMix: null, shortTexts: false };
const mixOf = c => splitTotals(100, textShares(c));

// Keep the previously edited share steady while the third one absorbs
// the change. With no prior edit, preserve the other two in proportion.
export function changeShare(mix, key, value, previous, keys = kinds) {
  const [a, b] = keys.filter(k => k !== key);
  const remaining = 100 - value;
  const first = previous === a ? Math.min(remaining, mix[a])
    : previous === b ? Math.max(0, remaining - mix[b])
    : Math.round(remaining * (mix[a] + mix[b] ? mix[a] / (mix[a] + mix[b]) : 0.5));
  return { [key]: value, [a]: first, [b]: remaining - first };
}

export function cadence(rate, users) {
  if (!rate) return 'Routine texts off · automatic traffic continues';
  const mins = 60 * users / rate;
  const period = mins < 1 ? Math.round(mins * 60) + ' s'
    : mins >= 240 ? +(mins / 60).toFixed(1) + ' h' : Math.round(mins) + ' min';
  return (rate < 0.6 ? '<0.01' : '≈' + +(rate / 60).toFixed(2)) + '/min · 1 per radio every ' + period;
}

// Editor for the map's Advanced form. Input paints
// the preview only. Commit once at the end of the drag so a phone never
// has to restart the RF worker at pointer-event frequency.
export function messageControls(root, c, track, commit) {
  root.innerHTML = `
    <div class="message-total">
      <label for="stress-traffic">Messages per hour</label>
      <input type="number" id="hourlyTotal" aria-label="Exact messages per hour" inputmode="decimal"
        required min="0" max="${maxHourly}" step="0.01" title="Enter up to 24,000 messages per hour">
    </div>
    <input id="stress-traffic" type="range" min="0" step="1" aria-describedby="messageCadence">
    <small id="messageCadence"></small>
    <div class="message-split" role="group" aria-label="Routine message percentages">
      ${kinds.map(k => {
        const color = trafficLegend[k === 'public' ? 'text' : k][0];
        return `<div style="--kind:${color}">
          <label for="share-${k}">${label[k]}</label>
          <input type="range" min="0" max="100" id="share-${k}">
          <output for="share-${k}"></output><small></small>
        </div>`;
      }).join('')}
    </div>
    <div class="message-presets">
      <button type="button" id="baseMessages">Baseline</button>
      <button type="button" id="quickMessages">Check-ins</button>
      <label><input type="checkbox" id="shortTexts">Short texts</label>
    </div>
    <small class="message-note"></small>
    <label for="humanReplies">Private check-ins inviting a reply <output for="humanReplies"></output></label>
    <input type="range" min="0" max="100" step="1" id="humanReplies">
    <small>One designated friend can answer after their radio decodes the text and they check it. Replies add traffic to the hourly total.</small>`;
  const find = selector => root.querySelector(selector);
  const slider = find('#stress-traffic'), exact = find('#hourlyTotal');
  const short = find('#shortTexts');
  let previous, drag, rangeMax = 1000;
  function paint(settings = c, editing = false) {
    const replies = find('#humanReplies');
    replies.value = settings.conversationReplyShare ?? 0;
    track(replies);
    find('output[for="humanReplies"]').value = replies.value + '%';
    const rate = +messageRate(settings).toFixed(2);
    const shares = textShares(settings);
    const amounts = splitTotals(Math.round(rate), shares);
    const pct = mixOf(settings);
    if (!editing) exact.value = rate;
    // Keep a drag on the same scale even after crossing a thousand.
    rangeMax = Math.max(rangeMax, Math.ceil(rate / 1000) * 1000);
    slider.max = rangeMax;
    slider.value = rate;
    track(slider);
    slider.setAttribute('aria-valuetext', rate + ' messages per hour across ' + settings.users + ' radios');
    find('#messageCadence').textContent = cadence(rate, settings.users);
    for (const k of kinds) {
      const el = find('#share-' + k);
      el.value = pct[k];
      track(el);
      el.nextElementSibling.value = pct[k] + '%';
      el.parentElement.querySelector('small').textContent = amounts[k].toLocaleString('en-US') + '/h';
      el.setAttribute('aria-valuetext', pct[k] + '%, about ' + amounts[k] + ' per hour');
    }
    short.checked = !!(settings.mixedTraffic && settings.shortTexts);
    const automatic = settings.messagesPerHour == null;
    find('#baseMessages').setAttribute('aria-pressed', automatic && settings.traffic === 1 &&
      !settings.textMix && settings.mixedTraffic && !settings.shortTexts);
    find('#quickMessages').setAttribute('aria-pressed', rate === checkIns.messagesPerHour && short.checked &&
      kinds.every(k => pct[k] === checkIns.textMix[k]));
    find('.message-note').textContent = (automatic ? 'Scales with' : 'Fixed total for') +
      ' ' + settings.users + ' radios. GPS, relays and surges are separate.';
  }
  const apply = patch => {
    commit(patch);
    paint();
  };
  slider.oninput = () => {
    exact.value = slider.value;
    paint({ ...c, messagesPerHour: slider.valueAsNumber }, true);
  };
  slider.onchange = () => apply({ messagesPerHour: slider.valueAsNumber, traffic: 1 });
  exact.oninput = () => {
    if (exact.validity.valid) paint({ ...c, messagesPerHour: exact.valueAsNumber }, true);
  };
  exact.onchange = () => {
    rangeMax = 1000;
    if (exact.validity.valid) apply({ messagesPerHour: exact.valueAsNumber, traffic: 1 });
    else paint();
  };
  for (const k of kinds) {
    const el = find('#share-' + k);
    const patch = () => ({
      mixedTraffic: true,
      textMix: changeShare(drag?.key === k ? drag.mix : mixOf(c), k, el.valueAsNumber, previous),
    });
    el.oninput = () => {
      if (drag?.key !== k) drag = { key: k, mix: mixOf(c) };
      paint({ ...c, ...patch() }, true);
    };
    el.onchange = () => {
      apply(patch());
      previous = k;
      drag = null;
    };
  }
  const replies = find('#humanReplies');
  replies.oninput = () => paint({ ...c, conversationReplyShare: replies.valueAsNumber }, true);
  replies.onchange = () => apply({ conversationReplyShare: replies.valueAsNumber });
  short.onchange = () => apply({
    shortTexts: short.checked,
    ...(!c.mixedTraffic ? { mixedTraffic: true, textMix: mixOf(c) } : {}),
  });
  for (const [button, preset] of [['#baseMessages', baseline], ['#quickMessages', checkIns]]) {
    find(button).onclick = () => {
      rangeMax = 1000;
      previous = drag = null;
      apply({ ...preset, mixedTraffic: true, chatSize: 0, traffic: 1 });
    };
  }
  paint();
  return () => paint();
}
