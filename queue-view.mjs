import { breakdown } from './local-observer.mjs';
import { queueCapacity } from './health.mjs';
import { wikiLinks } from './wiki.mjs';

// Queue observations describe radios physically present in the selected
// area at each whole second. An empty area has no observation, not a zero.
export const meanQueue = (sample) => (sample?.radios ? sample.pending / sample.radios : null);
export const queueValue = (value) => (value == null ? '—' : value.toFixed(2));
export const waiting = (s) =>
  s == null ? '—' : s < 1 && s > 0 ? Math.round(s * 1000) + ' ms' : s.toFixed(1) + ' s';

// Most runs average less than one packet per radio. A fixed 16-packet
// scale would flatten those changes. Scale both lines together through
// the requested endpoint, including the gray preview when displayed.
export function queueScale(local, network, end) {
  let scale = 1;
  for (let i = 0; i <= end; i++) {
    const high = Math.max(meanQueue(local[i]) ?? 0, meanQueue(network[i]) ?? 0);
    while (high > scale && scale < queueCapacity) scale = Math.min(queueCapacity, scale * 2);
  }
  return scale;
}

// Keep the same 0–100 viewBox as the airtime chart. Each step holds the
// snapshot for one second. Break the path if the last radio walks away.
export function queueTrace(samples, end, followCursor = false, scale = queueCapacity) {
  let path = '',
    drawing = false;
  for (let i = 0; i <= end; i++) {
    const value = meanQueue(samples[i]);
    if (drawing) path += 'H' + i;
    if (value != null) path += (drawing ? 'V' : 'M' + i + ' ') + (100 - (100 * value) / scale).toFixed(3);
    drawing = value != null;
  }
  return drawing && followCursor ? path + 'h1' : path;
}

// Cumulative counters are attributed at the time of each queue event.
// Subtract before rounding, even if nobody remains in the area now.
export function recentDrops(samples, second) {
  if (samples[second].recent) return samples[second].recent;
  const current = samples[second], prior = samples[Math.max(0, second - 60)];
  return {
    total: current.drops - prior.drops,
    origin: current.originDrops - (prior.originDrops ?? 0),
    relay: current.relayDrops - (prior.relayDrops ?? 0),
  };
}

// State observable symptoms. A dropped relay is not a lost application
// message. Don't infer a delivery failure from an RF occupancy threshold.
export function queueStatus(sample, previous) {
  if (sample.drops > (previous?.drops ?? 0)) return { level: 'high', text: 'Queue drops' };
  if (!sample.radios) return { level: '', text: 'No radios' };
  if (sample.full) return { level: 'high', text: sample.full + ' full' };
  if (sample.pending) return { level: 'some', text: sample.pending + ' queued' };
  return { level: '', text: 'Queues clear' };
}

// Retain a few values for comparisons, never all the samples or per-radio
// history. The busiest local queue can differ from the busiest RF minute.
export function queueSummary(health) {
  if (!health) return null;
  const last = health.network[health.duration];
  let peak = null;
  for (const [index, samples] of health.areas.entries()) {
    for (const [time, sample] of samples.entries()) {
      const mean = meanQueue(sample);
      if (
        mean == null ||
        (peak && (mean < peak.mean || (mean === peak.mean && sample.radios <= peak.radios)))
      )
        continue;
      peak = { index, time, mean, radios: sample.radios, full: sample.full };
    }
  }
  return {
    peak,
    radius: health.radius,
    pending: last.pending,
    originDrops: last.originDrops,
    relayDrops: last.relayDrops,
    textsDropped: last.textsDropped,
    textsOffered: last.textsOffered,
    textsPending: last.textsPending,
  };
}

// The one-minute access check is an explicit planning question. Delivery is
// assessed separately and includes every intended copy, even unsent texts.
export function loadVerdict(r) {
  if (!r.attempted) return r.dmOnly ? 'No DMs were requested in this run.' : 'No channel texts were requested in this run.';
  const label = r.burst ? 'surge ' : '';
  const late =
    r.attempted === 1 ? `The ${label}text` : `${r.attempted - r.within} of ${r.attempted} ${label}texts`;
  const access =
    r.within < r.attempted
      ? `${late} missed the one-minute start target.`
      : `Every ${label}text started within a minute.`;
  if (!r.targets) return access + ' No other recipients were in this group.';
  if (r.delivered === r.targets) return access + ' All intended copies arrived.';
  if (r.targets === 1) return access + ' The recipient had no copy by the cutoff.';
  return (
    access +
    ` ${(r.targets - r.delivered).toLocaleString('en-US')} of ${r.targets.toLocaleString('en-US')} intended copies missed delivery by ${(r.minutes ?? 4) + 1}:00.`
  );
}

