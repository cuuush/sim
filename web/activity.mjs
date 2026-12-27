import { wikiLinks } from './wiki.mjs';
import { observerReport } from './local-observer.mjs';
import { trafficLegend } from './traffic-layer.mjs';
import { streamView } from './stream-view.mjs';
import {
  loadMinutes,
  profiles,
  profileFor,
  loadControls,
  audienceValue,
  audiencePatch,
} from './load-controls.mjs';
import { createLive, liveTrace } from './live.mjs';
import { stress } from './stress.mjs';
import { heatLegend } from './health-map.mjs';
import { meanQueue, queueValue, queueTrace, queueReport, airtimeReport } from './queue-view.mjs';

const $ = (id) => document.getElementById(id);
const key = (hex, label) =>
  '<span><em class="dot" style="background:' + hex + ';box-shadow:none"></em>' + label + '</span>';

export { profileFor };

// One simulation clock drives the map, the local receivers and the time series.
// A display listener never becomes a network participant.
export function trafficMode({ map, c, base, track, open, exit, apply, applyTimed, switchMode, checkTiming, pull, sender, download }) {
  let player,
    continuous = true,
    timedMinutes = loadMinutes(c),
    stream,
    initial = 0,
    preset = c.preset,
    firmware = c.firmware,
    channel = audienceValue(c),
    selected = 0,
    speed = 1,
    heatmap = false,
    drops = false,
    resume = true,
    closed = false,
    trace;
  const lab = loadControls({
    c,
    base,
    apply,
    checkTiming,
    open,
    track,
    showPeak(index, end, queues = false) {
      resume = false;
      player.mode(queues);
      player.select(index);
      player.seek(end);
      $('dialog').close();
    },
  });
  // Match the two rules hiding the desktop station panel in transmit.css.
  // Keep the selected graph live on phones without preparing nine hidden
  // SVG paths each second. Restore the same timestamp on resize, even paused.
  const compact = matchMedia('(max-width: 760px), (max-height: 520px)');
  const legend = () => {
    $('legend').innerHTML = heatmap
      ? heatLegend.map(([hex, label]) => key(hex, label)).join('')
      : Object.values(trafficLegend)
          .map(([hex, label]) => key(hex, label))
          .join('') + '<span><b aria-hidden="true">»</b> Relay</span>';
    if (c.move)
      $('legend').insertAdjacentHTML(
        'beforeend',
        '<small class="radio-sampling">Radio positions · nearest minute</small>',
      );
  };
  const controls = () => {
    lab.controls();
    $('runHistory').hidden = continuous;
    const [live, timed] = $('loadModes').children;
    live.setAttribute('aria-pressed', continuous);
    timed.setAttribute('aria-pressed', !continuous);
    if (!continuous) timedMinutes = loadMinutes(c);
    $('loadDuration').textContent = ' test · ' + timedMinutes + ' min';
    timed.setAttribute('aria-label', 'Timed test · ' + timedMinutes + ' min');
    const profile = profileFor(c);
    for (const b of $('trafficProfiles').children)
      b.setAttribute('aria-pressed', b.dataset.profile === profile);
    legend();
  };
  document.body.classList.add('monitoring');
  document.body.classList.remove('playing');
  $('loadTest').setAttribute('aria-pressed', 'true');
  $('trafficProfiles').hidden = false;
  $('leaveTraffic').onclick = exit;
  function suspend() {
    compact.onchange = null;
    if (!player) return;
    initial = player.time;
    selected = player.selected;
    speed = player.speed;
    if (!$('dialog').open) resume = player.playing;
    player.destroy();
    player = null;
  }
  const views = [{ selected, speed, heatmap, drops }, { selected, speed, heatmap, drops }];
  for (const [i, b] of [...$('loadModes').children].entries()) {
    b.onclick = () => {
      if (continuous === (i === 0)) return;
      suspend();
      views[continuous ? 0 : 1] = { selected, speed, heatmap, drops };
      ({ selected, speed, heatmap, drops } = views[i]);
      continuous = i === 0;
      initial = 0;
      resume = true;
      switchMode(continuous);
    };
  }
  function wait() {
    suspend();
    // The same clock time is useful for matched settings, except when
    // switching modems or audiences. Mixed and Public share chatSize=0.
    stream = null;
    if (continuous || preset !== c.preset || firmware !== c.firmware || channel !== audienceValue(c)) initial = 0;
    firmware = c.firmware;
    channel = audienceValue(c);
    preset = c.preset;
    trace = undefined;
    lab.wait();
    map.stopTraffic();
    $('live').hidden = $('stations').hidden = $('surgeNote').hidden = true;
    $('liveWait').hidden = false;
    $('liveWait').firstElementChild.textContent = 'Computing local airtime…';
    $('status').hidden = true;
    if ($('feedback')) $('feedback').hidden = true;
    controls();
  }
  for (const b of $('trafficProfiles').children)
    b.onclick = () => {
      const { move, turnover, burst, burstWindow } = profiles[b.dataset.profile];
      suspend();
      initial = 0;
      resume = true;
      // Chat starts with groups of five. Other profiles retain the
      // selected audience so demand can change without changing membership.
      apply({
        move,
        turnover,
        burst,
        burstWindow,
        ...(b.dataset.profile === 'chat' && (c.mixedTraffic || !c.chatSize) &&
          !(c.mixedTraffic && (c.textMix || c.shortTexts)) ? audiencePatch('5') : {}),
      });
    };
  function settings() {
    $('dialog').returnValue = '';
    resume = false;
    stress({
      c,
      download,
      open(title, html, wide) {
        const note = continuous
          ? 'Live settings carry over to broadcasts, DMs and scenarios. Send here uses the running queues.'
          : 'Timed changes stay in this test unless you apply them to the map and Live.';
        open(title, '<p class="sub">' + note + '</p>' + html, wide, `
          <p><b>Messages per hour</b> counts new texts across all handhelds. Baseline scales with headcount. Check-ins requests 150 short texts per hour. A short run can differ from the selected mix.</p>
          <p><b>Walking</b> can trigger GPS updates when sharing is on. Routine positions wait behind texts. Packets already on air must finish.</p>
          <p><b>Firmware</b> changes restart the clock. EF27 allows three hops, stock allows seven. Check each build’s GPS settings before comparing channel use.</p>
          ${wikiLinks('traffic', 'firmware')}`);
      },
      track,
      apply: (patch) => {
        resume = true;
        apply(patch);
      },
      continuous,
      applyTimed,
      result: continuous ? null : trace,
    });
  }
  const afterModal = () => {
    if ($('dialog').returnValue === 'watch') {
      resume = true;
      $('dialog').returnValue = '';
    }
    if (!closed && resume && player && !$('dialog').open) player.play();
  };
  $('dialog').addEventListener('close', afterModal);
  function ready(result, motion) {
    if (trace && player) return;
    trace = result;
    const load = result.load;
    if (continuous) stream = streamView(load, pull, sender);
    else lab.ready(result);
    const width = continuous ? 60 : load.series.length;
    const snaps = [base, ...motion];
    const data = { frames: snaps.map((s) => s.nodes), people: snaps.map((s) => s.people), load, heatmap };
    $('liveWait').hidden = true;
    $('live').hidden = $('stations').hidden = false;
    $('stations').innerHTML =
      '<h3></h3><p></p>' +
      load.monitors
        .map(
          (point, i) => `<button data-listener="${i}"><span>${point.name}</span><b></b>
        <svg viewBox="0 0 ${width} 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0 75H${width} M0 60H${width}" fill="none" stroke="#ccdae43b" vector-effect="non-scaling-stroke"/><path class="station-preview" fill="none" stroke="#bac7d0" opacity="0.58" stroke-width="1.4" vector-effect="non-scaling-stroke"/><path class="station-trace" fill="none" stroke="currentColor" stroke-width="1.4" vector-effect="non-scaling-stroke"/></svg></button>`,
        )
        .join('') +
      '<div class="station-foot"><b>' +
      c.users +
      ' handhelds · ' +
      c.preset +
      '</b><p>' +
      (c.move
        ? c.departureShare
          ? 'Ranch lets out. Other stages stay put. About one in five departing radios texts in the first minute.'
          : c.turnover
            ? 'Stagegoers leave at staggered times. Camp radios stay put.'
            : 'Stage crowds are walking. Camp radios stay put.'
        : 'Radios stay in place. Position updates and texts continue.') +
      '</p>' +
      (c.burst
        ? '<p>At 2:00, ' +
          load.burst +
          ' handhelds request a text ' +
          (c.burstWindow ? 'over ' + c.burstWindow + ' s.' : 'at once.') +
          ' Each radio still waits for channel access.</p>'
        : '') +
      '<button id="areaSettings">Traffic settings</button></div>';
    const rows = [...$('stations').querySelectorAll('[data-listener]')].map((button, i) => {
      button.onclick = () => player.select(i);
      return {
        button,
        reading: button.querySelector('b'),
        line: button.querySelector('.station-trace'),
        preview: button.querySelector('.station-preview'),
      };
    });
    const surge = (load.messages ?? []).filter((p) => p.burst);
    const note = $('surgeNote');
    note.hidden = !surge.length;
    $('areaSettings').onclick = settings;
    let previousTime = -1,
      previous = -1,
      last = -1;
    function updateStations() {
      if (compact.matches) return;
      rows.forEach(({ button, reading, line, preview }, i) => {
        const end = load.series.length;
        if (continuous || preview.dataset.mode !== String(heatmap)) {
          if (continuous) {
            line.setAttribute('transform', 'translate(' + (width - end) + ' 0)');
            preview.style.visibility = 'hidden';
          }
          preview.dataset.mode = String(heatmap);
          const trace = heatmap
            ? queueTrace(load.health.areas[i], end)
            : liveTrace(load.monitors[i].meter, load.initial.meter[i], end);
          preview.setAttribute('d', trace);
          line.setAttribute('d', trace);
          line.setAttribute('stroke', heatmap ? 'currentColor' : 'url(#airtime-risk)');
        }
        const percent = continuous ? 100 : (100 * (previous + 1)) / end;
        preview.style.clipPath = `inset(0 0 0 ${percent}%)`;
        line.style.clipPath = `inset(0 ${100 - percent}% 0 0)`;
        button.setAttribute('aria-pressed', last === i);
        if (heatmap) {
          const samples = load.health.areas[i],
            sample = samples[previous + 1];
          reading.textContent = queueValue(meanQueue(sample));
          button.dataset.load = sample.full ? 'high' : sample.pending ? 'medium' : 'low';
          return;
        }
        const initial = load.initial.meter[i];
        const values = load.monitors[i].meter;
        const value = previous < 0 ? initial : values[previous];
        reading.textContent = value.toFixed(1) + '%';
        button.dataset.load = value >= 40 ? 'high' : value >= 25 ? 'medium' : 'low';
      });
    }
    compact.onchange = updateStations;
    player = createLive($('live'), {
      load,
      c,
      stream,
      initTime: initial,
      speed,
      heatmap,
      drops,
      onMode(queues, showDrops) {
        drops = showDrops;
        heatmap = data.heatmap = queues;
        if (map.live?.load === load) {
          map.live.heatmap = queues;
          map.redraw();
        }
        legend();
        last = -1;
        $('stations').querySelector('h3').textContent = queues ? 'Average queue' : 'Radio estimates';
        $('stations').querySelector('p').textContent = queues
          ? 'Packets waiting per radio within ' + load.health.radius + ' m of each listener'
          : 'Position guide 25% · Node info 40%';
        const end = width;
        for (const { button } of rows)
          button
            .querySelector('path')
            .setAttribute('d', queues ? `M0 50H${end}` : `M0 75H${end} M0 60H${end}`);
      },
      onInspect(index, second) {
        const report = queueReport(
          load.health,
          index,
          Math.min(second, load.series.length),
          drops ? 'drops' : heatmap,
        );
        let info = '';
        if (continuous) {
          const total = (key) => load.series.reduce((sum, r) => sum + r[key], 0);
          info =
            observerReport(sender().split(' → ')[0], load.series) +
            '<p>Across the network in the last ' +
            load.series.length +
            ' s, ' +
            total('relays') +
            ' relay copies went on air. Of those, ' +
            total('opaque') +
            ' came from radios without the key. ' +
            total('kept') +
            ' of those went out even after the relay heard another copy while waiting. ' +
            'Radios canceled ' +
            total('cancelled') +
            ' queued relays after hearing readable duplicates.</p>' +
            '<p>Send uses the sender and audience selected on the map. The simulator can see who received a copy. A real group sender cannot. The live clock keeps running until you pause, change settings or leave.</p>';
        }
        open(
          load.monitors[index].name + ' · Network load',
          airtimeReport(load, index, second) + info + report,
          false,
          `<p><b>Radio est.</b> counts reception time a passive radio would log here. <b>Detectable</b> includes signals strong enough to hear even if they overlap and never decode.</p>
          <p>The 25% and 40% lines mark when some routine reports may wait. Check delivery, queue growth and drops to judge the effect on messages.</p>
          ${wikiLinks('meter', 'demand')}`,
        );
      },
      selected,
      playing: resume && !$('dialog').open,
      onSettings: settings,
      onClose: exit,
      onSeek(t, id) {
        const j = Math.min(load.series.length, Math.floor(t)) - 1;
        const changed = previousTime !== Math.floor(t) || last !== id;
        previousTime = Math.floor(t);
        if (changed && surge.length)
          note.textContent =
            t < 120
              ? surge.length + ' text requests from 2:00'
              : surge.filter((m) => m.start !== null && m.start < j + 1).length +
                ' / ' +
                surge.length +
                ' surge texts started';
        map.traffic(data, t, id);
        if (!changed) return;
        previous = j;
        last = id;
        updateStations();
      },
    });
  }
  return {
    wait,
    controls,
    ready,
    get continuous() {
      return continuous;
    },
    accept(samples) {
      stream?.accept(samples);
    },
    pause() {
      if (player) {
        resume = player.playing;
        player.pause();
      }
    },
    get selected() {
      return player?.selected ?? selected;
    },
    get stationName() {
      return trace?.load.monitors[this.selected]?.name ?? 'the selected receiver';
    },
    progress(msg) {
      $('liveWait').firstElementChild.textContent = msg;
    },
    destroy() {
      closed = true;
      lab.destroy();
      for (const b of $('loadModes').children) b.onclick = null;
      $('dialog').removeEventListener('close', afterModal);
      suspend();
      $('surgeNote').hidden =
        $('stations').hidden =
        $('trafficProfiles').hidden =
        $('liveWait').hidden =
        $('live').hidden =
          true;
      $('stations').textContent = '';
      for (const b of $('trafficProfiles').children) b.onclick = null;
      document.body.classList.remove('monitoring');
      $('loadTest').setAttribute('aria-pressed', 'false');
      map.stopTraffic();
    },
  };
}
