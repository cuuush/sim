import { random } from './scene.mjs';

export const routingModes = {
  auto: 'Automatic · EF27',
  fresh: 'Forget between sends',
  trace: 'Traceroute first',
};

const routeHelp = {
  auto: 'Try a learned next hop when available. Otherwise, eligible radios can relay the DM.',
  fresh: 'Start each DM without a learned route to see what route memory changes.',
  trace:
    'Try one readable traceroute round trip before the eight encrypted DMs. A reply may reveal a next hop.',
};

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
  let to = friend,
    ack = friend < 0 || dm,
    retry = broadcastAck,
    selectedRoute = routing;
  let members = group.length ? [...group] : groupMembers(users, source, 5, seed);
  const options = nodes
    .map((node, id) =>
      id === source ? '' : `<option value="${id}">${radioName(id)} · ${node.name}</option>`,
    )
    .join('');
  const segment = (id, name, icon) =>
    `<button data-send="${id}" aria-pressed="${mode === id}"><i data-icon="${icon}"></i>${name}</button>`;
  function display() {
    open(
      'Recipients for ' + radioName(source),
      `
      <div class="composer">
        <div id="sendModes" class="segments" role="group" aria-label="Message audience">
          ${segment('all', 'Everyone', 'radio')}${segment('group', 'Group', 'people')}${segment('one', 'One radio', 'pin')}
        </div>
        <section id="sendOptions"></section>
        <div id="broadcastReliability">
          <label class="quiet" for="broadcastAck">Retry if no relay is heard<input type="checkbox" id="broadcastAck" aria-describedby="broadcastHelp" ${retry ? 'checked' : ''}></label>
          <p class="sub" id="broadcastHelp">A relay echo can stop retries. Only the simulator shows who received the broadcast. Recipients send no individual confirmations.</p>
        </div>
        <label class="quiet" for="isolate">Propagation only<input type="checkbox" id="isolate" role="switch" ${isolated ? 'checked' : ''}></label>
        <p class="sub" id="quietHelp"></p>
        <button class="accent" id="sendNow"></button>
      </div>`,
    );
    icons();
    for (const b of $('sendModes').children)
      b.onclick = () => {
        mode = b.dataset.send;
        for (const item of $('sendModes').children) item.setAttribute('aria-pressed', item === b);
        render();
      };
    $('isolate').onchange = () => {
      isolated = $('isolate').checked;
      $('quietHelp').textContent = isolated
        ? 'Silence unrelated traffic. Relays, retries and acknowledgments can still use airtime.'
        : 'Test this message alongside the texts and automatic updates configured in Traffic.';
    };
    $('isolate').onchange();
    $('broadcastAck').onchange = (e) => {
      retry = e.target.checked;
    };
    $('sendNow').onclick = () => {
      if (mode === 'one' && to < 0) return pick();
      apply({
        friend: mode === 'one' ? to : -1,
        dm: mode === 'one' && ack,
        routing: mode === 'one' && ack ? selectedRoute : routing,
        broadcastAck: mode === 'one' && ack ? broadcastAck : retry,
        group: mode === 'group' ? members : [],
        seed,
        isolated,
      });
    };
    render();
  }
  function pick(index = -1) {
    chooseOnMap({
      text: index < 0 ? 'Tap the receiving radio' : 'Tap a new group member',
      members: index < 0 ? [] : members,
      cancel: display,
      select(id) {
        if (id < 0 || id === source) return 'Tap another radio on the map';
        if (index >= 0) {
          if (id >= users) return 'Choose a handheld for the group';
          if (members.includes(id) && id !== members[index])
            return 'Already in this group. Pick another radio';
          members[index] = id;
        } else to = id;
        display();
        return '';
      },
    });
  }
  function render() {
    const el = $('sendOptions'),
      submit = $('sendNow');
    $('broadcastReliability').hidden = mode === 'one' && ack;
    if (mode === 'all') {
      const count = users - Number(source < users);
      el.innerHTML = `<h3>Channel broadcast</h3>
        <p>Check delivery to ${count} handhelds. Each eligible radio can relay a copy. There are no individual acknowledgments.</p>
        <p class="sub">One message starts one broadcast. To simulate many people replying together, open Traffic and raise the surge at 2:00.</p>`;
      submit.textContent = 'Use everyone';
      return;
    }
    if (mode === 'one') {
      el.innerHTML = `<h3>Receiving radio</h3>
        <select id="toRadio" aria-label="Receiving radio"><option value="-1">Choose a radio…</option>${options}</select>
        <button class="outline" id="tapFriend"><i data-icon="crosshair"></i>Pick on map</button>
        <label class="ack-toggle">Direct message with ACK<input id="wantAck" type="checkbox" role="switch" ${ack ? 'checked' : ''}></label>
        <div id="routeChoice">
          <label for="routing">Simulated routing</label>
          <select id="routing" aria-describedby="ackHelp">${Object.entries(routingModes)
            .map(([id, name]) => `<option value="${id}">${name}</option>`)
            .join('')}</select>
        </div>
        <p class="sub" id="ackHelp"></p>`;
      $('toRadio').value = to;
      $('routing').value = selectedRoute;
      const describe = () => {
        $('routeChoice').hidden = !ack;
        $('broadcastReliability').hidden = ack;
        $('ackHelp').textContent = ack
          ? routeHelp[selectedRoute] +
            ' The same retry rules apply in all three tests. An ACK can be lost on the way back.'
          : 'Everyone on the channel can hear the broadcast. The test tracks this radio without asking for a reply.';
        submit.textContent =
          to < 0 ? 'Select receiver on map' : ack ? 'Use direct message' : 'Track this receiver';
        $('tapFriend').hidden = to < 0;
      };
      $('toRadio').onchange = (e) => {
        to = Number(e.target.value);
        describe();
      };
      $('wantAck').onchange = (e) => {
        ack = e.target.checked;
        describe();
      };
      $('routing').onchange = (e) => {
        selectedRoute = e.target.value;
        describe();
      };
      $('tapFriend').onclick = () => pick();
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
      <p class="sub">One encrypted channel broadcast. Members can read it. Other eligible radios can forward a sealed copy. No individual ACKs.</p>
      <div class="roster-title"><b id="rosterCount"></b><button id="newGroup"><i data-icon="shuffle"></i>Shuffle group</button></div>
      <div id="roster"></div>
      <p class="sub">Members come from the current crowd. Tap a member to replace them on the map.</p>`;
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
      if (member) pick(+member.dataset.index);
    };
    icons();
    roster();
  }
  display();
}
