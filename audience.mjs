import { random } from './scene.mjs';

export const routingModes = {
  auto: 'Automatic · EF27',
  fresh: 'Forget between sends',
  trace: 'Traceroute first',
};

const routeHelp = {
  auto: 'Reuse a learned route when available.',
  fresh: 'Forget the route before each send.',
  trace: 'Run a traceroute before the first DM.',
};

const audienceHelp = `
  <h3>Everyone</h3>
  <p id="broadcastHelp">Send one public broadcast. There are no individual acknowledgments. Hearing a relay can stop retries. Track one radio to score only that receiver while the message stays public.</p>
  <h3>Group</h3>
  <p>Group size includes the sender. Members can read one encrypted broadcast. Other radios can relay it. Tap a member to replace them on the map. Privacy assumes the group has replaced the public EF27 squad key with its own secret.</p>
  <h3>Direct</h3>
  <p>The line previews the first copy to reach the receiver in a simulated send. Radios can flood the message or use a learned next hop. Open Link details → Packet trace to see the path. The shaded area estimates direct signal between radios and can finish drawing later.</p>
  <p>Tap the receiving radio on the map. Its acknowledgment (ACK) confirms the radio decoded the DM. An ACK can get lost on the return trip. It cannot tell you if your friend read the message.</p>
  <p>Auto uses learned routes when available. Fresh forgets them between sends. Trace tries a traceroute first to learn a route from the reply.</p>
  <h3>Propagation only</h3>
  <p>Background messages and position updates are included by default. Each map send is a repeatable test. To send into ongoing traffic, use Send in Network load. Relays, retries and acknowledgments still compete for airtime when it’s on.</p>`;

// Sample chat members from the people actually carrying radios. Do not generate
// another crowd or change packet timing to fake a larger audience.
export function groupMembers(users, source, size, seed, keep = []) {
  const count = Math.min(users - Number(source < users), Math.max(1, Math.round(size) - 1));
  const picked = new Set(keep.filter((id) => Number.isInteger(id) && id >= 0 && id < users && id !== source));
  const candidates = Array.from({ length: users }, (_, i) => i).filter((i) => i !== source && !picked.has(i));
  const rng = random(seed + 76213);
  while (picked.size < count) {
    const i = Math.floor(rng() * candidates.length);
    picked.add(candidates[i]);
    const last = candidates.pop();
    if (i < candidates.length) candidates[i] = last;
  }
  return [...picked].slice(0, count);
}

export function recipients(users, source, audience) {
  return audience.length
    ? [...audience]
    : Array.from({ length: users }, (_, i) => i).filter((i) => i !== source);
}

// Picking another group member as sender keeps the rest of the group intact.
export function changeSpeaker(group, oldId, nextId, users) {
  if (!group.includes(nextId)) return [...group];
  // Beacons can originate tests, but are never added to a handheld roster.
  if (oldId >= users) return [];
  return group.map((id) => (id === nextId ? oldId : id));
}

