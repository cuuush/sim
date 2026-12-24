import { isolatedDMs } from './network.mjs';

// The generated roster is grouped by stage. Interleave areas in proportion
// to their radio counts so the first half of a scan isn't just two stages.
function interleave(ids, nodes) {
  const areas = new Map();
  for (const id of ids) {
    const area = nodes[id].name;
    if (!areas.has(area)) areas.set(area, []);
    areas.get(area).push(id);
  }
  const ranked = [];
  for (const group of areas.values()) {
    for (const [i, sender] of group.entries()) ranked.push({ sender, rank: (i + 0.5) / group.length });
  }
  return ranked.sort((a, b) => a.rank - b.rank).map((x) => x.sender);
}

function path(legs) {
  return legs.length ? [legs[0].from, ...legs.map((leg) => leg.to)] : [];
}

// Each test is one separate PKI message, including the configured routing
// policy, retries and return acknowledgments. Nothing is transmitted on a
// real device. A static receive footprint cannot predict the forwarding path.
export function* inboundStudy({ c, source: target, senders, frame = 0 }, scans) {
  const scan = scans[frame];
  if (!scan) throw Error('Choose a current crowd snapshot');
  const valid = (id) => Number.isInteger(id) && id >= 0 && id < scan.nodes.length;
  if (!valid(target)) throw Error('Choose a receiving radio');
  const ids = [...new Set(senders ?? Array.from({ length: c.users }, (_, id) => id))].filter(
    (id) => id !== target,
  );
  if (!ids.every(valid)) throw Error('Choose senders in the current layout');
  const order = interleave(ids, scan.nodes);
  const total = order.length;
  const counts = {
    target,
    frame,
    total,
    tested: 0,
    delivered: 0,
    direct: 0,
    relayed: 0,
    confirmed: 0,
    unresolved: 0,
  };
  yield { ...counts, progress: total ? 0 : 1, results: [] };
  if (!total) return;
  const send = isolatedDMs(c, scan, target);
  // A short batch amortizes worker messaging without retaining hundreds
  // of trial logs. Yielding returns control for cancellation and map edits.
  let results = [],
    until = performance.now() + 25;
  for (const sender of order) {
    const { route, reply, reason, originAttempts } = send(sender);
    const delivered = route.length > 0,
      direct = route.length === 1,
      confirmed = reply.length > 0;
    counts.tested++;
    if (delivered) counts.delivered++;
    if (direct) counts.direct++;
    if (delivered && !direct) counts.relayed++;
    if (confirmed) counts.confirmed++;
    results.push({
      sender,
      delivered,
      direct,
      confirmed,
      // Unlike a congested live run, an isolated exchange drains without
      // a time limit. Cancellation drops the unfinished study, never a DM.
      truncated: false,
      hops: delivered ? route.length - 1 : null,
      at: route.at(-1)?.t ?? null,
      ackAt: reply.at(-1)?.t ?? null,
      reason,
      attempts: originAttempts,
      path: path(route),
      ackPath: path(reply),
    });
    if (counts.tested === total || results.length >= 16 || performance.now() >= until) {
      yield { ...counts, progress: counts.tested / total, results };
      results = [];
      until = performance.now() + 25;
    }
  }
}
