import { hopName } from './hops.mjs';

// Steps groups actual transmissions by depth, irrespective of wall time.
// Each tap animates all sends together, then reveals first decodes.
const sweep = 0.34;
const tail = 0.26;
const amount = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const elapsed = (t) => (t < 1 ? Math.round(t * 1000) + ' ms' : t.toFixed(2) + ' s');
function page(name, ack = false) {
  return {
    name,
    ack,
    packets: [],
    heard: [],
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
    s.duration = sweep + tail;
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
    const sent = h ? amount(s.senders.size, 'sender') : amount(s.packets.length, 'send');
    s.complete = {
      headline: s.name + ' · ' + sent + ' · ' + s.heard.length + ' newly heard',
      text: result + (extra ? ' ' + extra : ''),
    };
    s.sending = h
      ? 'All transmitters at this hop, grouped across the full run.'
      : 'Watch for the radios that heard your signal. Each tap shows one hop.';
  }
  return { steps, depth, at, intro, lastHop, limit };
}

export function stepFrame(model, index, seconds, trial) {
  const step = model.steps[index];
  const active = [],
    trails = [];
  if (!step) return { model, index: -1, done: true, time: 0, count: 0, active, trails, caption: model.intro };
  const done = seconds >= step.duration;
  const phase = Math.min(1, seconds / sweep);
  const revealed = phase === 1;
  const time = step.end;
  const x = (seconds - sweep) / tail;
  const level = 1 - x * x * (3 - 2 * x);
  for (const i of step.packets) {
    if (!revealed) active.push(i);
    else if (!done && trial.events[i].end <= model.limit) trails.push({ index: i, level });
  }
  return {
    model,
    index,
    step,
    time,
    phase,
    revealed,
    snapshot: trial.events[step.packets[0]].snapshot,
    active,
    trails,
    done,
    count: revealed ? step.heard.length : 0,
    caption: revealed
      ? step.complete
      : {
          headline: index ? step.name + ' · ' + amount(step.senders.size, 'sender') : 'You transmit',
          text: step.sending,
        },
  };
}
export function heardInStep({ model, index, revealed }, id) {
  const h = model.depth[id];
  return h >= 0 && (h < index || (h === index && revealed));
}
