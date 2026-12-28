// Counterfactuals for one sender and audience. Reuse the same map, people,
// background demand, and fading draws. Re-run contention and forwarding.
import { recipients } from './audience.mjs';
import { simulate } from './network.mjs';
import { snapshot, studyScans } from './paths.mjs';
import { campAt } from './camping.mjs';
import { clearSpot } from './scene.mjs';

export function siteCandidate(site, point) {
  if (!campAt(point.x, point.y)) return null;
  const p = clearSpot(site, point, 3);
  if (!p) return null;
  return { x: p.x, y: p.y, name: campAt(p.x, p.y), group: 7, beacon: true };
}

export function scorePlan(result, ids) {
  const n = result.trials.length;
  const total = ids.length * n;
  const hits = ids.reduce((sum, id) => sum + result.reach[id], 0);
  const airtime = result.trials.reduce(
    (seconds, t) => seconds + t.events.reduce((s, e) => s + e.end - e.t, 0),
    0,
  );
  return { hits, total, percent: (100 * hits) / total, airtime: airtime / n, confirmed: result.confirmed, n };
}

export function* planStudy({ c, source, friend, dm, audience, isolated, candidate, scope }, scans, baseline) {
  const ids = scope ?? recipients(c.users, source, audience);
  yield { current: true, ...scorePlan(baseline, ids) };
  const test = (settings, paths) =>
    scorePlan(simulate(settings, paths, source, friend, dm, false, isolated), ids);
  if (candidate) {
    if (c.beacons >= 20 || !candidate.beacon || !campAt(candidate.x, candidate.y))
      throw Error('Choose a campground point');
    const settings = { ...c, beacons: c.beacons + 1 };
    for (const radioHeight of [2.4, 3, 5]) {
      const paths = studyScans(scans, (frame) =>
        snapshot(
          frame.terrain,
          settings,
          frame.nodes.concat({ ...candidate, radioId: c.beacons, radioHeight }),
          frame,
        ),
      );
      yield { radioHeight, ...test(settings, paths) };
    }
  } else {
    for (const preset of new Set([c.preset, 'MediumFast', 'MediumTurbo'])) {
      for (const hops of new Set([c.hops, 2, 3])) {
        if (preset === c.preset && hops === c.hops) continue;
        yield { preset, hops, ...test({ ...c, preset, hops }, scans) };
      }
    }
  }
}
