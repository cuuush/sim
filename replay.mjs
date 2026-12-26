import { hopName, hopColor, hopOverview, through, replayScale, trailLength } from './hops.mjs';
import { followVisibility, liveClock } from './live.mjs';
import { buildSteps, stepFrame } from './steps.mjs';

// Auto changes viewing speed only. Merge overlapping frames first, then
// stretch short transmissions and give even very long waits a bounded share
// of the replay. Scrubbing, the time display and 1× always use simulation time.
function viewingClock(events, limit, scenario) {
  // Live begins at request time. An untransmitted request has no playback.
  const origin = scenario && !events.length && Number.isFinite(limit) ? limit : 0;
  const spans = [];
  let air = 0;
  for (const event of events) {
    const t = event.t,
      end = Math.min(event.end, limit);
    const start = spans.at(-1)?.end ?? origin;
    if (end <= start) continue;
    if (t > start) spans.push({ end: t, idle: true });
    air += end - Math.max(start, t);
    spans.push({ end });
  }
  // A pending request may have spent the entire observation in a queue.
  // Keep that measured wait even when no packet got on air. A transmission
  // straddling the cutoff can be seen only up to the observation limit.
  if (Number.isFinite(limit) && limit > (spans.at(-1)?.end ?? origin)) spans.push({ end: limit, idle: true });
  const scale = air ? Math.max(3.5, Math.min(10, 3.8 * Math.sqrt(air))) / air : 1;
  const simulated = [origin],
    viewed = [0];
  let idle = 0;
  for (const span of spans) {
    span.length = (span.end - simulated.at(-1)) * scale;
    simulated.push(span.end);
    if (span.idle) {
      span.length = Math.min(0.8, span.length);
      idle += span.length;
    }
  }
  const compression = idle > 2.25 ? 2.25 / idle : 1;
  for (const span of spans) viewed.push(viewed.at(-1) + span.length * (span.idle ? compression : 1));
  return {
    start: origin,
    speed: 0.5,
    duration: simulated.at(-1),
    ...replayScale(simulated, viewed),
  };
}

// Times are relative to the send request, including the initial channel wait.
// Only count recipients who decoded, and count a forwarding radio once even
// if it sent multiple copies. An ACK or a sender retry is a separate TX.
export function deliveryTiming(trial, recipients, source) {
  const arrivals = Array.from(recipients, (id) => trial.forward[id]?.at)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const seen = new Set(),
    forwards = [];
  for (const e of trial.events) {
    if (!e.wave || e.reply || e.from === source || seen.has(e.from)) continue;
    seen.add(e.from);
    forwards.push(e.t);
  }
  return { arrivals, forwards };
}

export function replayPlan({ trial, users, audience = [], source, scenario = false }, stopAt = Infinity) {
  const { forward, backward } = trial;
  const cutoff =
    trial.truncated && Number.isFinite(trial.observationEnd) ? Math.max(0, trial.observationEnd) : Infinity;
  const limit = Math.min(cutoff, stopAt);
  const events = limit === Infinity ? trial.events : trial.events.filter((e) => e.t <= cutoff && e.t < stopAt);
  const clock = viewingClock(events, limit, scenario);
  const starts = events.map((event) => event.t);
  const recipients = new Set(audience.length ? audience : Array.from({ length: users }, (_, i) => i));
  recipients.delete(source);
  const { arrivals, forwards } = deliveryTiming(trial, recipients, source);
  const missedIds = trial.truncated ? [] : [...recipients].filter((id) => !Number.isFinite(forward[id]?.at));
  const ack = backward?.[source]?.at;
  const last = events.reduce((best, e, i) => (best < 0 || e.end >= events[best].end ? i : best), -1);

  function at(seconds, focus = -1) {
    const time = Math.min(clock.duration, Math.max(clock.start, seconds || 0));
    // Stepping addresses individual transmissions even when two radios
    // start at precisely the same time. The RF map shows both together.
    const step = starts[focus] === time;
    const recent = step ? focus : through(starts, time) - 1;
    let index = recent;
    while (index >= 0 && events[index].end <= time) index--;
    const active = index >= 0;
    const done = time === clock.duration;
    const received = through(arrivals, time);
    if (!active) index = done ? last : recent;
    return {
      time,
      index,
      active,
      done,
      previous: active && index === recent ? recent - 1 : recent,
      next: recent + 1 < events.length ? recent + 1 : -1,
      received,
      lastArrival: arrivals[received - 1],
      forwarders: through(forwards, time),
      total: recipients.size,
      confirmed: Number.isFinite(ack) && ack <= time,
    };
  }
  const count = through(arrivals, clock.duration);
  const lastArrival = arrivals[count - 1];
  // An ACK may arrive after the intended radio receives a DM. If it never
  // returns, the simulator can still show when the radio got the message.
  const completeAt =
    count && count === recipients.size
      ? Number.isFinite(ack) && ack <= clock.duration
        ? Math.max(lastArrival, ack)
        : lastArrival
      : undefined;
  return { ...clock, events, at, missedIds, lastArrival, completeAt };
}

