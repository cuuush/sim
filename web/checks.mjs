import { wikiLinks } from './wiki.mjs';
import { benchmarkAt, benchmarkNote } from './benchmark.mjs';
import { carries } from './scene.mjs';
import { heightStudy } from './sensitivity.mjs';
import { usKit } from './beacons.mjs';

const $ = (id) => document.getElementById(id);
const pct = (v) => (v == null ? '—' : v.toFixed(1) + '%');
const row = (cells, first = false) =>
  '<tr' +
  (first ? ' class="highlight"' : '') +
  '>' +
  cells.map((v) => '<td>' + v + '</td>').join('') +
  '</tr>';
const table = (id, headers, body = '') =>
  '<table class="checks"><thead><tr>' +
  headers.map((h) => '<th>' + h + '</th>').join('') +
  '</tr></thead><tbody id="' +
  id +
  '">' +
  body +
  '</tbody></table>';

export function heightTable(site, c, from, to) {
  const placement = p => p.beacon ? 'Camp beacon' : carries[p.carry]?.name ?? 'Handheld';
  const rows = heightStudy(site, c, from, to);
  if (rows.length === 1) return '';
  return (
    '<h3>Direct path at different heights</h3>' +
    `<p class="sub">${placement(from)} → ${placement(to)}</p>` +
    table(
      'heights',
      ['Height · m', 'Roof runs', 'Roof loss', 'Signal'],
      rows
        .map(({ ha, hb, roofs, vehicle, rssi }, i) =>
          row(
            [
              ha.toFixed(2) + ' → ' + hb.toFixed(2),
              roofs,
              vehicle.toFixed(1) + ' dB',
              rssi.toFixed(1) + ' dBm',
            ],
            !i,
          ),
        )
        .join(''),
    ) +
    '<p class="sub">Sender → receiver. Raising a card to 2.1 m changes the ray, crowd clearance and ground reflection. We hold body loss fixed. Even a clear center line can skim roofs in the Fresnel zone. Signal is median direct power before random shadowing.</p>'
  );
}

export function showChecks({
  liveTrial,
  open,
  request,
  c,
  dm,
  friend,
  source,
  selected,
  site,
  nodes,
  radioName,
  back,
  group,
  at,
}) {
  const target = friend >= 0 ? friend : selected;
  const single = friend >= 0;
  const oneSend = !!liveTrial || Number.isFinite(c.probeAt);
  const aim = single ? radioName(friend) : group.length ? 'Group' : 'Everyone';
  open(
    'Height & assumptions',
    '<div class="check-lead">' +
      radioName(source) +
      ' → ' +
      aim +
      ' · ' +
      c.preset +
      '</div>' +
      (target >= 0 && target !== source
        ? (!single ? '<p class="sub">Sample link to ' + radioName(target) + ' at ' + at + ' s</p>' : '') +
          heightTable(site, c, nodes[source], nodes[target])
        : '') +
      (liveTrial ? '<p class="sub">' + benchmarkNote + '</p>' : '') +
      (oneSend ? '<h3>One request at ' + (liveTrial ? benchmarkAt : at) + ' s</h3>' : '<h3>Eight sends over the mesh</h3>') +
      table('checks', ['Change', single ? 'Received' : 'Receipts', dm ? 'ACKs' : 'All reached']) +
      '<p role="status" id="checkStatus">Replaying the same layout…</p>' +
      '<button id="backToTest" class="outline">Back to delivery</button>' +
      '<p class="sub">One change per run. Same people, link shadow samples, request timing and random seeds. Contention, relay paths and automatic update times can change. ' +
      (dm
        ? 'An ACK needs a successful return trip.'
        : 'All reached counts messages that got to every intended recipient.') +
      ' Only deliveries observed before cutoff count. These results cannot establish a delivery probability.</p>',
    false,
    '<h3>Which assumptions need field measurements?</h3>' +
      '<p class="sub">We assume ' +
      c.wear +
      ' dB per wearer. A <a href="https://doi.org/10.1109/ACCESS.2023.3239896" target="_blank">915 MHz tracker study</a> saw about 3 dB on average with a chest mount. Pack orientation is unmeasured.</p>' +
      '<p class="sub">The ' +
      c.crowdCap +
      ' dB crowd cap and density curve need calibration. A <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC7249162/" target="_blank">Tomorrowland study</a> measured about 19 dB peak average change over many fixed links at 868 MHz. That average cannot set a limit on an individual link.</p>' +
      '<p class="sub">Tree loss and noise changes are stress tests. Roof heights, mast heights, antenna gains, traffic, and the 6 dB collision rule remain uncertain. Try multiple seeds.</p>' +
      wikiLinks('terrain', 'buildings'),
  );
  $('backToTest').onclick = back;
  const body = $('checks');
  request({}, (r) => {
    if (r.progress != null) return 'Tracing paths · ' + r.progress + '%';
    body.insertAdjacentHTML(
      'beforeend',
      row(
        [r.label, r.received + ' / ' + r.total, (dm ? r.acks : r.complete) + ' / ' + r.count],
        !body.children.length,
      ),
    );
    return 'Testing assumptions…';
  });
}

