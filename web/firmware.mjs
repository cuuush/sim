import { wikiLinks } from './wiki.mjs';
// Whole-fleet models pinned to source revisions. See FIRMWARE.md.
export const builds = {
  ef27: {
    label: 'EF Mesh · EF27',
    short: 'EF27',
    ref: '5741a58a2dc2ce1524216333269a92b35c20f146',
    repo: 'efmesh',
    maxHops: 3,
    // Active groups provision their own key in the festival scenario.
    // The public squad placeholder is ineligible for position sharing.
    defaults: {
      positionSeconds: 900, telemetrySeconds: 1800,
      eventMode: true, efExperiment: false, smartTime: 300, smartDistance: 200,
      privatePositionShare: 100, forestPositions: true, forestFirst: false, keepalive: 1800,
    },
  },
  stock: {
    label: 'Meshtastic · 2.8.4 α',
    short: '2.8.4 α',
    ref: '24904d026546b3cab49344010a1948474e725d2f',
    repo: 'meshtastic',
    maxHops: 7,
    defaults: {
      // Opt-in telemetry uses the upstream zero-config interval.
      positionSeconds: 3600, telemetrySeconds: 3600,
      eventMode: false, efExperiment: false, smartTime: 300, smartDistance: 100,
      privatePositionShare: 0, forestPositions: false, forestFirst: false, keepalive: 1800,
    },
  },
};

export const buildOf = c => c.firmware === 'stock' ? builds.stock : builds.ef27;
export const firmwareLabel = (c, short = false) =>
  buildOf(c)[short ? 'short' : 'label'] + (c.firmware === 'ef27' && c.efExperiment ? ' · Experimental' : '');
export const firmwareKeys = Object.keys(builds.ef27.defaults);
export const firmwareOptions = c => Object.entries(builds).map(([key, build]) =>
  `<option value="${key}"${buildOf(c) === build ? ' selected' : ''}>${build.label}</option>`).join('');

// Retain the other build's GPS edits on switching back or loading a preset.
// Never deep-copy the scene or carry over a packet clock.
export function firmwareConfig(c, firmware) {
  if (!Object.hasOwn(builds, firmware)) throw new RangeError('Unknown firmware');
  if ((c.firmware ?? 'ef27') === firmware) return { ...c, firmware };
  const current = buildOf(c).defaults;
  const otherFirmware = Object.fromEntries(firmwareKeys.map(k => [k, c[k] ?? current[k]]));
  const destination = c.otherFirmware ?? builds[firmware].defaults;
  return {
    ...c, firmware, otherFirmware,
    ...Object.fromEntries(firmwareKeys.map(k => [k, destination[k] ?? builds[firmware].defaults[k]])),
    // Enter a supported range. Users may deliberately test a hypothetical
    // higher EF hop cap using the existing slider after switching.
    hops: Math.min(c.hops, builds[firmware].maxHops),
  };
}

// Default.h:119–156. Only the congestion-dependent increment changes.
// Estimate the online population from viable incoming links, capped to
// the two nRF cards' 120-entry hot NodeDB.
export function intervalScale(c, radio, heard) {
  const event = c.eventMode ?? (c.firmware && buildOf(c).defaults.eventMode);
  const divisor = c.firmware !== 'stock' && event ? 25 : 100;
  return 1 + (Math.max(0, Math.min(120, heard) - 40) * 2 ** radio.sf) / (radio.khz * divisor);
}

// Network load treats population fields in an edit as an explicit resize.
export function firmwarePatch(c, id) {
  const next = firmwareConfig(c, id);
  return Object.fromEntries(Object.entries(next).filter(([k, value]) => value !== c[k]));
}

export function sharingSummary(c) {
  if (c.gpsSeconds === 0) return 'GPS receiver off';
  const stock = c.firmware === 'stock';
  const coarse = stock ? c.forestPositions === true : c.forestPositions !== false;
  if (stock && coarse) return 'Public GPS only · 15 bits';
  const share = c.privatePositionShare ?? buildOf(c).defaults.privatePositionShare;
  const privateOn = share && c.squadShare !== 0;
  if (!privateOn && !coarse) return 'GPS sharing off';
  if (!privateOn) return 'Forest-chat GPS only · 19 bits';
  return (coarse ? 'Forest-chat + ' : '') + 'Group GPS · ' + share + '% of squad users';
}

export function experimentGuide() {
  return `<p>This switch tests two proposed EF27 changes together on simulated handhelds. Camp beacons keep their usual behavior.</p>
  <p><b>Fewer repeats.</b> A handheld can cancel a queued broadcast it cannot decrypt after hearing two other relays forward it with enough hops left. Those repeats don’t prove that anyone in your group received it. DMs keep their usual rules.</p>
  <p><b>Fewer GPS updates.</b> A fresh location fix can trigger a movement update only when smart checks are on and the handheld measures less than 25% channel use. Scheduled updates still run their own checks.</p>
  <p>Try the same sender and crowd with the switch off and on. Compare who receives the message as well as airtime. Fewer relays can leave distant recipients out.</p>
  ${wikiLinks('experiments', 'relayMix')}`;
}

export function firmwareGuide(c) {
  return `<p><b>${firmwareLabel(c)}</b><br>${sharingSummary(c)}</p>
  <p><b>EF27</b> models the festival build with a three-hop limit. The simulator assumes active groups enable private GPS. The sample squad in the actual draft starts with sharing off.</p>
  <p><b>Meshtastic 2.8.4 Alpha</b> allows up to seven hops. Sharing starts off and uses one eligible channel when enabled.</p>
  <p>Switching restarts the simulation for every radio. The modem stays the same. Each build remembers its GPS settings, so check those before comparing airtime.</p>
  <p>Use the question mark beside <b>Experimental patches</b> to see how the proposed EF27 relay and GPS changes affect handhelds.</p>
  ${wikiLinks('firmware', 'gps', 'experiments')}`;
}