// A group story ends at the last first decode by a friend. If nobody
// received it, show the opening exchange. Only do this after the engine
// has resolved the request. An incomplete observation keeps its cutoff.
// The inspector and Steps always retain the original timeline.
export function groupPlayback(options, history, openingEnd) {
  if (!options.group || !history.events.length) return history;
  const until = options.trial.truncated ? history.duration : history.lastArrival ?? openingEnd;
  const plan = until < history.duration ? replayPlan(options, until) : history;
  const first = history.events[0].t;
  if (plan.duration - first <= 10) return plan;

  // Auto preserves the first two seconds of propagation at ½×, then
  // compresses long waits and dense repeats. The slider, packet times
  // and delivery counts remain on the unmodified simulation clock.
  const split = first + 2;
  const anchor = plan.toView(first);
  const after = anchor + 2 * (split - first);
  const shift = after - plan.toView(split);
  return {
    ...plan,
    speed: 'auto',
    toView: (t) =>
      t <= first ? plan.toView(t) : t <= split ? anchor + 2 * (t - first) : plan.toView(t) + shift,
    fromView: (v) =>
      v <= anchor ? plan.fromView(v) : v <= after ? first + (v - anchor) / 2 : plan.fromView(v - shift),
  };
}

export function replayClock(plan) {
  return liveClock(plan.duration, plan.start, plan.speed, plan);
}

// Only playback advances this observer. Seeking is for inspection. A replay
// after the first result can continue through the entire forwarding tail.
export function replayNotifications({ completeAt }, { onDelivered, onFinish }) {
  let shown = false;
  return (before, current) => {
    if (!before.done && current.done) {
      shown = true;
      onFinish?.();
    } else if (!shown && before.time < completeAt && completeAt <= current.time) {
      shown = true;
      onDelivered?.(completeAt);
    }
  };
}

const icons = {
  Play: 'M6 4v16l14-8z',
  Pause: 'M5 4h5v16H5zM14 4h5v16h-5z',
  Replay: 'M5 5a10 10 0 1 1-2.9 8h3.1A7 7 0 1 0 7 7l3 3H2V2z',
  Previous: 'M4 5h3v14H4zM20 5v14L8 12z',
  Next: 'M17 5h3v14h-3zM4 5v14l12-7z',
  More: 'M2 10h4v4H2zM10 10h4v4h-4zM18 10h4v4h-4z',
  Close: 'M5 6.5 6.5 5 12 10.5 17.5 5 19 6.5 13.5 12 19 17.5 17.5 19 12 13.5 6.5 19 5 17.5 10.5 12z',
};
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
const seconds = (t) => t.toFixed(t < 10 ? 3 : t < 100 ? 2 : 1);
const compactSeconds = (t) => t.toFixed(t < 1 ? 2 : 1);
const tone = (event) => (event.reply ? 'ack' : event.wave ? 'relay' : 'source');

// A local ACK of ACK has its own airtime. Only a decoded return ACK in
// trial.backward can mark the original DM confirmed.
export function transmissionLabel(event, dm) {
  if (event.receipt) return 'ACK of ACK';
  if (event.reply) return event.wave ? 'Forwarding ACK' : event.retry ? 'Retrying ACK' : 'Sending ACK';
  if (event.wave) return event.opaque ? 'Encrypted relay' : 'Forwarding';
  return event.retry ? (dm ? 'Retrying DM' : 'Retrying broadcast') : 'Sending';
}

export function broadcastStatus(trial) {
  const attempts = trial.originAttempts;
  if (!attempts) return trial.truncated ? 'No send before cutoff' : 'Sender never got on air';
  const sends = attempts + (attempts === 1 ? ' send' : ' sends');
  const echo =
    trial.echo == null
      ? trial.truncated
        ? 'No relay heard by cutoff'
        : 'No relay heard'
      : 'Relay heard at ' + seconds(trial.echo) + ' s';
  return sends + ' · ' + echo;
}

