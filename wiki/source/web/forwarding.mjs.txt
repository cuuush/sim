// EF27 reference revision 5741a58. A channel key selects who can read the
// payload. All these channels share one RF frequency and one contention queue.
import { random } from './random.mjs';
import { partition, squadRosters, variableSizes } from './squads.mjs';
export { squadRosters, variableSizes, trafficGroups } from './squads.mjs';

// A measured cutoff takes precedence. Otherwise an evicted or cancelled
// copy can outlive the final transmission, including in an RF-silent run.
// Leave trial.end as the end of airtime for TX and delivery statistics.
export function trialEnd(trial, lastTX = trial.end ?? 0) {
  if (trial.truncated && Number.isFinite(trial.observationEnd)) return Math.max(0, trial.observationEnd);
  return Math.max(lastTX, trial.removals?.at(-1)?.t ?? 0);
}

// Each event points to the precise copy used by its sender. An intermediate
// radio's first RF decode can be a different packet copy, e.g. one that had
// already exhausted the forwarding limit. ACKs share the request's timebase
// and event list but start a new route from the recipient.
export function receptionPath(trial, id, reply = false) {
  const rx = (reply ? trial.backward : trial.forward)?.[id];
  if (rx?.at == null || !(rx.receivedTx >= 0)) return [];
  const legs = [];
  let to = id,
    dbm = rx.dbm;
  for (let tx = rx.receivedTx; tx >= 0; ) {
    const event = trial.events[tx];
    if (!event || !!event.reply !== reply || event.parentTx >= tx) return [];
    legs.push({ from: event.from, to, t: event.end, dbm, tx });
    to = event.from;
    dbm = event.parentDbm;
    tx = event.parentTx;
  }
  return legs.reverse();
}

// One membership mask per key, reused across packets and movement snapshots.
// probeGroup lists recipients only. chatSize controls background and surge
// texts. Private position fixes always use a squad, even during public chat.
export function channelKeys(c, n, source, enableProbe, nodes) {
  const key = (ids) => {
    const members = new Uint8Array(n);
    for (const id of ids) members[id] = 1;
    return { members, ids, targets: ids.length - 1 };
  };
  let probe = null;
  if (enableProbe && c.probeGroup?.length) {
    const ids = [...new Set(c.probeGroup)];
    if (ids.some((id) => !Number.isInteger(id) || id < 0 || id >= c.users || id === source))
      throw new RangeError('Choose other handhelds for the group');
    probe = key([source, ...ids]);
  }
  const squads = [];
  if (c.users < 2 && !c.chatSize) squads[0] = key([0]);
  else {
    for (const ids of squadRosters(c, nodes)) {
      // For the community profile a party either provisions its channel
      // or has no shared squad key. The crew's draw stays fixed across
      // radio settings, including a change in private GPS consent.
      if (c.squadKeysByCrew) {
        const base = nodes?.[ids[0]];
        const crew = base?.crewId ?? base?.radioId ?? Math.min(...ids);
        const choice = random(c.seed ^ Math.imul(crew + 1, 0x79a27c13))();
        if (choice * 100 >= c.squadShare) {
          for (const id of ids) squads[id] = key([id]);
          continue;
        }
      }
      const shared = key(ids);
      for (const id of ids) squads[id] = shared;
    }
  }
  // A custom send can use a separate private channel. It does not
  // change which people already share routine texts, positions and DMs.
  if (probe && c.mixedTraffic && source < c.users) {
    const current = squads[source];
    if (current.ids.length === probe.ids.length && current.ids.every(id => probe.members[id]))
      return { probe: current, squads };
    if (c.separateProbeGroup || c.squadKeysByCrew) return { probe, squads };
    // Archived scenarios assigned the selected people to one background
    // squad and regrouped their former peers before starting the clock.
    const displaced = [];
    const intact = [];
    for (const squad of new Set(squads)) {
      if (squad.ids.some((id) => probe.members[id]))
        displaced.push(...squad.ids.filter((id) => !probe.members[id]));
      else intact.push(squad);
    }
    for (const id of probe.ids) squads[id] = probe;
    // A custom audience can leave one person without a peer. Join them
    // to a small remaining squad unless every other radio was selected.
    if (c.variedSquads && displaced.length === 1 && intact.length) {
      const smallest = intact.reduce((a, b) => a.ids.length <= b.ids.length ? a : b);
      const merged = key([...smallest.ids, displaced[0]]);
      for (const id of merged.ids) squads[id] = merged;
    } else if (displaced.length) {
      const draw = variableSizes(c) && displaced.length > 1 ? random(c.seed + 63552) : null;
      for (const ids of partition(displaced, c.chatSize || 5, draw)) {
        const channel = key(ids);
        for (const id of ids) squads[id] = channel;
      }
    }
  }
  return { probe, squads };
}

// NextHopRouter::relayOpaquePacket and opaqueWasSeenRecently. A nonmember can
// relay an intact frame in CLIENT/ALL without reading it. Only eligible copies
// claim a slot. Equivalent to a 32-entry FIFO keyed by (sender,packet ID):
// each simulated packet has a unique object and remembers its insertion number
// at this radio. A duplicate never refreshes the slot. The caller makes a separate
// forwarding exception for repeated origin transmissions.
export const opaqueHistorySize = 32;
export function claimOpaque(writes, stamps, i, capacity = opaqueHistorySize) {
  const previous = stamps[i];
  if (previous && writes[i] - previous < capacity) return false;
  stamps[i] = ++writes[i];
  return true;
}

// nRF52840 PacketHistory holds twice the 120-node hot store. Each readable
// observation refreshes its entry. FloodingRouter also consults the last
// 50 delivered text IDs, which duplicates don't refresh. Keep only numeric
// identities so a long live session can release old packets and their routes.
export function readableHistory() {
  const packets = new Set(), texts = new Set();
  function remember(id, text = false) {
    const duplicate = packets.delete(id) || texts.has(id);
    if (packets.size === 240) packets.delete(packets.values().next().value);
    packets.add(id);
    if (text && !duplicate) {
      if (texts.size === 50) texts.delete(texts.values().next().value);
      texts.add(id);
    }
    return duplicate;
  }
  return { remember };
}

// Internal queue priorities are reconstructed at each hop, not on the wire.
// Router.cpp:621,666, MeshPacketQueue.cpp:43–65, mesh.pb.h:625–648.
// Broadcast want_ack is stripped over RF. A PKI text DM retains want_ack.
// Periodic client-originated updates use BACKGROUND. Relays receive no
// priority metadata and assign DEFAULT to routine frames.
export function packetPriority(kind, relay, opaque, pki) {
  if (kind === 'reply' || kind === 'ack' || kind === 'receipt') return 120;
  if (kind === 'trace' || kind === 'traceReply') return kind === 'traceReply' && relay ? 80 : 70;
  if (opaque) return pki ? 70 : 64;
  if (kind === 'probe' || kind === 'text' || kind === 'dm') return 100;
  return relay ? 64 : 10;
}

// RepeatScalingModule.cpp:18–83,162–181. Only readable text tolerates one
// duplicate on a quiet channel. The direct-neighbour estimate substitutes for
// HopScaling's historical census. No TX history is assumed before warm-up.
export function cancelReadable(text, previousDupes, busySeconds, txSeconds, neighbours) {
  return (
    !text ||
    previousDupes > 0 ||
    Math.round(busySeconds * 1000) > 6000 ||
    Math.round(txSeconds * 1000) > 144000 ||
    neighbours > 10
  );
}