const metric = (label, value) => `<div class="data"><span>${label}</span><b>${value}</b></div>`;
// The streaming series rolls over after 60 seconds. The timed series instead
// keeps the whole run. At 0:00 use the measured minute before playback.
export function localAirtime(load, index, second) {
  const i = Math.min(Math.floor(second), load.series.length) - 1;
  const at = (key) => i < 0 ? load.initial[key === 'busy' ? 'monitors' : key][index]
    : load.monitors[index][key][i];
  const busy = at('busy'), total = at('airSum'), relay = at('relayAir');
  return {
    busy, total,
    extraSeconds: 0.6 * Math.max(0, total - busy),
    relayShare: total > 1e-7 ? (100 * relay) / total : null,
  };
}

export function airtimeReport(load, index, second, expandMix = false) {
  const { busy, total, extraSeconds, relayShare } = localAirtime(load, index, second);
  const i = Math.min(Math.floor(second), load.series.length) - 1;
  const mix = i < 0 ? load.initial.mix?.[index] : load.monitors[index].mix?.[i];
  const meter = i < 0 ? load.initial.meter?.[index] : load.monitors[index].meter?.[i];
  const rf = i < 0 ? load.initial.rf?.[index] : load.monitors[index].rf?.[i];
  const percent = (n) => n == null ? '—' : n.toFixed(1) + '%';
  return `<h3>Local airtime</h3>
    ${metric('Channel use · local listener', percent(meter))}
    ${rf ? metric('Rolling 60 s · dashed line', percent(rf.trailing)) : ''}
    ${mix ? '<details' + (expandMix ? ' open' : '') + '><summary>What used this meter?</summary>' + breakdown(mix) + '</details>' : ''}
    ${metric('Detectable · last 60 s', percent(busy))}
    ${metric('All signals added up', percent(total))}
    ${metric('Extra transmission time from overlap', extraSeconds.toFixed(1) + ' s')}
    ${metric('Relay share of signal time', percent(relayShare))}
    <p class="sub">The radio divides credited time by 60 seconds. Every ten seconds it clears one of six buckets, so the reading can dip while traffic stays steady.${rf ? ' The dashed line uses the same credits over the last 60 seconds, updated each second.' : ''}</p>
    <p class="sub">Detectable counts each busy moment once. Adding up signals counts overlaps separately and can exceed 100%. Relay share divides forwarded signal time by that sum.</p>
    ${rf ? `<h3>Reception here · last 60 s</h3>
      ${metric('Decoded', rf.decoded)}
      ${metric('Failed payload check', rf.crc)}
      ${metric('In range, no readout', rf.lost)}
      ${metric('Below sensitivity', rf.weak)}
      <p class="sub">Each completed transmission across the mesh counts once here, including retries and relays. Decodes and failed payload checks earn airtime. Overlaps can block reception or damage a header. Even a signal too weak to decode can interfere with another packet.</p>` : ''}
    ${wikiLinks('relayMix', 'burst')}`;
}

