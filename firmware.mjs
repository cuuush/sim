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
      eventMode: true, smartTime: 300, smartDistance: 200,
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
      eventMode: false, smartTime: 300, smartDistance: 100,
      privatePositionShare: 0, forestPositions: false, forestFirst: false, keepalive: 1800,
    },
  },
};

export const buildOf = c => c.firmware === 'stock' ? builds.stock : builds.ef27;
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
    ...Object.fromEntries(firmwareKeys.map(k => [k, destination[k]])),
    // Enter a supported range. Users may deliberately test a hypothetical
    // higher EF hop cap using the existing slider after switching.
    hops: Math.min(c.hops, builds[firmware].maxHops),
  };
}

// Default.h:119–156. Only the congestion-dependent increment changes.
// Estimate the online population from viable incoming links, capped to
// the two nRF cards' 120-entry hot NodeDB.
export function intervalScale(c, radio, heard) {
  const divisor = c.firmware !== 'stock' && c.eventMode ? 25 : 100;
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

export function firmwareGuide(c) {
  const link = b => `<a href="https://github.com/${b.repo}/firmware/tree/${b.ref}" target="_blank" rel="noopener">${b.ref.slice(0, 7)}</a>`;
  return `<p><b>${buildOf(c).label}</b> · ${sharingSummary(c)}</p>
  <p>Changing firmware starts a fresh simulation for every radio. It keeps the map, text demand, power and modem. Each build remembers its position settings and report intervals.</p>
  <h3>EF Mesh · EF27 draft</h3>
  <p>Revision ${link(builds.ef27)} uses event mode, Medium Fast and up to three relay hops. The sample squad starts with location sharing off. The simulation assumes active groups replace that placeholder with a private key and opt into precise GPS. This can drive most of the load. Forest-chat can get a coarse copy. Set precise sharing to zero in Advanced to model groups without private GPS.</p>
  <p>We model freshly provisioned clients. An EF27 upgrade can preserve previous settings. To test inherited stock GPS timing, set the base position interval to 3,600 s and movement threshold to 100 m in Advanced.</p>
  <h3>Meshtastic · 2.8.4 Alpha</h3>
  <p>Release ${link(builds.stock)} supports up to seven hops. GPS sharing starts off. If enabled, it uses the first eligible channel only. The public primary takes precedence. Choose Long Fast to try the upstream US modem default.</p>
  <h3>What stays the same?</h3>
  <p>Both builds can forward encrypted traffic without the group key. Hearing a duplicate can block a new relay while the first copy stays queued. Long waits depend on simulated traffic and reception. Neither build has been validated on a festival fleet.</p>
  <p>These are source-based models. No firmware binary runs here. <a href="https://github.com/cuuush/sim/blob/main/FIRMWARE.md" target="_blank" rel="noopener">See assumptions and matched runs ↗</a></p>`;
}