// During a single-send story the main readout follows the recipients.
// Relay activity can continue for a long time after the message arrived.
// Never let a later relay replace delivery or imply that a DM was read.
export function scenarioProgress(state, { trial, audience }, dm) {
  const { index, done, received, total, confirmed, lastArrival } = state;
  if (index < 0) return !done ? 'Waiting to send' : trial.truncated ? 'Still queued' : 'Not sent';
  if (!done && !received && state.active && !trial.events[index].wave)
    return trial.events[index].retry ? 'Retrying' : 'Sending';
  if (total === 1) {
    if (!done && !received && state.forwarders)
      return state.forwarders + (state.forwarders === 1 ? ' radio forwarded it' : ' radios forwarded it');
    if (!received) return !done ? 'Waiting for delivery' : trial.truncated ? 'Unresolved' : 'Not delivered';
    if (dm && confirmed) return 'Delivery confirmed';
    if (dm && done) return trial.truncated ? 'Delivered · No ACK by cutoff' : 'Delivered · No confirmation';
    return (
      'Delivered in ' +
      (lastArrival < 1 ? Math.round(lastArrival * 1000) + ' ms' : lastArrival.toFixed(1) + ' s')
    );
  }
  const count = received + ' of ' + total;
  if (done && trial.truncated && received < total) return count + ' by time limit';
  return (
    count +
    (audience?.length ? ' friends reached' : state.overview ? ' handhelds reached' : ' radios reached')
  );
}

