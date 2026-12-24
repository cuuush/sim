import { hopName, hopColor, hopOverview, through, replayScale, trailLength } from './hops.mjs';
import { followVisibility, liveClock } from './live.mjs';
import { transmitterColors } from './pulse.mjs';

// Auto changes viewing speed only. Merge overlapping frames first, then
// stretch short transmissions and give even very long waits a bounded share
// of the replay. Scrubbing, the time display and 1× always use simulation time.
function viewingClock(events, limit, scenario) {
  // Start a scenario at the first actual transmission. Keep every timestamp
  // relative to the request so the queue delay stays in delivery metrics.
  // If nothing was sent, there is no animation to watch.
  const firstSend = events[0]?.t ?? (Number.isFinite(limit) ? limit : 0);
  const origin = scenario ? firstSend : 0;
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
    speed: scenario ? 0.5 : 1,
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

export function replayPlan({ trial, users, audience = [], source, scenario = false }) {
  const { forward, backward } = trial;
  const limit =
    trial.truncated && Number.isFinite(trial.observationEnd) ? Math.max(0, trial.observationEnd) : Infinity;
  const events = limit === Infinity ? trial.events : trial.events.filter((e) => e.t <= limit);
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
    if (dm && done && !state.overview) return 'Delivered · No confirmation';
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
  const plan = replayPlan(options);
  const { start, events } = plan;
  const compact = options.review ? hopOverview(trial, plan, options.hops) : null;
  if (compact) compact.comparison = options.comparison;
  // The compact and packet decks use the same timestamps. Opening the
  // packet deck restores the entire observation, including late replies.
  let overview = compact;
  let duration = (overview ?? plan).duration;
  let span = duration - start;
  const percent = (time) => (span ? (100 * (time - start)) / span : 0) + '%';
  let timer = replayClock(overview ?? plan);
  const notify = replayNotifications(plan, options);
  const colors = transmitterColors(events);
  const bar = document.createElement('section');
  const simple = options.review;
  bar.className = 'replay-bar glass' + (simple ? ' replay-simple' : '');
  bar.setAttribute('aria-label', 'Packet replay');
  const header = `
    <div class="replay-header">
      <strong></strong>
      <button type="button" class="replay-details">Delivery</button>
      <button type="button" class="replay-close" aria-label="Close replay" title="Return to editing">${icon('Close')}</button>
    </div>
    <div class="replay-message" hidden></div>`;
  const hops = compact
    ? `<div class="replay-hops" role="group" aria-label="Radios first reached at each hop, including encrypted copies">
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
      <select class="replay-speed" aria-label="Playback speed" title="1× plays in real time. Auto stretches short packets and shortens long waits.">
        <option value="1" selected>1×</option><option value="0.5">½×</option><option value="0.25">¼×</option>
        <option value="2">2×</option><option value="4">4×</option><option value="auto">Auto</option>
      </select>`;
  bar.innerHTML = simple
    ? `${header}${hops}
      <div class="replay-summary"><b class="replay-progress"></b>${elapsed}</div>
      <div class="replay-packets" hidden>
        ${packet}
        <div class="replay-controls replay-steps">${previous}${following}<span>Speed</span>${rates}</div>
      </div>
      <div class="replay-controls replay-main">
        ${playControl}${scrub}
        <button type="button" class="replay-more" aria-label="Packet details and playback speed" title="Packet details and playback speed" aria-expanded="false">${icon('More')}</button>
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
    'Colors match the transmitting radios. Each sweep illustrates coverage during packet airtime.';
  const hopRow = find('hops');
  const beacons = simple
    ? trial.forward
        .slice(options.users)
        .map((r) => r?.at)
        .filter(Number.isFinite)
        .sort((a, b) => a - b)
    : [];
  const hopButtons = Array.from(hopRow?.children ?? []);
  for (const [h, button] of hopButtons.entries()) {
    button.onclick = () => {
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
    for (let h = 0; h < hopButtons.length; h++) {
      const button = hopButtons[h];
      const count = through(compact.groups[h], time);
      total += count;
      if (button.count !== count) {
        button.count = count;
        write(button.lastElementChild, String(count));
        button.setAttribute(
          'aria-label',
          hopName(h) + ' · ' + count + ' radios first reached. Highlight links',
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
  range.min = start;
  function showPackets(visible) {
    range.max = span ? duration : start + 1;
    range.disabled = speed.disabled = playButton.disabled = !span;
    if (simple) {
      packets.hidden = !visible;
      hopRow.hidden = visible;
      more.setAttribute('aria-expanded', String(visible));
    }
    ticks.hidden = !visible;
    // Hundreds of relay ticks can wait until someone opens the packet view.
    if (!visible || !span || ticks.childElementCount) return;
    ticks.innerHTML = events
      .map((e) => `<i style="color:${colors.get(e.from).hex};left:${percent(e.t)}"></i>`)
      .join('');
  }
  showPackets(!simple);

  let unwatch = followVisibility(timer),
    settling = false;
  let state = plan.at(start),
    frame,
    destroyed = false;
  const write = (node, text) => {
    if (node.textContent !== text) node.textContent = text;
  };
  function showTime(time) {
    if (overview) {
      write(clock, compactSeconds(time) + ' s');
      write(endTime, ' · ' + (timer.speed === 'auto' ? 'Auto' : speed.selectedOptions[0].textContent));
    } else {
      write(clock, seconds(time));
      write(endTime, ' / ' + seconds(duration) + ' s');
    }
  }
  function describe() {
    const { index, active, done, received, total, confirmed, forwarders, lastArrival } = state;
    const running = timer.playing;
    const event = events[index];
    const missed = total - received;
    const cutoff = done && trial.truncated;
    const finalMiss = done && !cutoff && missed > 0 && duration > 0;
    write(report, simple ? 'See result' : finalMiss ? missed + ' missed ›' : 'Delivery');
    report.dataset.tone = finalMiss ? 'miss' : '';
    const message = !simple && done && !dm && trial.broadcastAck ? broadcastStatus(trial) : '';
    if (line.hidden !== !message) line.hidden = !message;
    write(line, message);
    prev.disabled = state.previous < 0;
    next.disabled = state.next < 0 || (overview && state.done);
    const label = running ? 'Pause' : done && span ? 'Replay' : 'Play';
    if (playButton.textContent !== label) playButton.innerHTML = icon(label) + label;
    if (simple) {
      write(progress, scenarioProgress(state, options, dm));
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
        ? (total === 1 ? 'Delivered at ' : 'Last delivery at ') + seconds(lastArrival) + ' s'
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
      const seq = `TX ${index + 1}/${events.length}`;
      if (done) {
        const target = options.friend;
        const problems = {
          weak: 'Signal too weak',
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
            : `${seq} · Next at ${seconds(events[state.next].t)} s`;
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
    status.style.color = active && !done ? colors.get(event.from).hex : '';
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
  function render(value, playback = false) {
    const before = state;
    state = overview ? { ...value, done: value.time >= duration, overview: true } : value;
    const { time, index, received, active, confirmed, done } = state;
    range.value = time;
    range.style.setProperty('--value', percent(time));
    range.setAttribute('aria-valuetext', seconds(time) + ' seconds since request');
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
    if (overview) overview.settle = done && !playback ? trailLength : 0;
    onSeek(time, overview);
    if (playback && !destroyed) {
      // Let the final receivers light up before the result sheet opens.
      if (overview && !before.done && done) {
        const end = performance.now();
        settling = true;
        const fade = (now) => {
          if (destroyed || !settling) return;
          overview.settle = Math.min(1, Math.max(0, now - end) / 1350) * trailLength;
          onSeek(time, overview);
          if (overview.settle < trailLength) frame = requestAnimationFrame(fade);
          else {
            settling = false;
            options.onFinish?.();
          }
        };
        frame = requestAnimationFrame(fade);
      } else if (!overview) notify(before, state);
    }
  }
  function tick(now) {
    if (destroyed) return;
    render(plan.at(timer.tick(now)), true);
    if (!destroyed && timer.playing) frame = requestAnimationFrame(tick);
  }
  function stopFade() {
    if (!settling) return;
    settling = false;
    cancelAnimationFrame(frame);
    overview.settle = trailLength;
    onSeek(state.time, overview);
  }
  function play() {
    stopFade();
    if (destroyed || timer.playing || !span) return;
    if (state.done) render(plan.at(start));
    timer.play(performance.now());
    describe();
    frame = requestAnimationFrame(tick);
  }
  function pause() {
    stopFade();
    if (destroyed || !timer.playing) return;
    cancelAnimationFrame(frame);
    timer.pause(performance.now());
    render(plan.at(timer.time));
  }
  function switchDeck(visible, at = timer.time) {
    const running = timer.playing;
    pause();
    unwatch();
    overview = visible ? null : compact;
    duration = (overview ?? plan).duration;
    span = duration - start;
    timer = replayClock(overview ?? plan);
    unwatch = followVisibility(timer);
    showPackets(visible);
    seek(at);
    if (running && !state.done) play();
  }
  function seek(seconds, index) {
    if (destroyed) return;
    stopFade();
    cancelAnimationFrame(frame);
    // An explicit packet inspection can be beyond the delivery window.
    if (overview && events[index]) {
      pause();
      switchDeck(true, seconds);
    }
    timer.seek(seconds);
    render(plan.at(timer.time, index));
  }
  function step(i) {
    if (events[i]) seek(events[i].t, i);
  }
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    settling = false;
    unwatch();
    cancelAnimationFrame(frame);
    timer.pause(performance.now());
    bar.remove();
  }

  playButton.onclick = () => (timer.playing ? pause() : play());
  if (simple) more.onclick = () => switchDeck(packets.hidden);
  prev.onclick = () => (state.previous < 0 ? seek(start) : step(state.previous));
  next.onclick = () => step(state.next);
  range.onpointerdown = pause;
  range.oninput = () => {
    // Native range controls can round a fractional maximum just below the
    // final packet end. Snap only slider input, keeping event timestamps exact.
    const t = range.valueAsNumber;
    seek(duration - t <= 1e-7 ? duration : t - start <= 1e-7 ? start : t);
  };
  speed.value = plan.speed;
  speed.onchange = () => {
    const playing = timer.playing;
    const value = speed.value === 'auto' ? 'auto' : Number(speed.value);
    plan.speed = value;
    if (compact) compact.speed = value;
    timer.rate(value, performance.now());
    if (playing) render(plan.at(timer.time), true);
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
    seek,
    destroy,
    start,
    restart() {
      pause();
      if (compact) {
        compact.highlight = -1;
        for (const button of hopButtons) button.setAttribute('aria-pressed', 'false');
      }
      if (compact && !overview) switchDeck(false, start);
      else seek(start);
      play();
    },
    get duration() {
      return duration;
    },
    get overview() {
      return overview;
    },
    get time() {
      return state.time;
    },
    get playing() {
      return timer.playing;
    },
  };
}
