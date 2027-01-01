import { cohort, messageMix, scoreMessages } from './traffic-results.mjs';
import { squadRosters, variableSizes } from './forwarding.mjs';
import { rateLabel, mixLabel } from './traffic-mix.mjs';
import { buildOf, sharingSummary } from './firmware.mjs';
import { loadVerdict, queueSummary } from './queue-view.mjs';
// Profile names describe offered demand. Channel access and smart GPS
// scheduling remain active in every case. Timed bursts are app requests.
export const profiles = {
  normal: { label: 'Still', move: false, turnover: false, burst: 0, burstWindow: 5 },
  gradual: { label: 'Gradual', move: true, turnover: true, burst: 0, burstWindow: 5 },
  walk: { label: 'Sets end', move: true, turnover: false, burst: 0, burstWindow: 5 },
  chat: { label: '25% text in 1 min', chatSize: 5, move: true, turnover: false, burst: 25, burstWindow: 60 },
  rush: { label: '25% text at once', move: true, turnover: false, burst: 25, burstWindow: 0 },
  all: { label: 'All text at once', move: true, turnover: false, burst: 100, burstWindow: 0 },
};
export const movementKeys = ['move', 'turnover', 'setMotion', 'moveShare', 'departShare', 'setStage'];
export const setPattern = c => c.setMotion === 'during' || c.setMotion === 'change' || c.setMotion === 'festival';
export const loadMinutes = c => c.move && !c.departureShare && (!c.burst || setPattern(c)) ? 10 : 4;
export function profileFor(c) {
  if (c.move && (c.departureShare || setPattern(c))) return 'custom';
  return (
    Object.keys(profiles).find((id) => {
      const p = profiles[id];
      // Only Chat selects an audience. Keep other group sizes, but clear
      // its highlight when the user switches to Public or Mixed.
      if (id === 'chat' && (!c.chatSize || c.mixedTraffic) && !(c.mixedTraffic && (c.textMix || c.shortTexts))) return false;
      return p.move === c.move && (!c.move || p.turnover === !!c.turnover) &&
        p.burst === c.burst && (!p.burst || p.burstWindow === c.burstWindow);
    }) ?? 'custom'
  );
}

export function describe(c) {
  const count = Math.round((c.users * c.burst) / 100);
  const exit = c.move && c.departureShare ? 'Ranch exit · ' + c.departureShare + '% text in 1 min' : '';
  if (exit && !count) return exit;
  if (c.move && !exit && setPattern(c)) {
    const pattern = c.setMotion === 'festival' ? 'Shared festival plans' : c.setMotion === 'during' ? 'During sets' : 'One set ends';
    return pattern + (count ? ' + ' + count + ' texts' : '');
  }
  const gradual = c.move && c.turnover && !c.departureShare;
  if (gradual && !count) return 'Gradual departures from stages';
  if (!count) return c.move ? 'Crowds walk between sets' : 'Stationary · routine traffic';
  return (
    (exit ? exit + ' + ' : gradual ? 'Gradual + ' : c.move ? 'Walk + ' : '') + count + ' texts ' + (c.burstWindow ? 'in ' + c.burstWindow + ' s' : 'at once')
  );
}

export function relayLabel(hops, config = {}) {
  if (hops === 0) return 'Direct only';
  return hops + (hops === 1 ? ' hop' : ' hops') + (hops > buildOf(config).maxHops ? ' (test only)' : '');
}

export const audienceValue = (c) => (c.mixedTraffic ? 'mixed' : String(c.chatSize || 0));
export const audiencePatch = (value) => ({
  mixedTraffic: value === 'mixed',
  chatSize: value === 'mixed' ? 0 : Number(value),
});