export function createReplay(element, options) {
  const { trial, source, radioName, title, onSeek, onDetails, onClose } = options;
  const dm = !!trial.routing || !!trial.backward;
  const history = replayPlan(options);
  const compact = hopOverview(trial, history, options.hops);
  const deliveryPlan = groupPlayback(options, history, compact.duration);
  let plan = deliveryPlan;
  let { events, duration } = plan;
  const start = plan.start;
  const introEnd = options.group ? duration : compact.duration;
  // Cue playback at first TX, then pause scenarios for Review without
  // discarding subsequent relays or shifting the time axis.
  let opening = !!options.review && introEnd < duration;
  compact.duration = duration;
  compact.partial = false;
  compact.comparison = options.comparison;
  const guide = options.review ? buildSteps({ ...options, dm }) : null;
  let guided = false,
    page = -1,
    stepState,
    stepClock,
    unwatchStep;
  const overview = compact;
  let span = duration - start;
  const percent = (time) => (span ? (100 * (time - start)) / span : 0) + '%';
  let timer = replayClock(plan);
  timer.seek(compact.start);
  const bar = document.createElement('section');
  const simple = options.review;
  bar.className = 'replay-bar glass' + (simple ? ' replay-simple' : '');
  bar.setAttribute('aria-label', 'Packet replay');
  const header = `
    <div class="replay-header">
      <strong></strong>
      ${simple ? '<div class="replay-modes" role="group" aria-label="Playback mode"><button class="replay-live" aria-pressed="true">Timeline</button><button class="replay-guided" aria-pressed="false">Steps</button></div>' : '<button type="button" class="replay-details">Delivery</button>'}
      <button type="button" class="replay-close" aria-label="Close replay" title="Return to editing">${icon('Close')}</button>
    </div>
    <div class="replay-message" hidden></div>`;
  const hops = simple
    ? `<div class="replay-hops" role="group" aria-label="Distinct transmitters per hop">
    ${compact.groups.map((_, h) => `<button type="button" aria-pressed="false" style="--hop:${hopColor(h)}" title="Highlight ${hopName(h)} links"><span>${hopName(h)}</span><b>0</b></button>`).join('')}
  </div>`
    : '';
  const packet = `
    <div class="replay-status">
      <div class="replay-event"><b></b><span></span></div>
      <div class="replay-delivery"><b></b><span></span></div>
    </div>
    <div class="replay-stats"><span></span><span></span></div>`;
  const scrub = `
    <div class="replay-scrub">
      <div class="replay-ticks" aria-hidden="true"></div>
      <input type="range" class="replay-seek" aria-label="Playback time" min="0" step="any" value="0">
    </div>`;
  const previous = `<button type="button" class="replay-prev" aria-label="Previous transmission" title="Previous transmission">${icon('Previous')}</button>`;
  const playControl = '<button type="button" class="replay-play"></button>';
  const following = `<button type="button" class="replay-next" aria-label="Next transmission" title="Next transmission">${icon('Next')}</button>`;
  const elapsed = `<div class="replay-clock" role="timer" title="Elapsed time since the request / ${trial.truncated ? 'observation cutoff' : 'end of the last recorded transmission'}"><b></b><span> / ${seconds(duration)} s</span></div>`;
  const rates = `
      <select class="replay-speed" aria-label="Playback speed" title="1× plays in real time. Auto shortens long exchanges.">
        <option value="1">1×</option><option value="0.5" selected>½×</option><option value="0.25">¼×</option>
        <option value="2">2×</option><option value="4">4×</option>${simple && !options.group ? '' : '<option value="auto">Auto</option>'}
      </select>`;
  bar.innerHTML = simple
    ? `${header}
      <div class="replay-caption" aria-live="polite"><b></b><span></span></div>
      <input class="step-seek" type="range" aria-label="Step progress" min="0" max="1" value="0" step="any" disabled>
      ${hops}
      <div class="replay-summary"><b class="replay-progress"></b>${elapsed}</div>
      <div class="replay-packets" hidden>
        ${packet}
        <div class="replay-controls replay-steps">${previous}${following}<span>Step by transmission</span></div>
      </div>
      <div class="replay-controls replay-main">
        <button class="replay-back" aria-label="Previous step">${icon('Previous')}</button>
        ${playControl}${scrub}
        <button type="button" class="replay-more" aria-label="Transmission details" title="Transmission details" aria-expanded="false">${icon('More')}</button>
        ${rates}<button type="button" class="replay-details">Review</button>
      </div>`
    : `${header}${packet}${scrub}<div class="replay-controls">${previous}${playControl}${following}${elapsed}${rates}</div>`;
  element.replaceChildren(bar);
  const find = (name) => bar.querySelector('.replay-' + name);
  const playButton = find('play'),
    prev = find('prev'),
    next = find('next');
  const range = find('seek'),
    speed = find('speed'),
    clock = find('clock b'),
    endTime = find('clock span');
  const stats = find('stats'),
    status = find('event'),
    delivery = find('delivery');
  const heading = find('header strong');
  heading.textContent = heading.title = title || 'Packet replay';
  const line = find('message');
  stats.title =
    'Distinct radios that forwarded the message. Delivery is the first full decode at each intended radio. Further relays and acknowledgments can follow.';
  status.title =
    'Colors indicate the transmitting hop. Each sweep illustrates coverage during packet airtime.';
  const hopRow = find('hops');
  const beacons = simple
    ? trial.forward
        .slice(options.users)
        .map((r) => r?.at)
        .filter(Number.isFinite)
        .sort((a, b) => a - b)
    : [];
  const hopButtons = Array.from(hopRow?.children ?? []);
  const stepSeek = bar.querySelector('.step-seek');
  // A direct delivery can have an ACK without using every allowed hop.
  // Keep the unused hop slots visible and give the reply its own button.
  const liveHops = hopButtons.slice();
  if (guide?.steps.at(-1)?.ack) {
    const ack = hopButtons[0].cloneNode(true);
    ack.hidden = true;
    hopRow.append(ack);
    hopButtons.push(ack);
  }
  const stepIndex = (h) => (h === liveHops.length ? guide.steps.length - 1 : h <= guide.lastHop ? h : -1);
  for (const [h, button] of hopButtons.entries()) {
    button.onclick = () => {
      if (guided) return startStep(stepIndex(h));
      stopFade();
      compact.highlight = compact.highlight === h ? -1 : h;
      for (const [i, entry] of hopButtons.entries())
        entry.setAttribute('aria-pressed', i === compact.highlight);
      onSeek(state.time, overview);
    };
  }
  function updateHops(time) {
    let active = 0,
      total = 0;
    for (const event of events) {
      if (event.t > time) break;
      if (!event.reply && !event.receipt && event.end > time) active |= 1 << event.wave;
    }
    for (let h = 0; h < liveHops.length; h++) {
      const button = hopButtons[h];
      const count = through(compact.senders[h], time);
      total += through(compact.groups[h], time);
      if (button.count !== count) {
        button.count = count;
        write(button.lastElementChild, count + ' sent');
        button.setAttribute(
          'aria-label',
          hopName(h) + ' · ' + count + ' transmitting radios. Highlight links',
        );
        button.classList.toggle('reached', count > 0);
      }
      button.classList.toggle('sending', !state.done && !!(active & (1 << h)));
    }
    options.onReach?.(total, through(beacons, time), time, overview?.comparison);
  }
  const report = find('details'),
    progress = find('progress'),
    packets = find('packets'),
    more = find('more'),
    ticks = find('ticks');
  function showPackets(visible) {
    range.max = span || 1;
    range.setAttribute('aria-label', 'Time since request');
    if (options.group && !trial.truncated)
      clock.parentElement.title = plan === deliveryPlan
        ? plan.lastArrival == null ? 'Opening exchange · no group deliveries' : 'Elapsed time / last group delivery'
        : 'Elapsed time / last recorded transmission';
    more?.setAttribute('aria-expanded', String(visible));
    range.disabled = speed.disabled = playButton.disabled = !span;
    if (simple) {
      packets.hidden = !visible;
      hopRow.hidden = visible;
    }
    ticks.hidden = simple && !visible;
    // Hundreds of relay ticks can wait until someone opens the packet view.
    if (ticks.hidden || !span || ticks.childElementCount) return;
    ticks.innerHTML = events
      .map((e) => `<i style="color:${hopColor(e.wave)};left:${percent(e.t)}"></i>`)
      .join('');
  }
  showPackets(false);

  let unwatch = followVisibility(timer),
    settling = false;
  let state = plan.at(timer.time),
    frame,
    destroyed = false;
  const write = (node, text) => {
    if (node.textContent !== text) node.textContent = text;
  };
  function showTime(time) {
    write(clock, seconds(time));
    write(endTime, ' / ' + seconds(duration) + ' s');
  }
  // Selecting a transmission from Delivery opens the original packet
  // history, even for a relay well after the last friend received a copy.
  // Replay returns to the conversation. Scrubbing never changes scope.
  function usePlan(nextPlan) {
    if (plan === nextPlan) return;
    unwatch();
    plan = nextPlan;
    events = plan.events;
    duration = compact.duration = plan.duration;
    span = duration - start;
    timer = replayClock(plan);
    unwatch = followVisibility(timer);
    speed.value = plan.speed;
    ticks.replaceChildren();
    showPackets(simple && !packets.hidden);
  }
  function describe() {
    const { index, active, received, total, confirmed, forwarders, lastArrival } = state;
    const done = state.done;
    const running = timer.playing;
    const event = events[index];
    const missed = total - received;
    const cutoff = done && trial.truncated;
    const finalMiss = done && !cutoff && missed > 0 && duration > 0;
    write(report, simple ? 'Review' : finalMiss ? missed + ' missed ›' : 'Delivery');
    report.dataset.tone = finalMiss ? 'miss' : '';
    let message = '';
    if (!done && options.group && timer.speed === 'auto')
      message = 'Auto skips ahead · Clock shows simulated time';
    else if (!simple && done && plan.duration < history.duration)
      message = 'Later copies in ' + (finalMiss ? 'Transmission order' : 'Delivery → Transmission order');
    else if (!simple && done && !dm && trial.broadcastAck) message = broadcastStatus(trial);
    if (line.hidden !== !message) line.hidden = !message;
    write(line, message);
    prev.disabled = state.previous < 0;
    next.disabled = state.next < 0 || state.done;
    const label = running ? 'Pause' : state.done && span ? 'Replay' : 'Play';
    if (playButton.textContent !== label) playButton.innerHTML = icon(label) + label;
    if (simple) {
      write(
        progress,
        index < 0 && !done && events.length
          ? 'Queued · sends at ' + compactSeconds(events[0].t) + ' s'
          : scenarioProgress(state, options, dm),
      );
      progress.dataset.tone = finalMiss ? 'miss' : received === total ? 'source' : '';
      if (packets.hidden) return;
    }
    write(
      stats.firstElementChild,
      forwarders + (forwarders === 1 ? ' radio forwarded' : ' radios forwarded'),
    );
    write(
      stats.lastElementChild,
      received
        ? (total === 1 ? 'Delivered at ' : 'Last delivery at ') + seconds(lastArrival - start) + ' s'
        : cutoff
          ? 'Unresolved at cutoff'
          : done
            ? 'No delivery'
            : 'No delivery yet',
    );
    const paused = !running && !done && state.time > start ? 'Paused · ' : '';
    let sender = radioName(source),
      action = 'Waiting',
      note = events.length ? 'First send at ' + seconds(events[0].t) + ' s' : '',
      color = 'wait';
    if (!events.length) {
      action = !done ? 'Queued' : cutoff ? 'Pending' : 'Unsent';
      const failure = { rejected: 'Queue full', evicted: 'Replaced in queue' };
      note = !done
        ? 'Waiting for first send'
        : cutoff
          ? 'Still queued at cutoff'
          : (failure[trial.forward[source]?.reason] ?? 'No transmission recorded');
      color = !done || cutoff ? 'wait' : 'miss';
    } else if (event) {
      sender = radioName(event.from);
      color = tone(event);
      action = (event.wave ? hopName(event.wave) + ' · ' : '') + transmissionLabel(event, dm);
      const seq = `TX ${index + 1}/${history.events.length}`;
      if (done) {
        const target = options.friend;
        const problems = {
          weak: 'Signal too weak',
          locked: 'Receiver already synchronized',
          collision: 'Overlapping signals',
          halfDuplex: 'Radio was transmitting',
          unsent: 'Never sent',
          cutoff: 'Run ended during send',
          queued: 'Still queued',
          evicted: 'Replaced in queue',
          rejected: 'Queue full',
        };
        if (cutoff && missed) {
          sender = target >= 0 ? radioName(target) : missed + ' unresolved';
          action = 'Time limit';
          color = 'wait';
          note = active ? 'Run ended during send' : 'Run ended with packets pending';
        } else if (target >= 0) {
          sender = radioName(target);
          action = received ? 'Received' : 'Missed';
          color = received ? 'source' : 'miss';
          const miss = received ? trial.backward?.[source] : trial.forward[target];
          if (cutoff && trial.backward && !confirmed) note = 'No ACK before cutoff';
          else if (!received || (trial.backward && !confirmed)) {
            note = (received ? 'ACK · ' : '') + (problems[miss?.reason] ?? 'See delivery details');
          } else note = (confirmed ? 'ACK returned' : 'Broadcast delivered') + ' · ' + events.length + ' TX';
        } else {
          const firstMiss = plan.missedIds[0];
          sender = missed
            ? radioName(firstMiss)
            : options.audience?.length
              ? 'Group reached'
              : 'Everyone reached';
          color = missed ? 'miss' : 'source';
          action = missed ? (missed === 1 ? 'Missed' : '+' + (missed - 1) + ' more missed') : '';
          const area = options.nodes?.[firstMiss]?.name;
          note = missed
            ? [area, problems[trial.forward[firstMiss]?.reason] ?? 'See delivery'].filter(Boolean).join(' · ')
            : cutoff
              ? 'More packets pending at cutoff'
              : 'Tap a radio to see its route';
        }
      } else if (!active) {
        color = 'wait';
        action = 'Sent';
        note =
          state.next < 0
            ? `${seq} · More packets pending`
            : `${seq} · Next at ${seconds(events[state.next].t - start)} s`;
      } else if (event.receipt) {
        note = `${seq} · Local reply only`;
      } else if (event.wave) {
        note = `${seq} · Heard from ${radioName(event.parent)}`;
      } else if (trial.routing) {
        const via = event.via >= 0 ? 'Next hop ' + radioName(event.via) : 'Flood';
        note = `${seq} · ${via}`;
      } else {
        note = `${seq} · ${event.retry ? 'Broadcast retry' : event.reply ? 'Confirming receipt' : 'Original message'}`;
      }
    }
    status.dataset.tone = color;
    status.style.color = active && !done ? hopColor(event.wave) : '';
    write(status.firstElementChild, sender + (action ? ' · ' + action : ''));
    write(status.lastElementChild, paused + note);
    const missedAck = done && !cutoff && trial.backward && !confirmed;
    delivery.dataset.tone = confirmed
      ? 'ack'
      : missedAck || (done && !cutoff && !received)
        ? 'miss'
        : received
          ? 'source'
          : 'wait';
    write(delivery.firstElementChild, received + ' / ' + total);
    write(
      delivery.lastElementChild,
      !dm
        ? 'Received'
        : confirmed
          ? 'ACK received'
          : cutoff
            ? received
              ? 'ACK unknown'
              : 'Unresolved'
            : missedAck
              ? 'No ACK'
              : received
                ? 'Awaiting ACK'
                : done
                  ? 'Missed'
                  : 'Waiting',
    );
  }
  function render(value, playback = false, pauseForReview = false) {
    const before = state;
    state = { ...value, overview: true };
    const { time, index, received, active, confirmed, done } = state;
    range.value = time - start;
    range.style.setProperty('--value', percent(time));
    range.setAttribute(
      'aria-valuetext',
      seconds(time - start) + ' seconds since request',
    );
    showTime(time);
    if (simple) updateHops(time);
    if (
      !timer.playing ||
      before.index !== index ||
      before.active !== active ||
      before.received !== received ||
      before.forwarders !== state.forwarders ||
      before.confirmed !== confirmed ||
      before.previous !== state.previous ||
      done
    )
      describe();
    draw(time, done && !playback ? trailLength : 0);
    if (playback && !destroyed) {

      // Let the final receivers light up before the result sheet opens.
      if (!before.done && (done || pauseForReview)) {
        const end = performance.now();
        settling = true;
        const fade = (now) => {
          if (destroyed || !settling) return;
          const tail = Math.min(1, Math.max(0, now - end) / 1800) * trailLength;
          draw(time, tail);
          if (tail < trailLength) frame = requestAnimationFrame(fade);
          else {
            settling = false;
            options.onFinish?.();
          }
        };
        frame = requestAnimationFrame(fade);
      }
    }
  }
  function draw(time, tail) {
    overview.settle = tail;
    onSeek(time, overview, tail);
  }
  function tick(now) {
    if (destroyed) return;
    const time = timer.tick(now);
    if (opening && time >= introEnd) {
      opening = false;
      timer.seek(introEnd);
      render(plan.at(introEnd), true, true);
    } else render(plan.at(time), true);
    if (!destroyed && timer.playing) frame = requestAnimationFrame(tick);
  }
  function stopFade() {
    if (!settling) return;
    settling = false;
    cancelAnimationFrame(frame);
    draw(state.time, trailLength);
  }
  // The guide and the chronological replay have independent playheads.
  // Pausing or switching views never seeks a running packet clock.
  function renderStep() {
    if (!guided || destroyed) return;
    const previous = stepState;
    stepState = stepFrame(guide, page, stepClock?.time ?? 0, trial);
    onSeek(stepState.time, { ...compact, guide: stepState, highlight: -1 });
    stepSeek.disabled = page < 0;
    if (page >= 0) {
      const fraction = stepClock.time / stepState.step.duration;
      stepSeek.value = fraction;
      stepSeek.style.setProperty('--value', fraction * 100 + '%');
    } else {
      stepSeek.value = 0;
      stepSeek.style.setProperty('--value', '0%');
    }
    if (
      stepClock.playing &&
      previous?.caption.headline === stepState.caption.headline &&
      previous?.caption.text === stepState.caption.text &&
      previous.count === stepState.count &&
      previous.index === page &&
      previous.done === stepState.done
    )
      return;
    const { caption, count } = stepState;
    write(find('caption b'), caption.headline);
    write(find('caption span'), caption.text);
    bar.style.setProperty('--step-color', stepState.step?.ack ? '#ffbf57' : hopColor(Math.max(0, page)));
    const action =
      page < 0 ? 'Direct' : page + 1 < guide.steps.length ? guide.steps[page + 1].name : 'Replay';
    if (playButton.textContent !== action)
      playButton.innerHTML = icon(action === 'Replay' ? 'Replay' : 'Play') + action;
    playButton.disabled = !guide.steps.length;
    speed.disabled = !guide.steps.length;
    find('back').disabled = page < 0;
    let total = 0;
    for (const [h, button] of hopButtons.entries()) {
      const index = stepIndex(h);
      const s = guide.steps[index];
      const selected = !!s && index === page;
      button.hidden = !s;
      write(button.firstElementChild, s?.name ?? hopName(h));
      button.style.setProperty('--hop', s?.ack ? '#ffbf57' : hopColor(h));
      const value = selected ? count : s && index < page ? s.heard.length : null;
      total += value ?? 0;
      write(button.lastElementChild, s ? s.senders.size + ' sent' : '–');
      button.disabled = !s;
      button.setAttribute('aria-pressed', selected);
      button.setAttribute(
        'aria-label',
        (s?.name ?? hopName(h)) +
          (s ? ' · ' + s.senders.size + ' transmitting radios' : '') +
          (s ? ' · Play step' : ' · No transmission'),
      );
      button.title = s ? 'Play ' + s.name : 'No transmission';
      button.classList.toggle('reached', value > 0);
      button.classList.remove('sending');
      button.count = undefined;
    }
    const completed = Math.min(guide.lastHop, stepState.revealed ? page : page - 1);
    options.onReach?.(total, 0, completed, compact.comparison?.byHop, stepState);
  }
  function stepTick(now) {
    if (!guided || destroyed) return;
    stepClock.tick(now);
    renderStep();
    if (stepClock.playing) frame = requestAnimationFrame(stepTick);
  }
  function startStep(h, animate = true) {
    if (h >= guide.steps.length) return;
    cancelAnimationFrame(frame);
    unwatchStep?.();
    page = h;
    const duration = guide.steps[h]?.duration ?? 0;
    const rate = speed.value === 'auto' ? 0.5 : Number(speed.value);
    stepClock = liveClock(duration, animate ? 0 : duration, rate, { start: 0 });
    unwatchStep = followVisibility(stepClock);
    if (h >= 0 && animate) {
      stepClock.play(performance.now());
      frame = requestAnimationFrame(stepTick);
    }
    renderStep();
  }
  function mode(steps) {
    if (!simple || guided === steps) return;
    pause();
    if (steps) showPackets(false);
    guided = steps;
    bar.classList.toggle('guided', steps);
    find('guided').setAttribute('aria-pressed', steps);
    find('live').setAttribute('aria-pressed', !steps);
    if (steps) startStep(guide.steps.length ? 0 : -1);
    else {
      for (const [h, button] of hopButtons.entries()) {
        button.hidden = h >= compact.groups.length;
        if (button.hidden) continue;
        write(button.firstElementChild, hopName(h));
        button.style.setProperty('--hop', hopColor(h));
        button.disabled = false;
        button.title = 'Highlight ' + hopName(h) + ' links';
        button.setAttribute('aria-pressed', h === compact.highlight);
      }
      showPackets(false);
      render(plan.at(timer.time));
    }
  }
  function play() {
    if (guided) return startStep(page + 1 < guide.steps.length ? page + 1 : 0);
    stopFade();
    if (destroyed || timer.playing || !span) return;
    if (state.done) cue();
    if (state.done) return;
    timer.play(performance.now());
    describe();
    frame = requestAnimationFrame(tick);
  }
  function pause() {
    if (guided) {
      if (stepClock?.playing) {
        cancelAnimationFrame(frame);
        stepClock.pause(performance.now());
        renderStep();
      }
      return;
    }
    stopFade();
    if (destroyed || !timer.playing) return;
    cancelAnimationFrame(frame);
    timer.pause(performance.now());
    render(plan.at(timer.time));
  }
  function cue() {
    usePlan(deliveryPlan);
    timer.seek(compact.start);
    opening = !!simple && introEnd < duration;
    render(plan.at(timer.time));
  }
  function seek(seconds, index, inspect = false) {
    if (guided) mode(false);
    if (destroyed) return;
    stopFade();
    cancelAnimationFrame(frame);
    opening = false;
    if (inspect && (index != null || seconds > duration)) usePlan(history);
    timer.seek(seconds);
    render(plan.at(timer.time, index));
  }
  function step(i) {
    if (events[i]) seek(events[i].t, i);
  }
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    unwatchStep?.();
    settling = false;
    unwatch();
    cancelAnimationFrame(frame);
    timer.pause(performance.now());
    bar.remove();
  }

  playButton.onclick = () => (!guided && timer.playing ? pause() : play());
  if (simple) {
    find('guided').onclick = () => mode(true);
    find('live').onclick = () => mode(false);
    find('back').onclick = () => startStep(page - 1, false);
    stepSeek.onpointerdown = pause;
    stepSeek.oninput = () => {
      if (!guided || page < 0) return;
      cancelAnimationFrame(frame);
      stepClock.seek(stepSeek.valueAsNumber * guide.steps[page].duration);
      renderStep();
    };
  }
  if (more) more.onclick = () => { showPackets(packets.hidden); describe(); };
  prev.onclick = () => (state.previous < 0 ? seek(start) : step(state.previous));
  next.onclick = () => step(state.next);
  range.onpointerdown = pause;
  range.oninput = () => {
    // Native range controls can round a fractional maximum just below the
    // final packet end. Snap only slider input, keeping event timestamps exact.
    const t = range.valueAsNumber + start;
    seek(duration - t <= 1e-7 ? duration : t - start <= 1e-7 ? start : t);
  };
  speed.value = plan.speed;
  speed.onchange = () => {
    const playing = timer.playing;
    const value = speed.value === 'auto' ? 'auto' : Number(speed.value);
    plan.speed = value;
    timer.rate(value, performance.now());
    stepClock?.rate(value === 'auto' ? 0.5 : value, performance.now());
    if (playing) render(plan.at(timer.time), true);
    if (!guided) describe();
  };
  find('details').onclick = () => {
    pause();
    onDetails();
  };
  find('close').onclick = () => {
    pause();
    onClose();
  };
  render(state);
  return {
    play,
    pause,
    seek(seconds, index) {
      // Review opens on the final frame of the story. An explicit
      // packet or receiver timestamp may be in the longer relay log.
      if (seconds === 'end') seek(duration);
      else seek(seconds, index, true);
    },
    destroy,
    get start() {
      return start;
    },
    restart() {
      pause();
      if (guided) return startStep(0);
      compact.highlight = -1;
      for (const button of hopButtons) button.setAttribute('aria-pressed', 'false');
      cue();
      play();
    },
    get duration() {
      return duration;
    },
    get guided() {
      return guided;
    },
    get overview() {
      return guided ? { ...compact, guide: stepState, highlight: -1 } : overview;
    },
    get time() {
      return guided ? stepState.time : state.time;
    },
    get playing() {
      return guided ? stepClock.playing : timer.playing;
    },
  };
}
