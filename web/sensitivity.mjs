// Paired counterfactuals. Keep the layout, link shadow samples, probe times,
// random seeds and other radio settings. Re-run forwarding and channel access
// each time. The several attempts share paths and are not independent samples.
import { recipients } from './audience.mjs';
import { positionFrame } from './frames.mjs';
import { simulate } from './network.mjs';
import { antennaHeight, crowdLoss, pathLoss } from './rf.mjs';

export const overhead = 2.1;

export function heightStudy(site, c, a, b) {
  const check = (label, from, to) => {
    const { ha, hb, roofs, vehicle, rssi } = pathLoss(site, c, from, to, []);
    return { label, ha, hb, roofs, vehicle, rssi };
  };
  const rows = [check('Current', a, b)];
  const lift = (p) => (!p.beacon && antennaHeight(c, p) < overhead ? { ...p, radioHeight: overhead } : p);
  const from = lift(a),
    to = lift(b);
  if (from !== a) rows.push(check('Sender up', from, b));
  if (to !== b) rows.push(check(from === a ? 'Receiver up' : 'Both up', from, to));
  return rows;
}

// Re-trace just the reciprocal links incident on the lifted radios. Subtract
// the old median path loss so the same shadow draw survives the comparison.
export function raiseRadios(scans, c, ids) {
  return scans.map((scan) => {
    const { terrain, nodes } = scan;
    const n = nodes.length;
    const updated = nodes.slice(),
      loss = scan.loss.slice();
    const lifted = new Set(
      ids.filter((i) => i >= 0 && i < n && !nodes[i].beacon && antennaHeight(c, nodes[i]) < overhead),
    );
    for (const i of lifted) updated[i] = { ...nodes[i], radioHeight: overhead };
    for (const i of lifted)
      for (let j = 0; j < n; j++) {
        if (j === i || (lifted.has(j) && j < i)) continue;
        const delta = pathLoss(terrain, c, updated[i], updated[j]) - pathLoss(terrain, c, nodes[i], nodes[j]);
        loss[i * n + j] = loss[j * n + i] = scan.loss[i * n + j] + delta;
      }
    return { nodes: updated, loss };
  });
}

// Packed lower triangle for the expensive integrals. No map or packet state
// is changed. Reusing them avoids re-tracing the site for each parameter.
export function collectTerms(n) {
  const values = new Float32Array((4 * n * (n - 1)) / 2);
  return {
    values,
    record(i, j, t) {
      const k = 4 * ((i * (i - 1)) / 2 + j);
      values[k] = t.people;
      values[k + 1] = t.facing;
      values[k + 2] = t.forest;
      values[k + 3] = t.vehicle;
    },
  };
}
function* ensureTerms(scans, c) {
  for (const [frame, scan] of scans.entries()) {
    if (scan.terms) continue;
    const { nodes, terrain } = scan,
      n = nodes.length,
      store = collectTerms(n),
      t = {};
    let pause = performance.now() + 48;
    for (let i = 1; i < n; i++) {
      for (let j = 0; j < i; j++) {
        pathLoss(terrain, c, nodes[i], nodes[j], null, t);
        store.record(i, j, t);
      }
      if (performance.now() > pause) {
        yield { progress: Math.floor((100 * (frame + (i * (i + 1)) / (n * (n - 1)))) / scans.length) };
        pause = performance.now() + 48;
      }
    }
    scan.terms = store;
  }
}

export function adjustLinks(scans, c, { wear, crowdCap, trees, roofs }) {
  const cap = { ...c, crowdCap };
  return scans.map(({ loss: original, nodes, terms }) => {
    const loss = original.slice(),
      n = nodes.length,
      v = terms.values;
    let k = 0;
    for (let i = 1; i < n; i++)
      for (let j = 0; j < i; j++, k += 4) {
        const delta =
          wear != null
            ? (wear - c.wear) * v[k + 1]
            : crowdCap != null
              ? crowdLoss(cap, v[k]) - crowdLoss(c, v[k])
              : trees != null
                ? (trees - 1) * v[k + 2]
                : roofs === false
                  ? -v[k + 3]
                  : 0;
        loss[i * n + j] = loss[j * n + i] = original[i * n + j] + delta;
      }
    return { nodes, loss };
  });
}

export function outcome(result, targets) {
  let received = 0,
    complete = 0;
  for (const t of result.trials) {
    const hits = targets.reduce((sum, i) => sum + Number(t.forward[i].at !== null), 0);
    received += hits;
    complete += Number(hits === targets.length);
  }
  return {
    received,
    total: targets.length * result.trials.length,
    complete,
    count: result.trials.length,
    acks: result.confirmed,
  };
}

export function* sensitivity({ c, source, friend, dm, isolated, audience }, scans, baseline) {
  const targets = recipients(c.users, source, audience);
  const measure = (label, links = scans, settings = c) => ({
    label,
    ...outcome(simulate(settings, links, source, friend, dm, false, isolated), targets),
  });
  yield { label: 'Current settings', ...outcome(baseline, targets) };
  if (!scans[0].nodes[source].beacon && c.handheld < overhead) {
    yield measure('Sender at 2.1 m', raiseRadios(scans, c, [source]));
    if (friend >= 0 && !scans[0].nodes[friend].beacon)
      yield measure('Both at 2.1 m', raiseRadios(scans, c, [source, friend]));
  }
  yield measure('Noise +6 dB', scans, { ...c, extraNoise: c.extraNoise + 6 });
  if (!isolated) {
    yield {
      label: 'No other traffic',
      ...outcome(simulate(c, scans, source, friend, dm, false, true), targets),
    };
    const positionProfile = c.positionProfile === 'full' ? 'compact' : 'full';
    yield measure('GPS · ' + positionFrame(positionProfile) + ' B', scans, { ...c, positionProfile });
  }
  yield* ensureTerms(scans, c);
  const change = (name, adjust) => measure(name, adjustLinks(scans, c, adjust));
  if (c.occupancy > 0) yield change('No vehicle roofs', { roofs: false });
  if (c.bodies) {
    const wear = c.wear === 3 ? 5.5 : 3;
    yield change('Wearer · ' + wear + ' dB', { wear });
    for (const crowdCap of [20, 30])
      if (c.crowdCap !== crowdCap) yield change('Crowd cap · ' + crowdCap + ' dB', { crowdCap });
  }
  if (c.forest) yield change('Tree loss −25%', { trees: 0.75 });
}
