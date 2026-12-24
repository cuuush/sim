// Upper bound in a sorted array of times. A reception at exactly t counts.
function through(times, t) {
  let lo = 0,
    hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// Auto changes viewing speed only. Merge overlapping frames first, then
// stretch short transmissions and give even very long waits a bounded share
// of the replay. Scrubbing, the time display and 1× always use simulation time.
function viewingClock(events) {
  const spans = [];
  let air = 0;
  for (const { t, end } of events) {
    const start = spans.at(-1)?.end ?? 0;
    if (end <= start) continue;
    if (t > start) spans.push({ end: t, idle: true });
    air += end - Math.max(start, t);
    spans.push({ end });
  }
  const scale = air ? Math.max(3.5, Math.min(10, 3.8 * Math.sqrt(air))) / air : 1;
  const simulated = [0],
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
  function convert(t, from, to) {
    if (t <= 0) return 0;
    if (t >= from.at(-1)) return to.at(-1);
    const i = through(from, t) - 1;
    return to[i] + (to[i + 1] - to[i]) * ((t - from[i]) / (from[i + 1] - from[i]));
  }
  return {
    duration: simulated.at(-1),
    toView: (t) => convert(t, simulated, viewed),
    fromView: (t) => convert(t, viewed, simulated),
  };
}

export function replayPlan({ trial, users, audience = [], source }) {
  const { events, forward, backward } = trial;
  const clock = viewingClock(events);
  const starts = events.map((event) => event.t);
  const recipients = new Set(audience.length ? audience : Array.from({ length: users }, (_, i) => i));
  recipients.delete(source);
  const arrivals = Array.from(recipients, (id) => forward[id]?.at)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const missedIds = [...recipients].filter((id) => !Number.isFinite(forward[id]?.at));
  const ack = backward?.[source]?.at;
  const last = events.findLastIndex((event) => event.end === clock.duration);

  function at(seconds, focus = -1) {
    const time = Math.min(clock.duration, Math.max(0, seconds || 0));
    // Stepping addresses individual transmissions even when two radios
    // start at precisely the same time. The RF map shows both together.
    const step = starts[focus] === time;
    const recent = step ? focus : through(starts, time) - 1;
    let index = recent;
    while (index >= 0 && events[index].end <= time) index--;
    const active = index >= 0;
    const done = time === clock.duration;
    if (!active) index = done ? last : recent;
    return {
      time,
      index,
      active,
      done,
      previous: active && index === recent ? recent - 1 : recent,
      next: recent + 1 < events.length ? recent + 1 : -1,
      received: through(arrivals, time),
      total: recipients.size,
      confirmed: Number.isFinite(ack) && ack <= time,
    };
  }
  return { ...clock, at, missedIds };
}

const icons = {
  Play: 'M6 4v16l14-8z',
  Pause: 'M5 4h5v16H5zM14 4h5v16h-5z',
  Replay: 'M5 5a10 10 0 1 1-2.9 8h3.1A7 7 0 1 0 7 7l3 3H2V2z',
  Previous: 'M4 5h3v14H4zM20 5v14L8 12z',
  Next: 'M17 5h3v14h-3zM4 5v14l12-7z',
  Close: 'M5 6.5 6.5 5 12 10.5 17.5 5 19 6.5 13.5 12 19 17.5 17.5 19 12 13.5 6.5 19 5 17.5 10.5 12z',
};
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
const seconds = (t) => t.toFixed(t < 10 ? 3 : t < 100 ? 2 : 1);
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
  if (!attempts) return 'Sender never got on air';
  const sends = attempts + (attempts === 1 ? ' send' : ' sends');
  const echo = trial.echo == null ? 'No relay heard' : 'Relay heard at ' + seconds(trial.echo) + ' s';
  return sends + ' · ' + echo;
}

