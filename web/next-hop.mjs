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
const valid = (via, evidence) => ({
  via,
  reason: evidence === 'directAck' ? 'Direct acknowledgment from the recipient.' : 'Confirmed by traceroute.',
});

// Per-run route hints, with times in simulated seconds. Model the 32 health
// records and 30-minute expiry (NextHopRouter.h:117–120) as the entire cache.
// No persisted NodeDB, overflow cache or pre-run history is assumed.
export function nextHops(c, nodes) {
  const bytes = nodes.map((node, i) => relayByte(c.seed ?? 0, node, i));
  const byte = (id) => bytes[id];
  const candidates = Array.from({ length: 256 }, () => []);
  bytes.forEach((b, i) => candidates[b].push(i));
  const routes = [];
  const forget = (sender, dest) => {
    routes[sender]?.delete(dest);
  };

  // NodeDB.cpp:4523–4577, NextHopRouter.cpp:323–359. Approximate the
  // historical direct-neighbor list with current links heard by this sender.
  // A moving namesake cannot silently replace the original next hop.
  function check(sender, dest, via, audible) {
    if (!byte(sender) || !byte(dest) || !byte(via)) return 'Unknown radio.';
    if (sender === dest || byte(sender) === byte(via)) return 'The next hop matches the sender.';
    if (!audible(via, sender)) return 'The next hop is no longer heard directly.';
    for (const other of candidates[byte(via)]) {
      if (other !== via && audible(other, sender)) return 'Multiple nearby radios share this relay ID.';
    }
  }

  // A PKI echo never enters PacketHistory. A relayed ACK can confirm
  // delivery without proving that its last relay forwarded the request.
  // For a trace the caller must first verify the response's relay byte.
  // Router.cpp:1981–1994, NextHopRouter.cpp:193–230, TraceRouteModule.cpp:309–326.
  function learn(sender, dest, via, now, audible, evidence) {
    if (evidence === 'relayedAck')
      return flood('The relayed acknowledgment does not establish a route back.');
    if (evidence === 'directAck' && via !== dest) return flood('The acknowledgment was not direct.');
    if (evidence !== 'directAck' && evidence !== 'trace') return flood('No confirmed route.');
    const issue = check(sender, dest, via, audible);
    if (issue) return flood(issue);
    const table = (routes[sender] ??= new Map());
    // Refresh on new evidence only. Looking up a route never extends its life.
    table.delete(dest);
    if (table.size >= 32) table.delete(table.keys().next().value);
    table.set(dest, { via, evidence, at: now });
    return valid(via, evidence);
  }
  function lookup(sender, dest, now, audible) {
    const entry = routes[sender]?.get(dest);
    if (!entry) return flood('No confirmed route.');
    if (now - entry.at >= 1800) {
      forget(sender, dest);
      return flood('The route expired after 30 minutes.');
    }
    const issue = check(sender, dest, entry.via, audible);
    return issue ? flood(issue) : valid(entry.via, entry.evidence);
  }
  return { byte, learn, lookup, forget };
}
