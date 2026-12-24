import { hopName, through } from './hops.mjs';

// Each on-air record belongs to exactly one page. Inside a page, use the
// original start times and overlap. Live interleaves the pages chronologically.
const tail = 0.42;
const amount = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const elapsed = (t) => (t < 1 ? Math.round(t * 1000) + ' ms' : t.toFixed(2) + ' s');
function page(name, ack = false) {
  return {
    name,
    ack,
    packets: [],
    heard: [],
    times: [],
    senders: new Set(),
    extended: new Set(),
    start: Infinity,
    end: 0,
  };
}
export function buildSteps({ trial, source, audience = [], users, nodes, dm, story }) {
  const steps = [],
    ack = page('ACK', true);
  const depth = new Int16Array(nodes.length).fill(-1);
  const at = new Float64Array(nodes.length).fill(Infinity);
  const limit = trial.truncated ? (trial.observationEnd ?? Infinity) : Infinity;
  for (const [index, e] of trial.events.entries()) {
    if (e.t >= limit) continue;
    const h = e.wave || 0;
    const s = e.reply || e.receipt ? ack : (steps[h] ??= page(hopName(h)));
    s.packets.push(index);
    s.start = Math.min(s.start, e.t);
    s.end = Math.max(s.end, Math.min(limit, e.end));
    s.senders.add(e.from);
    if (s.ack || e.end > limit) continue;
    if (e.received.length) s.extended.add(e.from);
    for (const id of e.received) {
      s.heard.push(id);
      s.times.push(e.end);
      depth[id] = h;
      at[id] = e.end;
    }
  }
  const lastHop = steps.length - 1;
  if (ack.packets.length) steps.push(ack);
  const others = users - Number(source < users);
  const who = (story === 'lone' ? 'the lone camper' : 'your friend') + ' at ' + nodes[audience[0]]?.name;
  const scene =
    audience.length === 1
      ? 'Can your ' + (dm ? 'DM' : 'broadcast') + ' reach ' + who + '?'
      : audience.length
        ? 'Can one group message reach all ' + audience.length + ' friends?'
        : 'How far will one broadcast travel among ' + others + ' other handhelds?';
  const intro = steps.length
    ? { headline: 'You’re at ' + nodes[source].name, text: scene }
    : {
        headline: 'No transmission',
        text: trial.truncated
          ? 'Your message was still queued at the cutoff.'
          : 'Your message never got on air. Open Review for the reason.',
      };
  for (const [h, s] of steps.entries()) {
    s.duration = s.end - s.start + tail;
    s.times.sort((a, b) => a - b);
    if (s.ack) {
      const time = trial.backward?.[source]?.at;
      s.sending = 'Follow the reply back to your radio.';
      const receipts = s.packets.filter((i) => trial.events[i].receipt).length;
      s.complete = {
        headline:
          amount(s.packets.length - receipts, 'ACK send') +
          (receipts ? ' · ' + amount(receipts, 'receipt') : ''),
        text:
          Number.isFinite(time) && time <= limit
            ? 'Your radio got confirmation at ' + elapsed(time) + '.'
            : trial.truncated
              ? 'No ACK reached your radio by cutoff.'
              : 'No confirmation reached your radio during this run.',
      };
      continue;
    }
    const count = audience.length
      ? audience.filter((id) => depth[id] >= 0 && depth[id] <= h).length
      : depth.slice(0, users).filter((d) => d >= 0 && d <= h).length;
    const final = h === lastHop,
      dest = story === 'lone' ? 'The camper' : 'Your friend';
    const result =
      audience.length === 1
        ? count
          ? dest + ' received it at ' + elapsed(at[audience[0]]) + '.'
          : !final
            ? dest + ' hasn’t received it yet.'
            : trial.truncated
              ? 'Delivery was unresolved at cutoff.'
              : dest + ' missed the message.'
        : count +
          ' of ' +
          (audience.length || others) +
          (audience.length ? ' friends' : ' handhelds') +
          ' reached' +
          (final && trial.truncated ? ' by cutoff' : '') +
          '.';
    const next = !final && steps[h + 1];
    const extra =
      dm && final && count && !ack.packets.length
        ? trial.truncated
          ? 'No ACK sent by cutoff.'
          : 'No ACK sent.'
        : h
          ? s.extended.size + ' of ' + amount(s.senders.size, 'relay') + ' reached new radios.'
          : next
            ? 'Next, ' +
              next.extended.size +
              ' of ' +
              amount(next.senders.size, 'relay') +
              ' will reach new radios.'
            : '';
    const directAttempts = !h && s.packets.length > 1 ? ' · ' + amount(s.packets.length, 'attempt') : '';
    s.complete = {
      headline: s.name + directAttempts + ' · ' + amount(s.heard.length, h ? 'new radio' : 'radio'),
      text: result + (extra ? ' ' + extra : ''),
    };
    s.sending = !h
      ? 'Your radio waited ' + elapsed(s.start) + ' to send. Watch which radios hear it.'
      : h === 1
        ? 'Weaker signals usually get a shorter random wait.'
        : 'Each relay sends a copy of the same message.';
  }
  return { steps, depth, at, intro, lastHop, limit };
}

export function stepFrame(model, index, seconds, trial) {
  const step = model.steps[index];
  const active = [],
    trails = [];
  if (!step) return { model, index: -1, done: true, time: 0, count: 0, active, trails, caption: model.intro };
  const done = seconds >= step.duration;
  const now = step.start + seconds,
    time = done ? step.end : Math.min(step.end, now);
  let started = 0,
    snapshot = trial.snapshot,
    next;
  for (const i of step.packets) {
    const e = trial.events[i];
    if (e.t > time) {
      next = e.t;
      break;
    }
    snapshot = e.snapshot;
    started++;
    const age = (e.end > model.limit ? time : now) - e.end;
    if (done) continue;
    if (age < 0) active.push(i);
    else if (age < tail) {
      const x = age / tail;
      trails.push({ index: i, level: 1 - x * x * (3 - 2 * x) });
    }
  }
  const count = through(step.times, time);
  const wait = !active.length && !trails.length && next > time ? Math.ceil(next - time) : 0;
  const headline =
    index === 0 && step.packets.length === 1
      ? 'You transmit'
      : step.name + ' · ' + started + ' of ' + amount(step.packets.length, 'send');
  const text = wait
    ? 'Next transmission in ' + wait + ' s.'
    : index === 0 && started > 1
      ? 'Your radio retries the same message.'
      : step.sending;
  const receipt = step.ack && active.some((i) => trial.events[i].receipt);
  return {
    model,
    index,
    step,
    time,
    snapshot,
    active,
    trails,
    started,
    done,
    count,
    wait,
    caption: done
      ? step.complete
      : receipt
        ? { headline: 'ACK receipt', text: 'The sender confirms it heard the reply.' }
        : { headline, text },
  };
}
export function heardInStep({ model, index, time }, id) {
  const h = model.depth[id];
  return h >= 0 && (h < index || (h === index && model.at[id] <= time));
}
