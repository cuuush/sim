import { trialWalk } from './moving-links.mjs';
import { simulate } from './network.mjs';

export const benchmarkAt = 130;
export const benchmarkNote = 'These comparisons start with fresh traffic at the selected rate and hold the displayed crowd still. Live queues stay separate.';

// Re-running a radio change requires a new history for every affected
// transmitter. Comparing a live baseline with a cold alternative would
// attribute differences in backlog or movement to the radio change.
export function controlledStudy(data, scans, baseline, forecastRoute) {
  if (!baseline?.trials[0]?.live) return { data, scans, baseline };
  // Incoming DMs already run as independent quiet tests on one waypoint.
  if (data.inbound) return { data, scans: forecastRoute };
  const frame = forecastRoute[data.frame];
  if (!frame) throw Error('Choose a current crowd snapshot');
  const c = { ...data.c, move: false, probeAt: benchmarkAt, loadMinutes: 4 };
  const frozen = [frame];
  return {
    data: { ...data, c, frame: 0 },
    scans: frozen,
    // A camp outage study supplies its own background-only baseline.
    baseline: data.beacon == null
      ? simulate(c, frozen, data.source, data.friend, data.dm)
      : undefined,
  };
}

// Compare the actual map send with a single quiet send at the same point
// in the walk. The independent walk clock can be paused or started late.
// Use elapsed time here so sessions beyond four minutes still have one send.
export function quietTrial({ c, source, friend }, scans, loaded, forecastRoute) {
  const trial = loaded?.trials[0];
  if (!trial?.live) return simulate(c, scans, source, friend, false, false, true).trials[0];
  return simulate({ ...c, probeAt: 0 }, forecastRoute, source, friend, false, false, true, null,
    elapsed => trialWalk(trial, elapsed)).trials[0];
}
