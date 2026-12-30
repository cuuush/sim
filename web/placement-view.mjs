import { wikiLinks } from './wiki.mjs';
import { benchmarkAt, benchmarkNote } from './benchmark.mjs';
import { festivalScenarios } from './scene.mjs';

const $ = (id) => document.getElementById(id);

// Reuse the festival renderer and its cached artwork. The preview is a
// separate, fixed viewport so cancel never alters the main map or radios.
function preview(festival, nodes, { users, placements, improved }) {
  const canvas = $('placementPreview');
  const ctx = canvas.getContext('2d');
  const w = canvas.width,
    h = canvas.height;
  const z = h / 1800;
  const sx = (x) => (w - h) / 2 + x * z,
    sy = (y) => y * z;
  festival.draw(ctx, { w, h, sx, sy, z, layers: { camps: true, trees: true } });
  ctx.fillStyle = '#0417298c';
  ctx.fillRect(0, 0, w, h);
  function dot(p, radius, fill, stroke) {
    ctx.beginPath();
    ctx.arc(sx(p.x), sy(p.y), radius, 0, 2 * Math.PI);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  }
  for (const p of nodes) {
    if (!p.beacon) dot(p, 2.8, '#acf1ffad');
  }
  if (improved) for (const p of nodes.slice(users)) dot(p, 23, '#0e151985', '#edf5ff');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 23px Manrope, sans-serif';
  placements.forEach((p, i) => {
    dot(p, 18, '#ffbe55', '#111c22');
    ctx.fillStyle = '#111c22';
    ctx.fillText(i + 1, sx(p.x), sy(p.y));
  });
}

function comparison({ before, after, placements, users, improved }, dm) {
  const row = (label, key, format = String) =>
    `<tr><td>${label}</td><td>${format(before[key])}</td>${improved ? '<td>' + format(after[key]) + '</td>' : ''}</tr>`;
  const fraction = (total) => (n) => n + '/' + total;
  return `<table id="placementScores">
    <thead><tr><th>Metric</th><th>Current</th>${improved ? '<th>Proposed</th>' : ''}</tr></thead>
    <tbody>
      ${row('Two-way reach', 'covered', fraction(users))}
      ${placements.length > 1 ? row('In range of 2+', 'redundant') + row('Largest beacon group', 'connected', fraction(placements.length)) : ''}
      ${row('Deliveries', 'hits', fraction(before.total))}
      ${dm ? row('DM confirmations', 'confirmed', fraction(before.trials)) : ''}
      ${row('Airtime per send', 'airtime', (n) => n.toFixed(2) + ' s')}
    </tbody></table>`;
}

function recommendation({ placements, users, improved, rejected, before }, nodes) {
  if (!improved) {
    if (!rejected) return 'No tested move improved coverage or beacon links.';
    const [metric, label] =
      rejected.connected < before.connected
        ? ['connected', 'the largest beacon group']
        : rejected.hits < before.hits
          ? ['hits', 'deliveries']
          : ['confirmed', 'DM confirmations'];
    return `An alternative layout reduced ${label} from ${before[metric]} to ${rejected[metric]}.`;
  }
  const changed = [];
  placements.forEach(({ x, y }, i) => {
    const p = nodes[users + i];
    if (p.x !== x || p.y !== y) changed.push(i);
  });
  if (changed.length !== 1)
    return `Move ${changed.length} of ${placements.length} beacons. Keep the same heights.`;
  const i = changed[0];
  const from = nodes[users + i].name,
    to = placements[i].name;
  return `Move beacon ${i + 1} ${from === to ? 'within ' + to : 'from ' + from + ' to ' + to}.`;
}

