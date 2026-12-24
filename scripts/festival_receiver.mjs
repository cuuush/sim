// node --single-threaded scripts/festival_receiver.mjs > out/festival-receiver.csv
// node --single-threaded scripts/festival_receiver.mjs --phone > out/festival-phone.csv
// Positional arguments select layout seeds. Each setting reruns the full
// packet engine with unchanged send demand within each audience and layout.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { grid, siteData } from './radio_audit.mjs';
import { festivalDefaults as defaults, generate, movement } from '../web/scene.mjs';
import { vehicles } from '../web/vehicles.mjs';
import { densityOf, modem, txPower } from '../web/rf.mjs';
import { snapshot, siteTag, unpackPaths } from '../web/paths.mjs';
import { measureLoad } from '../web/load-controls.mjs';
import { cohort } from '../web/traffic-results.mjs';
import { simulate } from '../web/network.mjs';

// A pair is counted at the later frame's start. The earlier frame uses its
// own TX snapshot, including when it began just before the window. A hidden
// start requires a full CAD interval AND an undetectable earlier transmitter.
// A shared victim is only a potential collision, never a lost-message count.
export function overlapAudit(c, scans, load) {
  const radio = modem(c);
  const powers = scans[0].nodes.map((node) => txPower(c, node));
  const n = powers.length;
  const level = (frame, i) => powers[frame.from] - frame.loss[frame.from * n + i];
  let active = [],
    pairs = 0,
    early = 0,
    hidden = 0,
    shared = 0,
    near = 0,
    hiddenStarts = 0;
  for (const tx of [...load.entering, ...load.transmissions]) {
    const scan = Math.max(0, Math.min(scans.length - 1, Math.round(tx.t / 60)));
    const frame = { ...tx, loss: scans[scan].loss };
    active = active.filter((f) => f.end > tx.t);
    let unseen = false;
    if (tx.t >= 0)
      for (const f of active) {
        assert.ok(tx.t >= f.t);
        assert.notEqual(tx.from, f.from, 'one radio transmitting twice');
        pairs++;
        if (tx.t - f.t < 4.5 * radio.symbol) {
          early++;
          continue;
        }
        const gap = radio.threshold - level(f, tx.from);
        assert.ok(gap > 0, 'later TX passed CAD while the model says it should have deferred');
        unseen = true;
        hidden++;
        if (gap <= 3) near++;
        for (let i = 0; i < n; i++) {
          if (i === f.from || i === tx.from) continue;
          const a = level(f, i),
            b = level(frame, i);
          if (Math.min(a, b) >= radio.threshold && Math.abs(a - b) < (c.captureDb ?? 6)) {
            shared++;
            break;
          }
        }
      }
    if (unseen) hiddenStarts++;
    active.push(frame);
  }
  return { pairs, early, hidden, near, shared, hidden_starts: hiddenStarts };
}

function records() {
  const text = readFileSync(new URL('../out/festival-traffic.csv', import.meta.url), 'utf8').trim();
  const [header, ...rows] = text.split(/\r?\n/).map((line) => line.split(','));
  return rows.map((row) => Object.fromEntries(header.map((k, i) => [k, row[i]])));
}

function study(seeds, phone) {
  const policies = [
    ['stock', 6, false],
    ['restart', 6, true],
    ...(phone
      ? [
          ['retry', 6, false, true],
          ['retryRestart', 6, true, true],
        ]
      : [
          ['capture3', 3, false],
          ['capture9', 9, false],
        ]),
  ];
  const reference = records();
  const site = siteData();
  let columns;
  for (const seed of seeds) {
    const crowdSeed = defaults.crowdSeed + seed - 42;
    site.cars = vehicles(defaults.occupancy, crowdSeed, false).heights;
    site.tag = siteTag(site);
    const config = { ...defaults, seed, crowdSeed, omitProbes: true, collectText: true };
    const base = generate(config, site);
    const frames = Array.from({ length: 5 }, (_, minute) => {
      const { nodes, people } = movement(base, config, minute * 60);
      const cache = seed === 42 ? unpackPaths(grid(minute ? 'walk-' + minute : 'paths')) : null;
      const f = snapshot({ ...site, density: densityOf(people) }, config, nodes, null, cache);
      if (cache) assert.equal(f.tag, cache.tag);
      return f;
    });
    frames[0].movementBase = base;
    for (const scenario of ['spread', 'surge']) {
      for (const chatSize of phone ? [5, 0] : [5]) {
        let requests;
        for (const preset of ['MediumFast', 'MediumTurbo']) {
          for (const hops of chatSize ? [3, 2] : [3])
            for (const [policy, captureDb, rxRearm, broadcastAck = false] of policies) {
              const c = {
                ...config,
                preset,
                move: true,
                burst: 25,
                burstWindow: scenario === 'spread' ? 60 : 0,
                chatSize,
                broadcastAck,
                hops,
                captureDb,
                rxRearm,
              };
              const run = simulate(c, frames, 0, -1, false, true);
              const demand = run.load.messages
                .map((p) => JSON.stringify([p.kind, p.born, p.from, p.to, p.burst, p.recipientIds]))
                .sort();
              requests ??= demand;
              assert.deepEqual(demand, requests);
              const list = cohort(run.load.messages);
              const r = measureLoad(c, run);
              assert.equal(list.length, 125);
              assert.equal(r.targets, 125 * ((chatSize || c.users) - 1));
              const numbers = {
                started: r.started,
                delivered: r.delivered,
                all_received: r.allReceived,
                rf_pct: r.rfReach,
                wait95_s: r.p95,
                busy_median_pct: r.busy,
                tx: run.attempts,
                relays: run.relays,
                dm: run.dm,
                dm_hits: run.dmHits,
                dm_acks: run.ack,
                queue_drops: run.queueDrops,
              };
              if (policy === 'stock') {
                const row = reference.find(
                  (r) =>
                    +r.seed === seed &&
                    r.scenario === scenario &&
                    r.preset === preset &&
                    +r.users === c.users &&
                    +r.hops === c.hops &&
                    +r.chat_size === c.chatSize,
                );
                assert.ok(row, 'Missing reference row for ' + seed);
                for (const [key, x] of Object.entries(numbers)) assert.equal(+x.toFixed(5), +row[key], key);
              }
              const result = {
                seed,
                scenario,
                preset,
                hops,
                policy,
                ...(phone && {
                  chat_size: chatSize,
                  targets: r.targets,
                  text_origins: run.load.transmissions.filter((tx) => tx.kind === 'text' && tx.wave === 0)
                    .length,
                }),
                ...numbers,
                ...overlapAudit(c, frames, run.load),
                rx_rearms: run.rxRearms ?? 0,
              };
              if (!columns) {
                columns = Object.keys(result);
                console.log(columns.join(','));
              }
              console.log(
                columns
                  .map((key) => (typeof result[key] === 'number' ? +result[key].toFixed(5) : result[key]))
                  .join(','),
              );
            }
        }
      }
    }
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const phone = process.argv[2] === '--phone';
  const args = process.argv.slice(phone ? 3 : 2);
  study(args.length ? args.map(Number) : phone ? [42] : [42, 43, 44, 45, 46], phone);
}