export function createReplay(element, options) {
  const { trial, source, radioName, title, onSeek, onDetails, onClose } = options;
  const { events } = trial;
  const dm = !!trial.routing || !!trial.backward;
  const plan = replayPlan(options);
  const { duration } = plan;
  const bar = document.createElement('section');
  bar.className = 'replay-bar glass';
  bar.setAttribute('aria-label', 'Packet replay');
  bar.innerHTML = `
    <div class="replay-header">
      <strong></strong>
      <button type="button" class="replay-details">Delivery</button>
      <button type="button" class="replay-close" aria-label="Close replay" title="Return to editing">${icon('Close')}</button>
    </div>
    <div class="replay-message" hidden></div>
    <div class="replay-status">
      <div class="replay-event"><b></b><span></span></div>
      <div class="replay-delivery"><b></b><span></span></div>
    </div>
    <div class="replay-scrub">
      <div class="replay-ticks" aria-hidden="true"></div>
      <input type="range" class="replay-seek" aria-label="Playback time" min="0" step="any" value="0">
    </div>
    <div class="replay-controls">
      <button type="button" class="replay-prev" aria-label="Previous transmission" title="Previous transmission">${icon('Previous')}</button>
      <button type="button" class="replay-play"></button>
      <button type="button" class="replay-next" aria-label="Next transmission" title="Next transmission">${icon('Next')}</button>
      <div class="replay-clock" role="timer"><b></b><span> / ${seconds(duration)} s</span></div>
      <select class="replay-speed" aria-label="Playback speed" title="Auto slows short packets and shortens waits. 1× uses simulated time.">
        <option value="auto">Auto</option><option value="0.25">¼×</option><option value="0.5">½×</option>
        <option value="1">1×</option><option value="2">2×</option><option value="4">4×</option>
      </select>
    </div>`;
  element.replaceChildren(bar);
  const find = (name) => bar.querySelector('.replay-' + name);
  const playButton = find('play'),
    prev = find('prev'),
    next = find('next');
  const range = find('seek'),
    speed = find('speed'),
    clock = find('clock b');
  const status = find('event'),
    delivery = find('delivery');
  const heading = find('header strong');
  heading.textContent = heading.title = title || 'Packet replay';
  const line = find('message');
  line.hidden = !duration && !options.message;
  line.title =
    'The sweep shows estimated signal coverage during packet airtime. Radio travel takes only about 3.3 microseconds per kilometre.';
  const report = find('details');
  range.max = duration || 1;
  range.disabled = speed.disabled = playButton.disabled = !duration;
  if (duration)
    find('ticks').innerHTML = events
      .map((e) => `<i data-tone="${tone(e)}" style="left:${(100 * e.t) / duration}%"></i>`)
      .join('');

  let state = plan.at(0),
    frame,
    start,
    offset,
    running = false,
    destroyed = false;
  const write = (node, text) => {
    if (node.textContent !== text) node.textContent = text;
  };
  function describe() {
    const { index, active, done, received, total, confirmed } = state;
    const event = events[index];
    const missed = total - received;
    const finalMiss = done && missed > 0 && duration > 0;
    write(report, finalMiss ? missed + ' missed ›' : 'Delivery');
    report.dataset.tone = finalMiss ? 'miss' : '';
    write(
      line,
      done && !dm && trial.broadcastAck
        ? broadcastStatus(trial)
        : options.message
          ? '“' + options.message + '”'
          : done
            ? dm
              ? 'Tap a radio for its route or why it missed.'
              : 'Only the simulator shows who received this.'
            : 'The sweep shows coverage during each send.',
    );
    const paused = !running && !done && state.time > 0 ? 'Paused · ' : '';
    let sender = radioName(source),
      action = 'Waiting',
      note = 'Waiting to transmit',
      color = 'wait';
    if (!duration) {
      action = 'Unsent';
      note = 'No transmission recorded';
      color = 'miss';
    } else if (event) {
      sender = radioName(event.from);
      color = tone(event);
      action = transmissionLabel(event, dm);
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
        if (target >= 0) {
          sender = radioName(target);
          action = received ? 'Received' : 'Missed';
          color = received ? 'source' : 'miss';
          const miss = received ? trial.backward?.[source] : trial.forward[target];
          if (!received || (trial.backward && !confirmed)) {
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
          const relays = new Set(events.filter((e) => e.wave && !e.reply).map((e) => e.from)).size;
          note = missed
            ? [area, problems[trial.forward[firstMiss]?.reason] ?? 'See delivery'].filter(Boolean).join(' · ')
            : relays
              ? relays + (relays === 1 ? ' radio forwarded a copy' : ' radios forwarded copies')
              : 'Everyone heard the sender directly';
        }
      } else if (!active) {
        color = 'wait';
        action = 'Sent';
        note = `${seq} · Waiting for next send`;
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
    write(status.firstElementChild, sender + (action ? ' · ' + action : ''));
    write(status.lastElementChild, paused + note);
    const missedAck = done && trial.backward && !confirmed;
    delivery.dataset.tone = confirmed
      ? 'ack'
      : missedAck || (done && !received)
        ? 'miss'
        : received
          ? 'source'
          : 'wait';
    write(delivery.firstElementChild, received + ' / ' + total);
    write(
      delivery.lastElementChild,
      !dm
        ? 'Simulated'
        : confirmed
          ? 'ACK received'
          : missedAck
            ? 'No ACK'
            : received
              ? 'Reached'
              : done
                ? 'Missed'
                : 'Waiting',
    );
    prev.disabled = state.previous < 0;
    next.disabled = state.next < 0;
    const label = running ? 'Pause' : done && duration ? 'Replay' : 'Play';
    if (playButton.textContent !== label) playButton.innerHTML = icon(label) + label;
  }
  function render(value) {
    const before = state;
    state = value;
    const { time, index, received, active, confirmed, done } = state;
    range.value = time;
    range.style.setProperty('--value', (duration ? (100 * time) / duration : 0) + '%');
    range.setAttribute('aria-valuetext', seconds(time) + ' seconds');
    clock.textContent = seconds(time);
    if (
      !running ||
      before.index !== index ||
      before.active !== active ||
      before.received !== received ||
      before.confirmed !== confirmed ||
      before.previous !== state.previous ||
      done
    )
      describe();
    onSeek(time);
  }
  function resetClock() {
    start = performance.now();
    offset = speed.value === 'auto' ? plan.toView(state.time) : state.time;
  }
  function tick(now) {
    if (!running) return;
    const elapsed = Math.max(0, now - start) / 1000;
    const t =
      speed.value === 'auto' ? plan.fromView(offset + elapsed) : offset + elapsed * Number(speed.value);
    if (t >= duration) running = false;
    render(plan.at(t));
    if (running) frame = requestAnimationFrame(tick);
  }
  function play() {
    if (destroyed || running || !duration) return;
    if (state.done) render(plan.at(0));
    running = true;
    resetClock();
    describe();
    frame = requestAnimationFrame(tick);
  }
  function pause() {
    if (!running) return;
    running = false;
    cancelAnimationFrame(frame);
    describe();
  }
  function seek(seconds, index) {
    if (destroyed) return;
    pause();
    render(plan.at(seconds, index));
  }
  function step(i) {
    if (events[i]) seek(events[i].t, i);
  }
  function destroy() {
    pause();
    destroyed = true;
    bar.remove();
  }

  playButton.onclick = () => (running ? pause() : play());
  prev.onclick = () => step(state.previous);
  next.onclick = () => step(state.next);
  range.onpointerdown = pause;
  range.oninput = () => {
    // Native range controls can round a fractional maximum just below the
    // final packet end. Snap only slider input, keeping event timestamps exact.
    const t = range.valueAsNumber;
    seek(duration - t <= 1e-7 ? duration : t);
  };
  speed.onchange = resetClock;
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
    duration,
    get time() {
      return state.time;
    },
    get playing() {
      return running;
    },
  };
}