function results(result, { c, nodes, dm, isolated, source, friend, festival, apply, dialog }) {
  const { before, after, placements, improved, tested } = result;
  const gain = after.covered - before.covered;
  const headline = !improved
    ? 'Keep your current placement'
    : gain > 0
      ? `${gain} more handheld${gain === 1 ? '' : 's'} in two-way range`
      : after.redundant > before.redundant
        ? 'More handhelds with backup coverage'
        : 'A larger connected group of beacons';
  const sites = placements
    .map(({ name }, i) => {
      const p = nodes[c.users + i];
      return `<tr><td>${i + 1}</td><td>${p.name}</td>${improved ? '<td>' + name + '</td>' : ''}<td>${p.radioHeight ?? c.mast} m</td></tr>`;
    })
    .join('');
  $('placementSearch').hidden = true;
  $('placementResult').innerHTML = `<h3>${headline}</h3>
    <p>${recommendation(result, nodes)}</p>
    ${comparison(result, dm)}
    <canvas id="placementPreview" width="720" height="540" role="img" aria-label="Camp beacons on the festival map. Locations listed below."></canvas>
    <div class="placement-key">${improved ? '<span class="current">Current</span>' : ''}<span>${improved ? 'Proposed' : 'Beacons'}</span><span>Handhelds</span></div>
    <div class="placement-actions">
      <button id="cancelPlacement" class="outline">${improved ? 'Cancel' : 'Close'}</button>
      ${improved ? '<button id="applyPlacement" class="accent">Apply placement</button>' : ''}
    </div>
    <details>
      <summary>Beacon locations · ${placements.length}</summary>
      <table><thead><tr><th>#</th><th>Current</th>${improved ? '<th>Proposed</th>' : ''}<th>Height</th></tr></thead>
      <tbody>${sites}</tbody></table>
    </details>
    <p class="sub">${tested} campground sites · ${before.trials} matched send${before.trials === 1 ? '' : 's'} ${isolated ? 'without' : 'with'} background traffic. ${source >= c.users || friend >= c.users ? 'Beacons in this conversation follow their new locations. ' : ''}Simulated estimate. Verify access and signal on site.</p>`;
  $('cancelPlacement').onclick = () => dialog.close();
  if (improved)
    $('applyPlacement').onclick = () => {
      dialog.close();
      apply(placements);
    };
  preview(festival, nodes, result);
}

export function showPlacement(options) {
  const { open, dialog, request, c, frame } = options;
  const scene = festivalScenarios[c.scene];
  open(
    'Optimize placement',
    `<div class="placement">
    <p class="placement-meta">${scene.title} · ${scene.time}${c.move || options.liveTrial ? ' + ' + frame + ' min' : ''} · ${c.preset} · ${c.beacons} beacon${c.beacons === 1 ? '' : 's'}</p>
    ${options.liveTrial ? '<p class="sub">' + benchmarkNote + ' One send per layout at ' + benchmarkAt + ' s.</p>' : ''}
    <div id="placementSearch">
      <p>Finding campground sites that reach more handhelds in both directions and keep beacons connected.</p>
      <progress id="placementProgress" max="1" value="0" aria-label="Placement search"></progress>
      <div id="checkStatus" role="status">Checking current sites…</div>
      <button id="cancelSearch" class="outline">Cancel</button>
    </div>
    <div id="placementResult" aria-live="polite"></div>
  </div>`,
    false,
    `<h3>How the search works</h3>
    <p>The search tries campground locations at the current heights. It favors wider reach, then backup coverage. It keeps plans that preserve or improve the size of the largest beacon group, message deliveries and DM confirmations.</p>
    <h3>Reading the results</h3>
    <p>Two-way reach counts handhelds with a direct link to a beacon. Each direction must meet receiver sensitivity at this snapshot. A second beacon in range offers backup coverage.</p>
    <p>A beacon group connects directly or through other beacons, before hop limits. An isolated beacon counts as a group of one.</p>
    <p>Both layouts use the same sender, audience and starting conditions. Airtime sums transmissions per message, including relays. Individual results can vary.</p>
    <p>Apply placement moves the existing beacons. You can undo the move until you change the layout or refresh.</p>
    ${wikiLinks('placement')}`,
  );
  $('cancelSearch').onclick = () => dialog.close();
  request({ optimize: true, frame }, (row) => {
    $('placementProgress').value = row.progress;
    if (row.result) results(row.result, options);
    return row.status;
  });
}