// Use the message cohort, including requests that never got on air. Reporting
// waits only for frames that started can otherwise hide a saturated queue.
export function measureLoad(c, r) {
  const channel = cohort(r.load.messages);
  const dmOnly = !channel.length && c.mixedTraffic && c.textMix?.dm === 100;
  const messages = dmOnly ? r.load.messages.filter(p => p.kind === 'dm')
    .map(p => ({ ...p, targets: 1, reached: Number(p.delivered) })) : channel;
  const burst = messages[0]?.burst ? messages.length : 0;
  const waits = messages
    .filter((p) => p.start != null)
    .map((p) => p.start - p.born)
    .sort((a, b) => a - b);
  const worst = r.load.monitors.reduce(
    (worst, p, index) => {
      const trace = p.meter ?? p.busy;
      const peak = Math.max(...trace);
      return peak > worst.peak ? { peak, name: p.name, index, end: trace.indexOf(peak) + 1 } : worst;
    },
    { peak: -1, name: '' },
  );
  return {
    transmissions: r.load.series?.reduce((sum, row) => sum + row.tx, 0),
    relays: r.load.series?.reduce((sum, row) => sum + row.relays, 0),
    opaqueRelays: r.load.opaqueRelays,
    rxRearms: r.rxRearms,
    firmware: c.firmware,
    gpsSeconds: c.gpsSeconds,
    squadShare: c.squadShare,
    privatePositionShare: c.privatePositionShare,
    forestPositions: c.forestPositions,
    minutes: (r.load.series?.length || 240) / 60,
    users: c.users,
    mast: c.mast,
    beacons: c.beacons,
    preset: c.preset,
    hops: c.hops,
    power: c.power,
    description: describe(c),
    channel:
      (dmOnly ? 'Direct messages' : c.mixedTraffic
        ? variableSizes(c) ? 'Mixed · varied squads'
          : burst ? 'Mixed · surge in groups of ' + (c.chatSize || 5) : 'Mixed'
        : c.chatSize
          ? 'Private groups of ' + c.chatSize
          : 'Public channel') + (dmOnly ? '' : c.broadcastAck ? ' · phone retries' : ' · single broadcast attempt'),
    chatSize: c.mixedTraffic ? (burst && !variableSizes(c) ? c.chatSize || 5 : 0) : c.chatSize || 0,
    variedSquads: variableSizes(c),
    mixedTraffic: !!c.mixedTraffic,
    dmOnly,
    rate: rateLabel(c),
    split: mixLabel(c),
    mix: messageMix(r.load.messages),
    areas: r.load.areas ?? [],
    queues: queueSummary(r.load.health),
    attempted: messages.length,
    started: waits.length,
    dropped: messages.filter((p) => p.dropped && p.start == null && !p.retryPending && !p.queued).length,
    within: waits.filter((t) => t <= 60).length,
    ...scoreMessages(messages, c.users),
    p95: waits[Math.floor((waits.length - 1) * 0.95)] ?? null,
    burst,
    held: r.gated,
    due: r.offeredPos,
    sent: r.positionStartsInWindow,
    startedInDrain: r.positionStartsInWindow == null ? null : r.onAirPos - r.positionStartsInWindow,
    heard: r.heardOrigins,
    origins: r.publicOrigins,
    peak: worst.peak,
    at: worst.name,
    index: worst.index,
    end: worst.end,
    busy: r.busy,
    bytes: c.packetSize,
  };
}

export function mixedAssumptions(c, sizes) {
  if (c.squadKeysByCrew) {
    const provisioned = sizes?.filter(n => n > 1);
    const count = provisioned ? `${provisioned.length} provisioned squads · ${provisioned.reduce((n, size) => n + size, 0)} members. ` : '';
    return count + `${c.squadShare}% chance per crew to share a private key. ` + sharingSummary(c) + '.';
  }
  sizes ??= squadRosters(c).map(ids => ids.length);
  const min = Math.min(...sizes), max = Math.max(...sizes);
  const range = min === max ? String(min) : min + '–' + max;
  return sizes.length + ' squads of ' + range + ' · ' + (c.squadShare ?? 65) + '% active. ' +
    sharingSummary(c) + '. Active users DM a squadmate. Other users DM a random peer.';
}