export function queueReport(health, index, second, queues = false) {
  const s = health.areas[index][second];
  const limit = queueCapacity;
  const elapsed = second + (health.offset || 0);
  const time = Math.floor(elapsed / 60) + ':' + String(elapsed % 60).padStart(2, '0');
  const recent = recentDrops(health.areas[index], second);
  const description = queues === 'drops'
    ? 'Drops counts all nearby queue drops over the past 60 seconds, starting at 0:00. See below for original packets and relay copies. The map still shows queue depth. Queue drops exclude radio collisions and weak signals.'
    : queues
    ? 'Queues tracks the average number of packets waiting per radio here. The scale covers the visible window. A gap means no radios were nearby.'
    : '25% and 40% are firmware guides. Radios use their own meters to defer scheduled positions and telemetry at 25% and skip node information at 40%. The chart estimates one passive listener. Actual radios have their own local signals and transmission histories. Check queue growth and drops for actual congestion.';
  const guide = health.stream
    ? 'Blue bars count new text requests per second across the mesh, before channel access. The tallest bar marks the peak in the last minute. Vertical marks show when edits took effect. Automatic packets, retries and relays still use airtime.'
    : 'Blue shows new packet requests across the network in the last complete second. 100% means the busiest visible second. Requests include automatic traffic and acknowledgments. Retries and relays count toward TX instead. Gray shows the rest of the simulated run. Drag the white cursor to review earlier readings.';
  return `<p>${description}</p><p>${guide}</p>
    <p>At ${time}, ${s.radios} ${s.radios === 1 ? 'radio is' : 'radios are'} within ${health.radius} m of this listener. Nearby areas can overlap.</p>
    <h3>Packets waiting now</h3>
    ${metric('Waiting packets', s.pending)}
    ${s.groupRelays != null ? metric('Group texts · sender / relay', s.groupOrigins + ' / ' + s.groupRelays)
      + metric('Group relays without the key', s.opaqueGroupRelays)
      + metric('Oldest group copy', waiting(s.groupOrigins + s.groupRelays ? s.oldestGroup : null)) : ''}
    ${s.groupOrigins || s.groupRelays ? '<p class="sub">One private group text goes out as a channel broadcast. Several radios can queue copies. A relay without the key can keep its copy even after hearing a neighbor repeat it.</p>' : ''}
    ${s.dmRelays != null ? metric('DM relays', s.dmRelays) + metric('Position packets incl. relays', s.positions) : ''}
    ${s.opaqueRelays != null ? metric('All relays without the key', s.opaqueRelays)
      + metric('Including private GPS', s.opaquePositions)
      + metric('Oldest unreadable relay', waiting(s.opaqueRelays ? s.oldestOpaque : null)) : ''}
    ${metric('Radios with a queue', s.queuedRadios + ' / ' + s.radios)}
    ${metric('Average per radio', queueValue(meanQueue(s)))}
    ${metric('Fullest queue', s.radios ? s.maxDepth + ' / ' + limit : '—')}
    ${metric('Full radios', s.full)}
    ${metric('Oldest queued packet', waiting(s.pending ? s.oldest : null))}
    <p class="sub">Queues include texts, updates, retries and forwarded copies. The mean includes idle radios. The 60-second warm-up can leave packets waiting at 0:00. Starting a transmission removes that packet from the queue.</p>
    <p class="sub">On the queue map each dot shows one radio’s queue. The glow estimates the mean within 42 m. A pink ring marks a queue drop during the last complete second. A full queue of ${limit} can reject packets or replace lower-priority ones.</p>
    <h3>Queue drops in the past 60 seconds</h3>
    ${metric('Local packets / relays', recent.origin + ' / ' + recent.relay)}
    ${metric('Local total', recent.total)}
    ${health.network ? metric('Whole fleet', recentDrops(health.network, second).total) : ''}
    <h3>Queue losses here since 0:00</h3>
    ${metric('Origin drops', s.originDrops)}
    ${metric('Relay drops', s.relayDrops)}
    ${metric('Rejected on entry', s.rejected)}
    ${metric('Replaced in queue', s.evicted)}
    <p class="sub">Of the ${s.drops} packet drops, origin drops affect locally generated packets, including updates and retries. Relay drops affect forwarded copies. Rejections and replacements classify the same drops by cause. A lost copy can still arrive another way.</p>
    <h3>Texts requested here since 0:00</h3>
    ${metric('Started / requested', s.textsStarted + ' / ' + s.textsOffered)}
    ${metric('Awaiting first send', s.textsPending)}
    ${metric('Dropped before first send', s.textsDropped)}
    ${metric('Longest wait to first send', waiting(s.textsStarted ? s.textsWaitMax : null))}
    <p class="sub">Includes direct messages. A text stays pending while queued or waiting to retry. A queue drop counts immediately, even if a later copy gets through. Each request stays with the area where it originated, even if the sender walks away.${health.stream ? '' : ' Open Results for recipient delivery across the whole run.'}</p>`;
}