export function showCamp({
  liveTrial,
  c,
  nodes,
  beacon,
  frame,
  open,
  radioName,
  select,
  move,
  send,
  request,
  settings,
  adjustHeight,
}) {
  const choices = nodes
    .slice(c.users)
    .map((node, i) => {
      const n = i + c.users;
      return (
        '<option value="' +
        n +
        '" ' +
        (n === beacon ? 'selected' : '') +
        '>' +
        radioName(n) +
        ' · ' +
        node.name +
        '</option>'
      );
    })
    .join('');
  const elevated = c.beaconPower > usKit;
  open(
    'Camp coverage',
    '<div class="camp-actions"><select aria-label="Camp beacon" id="campChoice">' +
      choices +
      '</select><button id="campMove">Move</button></div>' +
      '<p class="check-lead">' +
      c.preset +
      ' · ' +
      (nodes[beacon].radioHeight ?? c.mast) +
      ' m pole · ' +
      c.beaconPower +
      ' dBm (' +
      Math.round(10 ** (c.beaconPower / 10)) +
      ' mW) · ' +
      c.beaconGain +
      ' dBi net</p>' +
      (elevated ? '<p class="warn">Hypothetical output above the RAK kit’s stated US limit.</p>' : '') +
      '<label for="localMast">This beacon’s height <output id="localHeight"></output></label><input id="localMast" type="range" min="1" max="10" step="0.1">' +
      '<h3>Direct links · ' +
      c.users +
      ' handhelds</h3>' +
      table('coverage', ['One change', 'Camp →', '→ Camp', 'Both']) +
      '<p class="sub" id="directNote"></p>' +
      '<button class="accent" id="campSend">Broadcast with traffic</button>' +
      '<h3>Four minutes with traffic</h3>' +
      (liveTrial ? '<p class="sub">' + benchmarkNote + '</p>' : '') +
      table('outages', ['Beacons', 'Text reach', 'Busy', 'At camp']) +
      '<p role="status" id="checkStatus">Testing beacon outages…</p>' +
      '<p class="sub" id="campNote"></p>' +
      '<div id="powerEstimate"></div>' +
      '<button class="outline" id="campTune">Adjust height, power & battery</button>',
    false,
    '<h3>Direct links</h3>' +
      '<p>Camp → counts handhelds that can hear this beacon. → Camp counts handhelds it can hear. Both requires a usable signal in each direction.</p>' +
      '<p>Every link starts at local ground elevation plus antenna height. The model traces ridges, trees and parked roofs. It uses a smooth-ground reference even where the direct ray is obstructed. The weaker ground loss row halves positive ground loss on blocked links as a sensitivity test. Neither ground assumption has been measured on site.</p>' +
      '<h3>Traffic and outages</h3>' +
      '<p>Text reach counts deliveries out of all intended recipients across public and group broadcasts. Busy is the median channel utilization at the handhelds. At camp counts distinct public position senders heard by any beacon out of those who tried to queue a public fix. These runs use background traffic only.</p>' +
      '<h3>Hardware and settings</h3>' +
      '<p class="sub"><a href="https://efmesh.com/docs/camp-nodes.html" target="_blank">EF Mesh</a> recommends an elevated PeakMesh RAK High Power camp client. The <a href="https://store.rakwireless.com/products/meshtastic-1w-lora-booster-kit-rak3401" target="_blank">US kit</a> lists about 24.5 dBm conducted. The 30 dBm row is a hardware limit test. Actual output, antenna and permitted settings depend on your specific radio and configuration.</p>' +
      '<p class="sub">The <a href="https://efmesh.com/docs/recommended-settings.html" target="_blank">community guide</a> specifies US, MediumFast, 3 hops, slot 0, Client and rebroadcast ALL. Coordinate any special role. Check the installed antenna, feed loss and approved configuration before use.</p>' +
      wikiLinks('beacons', 'placement'),
  );
  const height = $('localMast');
  height.value = nodes[beacon].radioHeight ?? c.mast;
  height.oninput = () => {
    $('localHeight').textContent =
      height.value + ' m · ' + (height.valueAsNumber / 0.3048).toFixed(1) + ' ft';
    height.style.setProperty('--value', ((height.valueAsNumber - 1) * 100) / 9 + '%');
  };
  height.oninput();
  height.onchange = () => adjustHeight(beacon, height.valueAsNumber);
  $('campChoice').onchange = (e) => select(+e.target.value);
  $('campMove').onclick = () => move(beacon);
  $('campSend').onclick = () => send(beacon);
  $('campTune').onclick = settings;
  request({ beacon }, (r) => {
    if (r.coverage) {
      const { rows, unique, any, elevation } = r.coverage;
      $('coverage').innerHTML = rows
        .map(({ label, down, up, both }, i) => row([label, down, up, both], !i))
        .join('');
      $('directNote').textContent =
        unique +
        ' can reach only this beacon directly. ' +
        any +
        ' can reach at least one. No collisions or relays. Ground ' +
        elevation.toFixed(1) +
        ' m' +
        (c.move ? ' · minute ' + frame : '') +
        '.';
    } else {
      const first = !$('outages').children.length;
      $('outages').insertAdjacentHTML(
        'beforeend',
        row([r.label, pct(r.text), pct(r.busy), r.positions + ' / ' + r.origins], first),
      );
      if (first) {
        const { stats, energy: e } = r;
        $('campNote').textContent =
          'Of ' +
          r.texts +
          ' background broadcasts this node heard ' +
          stats.received +
          ' and forwarded ' +
          stats.forwarded +
          '. Other copies can cancel its turn.';
        $('powerEstimate').innerHTML =
          '<h3>Battery without solar · all active</h3>' +
          '<div class="power-readout"><div><b>' +
          e.weekendWh.toFixed(1) +
          ' Wh</b>96 h demand</div><div><b>' +
          e.usableWh.toFixed(1) +
          ' Wh</b>usable pack</div><div><b>' +
          pct(100 * e.duty) +
          '</b>TX time</div></div>' +
          '<p class="sub">This beacon sent for ' +
          stats.txSeconds.toFixed(2) +
          ' s in 4 min. A repeat of this load ' +
          (e.weekendWh > e.usableWh ? 'exceeds' : 'fits') +
          ' the assumed pack budget. ' +
          c.campBattery.toLocaleString('en-US') +
          ' mAh at 3.7 V, 80% usable. No credit for sunlight.</p>' +
          '<p class="sub">Stress estimate at 5 V with ' +
          c.campIdle +
          ' mA listening for the whole unit. Each transmit uses the <a href="https://docs.rakwireless.com/product-categories/wisblock/rak13302/datasheet-vd/" target="_blank">RAK module peak</a> of ' +
          e.peak +
          ' mA at the ' +
          e.sample +
          ' dBm table point plus board overhead. Measure the complete unit under load. A pack can have enough energy yet fail on a current spike.</p>';
      }
    }
    return 'Testing beacon outages…';
  });
}
