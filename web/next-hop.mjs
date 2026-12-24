import { random } from './scene.mjs';

// EF27 5741a58, NodeDB.h:479. Zero means "no preference" on air. Map
// hardware IDs ending in 00 and FF to the same byte, even in synthetic runs.
function relayByte(seed, node, index) {
  const id = node.radioId ?? node.person ?? index;
  const slot = 2 * id + (node.beacon ? 1 : 0);
  const number = node.nodeNum ?? Math.floor(random(seed + 134731 + Math.imul(slot, 0x6d2b79f5))() * 256);
  return number & 255 || 255;
}

const flood = (reason) => ({ via: -1, reason });
// Per-run route hints, with times in simulated seconds. Model the 32 health
// records and 30-minute expiry (NextHopRouter.h:117–120) as the entire cache.
// No persisted NodeDB, overflow cache or pre-run history is assumed.
export function nextHops(c, nodes) {
  const bytes = nodes.map((node, i) => relayByte(c.seed ?? 0, node, i));
  const byte = (id) => bytes[id];
  const candidates = Array.from({ length: 256 }, () => []);
  bytes.forEach((b, i) => candidates[b].push(i));
  const routes = [];
  // NodeDB.cpp:4275–4353, 4523–4577. The full origin ID in a readable
  // packet identifies a neighbor. The last relay's byte is not an ID.
  // Allocate a column only when that origin has actually been heard.
  const direct = [];
  function observe(listener, origin, hops, now) {
    if (listener === origin) return;
    if (hops === 0) {
      const column = (direct[origin] ??= new Float64Array(nodes.length).fill(-Infinity));
      column[listener] = now;
    } else if (hops > 0 && direct[origin]) direct[origin][listener] = -Infinity;
  }

  // All simulated radios are clients, without favorites. At learn time
  // NodeDB considers all direct records. At use time they must be <2h old.
  function resolve(sender, relay, now, fresh) {
    let found = -1;
    for (const id of candidates[relay]) {
      if (id === sender) continue;
      const at = direct[id]?.[sender];
      if (!Number.isFinite(at) || now < at || (fresh && now - at >= 7200)) continue;
      if (found !== -1) return -2;
      found = id;
    }
    return found;
  }
  const issue = (id) =>
    id === -2
      ? 'Multiple known neighbors share this relay ID.'
      : 'No recent direct packet identifies this relay.';
  function forget(sender, dest) {
    routes[sender]?.delete(dest);
  }
  function failed(sender, dest) {
    const entry = routes[sender]?.get(dest);
    if (!entry) return;
    entry.failures++;
    entry.active = false; // Last retry clears the stored hint, not its health record.
  }
  function success(sender, dest, now) {
    const entry = routes[sender]?.get(dest);
    if (entry) {
      entry.failures = 0;
      entry.at = now;
    }
  }

  // ACKs need readable history of the request. An opaque PKI relay echo
  // cannot prove it. TraceRouteModule.cpp:309–346 stores a corroborated
  // byte, but NextHopRouter still validates the neighbor before using it.
  function learn(sender, dest, via, now, evidence) {
    if (evidence === 'relayedAck')
      return flood('The relayed acknowledgment does not establish a route back.');
    if (evidence === 'directAck' && via !== dest) return flood('The acknowledgment was not direct.');
    if (evidence !== 'directAck' && evidence !== 'trace') return flood('No confirmed route.');
    if (!byte(sender) || !byte(dest) || !byte(via) || sender === dest) return flood('Unknown radio.');
    const relay = byte(via);
    if (relay === byte(sender)) return flood('The next hop matches the sender.');
    if (evidence !== 'trace') {
      const match = resolve(sender, relay, now, false);
      if (match !== via) return flood(issue(match));
    }
    const table = (routes[sender] ??= new Map());
    const previous = table.get(dest);
    table.delete(dest);
    if (table.size >= 32) {
      let oldest = Infinity,
        victim;
      for (const [key, item] of table)
        if (item.at < oldest) {
          oldest = item.at;
          victim = key;
        }
      table.delete(victim);
    }
    const failures = previous?.relay === relay ? previous.failures : 0;
    table.set(dest, { relay, via, evidence, at: now, failures, active: true });
    return lookup(sender, dest, now);
  }
  function lookup(sender, dest, now) {
    const entry = routes[sender]?.get(dest);
    if (!entry?.active || entry.at > now) return flood('No confirmed route.');
    if (now - entry.at >= 1800 || entry.failures >= 3) {
      forget(sender, dest);
      return flood(
        entry.failures >= 3 ? 'Three directed sends failed.' : 'The route expired after 30 minutes.',
      );
    }
    const id = resolve(sender, entry.relay, now, true);
    if (id < 0) return flood(issue(id));
    return {
      via: id,
      reason:
        id !== entry.via
          ? 'The stored relay byte now identifies a different neighbor.'
          : entry.evidence === 'directAck'
            ? 'Direct acknowledgment from the recipient.'
            : 'Confirmed by traceroute.',
      neighborAge: now - direct[id][sender],
    };
  }
  return { byte, observe, learn, lookup, forget, failed, success };
}
