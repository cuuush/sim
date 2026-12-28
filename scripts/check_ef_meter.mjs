// Node 24, Git and a host C++17 compiler. Run from the simulation repository:
//   node scripts/check_ef_meter.mjs ../firmware
// Pass --current for the 14-listener live festival layout and MediumTurbo.
// Replay simulator credits through the pinned EF27 AirTime::Windows methods.
// Only uptime, the lock token and the caller are stubs. No radio or network
// connection is used. This checks accounting given the simulated RF outcomes.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { builds } from '../web/firmware.mjs';
import { siteTag, snapshot, unpackPaths } from '../web/paths.mjs';
import { uptimeOffsets } from '../web/radio-time.mjs';
import { densityOf, shadowSlots } from '../web/rf.mjs';
import { generate, interactiveDefaults, webDefaults, festivalScenarios } from '../web/scene.mjs';
import { checkIns } from '../web/traffic-mix.mjs';

const repo = process.argv[2];
assert.ok(repo, 'Provide the path to an EF27 git checkout');
const ref = '5741a58a2dc2ce1524216333269a92b35c20f146';
assert.equal(builds.ef27.ref, ref);
const git = name => execFileSync('git', ['-C', repo, '--no-replace-objects', 'show', ref + ':src/' + name],
  { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
function section(source, start, end) {
  const at = source.indexOf(start), until = source.indexOf(end, at);
  assert.ok(at >= 0 && until > at, 'Missing EF27 method or field near ' + start);
  return source.slice(at, until);
}

function compile(binary) {
  const h = git('airtime.h'), cc = git('airtime.cpp');
  const input = `
#include <cmath>
#include <cstring>
#include <algorithm>
#include <iostream>
#include <cstdint>
namespace Time { uint32_t seconds; uint32_t getUptimeSecs() { return seconds; } }
${section(h, '#define CHANNEL_UTILIZATION_PERIODS', '// Arms AirTime')}
struct AirTime {
    struct Held {};
    ${section(h, 'static constexpr uint32_t RADIO_REPORT_MAX_AGE_SECS', '  private:')}
    ${section(h, 'struct Windows {', '    } w;')}
    };
};
${section(cc, 'void AirTime::Windows::logAirtime', '// Minutes we must be silent')}
int main() {
  AirTime::Held key;
  AirTime::Windows radio[1024]{};
  unsigned id, type, ms, reads = 0, credits = 0, tx = 0, errors = 0;
  double maxDiff = 0;
  while (std::cin >> id >> Time::seconds >> type >> ms) {
    if (id >= 1024 || type > 3) return 1;
    if (type < 3) {
      radio[id].logAirtime((reportTypes)type, ms, key);
      ++credits;
      errors += type == RX_ALL_LOG;
      tx += type == TX_LOG;
    } else {
      ++reads;
      const double pct = radio[id].channelUtilizationPercent(key);
      maxDiff = std::max(maxDiff, std::abs(pct - ms / 600.0));
      if (std::lround(pct * 600) != ms) {
        std::cerr << "meter disagreement at id " << id << " uptime " << Time::seconds << "s";
        return 2;
      }
    }
  }
  if (!std::cin.eof() || !tx || !errors) return 3;
  std::cout << credits << " " << tx << " " << errors << " " << reads << " " << maxDiff;
}`;
  writeFileSync(binary + '.cpp', input);
  execFileSync(process.env.CXX || 'g++', ['-std=c++17', '-O2', '-o', binary, binary + '.cpp'], { stdio: 'inherit' });
}

// Tap actual TX, good reads, CRC reads and 1 s samples. The hooks exist
// only in this process. Fail if a call site changes instead of silently
// exporting an incomplete ledger. Disable the taps for the timed run.
function instrument() {
  const network = new URL('../web/network.mjs', import.meta.url).href;
  const stream = new URL('../web/stream-meter.mjs', import.meta.url).href;
  const hooks = registerHooks({
    load(url, context, next) {
      if (url !== network && url !== stream) return next(url, context);
      let source = readFileSync(new URL(url), 'utf8');
      function insert(before, snippet) {
        assert.equal(source.split(before).length, 2, 'Missing or ambiguous meter call: ' + before);
        source = source.replace(before, snippet + '\n' + before);
      }
      if (url === network) {
        insert('meters.credit(i, now, ms, i === from);',
          'globalThis.efMeter?.credit(i, frame, i === from ? 0 : receptionFailure(frame, i) ? 2 : 1, p.seen[i]);');
        insert('const sample = load.read(clock);', 'globalThis.efMeter?.sample(shared.meters, clock);');
      } else {
        insert('if (radioReadout(frame, i))',
          'if (globalThis.efMeter && radioReadout(frame, i)) globalThis.efMeter.credit(1000+i, frame, frame.rx?.failed[i] ? 2 : 1);');
      }
      return { source, format: 'module', shortCircuit: true };
    },
  });
  return hooks;
}

const current = process.argv.includes("--current");
const cards = [0, 1, 2, 3, 20, 51, 84, 120, 149, 199, 249, 300, 358, 423, 481, 499];
const camps = Array.from({ length: 10 }, (_, i) => 500 + i);
const selected = [...cards, ...camps];
const duration = 240;
const hooks = instrument();
const { openNetwork, simulate } = await import('../web/network.mjs');
hooks.deregister();
const { siteData, grid } = await import('./radio_audit.mjs');

function run(scene, binary, log) {
  const site = siteData();
  site.tag = siteTag(site);
  const c = {
    ...(current ? webDefaults : { ...interactiveDefaults, ...checkIns }),
    ...(current && process.argv.includes('--reference') ? { squadShare: 65, variedSquads: false } : {}),
    ...festivalScenarios[scene], scene, campListeners: current,
    users: 500, beacons: 10, seed: 42, independentBackoff: true, messagesPerHour: current ? null : 330,
    omitProbes: true, collectText: true, move: false, loadMinutes: 4,
  };
  const { nodes, people } = generate(c, site);
  const cache = unpackPaths(grid(scene === 'day' ? '2026/afternoon' : '2026/paths'));
  const scans = [snapshot({ ...site, density: densityOf(people) }, c, nodes, null, cache)];
  const passive = Array.from({ length: current ? 14 : 9 }, (_, i) => 1000 + i);
  const offsets = Array.from(uptimeOffsets(c.seed, shadowSlots(nodes)));
  const phases = uptimeOffsets(c.seed, passive.map((_, i) => -1 - i));
  passive.forEach((id, index) => { offsets[id] = phases[index]; });
  const lines = [], rows = [];
  function record(id, t, type, ms) {
    const now = Math.floor((t + 60) + offsets[id] / 1000 + 1e-9);
    lines.push([id, now, type, ms].join(' '));
  }
  for (const id of [...selected, ...passive]) {
    rows[id] = { tx: 0, good: 0, bad: 0, repeats: 0, meter: 0, busy: 0 };
  }
  globalThis.efMeter = {
    credit(id, frame, type, repeat) {
      const row = rows[id];
      if (!row) return;
      const ms = Math.floor((frame.end - frame.t) * 1000 + 1e-7);
      record(id, frame.end, type, ms);
      if (frame.end < 0) return;
      row[type === 0 ? 'tx' : type === 1 ? 'good' : 'bad'] += ms;
      if (type === 1 && repeat) row.repeats += ms;
    },
    sample(meters, t) {
      for (const id of selected) {
        const ms = meters.milliseconds(id, t);
        record(id, t, 3, ms);
        if (t) rows[id].meter += ms / 600 / duration;
      }
    },
  };
  const session = openNetwork(c, scans);
  assert.equal(session.points.length, passive.length);
  const ranch = session.points.findIndex(p => p.name === 'Ranch Arena');
  assert.ok(ranch >= 0);
  const live = [session.initial];
  for (let t = 0; t <= duration; t++) {
    if (t) live.push(session.advance(1)[0]);
    const s = live[t];
    for (const [k, id] of passive.entries()) {
      record(id, t, 3, Math.round(s.meter[k] * 600));
      if (t) {
        rows[id].meter += s.meter[k] / duration;
        rows[id].busy += s.busy[k] / duration;
      }
    }
    const { meter, credits } = s.row.observer;
    assert.equal(credits.reduce((a, b) => a + b), Math.round(meter * 600));
  }
  delete globalThis.efMeter;
  // Repeat without the taps enabled. Match passive meters through warm-up,
  // the first visible second, every later bucket rotation and the final tick.
  const { load } = simulate(c, scans, 0, -1, false, true);
  assert.deepEqual(load.initial.meter, live[0].meter);
  for (let t = 1; t <= duration; t++)
    assert.deepEqual(load.monitors.map(m => m.meter[t - 1]), live[t].meter);
  writeFileSync(log, lines.join('\n') + '\n');
  const fd = openSync(log, 'r');
  let output;
  try {
    output = execFileSync(binary, [], { stdio: [fd, 'pipe', 'inherit'], encoding: 'utf8' });
  } finally {
    closeSync(fd);
  }
  const [credits, tx, bad, reads, maxDiff] = output.split(' ').map(Number);
  assert.equal(reads, (selected.length + passive.length) * (duration + 1));
  assert.equal(credits + reads, lines.length);
  const sum = key => cards.reduce((total, id) => total + rows[id][key], 0);
  const share = key => 100 * sum(key) / (sum('tx') + sum('good') + sum('bad'));
  const location = rows[passive[ranch]];
  console.log(JSON.stringify({ scene, credits, tx, bad, reads, maxDiff,
    ranchBusy: location.busy, ranchMeter: location.meter,
    sherwoodMeter: rows[passive[1]].meter, sherwoodBusy: rows[passive[1]].busy,
    cardMeter: sum('meter') / cards.length, cardRepeatShare: share('repeats'),
    cardBadShare: share('bad'), cardTxShare: share('tx') }, null, 2));
}

const dir = mkdtempSync(join(tmpdir(), 'ef-meter-'));
try {
  const binary = join(dir, 'meter');
  compile(binary);
  for (const scene of ['day', 'night']) run(scene, binary, join(dir, 'trace.txt'));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