export function compose({
  source,
  users,
  nodes,
  friend,
  dm,
  routing = 'auto',
  broadcastAck = false,
  group,
  seed,
  isolated,
  radioName,
  open,
  apply,
  chooseOnMap,
  icons,
}) {
  const $ = (id) => document.getElementById(id);
  const max = users + Number(source >= users);
  let mode = group.length ? 'group' : friend >= 0 ? 'one' : 'all';
  let trafficChosen = !!group.length;
  let to = friend,
    ack = friend < 0 || dm,
    retry = broadcastAck,
    selectedRoute = routing;
  let members = group.length ? [...group] : groupMembers(users, source, 5, seed);
  function commit() {
    const direct = mode === 'one' && ack;
    apply({
      friend: mode === 'one' ? to : -1,
      dm: direct,
      routing: direct ? selectedRoute : routing,
      broadcastAck: direct ? broadcastAck : retry,
      group: mode === 'group' ? members : [],
      seed,
      isolated,
    });
  }
  function display() {
    open(
      'Send to',
      `<div class="composer">
        <div id="sendModes" class="segments" role="group" aria-label="Message audience">
          <button data-send="all"><i data-icon="radio"></i>Everyone</button>
          <button data-send="group"><i data-icon="people"></i>Group</button>
          <button data-send="one"><i data-icon="pin"></i>Direct</button>
        </div>
        <section id="sendOptions"></section>
        <label id="broadcastReliability" for="broadcastAck">Retry if no relay is heard<input type="checkbox" id="broadcastAck" role="switch" ${retry ? 'checked' : ''}></label>
        <label for="isolate">Propagation only<input type="checkbox" id="isolate" role="switch" ${isolated ? 'checked' : ''}></label>
        <button class="accent" id="sendNow"></button>
      </div>`,
      false,
      audienceHelp,
    );
    for (const b of $('sendModes').children)
      b.onclick = () => {
        if (b.dataset.send === 'one') return pickReceiver(true);
        mode = b.dataset.send;
        if (mode === 'group' && !trafficChosen) {
          isolated = false;
          $('isolate').checked = false;
        }
        if (mode === 'all') commit();
        else render();
      };
    $('isolate').onchange = (e) => {
      trafficChosen = true;
      isolated = e.target.checked;
    };
    $('broadcastAck').onchange = (e) => {
      retry = e.target.checked;
    };
    $('sendNow').onclick = commit;
    render();
  }

  // Leave the draft unchanged until a valid tap. A completed one-to-one
  // pick returns straight to the map with a preview, never another modal.
  function pickReceiver(direct) {
    chooseOnMap({
      text: direct ? 'Tap a radio to receive your DM' : 'Tap a radio to track the broadcast',
      members: [],
      cancel: display,
      select(id) {
        if (id < 0 || id === source) return 'Tap a different radio';
        to = id;
        ack = direct;
        mode = 'one';
        commit();
      },
    });
  }
  function pickMember(index) {
    chooseOnMap({
      text: 'Tap a new group member',
      members,
      cancel: display,
      select(id) {
        if (id < 0 || id === source || id >= users) return 'Choose another handheld';
        if (members.includes(id) && id !== members[index]) return 'Already in this group. Pick another radio';
        members[index] = id;
        display();
      },
    });
  }
  function updateMode() {
    const selected = mode === 'one' && !ack ? 'all' : mode;
    for (const b of $('sendModes').children) b.setAttribute('aria-pressed', b.dataset.send === selected);
    $('broadcastReliability').hidden = selected === 'one';
  }
  function render() {
    const el = $('sendOptions'),
      submit = $('sendNow');
    updateMode();
    submit.textContent = 'Done';
    if (mode === 'all') {
      el.innerHTML = `<button class="outline" id="trackRadio"><i data-icon="crosshair"></i>Track one radio</button>`;
      $('trackRadio').onclick = () => pickReceiver(false);
      icons();
      return;
    }
    if (mode === 'one') {
      el.innerHTML = `
        <button class="outline" id="tapFriend"><span><b>${radioName(to)}</b><small>${nodes[to].name}</small></span>Change<i data-icon="crosshair"></i></button>
        <label for="wantAck">Direct message with ACK<input id="wantAck" type="checkbox" role="switch" ${ack ? 'checked' : ''}></label>
        <div id="routeChoice">
          <b>Routing</b>
          <div id="routing" role="group" aria-label="Direct message routing" class="segments">
            ${Object.entries(routingModes)
              .map(
                ([id, name]) =>
                  `<button data-route="${id}" title="${name}">${{ auto: 'Auto', fresh: 'Fresh', trace: 'Trace' }[id]}</button>`,
              )
              .join('')}
          </div>
        </div>
        <p class="sub" id="ackHelp"></p>`;
      const describe = () => {
        updateMode();
        $('routeChoice').hidden = !ack;
        for (const b of $('routing').children)
          b.setAttribute('aria-pressed', b.dataset.route === selectedRoute);
        $('ackHelp').textContent = ack
          ? routeHelp[selectedRoute]
          : 'Public broadcast. Only this receiver is scored.';
      };
      $('wantAck').onchange = (e) => {
        ack = e.target.checked;
        describe();
      };
      for (const b of $('routing').children)
        b.onclick = () => {
          selectedRoute = b.dataset.route;
          describe();
        };
      $('tapFriend').onclick = () => pickReceiver(ack);
      icons();
      describe();
      return;
    }
    el.innerHTML = `
      <div class="group-actions">
        <label for="groupSize">Group size <small>including you</small></label>
        <button id="fewer" aria-label="Remove member">−</button>
        <input type="number" id="groupSize" inputmode="numeric" min="2" max="${max}" step="1" value="${members.length + 1}">
        <button id="more" aria-label="Add member">+</button>
      </div>
      <div class="roster-title"><b id="rosterCount"></b><button id="newGroup"><i data-icon="shuffle"></i>Shuffle group</button></div>
      <div id="roster"></div>`;
    const size = $('groupSize');
    const roster = () => {
      $('fewer').disabled = members.length === 1;
      $('more').disabled = members.length + 1 >= max;
      $('newGroup').disabled = members.length + 1 >= max;
      $('rosterCount').textContent = members.length + ' recipient' + (members.length === 1 ? '' : 's');
      $('roster').innerHTML = members
        .map(
          (id, i) =>
            `<button data-member="${id}" data-index="${i}" title="Replace on map"><b>${radioName(id)}</b><span>${nodes[id].name}</span><i data-icon="crosshair"></i></button>`,
        )
        .join('');
      submit.textContent = 'Use group of ' + (members.length + 1);
      icons();
    };
    const resize = (n) => {
      size.value = Math.min(max, Math.max(2, Math.round(n)));
      members = groupMembers(users, source, Number(size.value), seed, members);
      roster();
    };
    size.oninput = () => {
      if (size.validity.valid && size.value) resize(size.valueAsNumber);
    };
    size.onchange = () => resize(Number(size.value));
    $('fewer').onclick = () => resize(members.length);
    $('more').onclick = () => resize(members.length + 2);
    $('newGroup').onclick = () => {
      members = groupMembers(users, source, members.length + 1, ++seed);
      roster();
    };
    $('roster').onclick = (e) => {
      const member = e.target.closest('[data-index]');
      if (member) pickMember(+member.dataset.index);
    };
    roster();
  }
  display();
}
