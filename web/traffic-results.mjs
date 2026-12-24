// A request's intended recipients stay in their original area cohort even
// during a stage change. Measure location-specific RF occupancy separately
// at the stationary listeners. No listener is a possible relay.
export function cohort(messages) {
  const texts = messages.filter((message) => message.kind === 'text');
  const surge = texts.filter((message) => message.burst);
  return surge.length ? surge : texts;
}

// Keep all three audiences separate. One public broadcast can have
// hundreds of targets, while one private group message has only a few.
// Count requests once, including unsent ones. An ACK belongs to the
// original DM even if it needed multiple attempts to return.
export function messageMix(messages) {
  const audience = () => ({ requests: 0, delivered: 0, targets: 0 });
  const result = { public: audience(), group: audience(), dm: { ...audience(), confirmed: 0 } };
  for (const p of messages) {
    if (p.kind === 'dm') {
      result.dm.requests++;
      result.dm.targets++;
      if (p.delivered) result.dm.delivered++;
      if (p.confirmed) result.dm.confirmed++;
    } else if (p.kind === 'text') {
      const channel = p.private ? result.group : result.public;
      channel.requests++;
      channel.delivered += p.reached;
      channel.targets += p.targets;
    }
  }
  return result;
}

// Collapse large ephemeral per-radio records before posting to the UI.
// Unsent requests still contribute every intended recipient to the denominator.
export function summarizeAreas(load, nodes, users) {
  const groups = new Map();
  const chosen = cohort(load.messages);
  for (const message of chosen) {
    let intended = 0,
      hits = 0;
    const count = (id) => {
      if (id === message.from || id >= users) return;
      const name = nodes[id].name;
      let group = groups.get(name);
      if (!group) {
        group = { name, attempts: 0, received: 0 };
        groups.set(name, group);
      }
      group.attempts++;
      intended++;
      if (message.decoded[id]) {
        group.received++;
        hits++;
      }
    };
    if (message.recipientIds) for (const id of message.recipientIds) count(id);
    else for (let i = 0; i < users; i++) count(i);
    if (intended !== message.targets || hits !== message.reached)
      throw Error('Recipient totals do not match the delivery trace');
  }
  for (const message of load.messages) {
    delete message.recipientIds;
    delete message.decoded;
  }
  load.areas = [...groups.values()].sort(
    (a, b) => b.attempts - b.received - (a.attempts - a.received) || b.attempts - a.attempts,
  );
  return load.areas;
}

export function scoreMessages(messages, users) {
  const eligible = (p) => p.targets ?? users - 1;
  const targets = messages.reduce((n, p) => n + eligible(p), 0);
  const delivered = messages.reduce((n, p) => n + p.reached, 0);
  const copies = messages.reduce((n, p) => n + (p.heard ?? p.reached), 0);
  const allReceived = messages.filter((p) => p.reached === eligible(p) && eligible(p) > 0).length;
  return {
    targets,
    delivered,
    allReceived,
    reach: targets ? (100 * delivered) / targets : null,
    rfReach: messages.length && users > 1 ? (100 * copies) / (messages.length * (users - 1)) : null,
  };
}

// Keep one comparison and the current run during Traffic. Exact configuration,
// poses and crowd values must match. A changed person, mast, role or clock
// misses the cache, even if a slider was moved away and back. Never use a
// hash match alone for a scientific result.
export function trafficHistory() {
  const entries = [];
  function signature(c, base, source, frame) {
    return JSON.stringify([c, base.nodes, base.departingStage, source, frame]);
  }
  function get(c, base, source, frame) {
    if (!entries.length) return null;
    const key = signature(c, base, source, frame);
    const index = entries.findIndex((e) => e.key === key);
    if (index < 0) return null;
    const e = entries[index],
      people = base.people;
    if (e.people.length !== people.length) return null;
    for (let i = 0; i < people.length; i++) if (people[i] !== e.people[i]) return null;
    entries.splice(index, 1);
    entries.unshift(e);
    return e.value;
  }
  function save(c, base, source, frame, value) {
    if (entries[0]?.value === value) return;
    const load = value.traffic.load;
    const samples = load.margins.reduce((n, a) => n + a.byteLength, 0);
    // Bound retained events on high-rate custom scenarios. The simulator
    // always finishes the full run, even when it is too big to keep twice.
    if (load.transmissions.length > 30000 || samples > 3500000) return;
    entries.unshift({ key: signature(c, base, source, frame), people: base.people.slice(), value });
    if (entries.length > 2) entries.pop();
  }
  return {
    get,
    save,
    clear() {
      entries.length = 0;
    },
  };
}
