import { wikiLinks } from './wiki.mjs';
const $ = (id) => document.getElementById(id);
const green = '#b6ff91',
  blue = '#61dfff',
  red = '#ff8b84',
  grey = '#9bacb7';
const routeLabel = (r) =>
  !r
    ? 'Waiting'
    : !r.delivered
      ? 'Missed'
      : r.direct
        ? 'Direct'
        : r.hops + ' relay' + (r.hops === 1 ? '' : 's');
const receipt = (r) => (r.delivered ? (r.confirmed ? 'ACK returned' : 'No ACK') : '');
const time = (t) => (t < 1 ? Math.round(t * 1000) + ' ms' : t.toFixed(2) + ' s');

export function incoming({ target, users, group, nodes, radioName, open, dialog, map, select }) {
  const ids = group.length
    ? [...group]
    : Array.from({ length: users }, (_, i) => i).filter((id) => id !== target);
  const members = new Set(ids);
  const byArea = new Map();
  for (const id of ids) {
    const name = nodes[id].name;
    if (!byArea.has(name)) byArea.set(name, []);
    byArea.get(name).push(id);
  }
  // Only completed experiments get a colour. An untested radio is never
  // classified as a miss, even if the user cancels while the worker runs.
  const rows = [],
    summary = { tested: 0, direct: 0, relayed: 0, confirmed: 0, delivered: 0, total: ids.length };
  let lastRender = -Infinity;
  const view = {
    target,
    rows,
    focus: -1,
    members,
    color(id) {
      if (!members.has(id)) return '#617784';
      const r = rows[id];
      return !r ? grey : r.direct ? green : r.delivered ? blue : red;
    },
    label(id) {
      const r = rows[id];
      return id === target
        ? 'DM receiver'
        : !members.has(id)
          ? 'Outside this test'
          : !r
            ? 'Waiting for test'
            : routeLabel(r) + (r.delivered ? ' · ' + time(r.at) + ' · ' + receipt(r) : '');
    },
    update(row) {
      for (const r of row.results) rows[r.sender] = r;
      Object.assign(summary, row);
      // Store every result, but batch screen and accessibility updates on
      // fast workers. Always render the final tally immediately.
      const now = performance.now();
      if (summary.tested < summary.total && now - lastRender < 100) return;
      lastRender = now;
      render();
      map.redraw();
    },
    choose(id, locate = false) {
      if (!members.has(id)) return false;
      view.focus = id;
      if (locate) map.fitPair(null, null, null, rows[id]?.path?.length ? rows[id].path : [id, target]);
      render();
      map.redraw();
      return true;
    },
    report,
    render,
  };
  const card = $('reachCard');
  function render() {
    const { tested, total, delivered, direct, relayed, confirmed } = summary;
    const done = tested === total;
    const id = view.focus;
    const member = members.has(id);
    const missed = tested - delivered;
    const arc = (n) => (100 * n) / total + '%';
    const pie = `conic-gradient(${green} 0 ${arc(direct)},${blue} ${arc(direct)} ${arc(delivered)},${red} ${arc(delivered)} ${arc(tested)},#405256 ${arc(tested)} 100%)`;
    card.hidden = false;
    card.disabled = !done;
    card.innerHTML = `<span class="mini-pie" style="background:${pie}"></span><span class="count-label"><b>${done ? delivered + '/' + total + ' arrived' : tested + '/' + total + ' tested'}</b><small>${done ? confirmed + ' ACKs · By area ›' : 'Testing DMs…'}</small></span>`;
    card.setAttribute('aria-label', card.innerText);
    $('incomingOpen').disabled = !done;
    $('incomingOpen').textContent = group.length ? 'Group' : 'By area';
    $('incomingHint').textContent = member
      ? radioName(id) + ' · ' + view.label(id)
      : done
        ? direct + ' direct · ' + relayed + ' relayed · ' + missed + ' missed'
        : 'One DM per sender · ' + tested + ' of ' + total;
    $('incomingTry').hidden = !member || !rows[id];
    $('incomingTry').onclick = () => select(id);
    $('incomingOpen').onclick = report;
  }
  function entry(id) {
    const r = rows[id];
    const note = r.delivered ? time(r.at) + ' · ' + receipt(r) : 'No delivery';
    return `<button data-incoming="${id}"><b>${radioName(id)}</b><span style="color:${view.color(id)}">${routeLabel(r)}</span><small>${note}</small></button>`;
  }
  function report() {
    const { tested, total, direct, relayed, delivered, confirmed } = summary;
    if (tested !== total) return;
    const areas = [...byArea]
      .map(([name, group]) => {
        const members = group.map((id) => rows[id]);
        const hits = members.filter((r) => r.delivered).length;
        return {
          name,
          group,
          hits,
          misses: group.length - hits,
          acks: members.filter((r) => r.confirmed).length,
        };
      })
      .sort((a, b) => b.misses - a.misses || b.group.length - a.group.length);
    const table = areas
      .map(
        ({ name, group, hits, misses, acks }, i) =>
          `<details data-incoming-area="${i}" ${ids.length <= 10 ? 'open' : ''}><summary><span>${name}</span><b class="${misses ? 'gap' : ''}">${hits}/${group.length}</b><small>${acks} ACK</small></summary><div>${ids.length <= 10 ? group.map(entry).join('') : ''}</div></details>`,
      )
      .join('');
    const help = `<p>Each handheld sends one separate direct message to ${radioName(target)} in the current snapshot. The target stays fixed. The radios are assumed to have each other's keys.</p>
    <p>Direct means no relay was needed. Relayed means a forwarded copy arrived first. An ACK means confirmation also got back to the sender. It cannot tell you whether someone read a message.</p>
    <p>These tests use the selected modem, hop limit, routing and radio settings. Other traffic is quiet. Retries, overlapping relays and contention within each DM still count. Try a pair with background traffic in Direct to compare. A single simulated result can vary on the next send.</p>
    <p>Expand an area and tap a sender to trace its actual route. Open DM sets up that conversation for a fresh test. The two arrows return to the original broadcast.</p>
    ${wikiLinks('incoming', 'messages')}`;
    open(
      'Who can reach ' + radioName(target) + '?',
      `<p>${nodes[target].name} · ${total} separate DMs · Propagation only</p>
      <div class="power-readout"><div><b>${direct}</b>Direct</div><div><b>${relayed}</b>Relayed</div><div><b class="gap">${total - delivered}</b>Missed</div></div>
      <h3>${delivered} delivered · ${confirmed} confirmed</h3>
      <div id="incomingAreas">${table}</div>`,
      false,
      help,
    );
    const root = $('incomingAreas');
    if (ids.length > 10)
      for (const el of root.querySelectorAll('details')) {
        el.ontoggle = () => {
          if (el.open && !el.lastElementChild.childElementCount)
            el.lastElementChild.innerHTML = areas[+el.dataset.incomingArea].group.map(entry).join('');
        };
      }
    root.onclick = (e) => {
      const row = e.target.closest('[data-incoming]');
      if (!row) return;
      dialog.close();
      view.choose(+row.dataset.incoming, true);
    };
  }
  return view;
}

export function inboundMode(enabled, hasFriend, group) {
  $('editor').classList.toggle('incoming', enabled);
  $('sender').querySelector('small').textContent = enabled ? 'To' : 'From';
  if (enabled) $('modeName').textContent = 'DM from';
  else if (!hasFriend) $('modeName').textContent = group.length ? 'Group chat' : 'Broadcast';
  const label = enabled
    ? 'Return to broadcast'
    : hasFriend
      ? 'Reverse direction'
      : 'Who can reach this radio?';
  $('swap').title = label;
  $('swap').setAttribute('aria-label', label);
  $('reachCard').disabled = false;
  if (enabled) {
    $('legend').hidden = false;
    $('legend').classList.add('hop-key');
    $('legend').innerHTML =
      [
        [green, 'Direct'],
        [blue, 'Relayed'],
        [red, 'Missed'],
      ]
        .map(([color, text]) => `<span><em class="dot" style="background:${color}"></em>${text}</span>`)
        .join('') + '<span class="rf-edge">Incoming DMs · Propagation only</span>';
  }
}
